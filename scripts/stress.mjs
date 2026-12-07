// Stress test: the built extension in a real Chromium against a fake Instagram and Gemini.
//   npm run build && node scripts/stress.mjs [clean|faults|limits|refused|famous|upgrade|all]     (default: all)
// Every host name resolves to the fake server, so no real account or quota is touched.
// Waits run SPEED times faster than real (default 60). SPEED=1 runs in real time, about 25 minutes, with the app's tab in the background.
// PRIVATE_EVERY=1 makes every follow private, the most AI calls one sync can need.
// Needs a Chromium that can load unpacked extensions (branded Chrome cannot): set CHROMIUM, or have Playwright's. Needs openssl.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const FOLLOWS = Number(process.env.FOLLOWS ?? 7500); // Instagram's own limit
const SAVED = 400, PAGE = 25;
const SPEED = Number(process.env.SPEED ?? 60);
const PRIVATE_EVERY = Number(process.env.PRIVATE_EVERY ?? 4);
const which = process.argv[2] ?? 'all';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function chromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const base = join(homedir(), 'AppData/Local/ms-playwright');
  const dirs = existsSync(base) ? readdirSync(base).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) for (const p of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) if (existsSync(join(base, d, p))) return join(base, d, p);
  throw new Error('No Chromium found. Set CHROMIUM to its path.');
}

const PNG = Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), Buffer.alloc(8000)]);
const CDN = 'https://scontent.cdninstagram.com/v/t51.2885-19/';
const user = i => ({
  pk: 1000 + i, username: `user_${i}`, full_name: `使用者 ${i}`, is_private: i % PRIVATE_EVERY === 0, is_verified: i % 97 === 0,
  profile_pic_url: `${CDN}${i}.jpg?${'x'.repeat(330)}`, // real ones are about this long
});
const followsBack = i => i % 5 < 3; // used only by `famous`, whose first followers are strangers
const post = i => ({
  media: {
    id: `${900000 + i}_1`, pk: 900000 + i, code: 'C' + i, user: { username: `user_${i % 200}`, profile_pic_url: `${CDN}${i % 200}.jpg` }, media_type: 1, taken_at: 1,
    caption: { text: `貼文 ${i} `.repeat(20) }, image_versions2: { candidates: [{ url: `${CDN}cover${i}.jpg`, width: 480, height: 600 }] }, original_width: 480, original_height: 600,
  },
});

/** The fake hosts. `fault(kind, offset)` may return 'drop' or an HTTP status; `quota` is how many Gemini calls are left. */
const world = { followers: 900, follows: FOLLOWS, fault: () => null, quota: Infinity, reads: [], ai: 0, images: 0 };
function handle(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };
  if (req.headers.host.startsWith('generativelanguage')) return ai(req, url, json);
  if (req.headers.host.includes('cdninstagram')) { world.images++; res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
  if (url.pathname.endsWith('/info/') && world.infoFault) { world.refused++; return json({}, 429); }
  if (url.pathname.endsWith('/info/')) return json({ user: { following_count: world.follows, follower_count: world.followers } });
  if (url.pathname.includes('/friendships/show')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!DOCTYPE html>'); } // as the real site does
  const query = url.searchParams.get('query');
  if (query) { // the follower dialog's search
    const i = Number(query.slice(5)); // user_<i>
    const stranger = i >= 50_000;
    const fault = !stranger && world.fault('search', world.asked.length);
    if (fault) return json({ message: 'fault' }, fault);
    if (!stranger) world.asked.push(i);
    if (world.deafSearch) return json({ users: Array.from({ length: 12 }, (_, n) => user(50_000 + n)) });
    return json({ users: stranger || followsBack(i) ? [user(i)] : [] });
  }
  const kind = url.pathname.includes('/feed/saved/') ? 'saved' : url.pathname.match(/\/(following|followers)\/$/)?.[1];
  if (!kind) { res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': ['ds_user_id=42; Path=/', 'csrftoken=t; Path=/'] }); return res.end('<title>fake ig</title>'); }
  const from = Number(url.searchParams.get('max_id') ?? 0);
  const fault = world.fault(kind, from);
  if (kind === 'following') world.aiAtFirstFollow ??= world.ai;
  world.reads.push({ kind, from, fault });
  if (fault === 'drop') return req.socket.destroy();
  if (fault === 'html') { world.refused++; res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!DOCTYPE html><title>Instagram</title>'); }
  if (fault) return json({ message: 'fault' }, fault);
  const size = { saved: SAVED, following: world.given ?? world.follows, followers: world.followers }[kind];
  const ids = Array.from({ length: Math.min(PAGE, size - from) }, (_, i) => from + i);
  const next = from + PAGE < size ? { next_max_id: String(from + PAGE) } : {};
  json(kind === 'saved' ? { items: ids.filter(i => i !== world.unsaved).map(post), ...next } : { users: ids.map(i => user(kind === 'followers' ? (world.famous ? 50_000 + i : i * 3) : i)), ...next });
}
function ai(req, url, json) {
  if (req.method === 'OPTIONS') return json({});
  if (!url.pathname.includes(':generateContent')) return json({ models: [] });
  let body = '';
  req.on('data', d => { body += d; }).on('end', () => {
    if (world.quota <= 0) world.aiRefused++;
    if (world.quota <= 0) return json({ error: { message: 'Quota exceeded: GenerateRequestsPerDayPerProjectPerModel' } }, 429);
    world.quota--;
    world.ai++;
    const prompt = JSON.parse(body).contents[0].parts[0].text;
    const lines = [...prompt.matchAll(/^(\d+)\. /gm)].map(m => m[1]);
    const answer = prompt.includes('Decide who runs it') ? n => (n % 3 ? 'person' : 'page') : n => ['行銷', '設計', '旅遊', '美食', '音樂'][n % 5];
    json({ candidates: [{ content: { parts: [{ text: JSON.stringify(Object.fromEntries(lines.map(n => [n, answer(Number(n))]))) }] } }] });
  });
}

const tmp = mkdtempSync(join(tmpdir(), 'ig-stress-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=fake', '-keyout', join(tmp, 'k.pem'), '-out', join(tmp, 'c.pem')],
  { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const ext = join(tmp, 'ext'); // a copy, so a rebuild during a long run changes nothing
cpSync(join(ROOT, 'dist'), ext, { recursive: true });
const server = createServer({ key: readFileSync(join(tmp, 'k.pem')), cert: readFileSync(join(tmp, 'c.pem')) }, handle);
await new Promise(r => server.listen(0, '127.0.0.1', r));

/** One browser with a fresh profile. Returns helpers bound to the extension's page. */
async function browser() {
  const profile = mkdtempSync(join(tmp, 'p-'));
  const proc = spawn(chromium(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--load-extension=${ext}`, `--disable-extensions-except=${ext}`,
    `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}, EXCLUDE 127.0.0.1`, '--ignore-certificate-errors', '--no-first-run', '--lang=zh-TW', '--enable-precise-memory-info', 'about:blank'], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; !existsSync(portFile); i++) { if (i > 100) throw new Error('Chromium did not start'); await sleep(100); }
  await sleep(300);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const targets = async () => (await send('Target.getTargets')).targetInfos;
  let appUrl;
  for (let i = 0; !appUrl; i++) { if (i > 100) throw new Error('extension did not open its page'); appUrl = (await targets()).find(t => /^chrome-extension:.*app\.html/.test(t.url))?.url; await sleep(100); }

  let target, session;
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const b = {
    evaluate,
    async open() {
      for (const t of await targets()) if (t.url.startsWith(appUrl)) await send('Target.closeTarget', { targetId: t.targetId }).catch(() => {}); // it may be closing already
      target = (await send('Target.createTarget', { url: 'about:blank' })).targetId;
      session = (await send('Target.attachToTarget', { targetId: target, flatten: true })).sessionId;
      await send('Page.enable', {}, session);
      await send('Page.addScriptToEvaluateOnNewDocument', { source: `
        const real = setTimeout; globalThis.setTimeout = (f, ms = 0, ...a) => real(f, ms / ${SPEED}, ...a);
        globalThis.__long = []; new PerformanceObserver(l => { for (const e of l.getEntries()) __long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
        globalThis.__toasts = new Set(); // sped-up timers dismiss toasts at once, so keep their text
        new MutationObserver(() => document.querySelectorAll('[data-sonner-toast]').forEach(t => __toasts.add(t.innerText))).observe(document, { childList: true, subtree: true, characterData: true });` }, session);
      const started = Date.now();
      await send('Page.navigate', { url: appUrl }, session);
      for (;;) { try { if (await evaluate(`return !!document.querySelector('header nav button')`)) break; } catch { /* navigating */ } if (Date.now() - started > 60000) throw new Error('app did not render'); await sleep(50); }
      return Date.now() - started;
    },
    hide: async () => { await send('Target.createTarget', { url: 'about:blank' }); await sleep(500); return evaluate(`return document.visibilityState`); },
    kill: () => send('Target.closeTarget', { targetId: target }),
    seed: () => evaluate(`await chrome.storage.local.set({ settings: { apiKey: 'fake', lang: 'zh', model: 'gemini-3.5-flash-lite', summaryModel: 'gemini-3.8-flash', followView: 'grid' } });`),
    press: () => evaluate(`document.querySelector('header button[aria-label="' + chrome.i18n.getMessage('sync') + '"]').click();`),
    running: () => evaluate(`return !!document.querySelector('header .animate-spin');`),
    /** Waits for the current action to end and returns its toasts. */
    async settle(limit = 45 * 60_000) {
      await sleep(400);
      for (const from = Date.now(); await b.running();) { if (Date.now() - from > limit) throw new Error('still running: ' + await evaluate(`return document.querySelector('[aria-live=polite]')?.innerText`)); await sleep(250); }
      return evaluate(`await new Promise(r => setTimeout(r, 100 * ${SPEED})); const said = [...__toasts]; __toasts.clear(); return said;`);
    },
    state: () => evaluate(`
      const all = await chrome.storage.local.get(null);
      const following = all.following ?? [];
      const size = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, Math.round(JSON.stringify(v).length / 1024)]));
      return { following: following.length, unique: new Set(following.map(u => u.id)).size, saved: (all.saved ?? []).length,
        unsorted: following.filter(u => !u.cat).length, savedUnsorted: (all.saved ?? []).filter(p => !p.cat).length, mutual: following.filter(u => u.mutual).length, kb: size,
        long: { count: __long.length, max: Math.max(0, ...__long), sum: __long.reduce((a, x) => a + x, 0) }, heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576) };`),
    async close() { ws.close(); if (process.platform === 'win32') spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); else proc.kill(); await sleep(1500); },
  };
  await b.open();
  await b.seed();
  await b.open();
  return b;
}

let failed = 0;
const check = (ok, what, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail === '' ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`); };
const reset = (patch = {}) => Object.assign(world, { fault: () => null, quota: Infinity, reads: [], ai: 0, images: 0, aiAtFirstFollow: undefined, aiRefused: 0, given: undefined, followers: 900, follows: FOLLOWS, famous: false, asked: [], infoFault: false, refused: 0, deafSearch: false, unsaved: -1 }, patch);

async function clean() {
  console.log(`\n== clean: ${FOLLOWS} follows, ${SAVED} saved, waits x${SPEED} faster ==`);
  reset();
  const b = await browser();
  const t0 = Date.now();
  await b.press();
  if (SPEED === 1) check(await b.hide() === 'hidden', 'the tab runs in the background');
  const toasts = await b.settle();
  const s = await b.state();
  console.log(`took ${Math.round((Date.now() - t0) / 1000)} s; ${world.reads.length} IG pages; ${world.ai} AI calls; ${world.images} images`);
  console.log(s, toasts);
  check(s.following === FOLLOWS && s.unique === FOLLOWS, 'every follow is stored once', `${s.unique}/${FOLLOWS}`);
  check(s.saved === SAVED, 'every saved post is stored', s.saved);
  check(s.unsorted === 0 && s.savedUnsorted === 0, 'everything is sorted', [s.unsorted, s.savedUnsorted]);
  check(world.ai <= 250, 'one sync fits in half the free daily quota (about 500 calls)', world.ai);
  if (SPEED === 1) check(Date.now() - t0 < 35 * 60_000, 'a real-time sync ends within 35 minutes', Math.round((Date.now() - t0) / 60_000) + ' min');
  check(s.long.max < 500, 'the page never freezes for half a second', s.long);
  const early = world.reads.findIndex(r => r.kind === 'following');
  check(world.aiAtFirstFollow > 0, 'saved posts are sorted before the long follow read starts', `${world.aiAtFirstFollow} AI calls before page ${early + 1}`);
  const open = await b.open();
  const after = await b.state();
  check(open < 2000, 'the app reopens in under 2 s', open + ' ms');
  check(Object.values(after.kb).reduce((a, x) => a + x, 0) < 20 * 1024, 'stored data stays under 20 MB', after.kb);
  const ui = await b.evaluate(`
    const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r)));
    const time = async f => { const t = performance.now(); f(); await frame(); return Math.round(performance.now() - t); };
    const tab = await time(() => document.querySelectorAll('header nav button')[1].click());
    const input = document.querySelector('input[type=search]');
    const type = v => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })); };
    const search = await time(() => type('user_74')); const clear = await time(() => type(''));
    const noBack = [...document.querySelectorAll('main button')].find(x => x.textContent.startsWith('沒回追'));
    const dialog = noBack ? await time(() => noBack.click()) : -1;
    const rows = () => document.querySelectorAll('[data-slot=alert-dialog-content] li').length;
    const before = rows(); const box = document.querySelector('[data-slot=alert-dialog-content] [data-scroller]');
    box?.scrollTo(0, box.scrollHeight); for (let i = 0; i < 30 && rows() === before; i++) await new Promise(r => setTimeout(r, 100 * ${SPEED}));
    return { tab, search, clear, dialog, noBack: noBack?.textContent, before, after: rows() };`);
  check(ui.after > ui.before, 'the not-following-back list grows as it scrolls', [ui.before, ui.after]);
  const seen = await b.evaluate(`const n = __long.length; setTimeout(() => { const until = performance.now() + 200; while (performance.now() < until); }); await new Promise(r => setTimeout(r, 600 * ${SPEED})); return __long.length > n;`);
  check(seen, 'the freeze detector sees a deliberate 200 ms freeze');
  check(Math.max(ui.tab, ui.search, ui.clear, ui.dialog) < 300, 'switching tab, searching and the dialog each answer within 300 ms', ui);
  Object.assign(world, { images: 0, unsaved: 7 });
  await b.open();
  await b.press();
  await b.settle();
  const again = await b.evaluate(`const keys = (await (await caches.open('thumbs')).keys()).map(r => r.url); return { saved: (await chrome.storage.local.get('saved')).saved.length, avatars: keys.filter(k => k.includes('/avatar/')).length };`);
  check(again.saved === SAVED - 1 && again.avatars === FOLLOWS && world.images === 0, 'the next sync drops an unsaved post and keeps every avatar', [again, world.images]);
  await b.close();
}

async function faults() {
  console.log('\n== faults: dropped connection, IG limit, closed page, quota out ==');
  const once = new Set();
  const hit = (key, f) => (once.has(key) ? null : (once.add(key), f));
  reset({ fault: (kind, from) => kind !== 'following' ? null : from === 1500 ? hit('drop', 'drop') : from === 2000 ? hit('500', 500) : from === 3500 ? hit('429', 429) : null });
  const b = await browser();
  await b.press();
  let toasts = await b.settle();
  const furthest = () => Math.max(...world.reads.filter(r => r.kind === 'following' && !r.fault).map(r => r.from));
  check(furthest() === 3475, 'a dropped connection and a server error are retried, and reading goes on until the IG limit', furthest());
  check(toasts.some(t => /限制|休息|稍/.test(t)), 'the IG limit is explained', toasts);

  let mark = world.reads.length;
  const firstFollow = () => world.reads.slice(mark).find(r => r.kind === 'following')?.from;
  await b.press();
  while (furthest() < 5000 && await b.running()) await sleep(20);
  check(firstFollow() === 3500, 'the next sync goes on from the page that hit the limit', firstFollow());
  await b.kill();
  const died = furthest();

  mark = world.reads.length;
  world.quota = 3;
  await b.open();
  await b.press();
  toasts = await b.settle();
  let s = await b.state();
  check(firstFollow() > 3500 && died - firstFollow() <= 500, 'after the page is closed, at most 20 pages are read again', `closed at ${died}, resumed at ${firstFollow()}`);
  check(s.unique === FOLLOWS, 'running out of AI quota does not stop the Instagram read', `${s.unique}/${FOLLOWS}`);
  check(toasts.some(t => t.includes('額度')), 'the quota stop is explained', toasts);

  mark = world.reads.length;
  world.quota = Infinity;
  await b.open();
  await b.press();
  await b.settle();
  s = await b.state();
  check(firstFollow() === undefined, 'the next sync does not read the follow list again', firstFollow() ?? 'none');
  check(s.unsorted === 0 && s.savedUnsorted === 0 && s.unique === FOLLOWS, 'and sorts the rest', [s.unsorted, s.savedUnsorted]);
  await b.close();
}

async function limits() {
  console.log('\n== limits: no AI quota from the start, follower list refused, then a short follow list ==');
  reset({ quota: 0, fault: kind => (kind === 'followers' ? 429 : null) });
  const b = await browser();
  await b.press();
  await b.settle();
  let s = await b.state();
  check(world.aiRefused > 0 && s.unique === FOLLOWS && s.saved === SAVED, 'with no AI quota and no followers, every follow and post is still stored', [s.unique, s.saved]);
  const mark = world.reads.length;
  Object.assign(world, { quota: Infinity, fault: () => null });
  await b.open();
  await b.press();
  await b.settle();
  s = await b.state();
  check(!world.reads.slice(mark).some(r => r.kind === 'following') && s.mutual > 0 && s.unsorted === 0, 'the next sync reads only the followers and sorts everything', [s.mutual, s.unsorted]);
  world.given = Math.round(FOLLOWS * 0.6);
  await b.evaluate(`const { lastSync } = await chrome.storage.local.get('lastSync'); await chrome.storage.local.set({ lastSync: { ...lastSync, following: 1 } });`);
  await b.open();
  await b.press();
  await b.settle();
  s = await b.state();
  check(s.unique === FOLLOWS && s.unsorted === 0, 'a list Instagram cuts short drops nobody', s.unique);
  await b.close();
}

async function refused() {
  console.log('\n== refused: a web page instead of data, then 429 on the account info ==');
  reset({ fault: (kind, from) => (kind === 'following' && from === 500 ? 'html' : null) });
  const b = await browser();
  const limited = toasts => toasts.some(t => t.includes('暫時限制'));
  await b.press();
  let toasts = await b.settle();
  check(world.refused === 1 && limited(toasts), 'a web page instead of data stops the sync at once, without a retry', [world.refused, toasts]);
  await b.evaluate(`await chrome.storage.local.remove('reading:following')`);
  Object.assign(world, { fault: () => null, infoFault: true, refused: 0, reads: [] });
  await b.open();
  await b.press();
  toasts = await b.settle();
  check(world.refused === 1 && !world.reads.some(r => r.kind === 'following') && limited(toasts), 'a 429 on the account info stops before the list is asked for', [world.refused, toasts]);
  await b.close();
}

async function famous() {
  console.log('\n== famous: 1,000 follows, 100,000 followers ==');
  let limit = true;
  reset({ famous: true, follows: 1000, followers: 100_000, fault: (kind, n) => (kind === 'search' && n === 20 && limit ? ((limit = false), 429) : null) });
  const b = await browser();
  const friends = extra => b.evaluate(`const { following } = await chrome.storage.local.get('following'); return following.filter(u => u.cat === '好友' ${extra}).map(u => u.id - 1000);`);
  const noBack = () => friends('&& !u.mutual && u.checked');
  const round = async () => { await b.open(); await b.press(); await b.settle(); };
  const hourLater = () => b.evaluate(`const { lastSync } = await chrome.storage.local.get('lastSync'); await chrome.storage.local.set({ lastSync: { ...lastSync, asked: 0 } });`);
  await round();
  check(world.asked.length === 20 && (await noBack()).every(i => !followsBack(i)), 'an IG limit stops the lookups, and nobody is wrongly listed', world.asked.length);
  await round();
  check(world.asked.length === 20, 'another sync within the hour looks nobody up', world.asked.length - 20);
  world.deafSearch = true;
  await hourLater();
  await round();
  check(world.asked.length === 20, 'a search that ignores its text judges nobody', world.asked.length - 20);
  world.deafSearch = false;
  await hourLater();
  await round();
  check(world.asked.length === 50, 'an hour later, 30 more are looked up', world.asked.length - 20);
  let rounds = 2;
  for (let before = 0; before !== world.asked.length && rounds < 20; rounds++) { before = world.asked.length; await hourLater(); await round(); }
  const all = await friends('');
  const list = await noBack();
  const followerPages = world.reads.filter(r => r.kind === 'followers').length;
  check(followerPages === 40, 'only 40 of the 4,000 follower pages are read', followerPages);
  check(new Set(world.asked).size === world.asked.length && world.asked.length === all.length, 'each friend is looked up once', `${world.asked.length} lookups, ${all.length} friends, ${rounds - 1} rounds`);
  check(list.length > 0 && JSON.stringify(list.sort()) === JSON.stringify(all.filter(i => !followsBack(i)).sort()), 'the not-following-back list is exactly right', list.length);
  await b.close();
}

async function upgrade() {
  console.log(`
== upgrade: ${FOLLOWS} avatars stored the old way ==`);
  reset();
  const b = await browser();
  await b.evaluate(`
    const data = 'data:image/png;base64,${PNG.toString('base64')}';
    await chrome.storage.local.set({ avatars: Object.fromEntries(Array.from({ length: ${FOLLOWS} }, (_, i) => ['user_' + i, data])) });`);
  const first = await b.open();
  const t0 = Date.now();
  while ('avatars' in (await b.state()).kb) { if (Date.now() - t0 > 180_000) throw new Error('avatars never moved'); await sleep(500); }
  const moved = await b.evaluate(`return (await (await caches.open('thumbs')).keys()).length;`);
  check(moved === FOLLOWS, 'every old avatar is in the cache', `${moved}, opened in ${first} ms, moved in ${Math.round((Date.now() - t0) / 1000)} s`);
  await b.close();
}

try {
  if (which === 'all' || which === 'clean') await clean();
  if (which === 'all' || which === 'faults') await faults();
  if (which === 'all' || which === 'limits') await limits();
  if (which === 'all' || which === 'refused') await refused();
  if (which === 'all' || which === 'famous') await famous();
  if (which === 'all' || which === 'upgrade') await upgrade();
} catch (e) { failed++; console.error('FAIL  crashed:', e); }
server.closeAllConnections();
server.close();
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* Chromium may still hold a file */ }
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
