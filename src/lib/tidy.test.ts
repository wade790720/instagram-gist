import assert from 'node:assert/strict';
import { test } from 'vitest';
import '@/dev/mock';

test('applying Tidy keeps topics added in Settings and the descriptions the user wrote', async () => {
  const { applyTidy } = await import('./actions');
  const { db } = await import('./store');
  db.saved = [{ id: '1', code: 'c', user: 'u', caption: '', alt: '', type: 'image', takenAt: 0, pic: '', thumb: '', cat: '行銷' },
    { id: '2', code: 'd', user: 'u', caption: '', alt: '', type: 'image', takenAt: 0, pic: '', thumb: '', cat: '廣告' }];
  db.following = [];
  db.defs = { 食譜: '做菜的影片', 行銷: '我自己寫的說明', 廣告: '舊的' };
  await applyTidy([['廣告', '行銷']], { 行銷: 'AI 寫的說明' });
  assert.equal(db.defs['食譜'], '做菜的影片', 'an added topic with no posts survives');
  assert.equal(db.defs['行銷'], '我自己寫的說明', "the user's words beat the AI's");
  assert.ok(!('廣告' in db.defs), 'a merged-away topic loses its entry');
});
