// The first screen. A car hangs on a rope and the visitor cuts it: once with nothing else to hold it, once with a cover.
import { useRef, useState } from 'react';
import { Shaft } from '../components/Shaft';
import { afterFall } from '../lib/cover';
import { day, price } from '../lib/format';
import { useAnswer } from '../lib/live';
import { LAST_SEEN, readYieldblox } from '../lib/vaults';
import type { Lift } from '../scene/lift';
import type { Stage } from '../scene/stage';
import { heightOf } from '../scene/size';

type Step = 'whole' | 'falling' | 'lost' | 'rising' | 'covered' | 'biting' | 'held';

/** How far above the middle of a car at 1.00 the rope is worn, and marked. */
const WORN = 5.3;

export function Drop() {
  const live = useAnswer(readYieldblox);
  const left = live.value ?? LAST_SEEN.yieldblox;
  const kept = afterFall(1, 1 - left).together;
  const [step, set] = useState<Step>('whole');
  const now = useRef({ step, left, kept });
  now.current = { step, left, kept };
  const stage = useRef<Stage | null>(null);
  const lift = useRef<Lift | null>(null);

  const build = (s: Stage) => {
    stage.current = s;
    s.room = (tall) => (tall ? { w: 7, h: 8.6, up: 1.55, side: -1.5 } : { w: 14, h: 10.4, up: 1.05, side: -4 });
    const x = s.view.tall ? 0 : 2.95;
    const l = (lift.current = s.addLift(x, { name: 'One share' }));
    s.addRails(l, heightOf(0.2), heightOf(1.7));
    const marks = Array.from({ length: 13 }, (_, i) => (115 - i * 5) / 100);
    const signs = marks.map((m) => s.addSign(m.toFixed(2), PAINT, 260));
    s.dark(heightOf(0.9), heightOf(0.42), 0.42);
    s.addFloor(heightOf(now.current.left));
    const mark = s.addMark(l, WORN);
    const winch = s.addWinch(l, x - 4.85, 2.5);
    s.layout = ({ view }) => {
      mark();
      winch.group.visible = !view.tall && view.w > 15.4;
      marks.forEach((m, i) => signs[i].place(view.tall ? 0 : x + 4.4, heightOf(m), s.wallZ, view.tall ? 6 : 3.4, 1.05, view.tall ? 0 : -1));
    };
    s.before = () => {
      winch.before();
      l.write(l.value.toFixed(4).replace(/^(\d\.\d\d)00$/, '$1'));
    };
    l.hang(1, false);
    l.on.crash = () => {
      s.shake(1);
      s.burst(l.x, l.y - 1.5, 34, 7);
      set('lost');
    };
    l.on.bite = () => {
      s.shake(0.35);
      for (const way of [-1, 1]) s.spark(l.x + way * 2.5, l.y + 2, -way);
      s.close = { by: s.view.tall ? 1 : 1.07, x: s.view.tall ? 0 : 0.2, y: 0.3 };
      set('held');
    };
    l.on.arrive = () => set('covered');
  };
  const cut = (at = WORN, push = 1) => {
    const { step, left, kept } = now.current;
    if (step !== 'whole' && step !== 'covered') return;
    set(step === 'whole' ? 'falling' : 'biting');
    if (!lift.current) set(step === 'whole' ? 'lost' : 'held'); // no picture on this device: the words still tell it
    lift.current?.cut(step === 'whole' ? left : kept, at, push);
    stage.current?.wake(4);
  };
  const again = () => {
    set('rising');
    if (stage.current) stage.current.close = { by: 1, x: 0, y: 0 };
    if (!lift.current) set('covered');
    lift.current?.hang(left, true);
    lift.current?.wind(1, 2.6);
    stage.current?.wake(4);
  };
  return (
    <Shaft
      build={build}
      className={`drop ${step}`}
      onSlash={(_, at, push) => cut(at, push)}
      hint={step === 'whole' || step === 'covered' ? WORN : undefined}
      label="A lift car on a rope between two rails with teeth"
    >
      <div className="drop-words" aria-live="polite">
        {(step === 'whole' || step === 'falling') && (
          <>
            <h1>Cut the rope.</h1>
            <p className="lead">
              This is one share of a vault on Stellar. If the vault loses your money, Ratchet pays you the difference. Swipe across the rope, or tap
              it.
            </p>
            <button className="btn" onClick={() => cut()}>
              Cut it
            </button>
          </>
        )}
        {step === 'lost' && (
          <>
            <h1>{price(left)} is left.</h1>
            <p className="lead">
              This one is real. 1 XLM in a lending pool that was robbed in February is worth this much{' '}
              {live.value ? 'today, read from the network just now' : `as of ${day(LAST_SEEN.on)}`}.
            </p>
            <button className="btn plain" onClick={again}>
              Put a cover on it
            </button>
          </>
        )}
        {(step === 'rising' || step === 'covered' || step === 'biting') && (
          <>
            <h1>Now cut it again.</h1>
            <p className="lead">The white part is Ratchet. The rope keeps the spring bent. No rope, and it snaps into the teeth.</p>
            <button className="btn" onClick={() => cut()} disabled={step !== 'covered'}>
              Cut it
            </button>
          </>
        )}
        {step === 'held' && (
          <>
            <h1>{price(kept)}. Held.</h1>
            <p className="lead">Same robbery. The contract saw the number fall and paid the difference. No claim, nobody to convince.</p>
            <p className="act">
              <a className="btn" href="#/demo">
                Rob a vault on testnet
              </a>
              <a className="btn plain" href="#/check">
                Check a vault you use
              </a>
            </p>
          </>
        )}
      </div>
    </Shaft>
  );
}
const PAINT = '#0f8143';
