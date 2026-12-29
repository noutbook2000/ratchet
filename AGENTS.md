# AGENTS.md

Working notes for anyone, person or tool, who builds, tests or changes this repository. The
README explains the product; this file says how the code fits together and how to check a change.

## Commands

| What | Where | Command |
| --- | --- | --- |
| contract tests (61) | repo root | `cargo test` |
| the random run, longer | repo root | `RUNS=300 SEED=7 cargo test -p ratchet whatever` (under a minute) |
| contract wasm | repo root | `stellar contract build` (Stellar CLI 30; plain `cargo build` for wasm is refused by soroban-sdk 30) |
| real vaults, on a local copy | repo root | `node scripts/mainnet-copy.mjs "$PWD/web" <vault> <file>`, then the command at the top of `contracts/ratchet/tests/mainnet_copy.rs` |
| site, dev | `web/` | `npm ci && npm run dev` (Node 22.12+) |
| site tests (50) | `web/` | `npm test` (needs the wasm: `stellar contract build` first) |
| site, type check and build | `web/` | `npm run build` (`tsc -b && vite build`) |
| real vaults, read-only | `web/` | `npm run test:mainnet` (add `-- --save` to refresh `src/data/last-seen.json`) |
| the demo, the bot, a payment in shares and one signature in and out, live on testnet | `web/` | `npm run test:demo` (about a minute and a half) |
| a deposit with a cover, as a wallet would do it, live on testnet | `web/` | `node ../examples/deposit-with-a-cover.mjs` |
| the bot | `web/` | `npm run keeper`, `-- --once` for one look, `-- --for 600` for ten minutes |
| your own copy on testnet | repo root | `scripts/deploy-testnet.sh <stellar-cli identity>` |

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the contract tests, the wasm build, the site tests and
the site build on every push. A change is done when all four pass.
[`keeper.yml`](.github/workflows/keeper.yml) runs the bot for our testnet copy, with a new wallet each time, so it needs no
secret.

## Layout

```
contracts/ratchet/src/lib.rs     the contract, in the order a reader needs it: backer, saver, anyone, the number, money
contracts/ratchet/src/test.rs    its tests, with a vault that can fall, fall silent and freeze
contracts/ratchet/tests/mainnet_copy.rs  covers on real vaults' own code and data: bought alone, with shares of another behind it, and through the landing (skipped by default)
contracts/landing                one signature in and one out, on top of the contract; keeps nothing
contracts/demo-vault             a small share vault with a hole in it (`rob`), testnet only
deployments/testnet.json         addresses, waits and wasm hashes; the site imports it. null means not deployed
scripts/                         deploy-testnet.sh, mainnet-copy.mjs
web/src/lib/ratchet.ts           every call the site makes, and plain words for every refusal
web/src/lib/guard.ts             the check between the network's answer and the signature
web/src/lib/state.ts             what a cover is waiting for and what it is owed: the contract's rules, in the browser
web/src/lib/vaults.ts            the five known vaults and how to read any other
web/src/lib/cover.ts             what a fall costs with and without a cover, for Home and Check
web/src/lib/demo.ts              one run of the demo: two savers, a backer, a thief
web/src/lib/soroban.ts           simulate, sign, send, poll; takes turns between public RPCs
web/src/scene/                   the lift, drawn with three.js: lift.ts the car and how it moves, spring.ts, rails.ts and
                                 rope.ts what holds it, parts.ts bolts and beams, stage.ts light, camera and walls,
                                 weights.ts a backer's money, paint.ts the numbers, cuthere.ts, winch.ts and pit.ts what
                                 only Home has: the mark, the winch, the bottom of the shaft. One tooth is 0.01
web/src/components/Shaft.tsx     puts a scene on a page: loads three.js late, and the page works without it
web/src/screens/                 Home, Check (#/check), Demo (#/demo), Covers (#/covers), Back (#/back)
web/keeper/                      the bot: round.ts is one look at everything, main.ts its wallet and clock
web/test/                        the tests; live-*.ts talk to a network
docs/threat-model.md             threats, what stops each, what is left over
docs/for-wallets.md              the calls a wallet makes and what its user signs
examples/                        the same, as a script that runs
```

## Rules that are easy to break

- **The contract never stops for one bad token.** `give` lets a transfer fail and goes on; what can't be delivered is
  written down for `collect`. When a cover ends, the one transfer that must work is the saver's own shares.
- **`observe` is the only place that reads the vault's number.** It writes nothing when the vault doesn't answer.
- **The fall that counts has to begin under the cover:** `start <= began < end`. `began` is the first `report` of it.
- **What stands behind a cover is in units of the bond, a limit is in coins.** `Offer.free`, `Offer.locked` and `Cover.bond` count the
  bond, `Cover.limit` and `Cover.paid` count coins. For coins the two are the same, so a mix-up only shows with shares.
- **A bond counts at the lowest price of the purchase, the start and now** (`Cover.rate`). Never at a higher one.
- **Money and rounding.** The fee is taken before the loss is computed, and everything rounds down for the saver's
  payment. `state.ts` does the same. When either changes, write the cases again and run both:
  `CASES=$PWD/web/test/cases.json RUNS=120 cargo test -p ratchet whatever`, then `npm test` in `web/`.
- **The `///` comments in `lib.rs` are part of the wasm.** Changing one changes the hash, and the deployed contract no
  longer matches this code.
- **Nothing a saver signs may be computed on the way.** A wallet signs exact amounts for the ledger it saw. In `enter` and `leave` every
  amount under the saver's name is an argument; what depends on the vault's number moves in the landing's own name.
- **The landing gives back only what came in with the call.** It compares its balance before and after, so coins left there by mistake are
  nobody's change.
- **A cover can't be closed in the second it was bought.** The fee is nothing in the dry run and something on the ledger, and the
  backer's account isn't in the request. `toClose` in `ratchet.ts` waits for the fee; `test:demo` goes in and straight out to prove it.
- **Tests of the landing name the approvals they need** (`only!`). `mock_all_auths` would hide a missing `authorize_as_current_contract`.
- **No upgrade function and no admin, on purpose.** A fix ships as a new contract through `scripts/deploy-testnet.sh`.
- **Mainnet is read-only.** The site has no way to sign for it.
- **Every request goes through `guard.ts`** before the wallet sees it and after. A new call needs its own case in
  `web/test/guard.test.ts`, and `contract.test.ts` holds its name and arguments against the built wasm.
- **A number that couldn't be read is not a number.** The page shows the last one it knows, with its date, and says so.
- **The waits on testnet are seconds.** Text on the site takes them from `deployments/testnet.json`, never from memory.
- **Two offers in one ledger want the same number.** A transaction is written for the number it saw in the dry run, so the
  second one fails and moves nothing. `invoke` tries again for wallets that sign without asking (`quiet`); other
  wallets get a sentence that says so.
- **The bot may always be first.** Any step open to everyone may be done by the time a visitor presses. `demo.ts` treats
  that as done, not as a fault, and `test:demo` runs both at once to prove it.
- **The site is not Node.** No `Buffer`, no `process`: `contract.test.ts` looks for them.
- **Public RPCs turn away bursts.** Go through `Chain`, which keeps few requests in flight and takes turns.
