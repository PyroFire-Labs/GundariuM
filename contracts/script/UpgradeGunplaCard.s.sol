// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {GunplaCard} from "../src/GunplaCard.sol";
import {GunplaCardV2} from "../src/GunplaCardV2.sol";

/// @dev Checks shared by the owner upgrade and the local rehearsal.
///      This migration is specific to the existing 1 USDC Base deployment.
abstract contract GunplaCardMigration is Script {
    GunplaCardV2 internal constant CARD = GunplaCardV2(0xA7bc3d31A4863b33854F2d73C77BAf31c4f27a6C);
    address internal constant OWNER = 0x9D6277E24eFE034dE2F44dD9aDfE0f24b8B08bB7;
    address internal constant PREVIOUS = 0x4ACEc06BdC70A13578eB3348D6fb56374b0845e7;
    bytes32 internal constant PREVIOUS_HASH = 0x79d9c11bf4ed2babadb2c8b31fc6b6cb2c12f218f391c4af7f2863836060f8c1;
    bytes32 internal constant IMPLEMENTATION = bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1);

    function _implementation() internal view returns (address) {
        return address(uint160(uint256(vm.load(address(CARD), IMPLEMENTATION))));
    }

    function _checkTarget() internal view {
        require(block.chainid == 8453, "Expected Base mainnet");
        require(_implementation() == PREVIOUS && PREVIOUS.codehash == PREVIOUS_HASH, "Unexpected implementation");
        require(CARD.owner() == OWNER, "Unexpected owner");
        require(address(CARD.usdc()) == 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913, "Unexpected USDC");
        require(CARD.mintPriceUsdc() == 1_000_000, "Unexpected promo price");
    }

    function _snapshot() internal view returns (bytes32) {
        require(CARD.mintPhase() == GunplaCard.MintPhase.PAUSED, "Pause minting first");
        return keccak256(abi.encode(
            CARD.owner(), CARD.totalSupply(), CARD.mintPriceUsdc(), CARD.usdc(), CARD.cosmeticPriceUsdc(),
            CARD.merkleRoot(), CARD.whitelistMintCap(), CARD.tierPrice(1), CARD.tierPrice(2)
        ));
    }

    function _install(address signer) internal returns (address) {
        require(signer != address(0) && signer != OWNER && signer != address(CARD) &&
            signer.code.length == 0, "Dedicated EOA signer required");
        GunplaCardV2 implementation = new GunplaCardV2();
        CARD.upgradeToAndCall(address(implementation), abi.encodeCall(GunplaCardV2.initializeV2, (signer)));
        return address(implementation);
    }

    function _checkInstalled(address implementation, address signer, bytes32 beforeUpgrade) internal view {
        require(_implementation() == implementation, "Upgrade failed");
        require(CARD.mintSigner() == signer, "Unexpected mint signer");
        require(_snapshot() == beforeUpgrade, "Mint settings or supply changed");
    }
}

/// @notice Base owner only. Supply the PUBLIC signer address, never the signing key.
///         Use the owner's keystore. No price change or resumption of minting.
contract UpgradeGunplaCard is GunplaCardMigration {
    function run() external {
        require(vm.envAddress("GUNPLA_CARD_PROXY") == address(CARD), "Unexpected proxy");
        _checkTarget();
        address signer = vm.envAddress("MINT_SIGNER_ADDRESS");
        bytes32 beforeUpgrade = _snapshot();
        vm.startBroadcast(OWNER);
        address implementation = _install(signer);
        vm.stopBroadcast();
        _checkInstalled(implementation, signer, beforeUpgrade);
        console.log("V2 implementation", implementation);
        console.log("Minting remains paused");
    }
}
