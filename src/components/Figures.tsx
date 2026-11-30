import { ArrowRight, ArrowsRotateRight, Copy, Plus } from '@gravity-ui/icons';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { TopicDot } from './TopicDot';

// Simplified drawings of the screens each onboarding step talks about, for people who read pictures
// faster than instructions. Numbered marks match the numbered lines next to them.

const Mark = ({ n, className }: { n: number; className?: string }) => (
  <span aria-hidden className={cn('grid size-5 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground', className)}>{n}</span>
);

function Window({ url, mark, children }: { url: string; mark?: number; children: React.ReactNode }) {
  return (
    <div className="min-w-0 flex-1 overflow-hidden rounded-lg border border-line-strong bg-card">
      <div className="flex items-center gap-1.5 border-b bg-muted/60 px-2.5 py-1.5">
        <span className="size-2 rounded-full bg-line-strong" /><span className="size-2 rounded-full bg-line-strong" /><span className="size-2 rounded-full bg-line-strong" />
        <span className="ms-1.5 min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{url}</span>
        {mark && <Mark n={mark} className="size-4 text-[10px]" />}
      </div>
      <div className="space-y-2 p-3 text-xs">{children}</div>
    </div>
  );
}

const Frame = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <figure aria-label={label} className="flex items-center gap-3 rounded-xl bg-muted/50 p-3 max-sm:flex-col max-sm:items-stretch">{children}</figure>
);

const Then = () => <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground max-sm:rotate-90 max-sm:self-center" />;

export function KeyFigure() {
  return (
    <Frame label={t('figKey')}>
      <Window url="aistudio.google.com/apikey" mark={1}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">API keys</span>
          <span className="flex items-center gap-1.5">
            <Mark n={2} />
            <span className="flex items-center gap-1 rounded-md bg-primary px-2 py-1 font-medium text-primary-foreground ring-2 ring-primary/30 ring-offset-1 ring-offset-card">
              <Plus className="size-3" />Create API key
            </span>
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate rounded-md border px-2 py-1 font-mono text-muted-foreground">AIzaSy••••••••••••</span>
          <Copy aria-hidden className="size-3.5 text-muted-foreground" />
          <Mark n={3} />
        </div>
      </Window>
      <Then />
      <div className="w-40 shrink-0 space-y-2 text-xs max-sm:w-auto">
        <span className="block truncate rounded-md border border-input bg-card px-2 py-1.5 font-mono">AIzaSy…</span>
        <span className="block rounded-md bg-primary px-2 py-1.5 text-center font-medium text-primary-foreground">{t('s1Save')}</span>
      </div>
    </Frame>
  );
}

export function SyncFigure() {
  return (
    <Frame label={t('figSync')}>
      <Window url="instagram.com">
        <div className="flex items-center gap-2">
          <span className="size-6 rounded-full bg-gradient-to-br from-amber-400 via-pink-500 to-violet-500" />
          <span className="min-w-0 flex-1 font-medium">{t('figLoggedIn')}</span>
          <Mark n={1} />
        </div>
        <div className="grid grid-cols-3 gap-1">{[0, 1, 2].map(i => <span key={i} className="aspect-square rounded-sm bg-muted" />)}</div>
      </Window>
      <Then />
      <div className="w-40 shrink-0 space-y-2 text-xs max-sm:w-auto">
        <span className="flex items-center gap-1.5">
          <span className="flex flex-1 items-center justify-center gap-1 rounded-md bg-primary px-2 py-1.5 font-medium text-primary-foreground"><ArrowsRotateRight className="size-3" />{t('sync')}</span>
          <Mark n={2} />
        </span>
        <span className="block h-1.5 overflow-hidden rounded-full bg-card"><span className="block h-full w-2/5 rounded-full bg-primary" /></span>
        <span className="flex justify-between text-muted-foreground tabular-nums"><span>40%</span><span>{t('etaMin', 2)}</span></span>
      </div>
    </Frame>
  );
}

export function SortFigure() {
  const topics = t('figTopics').split(',');
  return (
    <Frame label={t('figSort')}>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex gap-1.5 overflow-hidden">
          {topics.map((c, i) => (
            <span key={c} className={cn('flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs', i === 0 ? 'border-[var(--chip-on-line)] bg-[var(--chip-on)]' : 'border-line-strong bg-card')}>
              {i > 0 && <TopicDot cat={c} className="size-1.5" />}{c}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {topics.slice(1, 5).map((c, i) => (
            <span key={i} className="relative aspect-[4/5] rounded-md bg-card ring-1 ring-line-strong">
              <span className="absolute bottom-1 left-1 flex items-center gap-1 rounded bg-muted px-1 text-[10px]"><TopicDot cat={c} className="size-1.5" />{c}</span>
            </span>
          ))}
        </div>
      </div>
    </Frame>
  );
}
