import { useEffect, useState } from 'react';

/** Asks once when the page opens. `value` stays null until there is an answer, and then for good if there is none. */
export function useAnswer<T>(ask: () => Promise<T>, key = '') {
  const [state, set] = useState<{ value: T | null; error: unknown; key: string }>({ value: null, error: null, key });
  useEffect(() => {
    let here = true;
    set({ value: null, error: null, key });
    ask().then(
      (value) => here && set({ value, error: null, key }),
      (error) => here && set({ value: null, error, key }),
    );
    return () => {
      here = false;
    };
  }, [key]);
  return state.key === key ? state : { value: null, error: null, key };
}

/** How far an element taller than the screen has been scrolled through, from 0 to 1. */
export function useScrolled(ref: React.RefObject<HTMLElement | null>) {
  const [p, set] = useState(0);
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const r = ref.current?.getBoundingClientRect();
      if (r) set(Math.min(1, Math.max(0, -r.top / (r.height - innerHeight))));
    };
    const on = () => (frame ||= requestAnimationFrame(look));
    look();
    addEventListener('scroll', on, { passive: true });
    addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', on);
      removeEventListener('resize', on);
    };
  }, []);
  return p;
}
