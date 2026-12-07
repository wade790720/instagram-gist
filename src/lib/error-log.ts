// The same file lives in instagram-gist, jev-model-router and brand-digest-extension: change all three.
// instagram-gist is ahead: sendReport() replaces the emailed report. Bring the other two up to it.
const KEY = 'errorLog';
const CONSENT_KEY = 'errorReporting';
const MAX = 20;
const ENDPOINT = 'https://router.tekuei.com/api/errors';
export const SUPPORT_EMAIL = 'tekuei.xx@gmail.com';

export type ErrorEntry = { at: number; where: string; message: string };
export type Consent = 'on' | 'off' | undefined;

export const clean = (text: string) =>
  text.replace(/(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/g, '$1').replace(/[A-Za-z0-9_-]{24,}/g, '[…]').slice(0, 200);

let tool = 'unknown';
const memory: ErrorEntry[] = [];
const hasStorage = () => !!globalThis.chrome?.storage;
const meta = () => ({
  tool,
  version: globalThis.chrome?.runtime?.getManifest?.().version ?? 'dev',
  browser: navigator.userAgent.match(/Edg\/[\d.]+|Chrome\/[\d.]+/)?.[0] ?? 'unknown',
});

async function load(): Promise<ErrorEntry[]> {
  return hasStorage() ? ((await chrome.storage.local.get([KEY]))[KEY] as ErrorEntry[] | undefined) ?? [] : memory;
}

export async function getReporting(): Promise<Consent> {
  return hasStorage() ? ((await chrome.storage.local.get([CONSENT_KEY]))[CONSENT_KEY] as Consent) : undefined;
}

export async function setReporting(on: boolean) {
  if (hasStorage()) await chrome.storage.local.set({ [CONSENT_KEY]: on ? 'on' : 'off' });
  if (on) send((await load()).slice(-10));
}

function send(entries: ErrorEntry[]) {
  if (import.meta.env.DEV || !entries.length) return;
  const body = JSON.stringify({ ...meta(), entries: entries.map(({ message, where }) => ({ message, where })) });
  // A plain string body is a CORS "simple request": no preflight and no extra host permission.
  fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', body }).catch(() => {});
}

export async function sendReport() {
  if (import.meta.env.DEV) return true;
  const entries = (await load()).slice(-10).map(({ message, where }) => ({ message, where }));
  const body = JSON.stringify({ ...meta(), entries: entries.length ? entries : [{ message: 'Manual report, no errors recorded', where: 'report' }] });
  return fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', body }).then(() => true, () => false);
}

export async function record(error: unknown, where = 'page') {
  const entry = { at: Date.now(), where, message: clean(error instanceof Error ? `${error.name}: ${error.message}` : String(error)) };
  const log = [...(await load()), entry].slice(-MAX);
  if (hasStorage()) await chrome.storage.local.set({ [KEY]: log });
  else memory.splice(0, memory.length, ...log);
  if ((await getReporting()) !== 'off') send([entry]);
}

export function captureErrors(toolId: 'ig-sorter' | 'brand-digest' | 'jev-model-router') {
  tool = toolId;
  addEventListener('error', (e) => void record(e.error ?? e.message).catch(() => {}));
  addEventListener('unhandledrejection', (e) => void record(e.reason, 'promise').catch(() => {}));
  const original = console.error;
  console.error = (...args: unknown[]) => {
    void record(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(' '), 'console').catch(() => {});
    original(...args);
  };
}

export function formatReport(log: ErrorEntry[], info: Record<string, string>) {
  const lines = Object.entries(info).map(([k, v]) => `${k}: ${v}`);
  const errors = log.slice(-10).map((e) => `${new Date(e.at).toISOString()} [${e.where}] ${e.message}`);
  return [...lines, '', errors.length ? 'Recent errors:' : 'No errors recorded.', ...errors].join('\n');
}

export async function buildReport() {
  return formatReport(await load(), { ...meta(), title: document.title, language: navigator.language, time: new Date().toISOString() });
}
