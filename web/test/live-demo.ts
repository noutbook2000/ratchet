// npm run test:demo. Goes through the demo on testnet as a visitor would, then hands a second vault to
// the bot, and backs a third with shares of the reserve. New throwaway wallets, play money, about a minute and a half.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { round } from '../keeper/round';
import { coinsOf, isLive, TESTNET, testnet, units } from '../src/lib/config';
import { DEPOSIT, DemoRun } from '../src/lib/demo';
import {
  balance,
  buyCover,
  closeCover,
  deposit,
  enter,
  everything,
  getCover,
  getOffer,
  gift,
  leave,
  makeOffer,
  pledge,
  redeem,
  report,
  rob,
  settle,
  startCover,
  takeBack,
  worth,
} from '../src/lib/ratchet';
import { ContractError } from '../src/lib/soroban';
import deployment from '../../deployments/testnet.json';

assert.ok(isLive, 'Ratchet is not on testnet yet: run scripts/deploy-testnet.sh first.');
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const told = (label: string, hash: string) => console.log(label.padEnd(24), hash);
const pause = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000));
const mine = async (owner: string) => (await everything()).covers.find((c) => c.owner === owner)!;

// The code on the ledger is the code that was built here.
const built = deployment.wasm as Record<string, string>;
for (const name of ['ratchet', 'landing'] as const) {
  const code = await testnet.server.getContractWasmByContractId(TESTNET[name]!);
  assert.equal(createHash('sha256').update(code).digest('hex'), built[name], name);
}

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
  told('Shares taken back', (await closeCover(run.covered, cover.id, 200)).hash);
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

/** Shares of the reserve stand behind the vault. They earn meanwhile, and the saver is paid in them. */
async function byShares() {
  const run = await DemoRun.start();
  await run.fill(told);
  const [reserve, day] = [TESTNET.reserve!, 86_400];
  told('Into the reserve', (await deposit(run.backer, reserve, units(1_000))).hash);
  const had = await balance(reserve, run.backer.address);
  const made = await pledge(run.backer, run.vault, reserve, had, 200, Math.floor(Date.now() / 1000) + 90 * day);
  told('Backer locks shares', made.hash);
  const { id } = await buyCover(run.covered, made.id, run.vault, units(DEPOSIT), 30 * day);
  // A quarter more than the 500 they have to cover.
  near(coinsOf(await worth(reserve, (await getCover(id))!.bond)), 625, 1);
  const before = await worth(reserve, had);
  told('The reserve earns', (await gift(run.thief, reserve, units(5))).hash);
  assert.ok((await worth(reserve, had)) > before, 'locked shares have not earned anything');
  await pause(TESTNET.rules.wait + 6);
  await startCover(run.backer, id).catch((e) => {
    if (!(e instanceof ContractError && e.code === 9)) throw e; // the bot was first
  });
  await rob(run.thief, run.vault, 5_244);
  await report(run.thief, run.vault);
  await pause(TESTNET.rules.confirm + 6);
  told('Payment in shares', (await settle(run.backer, id)).hash);
  near(coinsOf((await getCover(id))!.paid), DEPOSIT / 2);
  const got = await balance(reserve, run.covered.address);
  const purse = await balance(TESTNET.coin, run.covered.address);
  told('Shares into coins', (await redeem(run.covered, reserve, got)).hash);
  near(coinsOf((await balance(TESTNET.coin, run.covered.address)) - purse), DEPOSIT / 2, 2);
  await closeCover(run.covered, id, 200);
  const offer = await getOffer(made.id);
  assert.deepEqual([offer.locked, offer.free], [0n, had - got]);
  told('Backer takes the rest', (await takeBack(run.backer, made.id, offer.free)).hash);
}

/** Coins in and covered with one signature, in a vault whose number is not one and goes on rising, and out with another. */
async function oneSignature() {
  const run = await DemoRun.start();
  await run.fill(told);
  await gift(run.thief, run.vault, units(74.3));
  const made = await makeOffer(run.backer, run.vault, units(1_000), 200, Math.floor(Date.now() / 1000) + 90 * 86_400);
  const [saver, purse] = [run.covered, () => balance(TESTNET.coin, run.covered.address)];
  const before = await purse();
  const { hash, id } = await enter(saver, run.vault, made.id, units(500), 30 * 86_400);
  told('In, one signature', hash);
  const cover = (await getCover(id))!;
  assert.equal(cover.owner, saver.address);
  near(coinsOf(await worth(run.vault, cover.shares)), 500, 0.1);
  // The change came back, and the network took its fee.
  near(coinsOf(before - (await purse())), 500, 1);
  assert.equal(await balance(TESTNET.coin, TESTNET.landing!), 0n);
  await gift(run.thief, run.vault, units(3));
  const [had, inside] = [await purse(), await worth(run.vault, cover.shares)];
  const out = await leave(saver, id, 200);
  told('Out, one signature', out.hash);
  near(coinsOf(out.coins), coinsOf(inside), 0.01);
  near(coinsOf((await purse()) - had), coinsOf(inside), 1);
  assert.equal(await getCover(id), null);
  // In and straight out again, before there is any fee.
  const quick = await enter(saver, run.vault, made.id, units(300), 30 * 86_400);
  near(coinsOf((await leave(saver, quick.id, 200)).coins), 300, 0.1);
}

// All at once, as on a busy day: the bot looks after the others' covers too and may be first with every step.
await Promise.all([visitor(), alone(), byShares(), oneSignature()]);
console.log('all as expected');
