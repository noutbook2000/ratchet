import { INSIDE } from '../lib/config';
import { Drop } from './Drop';
import { Row } from './Row';
import { Who } from './Who';
import { Works } from './Works';

const LIMITS = [
  ['Half at most.', 'It pays back up to half of a deposit, and not the first one percent of a fall.'],
  ['Only what shows.', 'It sees what the vault itself admits. A loss that a curator keeps quiet about is not paid.'],
  ['Only what moves.', 'It covers vaults whose shares can be handed over. The robbed pool above has none, so it shows the loss, not a customer.'],
  ['Only play money.', 'It runs on testnet. Nobody has audited it.'],
];

function Limits() {
  return (
    <section className="limits">
      <h2>What it won’t do</h2>
      <dl>
        {LIMITS.map(([what, why]) => (
          <div key={what}>
            <dt>{what}</dt>
            <dd>{why}</dd>
          </div>
        ))}
      </dl>
      <p className="ends">
        <a href={INSIDE.code}>Code</a>
        <a href={INSIDE.threats}>What can go wrong</a>
        {INSIDE.contract && <a href={INSIDE.contract}>The contract</a>}
        <a href="#/demo">Demo</a>
        <a href="#/check">Check a vault</a>
      </p>
    </section>
  );
}

export const Home = () => (
  <main className="home">
    <Drop />
    <Works />
    <Row />
    <Who />
    <Limits />
  </main>
);
