#![no_std]
//! The landing is where a saver steps in and out: coins in and covered with one signature, coins out
//! with another.
//!
//! Without it a saver first puts coins into the vault, then hands the shares to Ratchet. If the second
//! step fails, the coins are in and nothing covers them. Here both happen or neither does.
//!
//! It keeps nothing between two calls and has no admin. The cover belongs to the saver, in Ratchet
//! itself, and works the same without this contract.
//!
//! Every amount the saver signs is a fixed one. A vault's number moves from one ledger to the next, and a
//! signature under "as many shares as it comes to" would be out of date by the time it arrives. So the
//! saver names the shares they want and the most coins they give, and what is left of the coins comes back.
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error,
    token::TokenClient,
    vec, Address, Env, IntoVal, Symbol,
};

#[cfg(test)]
mod test;

const UNIT: i128 = 1_000_000_000_000;
const BPS: i128 = 10_000;
/// A ten-thousandth is left out of the shares, so that a number that rises a little meanwhile does not matter.
const ROOM: i128 = 9_999;
const DAY_LEDGERS: u32 = 17_280;

/// Ratchet's own numbers end at 11, and both can reach the same wallet.
#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The offer stands behind another vault than the one that was named.
    OtherVault = 21,
    /// The shares cost more by now than the saver wants to give.
    TooDear = 22,
    /// The shares bring less by now than the saver wants to get.
    TooLittle = 23,
}

/// What Ratchet keeps about an offer. The fields are those in contracts/ratchet/src/lib.rs.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Offer {
    pub backer: Address,
    pub vault: Address,
    pub asset: Address,
    pub bond: Address,
    pub fee_bps: u32,
    pub free: i128,
    pub locked: i128,
    pub until: u64,
}
#[contractclient(name = "RatchetClient")]
pub trait Covers {
    fn get_offer(e: Env, offer: u64) -> Offer;
    fn buy(e: Env, owner: Address, offer: u64, shares: i128, term: u64) -> u64;
    fn close(e: Env, cover: u64);
}
/// What the share vaults on Stellar answer to (SEP-56).
#[contractclient(name = "VaultClient")]
pub trait Vault {
    fn convert_to_assets(e: Env, shares: i128) -> i128;
    fn preview_mint(e: Env, shares: i128) -> i128;
    fn mint(e: Env, shares: i128, receiver: Address, from: Address, operator: Address) -> i128;
    fn redeem(e: Env, shares: i128, receiver: Address, owner: Address, operator: Address) -> i128;
}

#[contracttype]
enum Key {
    Ratchet,
}

#[contract]
pub struct Landing;

#[contractimpl]
impl Landing {
    pub fn __constructor(e: Env, ratchet: Address) {
        e.storage().instance().set(&Key::Ratchet, &ratchet);
    }

    /// How many shares to ask `enter` for when a saver gives this many coins.
    pub fn quote(e: Env, vault: Address, coins: i128) -> i128 {
        let price = VaultClient::new(&e, &vault).convert_to_assets(&UNIT);
        coins * UNIT / price * ROOM / BPS
    }

    /// Puts coins into `vault` and covers the shares for `term` seconds, or does nothing at all. It takes
    /// `coins` at most, buys exactly `shares`, and returns the number of the cover.
    pub fn enter(e: Env, saver: Address, vault: Address, offer: u64, coins: i128, shares: i128, term: u64) -> u64 {
        saver.require_auth();
        let ratchet = ratchet(&e);
        let o = ratchet.get_offer(&offer);
        if o.vault != vault {
            panic_with_error!(&e, Error::OtherVault);
        }
        let (coin, here) = (TokenClient::new(&e, &o.asset), e.current_contract_address());
        let vault = VaultClient::new(&e, &vault);
        let cost = vault.preview_mint(&shares);
        if cost > coins {
            panic_with_error!(&e, Error::TooDear);
        }
        let before = coin.balance(&here);
        coin.transfer(&saver, &here, &coins);
        // The vault may take what the shares cost from here, once, and nothing else.
        e.authorize_as_current_contract(vec![
            &e,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: o.asset.clone(),
                    fn_name: Symbol::new(&e, "transfer"),
                    args: (here.clone(), vault.address.clone(), cost).into_val(&e),
                },
                sub_invocations: vec![&e],
            }),
        ]);
        vault.mint(&shares, &saver, &here, &here);
        let cover = ratchet.buy(&saver, &offer, &shares, &term);
        let left = coin.balance(&here) - before;
        if left > 0 {
            coin.transfer(&here, &saver, &left);
        }
        cover
    }

    /// Ends a cover and turns `shares` into coins, `least` of them or more, or does nothing at all. A loss that
    /// is confirmed is paid on the way. The fee grows by the second, so the saver names a little less than
    /// they will get back, and that little stays theirs as shares.
    pub fn leave(e: Env, saver: Address, vault: Address, cover: u64, shares: i128, least: i128) -> i128 {
        saver.require_auth();
        ratchet(&e).close(&cover);
        let coins = VaultClient::new(&e, &vault).redeem(&shares, &saver, &saver, &saver);
        if coins < least {
            panic_with_error!(&e, Error::TooLittle);
        }
        coins
    }

    /// The Ratchet that covers are bought in. It never changes.
    pub fn ratchet(e: Env) -> Address {
        ratchet(&e).address
    }
}

fn ratchet(e: &Env) -> RatchetClient<'_> {
    e.storage().instance().extend_ttl(30 * DAY_LEDGERS, 120 * DAY_LEDGERS);
    RatchetClient::new(e, &e.storage().instance().get(&Key::Ratchet).unwrap())
}
