import deployment from '../../../deployments/testnet.json';
import { Chain } from './soroban';

type Deployment = {
  deployedAt: string | null;
  /** The Ratchet contract. */
  ratchet: string | null;
  /** Coins into a vault and covered with one signature, and out again. It holds nothing itself. */
  landing: string | null;
  /** A demo vault everyone shares, for trying the site with a wallet. */
  practice: string | null;
  /** A second demo vault on the same coin. Its shares may stand behind covers, and go on earning there. */
  reserve: string | null;
  /** The demo vault's code on the ledger: the demo puts up a new vault for every visitor. */
  vaultCode: string | null;
  /** Testnet XLM, as a token. */
  coin: string;
  /** Seconds. A real deployment would use 7 days, 1 day and 30 days. */
  rules: { wait: number; confirm: number; tail: number };
};

export const TESTNET = {
  ...(deployment as Deployment),
  passphrase: 'Test SDF Network ; September 2015',
  rpc: 'https://soroban-testnet.stellar.org',
  friendbot: 'https://friendbot.stellar.org',
  explorer: 'https://stellar.expert/explorer/testnet',
};
/** Real vaults, only ever read here. */
export const MAINNET = {
  passphrase: 'Public Global Stellar Network ; September 2015',
  /** Public RPCs that allow browser requests; tried in turn. */
  rpcs: ['https://mainnet.sorobanrpc.com', 'https://rpc.lightsail.network/', 'https://soroban-rpc.mainnet.stellar.gateway.fm'],
  explorer: 'https://stellar.expert/explorer/public',
};
export const testnet = new Chain([TESTNET.rpc], TESTNET.passphrase);
export const mainnet = new Chain(MAINNET.rpcs, MAINNET.passphrase, 8);

export const isLive = Boolean(TESTNET.ratchet && TESTNET.landing && TESTNET.practice && TESTNET.reserve && TESTNET.vaultCode);

const REPO = 'https://github.com/noutbook2000/ratchet';
export const INSIDE = {
  code: REPO,
  wallets: `${REPO}/blob/main/docs/for-wallets.md`,
  threats: `${REPO}/blob/main/docs/threat-model.md`,
  contract: TESTNET.ratchet && `${TESTNET.explorer}/contract/${TESTNET.ratchet}`,
};

/** Coins and shares of the demo have seven decimals, like everything Stellar issues itself. */
export const UNIT = 10_000_000n;
export const units = (n: number) => BigInt(Math.round(n * 1e7));
export const coinsOf = (v: bigint) => Number(v) / 1e7;

/** Play money for a new testnet account. */
export async function fund(address: string) {
  const r = await fetch(`${TESTNET.friendbot}/?addr=${address}`, { signal: AbortSignal.timeout(40_000) });
  if (!r.ok && r.status !== 400) throw new Error('Testnet’s faucet did not answer. Try again in a minute.');
}
