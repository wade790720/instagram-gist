import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUp } from '@gravity-ui/icons';
import { groupCounts, isUser, noBackFriends, uncheckedFriends, type Split, type User } from '@/core';
import { applySplit, applyTidy, cancelRun } from '@/lib/actions';
import { t, when } from '@/lib/i18n';
import { refreshModels } from '@/lib/gemini';
import { allItems, db, emit, ui, useStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DigestsView } from './components/Digests';
import { Avatar, useProgressive } from './components/ItemParts';
import { ListView } from './components/ListView';
import { SettingsView } from './components/SettingsView';
import { ContextBar, TopBar } from './components/TopBar';
import { TopicDot } from './components/TopicDot';
import { Tour } from './components/Tour';
import { onboarded, Welcome } from './components/Welcome';

export function App() {
  useStore();
  const { tab } = ui.view;
  const tour = !onboarded() || !allItems().length ? null : db.tourDue ? 'main' : tab === 'settings' && !db.settingsTourSeen ? 'settings' : null;
  const scroller = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(false);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [tab, ui.view.cat]);
  useEffect(() => { void refreshModels(); }, [db.settings.apiKey]);

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-screen flex-col overflow-hidden">
        <TopBar />
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {onboarded() && <ContextBar key={`${ui.view.tab}|${ui.view.cat}`} />}
          <div ref={scroller} data-scroller onScroll={e => setTop(e.currentTarget.scrollTop > e.currentTarget.clientHeight)}
            className="isolate flex-1 overflow-y-auto [scrollbar-gutter:stable]">
            {tab === 'following' || tab === 'saved'
              ? (onboarded() ? <ListView key={`${tab}|${ui.view.cat}|${ui.view.q}`} tab={tab} /> : <Welcome />)
              : tab === 'digests' ? <DigestsView /> : <SettingsView key="settings" />}
          </div>
          <RunPanel />
          <StatusBar />
          <Button variant="outline" size="icon" aria-label={t('backToTop')} title={t('backToTop')}
            onClick={() => scroller.current?.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
            className={cn('absolute right-8 bottom-14 rounded-full! border-transparent! shadow-[var(--pop-shadow)]! transition-[opacity,translate,scale,background-color]! max-md:right-4',
              top ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0')}>
            <ArrowUp />
          </Button>
        </main>
      </div>
      {tour && <Tour key={tour} name={tour} />}
      <AskDialog />
      <TidyDialog />
      <SplitDialog />
      <NoBackDialog />
    </TooltipProvider>
  );
}

function StatusBar() {
  return (
    <footer className="flex min-h-9 shrink-0 items-center gap-3 border-t px-8 py-1.5 text-xs max-md:px-4">
      <span role="status" className={cn('min-w-0 flex-1', ui.err ? 'text-destructive' : 'text-muted-foreground')}>{ui.busy ? '' : ui.status}</span>
    </footer>
  );
}

function eta(p: number) {
  const spent = Date.now() - ui.phaseAt;
  const gained = p - ui.phaseFrom;
  if (gained < 0.02 || spent < 3000) return '';
  const s = Math.round((spent / gained) * (1 - p) / 1000);
  return s < 60 ? t('etaSec', Math.max(s, 1)) : t('etaMin', Math.ceil(s / 60));
}

function RunPanel() {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!ui.busy) return;
    const id = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, [ui.busy]);
  if (!ui.busy) return null;
  const p = ui.progress;
  const stopping = !!ui.cancel?.signal.aborted;
  return (
    <div role="status" aria-live="polite"
      className="absolute bottom-12 left-1/2 z-30 flex w-[min(30rem,calc(100%-2rem))] -translate-x-1/2 flex-col gap-3 rounded-xl border border-transparent bg-popover p-4 shadow-[var(--pop-shadow)]">
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 pt-1.5 text-sm">{ui.status}</p>
        <Button variant="outline" aria-disabled={stopping || undefined} onClick={cancelRun}>{t('stopRun')}</Button>
      </div>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        {typeof p === 'number'
          ? <span className="absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-300" style={{ width: `${Math.round(p * 100)}%` }} />
          : <span className="absolute inset-y-0 w-1/3 animate-[indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-primary" />}
      </div>
      {typeof p === 'number' && (
        <p className="flex justify-between text-xs text-muted-foreground tabular-nums">
          <span>{Math.round(p * 100)}%</span><span>{eta(p)}</span>
        </p>
      )}
    </div>
  );
}

function TidyDialog() {
  const plan = ui.tidy;
  const [skip, setSkip] = useState<Set<string>>(new Set());
  useEffect(() => setSkip(new Set()), [plan]);
  const counts = Object.fromEntries(groupCounts(allItems()));
  const close = () => { ui.tidy = null; emit(); };
  const merges = plan?.merges.filter(([from]) => !skip.has(from)) ?? [];
  const gone = new Set(merges.map(([from]) => from));
  const toggle = (from: string) => setSkip(s => { const n = new Set(s); if (!n.delete(from)) n.add(from); return n; });

  return (
    <AlertDialog open={!!plan} onOpenChange={o => { if (!o) close(); }}>
      <AlertDialogContent className="flex max-h-[85dvh] flex-col">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-semibold">{t('tidy')}</AlertDialogTitle>
          <AlertDialogDescription>{plan?.merges.length ? t('tidyMergeHint') : t('tidyNoMerge')}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="scroll-fade -mx-6 flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-6">
        {plan?.merges.map(([from, to]) => (
          <label key={from} className="flex flex-wrap items-center gap-2">
            <input type="checkbox" className="size-4 accent-primary" checked={!skip.has(from)} onChange={() => toggle(from)} />
            <TopicDot cat={from} /><span>{from}</span><span className="text-xs text-muted-foreground tabular-nums">{counts[from]}</span>
            <ArrowRight className="size-4 text-muted-foreground" />
            <TopicDot cat={to} /><span>{to}</span><span className="text-xs text-muted-foreground tabular-nums">{counts[to]}</span>
          </label>
        ))}
        <div className="flex flex-col gap-1 border-t pt-3">
          <span className="text-xs text-muted-foreground">{t('tidyDefs')}</span>
          {Object.entries(plan?.defs ?? {}).filter(([c]) => !gone.has(c)).map(([c, d]) => (
            <p key={c}><span className="font-medium">{c}</span><span className="text-muted-foreground"> · {d}</span></p>
          ))}
        </div>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={close}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => plan && applyTidy(merges, plan.defs)}>{t('tidyApply')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const examples = (g: Split) => [...new Set(g.items.map(x => `@${isUser(x) ? x.username : x.user}`))].slice(0, 3).join(t('listComma'));

function SplitDialog() {
  const groups = ui.split;
  const [skip, setSkip] = useState<Set<string>>(new Set());
  useEffect(() => setSkip(new Set()), [groups]);
  const close = () => { ui.split = null; emit(); };
  const picked = groups?.filter(g => !skip.has(g.name)) ?? [];
  const toggle = (name: string) => setSkip(s => { const n = new Set(s); if (!n.delete(name)) n.add(name); return n; });

  return (
    <AlertDialog open={!!groups} onOpenChange={o => { if (!o) close(); }}>
      <AlertDialogContent className="flex max-h-[85dvh] flex-col">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-semibold">{t('split')}</AlertDialogTitle>
          <AlertDialogDescription>{t('splitHint')}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="scroll-fade -mx-6 flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-6">
          {groups?.map(g => (
            <label key={g.name} className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={!skip.has(g.name)} onChange={() => toggle(g.name)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 font-medium"><TopicDot cat={g.name} />{g.name}<span className="text-xs font-normal text-muted-foreground tabular-nums">{g.items.length}</span></span>
                {g.def && <span className="block">{g.def}</span>}
                <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{t('splitFrom', groupCounts(g.items).slice(0, 3).map(([c, n]) => `${c} ${n}`).join(t('listComma')), examples(g))}</span>
              </span>
            </label>
          ))}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={close}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction disabled={!picked.length} onClick={() => applySplit(picked)}>{t('splitApply', picked.length)}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function NoBackDialog() {
  const list = noBackFriends(db.following, db.settings.lang);
  const open = uncheckedFriends(db.following, db.settings.lang).length;
  return (
    <AlertDialog open={ui.noBackOpen} onOpenChange={o => { ui.noBackOpen = o; emit(); }}>
      <AlertDialogContent className="flex max-h-[85dvh] flex-col">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-semibold">{t('noBackTitle', list.length)}</AlertDialogTitle>
          <AlertDialogDescription>{t('noBackHelp', when(db.lastSync.following))}{open > 0 && ` ${t('noBackOpen', open)}`}</AlertDialogDescription>
        </AlertDialogHeader>
        <NoBackList list={list} />
        <AlertDialogFooter><AlertDialogCancel>{t('close')}</AlertDialogCancel></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function NoBackList({ list }: { list: User[] }) {
  const { n, sentinel } = useProgressive(list.length, 60);
  return (
    <div data-scroller className="scroll-fade -mx-3 min-h-0 overflow-y-auto overscroll-contain">
      <ul className="flex flex-col">
        {list.slice(0, n).map(u => (
          <li key={u.id}>
            <a href={`https://www.instagram.com/${u.username}/`} target="_blank" rel="noreferrer"
              className="flex items-center gap-3 rounded-sm px-3 py-2 hover:bg-row-hover focus-visible:outline-offset-[-2px]">
              <Avatar name={u.username} className="size-9" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="block text-sm font-medium">@{u.username}</span>
                {u.name && <span className="block text-xs text-muted-foreground">{u.name}</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {sentinel}
    </div>
  );
}

function AskDialog() {
  const a = ui.ask;
  const [text, setText] = useState('');
  useEffect(() => setText(''), [a]);
  const close = (accepted: boolean) => {
    if (a?.kind === 'confirm') a.resolve(accepted);
    else a?.resolve(accepted ? text.trim() || null : null);
    ui.ask = null;
    emit();
  };
  const ok = () => close(true);

  return (
    <AlertDialog open={!!a} onOpenChange={o => { if (!o) close(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-semibold">{a?.title ?? a?.ok}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-wrap">{a?.msg}</AlertDialogDescription>
        </AlertDialogHeader>
        {a?.kind === 'text' && (
          <Input autoFocus value={text} onChange={e => setText(e.target.value)} aria-label={a.msg}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } }} />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => close(false)}>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={ok} variant={a?.kind === 'confirm' && a.danger ? 'destructive' : 'default'}>{a?.ok}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
