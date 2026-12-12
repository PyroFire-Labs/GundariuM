// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {GunplaCard} from "../src/GunplaCard.sol";
import {GunplaCardV2} from "../src/GunplaCardV2.sol";
import {MockERC20} from "../src/MockERC20.sol";

contract GunplaCardV2Test is Test {
    GunplaCardV2 card;
    MockERC20 usdc;
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    string constant URI = "ipfs://card";
    uint256 key;
    bytes32[] proof;
    GunplaCard.CardTraits traits;
    GunplaCardV2.Permit permit;

    function setUp() public {
        (,key) = makeAddrAndKey("test issuer");
        usdc = new MockERC20("USDC","USDC",100e6,alice);
        GunplaCard original = GunplaCard(address(new ERC1967Proxy(
            address(new GunplaCard()), abi.encodeCall(GunplaCard.initialize,(address(this),address(usdc),2e6,5e6))
        )));
        original.setMintPhase(GunplaCard.MintPhase.PUBLIC);
        original.setTierPrice(1,1e6);
        original.setMerkleRoot(keccak256(abi.encodePacked(alice,uint8(1))));
        original.setWhitelistMintCap(1);
        traits.name = "Frame";
        traits.hp = 500;
        vm.startPrank(alice);
        usdc.approve(address(original),100e6);
        original.mintCard(alice,"ipfs://old",traits);
        vm.stopPrank();
        original.setMintPhase(GunplaCard.MintPhase.PAUSED);
        original.upgradeToAndCall(address(new GunplaCardV2()),abi.encodeCall(GunplaCardV2.initializeV2,(vm.addr(key))));
        card = GunplaCardV2(address(original));
        assertEq(uint8(card.mintPhase()),0);
        card.setMintPhase(GunplaCard.MintPhase.PUBLIC);
        permit = issue(1);
    }

    function issue(uint256 id) internal returns (GunplaCardV2.Permit memory) {
        uint256 deadline = block.timestamp+3600;
        bytes32 digest = card.mintDigest(alice,URI,traits,bytes32(id),deadline);
        (uint8 v,bytes32 r,bytes32 s) = vm.sign(key,digest);
        return GunplaCardV2.Permit(bytes32(id),deadline,abi.encodePacked(r,s,v));
    }

    function buy() internal returns (uint256) {
        return card.mintAuthorized(URI,traits,permit,GunplaCardV2.Route.Public,0,proof,2e6);
    }

    function test_preserveStorageAndRedeemOnce() public {
        assertEq(card.ownerOf(1),alice);
        assertEq(card.tokenURI(1),"ipfs://old");
        assertEq(card.getTraits(1).hp,500);
        assertEq(card.owner(),address(this));
        assertEq(card.cosmeticPriceUsdc(),5e6);
        vm.startPrank(alice);
        assertEq(buy(),2);
        assertEq(card.getTraits(2).hp,500);
        assertEq(usdc.balanceOf(alice),96e6);
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        card.mintAuthorized(URI,traits,permit,GunplaCardV2.Route.Whitelist,1,proof,1e6);
        vm.stopPrank();
    }

    function test_noLegacyRoute() public {
        vm.startPrank(alice);
        vm.expectRevert(GunplaCardV2.UnsignedMint.selector);
        card.mintCard(alice,URI,traits);
        vm.expectRevert(GunplaCardV2.UnsignedMint.selector);
        card.mintCardWhitelist(alice,URI,traits,1,proof);
        vm.expectRevert(GunplaCardV2.UnsignedMint.selector);
        card.mintCardAutoVip(alice,URI,traits);
        vm.stopPrank();
    }

    function test_authorizationBindsPayerURIAndAllTraits() public {
        vm.prank(bob);
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
        vm.startPrank(alice);
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        card.mintAuthorized("ipfs://other",traits,permit,GunplaCardV2.Route.Public,0,proof,2e6);
        traits.rarity=4;
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
        traits.rarity=0;
        traits.hp++;
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
        assertFalse(card.redeemed(permit.id));
        assertEq(usdc.balanceOf(alice),98e6);
        vm.stopPrank();
    }

    function test_domainDeadlineAndRotation() public {
        uint256 chain = block.chainid;
        vm.chainId(chain+1);
        vm.prank(alice);
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
        vm.chainId(chain);
        vm.prank(bob);
        vm.expectRevert();
        card.setMintSigner(bob);
        vm.expectRevert();
        card.initializeV2(bob);
        card.setMintSigner(bob);
        vm.prank(alice);
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
        card.setMintSigner(vm.addr(key));
        vm.warp(permit.deadline);
        vm.prank(alice);
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
    }

    function test_failedPaymentAndQuoteDoNotSpendPermit() public {
        card.setMintPrice(3e6);
        vm.prank(alice);
        vm.expectRevert(GunplaCardV2.QuoteChanged.selector);
        buy();
        card.setMintPrice(2e6);
        vm.startPrank(alice);
        usdc.approve(address(card),0);
        vm.expectRevert();
        buy();
        assertFalse(card.redeemed(permit.id));
        usdc.approve(address(card),2e6);
        assertEq(buy(),2);
        vm.stopPrank();
    }

    function test_whitelistAndAutoVipRetainEligibilityRules() public {
        vm.prank(alice);
        card.mintAuthorized(URI,traits,permit,GunplaCardV2.Route.Whitelist,1,proof,1e6);
        assertEq(card.whitelistMintCount(alice),1);
        permit = issue(2);
        vm.prank(alice);
        vm.expectRevert("GunplaCard: mint cap reached");
        card.mintAuthorized(URI,traits,permit,GunplaCardV2.Route.Whitelist,1,proof,1e6);
        vm.mockCall(0x7EFDd2724910eD0e0614FA0c084eABD30c644C1D,abi.encodeWithSignature("balanceOf(address)",alice),abi.encode(uint256(1)));
        vm.prank(alice);
        card.mintAuthorized(URI,traits,permit,GunplaCardV2.Route.AutoVip,0,proof,1e6);
        assertEq(usdc.balanceOf(alice),96e6);
    }

    function test_activeMigrationRevertsAtomically() public {
        GunplaCard original = GunplaCard(address(new ERC1967Proxy(
            address(new GunplaCard()), abi.encodeCall(GunplaCard.initialize,(address(this),address(usdc),1e6,5e6))
        )));
        original.setMintPhase(GunplaCard.MintPhase.PUBLIC);
        GunplaCardV2 next = new GunplaCardV2();
        bytes memory init = abi.encodeCall(GunplaCardV2.initializeV2,(vm.addr(key)));
        vm.expectRevert("Pause minting first");
        original.upgradeToAndCall(address(next),init);
        assertEq(uint8(original.mintPhase()),2);
        vm.expectRevert();
        GunplaCardV2(address(original)).mintSigner();
        original.setMintPhase(GunplaCard.MintPhase.PAUSED);
        original.upgradeToAndCall(address(next),init);
        assertEq(original.mintPriceUsdc(),1e6);
        assertEq(uint8(original.mintPhase()),0);
    }

    function test_signerCannotBecomeOwnerAndNewOwnerCannotSign() public {
        address signer = card.mintSigner();
        vm.expectRevert("Dedicated signer required");
        card.transferOwnership(signer);
        assertEq(card.owner(), address(this));
        assertEq(card.mintSigner(), signer);

        card.transferOwnership(bob);
        assertEq(card.owner(), bob);
        vm.startPrank(bob);
        vm.expectRevert("Dedicated signer required");
        card.setMintSigner(bob);
        card.setMintSigner(alice);
        vm.expectRevert("Dedicated signer required");
        card.transferOwnership(alice);
        assertEq(card.owner(), bob);
        assertEq(card.mintSigner(), alice);
        vm.stopPrank();
    }

    function test_ownerCanTransferWhileIssuanceSuspended() public {
        card.setMintSigner(address(0));
        card.transferOwnership(bob);
        assertEq(card.owner(), bob);
        assertEq(card.mintSigner(), address(0));
    }

    function test_noContractOrOwnerSignerAndEmergencyStop() public {
        vm.expectRevert("Dedicated signer required");
        card.setMintSigner(address(this));
        vm.expectRevert("Dedicated signer required");
        card.setMintSigner(address(usdc));
        card.setMintSigner(address(0));
        vm.prank(alice);
        vm.expectRevert(GunplaCardV2.InvalidPermit.selector);
        buy();
        assertFalse(card.redeemed(permit.id));
    }
}
