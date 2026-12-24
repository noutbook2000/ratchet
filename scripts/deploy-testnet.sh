#!/usr/bin/env bash
# Puts Ratchet on Stellar testnet with short waits, so that a visitor can see a whole robbery in a
# minute, and writes deployments/testnet.json. Also puts up a practice vault and one offer behind it.
# Ratchet has no admin and no upgrade function: a fix ships as a new contract.
#
# Usage: scripts/deploy-testnet.sh <stellar-cli identity with 6,000 testnet XLM>
set -euo pipefail
cd "$(dirname "$0")/.."

NET=testnet
FROM=${1:?name a stellar-cli identity that has testnet XLM}
WASM=target/wasm32v1-none/release
RULES='{"wait":10,"confirm":10,"tail":60}' # seconds; for real money 7 days, 1 day and 30 days
BEHIND=50000000000                          # 5,000 XLM behind the practice vault
FEE_BPS=200
UNTIL=$(($(date +%s) + 300 * 86400))

sha() { shasum -a 256 "$WASM/$1.wasm" | cut -d' ' -f1; }
as() { stellar "$@" --network $NET --source-account "$FROM"; }

stellar contract build
COIN=$(stellar contract id asset --asset native --network $NET)
VAULT_CODE=$(as contract upload --wasm $WASM/demo_vault.wasm)
[ "$VAULT_CODE" = "$(sha demo_vault)" ] || { echo "the network has other code: $VAULT_CODE" >&2; exit 1; }
RATCHET=$(stellar contract deploy --network $NET --source-account "$FROM" --wasm $WASM/ratchet.wasm -- --rules "$RULES")
PRACTICE=$(stellar contract deploy --network $NET --source-account "$FROM" --wasm-hash "$VAULT_CODE" -- --asset "$COIN")
stellar contract invoke --network $NET --source-account "$FROM" --id "$RATCHET" -- \
  offer --backer "$FROM" --vault "$PRACTICE" --amount $BEHIND --fee_bps $FEE_BPS --until "$UNTIL" >/dev/null

python3 - deployments/testnet.json "$RATCHET" "$PRACTICE" "$VAULT_CODE" "$COIN" "$RULES" "$(sha ratchet)" <<'PY'
import datetime, json, sys
path, ratchet, practice, vault_code, coin, rules, sha = sys.argv[1:]
with open(path, "w") as f:
    json.dump({
        "network": "testnet",
        "deployedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ratchet": ratchet,
        "practice": practice,
        "vaultCode": vault_code,
        "coin": coin,
        "rules": json.loads(rules),
        "wasm": {"ratchet": sha},
    }, f, indent=2)
    f.write("\n")
PY
cat deployments/testnet.json
