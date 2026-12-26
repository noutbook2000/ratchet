# Threat model

What could go wrong with Ratchet, what stops it, what is left over, and where it is tested. This covers the
contract in [`contracts/ratchet`](../contracts/ratchet/src/lib.rs), the [landing](../contracts/landing/src/lib.rs) and the site, on testnet. Nothing here has been
audited, and nothing here has held real money.

## What Ratchet holds and who may touch it

The contract holds backers' coins or shares, and savers' shares. It has no admin and no upgrade function, so there is nobody to
bribe, hack or ask for a favour. The waits are set when the contract is put up and never change.

- What stands behind a running cover goes to that cover's saver, or back to the offer when the cover ends. Nowhere else.
- Shares go back to their owner, less the backer's fee and what the backer is owed after a recovery.
- What no cover stands on goes back to the backer who put it there.

`whatever_happens_nothing_is_lost_or_made` plays random savers, backers, falls, recoveries, frozen and silent vaults against
the contract, with coins and with shares behind the covers, and checks after every step that its balances equal what it owes, vault by vault.

## The one thing it trusts

Ratchet believes the vault. `convert_to_assets` is the vault's own word for what a share is worth, and the whole
contract rests on that number being honest when it falls and hard to push within one transaction. This has consequences no
code here can remove:

- **A loss the vault hides is not paid.** In several vaults the coins sit in curators' wallets, and the curator reports what
  they are worth.
- **A vault that goes silent is not paid for.** No answer is no number. The shares and the backer's money come free after the
  cover's end.
- **A curator can fake a fall.** They could book a loss that didn't happen, collect on covers they hold themselves, and book
  the money back later. The confirming day, and the 5% daily limit that some vaults have, make it slow and visible, not impossible.
  This is the backer's risk, and the reason to back only vaults whose curators you would trust with a deposit.
- **A thief can hold a cover.** Somebody who knows a hole can deposit, cover the shares, wait out the 7 days, rob the vault, their
  own deposit included, and be paid up to half of that deposit on top. The coins locked behind that vault are the most this
  can cost.

- **The same goes for a vault whose shares stand behind a cover.** Its number is believed too, and here a false one would hurt the
  saver. That is why a backer can't name just any: the list is set when the contract is put up, and nobody can add to it.

A backer names the vault, so a fake vault hurts only the backer who chose it. Each offer's money stands apart:
`the_loss_of_one_vault_never_touches_money_behind_another`.

## Threats

| Threat | What stops it | What is left over | Tested by |
| --- | --- | --- | --- |
| **Buying after the robbery,** before the vault writes it down | A cover starts 7 days after it is bought, and never if the number has slipped by then | A loss kept quiet for longer than 7 days, known to the buyer | `a_cover_bought_between_the_hack_and_the_slip_never_starts`, `no_cover_is_sold_once_the_number_has_slipped` |
| **The backer runs** when news breaks | Money behind a cover is locked until the cover ends | None known | `a_backer_cannot_run_once_the_money_is_behind_a_cover` |
| **A number pushed down for a moment** with a flash loan or a large trade | A fall has to last a day, and the best number shown in that day counts, not the worst | Somebody has to show the better number during that day. The bot does; a backer should run one too | `a_dip_that_comes_back_within_the_day_pays_nothing`, `the_best_price_of_the_day_counts_not_the_worst` |
| **A number pushed up for a moment** | A cover's floor comes from the number at its start, and the peak is used only to notice a slip | A false peak blocks new covers for that vault for about a month. A cover bought and started at a false high would have too high a floor, so vaults whose number can be moved inside a transaction should not be backed | `a_vault_that_settled_lower_can_be_covered_again` |
| **A loss booked in small steps,** or dragged past the end of the cover | Each confirmed step is paid. A fall that began under a cover keeps the cover open past its end | If a second fall begins after the end, settle the first one before it. The bot does | `a_loss_booked_five_percent_a_day_is_paid_in_parts_to_the_same_sum`, `a_slip_that_began_under_the_cover_is_paid_after_its_end_too` |
| **Paid twice:** once by Ratchet, once when the vault recovers | What the number regains after a payment goes to the backer first, up to what they paid | A saver who takes the shares back before the recovery keeps both | `a_backer_gets_back_first_what_the_price_regains_after_a_payment` |
| **The shares behind a cover fall too,** alone or together with the vault | A quarter more than needed is locked, so a fall of a fifth still pays in full. Shares that slipped before the start never start a cover | After a fall of more than a fifth the saver gets what is there, which is less. Vaults with alike code or the same curator can fall together. A saver can choose a cover that stands on coins | `a_bond_that_fell_a_fifth_still_pays_in_full`, `a_bond_that_fell_by_half_goes_whole_and_pays_what_it_is_worth`, `a_bond_that_slipped_or_went_silent_while_the_cover_waited_lets_the_saver_go_for_free`, `a_bond_that_settled_too_low_while_the_cover_waited_does_not_start_it` |
| **The number of those shares pushed up** to lock or hand over fewer of them | They count at the lowest of three numbers: at the purchase, at the start and at the payment. If the number falls back during the wait, the cover never starts | A number held up for the whole wait would pass. Vaults whose number can be moved do not belong on the list | `a_bond_whose_number_was_pushed_up_for_the_purchase_never_starts_a_cover`, `pushing_the_bonds_number_up_before_a_payment_saves_the_backer_nothing` |
| **A vault standing behind itself,** or behind a vault on another coin | The contract refuses both, and any vault that is not on its list | None known | `only_listed_shares_on_the_same_coin_can_stand_behind_a_vault` |
| **The shares behind a cover freeze or their vault falls silent** when they are needed | A silent vault counts at the last number it showed. Frozen shares are written down for `collect` | The last number may be too high, and frozen shares are of use only once they move again | `a_bond_that_went_silent_pays_at_the_last_number_it_showed`, `a_frozen_bond_is_written_down_and_collected_later` |
| **The same shares covered twice** | Covered shares sit in the contract | None known | `covered_shares_cannot_be_covered_twice` |
| **Betting on somebody else's loss** | Only real shares can be covered, for at most half of what they are worth | None known | `buying_signs_for_the_shares_and_nothing_else` |
| **Locking a backer's money for nothing** by buying covers and never starting them | The fee runs from the purchase. Anyone may start a cover | A cover that never started because the number slipped costs nothing | `locking_a_backers_money_without_starting_is_not_free` |
| **The vault freezes its shares** | Payments are in coins and go out all the same. The fee waits | The shares can't move until the vault lets them | `a_vault_that_froze_its_shares_does_not_stop_the_payment` |
| **The vault stops answering** | The saver can close as long as the shares themselves can move. Once the cover is over and nothing has changed for 30 days, anyone can free the backer's money | Nothing is paid for silence | `a_vault_that_stops_answering_does_not_keep_the_shares`, `a_vault_that_goes_silent_in_a_slip_does_not_keep_the_backers_money` |
| **The saver can't receive the coin,** for lack of a trustline | The payment is written down and waits for `collect` | None known | `a_payment_nobody_can_receive_waits_and_holds_nothing_up` |
| **Nobody presses** | `report`, `settle`, `start` and `release` are open to anyone, and [the bot](../web/keeper) calls them | A fall counts from the first `report`. If nobody shows it before the cover ends, it is not paid | `only_a_cover_that_ran_out_can_be_released_by_others` |
| **A coin that lies about transfers,** or keeps a part of each | Nothing. The backer chooses the vault and with it the coin | Offers in such a coin can come up short, and they share the contract's balance of that coin | |
| **Coins go in and the cover fails,** so they lie in the vault bare | Through the landing both happen in one transaction or neither does | Who deposits and covers in two steps has this gap | `when_the_cover_cannot_be_had_the_coins_stay_where_they_are` |
| **The number moves between the signature and the ledger** | The saver signs fixed amounts: the shares they get and the most coins they give, or the least they take out | If the number rises by more than a ten-thousandth in between, nothing happens and they ask again | `a_number_that_rises_while_the_saver_reads_does_not_spoil_the_signature`, `who_would_get_less_than_they_asked_for_stays_covered` |
| **A vault takes more from the landing than it said** | The landing approves one transfer of one amount. It holds nothing between two calls, and coins left there by mistake are never handed out as change | Coins sent straight to the landing's address are lost | `a_vault_can_take_what_it_said_and_not_a_unit_more`, `coins_that_lie_here_by_mistake_are_nobodys_change` |
| **Somebody steps in or out for another** | Both need the saver's signature, and Ratchet asks for it again | None known | `nobody_can_step_in_or_out_for_somebody_else` |
| **Leaving during a fall that is not confirmed yet** gives up the payment | The page offers only the shares then, and says "without the payment" | Another app may not say so | |
| **The site or the wallet asks for something else** | The site reads the request before the wallet sees it, and again when it comes back: one call, these amounts, these addresses, a small network fee | A site other than this one may skip the check. Read what your wallet shows | `guard.test.ts` |

## Found on testnet

- **Two offers or two covers in the same ledger** want the same number, and the second transaction fails. Nothing moves and only the
  network fee is spent. The site says so, and tries again by itself for its test wallet.
- **In and out again within seconds.** The backer's fee was nothing when the request was built and a few units when it arrived, so the
  network refused it. Nothing moved. The site now waits until there is a fee before it asks for a signature.
- **The bot and a visitor press at the same time.** The second one finds the work done. No step pays or starts twice.

## Checked against itself

The tests were tested. In the first version 30 mistakes were planted in the contract, one at a time, such as a wrong comparison, a missing signature or a payment
handed out twice. 29 were caught. The last one removes a check that can't decide anything, because a cover can't start during a slip.
The line stays, with a comment, because it says what is meant.

When shares as a bond came, 25 more were planted in that part: a missing spare, a price taken from the wrong moment, a check of the list
left out. All 25 were caught.

In the landing it was 20: a missing signature, change that isn't given back, an approval for more than the shares cost. 19 were caught. The last
one refused a saver who gives exactly what the shares cost, and `who_gives_exactly_what_the_shares_cost_gets_no_change` was written for it.

What the page says a cover is owed, and how many shares come back when it ends, is computed in the browser. Tests hold that arithmetic
against 623 cases written down by the contract's own random run.

## Not done

- No audit.
- Of the five wallets only Varial has been tried, on *Your covers*. The rest was run with the test wallet made in the browser.
- No legal advice was taken on what a cover like this is called where you live.
