extern crate std;
use super::*;
use demo_vault::{DemoVault, DemoVaultClient};
use ratchet::{Ratchet, RatchetClient as FullRatchetClient, Rules};
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    MuxedAddress,
};

const COIN: i128 = 10_000_000;
const DAY: u64 = 86_400;
const T0: u64 = 1_800_000_000;

struct World<'a> {
    e: Env,
    r: FullRatchetClient<'a>,
    vault: DemoVaultClient<'a>,
    landing: LandingClient<'a>,
    coin: TokenClient<'a>,
    backer: Address,
    saver: Address,
}

/// A vault with somebody else's 1,000 coins in it and a price that is not one, a backer with 5,000 coins
/// behind it, and a saver with 2,000 coins and no shares.
fn world<'a>() -> World<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(T0);
    let asset = e.register_stellar_asset_contract_v2(Address::generate(&e)).address();
    let vault = DemoVaultClient::new(&e, &e.register(DemoVault, (asset.clone(),)));
    let rules = Rules { wait: 7 * DAY, confirm: DAY, tail: 30 * DAY, bonds: vec![&e] };
    let r = FullRatchetClient::new(&e, &e.register(Ratchet, (rules,)));
    let landing = LandingClient::new(&e, &e.register(Landing, (r.address.clone(),)));
    let (backer, saver, other) = (Address::generate(&e), Address::generate(&e), Address::generate(&e));
    let mint = StellarAssetClient::new(&e, &asset);
    mint.mint(&backer, &(5_000 * COIN));
    mint.mint(&saver, &(2_000 * COIN));
    mint.mint(&other, &(1_038 * COIN));
    vault.deposit(&(1_000 * COIN), &other, &other, &other);
    TokenClient::new(&e, &asset).transfer(&other, &vault.address, &(37 * COIN + 1));
    World { r, vault, landing, coin: TokenClient::new(&e, &asset), backer, saver, e }
}

impl World<'_> {
    fn wait(&self, s: u64) {
        self.e.ledger().set_timestamp(self.e.ledger().timestamp() + s);
    }
    fn offer(&self) -> u64 {
        self.r.offer(&self.backer, &self.vault.address, &(5_000 * COIN), &200, &(T0 + 400 * DAY))
    }
    fn enter(&self, offer: u64, coins: i128) -> u64 {
        let shares = self.landing.quote(&self.vault.address, &coins);
        self.landing.enter(&self.saver, &self.vault.address, &offer, &coins, &shares, &(90 * DAY))
    }
    /// What this contract holds of anything.
    fn held(&self) -> (i128, i128) {
        (self.coin.balance(&self.landing.address), self.vault.balance(&self.landing.address))
    }
}

/// Runs `call` with nothing approved but this one tree, signed by `who`.
macro_rules! only {
    ($w:expr, $who:expr, $contract:expr, $fn:expr, $args:expr, $sub:expr) => {
        $w.e.mock_auths(&[MockAuth {
            address: $who,
            invoke: &MockAuthInvoke { contract: $contract, fn_name: $fn, args: $args.into_val(&$w.e), sub_invokes: $sub },
        }])
    };
}

#[test]
fn one_signature_puts_coins_in_and_covers_them() {
    let w = world();
    let offer = w.offer();
    let (vault, here, r) = (&w.vault.address, &w.landing.address, &w.r.address);
    let (coins, term) = (1_000 * COIN, 90 * DAY);
    let shares = w.landing.quote(vault, &coins);
    // All the saver signs: their coins go here, and the shares go to Ratchet. Nothing in it can change by itself.
    only!(w, &w.saver, here, "enter", (&w.saver, vault, offer, coins, shares, term), &[
        MockAuthInvoke { contract: &w.coin.address, fn_name: "transfer", args: (&w.saver, here, coins).into_val(&w.e), sub_invokes: &[] },
        MockAuthInvoke {
            contract: r,
            fn_name: "buy",
            args: (&w.saver, offer, shares, term).into_val(&w.e),
            sub_invokes: &[MockAuthInvoke { contract: vault, fn_name: "transfer", args: (&w.saver, r, shares).into_val(&w.e), sub_invokes: &[] }],
        },
    ]);
    let id = w.landing.enter(&w.saver, vault, &offer, &coins, &shares, &term);

    let c = w.r.get_cover(&id);
    assert_eq!((c.owner, c.shares, c.offer, c.term), (w.saver.clone(), shares, offer, term));
    // About a ten-thousandth of the coins was not needed and came back.
    let spent = 2_000 * COIN - w.coin.balance(&w.saver);
    assert!(spent <= coins && spent > coins * 9_998 / 10_000, "{spent}");
    assert_eq!(w.vault.balance(&w.saver), 0);
    assert_eq!(w.held(), (0, 0));
}

#[test]
fn a_cover_bought_here_pays_like_any_other() {
    let w = world();
    let id = w.enter(w.offer(), 1_000 * COIN);
    w.wait(7 * DAY);
    w.r.start(&id);
    let had = w.coin.balance(&w.saver);
    w.vault.rob(&Address::generate(&w.e), &5_244);
    w.r.report(&w.vault.address);
    w.wait(DAY);
    let paid = w.r.settle(&id);
    assert!((paid - 500 * COIN).abs() < COIN / 5, "{paid}");
    assert_eq!(w.coin.balance(&w.saver) - had, paid);
}

#[test]
fn when_the_cover_cannot_be_had_the_coins_stay_where_they_are() {
    let w = world();
    let offer = w.offer();
    let inside = w.vault.total_assets();
    w.vault.rob(&Address::generate(&w.e), &1_000);
    w.r.report(&w.vault.address);
    let shares = w.landing.quote(&w.vault.address, &(1_000 * COIN));
    let no = w.landing.try_enter(&w.saver, &w.vault.address, &offer, &(1_000 * COIN), &shares, &(90 * DAY));
    // Ratchet's own reason comes through.
    assert_eq!(no.err().unwrap().unwrap(), soroban_sdk::Error::from_contract_error(ratchet::Error::Slipped as u32));
    assert_eq!(w.coin.balance(&w.saver), 2_000 * COIN);
    assert_eq!(w.vault.total_assets(), inside - inside / 10);
    assert_eq!(w.vault.balance(&w.saver), 0);
}

#[test]
fn a_number_that_rises_while_the_saver_reads_does_not_spoil_the_signature() {
    let w = world();
    let offer = w.offer();
    let coins = 1_000 * COIN;
    let shares = w.landing.quote(&w.vault.address, &coins);
    let rise = |bps: i128| w.coin.transfer(&w.backer, &w.vault.address, &(w.vault.total_assets() * bps / 100_000));
    StellarAssetClient::new(&w.e, &w.coin.address).mint(&w.backer, &(100 * COIN));
    // A year's 30% comes to less than this in an hour and a half.
    rise(5);
    let enter = || w.landing.try_enter(&w.saver, &w.vault.address, &offer, &coins, &shares, &(90 * DAY));
    let id = enter().unwrap().unwrap();
    assert_eq!(w.r.get_cover(&id).shares, shares);
    // More than that, and the saver gives no more than they said.
    rise(20);
    let had = w.coin.balance(&w.saver);
    assert_eq!(enter().err().unwrap().unwrap(), Error::TooDear.into());
    assert_eq!((w.coin.balance(&w.saver), w.held()), (had, (0, 0)));
}

#[test]
fn who_gives_exactly_what_the_shares_cost_gets_no_change() {
    let w = world();
    let offer = w.offer();
    let shares = 500 * COIN;
    let cost = w.vault.preview_mint(&shares);
    let id = w.landing.enter(&w.saver, &w.vault.address, &offer, &cost, &shares, &(90 * DAY));
    assert_eq!((w.r.get_cover(&id).shares, w.coin.balance(&w.saver)), (shares, 2_000 * COIN - cost));
}

#[test]
fn an_offer_behind_another_vault_is_refused() {
    let w = world();
    let offer = w.offer();
    let other = w.e.register(DemoVault, (w.coin.address.clone(),));
    let no = w.landing.try_enter(&w.saver, &other, &offer, &(100 * COIN), &(90 * COIN), &(90 * DAY));
    assert_eq!(no.err().unwrap().unwrap(), Error::OtherVault.into());
}

#[test]
fn one_signature_takes_the_coins_out() {
    let w = world();
    let id = w.enter(w.offer(), 1_000 * COIN);
    w.wait(7 * DAY);
    w.r.start(&id);
    w.wait(30 * DAY);
    let c = w.r.get_cover(&id);
    // 37 days of 2% a year, and a minute more while the saver signs.
    let shares = c.shares - c.shares * 200 * (37 * DAY as i128 + 60) / (10_000 * 365 * DAY as i128) - 1;
    let least = w.vault.convert_to_assets(&shares);
    let had = w.coin.balance(&w.saver);
    w.wait(20);
    let (vault, here) = (&w.vault.address, &w.landing.address);
    only!(w, &w.saver, here, "leave", (&w.saver, vault, id, shares, least), &[
        MockAuthInvoke { contract: &w.r.address, fn_name: "close", args: (id,).into_val(&w.e), sub_invokes: &[] },
        MockAuthInvoke { contract: vault, fn_name: "redeem", args: (shares, &w.saver, &w.saver, &w.saver).into_val(&w.e), sub_invokes: &[] },
    ]);
    let got = w.landing.leave(&w.saver, vault, &id, &shares, &least);
    assert_eq!(w.coin.balance(&w.saver) - had, got);
    assert!(got >= least && got > 997 * COIN, "{got}");
    assert!(w.r.try_get_cover(&id).is_err());
    // What the seconds did not use up stays with the saver.
    let crumbs = w.vault.balance(&w.saver);
    assert!(crumbs > 0 && crumbs < COIN / 1_000, "{crumbs}");
    assert_eq!(w.held(), (0, 0));
}

#[test]
fn who_leaves_after_a_confirmed_fall_gets_the_payment_too() {
    let w = world();
    let id = w.enter(w.offer(), 1_000 * COIN);
    w.wait(7 * DAY);
    w.r.start(&id);
    w.vault.rob(&Address::generate(&w.e), &5_244);
    w.r.report(&w.vault.address);
    w.wait(DAY);
    let had = w.coin.balance(&w.saver);
    let shares = w.r.get_cover(&id).shares * 9_990 / 10_000;
    let from_vault = w.landing.leave(&w.saver, &w.vault.address, &id, &shares, &0);
    let all = w.coin.balance(&w.saver) - had;
    assert!((all - from_vault - 500 * COIN).abs() < COIN / 5, "{all} {from_vault}");
    assert!(all > 974 * COIN, "{all}");
}

#[test]
fn who_would_get_less_than_they_asked_for_stays_covered() {
    let w = world();
    let id = w.enter(w.offer(), 1_000 * COIN);
    let shares = w.r.get_cover(&id).shares * 9_990 / 10_000;
    let least = w.vault.convert_to_assets(&shares);
    w.vault.rob(&Address::generate(&w.e), &50);
    let no = w.landing.try_leave(&w.saver, &w.vault.address, &id, &shares, &least);
    assert_eq!(no.err().unwrap().unwrap(), Error::TooLittle.into());
    assert_eq!(w.r.get_cover(&id).owner, w.saver);
}

#[test]
fn nobody_can_step_in_or_out_for_somebody_else() {
    let w = world();
    let offer = w.offer();
    let id = w.enter(offer, 1_000 * COIN);
    let thief = Address::generate(&w.e);
    let (vault, here) = (&w.vault.address, &w.landing.address);
    // The thief signs everything they could sign in their own name.
    only!(w, &thief, here, "leave", (&thief, vault, id, COIN, 0_i128), &[
        MockAuthInvoke { contract: &w.r.address, fn_name: "close", args: (id,).into_val(&w.e), sub_invokes: &[] },
        MockAuthInvoke { contract: vault, fn_name: "redeem", args: (COIN, &thief, &thief, &thief).into_val(&w.e), sub_invokes: &[] },
    ]);
    assert!(w.landing.try_leave(&thief, vault, &id, &COIN, &0).is_err());
    w.e.mock_auths(&[]);
    assert!(w.landing.try_leave(&w.saver, vault, &id, &COIN, &0).is_err());
    assert!(w.landing.try_enter(&w.saver, vault, &offer, &(100 * COIN), &(90 * COIN), &(90 * DAY)).is_err());
    assert_eq!(w.r.get_cover(&id).owner, w.saver);
}

#[test]
fn coins_that_lie_here_by_mistake_are_nobodys_change() {
    let w = world();
    w.coin.transfer(&w.backer, &w.landing.address, &(7 * COIN));
    let offer = w.r.offer(&w.backer, &w.vault.address, &(1_000 * COIN), &200, &(T0 + 400 * DAY));
    w.enter(offer, 1_000 * COIN);
    assert!(w.coin.balance(&w.saver) < 1_000 * COIN + COIN);
    assert_eq!(w.held(), (7 * COIN, 0));
}

/// A vault that takes `extra` more for its shares than it said.
#[contract]
struct Greedy;
#[contracttype]
enum G {
    Asset,
    Extra,
    Shares(Address),
}
#[contractimpl]
impl Greedy {
    pub fn __constructor(e: Env, asset: Address, extra: i128) {
        e.storage().instance().set(&G::Asset, &asset);
        e.storage().instance().set(&G::Extra, &extra);
    }
    pub fn query_asset(e: Env) -> Address {
        e.storage().instance().get(&G::Asset).unwrap()
    }
    pub fn convert_to_assets(_e: Env, shares: i128) -> i128 {
        shares
    }
    pub fn preview_mint(_e: Env, shares: i128) -> i128 {
        shares
    }
    pub fn mint(e: Env, shares: i128, receiver: Address, from: Address, _operator: Address) -> i128 {
        let coin = TokenClient::new(&e, &Self::query_asset(e.clone()));
        let extra: i128 = e.storage().instance().get(&G::Extra).unwrap();
        coin.transfer(&from, e.current_contract_address(), &(shares + extra));
        e.storage().persistent().set(&G::Shares(receiver), &shares);
        shares
    }
    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&G::Shares(id)).unwrap_or(0)
    }
    pub fn transfer(e: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        e.storage().persistent().set(&G::Shares(from.clone()), &(Self::balance(e.clone(), from) - amount));
        e.storage().persistent().set(&G::Shares(to.address()), &amount);
    }
}

#[test]
fn a_vault_can_take_what_it_said_and_not_a_unit_more() {
    let w = world();
    w.coin.transfer(&w.backer, &w.landing.address, &(7 * COIN));
    let try_with = |extra: i128| {
        w.e.mock_all_auths();
        let vault = w.e.register(Greedy, (w.coin.address.clone(), extra));
        let offer = w.r.offer(&w.backer, &vault, &(1_000 * COIN), &200, &(T0 + 400 * DAY));
        let (here, r, coins, shares, term) = (&w.landing.address, &w.r.address, 100 * COIN, 99 * COIN, 90 * DAY);
        only!(w, &w.saver, here, "enter", (&w.saver, &vault, offer, coins, shares, term), &[
            MockAuthInvoke { contract: &w.coin.address, fn_name: "transfer", args: (&w.saver, here, coins).into_val(&w.e), sub_invokes: &[] },
            MockAuthInvoke {
                contract: r,
                fn_name: "buy",
                args: (&w.saver, offer, shares, term).into_val(&w.e),
                sub_invokes: &[MockAuthInvoke { contract: &vault, fn_name: "transfer", args: (&w.saver, r, shares).into_val(&w.e), sub_invokes: &[] }],
            },
        ]);
        let done = w.landing.try_enter(&w.saver, &vault, &offer, &coins, &shares, &term).is_ok();
        (done, w.coin.balance(&w.saver) / COIN, w.held().0)
    };
    assert_eq!(try_with(1), (false, 2_000, 7 * COIN));
    // The same vault without the extra unit goes through, and the change comes back.
    assert_eq!(try_with(0), (true, 1_901, 7 * COIN));
}
