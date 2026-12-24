// The live demo on testnet: a new vault, two savers with the same deposit, a backer and a thief. Only
// one of the savers has a cover. Every step is a real transaction, the coins are play money.
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { coinsOf, fund, TESTNET, units } from './config';
import { balance, buyCover, deposit, getCover, makeOffer, newVault, report, rob, sentBy, settle, startCover, worth } from './ratchet';
import { ContractError, type Signer } from './soroban';

export const DEPOSIT = 1_000;
const BEHIND = 1_000;
const FEE_BPS = 200;
/** What the thief takes: it leaves 0.4756 of every coin, as in the YieldBlox pool. */
const TAKEN_BPS = 5_244;
const DAY = 86_400;

export type Told = (label: string, hash: string) => void;
const signer = (kp: Keypair): Signer => ({
  address: kp.publicKey(),
  quiet: true,
  sign: async (txXdr, passphrase) => {
    const tx = TransactionBuilder.fromXDR(txXdr, passphrase);
    tx.sign(kp);
    return tx.toXDR();
  },
});
async function newWallet() {
  const kp = Keypair.random();
  await fund(kp.publicKey());
  return signer(kp);
}
const pause = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000));
/** The ledger closes every five seconds or so, and its clock is the one that counts. */
const LEDGER = 6;

/** One run. The keys live in this object only and are gone when the page closes. */
export class DemoRun {
  vault = '';
  private cover = 0n;
  private had = { covered: 0, open: 0 };
  private constructor(
    readonly covered: Signer,
    readonly open: Signer,
    readonly backer: Signer,
    readonly thief: Signer,
  ) {}

  static async start() {
    return new DemoRun(...(await Promise.all([newWallet(), newWallet(), newWallet(), newWallet()])));
  }

  /** A new vault, and 1,000 from each saver. */
  async fill(told: Told) {
    if (!this.vault) {
      const made = await newVault(this.thief);
      this.vault = made.address;
      told('New vault', made.hash);
    }
    const put = async (w: Signer, label: string) => {
      if ((await balance(this.vault, w.address)) === 0n) told(label, (await deposit(w, this.vault, units(DEPOSIT))).hash);
    };
    await Promise.all([put(this.covered, 'Deposit one'), put(this.open, 'Deposit two')]);
  }

  /** A backer locks money, the first saver covers all shares, and the cover starts. */
  async protect(told: Told) {
    if (!this.cover) {
      const until = Math.floor(Date.now() / 1000) + 90 * DAY;
      const offer = await makeOffer(this.backer, this.vault, units(BEHIND), FEE_BPS, until);
      told('Backer locks 1,000', offer.hash);
      const cover = await buyCover(this.covered, offer.id, this.vault, units(DEPOSIT), 30 * DAY);
      told('Shares covered', cover.hash);
      this.cover = cover.id;
      await pause(TESTNET.rules.wait + LEDGER);
    }
    // Anyone may start a cover, and the bot may have been first. Then it has started, and that is all that counts.
    const started = await startCover(this.backer, this.cover).catch((e) => {
      if (e instanceof ContractError && e.code === 9) return null;
      throw e;
    });
    if (started) told('Cover starts', started.hash);
    else await this.byBot('started', 'The bot starts the cover', told);
    // From here on only what the saver is paid matters, not what the faucet gave.
    const [covered, open] = await Promise.all([this.covered, this.open].map((w) => balance(TESTNET.coin, w.address)));
    this.had = { covered: coinsOf(covered), open: coinsOf(open) };
  }

  /** The thief uses the hole. Then anyone, here the thief, shows Ratchet the new number. */
  async rob(told: Told) {
    told('Vault robbed', (await rob(this.thief, this.vault, TAKEN_BPS)).hash);
    told('Ratchet sees it', (await report(this.thief, this.vault)).hash);
  }

  /** The number has stayed down for the confirming time. The backer's own wallet asks for the payment. */
  async pay(told: Told) {
    await pause(TESTNET.rules.confirm + LEDGER);
    const { hash, paid } = await settle(this.backer, this.cover);
    if (paid > 0n) {
      told('Payment', hash);
      return coinsOf(paid);
    }
    // Nothing left to pay: too early, or the bot has already sent it.
    const before = (await getCover(this.cover))?.paid ?? 0n;
    if (before === 0n) throw new Error('The number has not been down for long enough yet. Press again.');
    await this.byBot('paid', 'Payment, sent by the bot', told);
    return coinsOf(before);
  }

  /** The bot was first. Its transaction belongs on the list as well, but a list without it is no reason to stop. */
  private async byBot(what: 'started' | 'paid', label: string, told: Told) {
    const hash = await sentBy(what, this.vault, this.covered.address).catch(() => null);
    if (hash) told(label, hash);
  }

  /** What each saver has: the worth of the shares, and what arrived in the wallet since the cover began. */
  async see() {
    const [share, coveredCoins] = await Promise.all([worth(this.vault, units(DEPOSIT)), balance(TESTNET.coin, this.covered.address)]);
    const shares = coinsOf(share);
    return { shares, paid: this.had.covered ? Math.max(0, coinsOf(coveredCoins) - this.had.covered) : 0 };
  }
}
