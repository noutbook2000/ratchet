import { coinsOf, TESTNET, testnet, units } from '../src/lib/config';
import { everything, explain, makeOffer, PRICE_UNIT, release, report, settle, startCover, watching, type Watch } from '../src/lib/ratchet';
import { sv, type Signer } from '../src/lib/soroban';
import { stateOf, type Rules } from '../src/lib/state';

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
  const watches = new Map<string, Watch>();
  for (const vault of new Set(covers.map((c) => c.vault))) {
    const known = await watching(vault);
    if (!known) continue;
    const price = await testnet.read<bigint>(vault, 'convert_to_assets', [sv.i128(PRICE_UNIT)]).catch(() => known.price);
    if (stale(known, price, now, TESTNET.rules)) await did(`report ${vault.slice(0, 6)}`, report(me, vault));
    watches.set(vault, (await watching(vault)) ?? known);
  }
  for (const c of covers) {
    const w = watches.get(c.vault);
    if (!w) continue;
    const s = stateOf(c, w, now, TESTNET.rules, offers.find((o) => o.id === c.offer)?.fee_bps);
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
export async function restock(me: Signer, say: (line: string) => void = console.log, least = 2_500) {
  const soon = Math.floor(Date.now() / 1000);
  const { offers } = await everything(Infinity);
  const open = offers.filter((o) => o.vault === TESTNET.practice && Number(o.until) > soon + 60 * DAY);
  const left = coinsOf(open.reduce((sum, o) => sum + o.free, 0n));
  if (left >= least) return;
  const { hash } = await makeOffer(me, TESTNET.practice!, units(5_000), 200, soon + 300 * DAY);
  say(`backed the practice vault, ${Math.round(left)} was left ${hash}`);
}
