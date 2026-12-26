// What a cover is waiting for, told from what the contract keeps. The same rules as `release`, `start`
// and `pay` in contracts/ratchet/src/lib.rs, so the page only offers what the contract will accept.
import type { Cover, Watch } from './ratchet';

export type Rules = { wait: number; confirm: number; tail: number };
/** A vault's shares: what they are worth, and whether they can't be relied on now. Used for those that stand behind a cover. */
export type Bond = { price: bigint; slipping: boolean };
export type CoverState =
  | { is: 'waiting'; left: number }
  | { is: 'ready' }
  /** The number, or the bond's, slipped before the cover began, so it never will. */
  | { is: 'void' }
  | { is: 'running'; until: number }
  /** The vault says less than it did, and nobody has shown that to the contract. */
  | { is: 'unseen' }
  /** Down, but not for long enough. */
  | { is: 'confirming'; left: number }
  | { is: 'owed'; amount: number }
  | { is: 'over' };

const UNIT = 1_000_000_000_000n;
const YEAR = 31_536_000n;
const least = (a: bigint, b: bigint) => (a < b ? a : b);
const most = (a: bigint, b: bigint) => (a > b ? a : b);

/** What the contract would write down about a vault if it looked now. `says` is null when the vault doesn't answer. */
export const shareNow = (w: Watch, says: bigint | null): Bond =>
  says === null ? { price: w.price, slipping: true } : { price: says, slipping: says < (most(w.peak, says) * 9_900n) / 10_000n };

/** The backer's fee, in shares, that has come up since it was last taken. */
export function feeOf(c: Cover, now: number, feeBps: number): bigint {
  const t = BigInt(Math.floor(now));
  const until = c.start === 0n ? t : least(t, c.end);
  return c.limit > 0n && until > c.fee_from ? (c.shares * BigInt(feeBps) * (until - c.fee_from)) / (10_000n * YEAR) : 0n;
}

/** What the contract would pay now if somebody called `settle` and the vault still said what it said last. */
export function owed(c: Cover, w: Watch, now: number, rules: Rules, feeBps = 0, bond: Bond | null = null): bigint {
  if (c.start === 0n || c.limit === 0n || w.began < c.start || w.began >= c.end) return 0n;
  let confirmed = w.confirmed;
  if (w.slipping && w.trying_since && now >= Number(w.trying_since) + rules.confirm) confirmed = least(confirmed, most(w.trying, w.price));
  const price = most(confirmed, w.price);
  if (price >= c.floor) return 0n;
  const due = least(c.limit, ((c.shares - feeOf(c, now, feeBps)) * (c.floor - price)) / UNIT);
  // Shares that have fallen since count for less. They never count for more than at the start.
  return bond ? least(due, (c.bond * least(bond.price, c.rate)) / UNIT) : due;
}

/** The shares that come back when a cover is closed at `now`: less the fee, and less what the backer is owed after a recovery. */
export function sharesLeft(c: Cover, price: bigint, now: number, feeBps: number): bigint {
  const left = c.shares - feeOf(c, now, feeBps);
  if (c.paid === 0n || price <= c.floor) return left;
  return left - (least((left * (price - c.floor)) / UNIT, c.paid) * UNIT) / price;
}

export function stateOf(
  c: Cover,
  watch: Watch,
  now: number,
  rules: Rules,
  feeBps = 0,
  bond: Bond | null = null,
  says: bigint | null = null,
): CoverState {
  if (c.start === 0n) {
    if (watch.slipping || (bond && (bond.slipping || (c.bond * bond.price) / UNIT < c.limit))) return { is: 'void' };
    const left = Number(c.bought) + rules.wait - now;
    return left > 0 ? { is: 'waiting', left } : { is: 'ready' };
  }
  const amount = owed(c, watch, now, rules, feeBps, bond);
  if (amount > 0n) return { is: 'owed', amount: Number(amount) / 1e7 };
  const mine = watch.slipping && watch.began >= c.start && watch.began < c.end;
  if (mine && watch.trying_since && watch.price < c.floor && c.limit > 0n) {
    return { is: 'confirming', left: Math.max(0, Number(watch.trying_since) + rules.confirm - now) };
  }
  if (now >= Number(c.end) && !(watch.slipping && watch.began < c.end)) return { is: 'over' };
  if (says !== null && !watch.slipping && shareNow(watch, says).slipping) return { is: 'unseen' };
  return { is: 'running', until: Number(c.end) };
}
