#![no_std]
//! Ratchet covers deposits in share vaults.
//!
//! A vault says what one of its shares is worth. That number should only go up. When it slips and
//! stays down, Ratchet pays the saver the difference from money a backer locked beforehand. Nobody
//! files a claim and nobody judges one: the contract reads the number itself.
//!
//! There is no admin, no upgrade function and no price oracle.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, vec, Address, Env, IntoVal, Symbol,
};

#[cfg(test)]
mod test;

/// Prices are asked for this many of the vault's smallest units, so they keep twelve digits.
pub const UNIT: i128 = 1_000_000_000_000;
/// A fall of up to one percent is not covered: some vaults wobble.
pub const FLOOR_BPS: i128 = 9_900;
/// A cover pays back at most half of what the shares were worth when it began.
pub const LIMIT_BPS: i128 = 5_000;
const BPS: i128 = 10_000;
const YEAR: i128 = 31_536_000;
/// Nothing smaller than one coin (with seven decimals) is worth covering.
pub const SMALLEST: i128 = 10_000_000;
pub const LONGEST: u64 = 31_536_000;
const DAY_LEDGERS: u32 = 17_280;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    BadPrice = 2,
    BadTerm = 3,
    NotFound = 4,
    /// The offer has less free money than this needs.
    NotEnough = 5,
    /// The vault's number is below its best, so no new cover starts.
    Slipped = 6,
    /// The vault did not say what a share is worth.
    NoAnswer = 7,
    TooEarly = 8,
    AlreadyStarted = 9,
    /// The cover is still running, or a slip that began under it is not over.
    StillRunning = 10,
}

/// How long things take, in seconds. Set once, when the contract is deployed.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rules {
    /// Between buying a cover and its start. News of a hack can be older than the slip it causes.
    pub wait: u64,
    /// How long the number has to stay down before anyone is paid.
    pub confirm: u64,
    /// A slip is over when the number has not fallen any further for this long.
    pub tail: u64,
}

/// Money a backer puts behind one vault.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Offer {
    pub backer: Address,
    pub vault: Address,
    pub asset: Address,
    /// The fee, in hundredths of a percent of the covered shares per year.
    pub fee_bps: u32,
    pub free: i128,
    pub locked: i128,
    /// No cover from this offer runs past this time.
    pub until: u64,
}

/// One saver's shares, held here while they are covered.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cover {
    pub owner: Address,
    pub offer: u64,
    pub vault: Address,
    pub shares: i128,
    pub bought: u64,
    pub term: u64,
    /// Zero while it waits.
    pub start: u64,
    pub end: u64,
    /// What `UNIT` shares were worth when the cover started.
    pub entry: i128,
    /// Falls below this price are paid. It moves down with every payment.
    pub floor: i128,
    /// What is left of the backer's money behind this cover.
    pub limit: i128,
    pub paid: i128,
    /// The fee is paid up to here. It runs from the purchase, and stops with the limit or the end.
    pub fee_from: u64,
}

/// What the contract knows about a vault's number. A slip begins when somebody first shows the
/// contract a number more than one percent below the best one.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Watch {
    pub price: i128,
    pub peak: i128,
    /// Whether a slip is on now. The next three keep what the last one was after it is over.
    pub slipping: bool,
    /// Zero when there has never been one.
    pub began: u64,
    /// The lowest price that held for the whole confirming time.
    pub confirmed: i128,
    /// When `confirmed` last moved.
    pub moved: u64,
    /// A lower price that has yet to hold: since when, or zero.
    pub trying_since: u64,
    /// The best price seen since then. This, not the worst, is what gets confirmed.
    pub trying: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Rules,
    Offers,
    Covers,
    Offer(u64),
    Cover(u64),
    Watch(Address),
    /// Coins that could not be delivered: whose, and which.
    Due(Address, Address),
}

#[contractevent(topics = ["offered"])]
pub struct Offered {
    #[topic]
    pub vault: Address,
    #[topic]
    pub backer: Address,
    pub offer: u64,
    pub amount: i128,
    pub fee_bps: u32,
}
#[contractevent(topics = ["bought"])]
pub struct Bought {
    #[topic]
    pub vault: Address,
    #[topic]
    pub owner: Address,
    pub cover: u64,
    pub shares: i128,
    pub limit: i128,
}
#[contractevent(topics = ["started"])]
pub struct Started {
    #[topic]
    pub vault: Address,
    #[topic]
    pub owner: Address,
    pub cover: u64,
    pub entry: i128,
    pub end: u64,
}
#[contractevent(topics = ["slipped"])]
pub struct Slipped {
    #[topic]
    pub vault: Address,
    pub peak: i128,
    pub confirmed: i128,
}
#[contractevent(topics = ["paid"])]
pub struct Paid {
    #[topic]
    pub vault: Address,
    #[topic]
    pub owner: Address,
    pub cover: u64,
    pub amount: i128,
    pub price: i128,
}
#[contractevent(topics = ["closed"])]
pub struct Closed {
    #[topic]
    pub vault: Address,
    #[topic]
    pub owner: Address,
    pub cover: u64,
    pub shares: i128,
    /// Shares that went to the backer because the price came back after a payment.
    pub recovered: i128,
}

#[contract]
pub struct Ratchet;

#[contractimpl]
impl Ratchet {
    pub fn __constructor(e: Env, rules: Rules) {
        e.storage().instance().set(&Key::Rules, &rules);
    }

    // ───────────── the backer ─────────────

    /// Puts `amount` of the vault's own coin behind `vault`, for a yearly fee in shares.
    pub fn offer(e: Env, backer: Address, vault: Address, amount: i128, fee_bps: u32, until: u64) -> u64 {
        backer.require_auth();
        if amount < SMALLEST {
            panic_with_error!(&e, Error::BadAmount);
        }
        if fee_bps == 0 || fee_bps as i128 > BPS {
            panic_with_error!(&e, Error::BadPrice);
        }
        if until <= now(&e) {
            panic_with_error!(&e, Error::BadTerm);
        }
        // A vault that can't name its price can't be covered.
        observe(&e, &vault).unwrap_or_else(|| panic_with_error!(&e, Error::NoAnswer));
        let asset: Address = e.invoke_contract(&vault, &Symbol::new(&e, "query_asset"), vec![&e]);
        TokenClient::new(&e, &asset).transfer(&backer, e.current_contract_address(), &amount);
        let id = next(&e, Key::Offers);
        put(
            &e,
            &Key::Offer(id),
            &Offer { backer: backer.clone(), vault: vault.clone(), asset, fee_bps, free: amount, locked: 0, until },
        );
        Offered { vault, backer, offer: id, amount, fee_bps }.publish(&e);
        id
    }

    /// Returns money that no cover stands on.
    pub fn take_back(e: Env, offer: u64, amount: i128) {
        let mut o = get_offer(&e, offer);
        o.backer.require_auth();
        if amount <= 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        if amount > o.free {
            panic_with_error!(&e, Error::NotEnough);
        }
        o.free -= amount;
        put(&e, &Key::Offer(offer), &o);
        TokenClient::new(&e, &o.asset).transfer(&e.current_contract_address(), &o.backer, &amount);
    }

    // ───────────── the saver ─────────────

    /// Hands `shares` over to be covered for `term` seconds. They keep earning in the vault. The cover
    /// starts after the waiting time, and only if the number has not slipped by then.
    pub fn buy(e: Env, owner: Address, offer: u64, shares: i128, term: u64) -> u64 {
        owner.require_auth();
        let mut o = get_offer(&e, offer);
        let rules = rules(&e);
        if term == 0 || term > LONGEST || now(&e) + rules.wait + term > o.until {
            panic_with_error!(&e, Error::BadTerm);
        }
        let w = steady(&e, &o.vault);
        let limit = limit_for(shares, w.price);
        if shares <= 0 || value(shares, w.price) < SMALLEST {
            panic_with_error!(&e, Error::BadAmount);
        }
        if limit > o.free {
            panic_with_error!(&e, Error::NotEnough);
        }
        o.free -= limit;
        o.locked += limit;
        put(&e, &Key::Offer(offer), &o);
        TokenClient::new(&e, &o.vault).transfer(&owner, e.current_contract_address(), &shares);
        let id = next(&e, Key::Covers);
        let c = Cover {
            owner: owner.clone(),
            offer,
            vault: o.vault.clone(),
            shares,
            bought: now(&e),
            term,
            start: 0,
            end: 0,
            entry: 0,
            floor: 0,
            limit,
            paid: 0,
            fee_from: now(&e),
        };
        put(&e, &Key::Cover(id), &c);
        Bought { vault: o.vault, owner, cover: id, shares, limit }.publish(&e);
        id
    }

    /// Takes the shares back, at any time. A loss that is not confirmed yet is not paid then.
    pub fn close(e: Env, cover: u64) {
        let c = get_cover(&e, cover);
        c.owner.require_auth();
        finish(&e, cover, c, true);
    }

    // ───────────── anyone ─────────────

    /// Starts a cover whose waiting time is over.
    pub fn start(e: Env, cover: u64) {
        let mut c = get_cover(&e, cover);
        if c.start != 0 {
            panic_with_error!(&e, Error::AlreadyStarted);
        }
        if now(&e) < c.bought + rules(&e).wait {
            panic_with_error!(&e, Error::TooEarly);
        }
        let w = steady(&e, &c.vault);
        c.start = now(&e);
        c.end = (c.start + c.term).min(get_offer(&e, c.offer).until);
        if c.end <= c.start {
            panic_with_error!(&e, Error::BadTerm);
        }
        c.entry = w.price;
        c.floor = w.price * FLOOR_BPS / BPS;
        put(&e, &Key::Cover(cover), &c);
        Started { vault: c.vault, owner: c.owner, cover, entry: c.entry, end: c.end }.publish(&e);
    }

    /// Shows the contract what the vault says now. The first look at a lower number starts the clock.
    pub fn report(e: Env, vault: Address) -> Watch {
        observe(&e, &vault).unwrap_or_else(|| panic_with_error!(&e, Error::NoAnswer))
    }

    /// Pays what this cover is owed for a confirmed fall. Returns the amount, zero when there is none.
    pub fn settle(e: Env, cover: u64) -> i128 {
        let mut c = get_cover(&e, cover);
        observe(&e, &c.vault);
        let paid = pay(&e, cover, &mut c);
        put(&e, &Key::Cover(cover), &c);
        paid
    }

    /// Hands over payments that could not be delivered, for instance because the saver's account was
    /// not set up for the coin. Returns the amount.
    pub fn collect(e: Env, owner: Address, asset: Address) -> i128 {
        let key = Key::Due(owner.clone(), asset.clone());
        let due: i128 = e.storage().persistent().get(&key).unwrap_or(0);
        if due > 0 {
            e.storage().persistent().remove(&key);
            TokenClient::new(&e, &asset).transfer(&e.current_contract_address(), &owner, &due);
        }
        due
    }

    /// Returns the shares of a cover that has run out, or that can't start because the number slipped
    /// while it waited.
    pub fn release(e: Env, cover: u64) {
        let c = get_cover(&e, cover);
        let answers = observe(&e, &c.vault).is_some();
        let w = watch(&e, &c.vault).unwrap_or_else(|| panic_with_error!(&e, Error::NoAnswer));
        let done = if c.start == 0 {
            w.slipping || now(&e) >= get_offer(&e, c.offer).until
        } else {
            // A vault that went silent during a slip can't end it. Its time runs out all the same.
            let silent = !answers && now(&e) > w.moved.max(w.trying_since) + rules(&e).tail;
            now(&e) >= c.end && (silent || !(w.slipping && w.began < c.end))
        };
        if !done {
            panic_with_error!(&e, Error::StillRunning);
        }
        // A cover that never got to start costs nothing.
        let started = c.start != 0;
        finish(&e, cover, c, started);
    }

    // ───────────── reading ─────────────

    pub fn rules(e: Env) -> Rules {
        rules(&e)
    }
    pub fn get_offer(e: Env, offer: u64) -> Offer {
        get_offer(&e, offer)
    }
    pub fn get_cover(e: Env, cover: u64) -> Cover {
        get_cover(&e, cover)
    }
    /// How many offers and covers there have been.
    pub fn counts(e: Env) -> (u64, u64) {
        (count(&e, &Key::Offers), count(&e, &Key::Covers))
    }
    /// What the contract knows about a vault, as of the last time somebody showed it the number.
    pub fn watching(e: Env, vault: Address) -> Option<Watch> {
        watch(&e, &vault)
    }
    /// Coins waiting for `collect`.
    pub fn due(e: Env, owner: Address, asset: Address) -> i128 {
        e.storage().persistent().get(&Key::Due(owner, asset)).unwrap_or(0)
    }
    /// What a cover of these shares would lock behind them now.
    pub fn quote(e: Env, vault: Address, shares: i128) -> i128 {
        limit_for(shares, price(&e, &vault).unwrap_or_else(|| panic_with_error!(&e, Error::NoAnswer)))
    }
}

// ───────────── the number ─────────────

/// What `UNIT` shares are worth, or nothing when the vault fails to say.
fn price(e: &Env, vault: &Address) -> Option<i128> {
    let args = vec![e, UNIT.into_val(e)];
    match e.try_invoke_contract::<i128, soroban_sdk::Error>(vault, &Symbol::new(e, "convert_to_assets"), args) {
        Ok(Ok(p)) if p >= 0 => Some(p),
        _ => None,
    }
}

/// Reads the number and writes down what it means. Nothing changes when the vault doesn't answer.
fn observe(e: &Env, vault: &Address) -> Option<Watch> {
    let p = price(e, vault)?;
    let t = now(e);
    let r = rules(e);
    let mut w = watch(e, vault).unwrap_or(Watch {
        price: p,
        peak: p,
        slipping: false,
        began: 0,
        confirmed: p,
        moved: 0,
        trying_since: 0,
        trying: 0,
    });
    w.price = p;
    w.peak = w.peak.max(p);
    let down = p < w.peak * FLOOR_BPS / BPS;
    if !down {
        w.slipping = false;
        w.trying_since = 0;
    } else if !w.slipping {
        w.slipping = true;
        w.began = t;
        w.confirmed = w.peak;
        w.moved = t;
        w.trying_since = t;
        w.trying = p;
    } else {
        if w.trying_since != 0 {
            w.trying = w.trying.max(p);
            if w.trying >= w.confirmed {
                w.trying_since = 0;
            } else if t >= w.trying_since + r.confirm {
                w.confirmed = w.trying;
                w.moved = t;
                w.trying_since = 0;
                Slipped { vault: vault.clone(), peak: w.peak, confirmed: w.confirmed }.publish(e);
            }
        }
        if w.trying_since == 0 && p < w.confirmed {
            w.trying_since = t;
            w.trying = p;
        }
        if w.trying_since == 0 && t > w.moved + r.tail {
            // It has settled at a lower level. From here on, that level is the one to hold.
            w.slipping = false;
            w.peak = p;
        }
    }
    put(e, &Key::Watch(vault.clone()), &w);
    Some(w)
}

/// For a new cover: the number has to be there, and at its best.
fn steady(e: &Env, vault: &Address) -> Watch {
    let w = observe(e, vault).unwrap_or_else(|| panic_with_error!(e, Error::NoAnswer));
    if w.price == 0 || w.slipping {
        panic_with_error!(e, Error::Slipped);
    }
    w
}

// ───────────── money ─────────────

fn value(shares: i128, price: i128) -> i128 {
    shares * price / UNIT
}
fn limit_for(shares: i128, price: i128) -> i128 {
    value(shares, price) * LIMIT_BPS / BPS
}

/// Moves coins or shares out of here. A token that refuses must not stop everything else.
fn give(e: &Env, token: &Address, to: &Address, amount: i128) -> bool {
    matches!(TokenClient::new(e, token).try_transfer(&e.current_contract_address(), to, &amount), Ok(Ok(())))
}

/// Gives the backer the fee up to now, in shares. No price is needed for that. While the vault has its
/// shares frozen the fee waits.
fn charge(e: &Env, c: &mut Cover, o: &Offer) {
    let to = if c.start == 0 { now(e) } else { now(e).min(c.end) };
    if c.limit == 0 || to <= c.fee_from {
        return;
    }
    let fee = c.shares * o.fee_bps as i128 * (to - c.fee_from) as i128 / (BPS * YEAR);
    if fee > 0 && give(e, &c.vault, &o.backer, fee) {
        c.fee_from = to;
        c.shares -= fee;
    }
}

/// Pays for a confirmed fall that began while the cover was running.
fn pay(e: &Env, id: u64, c: &mut Cover) -> i128 {
    let Some(w) = watch(e, &c.vault) else { return 0 };
    // A cover can't start during a slip, so the middle check never decides anything. It says what is meant.
    if c.start == 0 || w.began < c.start || w.began >= c.end {
        return 0;
    }
    // What came back since then is no longer a loss.
    let price = w.confirmed.max(w.price);
    if price >= c.floor || c.limit == 0 {
        return 0;
    }
    let mut o = get_offer(e, c.offer);
    charge(e, c, &o);
    let lost = c.shares * (c.floor - price) / UNIT;
    let owed = lost.min(c.limit);
    if owed == 0 {
        return 0;
    }
    // Where the limit runs out, the floor stops too: what the price regains below it is the saver's.
    c.floor = if owed == lost { price } else { c.floor - owed * UNIT / c.shares };
    c.limit -= owed;
    c.paid += owed;
    o.locked -= owed;
    put(e, &Key::Offer(c.offer), &o);
    if !give(e, &o.asset, &c.owner, owed) {
        let key = Key::Due(c.owner.clone(), o.asset.clone());
        let due: i128 = e.storage().persistent().get(&key).unwrap_or(0);
        put(e, &key, &(due + owed));
    }
    Paid { vault: c.vault.clone(), owner: c.owner.clone(), cover: id, amount: owed, price }.publish(e);
    owed
}

/// Settles, charges the fee, gives the backer back what the price has recovered since a payment, and
/// returns the shares and the rest of the money.
fn finish(e: &Env, id: u64, mut c: Cover, with_fee: bool) {
    observe(e, &c.vault);
    pay(e, id, &mut c);
    let mut o = get_offer(e, c.offer);
    if with_fee {
        charge(e, &mut c, &o);
    }
    let price = watch(e, &c.vault).map_or(0, |w| w.price);
    let mut recovered = 0;
    if c.paid > 0 && price > c.floor {
        recovered = (c.shares * (price - c.floor) / UNIT).min(c.paid) * UNIT / price;
    }
    if recovered > 0 && !give(e, &c.vault, &o.backer, recovered) {
        recovered = 0;
    }
    let left = c.shares - recovered;
    if left > 0 {
        TokenClient::new(e, &c.vault).transfer(&e.current_contract_address(), &c.owner, &left);
    }
    o.locked -= c.limit;
    o.free += c.limit;
    put(e, &Key::Offer(c.offer), &o);
    e.storage().persistent().remove(&Key::Cover(id));
    Closed { vault: c.vault, owner: c.owner, cover: id, shares: left, recovered }.publish(e);
}

// ───────────── storage ─────────────

fn now(e: &Env) -> u64 {
    e.ledger().timestamp()
}
fn rules(e: &Env) -> Rules {
    e.storage().instance().extend_ttl(30 * DAY_LEDGERS, 120 * DAY_LEDGERS);
    e.storage().instance().get(&Key::Rules).unwrap()
}
fn put<T: IntoVal<Env, soroban_sdk::Val>>(e: &Env, key: &Key, v: &T) {
    e.storage().persistent().set(key, v);
    e.storage().persistent().extend_ttl(key, 60 * DAY_LEDGERS, 120 * DAY_LEDGERS);
}
fn watch(e: &Env, vault: &Address) -> Option<Watch> {
    e.storage().persistent().get(&Key::Watch(vault.clone()))
}
fn get_offer(e: &Env, id: u64) -> Offer {
    e.storage().persistent().get(&Key::Offer(id)).unwrap_or_else(|| panic_with_error!(e, Error::NotFound))
}
fn get_cover(e: &Env, id: u64) -> Cover {
    e.storage().persistent().get(&Key::Cover(id)).unwrap_or_else(|| panic_with_error!(e, Error::NotFound))
}
fn count(e: &Env, key: &Key) -> u64 {
    e.storage().instance().get(key).unwrap_or(0)
}
fn next(e: &Env, key: Key) -> u64 {
    let id = count(e, &key) + 1;
    e.storage().instance().set(&key, &id);
    id
}
