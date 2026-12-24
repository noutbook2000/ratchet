// The check that stands between a rogue vault and the visitor's signature.
//
// A cover hands shares of a vault over, so the vault's own code runs while the request is built, and
// the wallet signs the whole tree of calls the simulation found. A rogue vault can make that tree
// longer: its `transfer` may ask for the visitor's other coins as well. So before the wallet sees the
// transaction, the tree has to be exactly what this page asked for and nothing else.
import { Address, Keypair, Networks, scValToNative, TransactionBuilder } from '@stellar/stellar-sdk';

/** A contract call, and the calls it makes in the visitor's name. */
export type Call = { contract: string; fn: string; args: unknown[]; inner?: Call[] };

/**
 * The most a wallet may be asked to pay the network, in stroops: 1 XLM. A real request costs under
 * 0.1. On testnet it is 100 XLM of play money: when testnet is full, storage there gets thousands of
 * times dearer within hours.
 */
const mostFee = (passphrase: string) => (passphrase === Networks.TESTNET ? 1_000_000_000n : 10_000_000n);

export class UnsafeRequest extends Error {
  constructor(what: string) {
    super(`Nothing was signed: ${what}`);
  }
}

const get = (o: unknown, name: string): unknown => {
  const v = (o as Record<string, unknown> | null)?.[name];
  return typeof v === 'function' ? (v as () => unknown).call(o) : v;
};

function readInvoke(c: unknown): Call {
  const name = get(c, 'functionName');
  if (name === undefined) throw new UnsafeRequest('the request holds something other than a contract call.');
  return {
    contract: Address.fromScAddress(get(c, 'contractAddress') as never).toString(),
    fn: String(name),
    args: (get(c, 'args') as never[]).map((a) => scValToNative(a)),
  };
}
function readTree(node: unknown): Call {
  const f = get(node, 'function');
  return {
    ...readInvoke(get(f, 'contractFn') ?? get(f, 'value')),
    inner: ((get(node, 'subInvocations') as unknown[]) ?? []).map(readTree),
  };
}

/** One text for one tree. Amounts are marked, so that 5 and "5" differ. */
const write = (c: Call): string =>
  JSON.stringify([c.contract, c.fn, c.args.map((a) => (typeof a === 'bigint' || typeof a === 'number' ? `#${a}` : a)), (c.inner ?? []).map(write)]);

/**
 * Throws unless the transaction makes this one call. `signsFor` says whether the call needs the
 * visitor's approval: anyone may start or settle a cover, and then there must be nothing to approve.
 */
export function assertExactly(txXdr: string, passphrase: string, asked: Call, signsFor: boolean) {
  const tx = TransactionBuilder.fromXDR(txXdr, passphrase);
  if ('innerTransaction' in tx) throw new UnsafeRequest('the transaction is wrapped in another one.');
  if (tx.operations.length !== 1) throw new UnsafeRequest('the transaction does more than one thing.');
  if (BigInt(tx.fee) > mostFee(passphrase)) throw new UnsafeRequest('the network fee is far too high.');
  const op = tx.operations[0];
  if (op.type !== 'invokeHostFunction') throw new UnsafeRequest('the transaction is not a contract call.');
  const call = readInvoke(get(op.func, 'invokeContract') ?? get(op.func, 'value'));
  if (write(call) !== write({ ...asked, inner: [] })) throw new UnsafeRequest('it calls something this page did not ask for.');
  const roots = (op.auth ?? []).map((a) => readTree(get(a, 'rootInvocation')));
  if (!signsFor) {
    if (roots.length) throw new UnsafeRequest('it asks for an approval that this step does not need.');
    return;
  }
  if (roots.length !== 1) throw new UnsafeRequest(`it asks for ${roots.length} approvals instead of one.`);
  if (write(roots[0]) !== write(asked)) throw new UnsafeRequest('it asks for more than this page did. The vault may be a trap.');
}

/**
 * What came back from the wallet has to be the request that went in, signed for this network. Some
 * wallets sign for the network they are switched to, whatever the page asks for.
 */
export function assertSigned(askedXdr: string, signedXdr: string, passphrase: string, owner: string) {
  const [asked, signed] = [askedXdr, signedXdr].map((x) => TransactionBuilder.fromXDR(x, passphrase));
  const hash = asked.hash();
  if (!same(hash, signed.hash())) throw new UnsafeRequest('the wallet sent back a different transaction.');
  if (!signed.signatures.length) throw new UnsafeRequest('the wallet sent it back without a signature.');
  const key = Keypair.fromPublicKey(owner);
  const own = signed.signatures.filter((s) => same(bytes(get(s, 'hint')), key.signatureHint()));
  // A wallet with several signers may sign with another key: then the network is the one to judge.
  if (own.length && !own.some((s) => key.verify(hash, bytes(get(s, 'signature'))))) {
    throw new UnsafeRequest('the wallet signed for another network. Switch the network in the wallet and try again.');
  }
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
/** The SDK hands some byte strings over as they are and some inside an object. */
const bytes = (v: unknown): Uint8Array => (v instanceof Uint8Array ? v : bytes(get(v, 'value')));
