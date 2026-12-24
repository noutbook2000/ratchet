// A backer's side: lock coins, or shares that go on earning, behind a vault for a yearly fee, and take back what nobody uses.
import { StrKey } from '@stellar/stellar-sdk';
import { useEffect, useRef, useState } from 'react';
import { Connect, Connected, useWallet } from '../components/Connect';
import { Blank } from '../components/Blank';
import { Reserve } from '../components/Reserve';
import { Shaft } from '../components/Shaft';
import { coinsOf, isLive, TESTNET, units } from '../lib/config';
import { coins, day, shortAddress } from '../lib/format';
import { balance, deposit, everything, inShares, makeOffer, perYear, pledge, takeBack, worth, yearlyFee, type Offer } from '../lib/ratchet';
import { useWork, type Work } from '../lib/work';
import type { Wallet } from '../lib/wallet';
import type { Stage } from '../scene/stage';
import type { Weights } from '../scene/weights';

type Book = { coins: number; shares: bigint; price: number; mine: ({ id: bigint } & Offer)[] };
async function open(backer: string): Promise<Book> {
  const reserve = TESTNET.reserve!;
  const [{ offers }, has, shares, one] = await Promise.all([
    everything(),
    balance(TESTNET.coin, backer),
    balance(reserve, backer),
    worth(reserve, units(1)),
  ]);
  return { coins: coinsOf(has), shares, price: coinsOf(one), mine: offers.filter((o) => o.backer === backer && o.free + o.locked > 0n) };
}
/** What a part of an offer is worth in coins now. */
const worthOf = (o: Offer, part: bigint, price: number) => coinsOf(part) * (inShares(o) ? price : 1);

type Plan = { amount: string; shares: boolean; fee: string; earns: string };
/** What a year adds: from savers, and from the reserve. */
const year = ({ amount, shares, fee, earns }: Plan) => ({
  fee: yearlyFee(Number(amount) || 0, Number(fee) || 0, shares),
  own: shares ? ((Number(amount) || 0) * (Number(earns) || 0)) / 100 : 0,
});

type Making = { book: Book | null; wallet: Wallet | null; work: Work; plan: Plan; set: (p: Partial<Plan>) => void };
/** The sentence works without a wallet too: it says what backing a vault would bring. */
function Make({ book, wallet, work, plan, set }: Making) {
  const [vault, setVault] = useState(TESTNET.practice!);
  const [days, setDays] = useState('90');
  const isVault = StrKey.isValidContract(vault.trim());
  const adds = year(plan);
  const has = book ? book.coins - 10 + (plan.shares ? coinsOf(book.shares) * book.price : 0) : 1_000_000;
  const lock = async () => {
    if (!wallet || !book) return;
    const until = Math.floor(Date.now() / 1000) + Number(days) * 86_400;
    const bps = Math.round(Number(plan.fee) * 100);
    if (!plan.shares) return makeOffer(wallet, vault.trim(), units(Number(plan.amount)), bps, until);
    const reserve = TESTNET.reserve!;
    const want = units(Number(plan.amount) / book.price);
    if (book.shares < want) await deposit(wallet, reserve, units(coinsOf(want - book.shares) * book.price));
    const got = await balance(reserve, wallet.address);
    return pledge(wallet, vault.trim(), reserve, got < want ? got : want, bps, until);
  };
  return (
    <form
      className="task"
      onSubmit={(e) => {
        e.preventDefault();
        work.run('Locking', lock);
      }}
    >
      <p className="sentence">
        Lock{' '}
        <Blank
          label="XLM to lock"
          min="1"
          max={Math.max(1, Math.floor(has))}
          step="any"
          value={plan.amount}
          onChange={(e) => set({ amount: e.target.value })}
        />{' '}
        XLM as{' '}
        <button type="button" aria-pressed={!plan.shares} onClick={() => set({ shares: false })}>
          coins
        </button>{' '}
        or{' '}
        <button type="button" aria-pressed={plan.shares} onClick={() => set({ shares: true })}>
          shares
        </button>{' '}
        that earn{' '}
        <span className="whole">
          <Blank
            label="What the reserve vault earns, % a year"
            min="0"
            max="100"
            step="0.1"
            value={plan.earns}
            onChange={(e) => set({ earns: e.target.value, shares: true })}
          />
          %,
        </span>{' '}
        for <Blank label="Open for, days" min="1" max="730" value={days} onChange={(e) => setDays(e.target.value)} /> days at{' '}
        <span className="whole">
          <Blank label="Fee, % a year" min="0.01" max="100" step="0.01" value={plan.fee} onChange={(e) => set({ fee: e.target.value })} />%
        </span>{' '}
        a year.
      </p>
      <p className="lead">
        {plan.shares
          ? `A year adds up to ${coins(adds.fee)} XLM in fees, in yellow, and ${coins(adds.own)} that the shares go on earning, in green. They are shares of another vault, the reserve. If the vault you back falls, you pay with them.`
          : `A year adds up to ${coins(adds.fee)} XLM in fees, in yellow. The coins themselves earn nothing meanwhile. If the vault you back falls, you pay with them.`}
      </p>
      {book && (
        <p className="lead">
          You have {coins(book.coins)} XLM.
          {plan.shares && wallet && !wallet.quiet && ' Your wallet will ask twice: once to put the coins into the reserve, once to lock its shares.'}
        </p>
      )}
      {wallet && (
        <>
          <label className="behind">
            Behind this vault
            <input value={vault} onChange={(e) => setVault(e.target.value)} spellCheck={false} autoComplete="off" required />
          </label>
          <button className="btn" disabled={!!work.busy || !isVault || !book}>
            {work.busy === 'Locking' ? work.busy : 'Lock it'}
          </button>
          {!isVault && <p>That is not a contract address. It starts with C and has 56 characters.</p>}
        </>
      )}
    </form>
  );
}

function Row({ o, price, wallet, work }: { o: { id: bigint } & Offer; price: number; wallet: Wallet; work: Work }) {
  const [free, locked] = [o.free, o.locked].map((part) => worthOf(o, part, price));
  return (
    <li className="row">
      <b className="figure">{coins(free + locked)}</b>
      <p className="lead">
        XLM{inShares(o) && ' in shares that earn'} behind {o.vault === TESTNET.practice ? 'the practice vault' : shortAddress(o.vault)} at{' '}
        {perYear(o.fee_bps)}% a year, until {day(Number(o.until) * 1000)}.{' '}
        {o.locked > 0n ? `${coins(locked)} of it stands behind covers and stays until they end.` : 'No cover stands on it.'}
      </p>
      {o.free > 0n && (
        <p className="act">
          <button className="btn" disabled={!!work.busy} onClick={() => work.run(`Returning ${o.id}`, () => takeBack(wallet, o.id, o.free))}>
            {work.busy === `Returning ${o.id}` ? 'Returning' : `Take back ${coins(free)}${inShares(o) ? ' in shares' : ''}`}
          </button>
        </p>
      )}
    </li>
  );
}

export function Back() {
  const { wallet, setWallet } = useWallet();
  const [book, setBook] = useState<Book | null>(null);
  const [lost, setLost] = useState(false);
  const [plan, setPlan] = useState<Plan>({ amount: '1000', shares: true, fee: '2', earns: '5' });
  const behind = book?.mine.reduce((sum, o) => sum + worthOf(o, o.free + o.locked, book.price), 0) ?? 0;
  const adds = year(plan);
  const load = async () => {
    if (!wallet) return;
    try {
      setBook(await open(wallet.address));
      setLost(false);
    } catch {
      setLost(true);
    }
  };
  const work = useWork(load);
  useEffect(() => {
    setBook(null);
    load();
    const often = setInterval(load, 15_000);
    return () => clearInterval(often);
  }, [wallet]);
  return (
    <main className="book room-white">
      <Pile amount={Math.round((Number(plan.amount) || 0) + (wallet ? behind : 0))} fee={adds.fee} own={adds.own} />
      <div className="book-words">
        <h1>Back a vault</h1>
        {!isLive && <p className="lead">Ratchet is not on testnet yet.</p>}
        {isLive && wallet && <Connected wallet={wallet} onLeave={() => setWallet(null)} />}
        {work.error && (
          <p className="no" role="alert">
            {work.error}
          </p>
        )}
        {isLive && wallet && !book && <p className="lead">{lost ? 'The network did not answer. Trying again.' : 'Reading your offers.'}</p>}
        {isLive && wallet && book && book.mine.length > 0 && (
          <ul>
            {book.mine.map((o) => (
              <Row key={String(o.id)} o={o} price={book.price} wallet={wallet} work={work} />
            ))}
          </ul>
        )}
        {isLive && wallet && book && <Reserve shares={book.shares} price={book.price} wallet={wallet} work={work} />}
        {isLive && (
          <Make book={wallet ? book : null} wallet={wallet ?? null} work={work} plan={plan} set={(p) => setPlan((was) => ({ ...was, ...p }))} />
        )}
        {isLive && wallet === null && <Connect onWallet={setWallet} />}
      </div>
    </main>
  );
}

/** What the backer has behind vaults and is about to add, as a pile of iron plates. What a year brings lies on top. */
function Pile({ amount, fee, own }: { amount: number; fee: number; own: number }) {
  const parts = useRef<{ stage: Stage; weights: Weights } | null>(null);
  const now = useRef({ amount, fee, own });
  now.current = { amount, fee, own };
  const show = () => {
    if (!parts.current) return;
    const { stage, weights } = parts.current;
    const { amount, fee, own } = now.current;
    weights.pile(amount, [
      [Math.round(fee), 'rope'],
      [Math.round(own), 'car'],
    ]);
    // A higher pile is looked at from further away.
    stage.close = { by: Math.min(1, (stage.view.tall ? 5.2 : 6.4) / Math.max(3, weights.high)), x: 0, y: 0 };
    stage.wake(4);
  };
  useEffect(show, [amount, fee, own]);
  return (
    <Shaft
      room="white"
      label="A pile of iron plates, one for every thousand, with what a year adds on top: yellow for the fee, green for what the shares earn"
      build={(s) => {
        let here = true;
        s.room = (tall) => (tall ? { w: 7.6, h: 7.6, up: 2.7, side: -1.5 } : { w: 14, h: 9.4, up: 2.9, side: -4, x: -3.4 });
        s.follow = () => 0;
        s.dark(-50, -60, 1);
        // Beside the words the floor ends where they begin. Under the picture, on a phone, it goes from side to side.
        s.layout = () => {
          s.addFloor(1.71, 1, s.view.tall ? -80 : -3.3);
          show();
        };
        import('../scene/weights').then(({ Weights }) => {
          if (!here) return;
          const weights = new Weights(s.patch, s.palette);
          weights.onLand = (y, force) => {
            s.shake(Math.min(0.5, force / 50));
            if (force > 8) s.burst(0, y, 5, 2.5);
          };
          s.addThing(weights);
          parts.current = { stage: s, weights };
          show();
        });
        return () => {
          here = false;
          parts.current = null;
        };
      }}
    />
  );
}
