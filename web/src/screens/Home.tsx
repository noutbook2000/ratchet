import { useRef } from 'react';
import { Wheel } from '../components/Wheel';
import { INSIDE } from '../lib/config';
import { afterFall } from '../lib/cover';
import { and, coins, day, price, whole } from '../lib/format';
import { useAnswer, useScrolled } from '../lib/live';
import { glance, LAST_SEEN, readYieldblox, VAULTS } from '../lib/vaults';

const LEFT = 0.4756;

function Hero() {
  const live = useAnswer(readYieldblox);
  const left = live.value ?? LAST_SEEN.yieldblox;
  return (
    <section className="hero">
      <Wheel value={left} className="hero-wheel" />
      <div className="hero-words">
        <h1>
          <span>1 went in.</span>
          <b className="figure">{price(left)}</b>
          <span>is left.</span>
        </h1>
        <p className="lead">
          That is one XLM in a Stellar lending pool that was robbed in February,{' '}
          {live.value ? 'read from the network just now' : `as of ${day(LAST_SEEN.on)}`}. Ratchet pays when a vault’s number falls like that. No
          claim to file, nobody to convince.
        </p>
        <p className="act">
          <a className="btn" href="#/demo">
            Rob a vault, see it pay
          </a>
          <a className="btn plain" href="#/check">
            Check a real vault
          </a>
        </p>
      </div>
    </section>
  );
}

/** What you have of every 1 you put in, and what is said about it. */
const STORY = [
  { value: 1.04, held: false, title: 'It should only go up.', text: 'You put money in a vault and get shares. As the vault earns, each share is worth a little more.' },
  { value: LEFT, held: false, title: 'Then somebody robs it.', text: 'The vault writes off what is gone, and every share is worth less. Nothing holds it.' },
  { value: 1, held: true, title: 'Ratchet is the part that holds.', text: 'You hand it your shares, and a backer’s money is locked behind them. The shares keep earning, and pay the backer a small part of it.' },
  { value: afterFall(1, 1 - LEFT).together, held: true, title: 'Same robbery. You have 0.9756.', text: 'The contract reads the vault’s number itself. If it is still down a day later, you are paid the difference, up to half your deposit.' },
];

function Story() {
  const ref = useRef<HTMLElement>(null);
  const p = useScrolled(ref);
  const step = Math.min(STORY.length - 1, Math.floor(p * STORY.length));
  const now = STORY[step];
  return (
    <section className="story" ref={ref} style={{ height: `${STORY.length * 100 + 60}vh` }}>
      <div className="story-stage">
        <Wheel value={now.value} held={now.held} className="story-wheel" />
        {STORY.map((s, i) => (
          <div key={s.title} className={`story-words ${i === step ? 'on' : ''}`} aria-hidden={i !== step}>
            <h2>{s.title}</h2>
            <p className="lead">{s.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Vaults() {
  const live = useAnswer(() => Promise.all(VAULTS.map(glance)));
  const seen = VAULTS.map((v, i) => ({ ...v, ...(live.value?.[i] ?? LAST_SEEN.vaults[v.id]) }));
  const dollars = seen.filter((v) => v.dollars);
  const total = dollars.reduce((sum, v) => sum + v.holds, 0);
  return (
    <section className="vaults">
      <h2>
        <b className="figure">${whole(total / 1e6)} million</b>
        <span>with nothing holding it.</span>
      </h2>
      <p className="lead">
        That is what {and(dollars.map((v) => v.name))} hold {live.value ? 'right now' : `as of ${day(LAST_SEEN.on)}`}. We looked for a cover
        from outside for vaults on Stellar and found none. Pick one to see what a fall would cost.
      </p>
      <ul>
        {seen.map((v) => (
          <li key={v.id}>
            <a href={`#/check/${v.id}`}>
              <span>{v.name}</span>
              <b className="figure">{price(v.price)}</b>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Savers() {
  const r = afterFall(1_000, 1 - LEFT);
  return (
    <section className="savers">
      <div className="saver open" style={{ '--left': r.left / 1_000 } as React.CSSProperties}>
        <p>You put in 1,000. The vault is robbed.</p>
        <b className="figure">{coins(r.left)}</b>
      </div>
      <div className="saver covered" style={{ '--left': r.together / 1_000 } as React.CSSProperties}>
        <p>The same 1,000 in the same vault, with a cover.</p>
        <b className="figure">{coins(r.together)}</b>
      </div>
    </section>
  );
}

function Limits() {
  return (
    <section className="limits">
      <h2>What it won’t do.</h2>
      <ul>
        <li>It pays back at most half of a deposit, and not the first one percent of a fall.</li>
        <li>It only sees what the vault itself admits. A loss that a curator keeps quiet about is not paid.</li>
        <li>It covers vaults whose shares can be handed over. The lending pool above has none, so it shows the loss, not a customer.</li>
        <li>It runs on testnet, with play money. Nobody has audited it.</li>
      </ul>
      <p className="ends">
        <a href={INSIDE.code}>Code</a>
        <a href={INSIDE.threats}>What can go wrong</a>
        {INSIDE.contract && <a href={INSIDE.contract}>The contract</a>}
        <a href="#/demo">Demo</a>
        <a href="#/check">Check a vault</a>
      </p>
    </section>
  );
}

export const Home = () => (
  <main className="home">
    <Hero />
    <Story />
    <Vaults />
    <Savers />
    <Limits />
  </main>
);
