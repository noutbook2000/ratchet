// "Deposit, with a cover", as a wallet would build it. Testnet and play money: it makes a new account,
// puts 100 XLM into the practice vault covered for 30 days, and takes them out again.
//   cd web && npm ci && node ../examples/deposit-with-a-cover.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const sdk = createRequire(new URL('../web/package.json', import.meta.url))('@stellar/stellar-sdk');
const { ratchet, landing, practice: vault } = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url)));

const keys = sdk.Keypair.random();
await fetch(`https://friendbot.stellar.org/?addr=${keys.publicKey()}`);
const saver = keys.publicKey();
const network = { rpcUrl: 'https://soroban-testnet.stellar.org', networkPassphrase: sdk.Networks.TESTNET };
const signer = { publicKey: saver, ...sdk.contract.basicNodeSigner(keys, network.networkPassphrase) };
const at = (contractId) => sdk.contract.Client.from({ contractId, ...network, ...signer });
const [covers, door] = await Promise.all([at(ratchet), at(landing)]);
const unwrap = (x) => (x && typeof x.unwrap === 'function' ? x.unwrap() : x);

// The cheapest backer of this vault who has enough: a cover needs half the deposit behind it, a little more in shares.
const coins = 1_000_000_000n; // 100 XLM
const [count] = unwrap((await covers.counts()).result);
const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
const offers = await Promise.all(ids.map(async (id) => ({ id, ...unwrap((await covers.get_offer({ offer: id })).result) })));
const days = 30n * 86_400n;
const soon = BigInt(Math.floor(Date.now() / 1000)) + days + 3_600n;
const best = offers.filter((o) => o.vault === vault && o.free > coins && o.until > soon).sort((a, b) => a.fee_bps - b.fee_bps)[0];

// In: one read, one signature. Nothing goes in if the cover can't be had.
const shares = unwrap((await door.quote({ vault, coins })).result);
const enter = await door.enter({ saver, vault, offer: best.id, coins, shares, term: days });
const cover = unwrap((await enter.signAndSend()).result);
console.log(`cover ${cover}: ${shares} shares, ${best.fee_bps / 100}% a year`);

// The fee starts at nothing. A request made in that second would leave the backer out and be refused a second later.
await new Promise((r) => setTimeout(r, 8_000));

// Out: one signature. Ask for a hair less than there is, because the fee grows by the second.
const out = (shares * 9_999n) / 10_000n;
const leave = await door.leave({ saver, vault, cover, shares: out, least: (coins * 99n) / 100n });
console.log(`back in the wallet: ${unwrap((await leave.signAndSend()).result)} of ${coins}`);
