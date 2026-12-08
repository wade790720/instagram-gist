import assert from 'node:assert/strict';
import { beforeEach, test, vi } from 'vitest';
import '@/dev/mock';
import { noBackFriends, type Post } from '@/core';

let ai: (prompt: string) => Promise<string>;
const prompts: string[] = [];
vi.mock('./gemini', async orig => ({ ...(await orig<typeof import('./gemini')>()), gemini: async (p: string) => { prompts.push(p); return ai(p); } }));
const { moveItem, resortAll, saveSettings, sortRest, upgrade } = await import('./actions');
const { db, ui } = await import('./store');

const post = (id: string, cat?: string, manual?: boolean): Post => ({ id, code: id, user: 'u', caption: '', alt: '', type: 'image', takenAt: 0, pic: '', thumb: '', ...(cat && { cat }), ...(manual && { manual }) });
const cats = () => db.saved.map(p => p.cat);
const topicList = () => prompts[0].match(/^  [^\s:]+/gm)!.map(c => c.trim());
async function resort() {
  const done = resortAll();
  await vi.waitFor(() => assert.ok(ui.ask));
  if (ui.ask?.kind === 'confirm') ui.ask.resolve(true);
  ui.ask = null;
  await done;
}
beforeEach(() => {
  prompts.length = 0;
  ai = async () => '{}';
  Object.assign(db, { saved: [post('1', '旅遊', true), post('2', '手沖'), post('3', '木工')], following: [], defs: {}, lastSync: {}, summaries: { 手沖: [{ id: 'd', text: 'x', sourceIds: [] }] } });
  db.settings = { ...db.settings, apiKey: 'k', lang: 'zh' };
});

test('a topic picked by hand while the AI is sorting stays', async () => {
  db.saved = [post('1'), post('2')];
  ai = async () => { await moveItem(db.saved[0], '旅遊'); return '{"1":"美食","2":"美食"}'; };
  await sortRest();
  assert.deepEqual(cats(), ['旅遊', '美食']);
});

test('every batch of the first sort can pick any built-in topic', async () => {
  db.saved = Array.from({ length: 200 }, (_, i) => post(String(i)));
  ai = async () => JSON.stringify(Object.fromEntries(db.saved.map((_, i) => [i + 1, '美食'])));
  await sortRest();
  assert.match(prompts[1], /\n  寵物: /);
});

test('switching the AI language keeps the not-following-back list', async () => {
  db.following = [{ id: '5', username: 'f', name: '', private: true, verified: false, mutual: false, pic: '', kind: 'person', checked: 1, cat: '好友' }];
  await saveSettings({ ...db.settings, apiKey: '', lang: 'en' });
  assert.deepEqual(noBackFriends(db.following, 'en').map(u => u.id), ['5']);
});

test('the fixed topics are added once, stay deleted, and follow the AI language', async () => {
  const fresh = upgrade({ defs: { 行銷: '我寫的' } }, 'zh');
  assert.deepEqual([Object.keys(fresh.defs), fresh.defs.行銷], [['網紅', '行銷'], '我寫的']);
  assert.deepEqual(upgrade({ ...fresh, defs: {} }, 'zh').defs, {});
  Object.assign(db, { defs: fresh.defs, saved: [post('1', '網紅')] });
  await saveSettings({ ...db.settings, apiKey: '', lang: 'en' });
  assert.deepEqual([Object.keys(db.defs), db.defs.Marketing, cats()], [['Creators', 'Marketing'], '我寫的', ['Creators']]);
});

test('"Re-sort" sorts into the topics the user had', async () => {
  ai = async () => '{"1":"木工","2":"手沖"}';
  await resort();
  assert.deepEqual(topicList().sort(), ['手沖', '旅遊', '木工'].sort());
  assert.deepEqual(cats(), ['旅遊', '木工', '手沖']);
  assert.deepEqual(db.summaries, {});
});

test('"Re-sort" after a language change starts a new list in that language', async () => {
  db.saved = [post('2', '手沖'), post('3', '木工')];
  db.settings.lang = 'en';
  await resort();
  assert.ok(topicList().includes('Pets') && !topicList().includes('手沖'));
});

test('"Re-sort" that gets no answer from the AI leaves topics and digests as they were, also in storage', async () => {
  ai = async () => { throw new Error('quota'); };
  await resort();
  assert.deepEqual(cats(), ['旅遊', '手沖', '木工']);
  assert.deepEqual(Object.keys(db.summaries), ['手沖']);
  const stored = (await chrome.storage.local.get(null)) as { saved: Post[] };
  assert.deepEqual(stored.saved.map(p => p.cat), ['旅遊', '手沖', '木工']);
});

test('"Re-sort" cut off halfway keeps what was sorted and leaves the rest for "Sort the rest"', async () => {
  db.saved = Array.from({ length: 200 }, (_, i) => post(String(i), '手沖'));
  ai = async () => { if (prompts.length > 1) throw new Error('quota'); return JSON.stringify(Object.fromEntries(db.saved.map((_, i) => [i + 1, '木工']))); };
  await resort();
  assert.deepEqual([cats()[0], cats()[199]], ['木工', undefined]);
});
