import { useState } from 'react';
import { explain } from './ratchet';

/** One thing at a time: what is being done, and what went wrong last. */
export function useWork(after: () => unknown) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function run(label: string, work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(label);
    setError('');
    try {
      await work();
      await after();
    } catch (e) {
      setError(explain(e));
      // Often the reason is that somebody else was first. Then the page should show how things stand now.
      await Promise.resolve(after()).catch(() => {});
    } finally {
      setBusy('');
    }
  }
  return { busy, error, run };
}
export type Work = ReturnType<typeof useWork>;
