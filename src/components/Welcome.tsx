import { useState, type ReactNode } from 'react';
import { ArrowUpRightFromSquare, ArrowsRotateRight, Check, Sparkles } from '@gravity-ui/icons';
import { saveSettings, sortRest, sync } from '@/lib/actions';
import { keyProblem } from '@/lib/gemini';
import { t } from '@/lib/i18n';
import { allItems, db, ui } from '@/lib/store';
import { cn } from '@/lib/utils';
import { KeyFigure, SortFigure, SyncFigure } from './Figures';
import { TOUR_TITLES } from './Tour';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type State = 'done' | 'now' | 'later';

export const onboarded = () => !!db.settings.apiKey && (!!db.onboarded || allItems().some(x => x.cat));

function Step({ n, title, state, children }: { n: number; title: string; state: State; children?: ReactNode }) {
  return (
    <li className={cn('flex gap-4', state === 'later' && 'opacity-50')}>
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
        state === 'done' ? 'bg-primary text-primary-foreground' : 'border-2 border-primary text-primary-text')}>
        {state === 'done' ? <Check className="size-4" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-3 pt-1">
        <p className="font-medium">{title}</p>
        {state === 'now' && children}
      </div>
    </li>
  );
}

export function Welcome() {
  const [key, setKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState('');
  const hasKey = !!db.settings.apiKey;
  const hasData = allItems().length > 0;
  const untagged = allItems().filter(x => !x.cat).length;
  const state = (done: boolean, ready: boolean): State => (done ? 'done' : ready ? 'now' : 'later');

  async function saveKey() {
    const k = key.trim();
    if (!k) return setErr(t('keyEmpty'));
    setChecking(true);
    setErr('');
    const problem = await keyProblem(k);
    setChecking(false);
    if (problem) return setErr(problem);
    await saveSettings({ ...db.settings, apiKey: k });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-8 py-10 max-md:px-4">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">{t('welcomeTitle')}</h1>
        <p className="text-muted-foreground">{t('welcomeLead')}</p>
      </header>

      <div className="tile rounded-xl p-6">
        <ol className="space-y-6">
          <Step n={1} title={t('s1Title')} state={state(hasKey, true)}>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>
                {t('s1Open')}{' '}
                <a className="text-foreground underline underline-offset-4 [overflow-wrap:anywhere]" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                  aistudio.google.com/apikey<ArrowUpRightFromSquare className="ms-1 inline size-[1em] align-[-0.1em]" />
                </a>
              </li>
              <li>{t('s1Create')}</li>
              <li>{t('s1Paste')}</li>
            </ol>
            <KeyFigure />
            <div className="flex gap-2">
              <Input type="password" autoComplete="off" placeholder="AIza…" aria-label={t('apiKey')} value={key}
                onChange={e => setKey(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveKey(); }} />
              <Button onClick={saveKey} disabled={checking}>
                {checking ? <><ArrowsRotateRight className="animate-spin" />{t('s1Checking')}</> : t('s1Save')}
              </Button>
            </div>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <p className="text-xs text-muted-foreground">{t('s1Note')}</p>
          </Step>

          <Step n={2} title={t('s2Title')} state={state(hasData, hasKey)}>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>{t('s2Login')}</li>
              <li>{t('s2Sync')}</li>
            </ol>
            <SyncFigure />
            <p className="text-xs text-muted-foreground">{t('s2Time')}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={sync} aria-disabled={ui.busy}>
                <ArrowsRotateRight className={cn(ui.busy && 'animate-spin')} />{t('sync')}
              </Button>
              <Button variant="outline" asChild data-icon="end">
                <a href="https://www.instagram.com/" target="_blank" rel="noreferrer">{t('s2Open')}<ArrowUpRightFromSquare /></a>
              </Button>
            </div>
            {ui.err && ui.status && <p role="alert" className="text-sm text-destructive">{ui.status}</p>}
          </Step>

          <Step n={3} title={t('s3Title')} state={state(false, hasKey && hasData)}>
            <SortFigure />
            {ui.busy
              ? <p className="text-sm text-muted-foreground">{t('s3Busy')}</p>
              : untagged > 0 && <Button onClick={sortRest}><Sparkles />{t('sortRest', untagged)}</Button>}
            {!ui.busy && ui.err && ui.status && <p role="alert" className="text-sm text-destructive">{ui.status}</p>}
          </Step>
        </ol>
      </div>

      {hasKey && (
        <section className="space-y-2 px-6 pb-32 text-sm">
          <h2 className="font-medium">{t('tourPreview')}</h2>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{TOUR_TITLES.map(k => <li key={k}>{t(k)}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
