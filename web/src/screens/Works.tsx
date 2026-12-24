// Close-ups of the parts, one per screen of scrolling.
import { useEffect, useRef } from 'react';
import { Shaft } from '../components/Shaft';
import { afterFall } from '../lib/cover';
import { useScrolled } from '../lib/live';
import { heightOf, SCALE } from '../scene/size';
import type { Stage } from '../scene/stage';

const HELD = afterFall(1, 0.5244).together;
const PARTS = [
  {
    title: 'The rope is trust.',
    text: 'You put money in a vault and get shares. As the vault earns, each share is worth a little more. Nothing but the vault itself keeps that number up.',
    close: { by: 1.55, x: 0.4, y: 3.7 },
    phone: { by: 1.5, x: 0, y: 3.5 },
    cut: false,
    lit: false,
  },
  {
    title: 'The spring is the cover.',
    text: 'You hand it your shares, and a backer’s money is locked behind them. The shares keep earning, and pay the backer a small part of it.',
    close: { by: 1.95, x: 0.95, y: 3.05 },
    phone: { by: 1.3, x: 0, y: 1.7 },
    cut: false,
    lit: false,
  },
  {
    title: 'The teeth are money.',
    text: 'One tooth, one hundredth. The money is in the contract before your cover starts, so when the rope goes there is nobody to ask.',
    close: { by: 3, x: 1.75, y: 1.36 },
    phone: { by: 2.3, x: 2, y: 1.35 },
    cut: true,
    lit: true,
  },
  {
    title: 'It takes a day.',
    text: 'The contract reads the vault’s number itself. If it is still down a day later, you are paid the difference, up to half your deposit.',
    close: { by: 1.05, x: 0, y: 0 },
    phone: { by: 1, x: 0, y: 0 },
    cut: true,
    lit: true,
  },
];

export function Works() {
  const ref = useRef<HTMLElement>(null);
  const stage = useRef<Stage | null>(null);
  const p = useScrolled(ref);
  const step = Math.min(PARTS.length - 1, Math.floor(p * PARTS.length));
  const now = useRef(step);
  now.current = step;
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
            // Half a deposit is fifty teeth. They turn white when the money behind them is the subject.
            const rails = s.addRails(l, heightOf(0.4), heightOf(1.8));
            const valueAt = (y: number) => 1 + y / SCALE;
            rails.number(1.08, 0.88, '#c9d2cb', valueAt);
            let lit = 0;
            s.addThing({
              step: (dt) => {
                const goal = PARTS[now.current].lit ? 1 : 0;
                if (lit === goal) return false;
                lit = goal > lit ? Math.min(1, lit + dt / 1.6) : Math.max(0, lit - dt / 0.5);
                rails.light(0.98, 0.48, lit, valueAt);
                return true;
              },
            });
            s.follow = () => 0;
            s.before = () => l.write(l.value > 0.99995 ? '1.00' : l.value.toFixed(4));
            l.hang(1, true);
            l.on.bite = () => {
              s.shake(0.3);
              for (const way of [-1, 1]) s.spark(way * 2.5, l.y + 2, -way, 34);
              s.burst(2.6, l.y + 2, 7, 2, 0.4);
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
