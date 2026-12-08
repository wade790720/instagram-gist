import { useEffect, useRef, useState } from 'react';
import { ArrowsRotateRight, ArrowUpRightFromSquare, BranchesDown, BroomMotion, Pencil, Plus, Sparkles, TrashBin } from '@gravity-ui/icons';
import { builtInDef, friendsLabel, groupCounts, modelOptions, type Lang, type ModelTier } from '@/core';
import { addTopic, checkAll, checkAllWait, clearAll, deleteTopic, renameTopic, resortAll, saveSettings, setTopicDef, splitTopics, startTour, tidyTopics } from '@/lib/actions';
import { t, when } from '@/lib/i18n';
import { allItems, askConfirm, DEFAULTS, db, setView, ui, type Section } from '@/lib/store';
import { cn } from '@/lib/utils';
import { TopicDot } from '@/components/TopicDot';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ReportProblem } from '@/components/ReportProblem';
import { CLUB_URL } from '@/components/ClubLink';
import { onboarded } from '@/components/Welcome';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const SECTIONS: [Section, string][] = [['ai', 'sectionAi'], ['topics', 'sectionTopics'], ['data', 'sectionData'], ['support', 'sectionSupport']];
const FORM_KEYS = ['apiKey', 'model', 'summaryModel', 'lang'] as const;

export function SettingsView() {
  const { section } = ui.view;
  const [s, setS] = useState(() => ({ ...db.settings }));
  const set = (k: keyof typeof s) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: e.target.value });
  const dirty = FORM_KEYS.some(k => s[k] !== db.settings[k]);
  const save = () => { const done = saveSettings(s); setS({ ...db.settings }); return done; };
  const models = modelOptions(ui.models, [s.model, s.summaryModel, DEFAULTS.model, DEFAULTS.summaryModel]);
  const pick = (k: 'model' | 'summaryModel') => (
    <Select value={s[k]} onValueChange={v => setS({ ...s, [k]: v })}>
      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        {models.map(m => (
          <SelectItem key={m.name} value={m.name}>
            {m.name}
            {m.tier && <Pill>{t(TIER_LABEL[m.tier])}</Pill>}
            {m.name === DEFAULTS[k] && <Pill strong>{t('recommended')}</Pill>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="mx-auto grid max-w-4xl grid-cols-[9rem_minmax(0,1fr)] gap-12 px-8 py-8 max-md:grid-cols-1 max-md:gap-6 max-md:px-4">
      <nav aria-label={t('tabSettings')} className="sticky top-8 flex flex-col gap-0.5 self-start max-md:static max-md:flex-row max-md:flex-wrap">
        {SECTIONS.map(([id, label]) => (
          <button key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => setView({ section: id })}
            className={cn('flex h-9 items-center rounded-[calc(var(--radius)-2px)] px-3 text-left text-sm font-medium transition-colors duration-[120ms]',
              section === id ? 'bg-row-active text-foreground' : 'text-text-secondary hover:bg-row-hover hover:text-foreground')}>
            {t(label)}{id === 'ai' && dirty && <span role="img" aria-label={t('unsaved')} className="ms-2 size-1.5 rounded-full bg-[var(--tone-key)]" />}
          </button>
        ))}
      </nav>
      <div className="flex min-w-0 flex-col gap-8">
        {section === 'ai' && (
          <Panel title={t('sectionAi')} help={t('sectionAiHelp')} footer={<>
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">{dirty ? t('unsaved') : t('allSaved')}</span>
            <Button variant="outline" disabled={!dirty} onClick={() => setS({ ...db.settings })}>{t('cancel')}</Button>
            <Button disabled={!dirty} onClick={save}>{t('save')}</Button>
          </>}>
            <Row field title={t('apiKey')} help={t('apiKeyHelp')}>
              <Input type="password" value={s.apiKey} onChange={set('apiKey')} placeholder="AIza…" autoComplete="off" />
            </Row>
            <Row field title={t('model')} help={t('modelHelp')}>{pick('model')}</Row>
            <Row field title={t('summaryModel')} help={t('summaryModelHelp')}>{pick('summaryModel')}</Row>
            <Row field title={t('aiLang')} help={t('aiLangHelp')}>
              <Select value={s.lang} onValueChange={v => setS({ ...s, lang: v as Lang })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="zh">繁體中文</SelectItem>
                  <SelectItem value="en">English</SelectItem>
                </SelectContent>
              </Select>
            </Row>
          </Panel>
        )}
        {section === 'topics' && <TopicsPanel />}
        {section === 'data' && <>
          <Panel title={t('sectionData')} help={t('lastSync', when(db.lastSync.saved), when(db.lastSync.following))}>
            <Row title={t('checkAll')} help={t('checkAllHelp')}><CheckAllButton /></Row>
          </Panel>
          <Panel title={t('sectionDanger')} help={t('sectionDangerHelp')}>
            <Row title={t('clearData')} help={t('clearDataHelp')}>
              <Button variant="outline" disabled={ui.busy} onClick={clearAll} className="border-destructive/30! bg-transparent! text-destructive! hover:bg-destructive/10!"><TrashBin />{t('clearData')}</Button>
            </Row>
          </Panel>
        </>}
        {section === 'support' && (
          <Panel tour="support" title={t('sectionSupport')} help={t('sectionSupportHelp')}>
            <Row title={t('tourRow')} help={t('tourRowHelp')}>
              <Button variant="outline" disabled={!onboarded() || !allItems().length} onClick={startTour}>{t('tourAgain')}</Button>
            </Row>
            <Row title={t('errorReport')} help={t('errorReportHelp')}>
              <div className="flex flex-row-reverse flex-wrap items-center gap-x-4 gap-y-2"><ReportProblem /></div>
            </Row>
            <Row title={t('clubTitle')} help={t('clubLine')}>
              <Button variant="outline" asChild data-icon="end"><a href={CLUB_URL} target="_blank" rel="noreferrer">{t('clubButton')}<ArrowUpRightFromSquare /></a></Button>
            </Row>
          </Panel>
        )}
      </div>
    </div>
  );
}

function CheckAllButton() {
  const [, tick] = useState(0);
  const left = Math.ceil(checkAllWait() / 1000);
  const cooling = left > 0;
  useEffect(() => {
    if (!cooling) return;
    const id = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, [cooling]);
  return (
    <Button variant="outline" disabled={ui.busy || cooling || !db.saved.length} onClick={checkAll} className="tabular-nums">
      <ArrowsRotateRight />{cooling ? t('checkAllIn', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`) : t('checkAllShort')}
    </Button>
  );
}

const TIER_LABEL: Record<ModelTier, string> = { quality: 'tierQuality', balanced: 'tierBalanced', quota: 'tierQuota' };

function Pill({ strong, children }: { strong?: boolean; children: React.ReactNode }) {
  // The trigger echoes the item's text; the field is too narrow for tags there.
  return <span className={cn('rounded-[0.375rem] px-1.5 text-xs leading-5 in-data-[slot=select-trigger]:hidden', strong ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>{children}</span>;
}

function Panel({ title, help, tour, footer, children }: { title: string; help: string; tour?: string; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section data-tour={tour}>
      <header className="mb-2.5 px-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>
      </header>
      <div className="tile overflow-hidden rounded-xl">
        {children}
        {footer && <footer className="flex items-center gap-2 border-t bg-muted/50 px-4 py-2.5">{footer}</footer>}
      </div>
    </section>
  );
}

function TopicTool({ Icon, title, help, onClick }: { Icon: typeof Sparkles; title: string; help: string; onClick: () => void }) {
  const off = ui.busy || !db.settings.apiKey;
  return (
    <button type="button" disabled={off} onClick={onClick}
      className="tile flex flex-col rounded-xl p-4 text-left transition-[background-color,scale,box-shadow] duration-[120ms] ease-[var(--ease-ui)] hover:shadow-[var(--shadow-border-hover)] enabled:hover:bg-[color-mix(in_oklab,var(--foreground)_4%,var(--card))] enabled:active:scale-[.98] disabled:opacity-50">
      <span className="flex items-center gap-2 font-medium"><Icon aria-hidden className="size-4" />{title}</span>
      <span className="mt-1.5 text-xs text-text-secondary">{help}</span>
    </button>
  );
}

function TopicsPanel() {
  const counts = new Map(groupCounts(allItems()));
  const friends = friendsLabel(db.settings.lang);
  const topics = [...new Set([...counts.keys(), ...Object.keys(db.defs)])].filter(c => c !== friends);
  const [name, setName] = useState('');
  const [def, setDef] = useState('');
  const add = () => { void addTopic(name, def); setName(''); setDef(''); };
  return (
    <>
      <div data-tour="topic-tools" className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
        <TopicTool Icon={BranchesDown} title={t('split')} help={t('splitHelp')} onClick={splitTopics} />
        <TopicTool Icon={BroomMotion} title={t('tidy')} help={t('tidyHelp')} onClick={tidyTopics} />
        <TopicTool Icon={Sparkles} title={t('recategorize')} help={t('recategorizeHelp')} onClick={resortAll} />
      </div>
      <Panel title={t('sectionTopics')} help={t('sectionTopicsHelp')}>
        <form data-tour={topics.length ? undefined : 'topic-row'} className="flex flex-wrap items-center gap-2 border-b px-4 py-3" onSubmit={e => { e.preventDefault(); add(); }}>
          <Input value={name} onChange={e => setName(e.target.value)} placeholder={t('newTopicName')} aria-label={t('newTopicName')} className="w-32" />
          <Input value={def} onChange={e => setDef(e.target.value)} placeholder={t('topicDefPlaceholder')} aria-label={t('topicDefNew')} className="min-w-0 flex-1 basis-56" />
          <Button type="submit" variant="outline" aria-disabled={!name.trim() || undefined}><Plus />{t('addTopic')}</Button>
        </form>
        <ul>{topics.map(c => <TopicRow key={c} cat={c} n={counts.get(c) ?? 0} topics={topics} />)}</ul>
      </Panel>
    </>
  );
}

function TopicRow({ cat, n, topics }: { cat: string; n: number; topics: string[] }) {
  const [editing, setEditing] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) row.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const hint = builtInDef(cat, db.settings.lang);

  if (!editing) return (
    <li data-tour="topic-row" className="border-b last:border-b-0">
      <button ref={row} type="button" aria-label={t('editCat', cat)} onClick={() => setEditing(true)}
        className="group flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors duration-[120ms] hover:bg-row-hover focus-visible:outline-offset-[-2px]">
        <TopicDot cat={cat} />
        <span className="w-28 shrink-0 font-medium [overflow-wrap:anywhere] max-sm:w-20">{cat}</span>
        <span className={cn('min-w-0 flex-1 truncate', db.defs[cat] ? 'text-text-secondary' : 'text-muted-foreground')}>{db.defs[cat] || hint}</span>
        <Pencil aria-hidden className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-visible:opacity-100" />
        <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{n}</span>
      </button>
    </li>
  );

  const submit = async (f: FormData) => {
    const to = String(f.get('name')).trim() || cat;
    const def = String(f.get('def')).trim();
    if (to !== cat && ui.busy) return;
    if (to !== cat && topics.includes(to) && !(await askConfirm({ msg: t('mergeConfirm', cat, to), ok: t('merge') }))) return;
    if (def !== (db.defs[cat] ?? '')) await setTopicDef(cat, def);
    setEditing(false);
    await renameTopic(cat, to);
  };
  return (
    <li data-tour="topic-row" className="border-b bg-row-hover last:border-b-0">
      <form className="flex flex-wrap items-center gap-2 px-4 py-3" onSubmit={e => { e.preventDefault(); void submit(new FormData(e.currentTarget)); }}
        onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }}>
        <Input autoFocus name="name" defaultValue={cat} readOnly={ui.busy} aria-label={t('topicName')} className="w-32" />
        <Input name="def" defaultValue={db.defs[cat] ?? ''} placeholder={hint ?? t('topicDefPlaceholder')} aria-label={t('topicDef', cat)} className="min-w-0 flex-1 basis-56" />
        <div className="flex basis-full items-center gap-2">
          <Button type="button" variant="ghost" disabled={ui.busy} onClick={() => void deleteTopic(cat)} className="-ms-2 text-destructive hover:text-destructive"><TrashBin />{t('deleteCat')}</Button>
          <span className="flex-1" />
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>{t('cancel')}</Button>
          <Button type="submit">{t('save')}</Button>
        </div>
      </form>
    </li>
  );
}

function Row({ title, help, field, children }: { title: string; help: string; field?: boolean; children: React.ReactNode }) {
  const Tag = field ? 'label' : 'div';
  return (
    <Tag className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-4 py-3 last:border-b-0 max-sm:flex-col max-sm:items-stretch">
      <span className="min-w-56 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="mt-0.5 block text-xs text-text-secondary">{help}</span>
      </span>
      <div className={cn('ms-auto shrink-0', field ? 'sm:w-72' : 'flex justify-end')}>{children}</div>
    </Tag>
  );
}
