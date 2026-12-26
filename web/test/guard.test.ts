// Builds the requests a wallet would be asked to sign, honest and rogue, and checks that only the
// honest one gets through.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { assertExactly, assertSigned, type Call, UnsafeRequest } from '../src/lib/guard';
import { COIN, contract, owner, ownerKey, RATCHET, request, thief, VAULT } from './requests';

const move = (token: string, from: string, to: string, v: bigint, inner: Call[] = []): Call => ({
  contract: token,
  fn: 'transfer',
  args: [from, to, v],
  inner,
});
const shares = move(VAULT, owner, RATCHET, 1_000n);
const buy = (inner: Call[] = [shares], over: Partial<Call> = {}): Call => ({
  contract: RATCHET,
  fn: 'buy',
  args: [owner, 1n, 1_000n, 30n],
  inner,
  ...over,
});
const check =
  (call: Call, roots: Call[], signs = true, how = {}, asked = buy()) =>
  () =>
    assertExactly(request(call, roots, how), Networks.TESTNET, asked, signs);
const refused = (name: string, ...a: Parameters<typeof check>) => test(name, () => assert.throws(check(...a), UnsafeRequest));

test('lets through exactly the cover that was asked for', check(buy(), [buy()]));

const steal = move(COIN, owner, thief, 5_000n);
refused('refuses a vault that also moves other coins', buy(), [buy([shares, steal])]);
refused('refuses a vault that hides the theft one level deeper', buy(), [buy([move(VAULT, owner, RATCHET, 1_000n, [steal])])]);
refused('refuses more shares than were asked for', buy(), [buy([move(VAULT, owner, RATCHET, 1_001n)])]);
refused('refuses shares that go to somebody else', buy(), [buy([move(VAULT, owner, thief, 1_000n)])]);
refused('refuses shares of another vault', buy(), [buy([move(contract(9), owner, RATCHET, 1_000n)])]);
refused('refuses an approval instead of a transfer', buy(), [buy([{ ...shares, fn: 'approve' }])]);
refused('refuses a request that moves nothing', buy(), [buy([])]);
refused('refuses a second approval next to the right one', buy(), [buy(), steal]);
refused('refuses a request with nothing to approve', buy(), []);
refused('refuses another offer', buy([shares], { args: [owner, 2n, 1_000n, 30n] }), [buy()]);
refused('refuses another contract', buy([shares], { contract: contract(7) }), [buy()]);
refused('refuses another function', buy([shares], { fn: 'close' }), [buy()]);
refused('refuses two calls in one transaction', buy(), [buy()], true, { twice: true });

const RESERVE = contract(4);
const pledge = (inner: Call[], bond = RESERVE): Call => ({ contract: RATCHET, fn: 'pledge', args: [owner, VAULT, bond, 1_000n, 200, 30n], inner });
const behind = pledge([move(RESERVE, owner, RATCHET, 1_000n)]);
test('lets through exactly the shares that were to stand behind a vault', check(behind, [behind], true, {}, behind));
refused('refuses to lock coins when shares were to be locked', behind, [pledge([move(COIN, owner, RATCHET, 1_000n)])], true, {}, behind);
refused('refuses shares that move and coins on top', behind, [pledge([move(RESERVE, owner, RATCHET, 1_000n), steal])], true, {}, behind);
refused('refuses another vault behind it than the one that was named', pledge([], contract(5)), [behind], true, {}, behind);

const LANDING = contract(6);
const enter = (coins: Call, cover: Call): Call => ({ contract: LANDING, fn: 'enter', args: [owner, VAULT, 1n, 1_001n, 1_000n, 30n], inner: [coins, cover] });
const inside = move(COIN, owner, LANDING, 1_001n);
const covered = enter(inside, buy());
test('lets through exactly the coins and the cover that go in with one signature', check(covered, [covered], true, {}, covered));
refused('refuses more coins than were to go in', covered, [enter(move(COIN, owner, LANDING, 9_999n), buy())], true, {}, covered);
refused('refuses coins that go to somebody else', covered, [enter(move(COIN, owner, thief, 1_001n), buy())], true, {}, covered);
refused('refuses to put coins in without the cover', covered, [{ ...covered, inner: [inside] }], true, {}, covered);
refused('refuses a vault that asks for more while the shares are handed over', covered, [enter(inside, buy([shares, steal]))], true, {}, covered);

const redeem = (to: string): Call => ({ contract: VAULT, fn: 'redeem', args: [900n, to, owner, owner], inner: [] });
const close: Call = { contract: RATCHET, fn: 'close', args: [7n], inner: [] };
const leave = (inner: Call[]): Call => ({ contract: LANDING, fn: 'leave', args: [owner, VAULT, 7n, 900n, 890n], inner });
const out = leave([close, redeem(owner)]);
test('lets through exactly the way out with one signature', check(out, [out], true, {}, out));
refused('refuses a way out that ends in another pocket', out, [leave([close, redeem(thief)])], true, {}, out);
refused('refuses a way out that ends another cover', out, [leave([{ ...close, args: [8n] }, redeem(owner)])], true, {}, out);

const start: Call = { contract: RATCHET, fn: 'settle', args: [7n], inner: [] };
test('a step anyone may take asks for no approval', check(start, [], false, {}, start));
refused('refuses an approval in a step that needs none', start, [steal], false, {}, start);

test('refuses a network fee far above the real one', () => {
  const asks = (fee: string, network: string) => () => assertExactly(request(buy(), [buy()], { fee, network }), network, buy(), true);
  asks('10000000', Networks.PUBLIC)();
  assert.throws(asks('10000001', Networks.PUBLIC), UnsafeRequest);
  asks('10000001', Networks.TESTNET)();
});

const signed = (txXdr: string, key: Keypair, network: string = Networks.TESTNET) => {
  const tx = TransactionBuilder.fromXDR(txXdr, network);
  tx.sign(key);
  return tx.toXDR();
};
const asked = request(buy(), [buy()]);
test('takes back what it sent, signed', () => assertSigned(asked, signed(asked, ownerKey), Networks.TESTNET, owner));
test('refuses what the wallet did not sign', () => assert.throws(() => assertSigned(asked, asked, Networks.TESTNET, owner), UnsafeRequest));
test('refuses another transaction from the wallet', () => {
  const other = request(buy(), [buy([shares, steal])]);
  assert.throws(() => assertSigned(asked, signed(other, ownerKey), Networks.TESTNET, owner), UnsafeRequest);
});
test('refuses a signature for another network', () =>
  assert.throws(() => assertSigned(asked, signed(asked, ownerKey, Networks.PUBLIC), Networks.TESTNET, owner), /another network/));
