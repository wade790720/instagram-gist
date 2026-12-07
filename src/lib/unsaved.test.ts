import assert from 'node:assert/strict';
import { beforeEach, test, vi } from 'vitest';
import '@/dev/mock';
import * as Core from '@/core';

const ig = vi.hoisted(() => ({ list: [] as string[], fail: false, capShare: 0.02, caps: [] as number[], leftover: false }));
vi.mock('./gemini', async orig => ({ ...(await orig<typeof import('./gemini')>()), pause: async () => {} }));
vi.mock('./ig', () => ({
  dropReadings: async (...kinds: string[]) => { if (kinds.includes('saved')) ig.leftover = false; },
  fromIg: async (kind: string, slim: (raw: object) => object, known: string[], max: number, onPage: (n: number, total: undefined, capShare: number, resumed: boolean) => void) => {
    if (kind !== 'saved') return { items: [], cut: false, uid: 'me', pages: 1 };
    ig.leftover = true;
    const stop = ig.list.findIndex(id => known.includes(id));
    const ids = stop < 0 ? ig.list : ig.list.slice(0, stop);
    if (!known.length) ig.caps.push(max);
    onPage(ids.length, undefined, ig.capShare, false);
    if (!known.length && ig.fail) throw new Error('IG refused');
    return { items: ids.map(id => slim({ pk: id, code: id })), cut: ig.capShare === 1, uid: 'me', pages: 1 };
  },
}));

const post = (id: string): Core.Post => ({ id, code: id, user: 'a', caption: '', alt: '', type: 'post', takenAt: 0, pic: '', thumb: '', cat: '商業', manual: true });
const range = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
const ids = (posts: Core.Post[]) => posts.map(p => p.id);

async function setup(stored: string[], list: string[]) {
  const { db, ui } = await import('./store');
  Object.assign(db, { saved: stored.map(post), following: [], lastSync: { saved: 1, following: Date.now() } });
  ig.list = list;
  return { db, ui, sync: (await import('./actions')).sync };
}
beforeEach(() => { ig.fail = false; ig.capShare = 0.02; ig.caps = []; });

test('all saved posts are checked once a day; other syncs read only recent pages', async () => {
  const { sync } = await setup(['1', '2'], ['1', '2']);
  await sync();
  ig.capShare = 1;
  await sync();
  assert.deepEqual(ig.caps, [50, 5]);
});

test('a failed check leaves no half-read list to continue, which could make a kept post look unsaved', async () => {
  const { sync } = await setup(['1', '2'], ['1', '2']);
  ig.fail = true;
  await sync();
  assert.deepEqual(ig.caps, [50]);
  assert.equal(ig.leftover, false);
});

test('checkAll reads everything, then waits out a 10-minute cooldown', async () => {
  const { db } = await setup(['1', '2'], ['1', '2']);
  const { checkAll, checkAllWait } = await import('./actions');
  db.lastSync.savedAll = Date.now();
  await checkAll();
  await checkAll();
  assert.deepEqual(ig.caps, [50]);
  assert.ok(checkAllWait() > 9 * 60_000);
  db.lastSync.savedAllTry = Date.now() - 10 * 60_000;
  await checkAll();
  assert.deepEqual(ig.caps, [50, 50]);
});

test('a full check that fails midway starts the cooldown too, so the next sync stays small', async () => {
  const { db, sync } = await setup(['1', '2'], ['1', '2']);
  ig.fail = true;
  await sync();
  await sync();
  assert.deepEqual(ig.caps, [50, 5]);
  const stored = (await chrome.storage.local.get(null)) as { lastSync: typeof db.lastSync };
  assert.ok(stored.lastSync.savedAllTry);
  assert.equal(stored.lastSync.savedAll, undefined);
});

test('sync adds new posts, drops unsaved ones and keeps topics set by hand', async () => {
  const { db, sync } = await setup(['1', '2', '3'], ['9', '1', '3']);
  await sync();
  assert.deepEqual(ids(db.saved), ['9', '1', '3']);
  assert.equal(db.saved[1].cat, '商業');
  assert.equal(db.saved[1].manual, true);
});

test('a failed check keeps the new posts and drops nothing', async () => {
  const { db, sync } = await setup(['1', '2'], ['9', '1']);
  ig.fail = true;
  await sync();
  assert.deepEqual(ids(db.saved), ['9', '1', '2']);
});

test.each([[false, 30], [true, 5]])('a large removal asks first (answer: %s)', async (answer, left) => {
  const { db, ui, sync } = await setup(range(30), range(5));
  const running = sync();
  await vi.waitFor(() => assert.equal(ui.ask?.kind, 'confirm'));
  assert.equal(db.saved.length, 30);
  if (ui.ask?.kind === 'confirm') ui.ask.resolve(answer);
  ui.ask = null;
  await running;
  assert.equal(db.saved.length, left);
});

test('a list cut at the page cap leaves older posts alone', async () => {
  const { db, sync } = await setup(['1', '2', '3', '4', '5'], ['1', '3']);
  ig.capShare = 1;
  await sync();
  assert.deepEqual(ids(db.saved), ['1', '3', '4', '5']);
});

test('unsavedPosts: an old post saved again, now on top, does not make unread posts look unsaved', () => {
  assert.deepEqual(ids(Core.unsavedPosts(['5', '1', '3'].map(post), range(5).map(post), false)), ['2']);
  assert.deepEqual(Core.unsavedPosts([post('9')], [post('1')], false), []);
});

test('renumber follows posts to their new numbers and drops removed ones', () => {
  assert.equal(Core.renumber('a [1][2] b [3] [2026]', ['x', 'y', 'z'], [{ id: 'x' }, { id: 'z' }]), 'a [1] b [2] [2026]');
});

test('covers of removed posts leave the cache; avatars in the same cache stay', async () => {
  await setup(['1'], []);
  const at = (k: string) => `https://ig-sorter.invalid/thumb/${k}`;
  const keys = ['1', '2', 'avatar/someone'].map(at);
  const gone: string[] = [];
  Object.assign(globalThis, { caches: { open: async () => ({ keys: async () => keys.map(url => ({ url })), delete: async (r: { url: string }) => gone.push(r.url) }) } });
  await (await import('./thumbs')).imageJobs();
  assert.deepEqual(gone, [at('2')]);
});
