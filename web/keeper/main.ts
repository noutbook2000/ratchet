// npm run keeper. Does what anyone may do and nobody has to: shows the contract each vault's number,
// starts covers whose wait is over, sends payments and returns shares of covers that ended. It holds
// nobody's money and can't decide anything: every answer comes from the contract.
//
// Both sides want it running. A saver needs somebody to show a fall, a backer needs somebody to show
// that the number came back. Testnet only. Its own wallet is made on the first run and kept in .keys/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { fund, isLive, TESTNET, testnet } from '../src/lib/config';
import { everything, explain, release, report, settle, startCover, watching, type Watch } from '../src/lib/ratchet';
import { sv, type Signer } from '../src/lib/soroban';
import { stateOf } from '../src/lib/state';

const KEY = '../.keys/keeper.txt';
const EVERY = 20_000;
const once = process.argv.includes('--once');

async function wallet(): Promise<Signer> {
  let kp: Keypair;
  if (existsSync(KEY)) kp = Keypair.fromSecret(readFileSync(KEY, 'utf8').trim());
  else {
    kp = Keypair.random();
    mkdirSync('../.keys', { recursive: true });
    writeFileSync(KEY, kp.secret() + '\n', { mode: 0o600 });
    await fund(kp.publicKey());
  }
  return {
    address: kp.publicKey(),
    sign: async (txXdr, passphrase) => {
      const tx = TransactionBuilder.fromXDR(txXdr, passphrase);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

/** Whether the contract would learn anything from looking at this vault now. */
function stale(w: Watch, price: bigint, now: number) {
  if (price !== w.price) return true;
  if (!w.slipping) return false;
  const { confirm, tail } = TESTNET.rules;
  return w.trying_since ? now >= Number(w.trying_since) + confirm : now > Number(w.moved) + tail;
}

async function round(me: Signer) {
  const now = Math.floor(Date.now() / 1000);
  const did = async (what: string, work: Promise<{ hash: string }>) => {
    try {
      console.log(new Date().toISOString(), what, (await work).hash);
    } catch (e) {
      console.log(new Date().toISOString(), what, 'refused:', explain(e)); // somebody else may have been first
    }
  };
  const { covers } = await everything();
  const watches = new Map<string, Watch>();
  for (const vault of new Set(covers.map((c) => c.vault))) {
    const known = await watching(vault);
    if (!known) continue;
    const price = await testnet.read<bigint>(vault, 'convert_to_assets', [sv.i128(1_000_000_000_000n)]).catch(() => known.price);
    if (stale(known, price, now)) await did(`report ${vault.slice(0, 6)}`, report(me, vault));
    watches.set(vault, (await watching(vault)) ?? known);
  }
  for (const c of covers) {
    const w = watches.get(c.vault);
    if (!w) continue;
    const s = stateOf(c, w, now, TESTNET.rules);
    if (s.is === 'ready') await did(`start ${c.id}`, startCover(me, c.id));
    if (s.is === 'owed') await did(`settle ${c.id}`, settle(me, c.id));
    if (s.is === 'over' || s.is === 'void') await did(`release ${c.id}`, release(me, c.id));
  }
}

if (!isLive) {
  console.log('Ratchet is not on testnet yet: run scripts/deploy-testnet.sh first.');
} else {
  const me = await wallet();
  console.log('keeper', me.address);
  do {
    await round(me).catch((e) => console.log(new Date().toISOString(), 'round failed:', explain(e)));
    if (!once) await new Promise((r) => setTimeout(r, EVERY));
  } while (!once);
}
