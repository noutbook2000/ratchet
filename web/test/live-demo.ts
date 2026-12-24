// npm run test:demo. Goes through the demo on testnet as a visitor would, then hands a second vault to
// the bot. New throwaway wallets, play money, about a minute and a half.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { round } from '../keeper/round';
import { coinsOf, isLive, TESTNET, testnet, units } from '../src/lib/config';
import { DEPOSIT, DemoRun } from '../src/lib/demo';
import { balance, buyCover, closeCover, everything, getCover, getOffer, makeOffer, rob, takeBack } from '../src/lib/ratchet';
import deployment from '../../deployments/testnet.json';

assert.ok(isLive, 'Ratchet is not on testnet yet: run scripts/deploy-testnet.sh first.');
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const told = (label: string, hash: string) => console.log(label.padEnd(24), hash);
const pause = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000));
const mine = async (owner: string) => (await everything()).covers.find((c) => c.owner === owner)!;

// The code on the ledger is the code that was built here.
const code = await testnet.server.getContractWasmByContractId(TESTNET.ratchet!);
assert.equal(createHash('sha256').update(code).digest('hex'), (deployment as { wasm?: { ratchet: string } }).wasm?.ratchet);

/** What the visitor sees. */
async function visitor() {
  const run = await DemoRun.start();
  await run.fill(told);
  await run.protect(told);
  near((await run.see()).shares, DEPOSIT);
  await run.rob(told);
  near((await run.see()).shares, DEPOSIT * 0.4756);
  // 0.99 less 0.4756 is more than half, and half is the most a cover pays.
  near(await run.pay(told), DEPOSIT / 2);
  const after = await run.see();
  near(after.shares + after.paid, 975.6, 0.1);

  // The saver takes the shares back, the backer what is left. Nothing stays behind.
  const cover = await mine(run.covered.address);
  told('Shares taken back', (await closeCover(run.covered, cover.id)).hash);
  assert.equal(await getCover(cover.id), null);
  near(coinsOf(await balance(run.vault, run.covered.address)), DEPOSIT, 0.001);
  const offer = await getOffer(cover.offer);
  assert.equal(offer.locked, 0n);
  near(coinsOf(offer.free), 500);
  told('Backer takes the rest', (await takeBack(run.backer, cover.offer, offer.free)).hash);
}

/** The same with nobody pressing anything: the bot starts the cover, sees the fall and sends the money. */
async function alone() {
  const quiet = await DemoRun.start();
  await quiet.fill(told);
  const made = await makeOffer(quiet.backer, quiet.vault, units(1_000), 200, Math.floor(Date.now() / 1000) + 90 * 86_400);
  const bought = await buyCover(quiet.covered, made.id, quiet.vault, units(DEPOSIT), 30 * 86_400);
  await pause(TESTNET.rules.wait + 6);
  await round(quiet.thief, (line) => console.log('bot:', line));
  assert.ok((await getCover(bought.id))!.start > 0n, 'the bot has not started the cover');
  told('Vault robbed', (await rob(quiet.thief, quiet.vault, 3_000)).hash);
  await round(quiet.thief, (line) => console.log('bot:', line));
  await pause(TESTNET.rules.confirm + 6);
  await round(quiet.thief, (line) => console.log('bot:', line));
  near(coinsOf((await getCover(bought.id))!.paid), 290, 0.1);
}

// Both at once, as on a busy day: the bot looks after the visitor's cover too and may be first with every step.
await Promise.all([visitor(), alone()]);
console.log('all as expected');
