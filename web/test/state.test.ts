// The page says what the contract would pay. Here it is held against what the contract did pay, in
// cases written down by a random run of the contract's own tests:
//   CASES=$PWD/web/test/cases.json RUNS=300 cargo test -p ratchet whatever
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Cover, Watch } from '../src/lib/ratchet';
import { owed, stateOf } from '../src/lib/state';
import { stale } from '../keeper/round';
import cases from './cases.json';

const DAY = 86_400;
const RULES = { wait: 7 * DAY, confirm: DAY, tail: 30 * DAY };
type Case = { now: number; fee: number; c: string[]; w: (string | boolean)[]; paid: string };
const read = (k: Case) => {
  const [shares, start, end, floor, limit, fee_from] = k.c.map(BigInt);
  const [price, began, confirmed, trying_since, trying] = k.w.slice(0, 5).map((x) => BigInt(x as string));
  return {
    c: { shares, start, end, floor, limit, fee_from, bought: 0n } as Cover,
    w: { price, began, confirmed, trying_since, trying, slipping: k.w[5] } as Watch,
  };
};

test('the page and the contract agree to the last unit', () => {
  const list = cases as Case[];
  assert.ok(list.length > 300 && list.filter((k) => k.paid !== '0').length > 15, 'too few cases to mean anything');
  for (const k of list) {
    const { c, w } = read(k);
    assert.equal(owed(c, w, k.now, RULES, k.fee), BigInt(k.paid), JSON.stringify(k));
  }
});

const T = 1_800_000_000;
const cover = (over: Partial<Cover> = {}) =>
  ({ shares: 10_000_000_000n, start: BigInt(T), end: BigInt(T + 30 * DAY), bought: BigInt(T - 7 * DAY), floor: 990_000_000_000n, limit: 5_000_000_000n, fee_from: BigInt(T), ...over }) as Cover;
const watch = (over: Partial<Watch> = {}) =>
  ({ price: 1_000_000_000_000n, peak: 1_000_000_000_000n, slipping: false, began: 0n, confirmed: 1_000_000_000_000n, moved: 0n, trying_since: 0n, trying: 0n, ...over }) as Watch;
const down = (since: number) => watch({ price: 700_000_000_000n, slipping: true, began: BigInt(since), moved: BigInt(since), trying_since: BigInt(since), trying: 700_000_000_000n });
const is = (c: Cover, w: Watch, now: number) => stateOf(c, w, now, RULES).is;

test('a cover says what it is waiting for', () => {
  const fresh = cover({ start: 0n, end: 0n });
  assert.equal(is(fresh, watch(), T - 1), 'waiting');
  assert.equal(is(fresh, watch(), T), 'ready');
  assert.equal(is(fresh, down(T - 5), T), 'void');
  assert.equal(is(cover(), watch(), T + DAY), 'running');
  assert.equal(is(cover(), down(T + DAY), T + DAY + 5), 'confirming');
  assert.equal(is(cover(), down(T + DAY), T + 2 * DAY), 'owed');
  assert.equal(is(cover(), down(T + DAY), T + 2 * DAY + 0.284), 'owed'); // a browser's clock has fractions
  assert.equal(is(cover(), watch(), T + 30 * DAY), 'over');
  // A slip that began under the cover keeps it open past its end. One that began later doesn't.
  assert.notEqual(is(cover(), down(T + 29 * DAY), T + 30 * DAY), 'over');
  assert.equal(is(cover(), down(T + 30 * DAY), T + 30 * DAY + 5), 'over');
});

test('the bot shows a vault again only when the contract would learn something', () => {
  const p = 700_000_000_000n;
  assert.ok(!stale(watch(), 1_000_000_000_000n, T, RULES));
  assert.ok(stale(watch(), p, T, RULES), 'a new number');
  assert.ok(!stale(down(T), p, T + DAY - 1, RULES));
  assert.ok(stale(down(T), p, T + DAY, RULES), 'the confirming day is over');
  const settled = watch({ price: p, slipping: true, began: BigInt(T), confirmed: p, moved: BigInt(T + DAY) });
  assert.ok(!stale(settled, p, T + 31 * DAY, RULES));
  assert.ok(stale(settled, p, T + 31 * DAY + 1, RULES), 'the slip is over for good');
});
