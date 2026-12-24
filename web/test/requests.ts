// Requests a wallet could be asked to sign, honest and rogue, for the unit tests.
import { Account, Address, Keypair, Networks, Operation, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { sv } from '../src/lib/soroban';
import type { Call } from '../src/lib/guard';

export const contract = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
export const RATCHET = contract(1);
export const VAULT = contract(2);
export const COIN = contract(3);
export const ownerKey = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9));
export const owner = ownerKey.publicKey();
export const thief = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();

const val = (v: unknown) => (typeof v === 'bigint' ? sv.i128(v) : typeof v === 'number' ? sv.u32(v) : sv.addr(String(v)));
const args = (c: Call) => new xdr.InvokeContractArgs({ contractAddress: new Address(c.contract).toScAddress(), functionName: c.fn, args: c.args.map(val) });
const tree = (c: Call): xdr.SorobanAuthorizedInvocation =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args(c)),
    subInvocations: (c.inner ?? []).map(tree),
  });

/** A transaction that makes `call`, and asks the visitor to approve `roots`. */
export function request(call: Call, roots: Call[], { fee = '100', twice = false, network = Networks.TESTNET as string } = {}) {
  const auth = roots.map(
    (r) =>
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: tree(r),
      }),
  );
  const op = Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(args(call)), auth });
  const tx = new TransactionBuilder(new Account(owner, '1'), { fee, networkPassphrase: network }).addOperation(op);
  return (twice ? tx.addOperation(op) : tx).setTimeout(30).build().toXDR();
}
