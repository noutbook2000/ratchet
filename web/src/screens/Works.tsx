// Close-ups of the parts, one per screen of scrolling.
import { useEffect, useRef } from 'react';
import { Shaft } from '../components/Shaft';
import { afterFall } from '../lib/cover';
import { useScrolled } from '../lib/live';
import { heightOf } from '../scene/size';
import type { Stage } from '../scene/stage';

const HELD = afterFall(1, 0.5244).together;
const PARTS = [
  {
    title: 'The rope is trust.',
    text: 'You put money in a vault and get shares. As the vault earns, each share is worth a little more. Nothing but the vault itself keeps that number up.',
    close: { by: 1.6, x: 0.5, y: 3.4 },
    phone: { by: 1.3, x: 0, y: 2.6 },
    cut: false,
  },
  {
    title: 'The spring is the cover.',
    text: 'You hand it your shares, and a backer’s money is locked behind them. The shares keep earning, and pay the backer a small part of it.',
    close: { by: 1.9, x: 0.95, y: 2.5 },
    phone: { by: 1.3, x: 0, y: 1.7 },
    cut: false,
  },
  {
    title: 'The teeth are money.',
    text: 'One tooth, one hundredth. The money is in the contract before your cover starts, so when the rope goes there is nobody to ask.',
    close: { by: 3.3, x: 1.9, y: 1.75 },
    phone: { by: 2.3, x: 1.4, y: 1.9 },
    cut: true,
  },
  {
    title: 'It takes a day.',
    text: 'The contract reads the vault’s number itself. If it is still down a day later, you are paid the difference, up to half your deposit.',
    close: { by: 1.05, x: 0, y: 0 },
    phone: { by: 1, x: 0, y: 0 },
    cut: true,
  },
];

export function Works() {
  const ref = useRef<HTMLElement>(null);
  const stage = useRef<Stage | null>(null);
  const p = useScrolled(ref);
  const step = Math.min(PARTS.length - 1, Math.floor(p * PARTS.length));
  const show = (s: Stage, step: number) => {
    const l = s.lifts[0];
    const { cut, close, phone } = PARTS[step];
    s.close = s.view.tall ? phone : close;
    if (cut && l.mode === 'hang') l.cut(HELD);
    if (!cut && l.mode !== 'hang') l.hang(1, true);
    s.wake(4);
  };
  useEffect(() => {
    if (stage.current) show(stage.current, step);
  }, [step]);
  return (
    <section className="works" ref={ref}>
      <div className="works-stage">
        <Shaft
          room="black"
          label="The safety spring on the roof of the car, and the teeth it catches"
          build={(s) => {
            stage.current = s;
            s.room = (tall) => (tall ? { w: 7.4, h: 8, up: 0.4, side: 2 } : { w: 14, h: 10.4, up: 0.7, side: 5.5, x: 3.1 });
            const l = s.addLift(0);
            s.addRails(l, heightOf(0.4), heightOf(1.8));
            s.follow = () => 0;
            s.before = () => l.write(l.value > 0.99995 ? '1.00' : l.value.toFixed(4));
            l.hang(1, true);
            l.on.bite = () => {
              s.shake(0.3);
              s.burst(2.6, l.y + 2, 9, 3);
            };
            show(s, step);
          }}
        >
          {PARTS.map((part, i) => (
            <div key={part.title} className={`works-words ${i === step ? 'on' : ''}`} aria-hidden={i !== step}>
              <h2>{part.title}</h2>
              <p className="lead">{part.text}</p>
            </div>
          ))}
        </Shaft>
      </div>
    </section>
  );
}
