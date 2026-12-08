import { useSyncExternalStore } from 'react';
import type { Lang, Post, Split, Summaries, User } from '@/core';

export interface Settings {
  apiKey: string; model: string; summaryModel: string; lang: Lang;
  followView: 'grid' | 'compact';
  savedView: 'topics' | 'posts';
}
export interface DB {
  following: User[];
  saved: Post[];
  summaries: Summaries;
  settings: Settings;
  lastSync: {
    saved?: number; savedAll?: number; savedAllTry?: number;
    following?: number; noBackShown?: number; uid?: string; follower?: { id: string; username: string }; asked?: number;
  };
  defs: Record<string, string>;
  clubHint?: boolean;
  onboarded?: boolean;
  tourDue?: 'intro' | 'steps';
  settingsTourSeen?: boolean;
  shortFollowing?: number;
  fixedAdded?: boolean;
}
export type Tab = 'following' | 'saved' | 'digests' | 'settings';
export type Section = 'ai' | 'topics' | 'data' | 'support';
interface AskBase { msg: string; ok: string; title?: string }
export type Ask =
  | (AskBase & { kind: 'confirm'; danger?: boolean; resolve: (yes: boolean) => void })
  | (AskBase & { kind: 'text'; resolve: (text: string | null) => void });

// Free tier, 2026-09: 3.5-flash-lite ~500 calls/day (sorting needs many), 3.8-flash ~20/day
// (better writing; enough for digests).
export const DEFAULTS: Omit<Settings, 'lang'> = {
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  summaryModel: 'gemini-3.8-flash',
  followView: 'grid',
  savedView: 'topics',
};
export const uiLang = (): Lang => (chrome.i18n.getUILanguage().startsWith('zh') ? 'zh' : 'en');

export const db: DB = { following: [], saved: [], summaries: {}, settings: { ...DEFAULTS, lang: 'en' }, lastSync: {}, defs: {} };
export const ui = {
  view: { tab: 'saved' as Tab, cat: '', q: '', section: 'ai' as Section, digest: '' },
  busy: false,
  status: '',
  err: false,
  progress: null as null | 'busy' | number,
  phaseAt: 0,
  phaseFrom: 0,
  unfinished: null as null | { n: number; total?: number },
  cancel: null as AbortController | null,
  picked: null as Set<string> | null,
  models: [] as string[],
  opened: new Set<string>(),
  ask: null as Ask | null,
  noBackOpen: false,
  split: null as null | Split[],
  tidy: null as null | { merges: [string, string][]; defs: Record<string, string> },
  thumbsVersion: 0,
};

let version = 0;
const subs = new Set<() => void>();
export const emit = () => { version++; subs.forEach(f => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useStore = () => useSyncExternalStore(subscribe, () => version);

const STORED: Record<keyof DB, true> = {
  following: true, saved: true, summaries: true, settings: true, lastSync: true,
  defs: true, clubHint: true, onboarded: true, tourDue: true, settingsTourSeen: true, shortFollowing: true, fixedAdded: true,
};
export const DB_KEYS = Object.keys(STORED) as (keyof DB)[];

export async function save() {
  await chrome.storage.local.set({ ...db });
  const gone = DB_KEYS.filter(k => !(k in db));
  if (gone.length) await chrome.storage.local.remove(gone);
}
export const status = (msg: string, err = false) => { Object.assign(ui, { status: msg, err }); emit(); };
export const setView = (v: Partial<typeof ui.view>) => {
  if (v.tab && v.tab !== ui.view.tab) ui.picked = null;
  Object.assign(ui.view, v);
  emit();
};
export const progress = (p: number | 'busy', msg: string) => {
  const prev = ui.progress;
  if (p === 'busy' || p === 0 || typeof prev !== 'number' && prev !== 'busy' || typeof prev === 'number' && p < prev) Object.assign(ui, { phaseAt: Date.now(), phaseFrom: 0 });
  ui.progress = p;
  if (!ui.cancel?.signal.aborted) status(msg);
  else emit();
};
export const followersKnown = () => !!db.lastSync.following;
/** The saved tab opens on one cover per topic, until a topic, a search or picking asks for posts. */
export const onCovers = () => {
  const { tab, cat, q } = ui.view;
  return tab === 'saved' && !cat && !q && !ui.picked && db.settings.savedView === 'topics' && db.saved.some(p => p.cat);
};
export const allItems = () => [...db.following, ...db.saved];

export const askConfirm = (a: AskBase & { danger?: boolean }) =>
  new Promise<boolean>(resolve => { ui.ask = { ...a, kind: 'confirm', resolve }; emit(); });
export const askText = (a: AskBase) =>
  new Promise<string | null>(resolve => { ui.ask = { ...a, kind: 'text', resolve }; emit(); });
