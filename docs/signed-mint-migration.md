# GunplaCard signed mint migration

## Containment

From the 1.2 checkout on the Mac, check the live Base proxy with `bash scripts/pause-base-mint.sh --check`. To approve a pause, run `bash scripts/pause-base-mint.sh --pause`. Review the chain and price, then type PAUSE and unlock the local deployer keystore in Terminal. This owner transaction costs Base gas and stops all three mint routes. Existing NFTs remain transferable. Recheck the phase and price with the read-only command. Phase 0 means paused. The promotional public price is 1000000 USDC base units until the full 2.0 launch.

## Verification before upgrading

The target proxy is [GunplaCard on Base](https://basescan.org/address/0xA7bc3d31A4863b33854F2d73C77BAf31c4f27a6C#readProxyContract). At block 69580426, the runtime of the implementation at `0x4ACEc06BdC70A13578eB3348D6fb56374b0845e7` matched the build of GunplaCard at commit `429db15bea687f22f7d853650403402fdf1d4be3` with solc 0.8.33 and the deployed UUPS immutable address. The migration checks that implementation and its hash. Stop for review if either changes.

Run these tests from the project root with pinned submodules initialized. The rehearsal uses a [Foundry fork](https://getfoundry.sh/forge/tests/fork-testing/) and never broadcasts. Compare again against a recent confirmed block before signing.

```bash
(
  set -e
  artifacts=$(mktemp -d)
  export FOUNDRY_OUT="$artifacts/out" FOUNDRY_CACHE_PATH="$artifacts/cache"
  cd contracts
  forge test --use 0.8.33 --summary
  forge script script/RehearseGunplaCard.s.sol:RehearseGunplaCard \
    --use 0.8.33 --fork-url https://mainnet.base.org --fork-block-number 69580426
  cd ..
  node --experimental-strip-types scripts/mint-local-smoke.mjs "$artifacts/out"
)
```

The fork checks mint settings, total supply, the owners, metadata and traits of the first and last enumerated tokens, rejection of unsigned routes, and rejection of repeated initialization. Historic traits remain unchanged and their original provenance remains unverified. The separate local mint uses test funds. Have an independent reviewer check the final source, compiled bytecode, storage layout, issuer custody and rehearsal evidence.

## Owner handoff

1. Use distinct, unfunded server signers for staging and production. Keep MINT_ATTESTATION_KEY in the appropriate Doppler runtime. Only the derived public address belongs in MINT_SIGNER_ADDRESS. Never give the upgrade process the mint signing key.
2. Confirm phase 0 and the 1 USDC price. Run the owner script in simulation mode from contracts with the actual public signer address set in the shell. Do not use a fresh deployment script for the existing proxy.

```bash
(
  set -e
  : "${MINT_SIGNER_ADDRESS:?Set the approved public issuer address}"
  export MINT_SIGNER_ADDRESS
  export GUNPLA_CARD_PROXY=0xA7bc3d31A4863b33854F2d73C77BAf31c4f27a6C
  artifacts=$(mktemp -d)
  forge script script/UpgradeGunplaCard.s.sol:UpgradeGunplaCard \
    --use 0.8.33 --fork-url https://mainnet.base.org \
    --out "$artifacts/out" --cache-path "$artifacts/cache" \
    --sender 0x9D6277E24eFE034dE2F44dD9aDfE0f24b8B08bB7
)
```

3. A live upgrade needs separate approval and the owner signature. The script prepares two transactions, implementation deployment followed by the [UUPS upgrade](https://docs.openzeppelin.com/contracts/5.x/api/proxy) with initialization in the same call. Simulation assertions are local. Verify receipts, implementation, signer, phase, USDC, price, supply and sampled card data independently after confirmation. If deployment succeeds and the upgrade fails, verify the live implementation before deciding how to resume.
4. Leave the proxy paused during rollout of the matching site and issuer. The readiness endpoint intentionally returns 503 while paused. Verify the signed flow in staging before authorizing reopening. After reopening check readiness and the quote. If verification fails, pause again. Keep the V2 authorization requirement in place during recovery.
