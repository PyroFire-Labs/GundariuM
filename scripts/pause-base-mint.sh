#!/bin/bash
# Owner-operated Base pause. Default mode only reads and simulates.
set -euo pipefail
case "${1:---check}" in
  --pause|--check) ;;
  *) echo "Use --check or --pause" >&2; exit 2 ;;
esac
[[ $# -le 1 ]] || exit 2
rpc=https://mainnet.base.org
card=0xA7bc3d31A4863b33854F2d73C77BAf31c4f27a6C
owner=0x9D6277E24eFE034dE2F44dD9aDfE0f24b8B08bB7
# Keep the sender and RPC explicit. Do not load a project .env file.
cd /
[[ "$(cast chain-id --rpc-url "$rpc")" == 8453 ]] || { echo "Wrong network" >&2; exit 1; }
[[ "$(cast call "$card" 'owner()(address)' --rpc-url "$rpc")" == "$owner" ]] || {
  echo "Owner mismatch" >&2; exit 1;
}
read_state() {
  phase=$(cast call "$card" 'mintPhase()(uint8)' --rpc-url "$rpc" | awk '{print $1}')
  price=$(cast call "$card" 'mintPriceUsdc()(uint256)' --rpc-url "$rpc" | awk '{print $1}')
  [[ "$phase" =~ ^[012]$ && "$price" =~ ^[0-9]+$ ]] || { echo "Unexpected mint state" >&2; exit 1; }
  echo "Base 8453  |  phase $phase  |  price $price USDC base units"
}
read_state
if [[ "$phase" == 0 ]]; then echo "Already paused. No transaction sent."; exit 0; fi
before="$price"
cast call "$card" 'setMintPhase(uint8)' 0 --from "$owner" --rpc-url "$rpc" >/dev/null
if [[ "${1:---check}" != --pause ]]; then echo "Pause simulation passed. Minting remains active."; exit 0; fi
printf 'Pause new mints on Base using deployer, paying gas only. Type PAUSE to confirm: '
read -r confirm
[[ "$confirm" == PAUSE ]] || { echo "Cancelled"; exit 1; }
cast send --rpc-url "$rpc" --chain 8453 --account deployer --from "$owner" "$card" 'setMintPhase(uint8)' 0 --confirmations 2
read_state
[[ "$phase" == 0 && "$price" == "$before" ]] || { echo "Verify the transaction and current state before retrying." >&2; exit 1; }
echo "Confirmed paused with the same mint price."
