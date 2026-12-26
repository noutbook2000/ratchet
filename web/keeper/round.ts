import { coinsOf, TESTNET, units } from '../src/lib/config';
import {
  balance,
  deposit,
  everything,
  explain,
  gift,
  inShares,
  inside,
  makeOffer,
  pledge,
  priceOf,
  release,
  report,
  settle,
  startCover,
  watching,
  type Cover,
  type Watch,
} from '../src/lib/ratchet';
import type { Signer } from '../src/lib/soroban';
import { shareNow, stateOf, type Bond, type Rules } from '../src/lib/state';

/** Whether the contract would learn anything from looking at this vault now. */
export function stale(w: Watch, price: bigint, now: number, { confirm, tail }: Rules) {
  if (price !== w.price) return true;
  if (!w.slipping) return false;
  return w.trying_since ? now >= Number(w.trying_since) + confirm : now > Number(w.moved) + tail;
}

/** One look at everything there is. */
export async function round(me: Signer, say: (line: string) => void = console.log) {
  const now = Math.floor(Date.now() / 1000);
  const did = async (what: string, work: Promise<{ hash: string }>) => {
    try {
      say(`${what} ${(await work).hash}`);
    } catch (e) {
      say(`${what} refused: ${explain(e)}`); // somebody else may have been first
    }
  };
  const { offers, covers } = await everything(Infinity);
  const offerOf = new Map(offers.map((o) => [o.id, o]));
  /** The vault whose shares stand behind a cover, if it isn't coins. */
  const behind = (c: Cover) => {
    const o = offerOf.get(c.offer);
    return o && inShares(o) ? o.bond : null;
  };
  const watches = new Map<string, Watch>();
  const bonds = new Map<string, Bond>();
  for (const vault of new Set(covers.flatMap((c) => [c.vault, behind(c) ?? c.vault]))) {
    const known = await watching(vault);
    if (!known) continue;
    const price = await priceOf(vault);
    if (price !== null && stale(known, price, now, TESTNET.rules)) await did(`report ${vault.slice(0, 6)}`, report(me, vault));
    const w = (await watching(vault)) ?? known;
    watches.set(vault, w);
    bonds.set(vault, shareNow(w, price));
  }
  for (const c of covers) {
    const w = watches.get(c.vault);
    const bond = behind(c);
    if (!w || (bond && !bonds.has(bond))) continue;
    const s = stateOf(c, w, now, TESTNET.rules, offerOf.get(c.offer)?.fee_bps, bond ? bonds.get(bond) : null);
    if (s.is === 'ready') await did(`start ${c.id}`, startCover(me, c.id));
    if (s.is === 'owed') await did(`settle ${c.id}`, settle(me, c.id));
    if (s.is === 'over' || s.is === 'void') await did(`release ${c.id}`, release(me, c.id));
  }
}

const DAY = 86_400;
/**
 * Everybody who tries the practice vault takes a little of the money behind it. When little is left, this
 * wallet puts in some of its own, from the testnet faucet. With real money nobody would do that for free.
 */
export async function restock(me: Signer, say: (line: string) => void = console.log, least = { coins: 2_500, shares: 1_200 }) {
  const soon = Math.floor(Date.now() / 1000);
  const { offers } = await everything(Infinity);
  const open = offers.filter((o) => o.vault === TESTNET.practice && Number(o.until) > soon + 60 * DAY);
  const left = (shares: boolean) => coinsOf(open.filter((o) => inShares(o) === shares).reduce((sum, o) => sum + o.free, 0n));
  if (left(false) < least.coins) {
    const { hash } = await makeOffer(me, TESTNET.practice!, units(5_000), 200, soon + 300 * DAY);
    say(`backed the practice vault with coins, ${Math.round(left(false))} was left ${hash}`);
  }
  if (left(true) < least.shares) {
    await deposit(me, TESTNET.reserve!, units(2_500));
    const { hash } = await pledge(me, TESTNET.practice!, TESTNET.reserve!, await balance(TESTNET.reserve!, me.address), 200, soon + 300 * DAY);
    say(`backed the practice vault with shares, ${Math.round(left(true))} was left ${hash}`);
  }
}

const ONE = 1_000_000_000_000n;
/** The coins it takes to bring a vault back to 1, once so many robberies went by that it says less than `low`. */
export const lacking = (price: bigint, assets: bigint, low = (ONE * 35n) / 100n) =>
  price > 0n && price < low ? (assets * (ONE - price)) / price : 0n;

/**
 * Every visitor who robs the practice vault leaves it a third lower for the next one, and after ten of them a
 * share would be worth next to nothing. When it is that low and nobody is in the middle of a fall, the bot gives
 * back what was taken, up to 2,000 XLM a run. A real vault has nobody like that.
 */
export async function mend(me: Signer, say: (line: string) => void = console.log, low?: bigint) {
  const vault = TESTNET.practice!;
  const [price, assets, watch] = await Promise.all([priceOf(vault), inside(vault), watching(vault)]);
  if (price === null || watch?.slipping) return;
  const need = lacking(price, assets, low);
  if (!need) return;
  const most = units(2_000);
  say(`the practice vault was at ${(Number(price) / 1e12).toFixed(4)}, mended ${(await gift(me, vault, need < most ? need : most)).hash}`);
}

/** Real vaults earn. The reserve would not, so the bot leaves it a coin of play money on every run. */
export async function earn(me: Signer, say: (line: string) => void = console.log) {
  say(`the reserve earns 1 XLM ${(await gift(me, TESTNET.reserve!, units(1))).hash}`);
}
