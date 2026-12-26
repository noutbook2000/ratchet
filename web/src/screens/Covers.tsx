// A saver's side: coins go into the practice vault covered, and come out again. In between, what the cover waits for.
import { useEffect, useRef, useState } from 'react';
import { Connect, Connected, useWallet } from '../components/Connect';
import { Blank } from '../components/Blank';
import { Reserve } from '../components/Reserve';
import { Shaft } from '../components/Shaft';
import { coinsOf, isLive, TESTNET, units } from '../lib/config';
import { coins, day, span, whole } from '../lib/format';
import {
  balance,
  buyCover,
  closeCover,
  deposit,
  due,
  collect,
  enter,
  everything,
  feeFor,
  inShares,
  leave,
  perYear,
  priceOf,
  redeem,
  release,
  report,
  rob,
  settle,
  SPARE,
  standing,
  startCover,
  watching,
  worth,
  type Cover,
  type Offer,
  type Watch,
} from '../lib/ratchet';
import { stateOf, type Bond, type CoverState } from '../lib/state';
import { useWork, type Work } from '../lib/work';
import type { Wallet } from '../lib/wallet';
import { heightOf } from '../scene/size';
import type { Stage } from '../scene/stage';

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
  /** What those vaults say at this moment. */
  says: Map<string, bigint | null>;
  /** Shares of the reserve in the visitor's wallet, and what one is worth. */
  reserve: bigint;
  reservePrice: number;
  bonds: Map<string, Bond | null>;
  /** What could not be delivered: in coins, and in shares of the reserve. */
  due: { asset: string; amount: number; of: string }[];
  /** The ledger's clock is not the visitor's, so the page counts from when it asked. */
  at: number;
};
const practice = TESTNET.practice!;
const reserve = TESTNET.reserve!;

async function open(owner: string): Promise<Book> {
  const [{ offers, covers }, has, shares, one, waits, bond, bondOne, bondWaits] = await Promise.all([
    everything(),
    balance(TESTNET.coin, owner),
    balance(practice, owner),
    worth(practice, units(1)),
    due(owner, TESTNET.coin),
    balance(reserve, owner),
    worth(reserve, units(1)),
    due(owner, reserve),
  ]);
  const mine = covers.filter((c) => c.owner === owner);
  const vaults = [...new Set([practice, ...mine.map((c) => c.vault)])];
  const watches = new Map<string, Watch>();
  const says = new Map<string, bigint | null>();
  const bonds = new Map<string, Bond | null>();
  const behind = new Set(offers.filter(inShares).map((o) => o.bond));
  await Promise.all([
    ...vaults.map(async (v) => watching(v).then((w) => w && watches.set(v, w))),
    ...vaults.map(async (v) => says.set(v, await priceOf(v))),
    ...[...behind].map(async (v) => bonds.set(v, await standing(v))),
  ]);
  return {
    coins: coinsOf(has),
    shares: coinsOf(shares),
    price: coinsOf(one),
    offers,
    covers: mine,
    watches,
    says,
    reserve: bond,
    reservePrice: coinsOf(bondOne),
    bonds,
    due: [
      { asset: TESTNET.coin, amount: coinsOf(waits), of: 'XLM' },
      { asset: reserve, amount: coinsOf(bondWaits), of: 'shares of the reserve' },
    ].filter((d) => d.amount > 0),
    at: Date.now() / 1000,
  };
}

function says(s: CoverState, shares: boolean): string {
  switch (s.is) {
    case 'waiting':
      return `Starts in ${span(s.left)}.`;
    case 'ready':
      return 'The wait is over. Start it, or anyone else can.';
    case 'void':
      return `The vault${shares ? ', or the reserve behind this cover,' : ''} slipped before this cover began, so it never will. It cost nothing.`;
    case 'running':
      return `Holding until ${day(s.until * 1000)}.`;
    case 'unseen':
      return 'The vault is down, and nobody has shown Ratchet yet. Anyone can.';
    case 'confirming':
      return s.left
        ? `The vault is down. If it stays down for another ${span(s.left)}, you are paid.`
        : 'The vault is down. Show the contract its number once more.';
    case 'owed':
      return `${coins(s.amount)} XLM${shares ? ' in shares of the reserve' : ''} is yours. Anyone can send it on its way.`;
    case 'over':
      return 'This cover has ended.';
  }
}

function Row({ c, book, wallet, work, now }: { c: Mine; book: Book; wallet: Wallet; work: Work; now: number }) {
  const watch = book.watches.get(c.vault);
  if (!watch) return null;
  const offer = book.offers.find((o) => o.id === c.offer);
  const shares = !!offer && inShares(offer);
  const s = stateOf(c, watch, now, TESTNET.rules, offer?.fee_bps, shares ? book.bonds.get(offer.bond) : null, book.says.get(c.vault));
  const next: Partial<Record<CoverState['is'], [string, string, () => Promise<unknown>]>> = {
    ready: ['Start it', 'Starting', () => startCover(wallet, c.id)],
    owed: ['Pay me', 'Paying', () => settle(wallet, c.id)],
    confirming: ['Show the number again', 'Showing', () => report(wallet, c.vault)],
    unseen: ['Show Ratchet the number', 'Showing', () => report(wallet, c.vault)],
    void: ['Get the shares back', 'Returning', () => release(wallet, c.id)],
  };
  const step = next[s.is];
  /** Down, and not yet paid: who leaves now goes without the payment. */
  const early = s.is === 'unseen' || s.is === 'confirming';
  return (
    <li className="row">
      <b className="figure">{coins(coinsOf(c.shares))}</b>
      <p className="lead">
        shares covered{c.start ? '' : ', not yet started'}. {says(s, shares)}{' '}
        {c.paid > 0n && `Paid so far: ${coins(coinsOf(c.paid))} XLM${shares ? ', in shares of the reserve' : ''}.`}
      </p>
      <p className="act">
        {step && (
          <button className="btn" disabled={!!work.busy} onClick={() => work.run(step[1], step[2])}>
            {work.busy === step[1] ? step[1] : step[0]}
          </button>
        )}
      </p>
      {s.is !== 'void' && (
        <p className="ways">
          {!early && offer && (
            <button className="link" disabled={!!work.busy} onClick={() => work.run('Leaving', () => leave(wallet, c.id, offer.fee_bps))}>
              {work.busy === 'Leaving' ? 'Taking it out' : 'Take it all out, in XLM'}
            </button>
          )}
          <button className="link" disabled={!!work.busy} onClick={() => work.run('Taking back', () => closeCover(wallet, c.id, offer?.fee_bps ?? 0))}>
            {early ? 'Take the shares back, without the payment' : 'Take back only the shares'}
          </button>
        </p>
      )}
    </li>
  );
}

/** Who backs the practice vault now, the cheapest first. */
const backers = (book: Book) =>
  book.offers
    .filter((o) => o.vault === practice && o.free >= units(1) && Number(o.until) > book.at + DAY)
    .filter((o) => !inShares(o) || book.bonds.get(o.bond)?.slipping === false)
    .sort((a, b) => a.fee_bps - b.fee_bps || Number(inShares(a)) - Number(inShares(b)));
/** The most an offer can still pay, in coins. */
const pays = (book: Book, o: Offer) =>
  inShares(o) ? (coinsOf(o.free) * (Number(book.bonds.get(o.bond)?.price ?? 0n) / 1e12)) / SPARE : coinsOf(o.free);

type Pick = { book: Book; good: ({ id: bigint } & Offer)[]; offer: { id: bigint } & Offer; set: (id: string) => void };
const Backer = ({ book, good, offer, set }: Pick) => (
  <select aria-label="Backer" value={String(offer.id)} onChange={(e) => set(e.target.value)}>
    {good.map((o) => (
      <option key={String(o.id)} value={String(o.id)}>
        {perYear(o.fee_bps)}% a year, {whole(pays(book, o))} in {inShares(o) ? 'shares' : 'coins'}
      </option>
    ))}
  </select>
);
const Terms = ({ book, offer }: { book: Book; offer: Offer }) => (
  <p className="lead">
    The cover starts {span(TESTNET.rules.wait)} later, and a fall counts once it has lasted {span(TESTNET.rules.confirm)}. For real money those would
    be 7 days and one day.{' '}
    {inShares(offer)
      ? `This backer can pay up to ${whole(pays(book, offer))} XLM, in shares of another vault, the reserve. You can turn them into XLM. Should the reserve fall by more than a fifth as well, you get less.`
      : `This backer can pay up to ${whole(pays(book, offer))} XLM, in coins.`}
  </p>
);

/** Coins in and covered, with one signature. */
function Put({ book, wallet, work }: { book: Book; wallet: Wallet; work: Work }) {
  const [amount, setAmount] = useState('1000');
  const [days, setDays] = useState('30');
  const [pick, setPick] = useState('');
  const good = backers(book);
  const offer = good.find((o) => String(o.id) === pick) ?? good[0];
  const costs = offer ? feeFor(Number(amount) || 0, offer.fee_bps, (Number(days) || 0) * DAY) : 0;
  return (
    <form
      className="task"
      onSubmit={(e) => {
        e.preventDefault();
        const bare = !offer || (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'bare';
        const put = units(Number(amount));
        if (bare) work.run('Putting in', () => deposit(wallet, practice, put));
        else work.run('Covering all', () => enter(wallet, practice, offer.id, put, Number(days) * DAY));
      }}
    >
      <p className="sentence">
        Put{' '}
        <Blank
          label="XLM"
          min="1"
          max={Math.max(1, Math.floor(book.coins - 10))}
          step="any"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />{' '}
        XLM in the practice vault
        {offer && (
          <>
            , covered for <Blank label="Days" min="1" max="365" value={days} onChange={(e) => setDays(e.target.value)} /> days at{' '}
            <Backer book={book} good={good} offer={offer} set={setPick} />
          </>
        )}
      </p>
      {offer ? (
        <p className="lead">
          You sign once. The coins go in and the shares are covered, or nothing happens at all. The cover costs about {coins(costs)} XLM, taken from the
          shares as time passes. You can leave whenever you like.
        </p>
      ) : (
        <p className="lead">Nobody backs the practice vault right now, so there is no cover to be had. You can back it yourself: open “Back a vault”.</p>
      )}
      <p className="act">
        <button className="btn" disabled={!!work.busy}>
          {offer ? (work.busy === 'Covering all' ? 'Putting it in' : 'Put it in, covered') : work.busy === 'Putting in' ? work.busy : 'Put it in'}
        </button>
      </p>
      {offer && (
        <button className="link" name="how" value="bare" disabled={!!work.busy}>
          {work.busy === 'Putting in' ? work.busy : 'Put it in without a cover'}
        </button>
      )}
      <p className="lead">
        You have {coins(book.coins)} XLM. One share is worth {book.price.toFixed(4)} XLM now.
      </p>
      {offer && <Terms book={book} offer={offer} />}
    </form>
  );
}

/** Shares that are in the wallet already. */
function Loose({ book, wallet, work }: { book: Book; wallet: Wallet; work: Work }) {
  const good = backers(book);
  const [pick, setPick] = useState('');
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState('30');
  const offer = good.find((o) => String(o.id) === pick) ?? good[0];
  const most = offer ? Math.min(book.shares, (pays(book, offer) / book.price) * 2) : 0;
  const shares = amount || String(Math.floor(most * 100) / 100);
  const out = (
    <button
      type="button"
      className="link"
      disabled={!!work.busy}
      onClick={() => work.run('Taking out', async () => redeem(wallet, practice, await balance(practice, wallet.address)))}
    >
      {work.busy === 'Taking out' ? 'Turning them into XLM' : 'Turn them back into XLM'}
    </button>
  );
  if (!offer) {
    return (
      <div className="task">
        <p className="lead">You have {coins(book.shares)} shares of the practice vault without a cover.</p>
        {out}
      </div>
    );
  }
  return (
    <form
      className="task"
      onSubmit={(e) => {
        e.preventDefault();
        work.run('Covering', () => buyCover(wallet, offer.id, practice, units(Number(shares)), Number(days) * DAY));
      }}
    >
      <p className="sentence">
        Cover <Blank label="Shares" min="1" max={most} step="any" value={shares} onChange={(e) => setAmount(e.target.value)} /> shares for{' '}
        <Blank label="Days" min="1" max="365" value={days} onChange={(e) => setDays(e.target.value)} /> days at{' '}
        <Backer book={book} good={good} offer={offer} set={setPick} />
      </p>
      <p className="lead">
        You have {coins(book.shares)} shares without a cover. The ones you cover move into Ratchet and keep earning, and you can take them back at any
        time.
      </p>
      <p className="act">
        <button className="btn" disabled={!!work.busy}>
          {work.busy === 'Covering' ? work.busy : 'Cover them'}
        </button>
      </p>
      {out}
      <Terms book={book} offer={offer} />
    </form>
  );
}

function Rob({ book, wallet, work }: { book: Book; wallet: Wallet; work: Work }) {
  if (!book.covers.some((c) => c.start && c.vault === practice)) return null;
  return (
    <div className="task">
      <p className="sentence">See what happens when it falls.</p>
      <p className="lead">The practice vault has a hole left open on purpose, and everybody shares it. Taking a third of what is inside is enough.</p>
      <p className="act">
        <button
          className="btn"
          disabled={!!work.busy}
          onClick={() => work.run('Robbing', async () => (await rob(wallet, practice, 3_300), report(wallet, practice)))}
        >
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

  const mine = book?.covers.find((c) => c.start && c.vault === practice);
  if (!isLive) {
    return (
      <main className="book">
        <Practice price={1} covered={false} />
        <div className="book-words">
          <h1>Your covers</h1>
          <p className="lead">Ratchet is not on testnet yet.</p>
        </div>
      </main>
    );
  }
  return (
    <main className="book">
      <Practice price={book?.price} covered={!!mine} held={mine && book && book.price < Number(mine.floor) / 1e12 ? mine : undefined} />
      <div className="book-words">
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
            {book.due.map((d) => (
              <div className="task" key={d.asset}>
                <p className="lead">
                  {coins(d.amount)} {d.of} could not be delivered to you before. Get them here.
                </p>
                <p className="act">
                  <button className="btn" disabled={!!work.busy} onClick={() => work.run('Sending', () => collect(wallet, wallet.address, d.asset))}>
                    Get it
                  </button>
                </p>
              </div>
            ))}
            {book.covers.length > 0 && (
              <ul>
                {book.covers.map((c) => (
                  <Row key={String(c.id)} c={c} book={book} wallet={wallet} work={work} now={Date.now() / 1000} />
                ))}
              </ul>
            )}
            <Reserve shares={book.reserve} price={book.reservePrice} wallet={wallet} work={work} />
            {book.shares >= 1 && <Loose book={book} wallet={wallet} work={work} />}
            <Rob book={book} wallet={wallet} work={work} />
            <Put book={book} wallet={wallet} work={work} />
          </>
        )}
      </div>
    </main>
  );
}

/** The practice vault as it is now. Its car stands as high as its number, with the spring on it once a cover runs. */
function Practice({ price, covered, held }: { price?: number; covered: boolean; held?: Mine }) {
  const stage = useRef<Stage | null>(null);
  const at = useRef<number | null>(null);
  /** The number at which the cover holds: what the fall leaves, and what is paid for it. */
  const floor = held ? Number(held.floor) / 1e12 : 0;
  const level = held && price !== undefined ? Math.min(floor, price + (floor / 0.99) * 0.5) : null;
  const now = useRef({ price, covered, level });
  now.current = { price, covered, level };
  const show = (s: Stage) => {
    const { price, covered, level } = now.current;
    if (price === undefined) return;
    const l = s.lifts[0];
    const before = at.current;
    at.current = price;
    if (before === null || l.cover !== covered) {
      l.hang(before ?? price, covered);
      if (before === null) s.snap();
    }
    l.leave(level);
    // The spring stays up where the cover holds. Step back until both it and the car are in the picture.
    const gap = level === null ? 0 : heightOf(level) - heightOf(price);
    s.close = { by: Math.min(1, 9.4 / (gap + 8)), x: 0, y: gap / 2 };
    if (before !== null && price < before - 0.005) l.drop(price);
    else if (before !== null && price !== before) l.wind(price, 1.6);
    s.wake(5);
  };
  useEffect(() => {
    if (stage.current) show(stage.current);
  }, [price, covered, level]);
  return (
    <Shaft
      label="The practice vault as a car on a rope"
      build={(s) => {
        stage.current = s;
        s.room = (tall) => (tall ? { w: 9, h: 8.4, up: 0.4, side: -2 } : { w: 14, h: 10.4, up: 0.7, side: -4, x: -3.6 });
        const l = s.addLift(0);
        s.addRails(l, heightOf(-0.2), heightOf(2.4));
        const marks = Array.from({ length: 49 }, (_, i) => i / 20);
        const signs = marks.map((m) => s.addSign(m.toFixed(2), '#0f8143', 160));
        s.layout = () => marks.forEach((m, i) => signs[i].place(4.4, heightOf(m), s.wallZ, 3.4, 1.05, -1));
        s.dark(heightOf(0.4), heightOf(-0.2), 0.5);
        s.before = () => l.write(l.value.toFixed(4));
        l.on.crash = l.on.bite = () => s.shake(0.5);
        l.hang(1, false);
        show(s);
      }}
    />
  );
}
