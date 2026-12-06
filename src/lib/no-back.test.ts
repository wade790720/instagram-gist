import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import '@/dev/mock';

Object.assign(globalThis, { caches: { open: async () => ({ keys: async () => [] }) } }); // Node has none; sync checks it for covers
const friend = (pk: number) => ({ pk, username: 'u' + pk, full_name: '', is_private: true });
let followers: { read: number[]; total: number; capShare: number };
vi.mock('./ig', () => ({
  fromIg: async (kind: string, _known: string[], _max: number, onPage: (n: number, total: number | undefined, capShare: number) => void) => {
    if (kind === 'saved') return [];
    if (kind === 'following') return [friend(1), friend(2)];
    onPage(followers.read.length, followers.total, followers.capShare);
    return followers.read.map(friend);
  },
}));
let quotaOut = false;
vi.mock('./gemini', async orig => ({
  ...(await orig<typeof import('./gemini')>()),
  gemini: async () => { if (quotaOut) throw new Error('quota'); return '{"1":"person"}'; },
}));

test('sync opens the list of friends not following back, only when there are any, and flags a partial follower read', async () => {
  const { sync } = await import('./actions');
  const { db, ui } = await import('./store');
  const { noBackFriends } = await import('@/core');
  const run = async (f: typeof followers) => {
    followers = f;
    Object.assign(db, { saved: [], following: [], lastSync: {} });
    db.settings = { ...db.settings, apiKey: 'k', lang: 'zh' };
    ui.noBackOpen = false;
    await sync();
    return { open: ui.noBackOpen, names: noBackFriends(db.following, 'zh').map(u => u.username), cut: db.lastSync.followersCut };
  };
  assert.deepEqual(await run({ read: [1], total: 1, capShare: 0.1 }), { open: true, names: ['u2'], cut: false });
  assert.deepEqual(await run({ read: [1, 2], total: 2, capShare: 0.1 }), { open: false, names: [], cut: false });
  assert.equal((await run({ read: [1], total: 5000, capShare: 1 })).cut, true);
});

test('the list pops up once per follow-list read, and a sync that failed after the read does not use it up', async () => {
  const { sync } = await import('./actions');
  const { db, ui } = await import('./store');
  const opens = async () => { ui.noBackOpen = false; await sync(); return ui.noBackOpen; };
  followers = { read: [1], total: 1, capShare: 0.1 };
  Object.assign(db, { saved: [], following: [], lastSync: {} });
  quotaOut = true;
  assert.equal(await opens(), false, 'sorting failed');
  quotaOut = false;
  assert.equal(await opens(), true, 'same day, not shown yet');
  assert.equal(await opens(), false, 'same day, already shown');
  Object.assign(db.lastSync, { following: 1, noBackShown: 1 }); // shown for a read long ago
  assert.equal(await opens(), true, 'lists were read again');
});
