extern crate std;
use super::*;
use demo_vault::{DemoVault, DemoVaultClient};
use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, IssuerFlags, Ledger},
    token::StellarAssetClient,
    MuxedAddress,
};

const COIN: i128 = 10_000_000;
const HOUR: u64 = 3_600;
const DAY: u64 = 24 * HOUR;
const WAIT: u64 = 7 * DAY;
const T0: u64 = 1_800_000_000;

/// A vault whose number a test can set, and break.
#[contract]
struct TestVault;
#[contracttype]
enum V {
    Asset,
    Price,
    Broken,
    Frozen,
    Shares(Address),
}
#[contractimpl]
impl TestVault {
    pub fn __constructor(e: Env, asset: Address) {
        e.storage().instance().set(&V::Asset, &asset);
        e.storage().instance().set(&V::Price, &UNIT);
    }
    pub fn set(e: Env, price: i128) {
        e.storage().instance().set(&V::Price, &price);
    }
    pub fn break_down(e: Env, broken: bool) {
        e.storage().instance().set(&V::Broken, &broken);
    }
    pub fn freeze(e: Env, frozen: bool) {
        e.storage().instance().set(&V::Frozen, &frozen);
    }
    pub fn mint(e: Env, to: Address, shares: i128) {
        e.storage().persistent().set(&V::Shares(to), &shares);
    }
    pub fn query_asset(e: Env) -> Address {
        e.storage().instance().get(&V::Asset).unwrap()
    }
    pub fn convert_to_assets(e: Env, shares: i128) -> i128 {
        assert!(!e.storage().instance().get(&V::Broken).unwrap_or(false));
        shares * e.storage().instance().get::<_, i128>(&V::Price).unwrap() / UNIT
    }
    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&V::Shares(id)).unwrap_or(0)
    }
    pub fn transfer(e: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        let to = to.address();
        let had = Self::balance(e.clone(), from.clone());
        assert!(amount >= 0 && amount <= had);
        assert!(!e.storage().instance().get(&V::Frozen).unwrap_or(false));
        e.storage().persistent().set(&V::Shares(from), &(had - amount));
        let has = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&V::Shares(to), &(has + amount));
    }
}

struct World<'a> {
    e: Env,
    r: RatchetClient<'a>,
    vault: TestVaultClient<'a>,
    /// Another vault on the same coin, whose shares count as a bond.
    reserve: TestVaultClient<'a>,
    coin: TokenClient<'a>,
    backer: Address,
    saver: Address,
}

/// A backer with 10,000 coins and as many shares of the other vault, a saver with 1,000 shares worth one coin each.
fn world<'a>() -> World<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let sac = e.register_stellar_asset_contract_v2(Address::generate(&e));
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let asset = sac.address();
    let vault = TestVaultClient::new(&e, &e.register(TestVault, (asset.clone(),)));
    let reserve = TestVaultClient::new(&e, &e.register(TestVault, (asset.clone(),)));
    let (backer, saver) = (Address::generate(&e), Address::generate(&e));
    StellarAssetClient::new(&e, &asset).mint(&backer, &(10_000 * COIN));
    reserve.mint(&backer, &(10_000 * COIN));
    vault.mint(&saver, &(1_000 * COIN));
    // A vault can be listed and still not answer for itself.
    let bonds = vec![&e, reserve.address.clone(), vault.address.clone()];
    let rules = Rules { wait: WAIT, confirm: DAY, tail: 30 * DAY, bonds };
    World { r: RatchetClient::new(&e, &e.register(Ratchet, (rules,))), reserve, coin: TokenClient::new(&e, &asset), vault, backer, saver, e }
}

impl World<'_> {
    fn wait(&self, s: u64) {
        self.e.ledger().set_timestamp(self.e.ledger().timestamp() + s);
    }
    fn price(&self, millionths: i128) {
        self.vault.set(&(millionths * UNIT / 1_000_000));
    }
    fn offer(&self, coins: i128) -> u64 {
        self.r.offer(&self.backer, &self.vault.address, &(coins * COIN), &200, &(T0 + 400 * DAY))
    }
    fn reserve_price(&self, millionths: i128) {
        self.reserve.set(&(millionths * UNIT / 1_000_000));
    }
    fn pledge(&self, shares: i128) -> u64 {
        let end = T0 + 400 * DAY;
        self.r.pledge(&self.backer, &self.vault.address, &self.reserve.address, &(shares * COIN), &200, &end)
    }
    /// The same as `covered`, with shares of the other vault behind it.
    fn covered_by_shares(&self, term: u64) -> (u64, u64) {
        let o = self.pledge(1_000);
        let c = self.buy(o, term);
        self.wait(WAIT);
        self.r.start(&c);
        (o, c)
    }
    fn buy(&self, offer: u64, term: u64) -> u64 {
        self.r.buy(&self.saver, &offer, &(1_000 * COIN), &term)
    }
    /// An offer of 1,000 coins and a cover of 1,000 shares that has just started.
    fn covered(&self, term: u64) -> (u64, u64) {
        let o = self.offer(1_000);
        let c = self.buy(o, term);
        self.wait(WAIT);
        self.r.start(&c);
        (o, c)
    }
    /// Shows the contract the number, and again a day later.
    fn confirm(&self) {
        self.r.report(&self.vault.address);
        self.wait(DAY);
        self.r.report(&self.vault.address);
    }
    fn coins(&self, who: &Address) -> i128 {
        self.coin.balance(who)
    }
}
fn no<T: std::fmt::Debug, U: std::fmt::Debug>(
    r: Result<Result<T, U>, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>,
    want: Error,
) {
    assert_eq!(r.err().expect("should have been refused").unwrap(), soroban_sdk::Error::from_contract_error(want as u32));
}

// ───────────── what it is for ─────────────

#[test]
fn the_loss_of_the_yieldblox_day_is_paid_up_to_the_limit() {
    let w = world();
    let (o, c) = w.covered(90 * DAY);
    w.price(475_626); // what one XLM in the YieldBlox pool was left with
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    assert_eq!(w.coins(&w.saver), 500 * COIN);
    assert_eq!(w.r.settle(&c), 0); // once
    let offer = w.r.get_offer(&o);
    assert_eq!((offer.free, offer.locked), (500 * COIN, 0));
    // The shares were never gone.
    w.r.close(&c);
    assert!(w.vault.balance(&w.saver) > 998 * COIN);
}

#[test]
fn a_loss_within_the_limit_is_paid_down_to_the_first_percent() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.price(800_000);
    w.confirm();
    let paid = w.r.settle(&c);
    let shares = w.r.get_cover(&c).shares; // a little went to the fee
    assert_eq!(paid, shares * 19 / 100);
}

#[test]
fn the_first_percent_is_the_savers_own() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.price(990_000);
    w.confirm();
    assert_eq!(w.r.settle(&c), 0);
    assert!(!w.r.watching(&w.vault.address).unwrap().slipping);
}

#[test]
fn a_loss_booked_five_percent_a_day_is_paid_in_parts_to_the_same_sum() {
    // The large vaults on Stellar can't book more than 5% of what is out in a day.
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    let (mut price, mut paid, mut parts) = (1_000_000_i128, 0, 0);
    while price > 600_000 {
        price = (price * 95 / 100).max(600_000);
        w.price(price);
        w.r.report(&w.vault.address);
        w.wait(DAY);
        w.r.report(&w.vault.address);
        let p = w.r.settle(&c);
        parts += (p > 0) as i32;
        paid += p;
    }
    let shares = w.r.get_cover(&c).shares;
    assert!(parts > 8);
    assert!((paid - shares * 39 / 100).abs() < COIN, "{paid}"); // 0.99 down to 0.60
}

// ───────────── what is not a loss ─────────────

#[test]
fn a_dip_that_comes_back_within_the_day_pays_nothing() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.price(700_000);
    w.r.report(&w.vault.address);
    w.wait(DAY / 2);
    w.price(1_000_000);
    w.r.report(&w.vault.address);
    w.wait(DAY);
    w.price(700_000); // a second dip starts a clock of its own
    assert_eq!(w.r.settle(&c), 0);
    w.wait(DAY / 2);
    assert_eq!(w.r.settle(&c), 0);
}

#[test]
fn the_best_price_of_the_day_counts_not_the_worst() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.price(500_000);
    w.r.report(&w.vault.address);
    w.wait(DAY / 2);
    w.price(900_000);
    w.r.report(&w.vault.address);
    w.wait(DAY / 2);
    w.price(500_000);
    let paid = w.r.settle(&c);
    assert_eq!(paid, w.r.get_cover(&c).shares * 9 / 100); // down to 0.90
}

#[test]
fn a_price_that_recovered_before_the_payment_is_not_paid() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.price(600_000);
    w.confirm();
    w.price(1_000_000);
    assert_eq!(w.r.settle(&c), 0);
}

// ───────────── who tries to be clever ─────────────

#[test]
fn no_cover_is_sold_once_the_number_has_slipped() {
    let w = world();
    let o = w.offer(1_000);
    w.price(950_000); // the first five percent of a larger loss
    no(w.r.try_buy(&w.saver, &o, &(1_000 * COIN), &(90 * DAY)), Error::Slipped);
}

#[test]
fn a_cover_bought_between_the_hack_and_the_slip_never_starts() {
    let w = world();
    let o = w.offer(1_000);
    let c = w.buy(o, 90 * DAY); // the news is out, the number has yet to move
    w.wait(2 * HOUR);
    w.price(475_626);
    w.wait(WAIT);
    no(w.r.try_start(&c), Error::Slipped);
    assert_eq!(w.r.settle(&c), 0);
    // Anyone can send the shares home. It cost nothing, and the backer's money is free again.
    w.r.release(&c);
    assert_eq!(w.vault.balance(&w.saver), 1_000 * COIN);
    assert_eq!(w.coins(&w.saver), 0);
    assert_eq!(w.r.get_offer(&o).free, 1_000 * COIN);
}

#[test]
fn a_cover_starts_only_after_the_waiting_time() {
    let w = world();
    let o = w.offer(1_000);
    let c = w.buy(o, 90 * DAY);
    w.wait(WAIT - 1);
    no(w.r.try_start(&c), Error::TooEarly);
    w.wait(1);
    w.r.start(&c);
    no(w.r.try_start(&c), Error::AlreadyStarted);
}

#[test]
fn a_backer_cannot_run_once_the_money_is_behind_a_cover() {
    let w = world();
    let (o, c) = w.covered(90 * DAY);
    w.price(700_000);
    no(w.r.try_take_back(&o, &(501 * COIN)), Error::NotEnough);
    w.r.take_back(&o, &(500 * COIN));
    no(w.r.try_take_back(&o, &1), Error::NotEnough);
    w.confirm();
    assert!(w.r.settle(&c) > 280 * COIN);
}

#[test]
fn locking_a_backers_money_without_starting_is_not_free() {
    let w = world();
    let o = w.offer(1_000);
    let c = w.buy(o, 90 * DAY);
    w.wait(WAIT);
    w.r.close(&c);
    assert_eq!(w.vault.balance(&w.backer), 1_000 * COIN * 200 * WAIT as i128 / (10_000 * 31_536_000));
}

#[test]
fn a_backer_gets_back_first_what_the_price_regains_after_a_payment() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.price(700_000);
    w.confirm();
    let paid = w.r.settle(&c);
    let before = w.vault.balance(&w.backer);
    w.price(1_000_000); // the number was wrong after all
    w.r.close(&c);
    let back = w.vault.balance(&w.backer) - before;
    assert!((back - paid).abs() < COIN / 10, "{back} {paid}"); // a share is worth a coin again
    let saver = w.vault.balance(&w.saver) + w.coins(&w.saver);
    assert!(saver <= 1_000 * COIN);
}

#[test]
fn what_the_price_regains_below_the_limit_is_the_savers() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.price(300_000); // 0.69 lost under the floor, 0.50 paid
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    let fees = w.vault.balance(&w.backer);
    w.price(450_000);
    w.r.close(&c);
    assert_eq!(w.vault.balance(&w.backer), fees);
}

// ───────────── time ─────────────

#[test]
fn a_slip_that_began_under_the_cover_is_paid_after_its_end_too() {
    let w = world();
    let (_, c) = w.covered(30 * DAY);
    w.wait(30 * DAY - HOUR);
    w.price(950_000);
    w.r.report(&w.vault.address);
    w.wait(DAY); // the end has passed
    no(w.r.try_release(&c), Error::StillRunning);
    assert!(w.r.settle(&c) > 39 * COIN);
    w.price(700_000);
    w.confirm();
    assert!(w.r.settle(&c) > 240 * COIN);
    // Nothing new for thirty days: the slip is over, and the shares go home.
    w.wait(31 * DAY);
    w.r.release(&c);
    assert!(w.vault.balance(&w.saver) > 990 * COIN);
}

#[test]
fn a_slip_that_began_after_the_end_is_not_paid() {
    let w = world();
    let (_, c) = w.covered(30 * DAY);
    w.wait(30 * DAY);
    w.price(700_000);
    w.confirm();
    assert_eq!(w.r.settle(&c), 0);
    w.r.release(&c);
}

#[test]
fn only_a_cover_that_ran_out_can_be_released_by_others() {
    let w = world();
    let (_, c) = w.covered(30 * DAY);
    no(w.r.try_release(&c), Error::StillRunning);
    w.wait(30 * DAY);
    w.r.release(&c);
    assert!(w.vault.balance(&w.saver) > 990 * COIN);
    no(w.r.try_get_cover(&c), Error::NotFound);
}

#[test]
fn a_vault_that_settled_lower_can_be_covered_again() {
    let w = world();
    let o = w.offer(1_000);
    w.price(475_626);
    w.confirm();
    no(w.r.try_buy(&w.saver, &o, &(1_000 * COIN), &(90 * DAY)), Error::Slipped);
    w.wait(31 * DAY);
    w.r.buy(&w.saver, &o, &(1_000 * COIN), &(90 * DAY));
}

#[test]
fn the_fee_is_a_share_of_the_shares_and_stops_at_the_end() {
    let w = world();
    let (_, c) = w.covered(100 * DAY);
    w.wait(300 * DAY);
    w.r.release(&c);
    let fee = 1_000 * COIN * 200 * 107 / (10_000 * 365); // 100 days and the 7 it waited
    assert!((w.vault.balance(&w.backer) - fee).abs() <= 1);
    assert_eq!(w.vault.balance(&w.saver) + w.vault.balance(&w.backer), 1_000 * COIN);
}

#[test]
fn no_fee_is_due_once_the_limit_is_spent() {
    let w = world();
    let (_, c) = w.covered(100 * DAY);
    w.price(100_000);
    w.confirm();
    w.r.settle(&c);
    let had = w.vault.balance(&w.backer);
    w.wait(90 * DAY);
    w.r.close(&c);
    assert_eq!(w.vault.balance(&w.backer), had);
}

// ───────────── trouble ─────────────

#[test]
fn a_vault_that_stops_answering_does_not_keep_the_shares() {
    let w = world();
    let (o, c) = w.covered(30 * DAY);
    w.vault.break_down(&true);
    assert_eq!(w.r.settle(&c), 0);
    no(w.r.try_report(&w.vault.address), Error::NoAnswer);
    no(w.r.try_buy(&w.saver, &o, &COIN, &DAY), Error::NoAnswer);
    w.r.close(&c);
    assert!(w.vault.balance(&w.saver) > 999 * COIN);
}

#[test]
fn a_vault_that_froze_its_shares_does_not_stop_the_payment() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    w.wait(30 * DAY);
    w.price(475_626);
    w.vault.freeze(&true); // what a vault does right after a hack
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    assert_eq!(w.coins(&w.saver), 500 * COIN);
    assert_eq!(w.vault.balance(&w.backer), 0);
    assert!(w.r.try_close(&c).is_err()); // the shares can't move yet, for anybody
    w.vault.freeze(&false);
    w.r.close(&c);
    assert_eq!(w.vault.balance(&w.saver), 1_000 * COIN);
}

#[test]
fn a_payment_nobody_can_receive_waits_and_holds_nothing_up() {
    let w = world();
    let (o, c) = w.covered(30 * DAY);
    let coin = StellarAssetClient::new(&w.e, &w.coin.address);
    coin.mint(&w.saver, &1);
    coin.set_authorized(&w.saver, &false);
    w.price(700_000);
    w.confirm();
    let paid = w.r.settle(&c);
    assert!(paid > 280 * COIN);
    assert_eq!((w.coins(&w.saver), w.r.due(&w.saver, &w.coin.address)), (1, paid));
    assert!(w.r.try_collect(&w.saver, &w.coin.address).is_err());
    // The backer isn't held up by that.
    w.wait(62 * DAY);
    w.r.release(&c);
    w.r.take_back(&o, &(1_000 * COIN - paid));
    coin.set_authorized(&w.saver, &true);
    assert_eq!(w.r.collect(&w.saver, &w.coin.address), paid);
    assert_eq!(w.r.collect(&w.saver, &w.coin.address), 0);
    assert_eq!(w.coins(&w.saver), paid + 1);
}

#[test]
fn a_vault_that_goes_silent_in_a_slip_does_not_keep_the_backers_money() {
    let w = world();
    let (o, c) = w.covered(30 * DAY);
    w.price(900_000);
    w.r.report(&w.vault.address);
    w.vault.break_down(&true);
    w.wait(30 * DAY);
    no(w.r.try_release(&c), Error::StillRunning);
    w.wait(1);
    w.r.release(&c);
    assert_eq!(w.r.get_offer(&o).free, 1_000 * COIN);
}

#[test]
fn a_vault_worth_nothing_pays_the_whole_limit() {
    let w = world();
    let (_, c) = w.covered(30 * DAY);
    w.price(0);
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    w.r.close(&c); // and dividing by that price doesn't stop the shares either
}

#[test]
fn the_loss_of_one_vault_never_touches_money_behind_another() {
    let w = world();
    let (_, c) = w.covered(90 * DAY);
    let other = TestVaultClient::new(&w.e, &w.e.register(TestVault, (w.coin.address.clone(),)));
    let o2 = w.r.offer(&w.backer, &other.address, &(3_000 * COIN), &100, &(T0 + 400 * DAY));
    w.price(100_000);
    w.confirm();
    w.r.settle(&c);
    assert_eq!(w.r.get_offer(&o2).free, 3_000 * COIN);
    w.r.take_back(&o2, &(3_000 * COIN));
    assert_eq!(w.r.settle(&c), 0);
}

#[test]
fn covered_shares_cannot_be_covered_twice() {
    let w = world();
    let o = w.offer(2_000);
    w.buy(o, 90 * DAY);
    assert!(w.r.try_buy(&w.saver, &o, &(1_000 * COIN), &(90 * DAY)).is_err());
}

#[test]
fn only_the_owner_closes_and_only_the_backer_takes_back() {
    let w = world();
    let (o, c) = w.covered(90 * DAY);
    let signers = |w: &World| w.e.auths().iter().map(|(a, _)| a.clone()).collect::<std::vec::Vec<_>>();
    w.r.take_back(&o, &COIN);
    assert_eq!(signers(&w), [w.backer.clone()]);
    w.r.settle(&c);
    assert!(signers(&w).is_empty());
    w.r.close(&c);
    assert_eq!(signers(&w), [w.saver.clone()]);
}

#[test]
fn buying_signs_for_the_shares_and_nothing_else() {
    let w = world();
    let o = w.offer(1_000);
    w.buy(o, 90 * DAY);
    let auths = w.e.auths();
    let (who, call) = &auths[0];
    assert_eq!((auths.len(), who), (1, &w.saver));
    assert_eq!(call.sub_invocations.len(), 1);
    let AuthorizedFunction::Contract((token, name, _)) = &call.sub_invocations[0].function else { panic!() };
    assert_eq!((token, name), (&w.vault.address, &Symbol::new(&w.e, "transfer")));
}

#[test]
fn nonsense_is_refused() {
    let w = world();
    let v = &w.vault.address;
    let end = T0 + 400 * DAY;
    no(w.r.try_offer(&w.backer, v, &(COIN - 1), &200, &end), Error::BadAmount);
    no(w.r.try_offer(&w.backer, v, &COIN, &0, &end), Error::BadPrice);
    no(w.r.try_offer(&w.backer, v, &COIN, &10_001, &end), Error::BadPrice);
    no(w.r.try_offer(&w.backer, v, &COIN, &200, &T0), Error::BadTerm);
    let o = w.offer(1_000);
    no(w.r.try_buy(&w.saver, &o, &0, &DAY), Error::BadAmount);
    no(w.r.try_buy(&w.saver, &o, &-COIN, &DAY), Error::BadAmount);
    no(w.r.try_buy(&w.saver, &o, &COIN, &0), Error::BadTerm);
    no(w.r.try_buy(&w.saver, &o, &COIN, &(LONGEST + 1)), Error::BadTerm);
    no(w.r.try_buy(&w.saver, &o, &(2_001 * COIN), &DAY), Error::NotEnough);
    no(w.r.try_buy(&w.saver, &9, &COIN, &DAY), Error::NotFound);
    no(w.r.try_take_back(&o, &0), Error::BadAmount);
    no(w.r.try_take_back(&o, &-1), Error::BadAmount);
    // The offer ends before this cover would.
    let short = w.r.offer(&w.backer, v, &(1_000 * COIN), &200, &(T0 + 20 * DAY));
    no(w.r.try_buy(&w.saver, &short, &COIN, &(14 * DAY)), Error::BadTerm);
}

// ───────────── a bond that earns ─────────────

#[test]
fn shares_behind_a_cover_earn_for_the_backer_until_they_are_needed() {
    let w = world();
    let (o, c) = w.covered_by_shares(90 * DAY);
    // Half the deposit, and a quarter of that to spare.
    let offer = w.r.get_offer(&o);
    assert_eq!((offer.free, offer.locked), (375 * COIN, 625 * COIN));
    w.reserve_price(1_050_000);
    w.wait(90 * DAY);
    w.r.release(&c);
    w.r.take_back(&o, &(1_000 * COIN));
    // Every share came back, worth 5% more, and the fee is on top.
    assert_eq!(w.reserve.balance(&w.backer), 10_000 * COIN);
    assert!(w.vault.balance(&w.backer) > 4 * COIN);
}

#[test]
fn a_loss_is_paid_in_the_other_vaults_shares_at_their_price() {
    let w = world();
    let (o, c) = w.covered_by_shares(90 * DAY);
    w.price(475_626);
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    assert_eq!((w.reserve.balance(&w.saver), w.coins(&w.saver)), (500 * COIN, 0));
    // The limit is spent, so what was there to spare is free again.
    let offer = w.r.get_offer(&o);
    assert_eq!((offer.free, offer.locked), (500 * COIN, 0));
    assert_eq!(w.r.get_cover(&c).bond, 0);
}

#[test]
fn a_bond_that_fell_a_fifth_still_pays_in_full() {
    let w = world();
    let (_, c) = w.covered_by_shares(90 * DAY);
    w.reserve_price(800_000);
    w.price(400_000);
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    assert_eq!(w.reserve.balance(&w.saver), 625 * COIN); // worth 500
}

#[test]
fn a_bond_that_fell_by_half_goes_whole_and_pays_what_it_is_worth() {
    let w = world();
    let (o, c) = w.covered_by_shares(90 * DAY);
    w.reserve_price(500_000);
    w.price(400_000);
    w.confirm();
    assert_eq!(w.r.settle(&c), 312 * COIN + COIN / 2);
    assert_eq!(w.reserve.balance(&w.saver), 625 * COIN);
    let (cover, offer) = (w.r.get_cover(&c), w.r.get_offer(&o));
    assert_eq!((cover.limit, cover.bond, offer.locked, offer.free), (0, 0, 0, 375 * COIN));
    assert_eq!(w.r.settle(&c), 0);
}

#[test]
fn a_bond_worth_nothing_goes_to_the_saver_all_the_same() {
    let w = world();
    let (_, c) = w.covered_by_shares(90 * DAY);
    w.reserve_price(0);
    w.price(400_000);
    w.confirm();
    assert_eq!(w.r.settle(&c), 0);
    assert_eq!(w.reserve.balance(&w.saver), 625 * COIN);
    w.r.close(&c);
}

#[test]
fn pushing_the_bonds_number_up_before_a_payment_saves_the_backer_nothing() {
    let w = world();
    let (_, c) = w.covered_by_shares(90 * DAY);
    w.price(700_000);
    w.confirm();
    w.reserve_price(5_000_000);
    let paid = w.r.settle(&c);
    assert!(paid > 280 * COIN);
    assert_eq!(w.reserve.balance(&w.saver), paid);
}

#[test]
fn a_bond_whose_number_was_pushed_up_for_the_purchase_never_starts_a_cover() {
    let w = world();
    let o = w.pledge(1_000);
    w.reserve_price(2_000_000);
    let c = w.buy(o, 90 * DAY);
    w.reserve_price(1_000_000);
    w.wait(WAIT);
    no(w.r.try_start(&c), Error::Slipped);
    w.r.release(&c);
    assert_eq!(w.vault.balance(&w.saver), 1_000 * COIN); // and it cost nothing
}

#[test]
fn a_bond_that_slipped_or_went_silent_while_the_cover_waited_lets_the_saver_go_for_free() {
    for silent in [false, true] {
        let w = world();
        let o = w.pledge(1_000);
        let c = w.buy(o, 90 * DAY);
        no(w.r.try_release(&c), Error::StillRunning);
        w.reserve_price(if silent { 1_000_000 } else { 900_000 });
        w.reserve.break_down(&silent);
        w.wait(WAIT);
        no(w.r.try_start(&c), if silent { Error::NoAnswer } else { Error::Slipped });
        w.r.release(&c);
        assert_eq!(w.vault.balance(&w.saver), 1_000 * COIN);
        assert_eq!(w.r.get_offer(&o).free, 1_000 * COIN);
    }
}

#[test]
fn a_bond_a_little_lower_at_the_start_counts_at_the_lower_price() {
    let w = world();
    let o = w.pledge(1_000);
    let c = w.buy(o, 90 * DAY);
    w.reserve_price(995_000);
    w.wait(WAIT);
    w.r.start(&c);
    assert_eq!(w.r.get_cover(&c).rate, 995 * UNIT / 1_000);
}

#[test]
fn a_bond_that_settled_too_low_while_the_cover_waited_does_not_start_it() {
    let w = world();
    let o = w.pledge(1_000);
    let c = w.buy(o, 90 * DAY);
    w.reserve_price(700_000);
    w.r.report(&w.reserve.address);
    w.wait(DAY);
    w.r.report(&w.reserve.address);
    w.wait(31 * DAY);
    // The slip is over by now, and this number is the one to hold. It is worth less than the limit.
    assert!(!w.r.report(&w.reserve.address).slipping);
    no(w.r.try_start(&c), Error::Slipped);
    w.r.release(&c);
    assert_eq!(w.vault.balance(&w.saver), 1_000 * COIN);
    let offer = w.r.get_offer(&o);
    assert_eq!((offer.free, offer.locked), (1_000 * COIN, 0));
}

#[test]
fn a_bond_that_went_silent_pays_at_the_last_number_it_showed() {
    let w = world();
    let (_, c) = w.covered_by_shares(90 * DAY);
    w.reserve_price(900_000);
    w.r.report(&w.reserve.address);
    w.reserve.break_down(&true);
    w.price(400_000);
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    assert_eq!(w.reserve.balance(&w.saver), units(500 * COIN, 900_000 * UNIT / 1_000_000));
}

#[test]
fn a_frozen_bond_is_written_down_and_collected_later() {
    let w = world();
    let (_, c) = w.covered_by_shares(90 * DAY);
    w.reserve.freeze(&true);
    w.price(400_000);
    w.confirm();
    assert_eq!(w.r.settle(&c), 500 * COIN);
    assert_eq!((w.reserve.balance(&w.saver), w.r.due(&w.saver, &w.reserve.address)), (0, 500 * COIN));
    w.r.close(&c); // the saver's own shares don't wait for that
    w.reserve.freeze(&false);
    assert_eq!(w.r.collect(&w.saver, &w.reserve.address), 500 * COIN);
    assert_eq!(w.reserve.balance(&w.saver), 500 * COIN);
}

#[test]
fn only_listed_shares_on_the_same_coin_can_stand_behind_a_vault() {
    let w = world();
    let end = T0 + 400 * DAY;
    let coin = w.e.register_stellar_asset_contract_v2(Address::generate(&w.e)).address();
    let elsewhere = TestVaultClient::new(&w.e, &w.e.register(TestVault, (coin,)));
    let unlisted = TestVaultClient::new(&w.e, &w.e.register(TestVault, (w.coin.address.clone(),)));
    unlisted.mint(&w.backer, &(100 * COIN));
    let v = &w.vault.address;
    no(w.r.try_pledge(&w.backer, v, v, &COIN, &200, &end), Error::BadBond);
    no(w.r.try_pledge(&w.backer, v, &unlisted.address, &COIN, &200, &end), Error::BadBond);
    no(w.r.try_pledge(&w.backer, &elsewhere.address, &w.reserve.address, &COIN, &200, &end), Error::BadBond);
    let bond = &w.reserve.address;
    no(w.r.try_pledge(&w.backer, v, bond, &0, &200, &end), Error::BadAmount);
    no(w.r.try_pledge(&w.backer, v, bond, &(COIN - 1), &200, &end), Error::BadAmount);
    no(w.r.try_pledge(&w.backer, v, bond, &COIN, &0, &end), Error::BadPrice);
    no(w.r.try_pledge(&w.backer, v, bond, &COIN, &200, &T0), Error::BadTerm);
    // 1,000 shares need 625 behind them, so 600 are not enough.
    let o = w.pledge(600);
    no(w.r.try_buy(&w.saver, &o, &(1_000 * COIN), &(90 * DAY)), Error::NotEnough);
    w.reserve_price(900_000);
    w.r.report(bond);
    no(w.r.try_buy(&w.saver, &o, &(100 * COIN), &(90 * DAY)), Error::Slipped);
}

#[test]
fn a_loss_in_parts_takes_no_more_of_the_bond_than_it_is_worth() {
    let w = world();
    let (o, c) = w.covered_by_shares(90 * DAY);
    let mut paid = 0;
    for (vault, reserve) in [(900_000, 1_000_000), (800_000, 950_000), (700_000, 900_000)] {
        w.price(vault);
        w.reserve_price(reserve);
        w.confirm();
        let had = w.reserve.balance(&w.saver);
        let p = w.r.settle(&c);
        assert_eq!(w.reserve.balance(&w.saver) - had, units(p, reserve * UNIT / 1_000_000));
        paid += p;
    }
    let cover = w.r.get_cover(&c);
    assert_eq!((cover.paid, cover.limit), (paid, 500 * COIN - paid));
    assert_eq!(w.r.get_offer(&o).locked, cover.bond);
    assert_eq!(cover.bond, 625 * COIN - w.reserve.balance(&w.saver));
}

// ───────────── with a vault that works ─────────────

#[test]
fn a_robbed_vault_two_savers_and_one_of_them_is_whole() {
    let w = world();
    let vault = DemoVaultClient::new(&w.e, &w.e.register(DemoVault, (w.coin.address.clone(),)));
    let (ann, bob, thief) = (Address::generate(&w.e), Address::generate(&w.e), Address::generate(&w.e));
    for who in [&ann, &bob] {
        StellarAssetClient::new(&w.e, &w.coin.address).mint(who, &(1_000 * COIN));
        vault.deposit(&(1_000 * COIN), who, who, who);
    }
    let o = w.r.offer(&w.backer, &vault.address, &(1_000 * COIN), &200, &(T0 + 400 * DAY));
    let c = w.r.buy(&bob, &o, &(1_000 * COIN), &(90 * DAY));
    w.wait(WAIT);
    w.r.start(&c);
    vault.rob(&thief, &5_244);
    w.r.report(&vault.address);
    w.wait(DAY);
    assert_eq!(w.r.settle(&c), 500 * COIN);
    w.r.close(&c);
    vault.redeem(&vault.balance(&ann), &ann, &ann, &ann);
    vault.redeem(&vault.balance(&bob), &bob, &bob, &bob);
    assert_eq!(w.coins(&ann), 4_756_000_000);
    assert!((w.coins(&bob) - 9_756_000_000).abs() < COIN, "{}", w.coins(&bob));
}

// ───────────── anything, in any order ─────────────

/// After every step: each coin and each share the contract holds belongs to somebody.
fn balanced(w: &World) {
    let (offers, covers) = w.r.counts();
    // In coins, in shares of the other vault.
    let (mut held, mut locked, mut behind) = ([0; 2], [0; 2], [0; 2]);
    let mut shares = 0;
    for i in 1..=offers {
        let o = w.r.get_offer(&i);
        assert!(o.free >= 0 && o.locked >= 0);
        let kind = (o.bond != o.asset) as usize;
        held[kind] += o.free + o.locked;
        locked[kind] += o.locked;
    }
    for i in 1..=covers {
        if let Ok(Ok(c)) = w.r.try_get_cover(&i) {
            assert!(c.shares >= 0 && c.limit >= 0 && c.bond >= 0);
            assert_eq!(c.limit == 0, c.bond == 0);
            shares += c.shares;
            let o = w.r.get_offer(&c.offer);
            let kind = (o.bond != o.asset) as usize;
            assert!(kind == 1 || c.bond == c.limit);
            behind[kind] += c.bond;
        }
    }
    assert_eq!(locked, behind);
    held[0] += w.r.due(&w.saver, &w.coin.address);
    held[1] += w.r.due(&w.saver, &w.reserve.address);
    assert_eq!([w.coin.balance(&w.r.address), w.reserve.balance(&w.r.address)], held);
    assert_eq!(w.vault.balance(&w.r.address), shares);
}

/// What is known just before `settle` or `close`, for the site's own arithmetic to be held against. Nothing when the
/// vault has moved since it was last seen, or can't hand its shares over.
fn case(w: &World, cover: u64, waiting_too: bool) -> Option<std::string::String> {
    let c = w.r.try_get_cover(&cover).ok()?.ok()?;
    let v = w.r.watching(&w.vault.address)?;
    let frozen = w.e.as_contract(&w.vault.address, || w.e.storage().instance().get(&V::Frozen).unwrap_or(false));
    let o = w.r.get_offer(&c.offer);
    if (c.start == 0 && !waiting_too) || frozen || v.price != w.vault.convert_to_assets(&UNIT) {
        return None;
    }
    // What the bond says now, or said last when it is silent.
    let says = w.reserve.try_convert_to_assets(&UNIT).ok().and_then(|p| p.ok());
    let says = says.unwrap_or_else(|| w.r.watching(&w.reserve.address).unwrap().price);
    let bond = if o.bond == o.asset { "null".into() } else { std::format!("[\"{}\",\"{}\",\"{says}\"]", c.bond, c.rate) };
    Some(std::format!(
        "\"now\":{},\"fee\":{},\"c\":[{:?},{:?},{:?},{:?},{:?},{:?},{:?}],\"w\":[{:?},{:?},{:?},{:?},{:?},{}],\"b\":{bond}",
        w.e.ledger().timestamp(), o.fee_bps,
        std::format!("{}", c.shares), std::format!("{}", c.start), std::format!("{}", c.end),
        std::format!("{}", c.floor), std::format!("{}", c.limit), std::format!("{}", c.fee_from), std::format!("{}", c.paid),
        std::format!("{}", v.price), std::format!("{}", v.began), std::format!("{}", v.confirmed),
        std::format!("{}", v.trying_since), std::format!("{}", v.trying), v.slipping,
    ))
}

#[test]
fn whatever_happens_nothing_is_lost_or_made() {
    let from_env = |name| std::env::var(name).ok().and_then(|r| r.parse().ok());
    let (runs, first_seed) = (from_env("RUNS").unwrap_or(30_u64), from_env("SEED").unwrap_or(1_u64));
    let (mut paid, mut in_shares, mut started, mut cases) = (0, 0, 0, std::vec::Vec::new());
    for seed in first_seed..first_seed + runs {
        let mut x = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
        let mut dice = |n: u64| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x % n
        };
        let w = world();
        w.e.cost_estimate().budget().reset_unlimited();
        w.vault.mint(&w.saver, &(100_000 * COIN));
        // Every run begins with a cover that works. What comes after is up to the dice.
        StellarAssetClient::new(&w.e, &w.coin.address).mint(&w.saver, &1);
        let first = w.r.offer(&w.backer, &w.vault.address, &(5_000 * COIN), &200, &(T0 + 400 * DAY));
        let cover = w.r.buy(&w.saver, &first, &(1_000 * COIN), &(120 * DAY));
        let second = w.pledge(5_000);
        let other = w.r.buy(&w.saver, &second, &(1_000 * COIN), &(120 * DAY));
        w.wait(WAIT);
        w.r.start(&cover);
        w.r.start(&other);
        for _ in 0..70 {
            let (offers, covers) = w.r.counts();
            let (o, c) = (dice(offers + 1) + (offers > 0) as u64, dice(covers + 1) + (covers > 0) as u64);
            match dice(18) {
                14 => w.reserve_price([1_000_000, 1_050_000, 995_000, 800_000, 500_000, 0][dice(6) as usize]),
                15 => {
                    w.reserve.freeze(&(dice(3) == 0));
                    w.reserve.break_down(&(dice(4) == 0));
                    w.r.try_collect(&w.saver, &w.reserve.address).ok();
                }
                16 if offers < 6 => {
                    let shares = dice(2_000) as i128 * COIN + dice(9_999) as i128;
                    let end = T0 + dice(500) * DAY;
                    w.r.try_pledge(&w.backer, &w.vault.address, &w.reserve.address, &shares, &(dice(3_000) as u32), &end).ok();
                }
                0 if offers < 5 => {
                    w.r.try_offer(&w.backer, &w.vault.address, &(dice(2_000) as i128 * COIN), &(dice(3_000) as u32), &(T0 + dice(500) * DAY)).ok();
                }
                1 | 2 => {
                    w.r.try_buy(&w.saver, &o, &(dice(1_500) as i128 * COIN + dice(9_999) as i128), &(dice(120) * DAY)).ok();
                }
                3 | 4 => (1..=covers).for_each(|c| started += w.r.try_start(&c).is_ok() as u64),
                5 => {
                    w.r.try_report(&w.vault.address).ok();
                }
                6 => (1..=covers).for_each(|c| {
                    let had = w.coins(&w.saver);
                    let due = w.r.due(&w.saver, &w.coin.address);
                    let before = case(&w, c, false);
                    let in_hand = || w.reserve.balance(&w.saver) + w.r.due(&w.saver, &w.reserve.address);
                    let (had_shares, was) = (in_hand(), w.r.try_get_cover(&c));
                    let by_shares = was.as_ref().is_ok_and(|c| {
                        let o = w.r.get_offer(&c.as_ref().unwrap().offer);
                        o.bond != o.asset
                    });
                    let settled = w.r.try_settle(&c);
                    if let (Some(b), Ok(Ok(p))) = (&before, &settled) {
                        cases.push(std::format!("{{{b},\"paid\":\"{p}\"}}"));
                    }
                    if let (true, Ok(Ok(p))) = (by_shares, &settled) {
                        // Worth what the contract says they are, to the last unit.
                        let counts = w.r.watching(&w.reserve.address).unwrap().price.min(was.unwrap().unwrap().rate);
                        let extra = value(in_hand() - had_shares, counts) - p;
                        assert!((0..=2).contains(&extra), "{extra}");
                        in_shares += (*p > 0) as u64;
                    } else if let (false, Ok(Ok(p))) = (by_shares, settled) {
                        assert_eq!(w.coins(&w.saver) - had + w.r.due(&w.saver, &w.coin.address) - due, p);
                        paid += (p > 0) as u64;
                    }
                }),
                7 => {
                    let (before, had) = (case(&w, c, true), w.vault.balance(&w.saver));
                    if let (Some(b), Ok(Ok(()))) = (before, w.r.try_close(&c)) {
                        cases.push(std::format!("{{{b},\"left\":\"{}\"}}", w.vault.balance(&w.saver) - had));
                    }
                }
                8 => drop(w.r.try_release(&c)),
                9 => drop(w.r.try_take_back(&o, &(dice(1_500) as i128 * COIN))),
                10 => w.confirm(),
                12 => w.vault.freeze(&(dice(3) == 0)),
                13 => {
                    let open = dice(3) > 0;
                    StellarAssetClient::new(&w.e, &w.coin.address).set_authorized(&w.saver, &open);
                    w.r.try_collect(&w.saver, &w.coin.address).ok();
                }
                11 => {
                    w.price([1_000_000, 1_020_000, 985_000, 950_000, 700_000, 475_626, 0][dice(7) as usize]);
                    if dice(2) == 0 {
                        w.r.try_report(&w.vault.address).ok();
                        w.wait(DAY);
                    }
                }
                _ => w.wait([HOUR, DAY, DAY, WAIT, 31 * DAY][dice(5) as usize]),
            }
            balanced(&w);
        }
    }
    if let Ok(path) = std::env::var("CASES") {
        std::fs::write(path, std::format!("[\n{}\n]\n", cases.join(",\n"))).unwrap();
    }
    assert!(
        paid > runs / 5 && in_shares > runs / 5 && started > runs / 10,
        "{paid} payments in coins, {in_shares} in shares, {started} starts: the dice never got to the point"
    );
}
