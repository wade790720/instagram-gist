import { useEffect, useState } from 'react';
import type { Post } from '@/core';
import { t } from './i18n';
import { db, emit, progress, ui } from './store';

const CACHE = 'thumbs';
const key = (id: string) => `https://ig-sorter.invalid/thumb/${id}`;
// Usernames never hold a slash, so avatars cannot collide with covers.
const avatarKey = (name: string) => key(`avatar/${name}`);

const REPORT_MS = 200; // each report redraws the whole page

// ponytail: 12 at a time (avatars and covers together), no pauses; the CDN is not the rate-limited API.
export async function pool<T>(todo: T[], job: (x: T) => Promise<void>, label: string) {
  const total = todo.length;
  let done = 0;
  let reported = performance.now();
  if (total) progress(0, t(label, 0, total));
  const lane = async () => {
    for (let x; !ui.cancel?.signal.aborted && (x = todo.pop()) !== undefined; ) {
      try { await job(x); } catch {}
      if (++done < total && performance.now() - reported < REPORT_MS) continue;
      reported = performance.now();
      progress(done / total, t(label, done, total));
    }
  };
  await Promise.all(Array.from({ length: 12 }, lane));
  return total;
}

// IG's CDN blocks <img> on other sites and its URLs expire, so sync downloads each avatar and cover
// once while its URL is fresh (host_permissions allow the fetch).
export async function imageJobs() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  const covers = new Set(db.saved.map(p => key(p.id)));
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

export async function moveAvatars(old: Record<string, string>) {
  const cache = await caches.open(CACHE);
  for (const [name, data] of Object.entries(old)) try { await cache.put(avatarKey(name), await fetch(data)); } catch {}
  await chrome.storage.local.remove(['avatars']);
  ui.thumbsVersion++;
  emit();
}

export async function putCover(id: string, r: Response) {
  await (await caches.open(CACHE)).put(key(id), r);
}

export const clearThumbs = () => {
  for (const i of loaded.values()) URL.revokeObjectURL(i.url);
  loaded.clear();
  return caches.delete(CACHE);
};

export const useThumb = (p: Post) => useCached(key(p.id));
export const useAvatar = (name: string) => useCached(avatarKey(name));

// Images stay loaded for a while after they leave the page, so a search or a tab switch does not blank them.
interface Loaded { url: string; users: number }
const MAX_IDLE = 400;
const loaded = new Map<string, Loaded>();
function keep(k: string, b: Blob) {
  const image = { url: URL.createObjectURL(b), users: 0 };
  loaded.set(k, image);
  for (const [old, i] of [...loaded].filter(([, i]) => !i.users).slice(0, -MAX_IDLE)) {
    URL.revokeObjectURL(i.url);
    loaded.delete(old);
  }
  return image;
}

function useCached(k: string) {
  const [src, setSrc] = useState(() => loaded.get(k)?.url);
  const version = ui.thumbsVersion;
  useEffect(() => {
    let image: Loaded | undefined;
    let live = true;
    const take = (i: Loaded) => { image = i; i.users++; setSrc(i.url); };
    const ready = loaded.get(k);
    if (ready) take(ready);
    else void caches.open(CACHE).then(c => c.match(k)).then(r => r?.blob()).then(b => { if (b && live) take(loaded.get(k) ?? keep(k, b)); });
    return () => {
      live = false;
      if (!image) return;
      image.users--;
      // Back of the line: the longest unused goes first.
      if (loaded.get(k) === image) { loaded.delete(k); loaded.set(k, image); }
    };
  }, [k, version]);
  return src;
}
