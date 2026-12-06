import { uniqById } from '@/core';
import { checkCancel, Notice, pause } from './gemini';
import { t } from './i18n';
import { ui } from './store';

type Kind = 'saved' | 'following' | 'followers';
interface IgPage { error?: string; items: unknown[]; next?: string; total?: number; uid?: string }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Injected into an instagram.com tab: same origin, so the user's own login applies and
// we never see their password. Must be self-contained: chrome.scripting serializes only this
// function's source, so no outer variables, imports or helpers.
// One page per call, so the extension drives the loop and can report progress and stop on Cancel.
async function igPage(kind: Kind, maxId: string): Promise<IgPage> {
  const cookie = (n: string) => document.cookie.match('(?:^|; )' + n + '=([^;]*)')?.[1];
  const headers = { 'X-IG-App-ID': '936619743392459', 'X-CSRFToken': cookie('csrftoken') || '', 'X-Requested-With': 'XMLHttpRequest' };
  let uid: string | null | undefined = cookie('ds_user_id');
  if (!uid) {
    const r = await fetch('/api/v1/accounts/current_user/?edit=true', { headers });
    // Logged out, IG can answer with the HTML login page instead of JSON.
    uid = r.ok ? (await r.json().catch(() => ({}))).user?.pk : null;
  }
  if (!uid) return { error: 'not_logged_in', items: [] };

  // The first page of a follow list also reads the account's counts, so progress can show a percentage.
  // IG gives no count for saved posts.
  let total: number | undefined;
  if (!maxId && kind !== 'saved') {
    const info: { user?: { following_count?: number; follower_count?: number } } =
      await fetch(`/api/v1/users/${uid}/info/`, { headers, signal: AbortSignal.timeout(20_000) }).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
    total = kind === 'following' ? info.user?.following_count : info.user?.follower_count;
  }
  const q = maxId ? 'max_id=' + encodeURIComponent(maxId) : '';
  const url = kind === 'saved' ? `/api/v1/feed/saved/posts/?${q}` : `/api/v1/friendships/${uid}/${kind}/?count=50&${q}`;
  // A request left hanging by a sleeping computer would otherwise never end.
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) {
    const limited = r.status === 429 || /wait a few minutes/i.test(await r.text().catch(() => ''));
    return { error: limited ? 'limited' : 'HTTP ' + r.status, items: [] };
  }
  const j = await r.json();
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
interface Reading<S> { uid: string; startedAt: number; pages: number; items: S[]; next: string; total?: number; done?: boolean }
const keyOf = (kind: Kind) => `reading:${kind}`;
const KEEP_MS = 864e5;
const SAVE_EVERY = 10;
const RETRY_SECONDS = [10, 30, 60];
const REST_EVERY = 50;

async function keep(kind: Kind, r: Reading<unknown>) {
  await chrome.storage.local.set({ [keyOf(kind)]: r });
  if (kind === 'following') ui.unfinished = { n: r.items.length, total: r.total };
}

/** Call once the list is safely in db. Without arguments, drops every unfinished read. */
export async function dropReadings(...kinds: Kind[]) {
  await chrome.storage.local.remove((kinds.length ? kinds : ['saved', 'following', 'followers'] as Kind[]).map(keyOf));
  if (!kinds.length || kinds.includes('following')) ui.unfinished = null;
}

async function inject(tab: Tab, kind: Kind, next: string) {
  const [{ result }] = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: igPage, args: [kind, next] })) as { result?: IgPage }[];
  return result;
}

/**
 * Reads a list page by page until it reaches an id in `known`, runs out, or hits `maxPages`, and continues a read
 * that was cut off in the last day. Lost connections and server errors are retried; an Instagram limit stops the read.
 * `cut`: Instagram has more than was read. The caller drops the stored read with dropReadings() once db holds the list.
 */
export async function fromIg<R, S extends { id: string }>(kind: Kind, slim: (raw: R) => S, known: string[], maxPages: number,
  onPage: (n: number, total: number | undefined, capShare: number, resumed: boolean) => void): Promise<{ items: S[]; total?: number; cut: boolean }> {
  const seen = new Set(known);
  const blank = (): Reading<S> => ({ uid: '', startedAt: Date.now(), pages: 0, items: [], next: '' });
  const stored = (await chrome.storage.local.get(keyOf(kind)))[keyOf(kind)] as Reading<S> | undefined;
  let r = stored && Date.now() - stored.startedAt < KEEP_MS ? stored : blank();
  let resumed = r.pages > 0;
  if (resumed) onPage(r.items.length, r.total, r.pages / maxPages, true);
  let tab = await igTab();
  try {
    for (let tries = 0; !r.done && r.pages < maxPages;) {
      checkCancel();
      let page: IgPage | undefined;
      try {
        page = await inject(tab, kind, r.next);
      } catch (e) {
        // IG sometimes reloads its own page mid-read ("Frame with ID 0 was removed"), or the tab was closed.
        if (!/frame|no tab/i.test((e as Error).message)) throw e;
        // The replacement may be another tab: close ours only if we opened it, and never the user's.
        const fresh = await igTab();
        if (tab.created && fresh.id !== tab.id) chrome.tabs.remove(tab.id).catch(() => {});
        tab = { id: fresh.id, created: fresh.created || (fresh.id === tab.id && tab.created) };
      }
      // Another account is logged in now, or IG no longer takes the old page position: start over.
      if (resumed && (page?.error === 'HTTP 400' || (page?.uid && page.uid !== r.uid))) {
        r = blank();
        resumed = false;
        continue;
      }
      // No result: the fetch in the tab failed or the tab went away.
      if (!page || /^HTTP 5/.test(page.error ?? '')) {
        if (tries === RETRY_SECONDS.length) throw new Error(page ? t('igRefused', page.error!) : t('igFailed'));
        await pause(RETRY_SECONDS[tries++] * 1000);
        continue;
      }
      if (page.error === 'limited') throw new Notice(t('igLimited'), true);
      if (page.error) throw new Error(page.error === 'not_logged_in' ? t('loginFirst') : t('igRefused', page.error));
      tries = 0;
      resumed = false;
      const batch = (page.items as R[]).map(slim);
      const stop = batch.findIndex(x => seen.has(x.id));
      r.items.push(...(stop < 0 ? batch : batch.slice(0, stop)));
      r.uid = page.uid!;
      r.total ??= page.total;
      r.pages++;
      r.done = stop >= 0 || !page.next || page.next === r.next;
      r.next = page.next ?? '';
      onPage(r.items.length, r.total, r.pages / maxPages, false);
      if (r.done) break;
      if (r.pages % SAVE_EVERY === 0) await keep(kind, r);
      // ponytail: 2-5 s between pages, about a person scrolling. Don't shorten; IG rate-limits list endpoints.
      await pause(2000 + Math.random() * 3000 + (r.pages % REST_EVERY ? 0 : 20_000));
    }
  } finally {
    if (r.pages) await keep(kind, r);
    if (tab.created) chrome.tabs.remove(tab.id).catch(() => {});
    else chrome.tabs.update(tab.id, { autoDiscardable: true }).catch(() => {});
  }
  const items = uniqById(r.items);
  // IG's count includes deactivated accounts, so a small gap is normal.
  return { items, total: r.total, cut: !r.done || (!!r.total && items.length < r.total * 0.9) };
}
