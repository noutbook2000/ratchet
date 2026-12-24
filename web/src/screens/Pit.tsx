// The end of the page is the bottom of the shaft. A car with no cover comes down when the visitor gets there, and the way out is the demo.
import { useEffect, useRef } from 'react';
import { Shaft } from '../components/Shaft';
import { INSIDE } from '../lib/config';
import { LAST_SEEN } from '../lib/vaults';
import { heightOf } from '../scene/size';
import type { Stage } from '../scene/stage';

const LEFT = LAST_SEEN.yieldblox;

export function Pit() {
  const stage = useRef<Stage | null>(null);
  const box = useRef<HTMLElement>(null);
  const here = useRef(false);
  const fall = () => {
    const s = stage.current;
    if (!s || !here.current || s.lifts[0].mode !== 'hang') return;
    s.lifts[0].cut(LEFT, undefined, -1);
    s.wake(5);
  };
  useEffect(() => {
    const look = new IntersectionObserver(
      ([e]) => {
        here.current = e.isIntersecting;
        fall();
      },
      { threshold: 0.6 },
    );
    look.observe(box.current!);
    return () => look.disconnect();
  }, []);

  return (
    <section className="pit" ref={box}>
      <Shaft
        room="black"
        label="The bottom of a lift shaft. A car without a cover lies there, and 0.4756 is left of the 1.00 it was worth"
        build={(s) => {
          stage.current = s;
          s.room = (tall) => (tall ? { w: 7.4, h: 8.4, up: 1.5, side: -1.5 } : { w: 16, h: 10.4, up: 2.35, side: -3 });
          const x = s.view.tall ? 0 : 3.4;
          const l = s.addLift(x, { name: 'One share' });
          const floor = heightOf(LEFT) - 1.71;
          s.addRails(l, floor - 3, heightOf(1.4));
          s.follow = () => heightOf(LEFT);
          s.before = () => l.write(l.value.toFixed(4));
          l.hang(LEFT + 0.55, false);
          const p = s.addPit(floor, s.view.tall ? [1.25, floor + 6.3] : [-1.3, floor + 5.4], x + (s.view.tall ? 9 : 4.35));
          p.aim.set(x, heightOf(LEFT) + 0.4);
          l.on.crash = () => {
            s.shake(1);
            s.burst(l.x, l.y - 1.5, 44, 8);
            p.jolt();
          };
          setTimeout(fall, 350);
        }}
      >
        <div className="pit-words">
          <h2>Now rob one yourself.</h2>
          <p className="lead">
            The demo gives you a vault with a hole in it and two savers. One of them has a cover. Every step is a real transaction on testnet, and
            there is nothing to install.
          </p>
          <a className="btn" href="#/demo">
            Rob a vault
          </a>
        </div>
      </Shaft>
      <p className="ends">
        <a href={INSIDE.code}>Code</a>
        <a href={INSIDE.threats}>What can go wrong</a>
        {INSIDE.contract && <a href={INSIDE.contract}>The contract</a>}
        <a href="#/check">Check a vault</a>
      </p>
    </section>
  );
}
