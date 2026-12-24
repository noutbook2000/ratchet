// The live demo: one screen, one button. Every press is a real testnet transaction, or several.
import { useEffect, useRef, useState } from 'react';
import { Shaft } from '../components/Shaft';
import { isLive, TESTNET } from '../lib/config';
import { afterFall } from '../lib/cover';
import { DEPOSIT, DemoRun } from '../lib/demo';
import { coins, span, whole } from '../lib/format';
import { explain } from '../lib/ratchet';
import type { Lift } from '../scene/lift';
import type { Stage } from '../scene/stage';

type Step = 'start' | 'filled' | 'covered' | 'robbed' | 'paid';
const { wait, confirm } = TESTNET.rules;

const TEXT: Record<Step, { title: string; text: string; button: string; busy: string }> = {
  start: {
    title: 'Two savers, one vault.',
    text: `You get a new vault on testnet and two savers with ${whole(DEPOSIT)} XLM of play money each. Nothing to install.`,
    button: 'Put the money in',
    busy: 'Opening the vault',
  },
  filled: {
    title: 'Cover one of them.',
    text: `A backer locks ${whole(DEPOSIT)} XLM, and the second saver hands the shares over. The cover starts after a wait, so that nobody buys one when a robbery is already known: ${span(wait)} here, 7 days for real money.`,
    button: 'Cover the second saver',
    busy: 'Locking the money, then waiting',
  },
  covered: {
    title: 'Now rob it.',
    text: 'This vault has a hole left open on purpose. Take 52.44% of everything inside, which is what the YieldBlox pool lost in February.',
    button: 'Rob the vault',
    busy: 'Robbing',
  },
  robbed: {
    title: 'Both lost the same.',
    text: `The contract has read the new number. It waits to see whether it stays down: ${span(confirm)} here, one day for real money.`,
    button: 'Let Ratchet pay',
    busy: 'Waiting, then paying',
  },
  paid: {
    title: 'One of them was held.',
    text: '500 XLM went to the second saver, half of the deposit, which is the most a cover pays. Nobody filed a claim and nobody approved one.',
    button: 'Run it again',
    busy: '',
  },
};

export function Demo() {
  const [step, setStep] = useState<Step>('start');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [has, setHas] = useState({ open: 0, covered: 0 });
  const [txs, setTxs] = useState<{ label: string; hash: string }[]>([]);
  const [round, setRound] = useState(0);
  const wallets = useRef<Promise<DemoRun> | null>(null);
  const told = (label: string, hash: string) => setTxs((t) => [...t, { label, hash }]);

  /** The faucet is slow, so the wallets are ordered while the first screen is being read. */
  const order = () =>
    (wallets.current ??= DemoRun.start().catch((e) => {
      wallets.current = null;
      throw e;
    }));
  useEffect(() => {
    if (isLive) order().catch(() => {}); // pressing the button asks again and shows the reason
  }, [round]);

  async function look(run: DemoRun) {
    const { shares, paid } = await run.see();
    setHas({ open: shares, covered: shares + paid });
  }
  async function press() {
    if (step === 'paid') {
      wallets.current = null;
      setHas({ open: 0, covered: 0 });
      setTxs([]);
      setStep('start');
      setRound(round + 1);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const run = await order();
      if (step === 'start') await run.fill(told);
      if (step === 'filled') await run.protect(told);
      if (step === 'covered') await run.rob(told);
      if (step === 'robbed') await run.pay(told);
      await look(run);
      setStep(({ start: 'filled', filled: 'covered', covered: 'robbed', robbed: 'paid' } as const)[step]);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  const t = TEXT[step];
  return (
    <main>
      <Pair step={step} has={has}>
        <div className="demo-words" aria-live="polite">
          <h1>{t.title}</h1>
          <p className="lead">{t.text}</p>
          <p className="act">
            <button className="btn" onClick={press} disabled={busy || !isLive}>
              {isLive ? (busy ? t.busy : t.button) : 'Not on testnet yet'}
            </button>
            {step === 'paid' && (
              <a className="btn plain" href="#/check">
                Check a real vault
              </a>
            )}
          </p>
          {error && (
            <p className="no" role="alert">
              {error}
            </p>
          )}
        </div>
        {txs.length > 0 && (
          <details className="steps">
            <summary>{txs.length === 1 ? 'See the transaction' : `See all ${txs.length} transactions`}</summary>
            <ol>
              {txs.map((x) => (
                <li key={x.hash}>
                  <a href={`${TESTNET.explorer}/tx/${x.hash}`} target="_blank" rel="noreferrer">
                    {x.label}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        )}
      </Pair>
    </main>
  );
}

/** Where a car with nothing in it stands: on the floor, as low as the robbery takes it. */
const GROUND = 1 - 0.5244;
const HELD = afterFall(1, 1 - GROUND).together;

/** Two cars in two shafts. A car's height is what its saver has. */
function Pair({ step, has, children }: { step: Step; has: { open: number; covered: number }; children: React.ReactNode }) {
  const stage = useRef<Stage | null>(null);
  const now = useRef({ step, has });
  now.current = { step, has };
  /** What the plates show runs up and down to the real amount. */
  const shown = useRef([0, 0]);
  const show = (s: Stage, first = false) => {
    const { step } = now.current;
    const [open, covered] = s.lifts;
    const both = (f: (l: Lift) => void) => [open, covered].forEach(f);
    if (step === 'start') {
      both((l) => {
        l.leave(null);
        l.hang(GROUND, false);
      });
      shown.current = [0, 0];
    }
    if (step === 'filled') both((l) => l.wind(1, 2.2));
    if (step === 'covered') covered.hang(1, true);
    if (step === 'robbed') {
      open.cut(GROUND);
      // The spring stays in its teeth. The shares under it are worth as little as the others until the payment comes.
      covered.leave(HELD);
      covered.drop(GROUND);
    }
    if (step === 'paid') covered.wind(HELD, 2.4);
    if (first) s.snap();
    s.wake(5);
  };
  useEffect(() => {
    if (stage.current) show(stage.current);
  }, [step]);
  useEffect(() => stage.current?.wake(4), [has]);
  return (
    <Shaft
      className={`pair ${step}`}
      label="Two cars in two shafts, one for each saver"
      build={(s) => {
        stage.current = s;
        s.room = (tall) => (tall ? { w: 11.4, h: 11.4, up: 0, side: 0 } : { w: 18.8, h: 11.8, up: -0.1, side: -2.5, x: -4.1 });
        s.follow = () => 0;
        for (const x of [-2.75, 2.75]) {
          const l = s.addLift(x, { unit: 10.4, scale: 0.82, name: x < 0 ? 'First saver' : 'Second saver' });
          l.group.position.y = 2.1;
          s.addRails(l, -9, 8);
          l.on.crash = () => {
            if (now.current.step !== 'robbed') return;
            s.shake(0.8);
            s.burst(x, l.at - 1.2, 20, 6);
          };
          l.on.bite = l.on.crash;
        }
        s.addFloor(2.1 - 10.4 * (1 - GROUND), 0.82);
        s.dark(1, -6, 0.55);
        let last = performance.now();
        s.before = () => {
          const t = performance.now();
          const k = 1 - Math.exp(-(t - last) / 260);
          last = t;
          const { open, covered } = now.current.has;
          [open, covered].forEach((to, i) => {
            const v = shown.current[i] + (to - shown.current[i]) * k;
            shown.current[i] = Math.abs(to - v) < 0.4 ? to : v;
            s.lifts[i].write(coins(shown.current[i]).replace(/\.00$/, ''));
          });
        };
        show(s, true);
      }}
    >
      {children}
      <p className="instead">
        First saver: {coins(has.open)}. Second saver: {coins(has.covered)}.
      </p>
    </Shaft>
  );
}
