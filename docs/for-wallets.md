# For wallets and apps

If your app lets people put coins into a vault, it can offer the same thing **with a cover**. It is one contract
call and one signature, and you need nobody's permission.

## Coins in, covered

```js
const shares = await landing.quote({ vault, coins });
const cover = await landing.enter({ saver, vault, offer, coins, shares, term });
```

`enter` takes at most `coins` from the saver, buys exactly `shares`, covers them with the backer's `offer` for `term`
seconds, and sends the change back. The change is about a ten-thousandth. If any of it fails, all of it does: the coins
never go in without the cover.

## Coins out

```js
const got = await landing.leave({ saver, vault, cover, shares, least });
```

`leave` ends the cover, pays a loss that is confirmed, and turns `shares` into coins. The backer's fee grows by the
second, so ask for a little less than the cover holds. What is left over stays in the saver's wallet as shares. If the
vault has no coins at hand, `close` on Ratchet returns the shares instead.

Don't build `leave` in the first seconds after `enter`. The fee is still nothing then, the dry run leaves the backer's account out
of the request, and the network refuses it a moment later. Nothing moves, and the same request works from the next ledger on.

## What the saver signs

Three things, all with fixed amounts, so your wallet can show them as they are:

```
landing.enter(saver, vault, offer, coins, shares, term)
    asset.transfer(saver, landing, coins)
    ratchet.buy(saver, offer, shares, term)
        vault.transfer(saver, ratchet, shares)
```

The amounts are fixed on purpose. A vault's number moves from one ledger to the next, and a signature under "as many
shares as it comes to" would be out of date when it arrives. If the number rises by more than a ten-thousandth between the quote and the
ledger, `enter` stops with error 22 and nothing moves. Quote again.

A vault's own code runs while the request is built, and a rogue one could add calls to it. Compare the request with the
four lines above before you show it. The site does this in [`guard.ts`](../web/src/lib/guard.ts).

## Which offer

`counts` on Ratchet says how many offers there are, and `get_offer` returns one. Take one with the right `vault`, an `until`
after the end of the cover, and enough `free`: half of the deposit in coins. If `bond` is not `asset`, the backer
locked shares of another vault, and they need to be worth 62.5% of the deposit.

## What to tell people

- A cover pays half of the deposit at most, and not the first percent of a fall.
- It starts 7 days after it is bought.
- It sees only what the vault itself admits.

## Try it

[`examples/deposit-with-a-cover.mjs`](../examples/deposit-with-a-cover.mjs) does all of it on testnet with a new account, in about half a minute:

```bash
cd web
npm ci
node ../examples/deposit-with-a-cover.mjs
```

It needs a vault that answers to `mint`, `preview_mint`, `redeem` and `convert_to_assets`
([SEP-56](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0056.md)). Four real ones do, on a
[local copy of mainnet](../contracts/ratchet/tests/mainnet_copy.rs). The contract is
[`contracts/landing`](../contracts/landing/src/lib.rs). It keeps nothing between two calls and has no admin.

Testnet only, and not audited.
