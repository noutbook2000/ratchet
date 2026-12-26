// The page says what the contract would pay. Here it is held against what the contract did pay, in
// cases written down by a random run of the contract's own tests:
//   CASES=$PWD/web/test/cases.json RUNS=300 cargo test -p ratchet whatever
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Cover, Watch } from '../src/lib/ratchet';
import { shareNow, sharesLeft, owed, stateOf, type Bond } from '../src/lib/state';
import { lacking, stale } from '../keeper/round';
import cases from './cases.json';

const DAY = 86_400;
const RULES = { wait: 7 * DAY, confirm: DAY, tail: 30 * DAY };
/** What was known before `settle` and what it paid, or before `close` and the shares that came back. */
type Case = { now: number; fee: number; c: string[]; w: (string | boolean)[]; b: string[] | null; paid?: string; left?: string };
const read = (k: Case) => {
  const [shares, start, end, floor, limit, fee_from, paid] = k.c.map(BigInt);
  const [bond, rate, says] = (k.b ?? ['0', '0', '0']).map(BigInt);
  const [price, began, confirmed, trying_since, trying] = k.w.slice(0, 5).map((x) => BigInt(x as string));
  return {
    c: { shares, start, end, floor, limit, fee_from, paid, bond, rate, bought: 0n } as Cover,
    w: { price, began, confirmed, trying_since, trying, slipping: k.w[5] } as Watch,
    b: k.b && { price: says, slipping: false },
  };
};

test('the page and the contract agree to the last unit', () => {
  const list = (cases as Case[]).filter((k) => k.paid !== undefined);
  const paid = list.filter((k) => k.paid !== '0');
  const short = paid.filter((k) => k.b && BigInt(k.b[2]) < BigInt(k.b[1]));
  assert.ok(list.length > 300 && paid.length > 40 && short.length > 10, 'too few cases to mean anything');
  for (const k of list) {
    const { c, w, b } = read(k);
    assert.equal(owed(c, w, k.now, RULES, k.fee, b), BigInt(k.paid!), JSON.stringify(k));
  }
});

test('the page knows to the last unit how many shares come back', () => {
  const list = (cases as Case[]).filter((k) => k.left !== undefined);
  const some = (f: (k: Case) => boolean) => list.filter(f).length;
  assert.ok(some((k) => k.c[1] === '0') > 20 && some((k) => k.c[6] !== '0') > 20, 'too few cases to mean anything');
  assert.ok(some((k) => k.c[6] !== '0' && BigInt(k.w[0] as string) > BigInt(k.c[3])) > 5, 'no recoveries after a payment');
  for (const k of list) {
    const { c, w } = read(k);
    assert.equal(sharesLeft(c, w.price, k.now, k.fee), BigInt(k.left!), JSON.stringify(k));
  }
});

const T = 1_800_000_000;
const cover = (over: Partial<Cover> = {}) =>
  ({
    shares: 10_000_000_000n,
    start: BigInt(T),
    end: BigInt(T + 30 * DAY),
    bought: BigInt(T - 7 * DAY),
    floor: 990_000_000_000n,
    limit: 5_000_000_000n,
    paid: 0n,
    fee_from: BigInt(T),
    ...over,
  }) as Cover;
const watch = (over: Partial<Watch> = {}) =>
  ({
    price: 1_000_000_000_000n,
    peak: 1_000_000_000_000n,
    slipping: false,
    began: 0n,
    confirmed: 1_000_000_000_000n,
    moved: 0n,
    trying_since: 0n,
    trying: 0n,
    ...over,
  }) as Watch;
const down = (since: number) =>
  watch({
    price: 700_000_000_000n,
    slipping: true,
    began: BigInt(since),
    moved: BigInt(since),
    trying_since: BigInt(since),
    trying: 700_000_000_000n,
  });
const is = (c: Cover, w: Watch, now: number, b?: Bond) => stateOf(c, w, now, RULES, 0, b).is;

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
  // The vault has fallen, and the contract still knows the old number.
  const says = (n: bigint | null) => stateOf(cover(), watch(), T + DAY, RULES, 0, null, n).is;
  assert.deepEqual([says(700_000_000_000n), says(995_000_000_000n), says(null)], ['unseen', 'running', 'running']);
  // A slip that began under the cover keeps it open past its end. One that began later doesn't.
  assert.notEqual(is(cover(), down(T + 29 * DAY), T + 30 * DAY), 'over');
  assert.equal(is(cover(), down(T + 30 * DAY), T + 30 * DAY + 5), 'over');
});

test('shares behind a cover that fell or fell silent stop it from starting, and pay less once it runs', () => {
  const [p, says] = [1_000_000_000_000n, (n: bigint | null) => shareNow(watch(), n)];
  const c = cover({ bond: 6_250_000_000n, rate: p });
  const fresh = { ...c, start: 0n, end: 0n };
  assert.equal(is(fresh, watch(), T, says(p)), 'ready');
  assert.equal(is(fresh, watch(), T, says(980_000_000_000n)), 'void');
  assert.equal(is(fresh, watch(), T, says(null)), 'void');
  // It settled lower long ago, so nothing slips. It is still not enough.
  assert.equal(is(fresh, watch(), T, { price: 700_000_000_000n, slipping: false }), 'void');
  const pays = (n: bigint | null) =>
    owed(c, watch({ price: 400_000_000_000n, began: BigInt(T + DAY), confirmed: 400_000_000_000n }), T + 3 * DAY, RULES, 0, says(n));
  assert.equal(pays(p), 5_000_000_000n);
  assert.equal(pays(800_000_000_000n), 5_000_000_000n);
  assert.equal(pays(500_000_000_000n), 3_125_000_000n);
  assert.equal(pays(3_000_000_000_000n), 5_000_000_000n);
  assert.equal(pays(null), 5_000_000_000n);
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

test('the bot mends the practice vault only when it is very low, and then all the way', () => {
  const one = 1_000_000_000_000n;
  assert.equal(lacking(one, 1_000n), 0n);
  assert.equal(lacking((one * 67n) / 100n, 670n), 0n, 'one robbery is part of the show');
  assert.equal(lacking(one / 4n, 250n), 750n, '1,000 shares at a quarter need three quarters of a coin each');
  assert.equal(lacking(0n, 0n), 0n, 'an empty vault has no number to mend');
});
