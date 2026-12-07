import { useEffect, useState } from 'react';
import type { Post } from '@/core';
import { t } from './i18n';
import { db, progress, ui } from './store';

const CACHE = 'thumbs';
const key = (id: string) => `https://ig-sorter.invalid/thumb/${id}`;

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

// Same reason as avatars: IG's CDN blocks <img> on other sites and its URLs expire, so sync
// downloads each cover once while its URL is fresh (host_permissions allow the fetch).
export async function coverJobs() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  const have = new Set(keys.map(r => r.url));
  const wanted = new Set(db.saved.map(p => key(p.id)));
  await Promise.all(keys.filter(r => !wanted.has(r.url)).map(r => cache.delete(r)));
  return db.saved.filter(p => p.thumb && !have.has(key(p.id))).map(p => async () => {
    const r = await fetch(p.thumb, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (r.ok) await putCover(p.id, r);
  });
}

/** The only writer of the cover cache: sync uses it, and the dev mock seeds its covers with it. */
export async function putCover(id: string, r: Response) {
  await (await caches.open(CACHE)).put(key(id), r);
}

export const clearThumbs = () => caches.delete(CACHE);

export function useThumb(p: Post) {
  const [src, setSrc] = useState<string>();
  const version = ui.thumbsVersion;
  useEffect(() => {
    let url: string | undefined;
    let live = true;
    caches.open(CACHE).then(c => c.match(key(p.id))).then(r => r?.blob()).then(b => {
      if (b && live) setSrc((url = URL.createObjectURL(b)));
    });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [p.id, version]);
  return src;
}
