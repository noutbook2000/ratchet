// Copies what Ratchet's test needs of one real vault from mainnet to a local file. Read-only: it only
// simulates calls, to learn which ledger entries they touch, and then reads those entries.
//   node scripts/mainnet-copy.mjs <folder with @stellar/stellar-sdk> <vault> <out file>
// RPC=<url> asks another server.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [sdkDir, vault, outFile] = process.argv.slice(2);
const S = createRequire(`${sdkDir}/package.json`)('@stellar/stellar-sdk');
const { rpc, xdr, Address, Contract, TransactionBuilder, Account, Keypair, scValToNative, nativeToScVal } = S;
const server = new rpc.Server(process.env.RPC ?? 'https://mainnet.sorobanrpc.com');
const NET = 'Public Global Stellar Network ; September 2015';
const adr = (a) => new Address(a).toScVal();
const i128 = (v) => nativeToScVal(BigInt(v), { type: 'i128' });
const keys = new Set();
const get = (o, n) => (typeof o?.[n] === 'function' ? o[n]() : o?.[n]);

/** Public servers turn away whoever asks too fast. */
const rest = () => new Promise((r) => setTimeout(r, 400));

async function call(contract, fn, ...args) {
  await rest();
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), { fee: '100', networkPassphrase: NET })
    .addOperation(new Contract(contract).call(fn, ...args))
    .setTimeout(30)
    .build();
  const r = await server.simulateTransaction(tx);
  if (r.error) throw new Error(`${fn}: ${r.error.slice(0, 300)}`);
  const fp = get(get(r.transactionData.build(), 'resources'), 'footprint');
  for (const k of [...get(fp, 'readOnly'), ...get(fp, 'readWrite')]) keys.add(k.toXDR('base64'));
  return scValToNative(r.result.retval);
}

const asset = await call(vault, 'query_asset');
await call(vault, 'convert_to_assets', i128(10n ** 12n));
const operator = await call(vault, 'get_operator');
const wallets = await call(vault, 'get_subaccounts');

// Somebody who holds shares, found through the vault's own events.
const { oldestLedger, latestLedger } = await server.getHealth();
const enough = 10_000n * 10n ** BigInt(await call(vault, 'decimals'));
let holder;
const asked = new Set([vault]);
for (let from = latestLedger - 9_000; !holder && from > oldestLedger; from -= 9_000) {
  await rest();
  const { events } = await server.getEvents({ startLedger: from, endLedger: from + 9_000, filters: [{ type: 'contract', contractIds: [vault] }], limit: 500 });
  for (const e of events) {
    for (const t of e.topic) {
      const who = scValToNative(t);
      if (holder || typeof who !== 'string' || !/^[GC][A-Z2-7]{55}$/.test(who) || asked.has(who)) continue;
      asked.add(who);
      const has = await call(vault, 'balance', adr(who)).catch(() => 0n);
      if (has > enough) holder = [who, has];
    }
  }
}
if (!holder) throw new Error('nobody with shares found');
await call(vault, 'transfer', adr(holder[0]), adr(vault), i128(1));
// Turning shares into coins touches entries of its own. Not every vault has coins at hand for it.
const [shares, self] = [i128(enough / 10_000n), adr(holder[0])];
await call(vault, 'redeem', shares, self, self, self).catch((e) => console.log('no redeeming:', e.message.slice(0, 80)));

// Coins going in for a fixed number of shares. The vault pays itself here: only what it touches counts.
await call(vault, 'preview_mint', shares);
await call(vault, 'mint', shares, self, adr(vault), adr(vault));

// The wallet with the most of the vault's money: the operator can book a loss there.
let biggest = [null, 0n];
for (const w of wallets) {
  const v = await call(vault, 'get_wallet_net_deployed', adr(w)).catch(() => 0n);
  if (v > biggest[1]) biggest = [w, v];
}
console.log('asset', asset, '| operator', operator?.slice(0, 6), '| subaccounts', wallets.length, '| biggest wallet holds', biggest[1]);
if (biggest[0]) await call(vault, 'update_wallet_deployed', adr(operator), adr(biggest[0]), i128((biggest[1] * 96n) / 100n));

// On the copy, coins move from the vault to addresses that never held any.
const fresh = S.StrKey.encodeContract(crypto.getRandomValues(new Uint8Array(32)));
await call(asset, 'transfer', adr(vault), adr(fresh), i128(1));

const list = [...keys];
const lines = [];
for (let i = 0; i < list.length; i += 100) {
  const r = await server._getLedgerEntries(...list.slice(i, i + 100).map((k) => xdr.LedgerKey.fromXDR(k, 'base64')));
  const hex = (b) => Buffer.from(b, 'base64').toString('hex');
  for (const e of r.entries) lines.push(`entry ${hex(e.key)} ${hex(e.xdr)} ${e.liveUntilLedgerSeq ?? 0}`);
}
fs.writeFileSync(
  outFile,
  [`ledger ${latestLedger} ${Math.floor(Date.now() / 1000)}`, `vault ${vault}`, `asset ${asset}`, `operator ${operator}`, `wallet ${biggest[0]} ${biggest[1]}`, `holder ${holder[0]} ${holder[1]}`, ...lines].join('\n') + '\n',
);
console.log(`ledger ${latestLedger}: ${lines.length} of ${list.length} entries copied`);
