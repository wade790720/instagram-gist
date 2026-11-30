import { checkCancel, pause } from './gemini';
import { t } from './i18n';

type Kind = 'saved' | 'following' | 'followers';
interface IgPage { error?: string; items: unknown[]; next?: string; total?: number }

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
      await fetch(`/api/v1/users/${uid}/info/`, { headers }).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
    total = kind === 'following' ? info.user?.following_count : info.user?.follower_count;
  }
  const q = maxId ? 'max_id=' + encodeURIComponent(maxId) : '';
  const url = kind === 'saved' ? `/api/v1/feed/saved/posts/?${q}` : `/api/v1/friendships/${uid}/${kind}/?count=50&${q}`;
  const r = await fetch(url, { headers });
  if (!r.ok) return { error: 'HTTP ' + r.status, items: [] };
  const j = await r.json();
  const items = kind === 'saved' ? (j.items || []).map((i: { media?: unknown }) => i.media).filter(Boolean) : j.users || [];
  return { items, next: j.next_max_id || undefined, total };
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

/**
 * Reads a list page by page until it reaches an item already in `known`, runs out, or hits `maxPages`.
 * `onPage` gets the running count, IG's total for follow lists, and the share of the page cap used,
 * which is the real end for accounts bigger than the cap.
 */
export async function fromIg<T>(kind: Kind, known: string[], maxPages: number, onPage: (n: number, total: number | undefined, capShare: number) => void): Promise<T[]> {
  const seen = new Set(known);
  const items: unknown[] = [];
  let tab = await igTab();
  let total: number | undefined;
  try {
    let next = '';
    for (let page = 0; page < maxPages; page++) {
      checkCancel();
      let result: IgPage | undefined;
      try {
        [{ result }] = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: igPage, args: [kind, next] })) as { result?: IgPage }[];
      } catch (e) {
        // IG sometimes reloads its own page mid-read ("Frame with ID 0 was removed"); wait for it and retry the page once.
        if (!/frame|no tab/i.test((e as Error).message)) throw e;
        // The replacement may be another tab: close ours only if we opened it, and never the user's.
        const fresh = await igTab();
        if (tab.created && fresh.id !== tab.id) chrome.tabs.remove(tab.id).catch(() => {});
        tab = { id: fresh.id, created: fresh.created || (fresh.id === tab.id && tab.created) };
        [{ result }] = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: igPage, args: [kind, next] })) as { result?: IgPage }[];
      }
      // Chrome has no InjectionResult.error: if igPage throws, result is just null.
      if (!result) throw new Error(t('igFailed'));
      if (result.error) throw new Error(result.error === 'not_logged_in' ? t('loginFirst') : t('igRefused', result.error));
      total ??= result.total;
      const batch = result.items as { id?: string; pk?: string | number }[];
      const stop = batch.findIndex(x => seen.has(String(x.id ?? x.pk).split('_')[0])); // same rule as core idOf
      items.push(...(stop < 0 ? batch : batch.slice(0, stop)));
      onPage(items.length, total, (page + 1) / maxPages);
      if (stop >= 0 || !result.next) break;
      next = result.next;
      // ponytail: 2-5 s between pages, about a person scrolling. Don't shorten; IG rate-limits list endpoints.
      await pause(2000 + Math.random() * 3000);
    }
  } finally {
    if (tab.created) chrome.tabs.remove(tab.id).catch(() => {});
    else chrome.tabs.update(tab.id, { autoDiscardable: true }).catch(() => {});
  }
  return items as T[];
}
