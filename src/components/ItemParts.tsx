import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, ChevronDown, Plus } from '@gravity-ui/icons';
import type { Item } from '@/core';
import { moveItem } from '@/lib/actions';
import { t } from '@/lib/i18n';
import { useAvatar } from '@/lib/thumbs';
import { cn } from '@/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { TopicDot } from './TopicDot';

export function Avatar({ name, className }: { name: string; className?: string }) {
  const src = useAvatar(name);
  return src
    ? <img src={src} alt="" className={cn('size-7 shrink-0 rounded-full object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10', className)} />
    : <span aria-hidden style={{ '--avatar-hue': hue(name) } as CSSProperties}
        className={cn('avatar-letter grid size-7 shrink-0 place-items-center rounded-full text-xs font-medium uppercase', className)}>{name.slice(0, 1)}</span>;
}

// 同名同色，和創作者精選的 CreatorSwitcher 同一條公式
const hue = (s: string) => (40 + [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 330, 7)) % 360;

// modal={false}: a modal menu that opens a dialog ("New topic…") can leave the page unclickable.
export function TopicPicker({ x, cats, overlay, className }: { x: Item; cats: string[]; overlay?: boolean; className?: string }) {
  // 'cold' is a plain button: mounting the Radix menu up front made 600 cards render 6x slower (727 vs 117 ms, dev build).
  const [menu, setMenu] = useState<'cold' | 'open' | 'closed'>('cold');
  const cls = cn(
    // One shape everywhere; only the fill changes so the label stays legible on a photo.
    'group/p flex h-7 max-w-36 shrink-0 items-center gap-1.5 rounded-md ps-2 pe-1.5 text-xs font-medium transition-[background-color,color,scale] duration-[120ms] ease-[var(--ease-ui)] active:scale-[.98]',
    overlay
      ? 'bg-black/35 text-white backdrop-blur-sm hover:bg-black/50 data-[state=open]:bg-black/50'
      : 'bg-row-hover text-text-secondary hover:bg-row-active hover:text-foreground data-[state=open]:bg-row-active data-[state=open]:text-foreground',
    className,
  );
  const label = <>
    <TopicDot cat={x.cat} />
    <span className="min-w-0 flex-1 truncate text-left">{x.cat || t('unsorted')}</span>
    <ChevronDown className="size-3.5 shrink-0 opacity-60" />
  </>;

  // Once mounted, Radix toggles on pointer down; an onClick of our own would reopen the menu it just closed.
  const trigger = <button type="button" className={cls} aria-label={`${x.cat || t('unsorted')}, ${t('moveTo')}`} aria-haspopup="menu" onClick={menu === 'cold' ? () => setMenu('open') : undefined}>{label}</button>;
  if (menu === 'cold') return trigger;
  return (
    <DropdownMenu open={menu === 'open'} onOpenChange={o => setMenu(o ? 'open' : 'closed')} modal={false}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-48 overflow-y-auto overscroll-contain">
        {cats.map(c => (
          <DropdownMenuItem key={c} onSelect={() => moveItem(x, c)}>
            <TopicDot cat={c} />
            <span className="min-w-0 flex-1 truncate">{c}</span>
            {c === x.cat && <Check className="text-muted-foreground" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => moveItem(x, null)}><Plus />{t('newCat').replace(/^[＋+]\s*/, '')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function useProgressive(total: number, step: number) {
  const [n, setN] = useState(step);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Re-created after each growth: a sentinel that is still in range fires again at once.
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setN(v => v + step); },
      { root: el.closest('[data-scroller]'), rootMargin: '0px 0px 800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [n, step]);
  return { n, sentinel: n < total ? <div ref={ref} aria-hidden className="h-px" /> : null };
}
