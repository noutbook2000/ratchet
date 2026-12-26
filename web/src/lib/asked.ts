// A wallet's window is easy to lose behind other windows, and until the wallet answers the page can do
// nothing else. So the page says whom it waits for, and lets the visitor give up. A signature that comes
// after that is thrown away and never sent.

export type Asked = { name: string; stop: () => void };

let asked: Asked | null = null;
const listeners = new Set<() => void>();
const now = (a: Asked | null) => {
  asked = a;
  listeners.forEach((f) => f());
};

/** The wallet that was asked to sign and hasn't answered yet. */
export const whoIsAsked = () => asked;
export const onAsked = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export async function waitFor<T>(name: string, answer: () => Promise<T>): Promise<T> {
  let stop = () => {};
  const stopped = new Promise<never>((_, fail) => {
    stop = () => fail(new Error('You stopped waiting for the wallet, so nothing was sent.'));
  });
  const mine = { name, stop };
  now(mine);
  try {
    return await Promise.race([answer(), stopped]);
  } finally {
    if (asked === mine) now(null);
  }
}
