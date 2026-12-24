import { coinsOf, TESTNET } from '../lib/config';
import { coins } from '../lib/format';
import { redeem } from '../lib/ratchet';
import type { Work } from '../lib/work';
import type { Wallet } from '../lib/wallet';

/** Shares of the reserve in the visitor's own wallet: taken back by a backer, or paid out to a saver. */
export function Reserve({ shares, price, wallet, work }: { shares: bigint; price: number; wallet: Wallet; work: Work }) {
  if (coinsOf(shares) * price < 0.01) return null;
  return (
    <div className="task">
      <p className="lead">
        You have {coins(coinsOf(shares))} shares of the reserve vault in your wallet, worth {coins(coinsOf(shares) * price)} XLM. They earn while you
        keep them.
      </p>
      <p className="act">
        <button className="btn" disabled={!!work.busy} onClick={() => work.run('Turning', () => redeem(wallet, TESTNET.reserve!, shares))}>
          {work.busy === 'Turning' ? 'Turning them into XLM' : 'Turn them into XLM'}
        </button>
      </p>
    </div>
  );
}
