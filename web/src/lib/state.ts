// What a cover is waiting for, told from what the contract keeps. The same rules as `release`, `start`
// and `pay` in contracts/ratchet/src/lib.rs, so the page only offers what the contract will accept.
import type { Cover, Watch } from './ratchet';

export type Rules = { wait: number; confirm: number; tail: number };
export type CoverState =
  | { is: 'waiting'; left: number }
  | { is: 'ready' }
  /** The number slipped before the cover began, so it never will. */
  | { is: 'void' }
  | { is: 'running'; until: number }
  /** Down, but not for long enough. */
  | { is: 'confirming'; left: number }
  | { is: 'owed'; amount: number }
  | { is: 'over' };

const UNIT = 1_000_000_000_000n;
const YEAR = 31_536_000n;
const least = (a: bigint, b: bigint) => (a < b ? a : b);
const most = (a: bigint, b: bigint) => (a > b ? a : b);

/** What the contract would pay now if somebody called `settle` and the vault still said what it said last. */
export function owed(c: Cover, w: Watch, now: number, rules: Rules, feeBps = 0): bigint {
  if (c.start === 0n || c.limit === 0n || w.began < c.start || w.began >= c.end) return 0n;
  let confirmed = w.confirmed;
  if (w.slipping && w.trying_since && now >= Number(w.trying_since) + rules.confirm) confirmed = least(confirmed, most(w.trying, w.price));
  const price = most(confirmed, w.price);
  if (price >= c.floor) return 0n;
  const until = least(BigInt(Math.floor(now)), c.end);
  const fee = until > c.fee_from ? (c.shares * BigInt(feeBps) * (until - c.fee_from)) / (10_000n * YEAR) : 0n;
  return least(c.limit, ((c.shares - fee) * (c.floor - price)) / UNIT);
}

export function stateOf(c: Cover, watch: Watch, now: number, rules: Rules, feeBps = 0): CoverState {
  if (c.start === 0n) {
    if (watch.slipping) return { is: 'void' };
    const left = Number(c.bought) + rules.wait - now;
    return left > 0 ? { is: 'waiting', left } : { is: 'ready' };
  }
  const amount = owed(c, watch, now, rules, feeBps);
  if (amount > 0n) return { is: 'owed', amount: Number(amount) / 1e7 };
  const mine = watch.slipping && watch.began >= c.start && watch.began < c.end;
  if (mine && watch.trying_since && watch.price < c.floor && c.limit > 0n) {
    return { is: 'confirming', left: Math.max(0, Number(watch.trying_since) + rules.confirm - now) };
  }
  if (now >= Number(c.end) && !(watch.slipping && watch.began < c.end)) return { is: 'over' };
  return { is: 'running', until: Number(c.end) };
}
