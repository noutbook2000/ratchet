// A wheel with teeth that only let it turn one way, and a number read off its rim. One tooth is one
// hundredth. Without the pawl nothing keeps it from turning back.
import { useEffect, useRef } from 'react';

const TEETH = 60;
const STEP = 360 / TEETH;
const OUT = 1000;
const IN = 925;
const LABEL_EVERY = 5;
const rad = (deg: number) => (deg * Math.PI) / 180;
const at = (r: number, deg: number) => `${(r * Math.cos(rad(deg))).toFixed(1)} ${(r * Math.sin(rad(deg))).toFixed(1)}`;

/** Every tooth has a flat face the pawl can stand under, and a slope the pawl can slide over. */
const RIM = `M${Array.from({ length: TEETH }, (_, i) => `${at(IN, 180 - i * STEP)}L${at(OUT, 180 - i * STEP)}L${at(IN, 180 - i * STEP + STEP)}`)
  .reverse()
  .join('L')}Z`;
const LABELS = Array.from({ length: TEETH / LABEL_EVERY }, (_, i) => i * LABEL_EVERY);

/** The value nearest to what is being read that belongs at this tooth. The wheel shows only sixty of them at a time. */
const valueAt = (tooth: number, now: number) => (tooth + TEETH * Math.round((now - tooth) / TEETH)) / 100;

type Props = {
  value: number;
  /** Whether the pawl is in place. */
  held?: boolean;
  /** Follow the value directly, without a motion of its own: it is being dragged or scrolled. */
  direct?: boolean;
  className?: string;
};

export function Wheel({ value, held = false, direct = false, className = '' }: Props) {
  const disc = useRef<SVGGElement>(null);
  const pawl = useRef<SVGGElement>(null);
  const labels = useRef<(SVGTextElement | null)[]>([]);
  const shown = useRef<number | null>(null);

  useEffect(() => {
    /** Turns the wheel to this many teeth. The pawl stays under its tooth, then drops to the next one. */
    const draw = (teeth: number) => {
      shown.current = teeth;
      disc.current?.setAttribute('transform', `rotate(${(teeth * STEP).toFixed(3)})`);
      const up = teeth - Math.floor(teeth + 1e-9);
      pawl.current?.setAttribute('transform', `translate(0 ${(-1000 * Math.sin(rad(up * STEP))).toFixed(1)})`);
      labels.current.forEach((el, i) => {
        const v = valueAt(LABELS[i], teeth);
        const text = v < 0 ? '' : v.toFixed(2);
        if (el && el.textContent !== text) el.textContent = text;
      });
    };
    const to = value * 100;
    const from = shown.current;
    if (from === null || direct || Math.abs(to - from) < 0.02 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      draw(to);
      return;
    }
    let frame = 0;
    const began = performance.now();
    const far = Math.abs(to - from);
    // Up goes tooth by tooth. Down is a fall: it gathers speed, hits the end and shakes.
    const length = to > from ? Math.min(2600, 350 + far * 90) : Math.min(1100, 260 + far * 16);
    const tick = (now: number) => {
      const p = Math.min(1, (now - began) / length);
      if (to > from) {
        const q = from + (to - from) * (1 - (1 - p) ** 2);
        const whole = Math.floor(q);
        draw(p === 1 ? to : Math.min(to, whole + (q - whole) ** 3));
      } else {
        draw(from + (to - from) * p ** 2.4);
      }
      if (p < 1) frame = requestAnimationFrame(tick);
      else if (to < from) frame = requestAnimationFrame((t) => shake(t, t));
    };
    const shake = (now: number, start: number) => {
      const t = (now - start) / 1000;
      const size = Math.min(1.6, far * 0.06) * Math.exp(-t * 7);
      draw(to + size * Math.abs(Math.sin(t * 22)));
      if (size > 0.01) frame = requestAnimationFrame((n) => shake(n, start));
      else draw(to);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, direct]);

  return (
    <svg className={`wheel ${held ? 'held' : 'loose'} ${className}`} viewBox="-1200 -1000 2200 2000" aria-hidden="true">
      <g ref={disc}>
        <path className="disc" d={RIM} />
        {LABELS.map((tooth, i) => (
          <text
            key={tooth}
            ref={(el) => {
              labels.current[i] = el;
            }}
            transform={`rotate(${-tooth * STEP}) translate(-855 0)`}
            dominantBaseline="central"
          />
        ))}
        {LABELS.map((tooth) => (
          <path key={tooth} className="notch" d="M-905 -7H-870V7H-905Z" transform={`rotate(${-tooth * STEP})`} />
        ))}
        <circle className="hole" r="150" />
      </g>
      <g className="pawl-swing">
        <g ref={pawl}>
          <path className="pawl short" d="M-928 4 L-1000 4 Q-1050 150 -1062 330 A60 60 0 0 0 -942 330 Q-945 150 -928 4Z" />
          <path className="pawl long" d="M-928 4 L-1000 4 Q-1075 200 -1105 1400 L-964 1400 Q-960 300 -928 4Z" />
        </g>
      </g>
    </svg>
  );
}
