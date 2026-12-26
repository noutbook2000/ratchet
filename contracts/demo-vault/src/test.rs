extern crate std;
use super::*;
use soroban_sdk::{testutils::Address as _, token::StellarAssetClient};

const COIN: i128 = 10_000_000;

fn setup<'a>(e: &Env) -> (DemoVaultClient<'a>, TokenClient<'a>, Address, Address) {
    e.mock_all_auths();
    let asset = e.register_stellar_asset_contract_v2(Address::generate(e)).address();
    let vault = DemoVaultClient::new(e, &e.register(DemoVault, (asset.clone(),)));
    let (a, b) = (Address::generate(e), Address::generate(e));
    for who in [&a, &b] {
        StellarAssetClient::new(e, &asset).mint(who, &(10_000 * COIN));
    }
    (vault, TokenClient::new(e, &asset), a, b)
}

#[test]
fn earnings_raise_every_share_and_come_out_with_it() {
    let e = Env::default();
    let (vault, coin, a, b) = setup(&e);
    assert_eq!(vault.deposit(&(1_000 * COIN), &a, &a, &a), 1_000 * COIN);
    coin.transfer(&b, &vault.address, &(100 * COIN));
    assert_eq!(vault.convert_to_assets(&COIN), 11 * COIN / 10);
    assert_eq!(vault.deposit(&(1_100 * COIN), &b, &b, &b), 1_000 * COIN);
    assert_eq!(vault.redeem(&(1_000 * COIN), &a, &a, &a), 1_100 * COIN);
    assert_eq!(coin.balance(&a), 10_100 * COIN);
}

#[test]
fn a_robbery_lowers_every_share_alike() {
    let e = Env::default();
    let (vault, coin, a, b) = setup(&e);
    vault.deposit(&(1_000 * COIN), &a, &a, &a);
    vault.deposit(&(3_000 * COIN), &b, &b, &b);
    let thief = Address::generate(&e);
    assert_eq!(vault.rob(&thief, &5_244), 4_000 * COIN * 5_244 / 10_000);
    assert_eq!(vault.convert_to_assets(&(1_000 * COIN)), 4_756_000_000);
    assert_eq!(coin.balance(&thief), 4_000 * COIN * 5_244 / 10_000);
    assert_eq!(vault.total_supply(), 4_000 * COIN);
}

#[test]
fn shares_move_only_as_far_as_they_go() {
    let e = Env::default();
    let (vault, _, a, b) = setup(&e);
    vault.deposit(&(10 * COIN), &a, &a, &a);
    vault.transfer(&a, &b, &(4 * COIN));
    assert_eq!((vault.balance(&a), vault.balance(&b)), (6 * COIN, 4 * COIN));
    assert!(vault.try_transfer(&a, &b, &(7 * COIN)).is_err());
    assert!(vault.try_redeem(&(7 * COIN), &a, &a, &a).is_err());
    assert!(vault.try_transfer(&a, &b, &-1).is_err());
}
