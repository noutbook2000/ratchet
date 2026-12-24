// The live demo: one screen, one button. Every press is a real testnet transaction, or several.
import { useEffect, useRef, useState } from 'react';
import { Wheel } from '../components/Wheel';
import { isLive, TESTNET } from '../lib/config';
import { DEPOSIT, DemoRun } from '../lib/demo';
import { coins, span, whole } from '../lib/format';
import { explain } from '../lib/ratchet';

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
  const held = step === 'covered' || step === 'robbed' || step === 'paid';
  return (
    <main className="demo">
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
      </div>
      <div className="lanes">
        <div className="lane">
          <Wheel value={has.open / DEPOSIT} />
          <p>
            Without a cover
            <b className="figure">{coins(has.open)}</b>
          </p>
        </div>
        <div className="lane">
          <Wheel value={has.covered / DEPOSIT} held={held} />
          <p>
            {held ? 'With a cover' : 'The second saver'}
            <b className="figure">{coins(has.covered)}</b>
          </p>
        </div>
      </div>
    </main>
  );
}
