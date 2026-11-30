import assert from 'node:assert/strict';
import { test } from 'vitest';
import '@/dev/mock';

test('Stop during a pause ends the action at once and frees the app for the next one', async () => {
  const { cancelRun, run } = await import('./actions');
  const { checkCancel, pause } = await import('./gemini');
  const { ui } = await import('./store');
  let steps = 0;
  const started = Date.now();
  const running = run(async () => {
    for (;;) {
      checkCancel();
      steps++;
      await pause(5000);
    }
  });
  setTimeout(cancelRun, 50);
  await running;
  assert.equal(steps, 1);
  assert.ok(Date.now() - started < 1000, 'the 5 s pause ended early');
  assert.equal(ui.busy, false);
  assert.equal(ui.cancel, null);
});
