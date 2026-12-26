//! Covers shares of a real vault on a local copy of mainnet, with the vault's own code and data and the
//! built Ratchet wasm. Where a curator's wallet holds the money, the vault's operator books a loss the
//! way the vault allows it; where the vault itself holds it, the coins leave. Nothing is sent anywhere.
//! It needs a copy made by `scripts/mainnet-copy.mjs`:
//!   MAINNET_COPY=<file> RATCHET_WASM=<file> cargo test --test mainnet_copy a_real -- --ignored --nocapture
use ratchet::{RatchetClient, Rules, UNIT};
use soroban_ledger_snapshot::LedgerSnapshot;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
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

type Rows<'a> = std::vec::Vec<std::vec::Vec<&'a str>>;
fn rows_of(text: &str) -> Rows<'_> {
    text.lines().map(|l| l.split(' ').collect()).collect()
}

/// A local network with everything from the files these variables name.
fn copied(files: &[&str]) -> (Env, std::vec::Vec<std::string::String>) {
    let text: std::vec::Vec<_> = files.iter().map(|f| std::fs::read_to_string(std::env::var(f).unwrap()).unwrap()).collect();
    let first = rows_of(&text[0]);
    let ledger = first.iter().find(|r| r[0] == "ledger").unwrap();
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
    let mut seen = std::collections::HashSet::new();
    for t in &text {
        for r in rows_of(t).iter().filter(|r| r[0] == "entry" && seen.insert(r[1].to_string())) {
            let key = LedgerKey::from_xdr(bytes(r[1]), Limits::none()).unwrap();
            let data = LedgerEntryData::from_xdr(bytes(r[2]), Limits::none()).unwrap();
            let entry = LedgerEntry { last_modified_ledger_seq: 0, data, ext: LedgerEntryExt::V0 };
            let until = r[3].parse::<u32>().ok().filter(|l| *l > 0);
            copy.ledger_entries.push((Box::new(key), (Box::new(entry), until)));
        }
    }
    let e = Env::from_ledger_snapshot(copy);
    e.mock_all_auths();
    (e, text)
}

#[test]
#[ignore = "needs a copy of mainnet entries"]
fn a_real_vault_books_a_loss_and_the_saver_is_paid() {
    let (e, text) = copied(&["MAINNET_COPY"]);
    let rows = rows_of(&text[0]);
    let row = |kind: &str| rows.iter().find(|r| r[0] == kind).unwrap();
    let wasm = std::fs::read(std::env::var("RATCHET_WASM").unwrap()).unwrap();
    let at = |r: &std::vec::Vec<&str>| Address::from_str(&e, r[1]);
    let (vault, asset, holder) = (at(row("vault")), at(row("asset")), at(row("holder")));
    let mut out: i128 = row("wallet")[2].parse().unwrap();
    let curator = (out > 0).then(|| (at(row("operator")), at(row("wallet"))));
    let share = TokenClient::new(&e, &vault);
    let coin = TokenClient::new(&e, &asset);
    let price = || -> i128 { e.invoke_contract(&vault, &Symbol::new(&e, "convert_to_assets"), vec![&e, UNIT.into_val(&e)]) };
    let pass = |s: u64| e.ledger().set_timestamp(e.ledger().timestamp() + s);

    let rules = Rules { wait: 7 * DAY, confirm: DAY, tail: 30 * DAY, bonds: vec![&e] };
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

/// Shares of one real vault stand behind another, and the saver turns what they are paid into coins.
/// It needs a copy of each: `MAINNET_COPY` is the vault that falls, `MAINNET_BOND` the one behind it.
#[test]
#[ignore = "needs copies of two mainnet vaults"]
fn shares_of_one_real_vault_pay_for_the_fall_of_another() {
    let (e, text) = copied(&["MAINNET_COPY", "MAINNET_BOND"]);
    let (one, two) = (rows_of(&text[0]), rows_of(&text[1]));
    let at = |rows: &Rows, kind: &str| Address::from_str(&e, rows.iter().find(|r| r[0] == kind).unwrap()[1]);
    let (vault, bond) = (at(&one, "vault"), at(&two, "vault"));
    let wasm = std::fs::read(std::env::var("RATCHET_WASM").unwrap()).unwrap();
    let (share, second) = (TokenClient::new(&e, &vault), TokenClient::new(&e, &bond));
    let coin = TokenClient::new(&e, &at(&one, "asset"));
    let price = |v: &Address| -> i128 { e.invoke_contract(v, &Symbol::new(&e, "convert_to_assets"), vec![&e, UNIT.into_val(&e)]) };
    let pass = |s: u64| e.ledger().set_timestamp(e.ledger().timestamp() + s);

    let rules = Rules { wait: 7 * DAY, confirm: DAY, tail: 30 * DAY, bonds: vec![&e, bond.clone()] };
    let id = e.register(wasm.as_slice(), (rules,));
    let r = RatchetClient::new(&e, &id);
    let (backer, saver, thief) = (Address::generate(&e), Address::generate(&e), Address::generate(&e));
    let unit = 10_i128.pow(share.decimals());
    share.transfer(&at(&one, "holder"), &saver, &(10_000 * unit));
    second.transfer(&at(&two, "holder"), &backer, &(10_000 * unit));

    let offer = r.pledge(&backer, &vault, &bond, &(10_000 * unit), &200, &(e.ledger().timestamp() + 300 * DAY));
    let cover = r.buy(&saver, &offer, &(10_000 * unit), &(90 * DAY));
    let buying = e.cost_estimate().resources().instructions;
    pass(7 * DAY);
    r.start(&cover);
    let (first, worth) = (price(&vault), price(&bond));
    let c = r.get_cover(&cover);
    // A quarter more than the limit, at the bond's own price.
    assert!((c.bond * worth / UNIT - c.limit * 5 / 4).abs() <= 1);

    // Three quarters of the coins in the vault are gone. That is a small fall where most of them are lent out.
    coin.transfer(&vault, &thief, &(coin.balance(&vault) * 3 / 4));
    r.report(&vault);
    pass(DAY);
    let paid = r.settle(&cover);
    let settling = e.cost_estimate().resources().instructions;
    let lost = r.get_cover(&cover).shares * (c.floor - price(&vault)) / UNIT;
    assert_eq!(paid, lost.min(c.limit));
    let got = second.balance(&saver);
    assert!((got * worth / UNIT - paid).abs() <= 1);

    let args = vec![&e, got.into_val(&e), saver.into_val(&e), saver.into_val(&e), saver.into_val(&e)];
    let coins: i128 = e.invoke_contract(&bond, &Symbol::new(&e, "redeem"), args);
    assert_eq!(coin.balance(&saver), coins);
    assert!((coins - paid).abs() <= paid / 1_000, "{coins} {paid}");
    r.close(&cover);
    r.take_back(&offer, &r.get_offer(&offer).free);
    assert_eq!(second.balance(&backer), 10_000 * unit - got);
    assert_eq!((share.balance(&id), second.balance(&id)), (0, 0));
    println!(
        "number {first} to {}; paid {:.2} in the other vault's shares, {:.2} coins after redeeming; buying {buying} instructions, settling {settling}",
        price(&vault), paid as f64 / COIN as f64, coins as f64 / COIN as f64,
    );
}

/// A saver with nothing but coins steps into a real vault covered, and out again, through the landing, with
/// one signature each time. Only what the test names is approved, so a vault that asks for more would fail here.
///   MAINNET_COPY=<file> RATCHET_WASM=<file> LANDING_WASM=<file> cargo test --test mainnet_copy coins_go -- --ignored --nocapture
#[test]
#[ignore = "needs a copy of mainnet entries"]
fn coins_go_into_a_real_vault_covered_and_come_out_again() {
    let (e, text) = copied(&["MAINNET_COPY"]);
    let rows = rows_of(&text[0]);
    let at = |kind: &str| Address::from_str(&e, rows.iter().find(|r| r[0] == kind).unwrap()[1]);
    let (vault, asset) = (at("vault"), at("asset"));
    let read = |f: &str| std::fs::read(std::env::var(f).unwrap()).unwrap();
    let (share, coin) = (TokenClient::new(&e, &vault), TokenClient::new(&e, &asset));
    let ask = |fn_name: &str, v: i128| -> i128 { e.invoke_contract(&vault, &Symbol::new(&e, fn_name), vec![&e, v.into_val(&e)]) };
    let pass = |s: u64| e.ledger().set_timestamp(e.ledger().timestamp() + s);
    let approve = |who: &Address, contract: &Address, fn_name: &str, args: soroban_sdk::Vec<Val>, sub_invokes: &[MockAuthInvoke]| {
        e.mock_auths(&[MockAuth { address: who, invoke: &MockAuthInvoke { contract, fn_name, args, sub_invokes } }]);
    };

    let rules = Rules { wait: 7 * DAY, confirm: DAY, tail: 30 * DAY, bonds: vec![&e] };
    let id = e.register(read("RATCHET_WASM").as_slice(), (rules,));
    let landing = e.register(read("LANDING_WASM").as_slice(), (id.clone(),));
    let r = RatchetClient::new(&e, &id);
    let (backer, saver, thief) = (Address::generate(&e), Address::generate(&e), Address::generate(&e));
    let coins = 10_000 * COIN;
    for who in [&backer, &saver] {
        coin.transfer(&vault, who, &coins);
    }
    let offer = r.offer(&backer, &vault, &coins, &200, &(e.ledger().timestamp() + 300 * DAY));

    let quote = vec![&e, vault.into_val(&e), coins.into_val(&e)];
    let shares: i128 = e.invoke_contract(&landing, &Symbol::new(&e, "quote"), quote);
    let term = 90 * DAY;
    let args: soroban_sdk::Vec<Val> = (&saver, &vault, offer, coins, shares, term).into_val(&e);
    approve(&saver, &landing, "enter", args.clone(), &[
        MockAuthInvoke { contract: &asset, fn_name: "transfer", args: (&saver, &landing, coins).into_val(&e), sub_invokes: &[] },
        MockAuthInvoke {
            contract: &id,
            fn_name: "buy",
            args: (&saver, offer, shares, term).into_val(&e),
            sub_invokes: &[MockAuthInvoke { contract: &vault, fn_name: "transfer", args: (&saver, &id, shares).into_val(&e), sub_invokes: &[] }],
        },
    ]);
    let cover: u64 = e.invoke_contract(&landing, &Symbol::new(&e, "enter"), args);
    let entering = e.cost_estimate().resources().instructions;
    let back = coin.balance(&saver);
    assert_eq!(r.get_cover(&cover).shares, shares);
    assert!(back >= 0 && back < coins / 5_000, "{back}");
    assert_eq!((coin.balance(&landing), share.balance(&landing), share.balance(&saver)), (0, 0, 0));

    pass(7 * DAY);
    r.start(&cover);
    // The coins that the vault holds itself are robbed. Where most of them are lent out, that is a small fall.
    let first = ask("convert_to_assets", UNIT);
    e.mock_all_auths();
    coin.transfer(&vault, &thief, &(coin.balance(&vault) * 3 / 4));
    r.report(&vault);
    pass(DAY);
    let paid = r.settle(&cover);

    let had = coin.balance(&saver);
    let c = r.get_cover(&cover);
    // The fee since it was last taken, a minute ahead.
    let fee = c.shares * 200 * (e.ledger().timestamp() + 60 - c.fee_from) as i128 / (10_000 * 365 * DAY as i128) + 1;
    let out = c.shares - fee;
    let least = ask("convert_to_assets", out);
    let args: soroban_sdk::Vec<Val> = (&saver, &vault, cover, out, least).into_val(&e);
    approve(&saver, &landing, "leave", args.clone(), &[
        MockAuthInvoke { contract: &id, fn_name: "close", args: (cover,).into_val(&e), sub_invokes: &[] },
        MockAuthInvoke { contract: &vault, fn_name: "redeem", args: (out, &saver, &saver, &saver).into_val(&e), sub_invokes: &[] },
    ]);
    let got: i128 = e.invoke_contract(&landing, &Symbol::new(&e, "leave"), args);
    let leaving = e.cost_estimate().resources().instructions;
    assert_eq!(coin.balance(&saver) - had, got);
    assert!(got >= least);
    assert!(share.balance(&saver) >= 0 && share.balance(&saver) < shares / 100_000);
    let in_coins = |v: i128| v as f64 / COIN as f64;
    println!(
        "in 10,000.00, {:.2} came back; a share fell from {first} to {}; paid {:.2}, out {:.2}, together {:.2}; entering {entering} instructions, leaving {leaving}",
        in_coins(back), ask("convert_to_assets", UNIT), in_coins(paid), in_coins(got), in_coins(back + paid + got),
    );
}
