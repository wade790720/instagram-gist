import { useEffect, useState } from 'react';
import type { Post } from '@/core';
import { t } from './i18n';
import { db, emit, progress, ui } from './store';

const CACHE = 'thumbs';
const key = (id: string) => `https://ig-sorter.invalid/thumb/${id}`;
// Usernames never hold a slash, so avatars cannot collide with covers.
const avatarKey = (name: string) => key(`avatar/${name}`);

// ponytail: 12 at a time (avatars and covers together), no pauses; the CDN is not the rate-limited API.
export async function pool<T>(todo: T[], job: (x: T) => Promise<void>, label: string) {
  const total = todo.length;
  let done = 0;
  if (total) progress(0, t(label, 0, total));
  const lane = async () => {
    for (let x; !ui.cancel?.signal.aborted && (x = todo.pop()) !== undefined; ) {
      try { await job(x); } catch {}
      progress(++done / total, t(label, done, total));
    }
  };
  await Promise.all(Array.from({ length: 12 }, lane));
  return total;
}

// IG's CDN blocks <img> on other sites and its URLs expire, so sync downloads each avatar and cover
// once while its URL is fresh (host_permissions allow the fetch).
// ponytail: never refreshed once stored; a changed avatar stays old until "Delete all data".
export async function imageJobs() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  const covers = new Set(db.saved.map(p => key(p.id)));
  // Covers of removed posts go. Avatars share the cache and stay.
  await Promise.all(keys.filter(r => !covers.has(r.url) && !r.url.startsWith(avatarKey(''))).map(r => cache.delete(r)));
  const have = new Set(keys.map(r => r.url));
  const want = new Map<string, string>();
  for (const u of db.following) if (u.pic) want.set(avatarKey(u.username), u.pic);
  for (const p of db.saved) {
    if (p.pic && p.user) want.set(avatarKey(p.user), p.pic);
    if (p.thumb) want.set(key(p.id), p.thumb);
  }
  return [...want].filter(([k]) => !have.has(new URL(k).href)).map(([k, url]) => async () => {
    const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30_000) });
    if (r.ok) await cache.put(k, r);
  });
}

/** Avatars used to sit in one storage entry that every page open read whole: 79 MB for 7,500 follows. */
export async function moveAvatars(old: Record<string, string>) {
  const cache = await caches.open(CACHE);
  for (const [name, data] of Object.entries(old)) try { await cache.put(avatarKey(name), await fetch(data)); } catch { /* one bad picture must not block the rest */ }
  await chrome.storage.local.remove(['avatars']);
  ui.thumbsVersion++;
  emit();
}

/** For the dev mock's sample covers. */
export async function putCover(id: string, r: Response) {
  await (await caches.open(CACHE)).put(key(id), r);
}

export const clearThumbs = () => caches.delete(CACHE);

export const useThumb = (p: Post) => useCached(key(p.id));
export const useAvatar = (name: string) => useCached(avatarKey(name));

function useCached(k: string) {
  const [src, setSrc] = useState<string>();
  const version = ui.thumbsVersion;
  useEffect(() => {
    let url: string | undefined;
    let live = true;
    caches.open(CACHE).then(c => c.match(k)).then(r => r?.blob()).then(b => {
      if (b && live) setSrc((url = URL.createObjectURL(b)));
    });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [k, version]);
  return src;
}
