// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GunplaCardMigration} from "./UpgradeGunplaCard.s.sol";
import {GunplaCard} from "../src/GunplaCard.sol";
import {GunplaCardV2} from "../src/GunplaCardV2.sol";

/// @notice Simulation only. Run with a pinned Base fork. No signing key or broadcast.
contract RehearseGunplaCard is GunplaCardMigration {
    function _cardState(uint256 token) private view returns (bytes32) {
        return keccak256(abi.encode(CARD.ownerOf(token), CARD.tokenURI(token), CARD.getTraits(token)));
    }

    function run() external {
        _checkTarget();
        uint256 supply = CARD.totalSupply();
        require(supply > 0, "Empty collection");
        uint256 first = CARD.tokenByIndex(0);
        uint256 last = CARD.tokenByIndex(supply - 1);
        bytes32 firstState = _cardState(first);
        bytes32 lastState = _cardState(last);
        address signer = address(uint160(uint256(keccak256("local rehearsal only"))));
        vm.startPrank(OWNER);
        CARD.setMintPhase(GunplaCard.MintPhase.PAUSED);
        bytes32 beforeUpgrade = _snapshot();
        address implementation = _install(signer);
        vm.stopPrank();
        _checkInstalled(implementation, signer, beforeUpgrade);
        require(_cardState(first) == firstState && _cardState(last) == lastState, "Legacy card mismatch");
        GunplaCard.CardTraits memory traits = CARD.getTraits(first);
        vm.expectRevert(GunplaCardV2.UnsignedMint.selector);
        CARD.mintCard(signer, "", traits);
        vm.expectRevert(GunplaCardV2.UnsignedMint.selector);
        CARD.mintCardWhitelist(signer, "", traits, 1, new bytes32[](0));
        vm.expectRevert(GunplaCardV2.UnsignedMint.selector);
        CARD.mintCardAutoVip(signer, "", traits);
        vm.expectRevert();
        vm.prank(OWNER);
        CARD.initializeV2(signer);
    }
}
