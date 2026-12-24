// npm run test:mainnet. Reads the vaults the site knows, as the site does. Read-only.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { glance, NotAVault, readVault, readYieldblox, VAULTS } from '../src/lib/vaults';

const left = await readYieldblox();
console.log(`YieldBlox XLM: ${left}`);
assert.ok(left > 0.4 && left < 0.6);

const vaults: Record<string, { price: number; holds: number }> = {};
for (const v of VAULTS) {
  const [seen, full] = [await glance(v), await readVault(v.id)];
  console.log(full.name, full.coin, 'share', full.price, '| holds', Math.round(full.holds).toLocaleString('en-US'), '| a day', full.dailyLoss, '| on wallets', full.onWallets?.toFixed(3), '| paused', full.paused);
  assert.ok(Math.abs(seen.price - full.price) < 1e-4 && full.price >= 1, v.name);
  assert.equal(full.coin, v.coin);
  vaults[v.id] = seen;
}
// A token is a contract too, but it has no share to cover.
await assert.rejects(readVault('CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75'), NotAVault);

if (process.argv.includes('--save')) {
  const on = new Date().toISOString().slice(0, 10);
  writeFileSync('src/data/last-seen.json', JSON.stringify({ on, yieldblox: left, vaults }, null, 2) + '\n');
  console.log('saved');
}
