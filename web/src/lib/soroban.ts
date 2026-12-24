import { Account, Address, Contract, Keypair, nativeToScVal, Operation, rpc, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk';

// ───────────── ScVal helpers ─────────────

export const sv = {
  addr: (a: string) => Address.fromString(a).toScVal(),
  i128: (v: bigint) => nativeToScVal(v, { type: 'i128' }),
  u64: (v: bigint | number) => nativeToScVal(BigInt(v), { type: 'u64' }),
  u32: (v: number) => nativeToScVal(v, { type: 'u32' }),
  sym: (s: string) => xdr.ScVal.scvSymbol(s),
  /** A contracttype struct: a map with symbol keys in sorted order. */
  struct: (fields: Record<string, xdr.ScVal>) =>
    xdr.ScVal.scvMap(
      Object.keys(fields)
        .sort()
        .map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: fields[k] })),
    ),
};

// ───────────── reads ─────────────

/** A throwaway source account: simulation needs one but never checks it exists. */
const READER = new Account(Keypair.random().publicKey(), '0');

export class Chain {
  servers: rpc.Server[];
  private turn = 0;
  private restUntil = new Map<rpc.Server, number>();
  private active = 0;
  private waiting: (() => void)[] = [];
  constructor(
    urls: string[],
    public passphrase: string,
    private maxParallel = 4,
  ) {
    this.servers = urls.map((u) => new rpc.Server(u));
  }

  get server() {
    return this.servers[0];
  }

  /** Public RPCs rate-limit bursts: keep only a few requests in flight. */
  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxParallel) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  /** Simulates a call and returns the decoded result. Throws ContractError only when the contract itself refused. */
  read<T = unknown>(contractId: string, method: string, args: xdr.ScVal[] = [], source?: string): Promise<T> {
    return this.slot(() => this.readNow<T>(contractId, method, args, source));
  }

  /** Any other RPC method, with the same care for the servers. */
  call<T>(method: string, params?: object): Promise<T> {
    return this.slot(() =>
      this.somewhere(async (server) => {
        const r = await fetch(server.serverURL.toString(), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(20_000),
        });
        const j = await r.json();
        if (j.error) throw new Error(j.error.message);
        return j.result as T;
      }),
    );
  }

  private readNow<T>(contractId: string, method: string, args: xdr.ScVal[], source?: string): Promise<T> {
    return this.somewhere(async (server) => {
      const acct = source ? new Account(source, '0') : READER;
      const tx = new TransactionBuilder(acct, { fee: '100', networkPassphrase: this.passphrase })
        .addOperation(new Contract(contractId).call(method, ...args))
        .setTimeout(30)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim)) throw new ContractError(sim.error);
      if (!sim.result) throw new Error('empty simulation result');
      return scValToNative(sim.result.retval) as T;
    });
  }

  /** Servers in the order to ask them: they take turns, and one that turned us away rests a while. */
  private inTurn() {
    const at = this.turn++ % this.servers.length;
    const order = [...this.servers.slice(at), ...this.servers.slice(0, at)];
    const resting = (s: rpc.Server) => (this.restUntil.get(s) ?? 0) > Date.now();
    return [...order.filter((s) => !resting(s)), ...order.filter(resting)];
  }

  /**
   * Tries every server, up to three times round with a wait in between. A contract that says no is an
   * answer, so that one is not asked again.
   */
  async somewhere<T>(ask: (server: rpc.Server) => Promise<T>, order = () => this.inTurn()): Promise<T> {
    let last: unknown;
    for (let round = 0; round < 3; round++) {
      if (round) await new Promise((r) => setTimeout(r, 600 * round));
      for (const server of order()) {
        try {
          return await ask(server);
        } catch (e) {
          if (e instanceof ContractError || e instanceof CantPay) throw e;
          last = e;
          this.restUntil.set(server, Date.now() + 20_000);
        }
      }
    }
    throw last;
  }
}

export class ContractError extends Error {
  code?: number;
  constructor(raw: string) {
    const m = raw.match(/Error\(Contract, #(\d+)\)/);
    super(raw);
    this.code = m ? Number(m[1]) : undefined;
  }
}

/** The wallet itself can't send a transaction: it is not on the ledger, or has no XLM to spare for the fee. */
export class CantPay extends Error {
  constructor(readonly why: 'missing' | 'poor') {
    super(why === 'missing' ? 'This wallet is not on the ledger.' : 'This wallet has too little XLM.');
  }
}

/**
 * The network took the transaction and it failed there, seconds after the same call had worked in a dry run. Somebody
 * else was in between: two offers in one ledger want the same number, and the second one finds it taken. Nothing moved.
 */
export class Overtaken extends Error {
  constructor() {
    super('Somebody else was a moment faster, so nothing moved. Press again.');
  }
}

// ───────────── writes ─────────────

export type Signer = {
  address: string;
  sign: (txXdr: string, passphrase: string) => Promise<string>;
  /** Signs without asking anybody, so the same thing can be tried again without a second question. */
  quiet?: boolean;
};

export type Sent = { hash: string; result: unknown };

/** The number of the last transaction this page got through, by wallet. A server that lags behind would give an older one. */
const lastSent = new Map<string, bigint>();
const numberKey = (chain: Chain, address: string) => `${chain.passphrase} ${address}`;

/** Lets the network run an operation once for nothing: the result is the request a wallet would be asked to sign. */
function prepareOperation(chain: Chain, from: string, operation: ReturnType<typeof Operation.payment>): Promise<string> {
  return chain.somewhere(
    async (server) => {
      const onLedger = await server.getAccount(from).catch((e) => {
        throw /not found/i.test(String((e as Error)?.message)) ? new CantPay('missing') : e;
      });
      const found = BigInt(onLedger.sequenceNumber());
      const sent = lastSent.get(numberKey(chain, from)) ?? 0n;
      const account = new Account(from, String(found > sent ? found : sent));
      const raw = new TransactionBuilder(account, { fee: '10000', networkPassphrase: chain.passphrase })
        .addOperation(operation)
        .setTimeout(120)
        .build();
      try {
        return (await server.prepareTransaction(raw)).toXDR();
      } catch (e) {
        const said = String((e as Error)?.message ?? e);
        // The network running the call and getting a no is an answer. Not reaching the network isn't.
        throw /HostError/.test(said) ? new ContractError(said) : e;
      }
    },
    () => chain.servers, // always the same one first: they are not all at the same ledger
  );
}

export const prepare = (chain: Chain, from: string, contractId: string, method: string, args: xdr.ScVal[]) =>
  prepareOperation(chain, from, new Contract(contractId).call(method, ...args));

/** Puts a new contract on the ledger from code that is already there. Returns its address. */
export async function create(chain: Chain, signer: Signer, codeHash: string, args: xdr.ScVal[]) {
  const operation = Operation.createCustomContract({
    address: new Address(signer.address),
    wasmHash: Uint8Array.from(codeHash.match(/../g)!, (byte) => parseInt(byte, 16)),
    salt: crypto.getRandomValues(new Uint8Array(32)),
    constructorArgs: args,
  });
  const { hash, result } = await submit(chain, await signer.sign(await prepareOperation(chain, signer.address, operation), chain.passphrase));
  return { hash, address: String(result) };
}

export async function invoke(chain: Chain, signer: Signer, contractId: string, method: string, args: xdr.ScVal[]): Promise<Sent> {
  for (let turn = 1; ; turn++) {
    const signed = await signer.sign(await prepare(chain, signer.address, contractId, method, args), chain.passphrase);
    try {
      return await submit(chain, signed);
    } catch (e) {
      if (!(e instanceof Overtaken) || !signer.quiet || turn === 4) throw e;
    }
  }
}

/** The name of the network's refusal, like txInsufficientBalance. */
function why(refusal: unknown): string {
  try {
    return JSON.stringify(refusal, (_, v) => (typeof v === 'bigint' ? String(v) : v)) ?? '';
  } catch {
    return '';
  }
}

/** Asks until the transaction is on the ledger. A question that got lost on the way is asked again: the transaction is on its way. */
async function landed(server: rpc.Server, hash: string) {
  for (let turn = 0; turn < 40; turn++) {
    const done = await server.getTransaction(hash).catch(() => null);
    if (done && done.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) return done;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('The network has not answered yet. Look again in a minute before you press again.');
}

/** Sends a signed transaction and waits until it is on the ledger. */
export async function submit(chain: Chain, signedXdr: string): Promise<Sent> {
  const signed = TransactionBuilder.fromXDR(signedXdr, chain.passphrase);
  // Sending the same transaction to a second server is safe: the ledger takes it once.
  const { server, sent } = await chain.somewhere(
    async (server) => ({ server, sent: await server.sendTransaction(signed) }),
    () => chain.servers,
  );
  if (sent.status === 'ERROR' && /insufficient_?balance/i.test(why(sent.errorResult))) throw new CantPay('poor');
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    throw new Error(`The network refused the transaction (${sent.status}). Try again in a few seconds.`);
  }
  const done = await landed(server, sent.hash);
  // One that failed has used up its number too.
  if ('source' in signed) lastSent.set(numberKey(chain, signed.source), BigInt(signed.sequence));
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Overtaken();
  const ret = 'returnValue' in done && done.returnValue ? scValToNative(done.returnValue) : undefined;
  return { hash: sent.hash, result: ret };
}
