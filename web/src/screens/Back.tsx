// A backer's side: lock money behind a vault for a yearly fee, and take back what nobody uses.
import { StrKey } from '@stellar/stellar-sdk';
import { useEffect, useRef, useState } from 'react';
import { Connect, Connected, useWallet } from '../components/Connect';
import { Blank } from '../components/Blank';
import { Shaft } from '../components/Shaft';
import { coinsOf, isLive, TESTNET, units } from '../lib/config';
import { coins, day, shortAddress } from '../lib/format';
import { balance, everything, makeOffer, perYear, takeBack, worth, type Offer } from '../lib/ratchet';
import { useWork, type Work } from '../lib/work';
import type { Wallet } from '../lib/wallet';
import type { Stage } from '../scene/stage';
import type { Weights } from '../scene/weights';

type Book = { coins: number; price: number; mine: ({ id: bigint } & Offer)[] };
async function open(backer: string): Promise<Book> {
  const [{ offers }, has, one] = await Promise.all([everything(), balance(TESTNET.coin, backer), worth(TESTNET.practice!, units(1))]);
  return { coins: coinsOf(has), price: coinsOf(one), mine: offers.filter((o) => o.backer === backer && o.free + o.locked > 0n) };
}

function Make({ book, wallet, work, amount, setAmount }: { book: Book; wallet: Wallet; work: Work; amount: string; setAmount: (a: string) => void }) {
  const [vault, setVault] = useState(TESTNET.practice!);
  const [fee, setFee] = useState('2');
  const [days, setDays] = useState('90');
  const isVault = StrKey.isValidContract(vault.trim());
  return (
    <form
      className="task"
      onSubmit={(e) => {
        e.preventDefault();
        const until = Math.floor(Date.now() / 1000) + Number(days) * 86_400;
        work.run('Locking', () => makeOffer(wallet, vault.trim(), units(Number(amount)), Math.round(Number(fee) * 100), until));
      }}
    >
      <p className="sentence">
        Lock{' '}
        <Blank
          label="XLM to lock"
          min="1"
          max={Math.max(1, Math.floor(book.coins - 10))}
          step="any"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />{' '}
        XLM for <Blank label="Open for, days" min="1" max="730" value={days} onChange={(e) => setDays(e.target.value)} /> days at{' '}
        <Blank label="Fee, % a year" min="0.01" max="100" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} />% a year.
      </p>
      <p className="lead">
        Your money stands behind one vault only. Each coin covers two coins of deposits, so a fee of {fee || 0}% on the deposit is{' '}
        {coins(Number(fee) * 2)}% on what you lock. If the vault falls, you pay. You have {coins(book.coins)} XLM.
      </p>
      <label className="behind">
        Behind this vault
        <input value={vault} onChange={(e) => setVault(e.target.value)} spellCheck={false} autoComplete="off" required />
      </label>
      <button className="btn" disabled={!!work.busy || !isVault}>
        {work.busy === 'Locking' ? work.busy : 'Lock it'}
      </button>
      {!isVault && <p>That is not a contract address. It starts with C and has 56 characters.</p>}
    </form>
  );
}

function Row({ o, wallet, work }: { o: { id: bigint } & Offer; wallet: Wallet; work: Work }) {
  return (
    <li className="row">
      <b className="figure">{coins(coinsOf(o.free + o.locked))}</b>
      <p className="lead">
        XLM behind {o.vault === TESTNET.practice ? 'the practice vault' : shortAddress(o.vault)} at {perYear(o.fee_bps)}% a year, until{' '}
        {day(Number(o.until) * 1000)}.{' '}
        {o.locked > 0n ? `${coins(coinsOf(o.locked))} of it stands behind covers and stays until they end.` : 'No cover stands on it.'}
      </p>
      {o.free > 0n && (
        <p className="act">
          <button className="btn" disabled={!!work.busy} onClick={() => work.run(`Returning ${o.id}`, () => takeBack(wallet, o.id, o.free))}>
            {work.busy === `Returning ${o.id}` ? 'Returning' : `Take back ${coins(coinsOf(o.free))}`}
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
  const [amount, setAmount] = useState('1000');
  const behind = book?.mine.reduce((sum, o) => sum + coinsOf(o.free + o.locked), 0) ?? 0;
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
      <Pile amount={book && wallet ? (Number(amount) || 0) + behind : 1_000} />
      <div className="book-words">
        <h1>Back a vault</h1>
        {!isLive && <p className="lead">Ratchet is not on testnet yet.</p>}
        {isLive && wallet === null && <Connect onWallet={setWallet} />}
        {isLive && wallet && <Connected wallet={wallet} onLeave={() => setWallet(null)} />}
        {work.error && (
          <p className="no" role="alert">
            {work.error}
          </p>
        )}
        {isLive && wallet && !book && <p className="lead">{lost ? 'The network did not answer. Trying again.' : 'Reading your offers.'}</p>}
        {isLive && wallet && book && (
          <>
            {book.mine.length > 0 && (
              <ul>
                {book.mine.map((o) => (
                  <Row key={String(o.id)} o={o} wallet={wallet} work={work} />
                ))}
              </ul>
            )}
            <Make book={book} wallet={wallet} work={work} amount={amount} setAmount={setAmount} />
          </>
        )}
      </div>
    </main>
  );
}

/** What the backer has behind vaults, and what is about to be added, as a pile of iron plates. */
function Pile({ amount }: { amount: number }) {
  const parts = useRef<{ stage: Stage; weights: Weights } | null>(null);
  const now = useRef(amount);
  now.current = amount;
  const show = () => {
    if (!parts.current) return;
    const { stage, weights } = parts.current;
    weights.pile(now.current);
    // A higher pile is looked at from further away.
    stage.close = { by: Math.min(1, 6.4 / Math.max(3, weights.high)), x: 0, y: 0 };
    stage.wake(4);
  };
  useEffect(show, [amount]);
  return (
    <Shaft
      room="white"
      label="A pile of iron plates, one for every thousand"
      build={(s) => {
        let here = true;
        s.room = (tall) => (tall ? { w: 7.6, h: 7.6, up: 2.7, side: -1.5 } : { w: 14, h: 9.4, up: 2.9, side: -4, x: -3.4 });
        s.follow = () => 0;
        s.dark(-50, -60, 1);
        s.addFloor(1.71, 1, s.view.tall ? -80 : -3.3);
        import('../scene/weights').then(({ Weights }) => {
          if (!here) return;
          const weights = new Weights(s.patch, s.palette.ink, '#ffffff');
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
