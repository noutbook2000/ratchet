import { StrKey } from '@stellar/stellar-sdk';
import { useState } from 'react';
import { Wheel } from '../components/Wheel';
import { MAINNET } from '../lib/config';
import { afterFall } from '../lib/cover';
import { coins, millions, percent, price } from '../lib/format';
import { useAnswer } from '../lib/live';
import { NotAVault, readVault, VAULTS, type Vault } from '../lib/vaults';

function Ask({ wrong }: { wrong?: string }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(wrong ?? '');
  function go(e: React.FormEvent) {
    e.preventDefault();
    const id = text.trim();
    if (StrKey.isValidContract(id)) location.hash = `#/check/${id}`;
    else setError(id.startsWith('G') ? 'That is a wallet. A vault is a contract, and its address starts with C.' : 'That is not a contract address. It starts with C and has 56 characters.');
  }
  return (
    <form className="fields" onSubmit={go}>
      <label className="wide">
        The vault’s address on Stellar
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="C…" spellCheck={false} autoComplete="off" />
      </label>
      <button className="btn">Look</button>
      {error && (
        <p className="no" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
const Known = ({ but }: { but?: string }) => (
  <p className="names">
    {VAULTS.filter((v) => v.id !== but).map((v) => (
      <a key={v.id} href={`#/check/${v.id}`}>
        {v.name}
      </a>
    ))}
  </p>
);

/** How a loss would show up in this vault, from its own settings. */
function howItFalls(v: Vault) {
  const says: string[] = [];
  if (v.dailyLoss === 1) says.push('Its curator can write off everything that is lent out within one day.');
  else if (v.dailyLoss) says.push(`Its curator can write off at most ${percent(v.dailyLoss)} of what is lent out per day, so a big loss would come in steps, and so would the payment.`);
  if (v.onWallets && v.onWallets > 0.5) says.push(`${percent(v.onWallets)} of its coins are out in the curator’s wallets. What they are worth is the curator’s word.`);
  if (v.paused) says.push('It is paused right now.');
  return says.join(' ');
}

function Report({ v }: { v: Vault }) {
  const [fall, setFall] = useState(0);
  const r = afterFall(1_000, fall / 100);
  return (
    <main className="desk">
      <Wheel value={r.together / 1_000} held direct={fall > 0} />
      <div className="desk-words">
        <h1>
          {v.name}
          <b className="figure">{price(v.price)}</b>
        </h1>
        <p className="lead">
          That is one share in {v.coin}, read from the network just now. {v.holds > 0 && `The vault holds ${millions(v.holds)} ${v.coin}. `}
          {howItFalls(v)}
        </p>
        <label>
          {fall ? `Say it loses ${fall}%` : 'Say it loses something: pull the tooth to the right'}
          <input type="range" min="0" max="100" value={fall} onChange={(e) => setFall(Number(e.target.value))} />
        </label>
        <div className="pair" aria-live="polite">
          <p>
            1,000 {v.coin} would be
            <b className="figure">{coins(r.left)}</b>
          </p>
          <p className="won">
            With a cover
            <b className="figure">{coins(r.together)}</b>
          </p>
        </div>
        <p className="lead">Covers run on testnet for now, so this vault can’t be covered yet.</p>
        <p className="act">
          <a className="btn" href="#/demo">
            See a cover pay
          </a>
          <a className="btn plain" href="#/check">
            Another vault
          </a>
          <a className="btn plain" href={`${MAINNET.explorer}/contract/${v.id}`} target="_blank" rel="noreferrer">
            Its contract
          </a>
        </p>
      </div>
    </main>
  );
}

export function Check({ address }: { address: string }) {
  const looks = StrKey.isValidContract(address);
  const answer = useAnswer(() => (looks ? readVault(address) : Promise.reject(new Error('nothing to look at'))), address);
  if (looks && answer.value) return <Report key={address} v={answer.value} />;
  const known = VAULTS.find((v) => v.id === address);
  const wait = looks && !answer.error;
  return (
    <main className="desk">
      <Wheel value={1} held />
      <div className="desk-words">
        <h1>{wait ? `Reading ${known?.name ?? 'the vault'}` : 'What if your vault fell?'}</h1>
        {wait ? (
          <p className="lead">Asking the Stellar network what one share is worth.</p>
        ) : (
          <>
            <p className="lead">See what a share is worth right now, how a loss would reach it, and what a cover would pay. It only reads.</p>
            <Ask
              key={address}
              wrong={
                looks ? (answer.error instanceof NotAVault ? answer.error.message : 'The network did not answer. Try again in a moment.') : address ? 'That link does not hold a contract address.' : ''
              }
            />
            <Known />
          </>
        )}
      </div>
    </main>
  );
}
