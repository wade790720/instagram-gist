import assert from 'node:assert/strict';
import { beforeEach, test, vi } from 'vitest';
import '@/dev/mock';

vi.mock('./gemini', async orig => ({ ...(await orig<typeof import('./gemini')>()), pause: async () => {} }));

// Fake IG: 10 accounts, 2 a page. `answer` can replace the reply to a page.
type Page = { items: { pk: number }[]; next?: string; total?: number; uid?: string; error?: string };
let answer: (from: number, nth: number) => Page | null | undefined;
let uid = 'me';
let deaf = false;
const read: number[] = [];
const asks: string[] = [];
let back: (id: string) => object;
const closed: number[] = [];
Object.assign(globalThis.chrome, {
  tabs: {
    query: async () => [],
    create: async () => ({ id: 7, status: 'complete' }),
    get: async () => ({ id: 7, status: 'complete' }),
    update: async () => ({}),
    reload: async () => {},
    remove: async (id: number) => { closed.push(id); },
  },
  scripting: {
    executeScript: async ({ args: [kind, next] }: { args: [string, string] }) => {
      if (kind === 'me') return [{ result: deaf ? null : { items: [], uid } }];
      if (kind === 'followsMe') { asks.push(next); return [{ result: back(next) }]; }
      const from = Number(next || 0);
      read.push(from);
      const told = answer(from, read.filter(x => x === from).length);
      return [{ result: told === undefined ? { items: [{ pk: from + 1 }, { pk: from + 2 }], next: from + 2 < 10 ? String(from + 2) : undefined, total: 10, uid } : told }];
    },
  },
});
const { fromIg, followsMe, dropReadings } = await import('./ig');
const { db } = await import('./store');
const go = async (known: string[] = [], maxPages = 40) => {
  const seen: [number, boolean][] = [];
  const r = await fromIg('following', (u: { pk: number }) => ({ id: String(u.pk) }), known, maxPages, (n, _total, _share, resumed) => seen.push([n, resumed]));
  return { ids: r.items.map(x => Number(x.id)), cut: r.cut, seen };
};
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
beforeEach(async () => { await dropReadings(); answer = () => undefined; uid = 'me'; db.lastSync = {}; deaf = false; read.length = closed.length = 0; });

test('stops at the first known account and closes the tab it opened', async () => {
  assert.deepEqual((await go(['4'])).ids, [1, 2, 3]);
  assert.deepEqual(read, [0, 2]);
  assert.deepEqual(closed, [7]);
});

test('a lost connection and a server error are retried on the same page', async () => {
  answer = (from, nth) => (from === 4 && nth === 1 ? null : from === 6 && nth === 1 ? { error: 'HTTP 502', items: [] } : undefined);
  assert.deepEqual((await go()).ids, ALL);
  assert.deepEqual(read, [0, 2, 4, 4, 6, 6, 8]);
});

test('an Instagram limit stops at once, and the next read continues from that page', async () => {
  answer = from => (from === 6 ? { error: 'limited', items: [] } : undefined);
  await assert.rejects(go);
  assert.deepEqual(read, [0, 2, 4, 6], 'a limit is never retried');
  answer = () => undefined;
  read.length = 0;
  const r = await go();
  assert.deepEqual(r.ids, ALL);
  assert.deepEqual(read, [6, 8]);
  assert.deepEqual(r.seen[0], [6, true]);
});

test('a finished read is not repeated until the caller drops it', async () => {
  await go();
  read.length = 0;
  assert.deepEqual((await go()).ids, ALL);
  assert.deepEqual(read, []);
  await dropReadings('following');
  await go();
  assert.equal(read.length, 5);
});

test('a read is never continued for another account, with a position IG rejects, or after a week', async () => {
  const cutOff = async () => {
    await dropReadings();
    answer = from => (from === 6 ? { error: 'limited', items: [] } : undefined);
    await assert.rejects(go);
    answer = () => undefined;
    read.length = 0;
  };
  await cutOff();
  uid = 'someone else';
  assert.deepEqual((await go()).ids, ALL);
  assert.deepEqual(read, [0, 2, 4, 6, 8]);

  await cutOff();
  answer = (from, nth) => (from === 6 && nth === 1 ? { error: 'HTTP 400', items: [] } : undefined);
  assert.deepEqual((await go()).ids, ALL);

  await cutOff();
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + 8 * 864e5);
  await go();
  vi.restoreAllMocks();
  assert.deepEqual(read, [0, 2, 4, 6, 8]);
});

test('a finished read is not handed to another account, and a switch in the middle starts over', async () => {
  await go();
  read.length = 0;
  uid = 'someone else';
  await go();
  assert.equal(read.length, 5);

  await dropReadings();
  read.length = 0;
  answer = (from, nth) => { if (from === 4 && nth === 1) uid = 'third'; return undefined; };
  assert.deepEqual((await go()).ids, ALL);
  assert.deepEqual(read, [0, 2, 4, 0, 2, 4, 6, 8]);
});

test('another account is refused at its first page, and the read of the stored account goes on later', async () => {
  db.lastSync.uid = 'me';
  answer = from => { if (from === 4) uid = 'someone else'; return undefined; };
  await assert.rejects(go, /Instagram/);
  assert.deepEqual(read, [0, 2, 4, 0], 'a switch in the middle');
  await assert.rejects(go);
  assert.deepEqual(read, [0, 2, 4, 0, 0], 'a switch before the sync');
  answer = from => (from === 6 ? { error: 'limited', items: [] } : undefined);
  uid = 'me';
  await assert.rejects(go);
  uid = 'someone else';
  await assert.rejects(go);
  uid = 'me';
  answer = () => undefined;
  read.length = 0;
  assert.deepEqual((await go()).ids, ALL);
  assert.deepEqual(read, [6, 8]);
});

test('a tab that does not answer the account check costs no progress', async () => {
  answer = from => (from === 6 ? { error: 'limited', items: [] } : undefined);
  await assert.rejects(go);
  answer = () => undefined;
  read.length = 0;
  deaf = true;
  assert.deepEqual((await go()).ids, ALL);
  assert.deepEqual(read, [6, 8]);
  await assert.rejects(go, 'a complete list is not used without knowing whose it is');
  deaf = false;
  read.length = 0;
  assert.deepEqual((await go()).ids, ALL);
  assert.deepEqual(read, [], 'and it is still there');
});

test('says when Instagram has more than was read', async () => {
  assert.equal((await go()).cut, false);
  await dropReadings();
  assert.equal((await go([], 2)).cut, true, 'page cap');
  await dropReadings();
  answer = from => (from === 2 ? { items: [{ pk: 3 }], uid, total: 10 } : undefined);
  assert.equal((await go()).cut, true, 'IG ended the list early');
  await dropReadings();
  answer = from => (from === 6 ? { items: [{ pk: 7 }], uid, total: 10 } : undefined);
  assert.equal((await go()).cut, false, 'a few deactivated accounts are normal');
});

test('follow-back lookups skip a refusal, stop at a limit, and judge nobody when the search misses a known follower', async () => {
  const got: string[] = [];
  const ask = (ids: string[]) => {
    asks.length = got.length = 0;
    return followsMe(ids.map(id => ({ id, username: 'u' + id })), { id: 'fan', username: 'fan' }, async (id, yes) => { got.push(id + yes); });
  };
  const found = (id: string, ...followers: string[]) => ({ items: [], uid, followsMe: ['fan fan', ...followers].includes(id) });
  back = id => (id === 'gone ugone' ? { error: 'HTTP 404', items: [] } : found(id, 'a ua'));
  assert.equal(await ask(['a', 'gone', 'b']), true);
  assert.deepEqual(got, ['atrue', 'bfalse']);
  back = id => (id === 'b ub' ? { error: 'limited', items: [] } : found(id));
  await assert.rejects(ask(['a', 'b', 'c']));
  assert.deepEqual(asks, ['fan fan', 'a ua', 'b ub']);
  back = id => (id === 'fan fan' ? found(id) : { error: 'HTTP 404', items: [] });
  assert.equal(await ask(['1', '2', '3', '4', '5', '6', '7']), false);
  assert.equal(asks.length, 6);
  back = () => ({ items: [], uid, followsMe: false });
  assert.equal(await ask(['a', 'b']), false);
  assert.deepEqual([got, asks], [[], ['fan fan']]);
});
