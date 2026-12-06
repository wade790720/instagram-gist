import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import '@/dev/mock';

Object.assign(globalThis, { caches: { open: async () => ({ keys: async () => [] }) } }); // Node has none; sync checks it for images
const ig = { following: [] as number[], cut: false, followersFail: false, followersUid: 'me' };
vi.mock('./ig', () => ({
  dropReadings: async () => {},
  fromIg: async (kind: string, slim: (raw: object) => object) => {
    if (kind === 'followers' && ig.followersFail) throw new Error('limited');
    const ids = kind === 'following' ? ig.following : [];
    return { items: ids.map(pk => slim({ pk, username: 'u' + pk })), cut: kind === 'following' && ig.cut, uid: kind === 'followers' ? ig.followersUid : 'me' };
  },
}));
vi.mock('./gemini', async orig => ({ ...(await orig<typeof import('./gemini')>()), gemini: async () => '{}' }));
const { sync } = await import('./actions');
const { db } = await import('./store');
const ids = () => db.following.map(u => Number(u.id)).sort((a, b) => a - b);
const start = (patch: Partial<typeof ig>, stored: number[] = []) => {
  Object.assign(ig, { following: [], cut: false, followersFail: false, followersUid: 'me' }, patch);
  Object.assign(db, { saved: [], lastSync: {}, following: stored.map(i => ({ id: String(i), username: 'u' + i, name: '', private: false, verified: false, mutual: false, pic: '', cat: '設計', manual: true })) });
};

test('when Instagram sends fewer accounts than it counts, nobody is dropped, however often you sync', async () => {
  start({ following: [1, 2, 5], cut: true }, [1, 2, 3, 4]);
  await sync();
  db.lastSync.following = 0;
  await sync();
  assert.deepEqual(ids(), [1, 2, 3, 4, 5]);
  assert.equal(db.following.find(u => u.id === '4')?.cat, '設計');
});

test('a complete list drops the accounts you unfollowed', async () => {
  start({ following: [1, 2, 3] }, [1, 2, 3, 4]);
  await sync();
  assert.deepEqual(ids(), [1, 2, 3]);
});

test('a first sync whose follower read fails still shows the follows, and reads followers again next time', async () => {
  start({ following: [1, 2], followersFail: true });
  await sync();
  assert.deepEqual(ids(), [1, 2]);
  assert.ok(!db.lastSync.following);
});

test('follows of one account are never matched with followers of another', async () => {
  start({ following: [7], followersUid: 'someone else' }, [1]);
  await sync();
  assert.deepEqual(ids(), [1]);
});
