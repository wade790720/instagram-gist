import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Copy, PlayFill } from '@gravity-ui/icons';
import type { Post } from '@/core';
import { t } from '@/lib/i18n';
import { db, emit, ui } from '@/lib/store';
import { useThumb } from '@/lib/thumbs';
import { cn } from '@/lib/utils';
import { Avatar, TopicPicker, useProgressive } from './ItemParts';
import { hueOf } from './TopicDot';

const MIN_COL_WIDTH = 240;
const GAP = 16;
const ratio = (p: Post) => Math.min(1.5, Math.max(0.75, p.w && p.h ? p.h / p.w : 1.25));

export function SavedGrid({ posts, cats }: { posts: Post[]; cats: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(4);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setCols(Math.max(1, Math.floor((e.contentRect.width + GAP) / (MIN_COL_WIDTH + GAP)))));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  const { n, sentinel } = useProgressive(posts.length, 40);

  const columns = Array.from({ length: cols }, () => ({ h: 0, items: [] as Post[] }));
  for (const p of posts.slice(0, n)) {
    const c = columns.reduce((a, b) => (b.h < a.h ? b : a));
    c.items.push(p);
    c.h += ratio(p);
  }

  return (
    <div ref={ref} className={cn('px-8 pt-2 pb-6 max-md:px-4', !ui.view.q && 'animate-in duration-150 fade-in-0')}>
      <div className="flex items-start" style={{ gap: GAP }}>
        {columns.map((c, i) => (
          <div key={i} className="flex min-w-0 flex-1 flex-col" style={{ gap: GAP }}>
            {c.items.map(p => <Card key={p.id} p={p} cats={cats} />)}
          </div>
        ))}
      </div>
      {sentinel}
    </div>
  );
}

function Card({ p, cats }: { p: Post; cats: string[] }) {
  const src = useThumb(p);
  const TypeIcon = p.type === 'video' ? PlayFill : p.type === 'carousel' ? Copy : null;
  const picking = !!ui.picked;
  const on = !!ui.picked?.has(p.id);
  const toggle = () => { if (!ui.picked) return; if (on) ui.picked.delete(p.id); else ui.picked.add(p.id); emit(); };
  return (
    <div className={cn('group tile relative overflow-hidden rounded-xl bg-muted transition-[box-shadow,scale] duration-[120ms] ease-[var(--ease-ui)] hover:shadow-[var(--shadow-border-hover)] active:scale-[.98]',
      on && 'shadow-[0_0_0_2px_var(--foreground)]! hover:shadow-[0_0_0_2px_var(--foreground)]!')} style={{ aspectRatio: `1 / ${ratio(p)}` }}>
      {src
        ? <img src={src} alt="" className="absolute inset-0 size-full rounded-[calc(var(--radius)+3px)] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" />
        : <div style={{ '--topic-hue': hueOf(p.cat ?? p.user) } as CSSProperties} className="topic-tint absolute inset-0 px-4 pt-13">
            <p className="line-clamp-5 text-base leading-7 font-medium [overflow-wrap:anywhere]">{p.caption || p.alt}</p>
          </div>}
      {picking
        ? <button role="checkbox" aria-checked={on} aria-label={t('pickPost', p.user)} onClick={toggle}
            className="absolute inset-0 z-30 rounded-xl focus-visible:outline-offset-[-2px]">
            <span className={cn('absolute top-3 left-3 grid size-6 place-items-center rounded-[0.375rem] border-2 shadow-md transition-colors duration-[120ms]',
              on ? 'border-white bg-primary text-primary-foreground' : 'border-white bg-black/30')}>
              {on && <Check className="size-4" />}
            </span>
          </button>
        : <a href={`https://www.instagram.com/p/${p.code}/`} target="_blank" rel="noreferrer" title={p.caption.slice(0, 200)}
            aria-label={t('openPost', p.user)} className="absolute inset-0 z-10 rounded-xl focus-visible:outline-offset-[-2px]" />}
      {TypeIcon && <TypeIcon aria-hidden className={cn('pointer-events-none absolute top-3 right-3 z-10 size-4', src ? 'text-white drop-shadow-md' : 'text-muted-foreground', TypeIcon === PlayFill && 'translate-x-px')} />}
      <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center gap-2 px-3 pb-3', src && 'bg-gradient-to-t from-black/75 via-black/45 to-transparent pt-8')}>
        <Avatar name={p.user} className={cn('size-6 text-[10px]', src && 'outline-white/10')} />
        <span className={cn('min-w-0 flex-1 truncate text-xs font-medium', src && 'text-white')}>@{p.user}</span>
      </div>
      {!picking && (
        <div data-tour="picker" className={cn('absolute top-3 left-3 z-20 transition-opacity duration-[120ms]',
          p.cat && !db.tourDue && '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100')}>
          <TopicPicker x={p} cats={cats} overlay={!!src} />
        </div>
      )}
    </div>
  );
}
