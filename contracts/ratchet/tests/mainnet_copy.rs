//! Covers shares of a real vault on a local copy of mainnet, with the vault's own code and data and the
//! built Ratchet wasm. Where a curator's wallet holds the money, the vault's operator books a loss the
//! way the vault allows it; where the vault itself holds it, the coins leave. Nothing is sent anywhere.
//! It needs a copy made by `scripts/mainnet-copy.mjs`:
//!   MAINNET_COPY=<file> RATCHET_WASM=<file> cargo test --test mainnet_copy -- --ignored --nocapture
use ratchet::{RatchetClient, Rules, UNIT};
use soroban_ledger_snapshot::LedgerSnapshot;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::TokenClient,
    vec,
    xdr::{LedgerEntry, LedgerEntryData, LedgerEntryExt, LedgerKey, Limits, ReadXdr},
    Address, Env, IntoVal, Symbol, Val,
};

const DAY: u64 = 86_400;
const COIN: i128 = 10_000_000;

fn bytes(hex: &str) -> std::vec::Vec<u8> {
    (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap()).collect()
}

#[test]
#[ignore = "needs a copy of mainnet entries"]
fn a_real_vault_books_a_loss_and_the_saver_is_paid() {
    let file = std::fs::read_to_string(std::env::var("MAINNET_COPY").unwrap()).unwrap();
    let wasm = std::fs::read(std::env::var("RATCHET_WASM").unwrap()).unwrap();
    let rows: std::vec::Vec<std::vec::Vec<&str>> = file.lines().map(|l| l.split(' ').collect()).collect();
    let row = |kind: &str| rows.iter().find(|r| r[0] == kind).unwrap();

    let ledger = row("ledger");
    let mut copy = LedgerSnapshot {
        protocol_version: 30,
        sequence_number: ledger[1].parse().unwrap(),
        timestamp: ledger[2].parse().unwrap(),
        base_reserve: 5_000_000,
        min_persistent_entry_ttl: 3_110_000,
        min_temp_entry_ttl: 16,
        max_entry_ttl: 3_110_400,
        ..Default::default()
    };
    for r in rows.iter().filter(|r| r[0] == "entry") {
        let key = LedgerKey::from_xdr(bytes(r[1]), Limits::none()).unwrap();
        let data = LedgerEntryData::from_xdr(bytes(r[2]), Limits::none()).unwrap();
        let entry = LedgerEntry { last_modified_ledger_seq: 0, data, ext: LedgerEntryExt::V0 };
        let until = r[3].parse::<u32>().ok().filter(|l| *l > 0);
        copy.ledger_entries.push((Box::new(key), (Box::new(entry), until)));
    }

    let e = Env::from_ledger_snapshot(copy);
    e.mock_all_auths();
    let at = |r: &std::vec::Vec<&str>| Address::from_str(&e, r[1]);
    let (vault, asset, holder) = (at(row("vault")), at(row("asset")), at(row("holder")));
    let mut out: i128 = row("wallet")[2].parse().unwrap();
    let curator = (out > 0).then(|| (at(row("operator")), at(row("wallet"))));
    let share = TokenClient::new(&e, &vault);
    let coin = TokenClient::new(&e, &asset);
    let price = || -> i128 { e.invoke_contract(&vault, &Symbol::new(&e, "convert_to_assets"), vec![&e, UNIT.into_val(&e)]) };
    let pass = |s: u64| e.ledger().set_timestamp(e.ledger().timestamp() + s);

    let rules = Rules { wait: 7 * DAY, confirm: DAY, tail: 30 * DAY };
    let id = e.register(wasm.as_slice(), (rules,));
    let r = RatchetClient::new(&e, &id);
    let (backer, saver, thief) = (Address::generate(&e), Address::generate(&e), Address::generate(&e));
    coin.transfer(&vault, &backer, &(10_000 * COIN));
    let unit = 10_i128.pow(share.decimals());
    share.transfer(&holder, &saver, &(10_000 * unit));

    let first = price();
    let offer = r.offer(&backer, &vault, &(10_000 * COIN), &200, &(e.ledger().timestamp() + 300 * DAY));
    let cover = r.buy(&saver, &offer, &(10_000 * unit), &(90 * DAY));
    let buying = e.cost_estimate().resources();
    pass(7 * DAY);
    r.start(&cover);
    let limit = r.get_cover(&cover).limit;

    // The vault lets its operator write off 5% of what is out per day. 4.9% keeps clear of the edge.
    let (mut paid, mut days, mut parts, mut dearest) = (0, 0, 0, 0);
    while price() > first * 60 / 100 {
        if let Some((operator, wallet)) = &curator {
            out = out * 951 / 1_000;
            let args: soroban_sdk::Vec<Val> =
                vec![&e, operator.into_val(&e), wallet.into_val(&e), out.into_val(&e)];
            e.invoke_contract::<()>(&vault, &Symbol::new(&e, "update_wallet_deployed"), args);
        } else {
            coin.transfer(&vault, &thief, &(coin.balance(&vault) * 49 / 1_000));
        }
        r.report(&vault);
        pass(DAY + 1);
        days += 1;
        let p = r.settle(&cover);
        dearest = dearest.max(e.cost_estimate().resources().instructions);
        parts += (p > 0) as i32;
        paid += p;
    }
    let left = r.get_cover(&cover);
    let should = left.shares * (left.entry * 99 / 100 - left.floor) / UNIT;
    println!(
        "share decimals {}, number {first} to {} in {days} days; paid {:.2} in {parts} parts, limit {:.2}; buying {} instructions, settling at most {}",
        share.decimals(), price(), paid as f64 / COIN as f64, limit as f64 / COIN as f64, buying.instructions, dearest,
    );
    assert!(days > 5 && parts > 5);
    assert_eq!(coin.balance(&saver), paid);
    assert!(paid <= limit);
    // Every part left with a little less fee to take: within a thousandth of the loss under the floor.
    assert!((paid - should).abs() < paid / 500, "{paid} {should}");

    r.close(&cover);
    assert!(share.balance(&saver) > 9_980 * unit);
    assert_eq!(share.balance(&id), 0);
    assert_eq!(coin.balance(&id), r.get_offer(&offer).free);
}
