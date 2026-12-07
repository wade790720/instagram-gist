import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import '@/dev/mock';

Object.assign(globalThis, { caches: { open: async () => ({ keys: async () => [] }) } }); // Node has none; sync checks it for covers
const friend = (pk: number) => ({ pk, username: 'u' + pk, full_name: '', is_private: true });
let follows = [1, 2];
let followers: { read: number[]; cut: boolean; total?: number };
let account = 'me';
const asked: string[] = [];
const followsBack = new Set<string>();
const pagesAsked: number[] = [];
let limitAfter = Infinity;
vi.mock('./ig', () => ({
  dropReadings: async () => {},
  fromIg: async (kind: string, slim: (raw: object) => object, _known: string[], maxPages: number) => {
    if (kind === 'followers') pagesAsked.push(maxPages);
    return {
      items: (kind === 'saved' ? [] : kind === 'following' ? follows : followers.read).map(friend).map(slim),
      cut: kind === 'followers' && followers.cut, total: kind === 'followers' ? followers.total ?? followers.read.length : undefined, pages: 40, uid: account,
    };
  },
  followsMe: async (people: { id: string }[], _control: object, onAnswer: (id: string, yes: boolean, uid: string) => Promise<void>) => {
    for (const [i, id] of people.map(p => p.id).entries()) {
      if (i >= limitAfter) throw new Error('limited');
      asked.push(id);
      await onAnswer(id, followsBack.has(id), account);
    }
    return true;
  },
}));
let quotaOut = false;
vi.mock('./gemini', async orig => ({
  ...(await orig<typeof import('./gemini')>()),
  gemini: async () => { if (quotaOut) throw new Error('quota'); return JSON.stringify(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, 'person']))); },
}));

test('sync opens the list of friends not following back, only when there are any', async () => {
  const { sync } = await import('./actions');
  const { db, ui } = await import('./store');
  const { noBackFriends } = await import('@/core');
  const run = async (f: typeof followers) => {
    followers = f;
    Object.assign(db, { saved: [], following: [], lastSync: {} });
    db.settings = { ...db.settings, apiKey: 'k', lang: 'zh' };
    ui.noBackOpen = false;
    await sync();
    return { open: ui.noBackOpen, names: noBackFriends(db.following, 'zh').map(u => u.username) };
  };
  assert.deepEqual(await run({ read: [1], cut: false }), { open: true, names: ['u2'] });
  assert.deepEqual(await run({ read: [1, 2], cut: false }), { open: false, names: [] });
  assert.deepEqual(asked, [], 'a full follower list leaves nothing to ask');
});

test('the list pops up once per follow-list read, and a sync that failed after the read does not use it up', async () => {
  const { sync } = await import('./actions');
  const { db, ui } = await import('./store');
  const opens = async () => { ui.noBackOpen = false; await sync(); return ui.noBackOpen; };
  followers = { read: [1], cut: false };
  Object.assign(db, { saved: [], following: [], lastSync: {} });
  quotaOut = true;
  assert.equal(await opens(), false, 'sorting failed');
  quotaOut = false;
  assert.equal(await opens(), true, 'same day, not shown yet');
  assert.equal(await opens(), false, 'same day, already shown');
  Object.assign(db.lastSync, { following: 1, noBackShown: 1 }); // shown for a read long ago
  assert.equal(await opens(), true, 'lists were read again');
});

test('with too many followers to read, each friend is asked about, remembered, and checked again after a week', async () => {
  const { sync } = await import('./actions');
  const { db, ui } = await import('./store');
  const { noBackFriends, uncheckedFriends } = await import('@/core');
  const names = () => noBackFriends(db.following, 'zh').map(u => u.username);
  const start = () => { Object.assign(db, { saved: [], following: [], lastSync: {} }); asked.length = 0; };
  const nextDay = async () => { Object.assign(db.lastSync, { following: 1, asked: 0 }); asked.length = 0; await sync(); return [...asked].sort(); };
  follows = [1, 2, 3];
  followers = { read: [1], cut: true, total: 100_000 };
  followsBack.add('2');

  start();
  limitAfter = 0;
  await sync();
  assert.deepEqual(names(), [], 'nobody is called out before Instagram answered');
  assert.equal(uncheckedFriends(db.following, 'zh').length, 2);
  limitAfter = Infinity;
  ui.noBackOpen = false;
  await sync();
  assert.deepEqual(asked, [], 'at most one round an hour');
  db.lastSync.asked = 0;
  await sync();
  assert.deepEqual([...asked].sort(), ['2', '3']);
  assert.deepEqual(names(), ['u3']);
  assert.equal(ui.noBackOpen, true);

  assert.deepEqual(await nextDay(), [], 'answers are remembered');
  assert.deepEqual(names(), ['u3']);
  followers.read = [77];
  await nextDay();
  assert.deepEqual(names(), ['u3'], 'dropping out of the part that was read proves nothing');

  for (const u of db.following) u.checked = 1;
  followsBack.clear();
  assert.deepEqual(await nextDay(), ['1', '2', '3']);
  assert.deepEqual(names(), ['u1', 'u2', 'u3']);

  account = 'other';
  followsBack.add('1').add('2').add('3');
  assert.deepEqual(await nextDay(), ['1', '2', '3'], 'answers about another account are not reused');
  assert.deepEqual(names(), []);
  account = 'me';
});

test('answers for another account are refused, and its lists are read next time', async () => {
  const { sync } = await import('./actions');
  const { db } = await import('./store');
  Object.assign(db, { saved: [], lastSync: { following: Date.now(), uid: 'me', follower: { id: '77', username: 'u77' } }, following: [{ id: '1', username: 'u1', name: '', private: true, verified: false, mutual: false, pic: '', cat: '好友', kind: 'person' }] });
  account = 'other';
  await sync();
  account = 'me';
  assert.equal(db.following[0].checked, undefined);
  assert.equal(db.lastSync.following, 0);
});

test('the follower list is read to its end when that takes fewer requests than asking', async () => {
  const { sync } = await import('./actions');
  const { db } = await import('./store');
  const caps = async (total: number) => {
    Object.assign(db, { saved: [], following: [], lastSync: {} });
    pagesAsked.length = 0;
    followers = { read: Array.from({ length: 1000 }, (_, i) => 5000 + i), cut: true, total };
    await sync();
    return pagesAsked;
  };
  follows = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal((await caps(3000)).length, 2, '80 more pages beat 100 questions');
  assert.equal((await caps(100_000)).length, 1);
  follows = [1];
  assert.equal((await caps(2000)).length, 2, 'a short rest is always read');
  assert.equal((await caps(3000)).length, 1);
});

test('when the follower list ends a little short, missing friends are asked about before they are listed', async () => {
  const { sync } = await import('./actions');
  const { db } = await import('./store');
  const { noBackFriends } = await import('@/core');
  Object.assign(db, { saved: [], following: [], lastSync: {} });
  follows = [1, 2, 3];
  followers = { read: [1, ...Array.from({ length: 999 }, (_, i) => 5000 + i)], cut: false, total: 1040 };
  followsBack.clear();
  followsBack.add('1').add('2');
  asked.length = 0;
  await sync();
  assert.deepEqual([...asked].sort(), ['2', '3']);
  assert.deepEqual(noBackFriends(db.following, 'zh').map(u => u.id), ['3']);
  followers.read[0] = 9999;
  followsBack.delete('1');
  Object.assign(db.lastSync, { following: 1, asked: 0 });
  asked.length = 0;
  await sync();
  assert.deepEqual([...asked].sort(), ['1', '2'], 'someone who left the list is asked about the same day; a known no is not asked again');
  assert.deepEqual(noBackFriends(db.following, 'zh').map(u => u.id), ['1', '3']);
});
