import { useEffect, useState, useSyncExternalStore } from 'react';
import { onAsked, whoIsAsked } from '../lib/asked';
import { shortAddress } from '../lib/format';
import { connectWallet, disconnect, pickTestWallet, resumeWallet, WALLETS, WalletMissing, type Wallet } from '../lib/wallet';

/** The wallet this page works with. `undefined` while it is being looked for, `null` when there is none. */
export function useWallet() {
  const [wallet, setWallet] = useState<Wallet | null | undefined>(undefined);
  useEffect(() => {
    resumeWallet().then(setWallet, () => setWallet(null));
  }, []);
  return { wallet, setWallet };
}

export function Connect({ onWallet }: { onWallet: (w: Wallet) => void }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<{ text: string; url?: string } | null>(null);
  async function pick(label: string, get: () => Promise<Wallet>) {
    setBusy(label);
    setError(null);
    try {
      onWallet(await get());
    } catch (e) {
      setError(e instanceof WalletMissing ? { text: e.message, url: e.wallet.url } : { text: e instanceof Error ? e.message : 'The wallet did not answer.' });
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="task">
      <p className="lead">Everything here is on Stellar’s testnet, with play money. A test wallet lives in this browser and comes with 10,000 XLM.</p>
      <p className="act">
        <button className="btn" disabled={!!busy} onClick={() => pick('test', pickTestWallet)}>
          {busy === 'test' ? 'Making a test wallet' : 'Use a test wallet'}
        </button>
      </p>
      <p>Or your own, switched to testnet:</p>
      <p className="names">
        {WALLETS.map((w) => (
          <button key={w.id} className="link" disabled={!!busy} onClick={() => pick(w.id, () => connectWallet(w.id))}>
            {busy === w.id ? `Asking ${w.name}` : w.name}
          </button>
        ))}
      </p>
      {error && (
        <p className="no" role="alert">
          {error.text}{' '}
          {error.url && (
            <a href={error.url} target="_blank" rel="noreferrer">
              Get it here
            </a>
          )}
        </p>
      )}
    </div>
  );
}

export function Connected({ wallet, onLeave }: { wallet: Wallet; onLeave: () => void }) {
  const asked = useSyncExternalStore(onAsked, whoIsAsked);
  return (
    <>
      <p className="wallet">
        <span>
          {wallet.name}, {shortAddress(wallet.address)}
        </span>
        <button
          className="link"
          onClick={() => {
            disconnect();
            onLeave();
          }}
        >
          Leave
        </button>
      </p>
      {asked && (
        <div className="task asking" role="status">
          <p className="lead">Waiting for your answer in {asked.name}. Its window may be hiding behind this one.</p>
          <button type="button" className="link" onClick={asked.stop}>
            Stop waiting
          </button>
        </div>
      )}
    </>
  );
}
