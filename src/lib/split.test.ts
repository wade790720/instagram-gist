import assert from 'node:assert/strict';
import { beforeEach, test, vi } from 'vitest';
import '@/dev/mock';
import type { Post } from '@/core';

let ai: (prompt: string) => string;
const prompts: string[] = [];
vi.mock('./gemini', async orig => ({ ...(await orig<typeof import('./gemini')>()), gemini: async (p: string) => { prompts.push(p); return ai(p); } }));
const { applySplit, splitTopics } = await import('./actions');
const { db, ui } = await import('./store');

const post = (i: number, cat: string, caption = ''): Post => ({ id: cat + i, code: 'c', user: 'u' + i, caption, alt: '', type: 'image', takenAt: 0, pic: '', thumb: '', cat });
const many = (n: number, cat: string, caption: string) => Array.from({ length: n }, (_, i) => post(i, cat, `${caption}${i}`));
const count = (cat: string) => db.saved.filter(p => p.cat === cat).length;
const sortBy = (words: Record<string, string>) => (p: string) => JSON.stringify(Object.fromEntries(
  [...p.matchAll(/^(\d+)\. (.*)$/gm)].map(([, n, text]) => [n, Object.entries(words).find(([w]) => text.includes(w))?.[1] ?? ''])));

beforeEach(() => {
  prompts.length = 0;
  ui.split = null;
  Object.assign(db, { saved: [...many(12, '運動', 'ski'), ...many(25, '運動', 'run'), ...many(3, '生活', 'snow ski')], following: [], defs: {}, summaries: {} });
  db.saved[0].manual = true;
  db.settings = { ...db.settings, apiKey: 'k', lang: 'zh' };
});

test('a smaller topic is offered, gathers items from every topic, and leaves hand-picked ones', async () => {
  ai = p => (p.includes('too broad') ? '{"滑雪":"雪場與教學","運動":"已經有了","跑步機器":"名稱太長","瑜珈":"太少"}' : sortBy({ ski: '滑雪', run1: '亂取', run5: '瑜珈' })(p));
  db.saved.splice(20, 13);
  await splitTopics();
  assert.equal(ui.split, null, 'the big topic is under 25 items now');
  db.saved.push(...many(10, '運動', 'run'));
  await splitTopics();
  assert.deepEqual(ui.split!.map(g => [g.name, g.items.length]), [['滑雪', 14]]);
  assert.equal(count('滑雪'), 0);
  await applySplit(ui.split!);
  assert.deepEqual([count('滑雪'), db.saved[0].cat, count('生活'), count('亂取'), db.defs.滑雪], [14, '運動', 0, 0, '雪場與教學']);
});

test('a smaller topic needs more than 5 items', async () => {
  const offered = async (ski: number) => {
    ui.split = null;
    db.saved = [...many(ski, '運動', 'ski'), ...many(25 - ski, '運動', 'run')];
    await splitTopics();
    return (ui.split as { name: string }[] | null)?.map(g => g.name) ?? [];
  };
  ai = p => (p.includes('too broad') ? '{"滑雪":"雪場"}' : sortBy({ ski: '滑雪' })(p));
  assert.deepEqual([await offered(5), await offered(6)], [[], ['滑雪']]);
});

test('an empty topic the user added is filled, however few items fit', async () => {
  db.saved = [...many(4, '時尚', 'hair'), ...many(4, '時尚', 'dress')];
  db.defs = { 美髮: '剪髮' };
  ai = sortBy({ hair: '美髮' });
  await splitTopics();
  assert.equal(prompts.length, 1);
  assert.deepEqual(ui.split!.map(g => [g.name, g.def, g.items.length]), [['美髮', '剪髮', 4]]);
});
