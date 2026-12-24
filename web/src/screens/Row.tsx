// The real vaults, side by side, each on its own rope. A car hangs as high as its number.
import { useEffect, useRef, useState } from 'react';
import { Shaft } from '../components/Shaft';
import { and, day, price, whole } from '../lib/format';
import { useAnswer } from '../lib/live';
import { glance, LAST_SEEN, VAULTS } from '../lib/vaults';
import type { Stage } from '../scene/stage';

const SIZE = 0.68;
type Spot = { left: number; top: number; width: number; height: number };

export function Row() {
  const live = useAnswer(() => Promise.all(VAULTS.map(glance)));
  const seen = VAULTS.map((v, i) => ({ ...v, ...(live.value?.[i] ?? LAST_SEEN.vaults[v.id]) }));
  const dollars = seen.filter((v) => v.dollars);
  const total = dollars.reduce((sum, v) => sum + v.holds, 0);
  const stage = useRef<Stage | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const prices = seen.map((v) => v.price);
  const now = useRef(prices);
  now.current = prices;

  /** Hangs the cars where their numbers belong and says where they are on the page, for the links over them. */
  const arrange = (s: Stage) => {
    const { w, h, tall } = s.view;
    s.lifts.forEach((l, i) => {
      l.write(price(now.current[i]));
      l.group.position.x = tall ? (i % 2 ? 1.6 : -1.6) : ((i - 2) * Math.min(w, 19)) / 5.15;
      l.group.position.y = tall ? h / 2 - 7.2 - i * 2.2 : -2.6;
      l.group.position.z = tall ? -0.1 * i : 0;
      l.hang(1 + (now.current[i] - 1) * (tall ? 0.35 : 1), false);
    });
    s.snap();
    s.render();
    const page = s.canvas.getBoundingClientRect();
    setSpots(
      s.lifts.map((l) => {
        const [a, b] = [s.over(l.group.position.x - 1.5, l.at + 1.15), s.over(l.group.position.x + 1.5, l.at - 1.15)];
        return { left: a.x - page.left, top: a.y - page.top, width: b.x - a.x, height: b.y - a.y };
      }),
    );
  };
  useEffect(() => {
    if (stage.current) arrange(stage.current);
  }, [prices.join()]);

  return (
    <section className="hanging">
      <Shaft
        room="white"
        label="Five real vaults, each a car on a rope"
        build={(s) => {
          stage.current = s;
          s.room = (tall) => (tall ? { w: 7, h: 14, up: 0, side: 0 } : { w: 19, h: 11, up: 0, side: 0 });
          s.follow = () => 0;
          VAULTS.forEach((v) => s.addLift(0, { unit: 9, scale: SIZE, name: v.name, bare: true }));
          s.layout = arrange;
          s.dark(-50, -60, 1);
        }}
      >
        <div className="hanging-words">
          <h2>
            <span className="figure">${whole(total / 1e6)} million</span>
            <br />
            on nothing but ropes.
          </h2>
        </div>
        <p className="lead hanging-why">
          That is what {and(dollars.map((v) => v.name))} hold {live.value ? 'right now' : `as of ${day(LAST_SEEN.on)}`}. We looked for a cover from
          outside for vaults on Stellar and found none. Pick one to see what a fall would cost.
        </p>
        {seen.map((v, i) => (
          <a
            key={v.id}
            className="hanging-link"
            href={`#/check/${v.id}`}
            style={spots[i]}
            onPointerEnter={() => {
              stage.current?.lifts[i]?.sway(i % 2 ? 0.9 : -0.9);
              stage.current?.wake(2);
            }}
          >
            {v.name} {price(v.price)}
          </a>
        ))}
      </Shaft>
    </section>
  );
}
