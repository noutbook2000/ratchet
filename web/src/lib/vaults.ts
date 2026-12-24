// Reads real vaults on mainnet. Nothing here signs or sends anything.
import lastSeen from '../data/last-seen.json';
import { mainnet } from './config';
import { ContractError, sv } from './soroban';

export type KnownVault = { id: string; name: string; coin: string; dollars: boolean };
/** The largest vaults on Stellar whose share says what it is worth. */
export const VAULTS: KnownVault[] = [
  { id: 'CALFCZ4TY2CLHDHNJWCZX6JKYGUPV7P3GNQ3UVABXNE5JCV2E774APUM', name: 'sentUSDC', coin: 'USDC', dollars: true },
  { id: 'CDUUKPCCGY5NAGCYWEBXVAGVUEDGICB4QLBQMLJTOE4F62AKOEVQPQTH', name: 'sentPYUSD', coin: 'PYUSD', dollars: true },
  { id: 'CCL3WITWFFXIHV2I52ECV5DPIEOFSTU3PBPR53ILPLF2IP5KHECXRUTY', name: 'earnUSDC', coin: 'USDC', dollars: true },
  { id: 'CC6TRAPQD3NK7THUKWPV5SL2JHKQGNXZVB6S6MVYFSLRWAKEFUWZKZ7J', name: 'earnXLM', coin: 'XLM', dollars: false },
  { id: 'CAY66YC6UHJVYN2UZJSTT3N6EKAXEWGLUDRVFVCUDKXIIF62I4SZFFNJ', name: 'sentXLM', coin: 'XLM', dollars: false },
];

/** The lending pool that was robbed on February 22, 2026. One share of its XLM used to be worth one XLM or more. */
export const YIELDBLOX = 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS';
const XLM = 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA';

export type Seen = { price: number; holds: number };
/** The numbers as they were when the site was built. Shown until the network answers, and dated if it doesn't. */
export const LAST_SEEN = lastSeen as { on: string; yieldblox: number; vaults: Record<string, Seen> };

/** What is left of one XLM in the YieldBlox pool. */
export async function readYieldblox(): Promise<number> {
  const r = await mainnet.read<{ data: { b_rate: bigint } }>(YIELDBLOX, 'get_reserve', [sv.addr(XLM)]);
  return Number(r.data.b_rate) / 1e12;
}

export type Vault = Seen & {
  id: string;
  name: string;
  coin: string;
  /** The most its curator may write off in one day, as a share of what is lent out. */
  dailyLoss?: number;
  /** The share of its coins that sits in the curators' own wallets, by the curators' word. */
  onWallets?: number;
  paused?: boolean;
};

export class NotAVault extends Error {
  constructor() {
    super('This contract does not say what one of its shares is worth, so Ratchet can’t cover it.');
  }
}

const maybe = <T,>(p: Promise<T>) => p.catch((e) => {
  if (e instanceof ContractError) return undefined; // this vault has no such function
  throw e;
});

/** Price and size of a vault: two questions, so many vaults can be read at once. */
export async function glance(v: KnownVault): Promise<Seen> {
  const [price, holds] = await Promise.all([
    mainnet.read<bigint>(v.id, 'convert_to_assets', [sv.i128(10n ** 13n)]),
    mainnet.read<bigint>(v.id, 'total_assets'),
  ]);
  return { price: Number(price) / 1e7, holds: Number(holds) / 1e7 };
}

/** Everything the site says about one vault. */
export async function readVault(id: string): Promise<Vault> {
  const ask = <T,>(fn: string, args: Parameters<typeof mainnet.read>[2] = []) => maybe(mainnet.read<T>(id, fn, args));
  const [asset, decimals] = await Promise.all([ask<string>('query_asset'), ask<number>('decimals')]);
  if (!asset || decimals === undefined) throw new NotAVault();
  const [worth, total, symbol, coin, coinDecimals, limit, window, seconds, onWallets, paused] = await Promise.all([
    ask<bigint>('convert_to_assets', [sv.i128(10n ** BigInt(decimals))]),
    ask<bigint>('total_assets'),
    ask<string>('symbol'),
    maybe(mainnet.read<string>(asset, 'symbol')),
    maybe(mainnet.read<number>(asset, 'decimals')),
    ask<number>('get_aum_decrease_limit'),
    ask<number>('get_aum_window_dec_limit'),
    ask<bigint>('get_aum_window_duration'),
    ask<bigint>('get_wallet_deployed_assets'),
    ask<boolean>('is_paused'),
  ]);
  if (typeof worth !== 'bigint') throw new NotAVault();
  const scale = 10 ** (coinDecimals ?? 7);
  const known = VAULTS.find((v) => v.id === id);
  // The limit on one write-off says little by itself: what counts is how much fits into a day.
  const perDay = limit !== undefined && window !== undefined && Number(seconds) >= 86_400 ? Math.min(1, Number(window) / 10_000) : undefined;
  return {
    id,
    name: known?.name ?? symbol ?? 'This vault',
    coin: known?.coin ?? (coin === 'native' ? 'XLM' : (coin ?? 'coins')),
    price: Number(worth) / scale,
    holds: total === undefined ? 0 : Number(total) / scale,
    dailyLoss: perDay,
    onWallets: onWallets !== undefined && total ? Number(onWallets) / Number(total) : undefined,
    paused,
  };
}
