// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GunplaCard} from "./GunplaCard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @notice Self-mint only. All routes require an authenticated server roll.
/// @dev Append-only storage. Install with upgradeToAndCall and initializeV2.
contract GunplaCardV2 is GunplaCard {
    address public mintSigner;
    mapping(bytes32 => bool) public redeemed;

    enum Route { Public, Whitelist, AutoVip }
    struct Permit {
        bytes32 id;
        uint256 deadline;
        bytes signature;
    }

    event MintSignerChanged(address indexed signer);
    event PermitRedeemed(bytes32 indexed id, uint256 indexed tokenId);
    error UnsignedMint();
    error InvalidPermit();
    error QuoteChanged();

    function initializeV2(address signer) external onlyOwner reinitializer(2) {
        require(mintPhase == MintPhase.PAUSED, "Pause minting first");
        require(signer != address(0), "Signer required");
        setMintSigner(signer);
    }

    // A zero signer suspends issuance without altering the current phase.
    function setMintSigner(address signer) public onlyOwner {
        require(signer != owner() && signer != address(this) && signer.code.length == 0, "Dedicated signer required");
        mintSigner = signer;
        emit MintSignerChanged(signer);
    }

    // Keep the two roles separate even when ownership changes after signer setup.
    function _transferOwnership(address newOwner) internal override {
        require(newOwner == address(0) || newOwner != mintSigner, "Dedicated signer required");
        super._transferOwnership(newOwner);
    }

    function mintCard(address, string calldata, CardTraits calldata)
        public pure override returns (uint256) { revert UnsignedMint(); }

    function mintCardWhitelist(address, string calldata, CardTraits calldata, uint8, bytes32[] calldata)
        public pure override returns (uint256) { revert UnsignedMint(); }

    function mintCardAutoVip(address, string calldata, CardTraits calldata)
        public pure override returns (uint256) { revert UnsignedMint(); }

    function mintDigest(address recipient, string calldata uri, CardTraits calldata traits, bytes32 id, uint256 deadline)
        public view returns (bytes32)
    {
        bytes32 domain = keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("GundariuM Mint"), keccak256("2"), block.chainid, address(this)
        ));
        bytes32 data = keccak256(abi.encode(
            keccak256("Mint(address recipient,bytes32 uriHash,bytes32 traitsHash,bytes32 id,uint256 deadline)"),
            recipient, keccak256(bytes(uri)), keccak256(abi.encode(traits)), id, deadline
        ));
        return MessageHashUtils.toTypedDataHash(domain, data);
    }

    /// @dev The signer authorizes only the collectible. Eligibility and the
    /// actual price are checked on chain, including the buyer's exact quote.
    function mintAuthorized(string calldata uri, CardTraits calldata traits, Permit calldata permit,
        Route route, uint8 tier, bytes32[] calldata proof, uint256 expectedPrice)
        external returns (uint256 tokenId)
    {
        if (mintSigner == address(0) || permit.id == 0 || redeemed[permit.id] ||
            block.timestamp >= permit.deadline) revert InvalidPermit();
        bytes32 digest = mintDigest(msg.sender, uri, traits, permit.id, permit.deadline);
        if (ECDSA.recover(digest, permit.signature) != mintSigner) revert InvalidPermit();
        uint256 price = route == Route.Public ? mintPriceUsdc : tierPrice[route == Route.AutoVip ? 1 : tier];
        if (price == 0 || price != expectedPrice) revert QuoteChanged();
        redeemed[permit.id] = true;
        if (route == Route.Public) tokenId = super.mintCard(msg.sender, uri, traits);
        else if (route == Route.Whitelist) tokenId = super.mintCardWhitelist(msg.sender, uri, traits, tier, proof);
        else tokenId = super.mintCardAutoVip(msg.sender, uri, traits);
        emit PermitRedeemed(permit.id, tokenId);
    }
}
