// Everything the site does with the Ratchet contract and the demo vaults, on testnet. Every request
// goes through the guard before the wallet sees it, and once more when the wallet hands it back.
import type { xdr } from '@stellar/stellar-sdk';
import { create, ContractError, invoke, sv, type Signer } from './soroban';
import { TESTNET, testnet } from './config';
import { assertExactly, assertSigned, type Call } from './guard';
import { feeOf, shareNow, sharesLeft, type Bond } from './state';

// What the contract keeps. Names and types follow contracts/ratchet/src/lib.rs.
export type Offer = {
  backer: string;
  vault: string;
  asset: string;
  bond: string;
  fee_bps: number;
  free: bigint;
  locked: bigint;
  until: bigint;
};
export type Cover = {
  owner: string;
  offer: bigint;
  vault: string;
  shares: bigint;
  bought: bigint;
  term: bigint;
  start: bigint;
  end: bigint;
  entry: bigint;
  floor: bigint;
  limit: bigint;
  bond: bigint;
  rate: bigint;
  paid: bigint;
  fee_from: bigint;
};
export type Watch = {
  price: bigint;
  peak: bigint;
  slipping: boolean;
  began: bigint;
  confirmed: bigint;
  moved: bigint;
  trying_since: bigint;
  trying: bigint;
};
/** The contract asks for the worth of this many of the vault's smallest units. */
export const PRICE_UNIT = 1_000_000_000_000n;
/** So many times what they have to cover are locked when shares stand behind it. */
export const SPARE = 1.25;
const YEAR = 31_536_000;

const SAID: Record<number, string> = {
  1: 'That amount is too small. The least is 1 coin.',
  2: 'The yearly fee has to be between 0.01% and 100%.',
  3: 'This offer ends before a cover that long would.',
  4: 'This offer or cover is not there any more.',
  5: 'The offer has less free money than this needs.',
  6: 'The number is below its best, the vault’s own or that of the shares behind it, so no new cover starts now.',
  7: 'The vault did not say what a share is worth.',
  8: 'The waiting time is not over yet.',
  9: 'This cover has already started.',
  10: 'This cover is still running.',
  11: 'Shares of that vault can’t stand behind this one.',
  // From contracts/landing.
  21: 'This offer stands behind another vault.',
  22: 'The vault’s number went up while you were signing. Nothing was taken. Press again.',
  23: 'The vault’s number fell while you were signing. Nothing was taken out. Look at it again.',
};
/** A plain sentence for anything that went wrong. */
export function explain(e: unknown): string {
  if (e instanceof ContractError) return (e.code && SAID[e.code]) || 'The contract said no. Look again at the amounts.';
  // What the browser itself says about a lost connection helps nobody.
  const lost = e instanceof TypeError || e instanceof DOMException;
  if (e instanceof Error && !lost && e.message.length < 200) return e.message;
  return 'The network did not take that one. Try again.';
}

/** A call, with each argument as the site means it and as the network wants it. */
type Arg = [value: unknown, val: xdr.ScVal];
const who = (a: string): Arg => [a, sv.addr(a)];
const amount = (v: bigint): Arg => [v, sv.i128(v)];
const long = (v: bigint | number): Arg => [BigInt(v), sv.u64(v)];
const short = (v: number): Arg => [v, sv.u32(v)];

/** What the visitor approves inside a call: their own coins or shares moving, to one place. */
const moves = (token: string, from: string, to: string, v: bigint): Call => ({ contract: token, fn: 'transfer', args: [from, to, v], inner: [] });

async function send(signer: Signer, contract: string, fn: string, args: Arg[], approves?: Call[]) {
  const asked: Call = { contract, fn, args: args.map(([v]) => v), inner: approves ?? [] };
  const guarded: Signer = {
    address: signer.address,
    quiet: signer.quiet,
    sign: async (txXdr, passphrase) => {
      assertExactly(txXdr, passphrase, asked, approves !== undefined);
      const signed = await signer.sign(txXdr, passphrase);
      assertSigned(txXdr, signed, passphrase, signer.address);
      return signed;
    },
  };
  return invoke(
    testnet,
    guarded,
    contract,
    fn,
    args.map(([, val]) => val),
  );
}
const ratchet = () => {
  if (!TESTNET.ratchet) throw new Error('Ratchet is not on testnet yet.');
  return TESTNET.ratchet;
};
const landing = () => {
  if (!TESTNET.landing) throw new Error('This is not on testnet yet.');
  return TESTNET.landing;
};
const idOf = (sent: { result: unknown }) => BigInt(sent.result as bigint);

// ───────────── the demo vault ─────────────

export const newVault = (signer: Signer) => create(testnet, signer, TESTNET.vaultCode!, [sv.addr(TESTNET.coin)]);
export const deposit = (signer: Signer, vault: string, coins: bigint) =>
  send(
    signer,
    vault,
    'deposit',
    [amount(coins), who(signer.address), who(signer.address), who(signer.address)],
    [moves(TESTNET.coin, signer.address, vault, coins)],
  );
export const redeem = (signer: Signer, vault: string, shares: bigint) =>
  send(signer, vault, 'redeem', [amount(shares), who(signer.address), who(signer.address), who(signer.address)], []);
/** The hole the demo vault has on purpose. */
export const rob = (signer: Signer, vault: string, bps: number) => send(signer, vault, 'rob', [who(signer.address), short(bps)], []);

/** Coins given to a vault without a deposit are what it earns. */
export const gift = (signer: Signer, to: string, coins: bigint) =>
  send(signer, TESTNET.coin, 'transfer', [who(signer.address), who(to), amount(coins)], []);

export const balance = (token: string, address: string) => testnet.read<bigint>(token, 'balance', [sv.addr(address)]);
/** All the coins a vault holds. */
export const inside = (vault: string) => testnet.read<bigint>(vault, 'total_assets');
export const worth = (vault: string, shares: bigint) => testnet.read<bigint>(vault, 'convert_to_assets', [sv.i128(shares)]);

// ───────────── the backer ─────────────

export async function makeOffer(signer: Signer, vault: string, coins: bigint, feeBps: number, until: number) {
  const asset = await testnet.read<string>(vault, 'query_asset');
  const sent = await send(
    signer,
    ratchet(),
    'offer',
    [who(signer.address), who(vault), amount(coins), short(feeBps), long(until)],
    [moves(asset, signer.address, ratchet(), coins)],
  );
  return { hash: sent.hash, id: idOf(sent) };
}
/** Locks shares of another vault instead of coins. They go on earning there. */
export async function pledge(signer: Signer, vault: string, bond: string, shares: bigint, feeBps: number, until: number) {
  const sent = await send(
    signer,
    ratchet(),
    'pledge',
    [who(signer.address), who(vault), who(bond), amount(shares), short(feeBps), long(until)],
    [moves(bond, signer.address, ratchet(), shares)],
  );
  return { hash: sent.hash, id: idOf(sent) };
}
export const inShares = (o: Offer) => o.bond !== o.asset;
export const takeBack = (signer: Signer, offer: bigint, coins: bigint) => send(signer, ratchet(), 'take_back', [long(offer), amount(coins)], []);

// ───────────── the saver ─────────────

export async function buyCover(signer: Signer, offer: bigint, vault: string, shares: bigint, term: number) {
  const sent = await send(
    signer,
    ratchet(),
    'buy',
    [who(signer.address), long(offer), amount(shares), long(term)],
    [moves(vault, signer.address, ratchet(), shares)],
  );
  return { hash: sent.hash, id: idOf(sent) };
}
/** Coins into a vault and the shares covered, with one signature. Both happen or neither does. */
export async function enter(signer: Signer, vault: string, offer: bigint, coins: bigint, term: number) {
  const shares = await testnet.read<bigint>(landing(), 'quote', [sv.addr(vault), sv.i128(coins)]);
  const buy: Call = {
    contract: ratchet(),
    fn: 'buy',
    args: [signer.address, offer, shares, BigInt(term)],
    inner: [moves(vault, signer.address, ratchet(), shares)],
  };
  const sent = await send(
    signer,
    landing(),
    'enter',
    [who(signer.address), who(vault), long(offer), amount(coins), amount(shares), long(term)],
    [moves(TESTNET.coin, signer.address, landing(), coins), buy],
  );
  return { hash: sent.hash, id: idOf(sent) };
}
/**
 * A cover to be closed. In its first seconds the fee is still nothing, so the dry run never touches the backer's
 * account, and when the request arrives there is a fee and no leave to pay it: the network refuses. So wait for the fee.
 */
async function toClose(id: bigint, feeBps: number) {
  const cover = await getCover(id);
  if (!cover) throw new Error(SAID[4]);
  const fee = (from: number) => feeOf(cover, Date.now() / 1000 + from, feeBps);
  while (fee(-7) === 0n && fee(30) > 0n) await new Promise((r) => setTimeout(r, 1_000));
  return cover;
}
/** The fee grows by the second. This is how long a visitor may take to sign. */
const TO_SIGN = 600;
/** Ends a cover and turns its shares into coins, with one signature. */
export async function leave(signer: Signer, id: bigint, feeBps: number) {
  const cover = await toClose(id, feeBps);
  const vault = cover.vault;
  const price = await testnet.read<bigint>(vault, 'convert_to_assets', [sv.i128(PRICE_UNIT)]);
  const shares = sharesLeft(cover, price, Math.floor(Date.now() / 1000) + TO_SIGN, feeBps);
  const least = ((await worth(vault, shares)) * 9_999n) / 10_000n;
  const inner: Call[] = [
    { contract: ratchet(), fn: 'close', args: [id] },
    { contract: vault, fn: 'redeem', args: [shares, signer.address, signer.address, signer.address] },
  ];
  const sent = await send(signer, landing(), 'leave', [who(signer.address), who(vault), long(id), amount(shares), amount(least)], inner);
  return { hash: sent.hash, coins: idOf(sent) };
}
export async function closeCover(signer: Signer, id: bigint, feeBps: number) {
  await toClose(id, feeBps);
  return send(signer, ratchet(), 'close', [long(id)], []);
}

// ───────────── anyone: nothing here needs the saver's or the backer's approval ─────────────

export const startCover = (signer: Signer, cover: bigint) => send(signer, ratchet(), 'start', [long(cover)]);
export const report = (signer: Signer, vault: string) => send(signer, ratchet(), 'report', [who(vault)]);
export const settle = async (signer: Signer, cover: bigint) => {
  const sent = await send(signer, ratchet(), 'settle', [long(cover)]);
  return { hash: sent.hash, paid: idOf(sent) };
};
export const release = (signer: Signer, cover: bigint) => send(signer, ratchet(), 'release', [long(cover)]);
export const collect = (signer: Signer, owner: string, asset: string) => send(signer, ratchet(), 'collect', [who(owner), who(asset)]);

// ───────────── reading ─────────────

const read = <T>(fn: string, args: xdr.ScVal[] = []) => testnet.read<T>(ratchet(), fn, args);
/** A closed cover is gone from the ledger. That is an answer, not a fault. */
const orGone = <T>(p: Promise<T>) =>
  p.catch((e) => {
    if (e instanceof ContractError && e.code === 4) return null;
    throw e;
  });
export const getOffer = (id: bigint) => read<Offer>('get_offer', [sv.u64(id)]);
export const getCover = (id: bigint) => orGone(read<Cover>('get_cover', [sv.u64(id)]));
export const watching = (vault: string) => read<Watch | null | undefined>('watching', [sv.addr(vault)]);
/** How a vault stands whose shares are behind covers. Null when the contract has never looked at it. */
export async function standing(vault: string): Promise<Bond | null> {
  const [w, says] = await Promise.all([watching(vault), priceOf(vault)]);
  return w ? shareNow(w, says) : null;
}
/** What a vault says now, or null when it says nothing. */
export const priceOf = (vault: string) =>
  testnet.read<bigint>(vault, 'convert_to_assets', [sv.i128(PRICE_UNIT)]).catch((e) => {
    if (e instanceof ContractError) return null;
    throw e;
  });
export const due = (owner: string, asset: string) => read<bigint>('due', [sv.addr(owner), sv.addr(asset)]);

/** About an hour of ledgers. */
const BACK = 700;
/** The transaction in which an owner's cover last started or was paid, whoever sent it. The contract announces both. */
export async function sentBy(what: 'started' | 'paid', vault: string, owner: string) {
  const { sequence } = await testnet.call<{ sequence: number }>('getLatestLedger');
  const topics = [sv.sym(what), sv.addr(vault), sv.addr(owner)].map((t) => t.toXDR('base64'));
  const { events } = await testnet.call<{ events: { txHash: string }[] }>('getEvents', {
    startLedger: sequence - BACK,
    filters: [{ type: 'contract', contractIds: [ratchet()], topics: [topics] }],
  });
  return events.at(-1)?.txHash ?? null;
}

/** The newest offers and covers. The contract numbers them from one. */
const MOST = 150;
const newest = (count: bigint, most: number) => Array.from({ length: Math.min(most, Number(count)) }, (_, i) => count - BigInt(i));
export async function everything(most = MOST) {
  const [offers, covers] = await read<[bigint, bigint]>('counts');
  const [o, c] = await Promise.all([
    Promise.all(newest(offers, most).map(async (id) => ({ id, ...(await getOffer(id)) }))),
    Promise.all(newest(covers, most).map(async (id) => ({ id, cover: await getCover(id) }))),
  ]);
  return { offers: o, covers: c.flatMap(({ id, cover }) => (cover ? [{ id, ...cover }] : [])) };
}

export const perYear = (feeBps: number) => feeBps / 100;
/** The fee for a year on this much locked, when covers stand on all of it. A coin covers two coins of deposits, shares a quarter less. */
export const yearlyFee = (locked: number, percent: number, shares: boolean) => (locked / (shares ? SPARE : 1)) * 2 * (percent / 100);
export const feeFor = (shares: number, feeBps: number, seconds: number) => (shares * feeBps * seconds) / (10_000 * YEAR);
