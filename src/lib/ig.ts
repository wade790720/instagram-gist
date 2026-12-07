import { uniqById } from '@/core';
import { checkCancel, Notice, pause } from './gemini';
import { t } from './i18n';
import { db, ui } from './store';

type Kind = 'saved' | 'following' | 'followers';
type Ask = Kind | 'me' | 'followsMe';
interface IgPage { error?: string; items: unknown[]; next?: string; total?: number; uid?: string; followsMe?: boolean }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Injected into an instagram.com tab: same origin, so the user's own login applies and
// we never see their password. Must be self-contained: chrome.scripting serializes only this
// function's source, so no outer variables, imports or helpers.
// One page per call, so the extension drives the loop and can report progress and stop on Cancel.
// 'followsMe' searches the user's followers for one account: `maxId` is then "<id> <username>".
async function igPage(kind: Ask, maxId: string): Promise<IgPage> {
  const cookie = (n: string) => document.cookie.match('(?:^|; )' + n + '=([^;]*)')?.[1];
  const headers = { 'X-IG-App-ID': '936619743392459', 'X-CSRFToken': cookie('csrftoken') || '', 'X-Requested-With': 'XMLHttpRequest' };
  let uid: string | null | undefined = cookie('ds_user_id');
  if (!uid) {
    const r = await fetch('/api/v1/accounts/current_user/?edit=true', { headers, signal: AbortSignal.timeout(20_000) });
    // Logged out, IG can answer with the HTML login page instead of JSON.
    uid = r.ok ? (await r.json().catch(() => ({}))).user?.pk : null;
  }
  if (!uid) return { error: 'not_logged_in', items: [] };
  if (kind === 'me') return { items: [], uid: String(uid) };

  // The first page of a follow list also reads the account's counts, so progress can show a percentage.
  // IG gives no count for saved posts.
  let total: number | undefined;
  if (!maxId && (kind === 'following' || kind === 'followers')) {
    const reply = await fetch(`/api/v1/users/${uid}/info/`, { headers, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (reply?.status === 429) return { error: 'limited', items: [] };
    const info: { user?: { following_count?: number; follower_count?: number } } = reply?.ok ? await reply.json().catch(() => ({})) : {};
    total = kind === 'following' ? info.user?.following_count : info.user?.follower_count;
  }
  const q = maxId ? 'max_id=' + encodeURIComponent(maxId) : '';
  const [id, username] = maxId.split(' ');
  // friendships/show and show_many do not exist on the web (checked 2026-12-07); the search in the follower dialog does.
  const url = kind === 'followsMe' ? `/api/v1/friendships/${uid}/followers/?count=12&query=${encodeURIComponent(username)}&search_surface=follow_list_page` : kind === 'saved' ? `/api/v1/feed/saved/posts/?${q}` : `/api/v1/friendships/${uid}/${kind}/?count=50&${q}`;
  // A request left hanging by a sleeping computer would otherwise never end.
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) {
    const limited = r.status === 429 || /wait a few minutes|feedback_required|checkpoint_required|challenge_required|require_login/i.test(await r.text().catch(() => ''));
    return { error: limited ? 'limited' : 'HTTP ' + r.status, items: [] };
  }
  const text = await r.text();
  // A web page instead of data is IG turning us away (seen next to a 429 on 2026-12-07), so it must not be retried.
  if (/^\s*</.test(text)) return { error: 'limited', items: [] };
  const j = JSON.parse(text);
  // IG sometimes answers 200 with no list at all. Taking that as the end would store a partial list.
  if (!Array.isArray(kind === 'saved' ? j.items : j.users)) return { error: 'no list', items: [] };
  if (kind === 'followsMe') return { items: [], uid: String(uid), followsMe: j.users.some((u: { pk?: string | number; id?: string }) => String(u.pk) === id || u.id === id) };
  const items = kind === 'saved' ? (j.items || []).map((i: { media?: unknown }) => i.media).filter(Boolean) : j.users || [];
  return { items, next: j.next_max_id ? String(j.next_max_id) : undefined, total, uid: String(uid) };
}

// A discarded (sleeping) tab never reaches 'complete', so reload it first.
async function igTab() {
  let [tab] = await chrome.tabs.query({ url: 'https://www.instagram.com/*' });
  const created = !tab;
  if (created) tab = await chrome.tabs.create({ url: 'https://www.instagram.com/', active: false });
  else if (tab.discarded) await chrome.tabs.reload(tab.id!);
  for (let i = 0; i < 60 && (tab.status !== 'complete' || tab.discarded); i++) {
    await sleep(500);
    tab = await chrome.tabs.get(tab.id!);
  }
  // A long read runs in a background tab, which Memory Saver may discard midway ("Frame removed", "No tab with id").
  await chrome.tabs.update(tab.id!, { autoDiscardable: false }).catch(() => {});
  return { id: tab.id!, created };
}

type Tab = Awaited<ReturnType<typeof igTab>>;

/** A list read that has not been handed to db yet. It survives a closed page, so the next sync goes on from `next`. */
interface Reading<S> { uid: string; updatedAt: number; pages: number; items: S[]; next: string; total?: number; done?: boolean }
const keyOf = (kind: Kind) => `reading:${kind}`;
// Counted from the last progress, so someone who syncs once a day still gets to the end. A complete list goes stale sooner.
const KEEP_MS = 7 * 864e5;
const KEEP_DONE_MS = 864e5;
const HANG_MS = 120_000;
const SAVE_EVERY = 10;
const RETRY_SECONDS = [10, 30, 60];
const REST_EVERY = 50;
const REFUSED_IN_A_ROW = 5;

async function keep(kind: Kind, r: Reading<unknown>) {
  await chrome.storage.local.set({ [keyOf(kind)]: r });
  if (kind === 'following') ui.unfinished = { n: r.items.length, total: r.total };
}

/** Call once the list is safely in db. Without arguments, drops every unfinished read. */
export async function dropReadings(...kinds: Kind[]) {
  await chrome.storage.local.remove((kinds.length ? kinds : ['saved', 'following', 'followers'] as Kind[]).map(keyOf));
  if (!kinds.length || kinds.includes('following')) ui.unfinished = null;
}

/** One page, or undefined when the tab gave nothing: gone, navigated away, frozen, or the request failed in it. */
async function inject(tab: Tab, kind: Ask, next: string) {
  const page = chrome.scripting.executeScript({ target: { tabId: tab.id }, func: igPage, args: [kind, next] }) as Promise<{ result?: IgPage }[]>;
  // A frozen tab never answers; the race also lets Stop through at once.
  return Promise.race([page.then(([x]) => x.result ?? undefined, () => undefined), pause(HANG_MS).then(() => undefined)]);
}

type Get = (kind: Ask, next: string) => Promise<IgPage>;

/**
 * Runs `fn` with an Instagram tab. `get` retries lost connections and server errors, and throws on an Instagram limit,
 * a logout or a dead tab. Any other refusal comes back as `error`. `once` is a single try.
 */
async function withIg<T>(fn: (get: Get, once: (kind: Ask, next: string) => Promise<IgPage | undefined>) => Promise<T>): Promise<T> {
  let tab = await igTab();
  const once = async (kind: Ask, next: string) => {
    checkCancel();
    const page = await inject(tab, kind, next);
    checkCancel();
    return page;
  };
  const get: Get = async (kind, next) => {
    for (let tries = 0; ; tries++) {
      const page = await once(kind, next);
      if (page?.error === 'limited') throw new Notice(t('igLimited'), true);
      if (page?.error === 'not_logged_in') throw new Error(t('loginFirst'));
      if (page && (!/^HTTP 5|^no list/.test(page.error ?? '') || tries === RETRY_SECONDS.length)) return page;
      if (tries === RETRY_SECONDS.length) throw new Error(t('igFailed'));
      await pause(RETRY_SECONDS[tries] * 1000);
      checkCancel();
      const fresh = await igTab();
      // Ours is closed only while it still shows Instagram: the user may have taken it over for something else.
      if (tab.created && fresh.id !== tab.id) {
        const old = tab.id;
        chrome.tabs.get(old).then(x => { if (x.url?.startsWith('https://www.instagram.com/')) return chrome.tabs.remove(old); }).catch(() => {});
      }
      tab = { id: fresh.id, created: fresh.created || (fresh.id === tab.id && tab.created) };
    }
  };
  try {
    return await fn(get, once);
  } finally {
    if (tab.created) chrome.tabs.remove(tab.id).catch(() => {});
    else chrome.tabs.update(tab.id, { autoDiscardable: true }).catch(() => {});
  }
}

// ponytail: 2-5 s between requests, about a person scrolling. Don't shorten; IG rate-limits these endpoints.
const breathe = (n: number) => pause(2000 + Math.random() * 3000 + (n % REST_EVERY ? 0 : 20_000));

/**
 * Reads a list page by page until it reaches an id in `known`, runs out, or hits `maxPages`, and continues a read
 * that was cut off in the last week, or one that hit a lower `maxPages`.
 * Refuses any account but the one db holds.
 * `cut`: Instagram has more than was read. The caller drops the stored read with dropReadings() once db holds the list.
 */
export async function fromIg<R, S extends { id: string }>(kind: Kind, slim: (raw: R) => S, known: string[], maxPages: number,
  onPage: (n: number, total: number | undefined, capShare: number, resumed: boolean) => void): Promise<{ items: S[]; total?: number; cut: boolean; uid: string; pages: number }> {
  const seen = new Set(known);
  const blank = (): Reading<S> => ({ uid: '', updatedAt: Date.now(), pages: 0, items: [], next: '' });
  const stored = (await chrome.storage.local.get(keyOf(kind)))[keyOf(kind)] as Reading<S> | undefined;
  let r = stored && Date.now() - stored.updatedAt < (stored.done ? KEEP_DONE_MS : KEEP_MS) ? stored : blank();
  let resumed = r.pages > 0;
  await withIg(async (get, once) => {
    try {
      if (resumed) {
        const me = await once('me', '');
        // No answer proves nothing, so progress stays and each page checks the account. A complete list has no page left to check.
        if (!me?.uid && (r.done || r.pages >= maxPages)) throw new Error(t(me ? 'loginFirst' : 'igFailed'));
        if (me?.uid && me.uid !== r.uid) { r = blank(); resumed = false; }
      }
      if (resumed) onPage(r.items.length, r.total, r.pages / maxPages, true);
      while (!r.done && r.pages < maxPages) {
        const page = await get(kind, r.next);
        // Another account is logged in now, or IG no longer takes the old page position: start over.
        if ((resumed && page.error === 'HTTP 400') || (r.uid && page.uid && page.uid !== r.uid)) {
          r = blank();
          resumed = false;
          continue;
        }
        if (page.error) throw new Error(t('igRefused', page.error));
        // Mixed with another account's lists, the stored topics would be lost.
        if (db.lastSync.uid && page.uid !== db.lastSync.uid) throw new Notice(t('otherAccount'), true);
        resumed = false;
        const batch = (page.items as R[]).map(slim);
        const stop = batch.findIndex(x => seen.has(x.id));
        r.items.push(...(stop < 0 ? batch : batch.slice(0, stop)));
        r.uid = page.uid!;
        r.updatedAt = Date.now();
        r.total ??= page.total;
        r.pages++;
        r.done = stop >= 0 || !page.next || page.next === r.next;
        r.next = page.next ?? '';
        onPage(r.items.length, r.total, r.pages / maxPages, false);
        if (r.done) break;
        if (r.pages % SAVE_EVERY === 0) await keep(kind, r);
        await breathe(r.pages);
      }
    } finally {
      if (r.pages) await keep(kind, r);
    }
  });
  const items = uniqById(r.items);
  // IG's count includes deactivated accounts, so a small gap is normal.
  return { items, total: r.total, uid: r.uid, pages: r.pages, cut: !r.done || (!!r.total && r.total - items.length > Math.max(5, r.total * 0.05)) };
}

export type Person = { id: string; username: string };

/**
 * Looks each person up in the logged-in user's own follower list. `control` is a known follower, looked up first: when the
 * search misses even them, an empty result means nothing, so nobody is judged and this returns false.
 * It also returns false after REFUSED_IN_A_ROW refusals in a row.
 */
export const followsMe = (people: Person[], control: Person, onAnswer: (id: string, yes: boolean, uid: string) => Promise<void>) => withIg(async get => {
  const ask = (p: Person) => get('followsMe', `${p.id} ${p.username}`);
  if (!(await ask(control)).followsMe) return false;
  let refused = 0;
  for (const [i, p] of people.entries()) {
    await breathe(i + 1);
    const page = await ask(p);
    if (page.error) { if (++refused === REFUSED_IN_A_ROW) return false; continue; }
    refused = 0;
    await onAnswer(p.id, page.followsMe!, page.uid!);
  }
  return true;
});
