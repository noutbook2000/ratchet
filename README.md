# Ratchet

**When a Stellar vault loses your money, Ratchet pays you the difference.** Nobody files a claim and nobody
judges one: the contract reads the vault's own number.

A share vault takes your coins and gives you shares. What one share is worth should only go up. On February
22, 2026 the YieldBlox lending pool was robbed, and its number went down: today one XLM that went in is
worth **0.4756**. The [pool's contract](https://stellar.expert/explorer/public/contract/CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS)
says so itself (`get_reserve`, field `b_rate`), so another contract can read it too.

Three dollar vaults on Stellar, sentUSDC, sentPYUSD and earnUSDC, hold about **$232 million** (December 24,
2026). They have limits and guards of their own. We looked for a cover from outside, with somebody else's money
behind it, and found none for vaults on Stellar.

**[Open the site](https://ratchet-gilt.vercel.app)** and cut the rope, or go straight to
[the robbery on testnet](https://ratchet-gilt.vercel.app/#/demo). No wallet needed.

Think of a lift. The car is the vault's number, and the only thing holding it is a rope: trust in the vault. In
1854 [Elisha Otis](https://www.asme.org/topics-resources/content/elisha-graves-otis) stood on a lift in New York
and had the rope cut. A spring caught the toothed rails and the platform dropped a few inches. Ratchet is that spring.

<p>
  <img src="docs/img/home.jpg" width="49%" alt="Home: a lift car with 1.00 on it hangs on one yellow rope, and the words say: Cut the rope">
  <img src="docs/img/demo.jpg" width="49%" alt="The demo after a robbery: the first saver has 475.60 at the bottom of the shaft, the second has 975.60, held by a white spring">
</p>

## Who it is for

**A small shop** keeps 10,000 USDC of spare cash in a vault like sentUSDC, because it earns there. The owner has no
time to follow what the curator lends to. At 2% a year a cover costs about 200 USDC, taken from the shares. Say the
vault then loses 41%. Without a cover 5,900 are left. With one it is 9,900, less the fee: the contract sends the other
4,000, and there is no form to fill in.

**Somebody who knows that vault well** locks 5,000 USDC behind the shop and earns those 200, which is 4% a year. In the
bad case above, 4,000 of the 5,000 are gone, so this is only for people who have read what the vault does.

**Somebody who already has a deposit** in another vault on the same coin can lock its shares instead of coins. They go on
earning there, and the fee comes on top.

**A wallet or an app** that offers vaults can put "with a cover" beside "deposit". The coins go in and the shares are covered
in one call with one signature, and you need nobody's permission. **[For wallets](docs/for-wallets.md)** has the call, what the
saver signs, and [a script that runs](examples/deposit-with-a-cover.mjs).

These are the people we built it for, not customers we have. Ratchet runs on testnet with play money.

## A robbery that already happened

These are from one run of the demo on testnet, on December 24, 2026, with the same contract code as now. Two savers had 1,000 XLM each in the same vault.

1. [A thief takes 1,048.80 of the 2,000 XLM](https://stellar.expert/explorer/testnet/tx/87ea4f2e9cd16b0b2c0589d40bf3eccb41689f4384a464f2be5835e1dc00c82a)
   through a hole left in our demo vault on purpose. Every share is worth 0.4756 now.
2. [Ratchet reads the new number](https://stellar.expert/explorer/testnet/tx/b80690474abd3a8559a9c8f5a3df0251ae635b80185a265880a43e443812ea2b). Here the
   thief's own wallet asked it to. It doesn't matter who asks.
3. [The covered saver is sent 500 XLM](https://stellar.expert/explorer/testnet/tx/da3ef1333843ed369694f7cb90fe15fd7f8898b056d22377859293f4b24d725a). It comes
   from the backer's locked money. In the demo the backer's own wallet asks for the payment, but anyone's would do:
   the backer can't refuse. The network fee was 0.0033 XLM.

In [another run](https://stellar.expert/explorer/testnet/tx/b86a86f83fee05669e2162db0abbc3bb59624e16a710d0e89aa7f4a777230598) the vault lost 30%, and the bot did
the rest: it started the cover, saw the fall and sent the saver 290 XLM.

In a third, shares of another vault stood behind the saver. They [came as the payment](https://stellar.expert/explorer/testnet/tx/4f03c9ad34743ce23553ed9a32dc4efabe783b6133698dde133e8bc06c31cee2)
and were [turned into 500 XLM](https://stellar.expert/explorer/testnet/tx/5fd4c4ca7e3df911aa99c624da775e082cc1e89ef4c076666591393085d85667) five seconds later.

## How it works

1. **A backer** picks one vault, locks money behind it and names a yearly fee, say 2%. The money is coins, or shares of
   another vault that go on earning.
2. **A saver** puts coins into the vault, covered, with one signature, or hands over shares they already have. The shares keep earning. Half of what they are worth is set aside from the
   backer's money. Nothing is paid upfront: the fee is taken from the shares as time passes.
3. **The wait.** The cover starts 7 days later, and only if the number hasn't slipped. Otherwise people would
   buy one after the robbery and before the vault writes it down.
4. **The number falls.** Anyone calls `report`. If it is still down a day later, `settle` sends the saver the
   difference, from what the backer locked. What came back in the meantime is no longer a loss.
5. **The end.** The saver can take the shares back at any time. The backer gets the fee, and the money no cover
   stands on. If the number recovers after a payment, the backer is repaid first.

**An example with real numbers.** Two savers put in 1,000 each, and a share falls to 0.4756, as in the pool above.
The first has 475.60. The second has 475.60 in shares and 500 in coins, together 975.60. The first percent of a
fall is not covered, and a cover pays at most half of the deposit.

**For the backer** each locked coin covers two coins of deposits, so 2% on a deposit is 4% on the money locked. Whether people
will back vaults at such prices is an open question. They set the price themselves.

### Money that earns while it waits

Coins behind a vault earn only the fee. That makes covers dear, because a backer could have put the same coins into a vault. So a
backer may lock the shares of one vault behind another: `pledge` instead of `offer`.

<img src="docs/img/back.jpg" width="70%" alt="Back a vault: a plate of 1,000 XLM, on it yellow plates for 32 in fees and green ones for 50 that the shares go on earning">

- **It pays the backer twice.** At a fee of 2% the shares bring about 3.2% a year on top of what their own vault earns. Coins bring 4%
  and nothing else. The first number is lower because a quarter more has to be locked.
- **There is still no price oracle.** The contract asks the second vault what its shares are worth, the same way it asks the first.
- **A quarter more than needed is locked.** If the shares lose a fifth, the saver is still paid in full. The spare goes back
  to the backer.
- **They count at the lower of two numbers:** their price when the cover began, and now. What they earn is the backer's, and pushing
  their number up gains nobody anything.
- **If they slip before the cover starts,** it doesn't start, and the saver takes the shares back for free.
- **Not just any shares.** A vault can't stand behind itself, both have to run on the same coin, and the list of vaults that may
  stand behind others is set once, when the contract is put up.

### Why the payment comes in parts

Vaults like earnUSDC let their curator write off at most 5% of what is lent out per day. A loss of half would show up
over about two weeks. So Ratchet pays each confirmed step, keeps the cover open past its end while a fall that began
under it goes on, and sells no new covers for a vault more than a percent below its best.

### What is in the contract

| Function | What it does | Signature |
| --- | --- | --- |
| `offer(backer, vault, amount, fee_bps, until)` | Locks coins behind one vault | backer |
| `pledge(backer, vault, bond, shares, fee_bps, until)` | Locks shares of the vault `bond` behind another | backer |
| `take_back(offer, amount)` | Returns what no cover stands on | backer |
| `buy(owner, offer, shares, term)` | Hands shares over to be covered | saver |
| `close(cover)` | Settles, takes the fee, returns the shares | saver |
| `start(cover)` | Starts a cover after the wait | anyone |
| `report(vault)` | Reads the vault's number | anyone |
| `settle(cover)` | Pays a confirmed fall | anyone |
| `release(cover)` | Returns the shares of a cover that ended | anyone |
| `collect(owner, asset)` | Hands over a payment that could not be delivered | anyone |

It works with any vault that has `convert_to_assets` and `query_asset` and whose shares can be transferred. There is no
admin, no upgrade function, no vote and no price oracle.

### One signature in, one out

Putting coins in first and buying the cover second leaves a gap: if the second step fails, the coins are in and nothing covers them.
A small second contract, the [landing](contracts/landing/src/lib.rs), closes it. It keeps nothing between two calls and has no
admin, and covers work the same without it.

| Function | What it does | Signature |
| --- | --- | --- |
| `quote(vault, coins)` | How many shares to ask for | none |
| `enter(saver, vault, offer, coins, shares, term)` | Coins in and covered, or nothing at all. The change comes back | saver |
| `leave(saver, vault, cover, shares, least)` | Ends the cover and turns the shares into coins | saver |

On testnet, in a vault where a share was worth 1.0372 XLM: [500 XLM in, covered](https://stellar.expert/explorer/testnet/tx/fa32e577efe34040f2b27df32739b5411cd7f215ad4fabf99998c5a0e356495e),
and [out again](https://stellar.expert/explorer/testnet/tx/6ec9421c94e5576f83b52a54ec1e6550486eda26a3da1d118e066328e1a73c5f), with one signature each.

<img src="docs/img/covers.jpg" width="70%" alt="Your covers: Put 1000 XLM in the practice vault, covered for 30 days at 2% a year. Under it one button: Put it in, covered">

Every amount the saver signs is fixed. A vault's number moves from one ledger to the next, and a signature under "as many shares as it
comes to" would be out of date when it arrives. This part needs a vault that also answers to `mint`, `preview_mint` and `redeem`, as
[SEP-56](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0056.md) describes.

## Tried on five real vaults

[`mainnet_copy.rs`](contracts/ratchet/tests/mainnet_copy.rs) takes a vault's own code and data from mainnet to
a local copy, covers 10,000 shares, and then lets the vault lose 4.9% of what it has lent out each day for 11 days. Ratchet
saw every step and paid 11 times. Nothing was sent to mainnet.

| Vault | A share, before and after | Paid | The most it could pay |
| --- | --- | --- | --- |
| sentUSDC | 1.0383 to 0.5975 | 4,301.76 USDC | 5,191.69 |
| sentPYUSD | 1.3033 to 0.7499 | 5,399.34 PYUSD | 6,516.34 |
| earnUSDC | 1.0244 to 0.6083 | 4,055.92 USDC | 5,122.02 |
| earnXLM | 1.0086 to 0.6025 | 3,957.36 XLM | 5,042.82 |
| sentXLM | 1.2925 to 0.7437 | 5,354.57 XLM | 6,462.30 |

Buying a cover took 2.7 million instructions and a payment 2.9 million, of the 400 million a transaction may use.

One of them can stand behind another. On copies of both, shares of earnUSDC stood behind 10,000 of sentUSDC, and three quarters of the
coins in sentUSDC were taken. The saver got shares worth 5,192.54 USDC, the most this cover could pay, and redeemed them in earnUSDC
for 5,192.54 USDC. Buying that cover took 3.8 million instructions and the payment 4.7 million.

Stepping in and out through the landing was tried on copies of sentUSDC, sentPYUSD, earnXLM and sentXLM: 10,000 coins went in covered,
the coins in the vault were robbed, the cover paid, and the rest came out, with one signature each way. Entering took 6.6 million instructions
at most and leaving 4.7 million.

We have no connection to the teams behind these vaults, and nothing here says that they are about to lose money.

## What it won't do

- **It only sees what the vault admits.** If a curator keeps a loss quiet, the number stays up and nothing is paid. In
  earnUSDC about 95% of the coins sit in curators' wallets, and the curators report what they are worth.
- **A frozen vault is not a fallen one.** If withdrawals stop and the number stays, nothing is paid.
- **It covers the vault, not the coin.** A dollar coin losing its dollar is another risk.
- **At most half of the deposit,** and not the first percent.
- **Shares behind a cover can fall too.** If they lose more than a fifth, the saver gets less than was promised. The large vaults on
  Stellar have different administrators, but their code is alike, so one bug could hit two of them at once. The page says which
  covers stand on shares, and a saver can choose one that stands on coins.
- **Lending pools have no shares to hand over,** so YieldBlox itself could not be covered this way. It shows what a loss looks
  like. A vault that lends there could be.
- **Somebody has to press.** `report` and `settle` are open to all, and a [small bot](web/keeper) does it, on GitHub
  Actions for our testnet copy. A fall
  counts from the moment somebody shows it to the contract, so one that is first shown after a cover's end is not paid.
- **Testnet only, and not audited.** The rest is in the **[threat model](docs/threat-model.md)**.

## The site

<img src="docs/img/check.jpg" width="70%" alt="Check a vault: sentUSDC pulled down by 45%. 1,000 USDC would be 990.00 with a cover and 550.00 without">

| Page | Network | What you do there |
| --- | --- | --- |
| Home | mainnet, read-only | See the number of the robbed pool, live, and how a cover would have held |
| Check a vault | mainnet, read-only | Pick one of five vaults or paste an address. Pull the car down to see what a fall would cost |
| Demo | testnet | Two savers, one vault. Rob it, and watch one of them get paid. No wallet needed |
| Your covers | testnet | Put coins in the practice vault, covered, with one signature. Rob it, be paid, take it all out with another |
| Back a vault | testnet | Lock coins, or shares that earn, behind a vault for a fee. See what a year would add to the pile. Take back what is free |

On testnet the wait is 10 seconds instead of 7 days and a fall is confirmed in 10 seconds instead of a day, so
that a whole robbery fits into a minute. The pages say so where it matters.

The last two pages work with Varial, xBull, Albedo, Hana and Rabet, and with a test wallet made in the browser. Before a wallet is asked
to sign, the site reads the whole request and stops unless it holds exactly what the page said. Both pages have been run from
start to finish with the test wallet, and *Your covers* also with Varial: in with one signature, robbed, paid, and out with another.
The other four wallets have not been tried yet.

There is no server of ours, no account and no analytics.

## On testnet

| Contract | Address |
| --- | --- |
| Ratchet | [`CBCVXI46CQXNQ64I3EOKXM4QG2WSGRLPQYMWIUF2IQAOPXP6XXY2U5E6`](https://stellar.expert/explorer/testnet/contract/CBCVXI46CQXNQ64I3EOKXM4QG2WSGRLPQYMWIUF2IQAOPXP6XXY2U5E6) |
| Landing | [`CAAL5AHY5QYDMB2KJSJCZQYEZ743IKBQUSTMU6XCRVQQ25WDSGVTXTQH`](https://stellar.expert/explorer/testnet/contract/CAAL5AHY5QYDMB2KJSJCZQYEZ743IKBQUSTMU6XCRVQQ25WDSGVTXTQH) |
| Practice vault | [`CDNVK6CBE7NJFPBNLMAKSIBYFM7MQVO7TKMXLAKCIOF5E2ABMBAEOUJI`](https://stellar.expert/explorer/testnet/contract/CDNVK6CBE7NJFPBNLMAKSIBYFM7MQVO7TKMXLAKCIOF5E2ABMBAEOUJI) |
| Reserve, whose shares may stand behind others | [`CBMAEBBQH7ZZ3Y6X2FUMVWSIEQPPXAQ6CJGZHDWQC6MF5QGLNTSOBXN5`](https://stellar.expert/explorer/testnet/contract/CBMAEBBQH7ZZ3Y6X2FUMVWSIEQPPXAQ6CJGZHDWQC6MF5QGLNTSOBXN5) |

The practice vault, the reserve and the vault the demo puts up for each visitor all run
[our own code](contracts/demo-vault), with a hole in it on purpose. After many robberies the bot fills the practice vault up again
with play money. Addresses and wasm hashes are in
[`deployments/testnet.json`](deployments/testnet.json), and the hash of a local build matches the contract on the ledger
(`npm run test:demo` checks it first).

## How to run

The site, with Node 22.12 or newer. The last command prints the address to open:

```bash
cd web
npm ci
npm run dev
```

Its checks, also in `web/`:

```bash
npm test
npm run test:mainnet
npm run test:demo
```

`npm test` runs 50 tests with no network. Two of them hold what the page says a cover is owed, and how many shares come back, against
what the contract did in 623 cases from a random run, to the last unit. Two more hold the site's calls against the built contract, and are
skipped until you run `stellar contract build` (below). `test:mainnet` reads the real vaults and signs nothing.
`test:demo` goes through the demo, the bot and a payment in shares live on testnet, all at once, with fresh wallets, about a minute and a half.

The contracts, with Rust and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30:

```bash
stellar contract build
cargo test
```

There are 61 tests, each named after what it proves. One plays random savers, backers, thieves and
bad days against the contract and checks after every step that no coin and no share is lost or made. To give it more to do:

```bash
RUNS=300 SEED=7 cargo test -p ratchet whatever
```

The bot, in `web/`. It makes its own testnet wallet on the first run:

```bash
npm run keeper
```

Your own copy on testnet, with a [Stellar CLI identity](https://developers.stellar.org/docs/tools/cli/cookbook/stellar-keys)
that has 8,000 testnet XLM:

```bash
scripts/deploy-testnet.sh <identity>
```

## Repository

```
contracts/ratchet      the contract and its tests
contracts/landing      coins in and covered with one signature, and out with one
contracts/demo-vault   a small share vault with a hole in it, testnet only
web                    the site (React, Vite) and its tests
web/keeper             the bot
scripts                testnet deploy, and the local copy of a mainnet vault
deployments            testnet addresses and wasm hashes
docs                   threat model, and a page for wallets
examples               a deposit with a cover in forty lines
```

## What would come next

Real money needs an audit first. After that: one offer for several vaults, several kinds of shares behind one
cover, and vaults that hold a cover for all their savers at once.

[MIT](LICENSE)
