#![no_std]
//! A small share vault for the Ratchet demo and its tests. It answers the calls the large vaults on
//! Stellar answer, the ones of SEP-56 that Ratchet and the site use, and it has a hole left open on
//! purpose: anyone can `rob` it. Testnet only.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient,
    Address, Env, MuxedAddress, String,
};

#[cfg(test)]
mod test;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    NotEnough = 2,
}

#[contracttype]
enum Key {
    Asset,
    Supply,
    Shares(Address),
}

#[contractevent(topics = ["transfer"], data_format = "single-value")]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}
#[contractevent(topics = ["robbed"])]
pub struct Robbed {
    #[topic]
    pub by: Address,
    pub amount: i128,
}

#[contract]
pub struct DemoVault;

#[contractimpl]
impl DemoVault {
    pub fn __constructor(e: Env, asset: Address) {
        e.storage().instance().set(&Key::Asset, &asset);
    }

    // ───────────── the vault ─────────────

    pub fn deposit(e: Env, assets: i128, receiver: Address, from: Address, operator: Address) -> i128 {
        let shares = Self::convert_to_shares(e.clone(), assets);
        put_in(&e, assets, shares, &receiver, &from, &operator);
        shares
    }

    /// As many shares as asked for. Returns what they cost.
    pub fn mint(e: Env, shares: i128, receiver: Address, from: Address, operator: Address) -> i128 {
        let assets = Self::preview_mint(e.clone(), shares);
        put_in(&e, assets, shares, &receiver, &from, &operator);
        assets
    }

    pub fn redeem(e: Env, shares: i128, receiver: Address, owner: Address, operator: Address) -> i128 {
        signed(&owner, &operator);
        let had = Self::balance(e.clone(), owner.clone());
        if shares <= 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        if shares > had {
            panic_with_error!(&e, Error::NotEnough);
        }
        let assets = Self::convert_to_assets(e.clone(), shares);
        set(&e, &owner, had - shares);
        e.storage().instance().set(&Key::Supply, &(Self::total_supply(e.clone()) - shares));
        coin(&e).transfer(&e.current_contract_address(), &receiver, &assets);
        assets
    }

    /// The hole. Takes this many hundredths of a percent of everything inside.
    pub fn rob(e: Env, by: Address, bps: u32) -> i128 {
        by.require_auth();
        if bps == 0 || bps > 10_000 {
            panic_with_error!(&e, Error::BadAmount);
        }
        let amount = Self::total_assets(e.clone()) * bps as i128 / 10_000;
        coin(&e).transfer(&e.current_contract_address(), &by, &amount);
        Robbed { by, amount }.publish(&e);
        amount
    }

    pub fn query_asset(e: Env) -> Address {
        e.storage().instance().get(&Key::Asset).unwrap()
    }
    /// Coins sent here without a deposit are the vault's earnings.
    pub fn total_assets(e: Env) -> i128 {
        coin(&e).balance(&e.current_contract_address())
    }
    pub fn total_supply(e: Env) -> i128 {
        e.storage().instance().get(&Key::Supply).unwrap_or(0)
    }
    pub fn convert_to_assets(e: Env, shares: i128) -> i128 {
        match Self::total_supply(e.clone()) {
            0 => shares,
            supply => shares * Self::total_assets(e) / supply,
        }
    }
    pub fn convert_to_shares(e: Env, assets: i128) -> i128 {
        let (supply, total) = (Self::total_supply(e.clone()), Self::total_assets(e));
        if supply == 0 || total == 0 {
            assets
        } else {
            assets * supply / total
        }
    }

    /// What this many shares cost, rounded up.
    pub fn preview_mint(e: Env, shares: i128) -> i128 {
        let (supply, total) = (Self::total_supply(e.clone()), Self::total_assets(e));
        if supply == 0 || total == 0 {
            shares
        } else {
            (shares * total + supply - 1) / supply
        }
    }

    // ───────────── the share, as a token ─────────────

    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&Key::Shares(id)).unwrap_or(0)
    }
    pub fn transfer(e: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        let to = to.address();
        let had = Self::balance(e.clone(), from.clone());
        if amount < 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        if amount > had {
            panic_with_error!(&e, Error::NotEnough);
        }
        set(&e, &from, had - amount);
        set(&e, &to, Self::balance(e.clone(), to.clone()) + amount);
        Transfer { from, to, amount }.publish(&e);
    }
    pub fn decimals(_e: Env) -> u32 {
        7
    }
    pub fn name(e: Env) -> String {
        String::from_str(&e, "Demo vault share")
    }
    pub fn symbol(e: Env) -> String {
        String::from_str(&e, "DEMO")
    }
}

fn put_in(e: &Env, assets: i128, shares: i128, receiver: &Address, from: &Address, operator: &Address) {
    signed(from, operator);
    if assets <= 0 || shares <= 0 {
        panic_with_error!(e, Error::BadAmount);
    }
    coin(e).transfer(from, e.current_contract_address(), &assets);
    set(e, receiver, DemoVault::balance(e.clone(), receiver.clone()) + shares);
    e.storage().instance().set(&Key::Supply, &(DemoVault::total_supply(e.clone()) + shares));
}
/// Whoever's coins or shares they are has to sign. Somebody who acts for them signs as well.
fn signed(whose: &Address, operator: &Address) {
    whose.require_auth();
    if operator != whose {
        operator.require_auth();
    }
}
fn coin(e: &Env) -> TokenClient<'_> {
    TokenClient::new(e, &e.storage().instance().get(&Key::Asset).unwrap())
}
fn set(e: &Env, who: &Address, shares: i128) {
    e.storage().persistent().set(&Key::Shares(who.clone()), &shares);
}
