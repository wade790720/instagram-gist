import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import '@/dev/mock';

vi.mock('./gemini', async orig => ({ ...(await orig<typeof import('./gemini')>()), pause: async () => {} }));

// Fake IG: two pages of follows (5 accounts in total), and a third that should never be read.
const pages: Record<string, { items: { pk: number }[]; next?: string; total?: number }> = {
  '': { items: [{ pk: 1 }, { pk: 2 }], next: 'a', total: 5 },
  a: { items: [{ pk: 3 }, { pk: 4 }], next: 'b' },
  b: { items: [{ pk: 5 }] },
};
const read: string[] = [];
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
    executeScript: async ({ args: [, next] }: { args: [string, string] }) => { read.push(next); return [{ result: pages[next] }]; },
  },
});

test('fromIg stops at the first known account, reports progress against IG total, and closes the tab it opened', async () => {
  const { fromIg } = await import('./ig');
  const progress: [number, number | undefined][] = [];
  const got = await fromIg<{ pk: number }>('following', ['4'], 40, (n, total) => progress.push([n, total]));
  assert.deepEqual(got.map(u => u.pk), [1, 2, 3]);
  assert.deepEqual(read, ['', 'a'], 'page b is never read once a known account turns up');
  assert.deepEqual(progress, [[2, 5], [3, 5]]);
  assert.deepEqual(closed, [7]);
});
