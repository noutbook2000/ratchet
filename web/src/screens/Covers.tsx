// A saver's side: put coins in the practice vault, cover the shares, see what the cover waits for.
import { useEffect, useState } from 'react';
import { Connect, Connected, useWallet } from '../components/Connect';
import { Wheel } from '../components/Wheel';
import { coinsOf, isLive, TESTNET, units } from '../lib/config';
import { coins, day, span } from '../lib/format';
import { balance, buyCover, closeCover, deposit, due, collect, everything, perYear, redeem, release, report, rob, settle, startCover, watching, worth, type Cover, type Offer, type Watch } from '../lib/ratchet';
import { stateOf, type CoverState } from '../lib/state';
import { useWork, type Work } from '../lib/work';
import type { Wallet } from '../lib/wallet';

const DAY = 86_400;
type Mine = { id: bigint } & Cover;
type Book = {
  coins: number;
  shares: number;
  /** What one share of the practice vault is worth. */
  price: number;
  offers: ({ id: bigint } & Offer)[];
  covers: Mine[];
  watches: Map<string, Watch>;
  due: number;
  /** The ledger's clock is not the visitor's, so the page counts from when it asked. */
  at: number;
};
const practice = TESTNET.practice!;

async function open(owner: string): Promise<Book> {
  const [{ offers, covers }, has, shares, one, waits] = await Promise.all([
    everything(),
    balance(TESTNET.coin, owner),
    balance(practice, owner),
    worth(practice, units(1)),
    due(owner, TESTNET.coin),
  ]);
  const mine = covers.filter((c) => c.owner === owner);
  const vaults = [...new Set([practice, ...mine.map((c) => c.vault)])];
  const watches = new Map<string, Watch>();
  await Promise.all(vaults.map(async (v) => watching(v).then((w) => w && watches.set(v, w))));
  return { coins: coinsOf(has), shares: coinsOf(shares), price: coinsOf(one), offers, covers: mine, watches, due: coinsOf(waits), at: Date.now() / 1000 };
}

function says(s: CoverState): string {
  switch (s.is) {
    case 'waiting':
      return `Starts in ${span(s.left)}.`;
    case 'ready':
      return 'The wait is over. Start it, or anyone else can.';
    case 'void':
      return 'The vault slipped before this cover began, so it never will. It cost nothing.';
    case 'running':
      return `Holding until ${day(s.until * 1000)}.`;
    case 'confirming':
      return s.left ? `The vault is down. If it stays down for another ${span(s.left)}, you are paid.` : 'The vault is down. Show the contract its number once more.';
    case 'owed':
      return `${coins(s.amount)} XLM is yours. Anyone can send it on its way.`;
    case 'over':
      return 'This cover has ended.';
  }
}

function Row({ c, book, wallet, work, now }: { c: Mine; book: Book; wallet: Wallet; work: Work; now: number }) {
  const watch = book.watches.get(c.vault);
  if (!watch) return null;
  const s = stateOf(c, watch, now, TESTNET.rules, book.offers.find((o) => o.id === c.offer)?.fee_bps);
  const next: Partial<Record<CoverState['is'], [string, string, () => Promise<unknown>]>> = {
    ready: ['Start it', 'Starting', () => startCover(wallet, c.id)],
    owed: ['Pay me', 'Paying', () => settle(wallet, c.id)],
    confirming: ['Show the number again', 'Showing', () => report(wallet, c.vault)],
    void: ['Get the shares back', 'Returning', () => release(wallet, c.id)],
  };
  const step = next[s.is];
  const ends = s.is === 'void' ? null : (
    <button className="link" disabled={!!work.busy} onClick={() => work.run('Taking back', () => closeCover(wallet, c.id))}>
      Take the shares back
    </button>
  );
  return (
    <li className="row">
      <b className="figure">{coins(coinsOf(c.shares))}</b>
      <p className="lead">
        shares covered{c.start ? '' : ', not yet started'}. {says(s)} {c.paid > 0n && `Paid so far: ${coins(coinsOf(c.paid))} XLM.`}
      </p>
      <p className="act">
        {step && (
          <button className="btn" disabled={!!work.busy} onClick={() => work.run(step[1], step[2])}>
            {work.busy === step[1] ? step[1] : step[0]}
          </button>
        )}
      </p>
      {ends}
    </li>
  );
}

function Put({ book, wallet, work }: { book: Book; wallet: Wallet; work: Work }) {
  const [amount, setAmount] = useState('1000');
  return (
    <form
      className="task"
      onSubmit={(e) => {
        e.preventDefault();
        work.run('Putting in', () => deposit(wallet, practice, units(Number(amount))));
      }}
    >
      <h2>Put coins in the practice vault</h2>
      <p className="lead">
        One share is worth {book.price.toFixed(4)} XLM now. You have {coins(book.coins)} XLM and {coins(book.shares)} shares outside a cover.
      </p>
      <div className="fields">
        <label>
          XLM
          <input type="number" min="1" max={Math.max(1, Math.floor(book.coins - 10))} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <button className="btn" disabled={!!work.busy}>
          {work.busy === 'Putting in' ? work.busy : 'Put in'}
        </button>
      </div>
      {book.shares > 0 && (
        <button type="button" className="link" disabled={!!work.busy} onClick={() => work.run('Taking out', async () => redeem(wallet, practice, await balance(practice, wallet.address)))}>
          Take all of it out
        </button>
      )}
    </form>
  );
}

function Buy({ book, wallet, work }: { book: Book; wallet: Wallet; work: Work }) {
  const good = book.offers
    .filter((o) => o.vault === practice && o.free >= units(1) && Number(o.until) > book.at + DAY)
    .sort((a, b) => a.fee_bps - b.fee_bps);
  const [pick, setPick] = useState('');
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState('30');
  const offer = good.find((o) => String(o.id) === pick) ?? good[0];
  const most = offer ? Math.min(book.shares, (coinsOf(offer.free) / book.price) * 2) : 0;
  const shares = amount || String(Math.floor(most * 100) / 100);
  if (!offer) return <p className="lead">Nobody backs the practice vault right now. You can do it yourself: open “Back a vault”.</p>;
  return (
    <form
      className="task"
      onSubmit={(e) => {
        e.preventDefault();
        work.run('Covering', () => buyCover(wallet, offer.id, practice, units(Number(shares)), Number(days) * DAY));
      }}
    >
      <h2>Cover your shares</h2>
      <p className="lead">
        The shares move into Ratchet and keep earning. You can take them back at any time. The cover starts {span(TESTNET.rules.wait)} after you
        buy it, and a fall counts once it has lasted {span(TESTNET.rules.confirm)}. For real money those would be 7 days and one day.
      </p>
      <div className="fields">
        <label>
          Shares
          <input type="number" min="1" max={most} step="any" value={shares} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label>
          Days
          <input type="number" min="1" max="365" value={days} onChange={(e) => setDays(e.target.value)} required />
        </label>
        <label className="wide">
          Backer
          <select value={String(offer.id)} onChange={(e) => setPick(e.target.value)}>
            {good.map((o) => (
              <option key={String(o.id)} value={String(o.id)}>
                {perYear(o.fee_bps)}% a year, {coins(coinsOf(o.free))} XLM free
              </option>
            ))}
          </select>
        </label>
        <button className="btn" disabled={!!work.busy}>
          {work.busy === 'Covering' ? work.busy : 'Cover'}
        </button>
      </div>
    </form>
  );
}

function Rob({ book, wallet, work }: { book: Book; wallet: Wallet; work: Work }) {
  if (!book.covers.some((c) => c.start && c.vault === practice)) return null;
  return (
    <div className="task">
      <h2>See what happens when it falls</h2>
      <p className="lead">The practice vault has a hole left open on purpose, and everybody shares it. Taking a third of what is inside is enough.</p>
      <p className="act">
        <button className="btn" disabled={!!work.busy} onClick={() => work.run('Robbing', async () => (await rob(wallet, practice, 3_300), report(wallet, practice)))}>
          {work.busy === 'Robbing' ? work.busy : 'Rob the practice vault'}
        </button>
      </p>
    </div>
  );
}

export function Covers() {
  const { wallet, setWallet } = useWallet();
  const [book, setBook] = useState<Book | null>(null);
  const [lost, setLost] = useState(false);
  const [, tick] = useState(0);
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
    const often = setInterval(load, 12_000);
    const clock = setInterval(() => tick((n) => n + 1), 1_000);
    return () => {
      clearInterval(often);
      clearInterval(clock);
    };
  }, [wallet]);

  if (!isLive) {
    return (
      <main className="book">
        <Wheel value={1} />
        <h1>Your covers</h1>
        <p className="lead">Ratchet is not on testnet yet.</p>
      </main>
    );
  }
  return (
    <main className="book">
      {/* The practice vault, as it is now. */}
      <Wheel value={book?.price ?? 1} held={!!book?.covers.some((c) => c.start)} />
      <h1>Your covers</h1>
      {wallet === null && <Connect onWallet={setWallet} />}
      {wallet && <Connected wallet={wallet} onLeave={() => setWallet(null)} />}
      {work.error && (
        <p className="no" role="alert">
          {work.error}
        </p>
      )}
      {wallet && !book && <p className="lead">{lost ? 'The network did not answer. Trying again.' : 'Reading your covers.'}</p>}
      {wallet && book && (
        <>
          {book.due > 0 && (
            <div className="task">
              <p className="lead">{coins(book.due)} XLM could not be delivered to you before. It is waiting.</p>
              <p className="act">
                <button className="btn" disabled={!!work.busy} onClick={() => work.run('Sending', () => collect(wallet, wallet.address, TESTNET.coin))}>
                  Get it
                </button>
              </p>
            </div>
          )}
          {book.covers.length > 0 && (
            <ul>
              {book.covers.map((c) => (
                <Row key={String(c.id)} c={c} book={book} wallet={wallet} work={work} now={Date.now() / 1000} />
              ))}
            </ul>
          )}
          {book.shares >= 1 && <Buy book={book} wallet={wallet} work={work} />}
          <Rob book={book} wallet={wallet} work={work} />
          <Put book={book} wallet={wallet} work={work} />
        </>
      )}
    </main>
  );
}
