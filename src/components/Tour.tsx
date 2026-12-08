import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import * as Core from '@/core';
import { endTour } from '@/lib/actions';
import { t } from '@/lib/i18n';
import { db, setView, ui } from '@/lib/store';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

interface Stop { key: string; target: string; view?: () => Partial<typeof ui.view>; needsSync?: boolean; align?: 'end' }
export type TourName = 'main' | 'settings';

const topicToDigest = () => {
  const topics = Core.groupCounts(db.saved).map(([c]) => c).filter(c => c !== Core.friendsLabel(db.settings.lang));
  return topics.find(c => !db.summaries[c]?.some(d => !d.picked)) ?? topics[0];
};
const firstList = () => ({ tab: db.saved.length ? 'saved' as const : 'following' as const, cat: '', q: '' });

const STOPS: Record<TourName, Stop[]> = {
  main: [
    { key: 'tourFilter', target: 'topics', view: firstList },
    { key: 'tourMove', target: 'picker', view: () => ({ ...firstList(), cat: Core.groupCounts(db.saved)[0]?.[0] ?? '' }) },
    { key: 'tourDigest', target: 'digest', view: () => ({ tab: 'saved', cat: topicToDigest(), q: '' }), needsSync: true, align: 'end' },
    { key: 'tourNoBack', target: 'following', needsSync: true },
  ],
  settings: [
    { key: 'tourTopics', target: 'topic-row', view: () => ({ section: 'topics' }) },
    { key: 'tourData', target: 'topic-tools' },
    { key: 'tourSupport', target: 'support', view: () => ({ section: 'support' }) },
  ],
};
export const TOUR_TITLES = STOPS.main.map(s => `${s.key}Title`);

export function Tour({ name }: { name: TourName }) {
  const [stops] = useState(() => STOPS[name].filter(s => s.target !== 'digest' || topicToDigest()));
  const [i, setI] = useState(name === 'main' && db.tourDue === 'intro' ? -1 : 0);
  const end = () => void endTour(name);
  if (ui.noBackOpen || ui.ask || ui.tidy || ui.split) return null;
  if (i < 0) return <Intro steps={stops.length} onStart={() => setI(0)} onSkip={end} />;
  return <Spotlight stop={stops[i]} n={i + 1} total={stops.length} onNext={i + 1 < stops.length ? () => setI(i + 1) : undefined} onEnd={end} />;
}

function Intro({ steps, onStart, onSkip }: { steps: number; onStart: () => void; onSkip: () => void }) {
  const start = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog open>
      <AlertDialogContent onEscapeKeyDown={onSkip} onOpenAutoFocus={e => { e.preventDefault(); start.current?.focus(); }}>
        <AlertDialogHeader className="place-items-center! text-center!">
          <img src="/icons/icon-128.png" alt="" className="mx-auto mb-2 size-16" />
          <AlertDialogTitle className="text-lg font-semibold">{t('tourIntroTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('tourIntro', steps)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="sm:justify-center">
          <AlertDialogCancel onClick={onSkip}>{t('tourSkip')}</AlertDialogCancel>
          <AlertDialogAction ref={start} onClick={onStart}>{t('tourStart')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const PAD = 6;

function Spotlight({ stop, n, total, onNext, onEnd }: { stop: Stop; n: number; total: number; onNext?: () => void; onEnd: () => void }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const light = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (stop.view) setView(stop.view()); }, [stop]);
  useLayoutEffect(() => { setTarget(document.querySelector<HTMLElement>(`[data-tour="${stop.target}"]`)); });
  useLayoutEffect(() => {
    if (!target) return;
    let frame = 0;
    const follow = () => {
      const pane = target.closest('[data-scroller]')?.getBoundingClientRect();
      let r = target.getBoundingClientRect();
      if (pane && (r.top < pane.top || r.bottom > pane.bottom)) {
        target.scrollIntoView({ block: 'center' });
        r = target.getBoundingClientRect();
      }
      Object.assign(light.current!.style, { left: `${r.left - PAD}px`, top: `${r.top - PAD}px`, width: `${r.width + 2 * PAD}px`, height: `${r.height + 2 * PAD}px` });
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [target]);

  if (!target) return null;
  return (
    <PopoverPrimitive.Root open modal onOpenChange={open => { if (!open) onEnd(); }}>
      <div ref={light} aria-hidden
        className="pointer-events-none fixed z-40 rounded-xl border-2 border-white shadow-[0_0_0_200vmax_rgb(0_0_0/0.7)] transition-[left,top,width,height] duration-200 ease-[var(--ease-ui)]" />
      <PopoverPrimitive.Anchor virtualRef={{ current: target }} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content side="bottom" align={stop.align ?? 'start'} sideOffset={PAD + 10} collisionPadding={16} aria-labelledby="tour-title" aria-describedby="tour-text"
          onOpenAutoFocus={e => { e.preventDefault(); next.current?.focus(); }}
          onInteractOutside={e => e.preventDefault()}
          className="z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-xl border border-transparent bg-popover p-4 text-popover-foreground shadow-[var(--pop-shadow)]">
          <div aria-live="polite" className="flex flex-col gap-1">
            <p id="tour-title" className="text-base font-semibold">{t(`${stop.key}Title`)}</p>
            <p id="tour-text" className="text-sm text-text-secondary">{t(stop.key)}{stop.needsSync && ui.busy && <span className="block">{t('tourAfterSync')}</span>}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs text-muted-foreground tabular-nums">{n} / {total}</span>
            {onNext && <Button variant="ghost" onClick={onEnd}>{t('tourSkip')}</Button>}
            <Button ref={next} onClick={onNext ?? onEnd}>{t(onNext ? 'tourNext' : 'tourDone')}</Button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
