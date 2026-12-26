import assert from 'node:assert/strict';
import test from 'node:test';
import { onAsked, waitFor, whoIsAsked } from '../src/lib/asked';

test('while a wallet is asked the page knows which one, and afterwards nobody is', async () => {
  const seen: (string | undefined)[] = [];
  const off = onAsked(() => seen.push(whoIsAsked()?.name));
  assert.equal(await waitFor('Varial', async () => 'signed'), 'signed');
  await assert.rejects(
    waitFor('Varial', async () => {
      throw new Error('declined');
    }),
    /declined/,
  );
  off();
  assert.deepEqual(seen, ['Varial', undefined, 'Varial', undefined]);
  assert.equal(whoIsAsked(), null);
});

test('whoever stops waiting gets the page back, and a late signature goes nowhere', async () => {
  let answer = (_: string) => {};
  let sent = false;
  const work = waitFor('Varial', () => new Promise<string>((r) => (answer = r))).then(() => {
    sent = true;
  });
  whoIsAsked()!.stop();
  await assert.rejects(work, /nothing was sent/);
  assert.equal(whoIsAsked(), null);
  answer('signed after all');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent, false);
});
