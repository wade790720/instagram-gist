import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowsRotateRight, Check, ChevronDown, Ellipsis, Gear, HeartCrack, LayoutCells, LayoutCellsLarge, LayoutColumns, Magnifier, Pencil, Sparkles, SquareCheck, Tags, TrashBin } from '@gravity-ui/icons';
import { Popover as PopoverPrimitive } from 'radix-ui';
import * as Core from '@/core';
import { deleteTopic, digestPicked, sortRest, sync } from '@/lib/actions';
import { t, when } from '@/lib/i18n';
import { db, emit, followersKnown, onCovers, save, setView, ui, type Tab } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TopicInput } from './Sidebar';
import { TopicDot } from './TopicDot';
import { onboarded } from './Welcome';

export function TopBar() {
  const { tab, q } = ui.view;
  const digests = Object.values(db.summaries).reduce((n, l) => n + l.length, 0);
  const tabs: [Tab, string, number][] = [
    ['saved', t('tabSaved'), db.saved.length],
    ['following', t('tabFollowing'), db.following.length],
    ['digests', t('tabBookmarks'), digests],
  ];
  const list = tab === 'following' || tab === 'saved';

  return (
    <header className="shrink-0 border-b bg-background">
      <div className="flex h-14 items-center gap-4 px-8 max-md:h-auto max-md:flex-wrap max-md:gap-x-2 max-md:px-4 max-md:pt-2.5">
        <div className="flex shrink-0 items-center gap-2.5">
          <img src="/icons/icon-48.png" alt="" className="size-6 rounded-md" />
          <span className="text-sm font-semibold max-sm:sr-only">{t('appShortName')}</span>
        </div>
        <nav aria-label={t('sections')} className="flex gap-6 self-stretch md:ms-4 max-md:order-last max-md:h-10 max-md:basis-full">
          {tabs.map(([id, label, n]) => (
            <button key={id} data-tour={id === 'following' ? 'following' : undefined} aria-current={tab === id ? 'page' : undefined} onClick={() => setView({ tab: id, cat: '' })}
              className={cn('relative flex h-full items-center gap-1.5 text-sm font-medium transition-colors duration-[120ms]',
                'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:transition-colors after:duration-[120ms]',
                tab === id ? 'text-foreground after:bg-foreground' : 'text-text-secondary after:bg-transparent hover:text-foreground')}>
              {label}<span className="text-xs tabular-nums text-muted-foreground">{n}</span>
            </button>
          ))}
        </nav>
        <span className="flex-1 max-md:hidden" />
        {list ? (
          <div className="relative w-72 min-w-0 shrink max-md:w-auto max-md:flex-1">
            <Magnifier className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={q} onChange={e => setView({ q: e.target.value })} placeholder={t('search')} aria-label={t('search')} className="!pl-9" />
          </div>
        ) : <span className="flex-1 md:hidden" />}
        <div className="flex shrink-0 items-center gap-1">
          <IconButton label={t('sync')} hint={t('lastSync', when(db.lastSync.saved), when(db.lastSync.following))} onClick={sync} busy={ui.busy}>
            <ArrowsRotateRight className={cn(ui.busy && 'animate-spin')} />
          </IconButton>
          <IconButton label={t('tabSettings')} onClick={() => setView({ tab: 'settings', cat: '' })} active={tab === 'settings'}>
            <Gear />
          </IconButton>
        </div>
      </div>
    </header>
  );
}

export function ContextBar() {
  const { tab, cat } = ui.view;
  const [editing, setEditing] = useState(false);
  const list = tab === 'following' || tab === 'saved' ? db[tab] : null;
  if (!list?.length) return null;
  if (tab === 'saved' && ui.picked) return <PickBar />;
  const untagged = list.filter(x => !x.cat).length;
  const noBack = tab === 'following' && followersKnown() && cat !== Core.friendsLabel(db.settings.lang) ? Core.noBackFriends(db.following, db.settings.lang).length : 0;

  return (
    <div className="flex shrink-0 items-center gap-2 px-8 pt-5 pb-4 max-lg:flex-wrap max-md:px-4">
      <div className={cn('flex min-w-0 flex-1 items-center gap-2', !onCovers() && 'max-lg:basis-full')}>
        {tab === 'saved' && cat && db.settings.savedView === 'topics' && (
          <Button variant="ghost" size="icon" aria-label={t('backToTopics')} title={t('backToTopics')} onClick={() => setView({ cat: '', q: '' })} className="-ms-2 shrink-0"><ArrowLeft /></Button>
        )}
        {editing && cat
          ? <div className="w-64"><TopicInput cat={cat} done={() => setEditing(false)} /></div>
          : onCovers()
            ? <h1 className="min-w-0 flex-1 text-lg font-semibold">{t('topicCount', Core.groupCounts(list).length)}</h1>
            : <TopicChips list={list} />}
      </div>
      {untagged > 0 && onboarded() && (
        <Button variant="outline" aria-disabled={ui.busy} onClick={sortRest}><Sparkles />{t('sortRest', untagged)}</Button>
      )}
      {tab === 'saved' && <Button variant="outline" onClick={() => { ui.picked = new Set(); emit(); }}><SquareCheck />{t('pickPosts')}</Button>}
      {tab === 'following' ? <FollowToggle /> : <SavedToggle />}
      <MoreMenu cat={cat} noBack={noBack} onEdit={() => setEditing(true)} />
    </div>
  );
}

const manageTopics = () => {
  setView({ tab: 'settings', cat: '' });
  requestAnimationFrame(() => document.getElementById('topics')?.scrollIntoView({ block: 'start' }));
};

function PickBar() {
  const { cat, q } = ui.view;
  const picked = ui.picked!;
  const shown = db.saved.filter(x => (!cat || x.cat === cat) && (!q || Core.matches(x, q)));
  const all = shown.length > 0 && shown.every(p => picked.has(p.id));
  const toggleAll = () => {
    const next = new Set(picked);
    for (const p of shown) if (all) next.delete(p.id); else next.add(p.id);
    ui.picked = next;
    emit();
  };
  const none = picked.size === 0;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 px-8 pt-5 pb-4 max-md:px-4">
      <label className="flex h-9 items-center gap-2 rounded-[calc(var(--radius)-2px)] border border-line-strong bg-card px-3 text-sm font-medium shadow-[var(--shadow-xs)]">
        <input type="checkbox" className="size-4 accent-primary" checked={all} onChange={toggleAll} />{t('pickAll', shown.length)}
      </label>
      <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">{t('pickedCount', picked.size)}</span>
      <span className="flex-1" />
      <Button variant="ghost" onClick={() => { ui.picked = null; emit(); }}>{t('cancel')}</Button>
      <Button aria-disabled={none || ui.busy || undefined} onClick={() => { if (!none) digestPicked([...picked]); }}><Sparkles />{t('digestPicked', picked.size)}</Button>
    </div>
  );
}

const setSavedView = (savedView: 'topics' | 'posts') => { db.settings.savedView = savedView; void save(); setView({ cat: '', q: '' }); };
const showAll = () => (ui.view.tab === 'saved' && !ui.picked ? setSavedView('posts') : setView({ cat: '' }));

const GAP = 8;
const chip = 'flex h-9 shrink-0 items-center gap-1.5 rounded-[calc(var(--radius)-2px)] border px-3 text-sm font-medium whitespace-nowrap shadow-[var(--shadow-xs)] max-sm:px-2.5 transition-[background-color,border-color,color] duration-[120ms] ease-[var(--ease-ui)]';
const chipOn = 'border-[var(--chip-on-line)] bg-[var(--chip-on)] text-foreground';
const chipOff = 'border-line-strong bg-card text-foreground hover:bg-row-hover data-[state=open]:bg-row-active';

function TopicChips({ list }: { list: Core.Item[] }) {
  const { cat } = ui.view;
  const all = Core.groupCounts(list);
  const row = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(all.length);
  const [tight, setTight] = useState(false);
  const sel = all.findIndex(([c]) => c === cat);
  const ordered = sel >= fit ? [all[sel], ...all.filter((_, j) => j !== sel)] : all;
  const order = ordered.map(([c]) => c).join('\n');

  useLayoutEffect(() => {
    const el = row.current!;
    const measure = () => {
      const w = (q: string) => el.querySelector<HTMLElement>(q)?.offsetWidth ?? 0;
      const widths = [...el.querySelectorAll<HTMLElement>('[data-topic]')].map(c => c.offsetWidth);
      const more = w('[data-more]') || 80;
      let used = w('[data-all]'), n = 0;
      for (; n < widths.length; n++) {
        const need = used + GAP + widths[n] + (n + 1 < widths.length ? GAP + more : 0);
        if (need > el.clientWidth) break;
        used += GAP + widths[n];
      }
      setFit(cat ? Math.max(n, 1) : n);
      setTight(!!cat && n === 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [order, cat]);

  const more = ordered.length - fit;
  return (
    <div ref={row} data-tour="topics" className="relative flex min-w-0 flex-1 items-center overflow-hidden py-px" style={{ gap: GAP }}>
      <button data-all onClick={showAll} aria-current={!cat || undefined} className={cn(chip, !cat ? chipOn : chipOff)}>
        {t('all')}<span className="text-xs tabular-nums text-muted-foreground">{list.length}</span>
      </button>
      {ordered.map(([c, n], j) => (
        <button key={c} data-topic onClick={() => setView({ cat: c })} aria-current={cat === c || undefined}
          {...(j >= fit && { inert: true, 'aria-hidden': true })}
          className={cn(chip, cat === c ? cn(chipOn, tight && 'min-w-0 shrink') : chipOff, j >= fit && 'invisible absolute top-0 left-0')}>
          <TopicDot cat={c} /><span className="truncate">{c}</span><span className="text-xs tabular-nums text-muted-foreground">{n}</span>
        </button>
      ))}
      {more > 0 && <TopicSwitcher list={list} more={more} />}
    </div>
  );
}

function TopicSwitcher({ list, more }: { list: Core.Item[]; more: number }) {
  const { cat } = ui.view;
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const all = Core.groupCounts(list);
  const shown = find.trim() ? all.filter(([c]) => c.toLowerCase().includes(find.trim().toLowerCase())) : all;
  const pick = (c: string) => { setView({ cat: c }); setOpen(false); };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={o => { setOpen(o); if (!o) setFind(''); }}>
      <PopoverPrimitive.Trigger data-more aria-label={t('moreTopics', more)} className={cn(chip, chipOff, 'gap-1 pe-2.5 max-sm:pe-2')}>
        <span className="max-sm:hidden">{t('moreTopics', more)}</span><span className="sm:hidden">+{more}</span>
        <ChevronDown className="size-4 opacity-60" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content align="end" sideOffset={6}
          className="z-50 flex w-72 flex-col rounded-[13px] border border-transparent bg-popover p-1 text-popover-foreground shadow-[var(--pop-shadow)]">
          <div className="relative mb-1">
            <Magnifier className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input autoFocus value={find} onChange={e => setFind(e.target.value)} placeholder={t('findTopic')} aria-label={t('findTopic')}
              onKeyDown={e => { if (e.key === 'Enter' && shown[0]) pick(shown[0][0]); }}
              className="h-9 w-full rounded-sm bg-transparent pr-2 pl-8 text-sm placeholder:text-muted-foreground focus-visible:outline-offset-0" />
          </div>
          <div className="-mx-1 mb-1 border-t" />
          <div className="scroll-fade flex max-h-[min(60vh,420px)] flex-col overflow-y-auto overscroll-contain">
            {shown.map(([c, n]) => <TopicOption key={c} cat={c} n={n} active={cat === c} onPick={() => pick(c)} />)}
            {!shown.length && <p className="px-2.5 py-6 text-center text-sm text-muted-foreground">{t('noTopicMatch')}</p>}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function TopicOption({ cat, n, active, onPick }: { cat: string; n: number; active: boolean; onPick: () => void }) {
  return (
    <button onClick={onPick} aria-current={active || undefined}
      className={cn('flex h-9 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-left text-sm transition-colors duration-[120ms] hover:bg-row-hover focus-visible:bg-row-hover', active && 'font-medium')}>
      <TopicDot cat={cat} />
      <span className="min-w-0 flex-1 truncate">{cat}</span>
      <span className="text-xs tabular-nums text-muted-foreground">{n}</span>
      <Check className={cn('size-4 shrink-0', !active && 'invisible')} />
    </button>
  );
}

function MoreMenu({ cat, noBack, onEdit }: { cat: string; noBack: number; onEdit: () => void }) {
  const editing = useRef(false);
  return (
    // modal={false}: "Delete" opens a confirm dialog, and a modal menu can leave the page unclickable.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('moreActions')} title={t('moreActions')} className="shrink-0 text-muted-foreground hover:text-foreground"><Ellipsis /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" onCloseAutoFocus={e => { if (editing.current) { e.preventDefault(); editing.current = false; } }}>
        {cat && <>
          <DropdownMenuItem disabled={ui.busy} onSelect={() => { editing.current = true; onEdit(); }}><Pencil />{t('renameCat', cat)}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" disabled={ui.busy} onSelect={() => deleteTopic(cat)}><TrashBin />{t('removeCat', cat)}</DropdownMenuItem>
          <DropdownMenuSeparator />
        </>}
        {noBack > 0 && <DropdownMenuItem onSelect={() => { ui.noBackOpen = true; emit(); }}><HeartCrack />{t('noBackButton', noBack)}</DropdownMenuItem>}
        <DropdownMenuItem onSelect={manageTopics}><Tags />{t('manageTopics')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function IconButton({ label, hint, onClick, busy, active, children }: { label: string; hint?: string; onClick: () => void; busy?: boolean; active?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" onClick={onClick} aria-disabled={busy || undefined} aria-label={label} aria-pressed={active}
          className={cn('shrink-0 text-text-secondary hover:text-foreground', active && 'bg-row-active text-foreground')}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}{hint && <span className="block opacity-75">{hint}</span>}</TooltipContent>
    </Tooltip>
  );
}

const setFollowView = (followView: 'grid' | 'compact') => { db.settings.followView = followView; void save(); emit(); };
const FollowToggle = () => (
  <ViewToggle value={db.settings.followView} onPick={setFollowView} options={[['grid', LayoutCellsLarge, t('viewGrid')], ['compact', LayoutCells, t('viewCompact')]]} />
);
const SavedToggle = () => (
  <ViewToggle value={onCovers() ? 'topics' : ui.view.cat ? null : 'posts'} onPick={setSavedView} options={[['topics', LayoutCellsLarge, t('viewTopics')], ['posts', LayoutColumns, t('viewPosts')]]} />
);

function ViewToggle<T extends string>({ value, onPick, options }: { value: T | null; onPick: (v: T) => void; options: [T, typeof LayoutCells, string][] }) {
  return (
    <div role="group" aria-label={t('viewAs')} className="flex h-9 shrink-0 items-center gap-0.5 rounded-[calc(var(--radius)-2px)] border border-line-strong bg-card p-0.5 shadow-[var(--shadow-xs)]">
      {options.map(([id, Icon, label]) => (
        <Button key={id} variant="ghost" size="icon-sm" aria-pressed={value === id} aria-label={label} title={label} onClick={() => onPick(id)}
          className={cn('!size-[30px] rounded-[5px]! text-muted-foreground hover:text-foreground', value === id && 'bg-row-active text-foreground hover:!bg-row-active')}><Icon className="size-4" /></Button>
      ))}
    </div>
  );
}
