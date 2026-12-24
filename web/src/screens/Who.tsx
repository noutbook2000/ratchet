// Who a cover is for: a shop with spare cash, somebody who stands behind it, and an app that brings them together.
// The visitor turns a quiet year into a bad one. The amounts are an example.
import { useEffect, useRef, useState } from 'react';
import { Shaft } from '../components/Shaft';
import { INSIDE } from '../lib/config';
import { afterFall } from '../lib/cover';
import { whole } from '../lib/format';
import type { Stage } from '../scene/stage';
import type { Weights } from '../scene/weights';

const SHOP = 10_000;
const FALL = 0.41;
const YEARLY = 0.02;
/** Every coin of a backer covers two coins of deposits. */
const BEHIND = SHOP / 2;
const { left, paid, together } = afterFall(SHOP, FALL);
/** The backer pays when the car has been down for a moment, so that one is seen to follow from the other. */
const MOMENT = 1700;

const HIGH = 2;
const UNIT = 9;
const FLOOR = -4.2;

export function Who() {
  const [bad, set] = useState(false);
  const parts = useRef<{ stage: Stage; weights: Weights } | null>(null);
  const now = useRef(bad);
  now.current = bad;
  /** What the shop has and what stands behind it. The plates run up and down to it. */
  const goal = useRef([SHOP, BEHIND]);
  const shown = useRef([SHOP, BEHIND]);
  const later = useRef(0);

  const show = () => {
    clearTimeout(later.current);
    if (!parts.current) return;
    const { stage, weights } = parts.current;
    const shop = stage.lifts[0];
    if (now.current) {
      goal.current = [left, BEHIND];
      shop.leave(together / SHOP);
      shop.drop(left / SHOP);
      later.current = window.setTimeout(() => {
        goal.current = [together, BEHIND - paid];
        weights.pile(BEHIND - paid);
        shop.wind(together / SHOP, 2.2);
        stage.wake(5);
      }, MOMENT);
    } else {
      goal.current = [SHOP, BEHIND];
      weights.pile(BEHIND);
      shop.hang(shop.value, true);
      shop.leave(null);
      shop.wind(1, 1.2);
    }
    stage.wake(5);
  };
  useEffect(() => {
    show();
    return () => clearTimeout(later.current);
  }, [bad]);

  return (
    <section className="who">
      <Shaft
        room="black"
        label="The shop as a car on a rope, and beside it the backer's money as a pile of iron plates"
        build={(s) => {
          let here = true;
          s.room = (tall) => (tall ? { w: 10.6, h: 10.6, up: 0.2, side: 0 } : { w: 19.4, h: 11.8, up: 0.45, side: -2.5, x: -4.45 });
          s.follow = () => 0;
          const l = s.addLift(-2.75, { unit: UNIT, scale: 0.8, name: 'The shop' });
          l.group.position.y = HIGH;
          s.addRails(l, -9, 9);
          s.addFloor(FLOOR + 1.2, 0.8);
          l.hang(1, true);
          l.write(whole(SHOP));
          let last = performance.now();
          s.before = () => {
            const t = performance.now();
            const k = 1 - Math.exp(-(t - last) / 260);
            last = t;
            shown.current = shown.current.map((v, i) => (Math.abs(goal.current[i] - v) < 4 ? goal.current[i] : v + (goal.current[i] - v) * k));
            l.write(whole(shown.current[0]));
            parts.current?.weights.write(whole(shown.current[1]));
          };
          import('../scene/weights').then(({ Weights }) => {
            if (!here) return;
            const weights = new Weights(s.patch, s.palette, 'The backer');
            weights.group.position.set(2.75, FLOOR, 0);
            weights.group.scale.setScalar(0.72);
            weights.onLand = (_, force) => s.shake(Math.min(0.3, force / 70));
            weights.write(whole(BEHIND));
            weights.pile(BEHIND);
            s.addThing(weights);
            parts.current = { stage: s, weights };
            if (now.current) show();
          });
          return () => {
            here = false;
            clearTimeout(later.current);
            parts.current = null;
          };
        }}
      >
        <div className="who-words">
          <p className="who-for">Who it is for, by example</p>
          <div aria-live="polite">
            <h2>{bad ? `The vault loses ${Math.round(FALL * 100)}%.` : 'A shop with spare cash.'}</h2>
            {bad ? (
              <p className="lead">
                Alone, the shop would be down to {whole(left)}. With the cover it has {whole(together)}, less the fee, and no form to fill in. The{' '}
                {whole(paid)} came from the backer, who was paid to take that risk.
              </p>
            ) : (
              <p className="lead">
                It keeps {whole(SHOP)} USDC in a vault, because it earns there. A cover costs about {whole(SHOP * YEARLY)} a year. That goes to a
                backer who knows this vault well and has {whole(BEHIND)} locked behind the shop. It can be shares of another vault, which go on
                earning.
              </p>
            )}
            <button className={bad ? 'btn plain' : 'btn'} onClick={() => set(!bad)}>
              {bad ? 'Back to a quiet year' : 'Now a bad year'}
            </button>
          </div>
          <p className="who-app">
            Making a wallet or an app? Put “with a cover” beside “deposit”. It is <a href={INSIDE.calls}>one call</a>, and the saver signs it.
          </p>
        </div>
      </Shaft>
    </section>
  );
}
