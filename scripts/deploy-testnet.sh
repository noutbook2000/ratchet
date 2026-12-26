#!/usr/bin/env bash
# Puts Ratchet on Stellar testnet with short waits, so that a visitor can see a whole robbery in a
# minute, and writes deployments/testnet.json. With it go the landing, through which a saver steps in and out with
# one signature, and a practice vault with two offers behind it: one in coins, one in shares of a second vault,
# the reserve, which goes on earning. Nothing here has an admin or an upgrade function: a fix ships as a new contract.
#
# Usage: scripts/deploy-testnet.sh <stellar-cli identity with 8,000 testnet XLM>
set -euo pipefail
cd "$(dirname "$0")/.."

NET=testnet
FROM=${1:?name a stellar-cli identity that has testnet XLM}
WASM=target/wasm32v1-none/release
WAITS='"wait":10,"confirm":10,"tail":60' # seconds; for real money 7 days, 1 day and 30 days
BEHIND=50000000000                       # 5,000 XLM behind the practice vault
SHARES=25000000000                       # and 2,500 shares of the reserve
EARNED=500000000                         # 50 XLM the reserve has earned by then: play money, given to it
FEE_BPS=200
UNTIL=$(($(date +%s) + 300 * 86400))

sha() { shasum -a 256 "$WASM/$1.wasm" | cut -d' ' -f1; }
as() { stellar "$@" --network $NET --source-account "$FROM"; }

stellar contract build
COIN=$(stellar contract id asset --asset native --network $NET)
VAULT_CODE=$(as contract upload --wasm $WASM/demo_vault.wasm)
[ "$VAULT_CODE" = "$(sha demo_vault)" ] || { echo "the network has other code: $VAULT_CODE" >&2; exit 1; }
vault() { stellar contract deploy --network $NET --source-account "$FROM" --wasm-hash "$VAULT_CODE" -- --asset "$COIN"; }
call() { stellar contract invoke --network $NET --source-account "$FROM" --id "$@" >/dev/null; }
RESERVE=$(vault)
PRACTICE=$(vault)
RATCHET=$(stellar contract deploy --network $NET --source-account "$FROM" --wasm $WASM/ratchet.wasm -- \
  --rules "{$WAITS,\"bonds\":[\"$RESERVE\"]}")
LANDING=$(stellar contract deploy --network $NET --source-account "$FROM" --wasm $WASM/landing.wasm -- --ratchet "$RATCHET")
call "$RESERVE" -- deposit --assets $SHARES --receiver "$FROM" --from "$FROM" --operator "$FROM"
call "$COIN" -- transfer --from "$FROM" --to "$RESERVE" --amount $EARNED
call "$RATCHET" -- offer --backer "$FROM" --vault "$PRACTICE" --amount $BEHIND --fee_bps $FEE_BPS --until "$UNTIL"
call "$RATCHET" -- pledge --backer "$FROM" --vault "$PRACTICE" --bond "$RESERVE" --shares $SHARES --fee_bps $FEE_BPS --until "$UNTIL"

python3 - deployments/testnet.json "$RATCHET" "$LANDING" "$PRACTICE" "$RESERVE" "$VAULT_CODE" "$COIN" "{$WAITS}" "$(sha ratchet)" "$(sha landing)" <<'PY'
import datetime, json, sys
path, ratchet, landing, practice, reserve, vault_code, coin, rules, sha, landing_sha = sys.argv[1:]
with open(path, "w") as f:
    json.dump({
        "network": "testnet",
        "deployedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ratchet": ratchet,
        "landing": landing,
        "practice": practice,
        "reserve": reserve,
        "vaultCode": vault_code,
        "coin": coin,
        "rules": json.loads(rules),
        "wasm": {"ratchet": sha, "landing": landing_sha},
    }, f, indent=2)
    f.write("\n")
PY
cat deployments/testnet.json
