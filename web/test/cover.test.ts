// The site shows what a cover would pay. These are the same cases as in contracts/ratchet/src/test.rs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { afterFall } from '../src/lib/cover';
import { price, span } from '../src/lib/format';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('the YieldBlox day: half comes back, together 975.60', () => {
  const r = afterFall(1_000, 1 - 0.4756);
  near(r.left, 475.6);
  near(r.paid, 500);
  near(r.together, 975.6);
});
test('a loss within the limit leaves 99%', () => near(afterFall(1_000, 0.2).together, 990));
test('the first percent is not paid', () => {
  assert.equal(afterFall(1_000, 0.01).paid, 0);
  assert.equal(afterFall(1_000, 0).paid, 0);
});
test('when everything is gone, half comes back', () => near(afterFall(1_000, 1).together, 500));

test('a share worth a hair under one is not shown as one', () => {
  assert.equal(price(0.99999), '0.9999');
  assert.equal(price(1.0384), '1.0384');
  assert.equal(price(0.4756261), '0.4756');
});
test('times read well', () => {
  assert.deepEqual([span(1), span(10), span(120), span(7_200), span(604_800)], ['1 second', '10 seconds', '2 minutes', '2 hours', '7 days']);
});
