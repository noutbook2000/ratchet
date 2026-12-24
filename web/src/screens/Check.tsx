import { StrKey } from '@stellar/stellar-sdk';
import { useEffect, useRef, useState } from 'react';
import { Shaft } from '../components/Shaft';
import { MAINNET } from '../lib/config';
import { afterFall } from '../lib/cover';
import { coins, millions, percent, price } from '../lib/format';
import { useAnswer } from '../lib/live';
import { NotAVault, readVault, VAULTS, type Vault } from '../lib/vaults';
import type { Stage } from '../scene/stage';

function Ask({ wrong }: { wrong?: string }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(wrong ?? '');
  function go(e: React.FormEvent) {
    e.preventDefault();
    const id = text.trim();
    if (StrKey.isValidContract(id)) location.hash = `#/check/${id}`;
    else
      setError(
        id.startsWith('G')
          ? 'That is a wallet. A vault is a contract, and its address starts with C.'
          : 'That is not a contract address. It starts with C and has 56 characters.',
      );
  }
  return (
    <form className="fields" onSubmit={go}>
      <label className="wide">
        The vault’s address on Stellar
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="C…" spellCheck={false} autoComplete="off" />
      </label>
      <button className="btn">Look</button>
      {error && (
        <p className="no" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
const Known = () => (
  <p className="names">
    {VAULTS.map((v) => (
      <a key={v.id} href={`#/check/${v.id}`}>
        {v.name}
      </a>
    ))}
  </p>
);

/** How a loss would show up in this vault, from its own settings. */
function howItFalls(v: Vault) {
  const says: string[] = [];
  if (v.dailyLoss === 1) says.push('Its curator can write off everything that is lent out within one day.');
  else if (v.dailyLoss)
    says.push(
      `Its curator can write off at most ${percent(v.dailyLoss)} of what is lent out per day, so a big loss would come in steps, and so would the payment.`,
    );
  if (v.onWallets && v.onWallets > 0.5)
    says.push(`${percent(v.onWallets)} of its coins are out in the curator’s wallets. What they are worth is the curator’s word.`);
  if (v.paused) says.push('It is paused right now.');
  return says.join(' ');
}

/** How far the car can be pulled down, in the units of the picture, and how high it starts. */
const TRAVEL = 6.6;
const TOP = 2.35;

/** The vault as a car that can be pulled down by hand. The spring stays where the cover holds, and the rope between them is what it pays. */
function Pull({
  price: now,
  fall,
  onFall,
  children,
}: {
  price?: number;
  fall: number;
  onFall?: (percent: number) => void;
  children: React.ReactNode;
}) {
  const stage = useRef<Stage | null>(null);
  const held = useRef<HTMLParagraphElement>(null);
  const bare = useRef<HTMLParagraphElement>(null);
  const seen = useRef({ fall, now });
  seen.current = { fall, now };
  const show = (s: Stage) => {
    const { fall, now } = seen.current;
    const l = s.lifts[0];
    l.write(now === undefined ? '?' : price(now * (1 - fall / 100)));
    l.pull(1 - fall / 100);
    l.leave(fall ? afterFall(1, fall / 100).together : null);
    s.wake(3);
  };
  useEffect(() => {
    if (stage.current) show(stage.current);
  }, [fall, now]);
  const r = afterFall(1_000, fall / 100);
  return (
    <Shaft
      room="white"
      className={`pull ${fall ? 'down' : ''}`}
      label="The vault as a car on a rope, with a spring that stays where the cover holds"
      onPull={onFall && ((at) => onFall(Math.round(Math.min(100, Math.max(0, ((TOP - at) / TRAVEL) * 100)))))}
      build={(s) => {
        stage.current = s;
        s.room = (tall) => (tall ? { w: 9, h: 11.6, up: 0, side: -2, x: 1.7 } : { w: 17, h: 11, up: 0, side: -4.5, x: -2.9 });
        s.follow = () => 0;
        const l = s.addLift(0, { unit: TRAVEL, scale: 0.72 });
        l.group.position.y = TOP;
        s.addRails(l, -7, 8);
        l.hang(1, true);
        s.dark(-50, -60, 1);
        s.before = () => {
          const box = s.canvas.getBoundingClientRect();
          const put = (el: HTMLElement | null, y: number) => {
            const at = s.over(l.x + 2.62, y);
            if (el) el.style.transform = `translate(${(at.x - box.left).toFixed(1)}px, ${(at.y - box.top).toFixed(1)}px)`;
          };
          put(held.current, l.springAt);
          put(bare.current, l.at);
        };
        show(s);
      }}
    >
      {children}
      <p ref={held} className="tag held" aria-hidden="true">
        <span>
          <b className="figure">{coins(r.together)}</b>
          with a cover
        </span>
      </p>
      <p ref={bare} className="tag bare" aria-hidden="true">
        <span>
          <b className="figure">{coins(r.left)}</b>
          without
        </span>
      </p>
    </Shaft>
  );
}

function Report({ v, fall, onFall }: { v: Vault; fall: number; onFall: (percent: number) => void }) {
  const r = afterFall(1_000, fall / 100);
  return (
    <>
      <h1>{v.name}</h1>
      <p className="lead">
        One share is worth <b>{price(v.price)}</b> {v.coin}, read from the network just now.{' '}
        {v.holds > 0 && `The vault holds ${millions(v.holds)} ${v.coin}. `}
        {howItFalls(v)}
      </p>
      <label className="pull-how">
        <span className="sentence">{fall ? `Say it loses ${fall}%.` : 'Pull it down.'}</span>
        <input type="range" min="0" max="100" value={fall} onChange={(e) => onFall(Number(e.target.value))} />
      </label>
      <p className="lead" aria-live="polite">
        {fall
          ? `1,000 ${v.coin} would be ${coins(r.left)}. A cover pays ${coins(r.paid)} back.`
          : `See what is left of 1,000 ${v.coin}, and where a cover would hold it.`}{' '}
        Covers run on testnet for now, so this vault can’t be covered yet.
      </p>
      <p className="act">
        <a className="btn" href="#/demo">
          See a cover pay
        </a>
        <a className="btn plain" href="#/check">
          Another vault
        </a>
      </p>
      <p className="names">
        <a href={`${MAINNET.explorer}/contract/${v.id}`} target="_blank" rel="noreferrer">
          The vault’s own contract
        </a>
      </p>
    </>
  );
}

export function Check({ address }: { address: string }) {
  const looks = StrKey.isValidContract(address);
  const answer = useAnswer(() => (looks ? readVault(address) : Promise.reject(new Error('nothing to look at'))), address);
  const [pulled, setPulled] = useState({ address, fall: 0 });
  const known = VAULTS.find((v) => v.id === address);
  const wait = looks && !answer.value && !answer.error;
  const v = looks ? answer.value : null;
  const fall = v && pulled.address === address ? pulled.fall : 0;
  const onFall = (fall: number) => setPulled({ address, fall });
  return (
    <main>
      <Pull price={v?.price} fall={fall} onFall={v ? onFall : undefined}>
        <div className="pull-words">
          {v ? (
            <Report v={v} fall={fall} onFall={onFall} />
          ) : wait ? (
            <>
              <h1>Reading {known?.name ?? 'the vault'}</h1>
              <p className="lead">Asking the Stellar network what one share is worth.</p>
            </>
          ) : (
            <>
              <h1>What if your vault fell?</h1>
              <p className="lead">See what a share is worth right now, how a loss would reach it, and what a cover would pay. It only reads.</p>
              <Ask
                key={address}
                wrong={
                  looks
                    ? answer.error instanceof NotAVault
                      ? answer.error.message
                      : 'The network did not answer. Try again in a moment.'
                    : address
                      ? 'That link does not hold a contract address.'
                      : ''
                }
              />
              <Known />
            </>
          )}
        </div>
      </Pull>
    </main>
  );
}
