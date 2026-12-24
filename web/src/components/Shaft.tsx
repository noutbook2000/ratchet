// Puts the shaft on a page. The 3D part is loaded apart, so words and buttons are there before it.
import { useEffect, useRef, useState } from 'react';
import type { Stage } from '../scene/stage';

type Props = {
  /** Fills the empty shaft. Runs once; what it returns runs when the page is left. */
  build: (s: Stage) => void | (() => void);
  className?: string;
  children?: React.ReactNode;
  /** The rope was crossed by a finger or a mouse, at this height in the shaft. */
  onSlash?: (lift: number, at: number, push: number) => void;
  /** Something is being pulled up or down: the height in the shaft under the hand. */
  onPull?: (at: number) => void;
  label: string;
  room?: 'green' | 'black' | 'white';
};
const PARTS = { car: '#1fc46b', paint: '#0b0f0c', dark: '#0b0f0c', cover: '#ece9e0', rope: '#ffd23e', ropeDark: '#b97c00' };
/** The same parts in three rooms. */
const ROOMS = {
  green: { ...PARTS, wall: '#17a558', ink: '#161d18', metal: 0.5 },
  black: { ...PARTS, wall: '#141a16', ink: '#828c86', metal: 0.88, dark: '#050706', studio: true },
  white: { ...PARTS, wall: '#f3f4ee', ink: '#161d18', metal: 0.5 },
};

export function Shaft({ build, className = '', children, onSlash, onPull, label, room = 'green' }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const blade = useRef<SVGPolygonElement>(null);
  const stage = useRef<Stage | null>(null);
  const slash = useRef(onSlash);
  slash.current = onSlash;
  const [state, set] = useState<'loading' | 'there' | 'none'>('loading');

  useEffect(() => {
    let here = true;
    let undo: void | (() => void);
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        open();
      },
      { rootMargin: '100% 0px' },
    );
    const open = () =>
      Promise.all([import('../scene/stage'), import('../scene/paint').then((p) => p.lettersReady())])
        .then(([{ Stage }]) => {
          if (!here || !canvas.current) return;
          const s = new Stage(canvas.current, ROOMS[room]);
          stage.current = s;
          if (import.meta.env.DEV) Object.assign(window, { shaft: s });
          undo = build(s);
          s.resize();
          s.snap();
          s.wake();
          set('there');
        })
        .catch(() => here && set('none'));
    // What is on the screen already does not wait for the observer.
    if (canvas.current!.getBoundingClientRect().top < innerHeight) open();
    else near.observe(canvas.current!);
    return () => {
      here = false;
      near.disconnect();
      undo?.();
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);

  /** A short trail behind the pointer, and a check whether it went through a rope. */
  const trail = useRef<{ x: number; y: number; t: number }[]>([]);
  const down = useRef(false);
  const move = (e: React.PointerEvent) => {
    const s = stage.current;
    if (!s) return;
    const r = s.canvas.getBoundingClientRect();
    if (e.pointerType === 'mouse') s.look(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    if (down.current && onPull) onPull(s.under(e.clientX, e.clientY).y);
    if (!down.current || !slash.current) return;
    const last = trail.current.at(-1);
    const now = { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() };
    trail.current = [...trail.current, now].slice(-9);
    draw();
    if (!last) return;
    const [a, b] = [s.under(last.x + r.left, last.y + r.top), s.under(e.clientX, e.clientY)];
    s.lifts.forEach((l, i) => {
      if (l.mode !== 'hang' || (a.x - l.x) * (b.x - l.x) > 0 || a.x === b.x) return;
      const at = a.y + ((l.x - a.x) / (b.x - a.x)) * (b.y - a.y);
      if (at > l.at + 2.2 * l.scale) slash.current?.(i, at, Math.sign(b.x - a.x));
    });
  };
  const draw = () => {
    const p = trail.current;
    if (!blade.current) return;
    if (p.length < 2) return blade.current.setAttribute('points', '');
    const [a, b] = [p[0], p[p.length - 1]];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [nx, ny] = [(-(b.y - a.y) / d) * 5, ((b.x - a.x) / d) * 5];
    const mid = { x: a.x + (b.x - a.x) * 0.8, y: a.y + (b.y - a.y) * 0.8 };
    blade.current.setAttribute('points', `${a.x},${a.y} ${mid.x + nx},${mid.y + ny} ${b.x},${b.y} ${mid.x - nx},${mid.y - ny}`);
  };
  useEffect(() => {
    const fade = setInterval(() => {
      if (!trail.current.length) return;
      const now = performance.now();
      trail.current = trail.current.filter((p) => now - p.t < 130);
      draw();
    }, 30);
    return () => clearInterval(fade);
  }, []);

  return (
    <div
      className={`shaft ${room} ${state} ${onSlash ? 'cuttable' : onPull ? 'pullable' : ''} ${className}`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('a, button, input, select, p, h1, h2')) return;
        const r = e.currentTarget.getBoundingClientRect();
        down.current = true;
        if (onPull) e.currentTarget.setPointerCapture(e.pointerId);
        trail.current = [{ x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }];
      }}
      onPointerMove={move}
      onPointerUp={() => (down.current = false)}
      onPointerLeave={() => (down.current = false)}
      onPointerCancel={() => (down.current = false)}
    >
      <canvas ref={canvas} role="img" aria-label={label} />
      <svg className="blade" aria-hidden="true">
        <polygon ref={blade} />
      </svg>
      {children}
    </div>
  );
}
