// npm run keeper. Does what anyone may do and nobody has to: shows the contract each vault's number,
// starts covers whose wait is over, sends payments and returns shares of covers that ended. It holds
// nobody's money and can't decide anything: every answer comes from the contract.
//
// Both sides want it running. A saver needs somebody to show a fall, a backer needs somebody to show
// that the number came back. It also keeps the practice vault backed, mends it after many
// robberies and lets the reserve earn a little. Testnet only. Its own wallet is made on the first run and kept in .keys/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { fund, isLive } from '../src/lib/config';
import { explain } from '../src/lib/ratchet';
import type { Signer } from '../src/lib/soroban';
import { earn, mend, restock, round } from './round';

const KEY = '../.keys/keeper.txt';
const EVERY = 20_000;
const once = process.argv.includes('--once');
const given = process.argv.indexOf('--for');
const until = given > 0 ? Date.now() + Number(process.argv[given + 1]) * 1000 : Infinity;

const say = (line: string) => console.log(new Date().toISOString(), line);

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
    quiet: true,
    sign: async (txXdr, passphrase) => {
      const tx = TransactionBuilder.fromXDR(txXdr, passphrase);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

if (!isLive) {
  console.log('Ratchet is not on testnet yet: run scripts/deploy-testnet.sh first.');
} else {
  const me = await wallet();
  console.log('keeper', me.address);
  await restock(me, say).catch((e) => say(`not restocked: ${explain(e)}`));
  await mend(me, say).catch((e) => say(`not mended: ${explain(e)}`));
  await earn(me, say).catch((e) => say(`nothing earned: ${explain(e)}`));
  do {
    await round(me, say).catch((e) => say(`round failed: ${explain(e)}`));
    if (!once) await new Promise((r) => setTimeout(r, EVERY));
  } while (!once && Date.now() < until);
}
