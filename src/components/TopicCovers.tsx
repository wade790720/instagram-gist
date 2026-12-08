import type { CSSProperties } from 'react';
import { Sparkles } from '@gravity-ui/icons';
import { groupCounts, type Post } from '@/core';
import { t } from '@/lib/i18n';
import { db, setView } from '@/lib/store';
import { useThumb } from '@/lib/thumbs';
import { cn } from '@/lib/utils';
import { hueOf } from './TopicDot';

export function TopicCovers() {
  const covers = new Map<string, Post[]>();
  for (const p of db.saved) {
    if (!p.cat || !p.thumb) continue;
    const posts = covers.get(p.cat) ?? [];
    if (posts.length < 3) covers.set(p.cat, [...posts, p]);
  }
  return (
    <ul className="grid animate-in grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-x-5 gap-y-7 px-8 pt-2 pb-8 duration-150 fade-in-0 max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-5 max-md:px-4">
      {groupCounts(db.saved).map(([c, n], i) => (
        <li key={c}>
          <button type="button" data-tour={i ? undefined : 'topics'} onClick={() => setView({ cat: c })}
            className="group block w-full rounded-xl text-left transition-[scale] duration-[120ms] ease-[var(--ease-ui)] active:scale-[.98]">
            <span aria-hidden style={{ '--topic-hue': hueOf(c) } as CSSProperties} className="topic-tint relative grid aspect-[4/3] grid-cols-3 grid-rows-2 gap-0.5 overflow-hidden rounded-xl">
              {covers.get(c)?.map((p, k, all) => <Tile key={p.id} p={p} className={TILES[all.length - 1][k]} />)}
              {!covers.has(c) && <span className="col-span-3 row-span-2 grid place-items-center text-4xl font-semibold">{[...c][0]}</span>}
              <span className="absolute inset-0 rounded-xl outline outline-1 -outline-offset-1 outline-black/10 transition-colors duration-[120ms] group-hover:bg-white/10 dark:outline-white/10" />
            </span>
            <span className="mt-2.5 flex items-center gap-2 px-0.5">
              <span className="min-w-0 truncate font-medium">{c}</span>
              {!!db.summaries[c]?.length && <Sparkles role="img" aria-label={t('hasDigest')} className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className="ms-auto text-xs text-muted-foreground tabular-nums">{n}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const TILES = [
  ['col-span-3 row-span-2'],
  ['col-span-2 row-span-2', 'row-span-2'],
  ['col-span-2 row-span-2', '', ''],
];

function Tile({ p, className }: { p: Post; className: string }) {
  const src = useThumb(p);
  return <span className={cn('relative min-h-0 min-w-0', className)}>{src && <img src={src} alt="" className="absolute inset-0 size-full object-cover" />}</span>;
}
