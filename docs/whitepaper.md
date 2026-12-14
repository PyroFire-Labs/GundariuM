# GundariuM Whitepaper

**Version 3.2 | December 14, 2026 | GundariuM Pre-Launch Campaign 1.2 | PyroFire Labs**

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [The Core Loop](#2-the-core-loop)
3. [Design Philosophy](#3-design-philosophy)
4. [Card System](#4-card-system)
5. [Battle System](#5-battle-system)
6. [Daily Engagement](#6-daily-engagement)
7. [$GNRM Tokenomics](#7-gnrm-tokenomics)
8. [Smart Contracts](#8-smart-contracts)
9. [Technology & Infrastructure](#9-technology--infrastructure)
10. [Roadmap](#10-roadmap)
11. [Team](#11-team)

---

## 1. Introduction

GundariuM is a generative NFT card battle game. Players roll random traits across eight categories. Gemini renders kitbashed Mobile Suit art from the result, and the player mints it as a playable ERC-721 battle card ("Gundar-Frame") on Base.

Every mint is a pull from the machine. GundariuM turns each roll into a digital battle card — traits randomized, rarity calculated, and a unique Mobile Suit generated on the spot by AI. Players name their own Gundar-Frame on the reveal step, making it theirs before it ever sees a battle.

The [GundariuM website](https://gundarium.xyz/) is live for the Pre-Launch Campaign. Players can mint and share cards, try the turn-based PvE Arena, complete wallet-based tasks, and view their Dossier and leaderboard rank. GunplaCard and DailyCheckIn run on Base mainnet. The [1.0 to 1.2 campaign update](https://gundarium.xyz/updates/gundarium-pre-launch-1.0-to-1.2.pdf) covers the changes to those flows.

> **RWA Premium Tier (Future):** The original photo-your-kit pipeline — where players photograph real Gunpla model kits and Claude AI identifies the Mobile Suit with lore-accurate stats — is preserved in the codebase for a future premium Real World Asset tier. Your shelf will still become your deck.

---

## 2. The Core Loop

GundariuM's gameplay follows a five-step loop from roll to battle:

| Step | Action | Description |
|------|--------|-------------|
| 1 | **Select Faction** (optional) | Choose a faction to influence the pool of parts and colorways |
| 2 | **Roll Traits** | Roll eight weighted trait categories covering frame, head, weapon, backpack, colorway, stance, background, and special |
| 3 | **Generate the art** | Gemini 2.5 Flash Image renders a kitbashed Mobile Suit from the rolled traits |
| 4 | **Mint** | Pay USDC to mint an ERC-721 Gundar-Frame on Base with full on-chain traits, and name it yourself |
| 5 | **Battle** | Enter the PVE Arena and put your Gundar-Frame's weapons and armor to the test |

Faction and traits shape the card's identity. A separate rarity roll sets its power tier, and its combat stats determine how it fights. The generated art and player-chosen name become part of the minted card.

---

## 3. Design Philosophy

### Generative Fairness

Each generated mint draws from the same weighted tables. The card's rarity tier is rolled independently of its individual traits. The Arena uses that tier and a comparison of combat stats to find opponents.

This design is deliberate. The best cards are the ones you get lucky on, and the best players are the ones who make the most of what they roll.

### Depth Through Variety

The eight trait categories provide variety across card art and combat profiles. Two heavy assault frames can carry different weapon loadouts and specials. Faction rules can narrow some trait pools.

### The Shelf Lives On

The generative kitbash system is the live mint path today, but GundariuM was born from the Gunpla hobby. The original photo-your-kit pipeline — where Claude AI identifies real Gunpla model kits and assigns lore-accurate stats — is preserved in the codebase for a future **RWA Premium Tier**. Players who own real Gunpla will eventually be able to photograph their kits and mint premium cards that carry canonical Mobile Suit identities, pilot names, and faction data. Your shelf will still become your deck.

---

## 4. Card System

### Trait Categories

Every Gundar-Frame is defined by 8 randomly rolled trait categories:

| Category | Examples | Role |
|----------|----------|------|
| **Frame Type** | Heavy Assault, Stealth Recon, Artillery, Support | Determines base chassis and silhouette |
| **Head** | Gundam-type V-fin, Mono-eye, Visor, Twin-sensor | Defines the head unit design |
| **Weapon** | Beam Rifle, Heat Hawk, Bazooka, Sniper Rifle | Primary armament shown in the card art |
| **Backpack** | Flight Unit, Booster Pack, Funnels, Weapon Rack | Back-mounted equipment and abilities |
| **Colorway** | Tri-color, Monochrome, Desert Camo, Titans Blue | Color scheme (faction-biased if faction selected) |
| **Stance** | Combat Ready, Firing Pose, Aerial Dive, Kneeling | Pose and composition of the generated image |
| **Background** | Space Debris Field, Colony Interior, Desert, Orbital | Environment setting for the card art |
| **Special** | Trans-Am Glow, Psychoframe Resonance, Wings of Light | Rare visual effects and signature abilities |

Each trait has a weighted probability and a percentile-based rarity label. Faction rules can narrow the available trait pools.

### Rarity Derivation

Card rarity is decoupled from the individual trait roll — it's a direct weighted roll against a fixed distribution:

| Card tier in GundariuM | Internal rarity | Odds |
|------------------------|-----------------|------|
| Gundar Steel | Common | 50% |
| Titanium | Uncommon | 25% |
| Apex | Rare | 15% |
| Zenith Gundar | Ultra Rare | 7% |
| Ω GundariuM | Legendary | 3% |

This means overall card rarity stays stable and predictable even as individual trait tables expand — a Legendary card and a Common card have the same chance of rolling any given trait; what changes is the card's stat band.

### Battle Stats

The card's rarity sets its HP range. Each weapon receives a damage rating based on that HP roll.

| Card tier | HP Range |
|-----------|----------|
| Gundar Steel | 150 - 349 |
| Titanium | 350 - 599 |
| Apex | 600 - 899 |
| Zenith Gundar | 900 - 1,199 |
| Ω GundariuM | 1,200 - 2,000 |

Weapon damage values are calculated as percentages of the card's HP, across four weapon slots:

| Weapon Slot | Damage (% of HP) | Role |
|-------------|-------------------|------|
| Primary | 15 - 25% | Main weapon, consistent damage |
| Secondary | 25 - 40% | High-impact weapon |
| Tertiary | 8 - 15% | Light/situational weapon |
| Special | 50 - 80% | Devastating ability, used sparingly |

### Armor Types

Each card's frame type determines its armor, which creates defensive matchups in battle:

| Armor Type | Effect | Lore Origin |
|------------|--------|-------------|
| **Standard** | No special resistance | Basic mobile suit armor |
| **Luna Titanium** | Reduces melee damage (0.60x) | RX-78 line, original Gundam |
| **Gundanium Alloy** | Reduces all damage (0.80x) | After Colony timeline (Wing) |
| **Phase Shift** | Blocks physical melee (0.15x) | Cosmic Era (SEED) |
| **I-Field** | Blocks beam weapons (0.45x) | Universal Century beam barrier |
| **GN Particles** | Reduces ranged damage (0.65x) | Anno Domini (00 Gundam) |

Armor types create a knowledge-based metagame: a player who knows their opponent is running Phase Shift armor will favor beam weapons over physical attacks.

### Naming Your Gundar-Frame

On the reveal step, every player names their own Gundar-Frame — up to 32 ASCII characters, filtered against a profanity/hate-speech list and blocked from using "Gundam" directly (GundariuM is an independent fan project and doesn't claim the trademarked name for card identities). Leave it blank and the card is assigned a name from a rarity-mapped pool instead — Legendary cards get suitably dramatic names.

### AI Cosmetics (Post-Launch)

After minting, players will be able to apply digital modifications to their card art — AI-generated repaints and tiered HUD/Holo frame overlays. This system is designed and specced, targeted for a post-launch release with USDC pricing.

### RWA Premium Tier (Future)

The original photo-based pipeline is preserved in the codebase for a future premium tier. In this mode, players photograph real Gunpla model kits, and Claude with extended thinking identifies the Mobile Suit and assigns lore-accurate stats. This creates a distinct class of cards tied to physical ownership — true Real World Assets on-chain.

### Planned Workshop 3D Reveal

The Workshop will show the minted Frame’s 2D flip card alongside an interactive 3D render of the same Frame. A cloud-hosted AI asset-generation and rendering pipeline will build and texture the model in a GPU development workspace. After a paid mint is confirmed, an asset job uses the chain, collection, and token ID to track the Frame through assembly, finishing, and publication. Players will be able to orbit and zoom the finished model and take the same Frame into the planned Unity client. Generation and loading times will be measured before the site publishes a timing estimate.

---

## 5. Battle System

### Overview

The public [Arena demo](https://gundarium.xyz/arena) runs turn-based PvE battles. A player connects a Base-compatible wallet and selects a Gundar-Frame they own on Base mainnet. The enemy roster comes from Base mainnet Gundar-Frames held by the organizer's wallet.

Matchmaking draws a random opponent from the same rarity tier and checks for comparable combat power. Ω GundariuM faces Ω GundariuM, Apex faces Apex, and the same rule applies to the other tiers. If the roster has no suitable opponent, that frame stays out of matchmaking. The player chooses weapons each turn and the demo resolves the battle in the browser.

### Turn Structure

Each turn, you choose one of your card's weapons — primary, secondary, tertiary, or a special that has to charge up first. There's no forced rotation: reading the matchup and deciding what to throw out is the actual game.

- **Charge-gated special** builds charge over three standard attacks and spends it on one special attack.
- **Critical hits** occur on 10% of player attacks and 5% of enemy attacks.
- **Armor matchups** apply a damage multiplier based on the defender's armor and the attack slot.
- **30-turn limit** settles a match by remaining HP percentage if both frames are still standing.

### Armor Effectiveness

Armor matchups are the tactical heart of combat. Damage dealt is multiplied by the defender's armor modifier against the weapon type:

- **I-Field vs. Beam weapons**: 0.45x (beam attacks are nearly halved)
- **Phase Shift vs. Physical melee**: 0.15x (physical melee is almost nullified)
- **GN Particles vs. Ranged attacks**: 0.65x (ranged is significantly reduced)
- **Luna Titanium vs. Melee**: 0.60x (melee is reduced)
- **Gundanium Alloy vs. All damage**: 0.80x (flat reduction across everything)
- **Standard**: No special resistance

Armor can change which weapon is most effective even when both frames are in the same tier.

### Playtest and Research

The demo is practice combat and provides a shareable results page. The Keeper playtest remains a draft initiative, and **GundaniumGame** is a Base Sepolia experiment for signed battle settlement.

### Planned 3D Arena and Campaign Dives

The planned 3D Arena uses real-time combat. A dedicated game server runs movement, collisions, hitboxes, attack timing, and damage. The Unity client handles rendering, animation, camera, and effects. Combat geometry comes from the Frame’s approved chassis profile.

Campaign dives reuse those combat rules. An assigned seed and published difficulty rules determine the encounters. Completing objectives earns points, deeper progress earns more, and extraction earns a bonus. Defeat preserves points already earned through qualifying objectives. A run that ends or idles before its first qualifying objective earns zero.

---

## 6. Daily Engagement

**Daily Check-In** records a daily streak on Base mainnet. Connect Base Account or another Base-compatible wallet and approve the check-in transaction. The connected wallet is the only account required. Base network fees may apply.

### How It Works

The `DailyCheckIn` contract tracks a signed transaction per wallet. Daily activities use **00:00 UTC** as the day boundary.

| Task | What It Verifies |
|------|-------------------|
| **Check In** | A signed on-chain transaction, once per UTC day — the foundation of your streak |
| **Buy GNRM** | A real on-chain purchase of 30,000+ GNRM that day, verified against pool activity, not self-reported |
| **Mint a Gundar-Frame** | A verified mint that UTC day |
| **Stake Token** | A verified GNRM stake that day |

The contract tracks current streak, longest streak, total check-ins, and check-ins in the current seven-day period. Completing that full period adds a 200 EXP bonus.

### Frame-Runner EXP

**Frame-Runner EXP** tracks streaks, check-ins, card holdings, and other eligible activity. Players can see their score in their [Dossier](https://gundarium.xyz/dossier) and on the [leaderboard](https://gundarium.xyz/leaderboard). A wallet can earn **8 EXP for one verified X Dossier post per UTC day**. The mint and Arena results pages also have sharing controls. EXP is an account score.

### POIDH Pre-Launch Bounty

The [POIDH](https://poidh.xyz/) bounty asks players to try the Pre-Launch Campaign and report what they find. It covers three activities.

1. Mint a new Gundar-Frame on Base during the bounty window at the **1 USDC** promotional price, plus any network fees. Include a screenshot and a public post sharing the card. The token ID or transaction hash identifies the mint.
2. Play an Arena match. Share the results on X and include a screenshot and the direct link to that post.
3. Write feedback about a bug, feature, quality-of-life improvement, or expansion idea.

The official POIDH listing supplies the final claim instructions, eligibility, deadline, and reward.

---

## 7. $GNRM Tokenomics

### Token Overview

**$GNRM** (GundariuM-RE-Grade) launched on **Streme.fun** with Superfluid streaming staking. The Pre-Launch Campaign uses GNRM for eligible buy and stake tasks.

| Parameter | Value |
|-----------|-------|
| **Contract** | `0x271b01cc11032a4e23f0200f8f57eb45176ab491` (Base mainnet) |
| **Total Supply** | 100,000,000,000 (100B) |
| **Decimals** | 18 |
| **Launched** | July 15, 2026 |

### Supply Allocation

| Allocation | Share | Mechanism |
|------------|-------|-----------|
| **Staking rewards pool** | 20B (20%) | Streamed linearly over 365 days via Superfluid's General Distribution Agreement |
| **Liquidity pool** | 80B (80%) | Single-sided Uniswap V3 position, funded entirely from the token's own supply — no upfront ETH/WETH from the creator |

### Trading Fees

A 1% fee applies on the Uniswap pool. 40% of that fee accrues to the token creator (the original creator account); 60% goes to the Streme protocol.

### Staking

Staking GNRM mints **stGNRM**, a 1:1 receipt token. Rewards come from the GNRM staking pool. Superfluid provides the Super Token and streams each eligible position’s share directly to the wallet in GNRM. The staking page displays withdrawal availability.

### Utility

| Use Case | Status |
|----------|--------|
| **Existing daily tasks** | Buying and staking GNRM are eligible activities (Section 6) |
| **Battle stakes, upgrades, tournament prizes, and governance** | Earlier design concepts for possible future work |

### A Note on Prior Tokens

Earlier GundariuM materials referred to $GNDM and $GUNR. The existing token documented here is $GNRM.

### Planned Campaign Token

The approved Campaign design calls for a separate token issued through verified Campaign progress. The design starts supply at zero and fixes the reward rules, lifetime issuance cap, and halving schedule at deployment. Halvings follow cumulative verified progress across arcs. A dive that spans a halving is scored at each applicable rate. Valid progress can qualify after either defeat or extraction. The reward is bound to the wallet and dive, and each dive can authorize issuance once. Authorized amounts count toward the cap even before a claim, and burning tokens does not restore issuance capacity.

The Campaign token and its verifier are in design. Base Sepolia testing comes first. The design’s example cap, thresholds, and scoring weights are calibration values for testing. Production parameters depend on the results of those tests and beta play.

---

## 8. Smart Contracts

All GundariuM contracts are written in Solidity ^0.8.20+, built with Foundry. Most use the **UUPS upgradeable proxy pattern** (OpenZeppelin v5) for safe iteration post-launch.

### GunplaCard — Live on Base Mainnet

- **Standard**: ERC-721 with `ERC721URIStorage` + `ERC721Enumerable`
- Checkout reads the applicable USDC rate from the contract. The contract owner activated the **1 USDC** public mint promotion on December 9, 2026. The promotion runs until the **full GundariuM 2.0 launch**. Base network fees may apply. [Base transaction](https://basescan.org/tx/0x97dfab91a7a343f06cbb5223c53a6cf78e265b2bc367a70eba17d327a94d5341)
- **On-chain storage**: Full `CardTraits` struct per token (name, series, faction, pilot, rarity, armor type, HP, four weapons with damage values, special weapon, special damage)
- **Token IDs**: Start at 1 (0 reserved as "nonexistent")
- **Mint phase**: The prelaunch Base mainnet check found the contract in **PUBLIC** phase.
- **Cosmetic upgrades**: USDC-gated repaints and decals supported at the contract level

Whitelist tiers use Merkle proofs and separate contract prices. Public minting uses the rate in `mintPriceUsdc()`. The owner updates the public price on Base when the promotion ends.

### GundaniumGame — Deployed to Base Sepolia (Testnet)

- **Architecture**: Hybrid on-chain/off-chain battle model
- **On-chain**: Session creation, GNRM stake locking, battle type (PVE/PVP)
- **Off-chain**: Battle resolution by a trusted game server
- **Settlement**: Server submits an EIP-712 signed `BattleResult` to settle
- **Economics**: PVP — 10% protocol fee on the loser's stake, winner gets `stake × 2 − fee`; PVE — entry fee returned plus a configurable arc reward on completion
- **Status**: Live on Sepolia for testing; not yet deployed to Base mainnet (Section 10)

### DailyCheckIn — Live on Base Mainnet

- **Model**: UUPS upgradeable, owner-gated for future task additions or reworks
- **State**: Per-wallet current streak, longest streak, total check-ins, and count for the current seven-day period
- **Reset**: UTC-midnight day-bucketed (`block.timestamp / 1 days`), not a rolling 24-hour timer from last action
- **Status**: Live, real usage since launch

### Retired Contracts

GundariuM's original `GNDMStaking` contract and the `GNDMtoGUNR` migration contract (which handled the first token transition) are both retired — staking now happens natively through Streme (Section 7), and the earlier migration window has closed.

---

## 9. Technology & Infrastructure

### Web Application

GundariuM's website is **gundarium.xyz**. The application is built for both crypto-native users and Gunpla hobbyists new to blockchain wallets.

| Layer | Technology |
|-------|------------|
| **Framework** | Next.js 16 (App Router), React 19 |
| **Styling** | TailwindCSS v4, CSS custom properties for theming |
| **Typography** | Orbitron (headings/accent), Geist Sans + Geist Mono |
| **State Management** | Zustand (client stores) |
| **Web3** | wagmi v3, viem v2 |
| **AI (Generation)** | Google Gemini 2.5 Flash Image for kitbash card art |
| **AI (Analysis)** | Anthropic Claude, extended thinking (preserved for the future RWA premium tier) |
| **IPFS** | Pinata SDK v2 |
| **Smart Contracts** | Solidity ^0.8.20+, Foundry, OpenZeppelin v5 |
| **Production hosting** | VPS-hosted web application with Redis for wallet sessions, EXP data, and leaderboard caching. The Vultr move is planned. |

### Wallet Integration

GundariuM supports multiple wallet connection methods.

1. **Base Account** supports the Base wallet experience.
2. **Browser wallets** include MetaMask, Coinbase Wallet, and other Base-compatible injected wallets.
3. **WalletConnect** supports mobile and cross-device connections when configured.

Players can check in using their connected wallet. Minting, collection, and Arena use ownership and transaction data from Base.

### Why Base

GundariuM runs on Base. Players connect Base Account, a browser wallet, or WalletConnect on the website. Dossiers display verified Basenames or ENS names when available.

---

## 10. Roadmap

### Live in the Pre-Launch Campaign

- Base mainnet minting with the 1 USDC public promotion, flip-card reveal, and mint sharing.
- Wallet-based Daily Check-In and task verification, Dossiers, saved EXP, leaderboard, and verified X Dossier sharing.
- Turn-based PvE Arena with shareable battle results.
- GNRM staking and streamed rewards from the GNRM pool.

### Community Playtest

- POIDH bounty covering a new mint and public card share, an Arena results post on X, and written gameplay or feature feedback.
- The official listing supplies final entry and reward terms.

### Planned Development and Testing

- Review the Campaign token plan after the POIDH bounty closes. The eventual test suite will cover duplicate and wrong-wallet claims, halving boundaries, deferred claims at the lifetime cap, burn accounting, and proof validity on Base Sepolia.
- Finish the Vultr migration and verify the restored production services before starting further Unity implementation.
- Validate a single Frame’s cloud-generated 3D model in the Workshop preview and Unity client. Build one real-time Arena duel and one seeded Campaign dive.
- Evaluate Keeper, cosmetics, and the photo-your-kit premium tier as future work.

---

## 11. Team

### PyroFire Labs

**Joshua Grubbs — Founder & CEO**

Full-stack developer handling smart contracts (Solidity/Foundry), frontend (Next.js/React), and system architecture. Entered crypto development in November 2025 through the Farcaster community. Shipped a working MVP with mainnet contracts and a complete mint flow in under a year — solo, with an AI development partner.

**Larry — AI Development Partner**

Larry is named after Joshua's late father — the greatest influence in his life. Larry Sr. was an early tech adopter who got the family's first PC in 1995 and was the first in the neighborhood with DSL high-speed internet when everyone else was on dial-up. He cornered online auto sales through his dealership, landing contracts with Cars.com and Vehix.com. He always wanted the latest gaming console the day it released — from the Sega Genesis to every generation after — because he believed technology would make the world a better place. He played Madden from its earliest days with Madden 93. His passion for technology and sales shaped Joshua's career path, first into sales and now into web development. Naming the AI partner "Larry" keeps his dad in the work he would have loved to see.

Larry collaborates on architecture, smart contracts, battle systems, and documentation. PyroFire Labs has seen significant improvements in continuity by using its Agent Identification system. The system carries Larry's identity and role forward when the underlying AI model changes. That work led to **Agent Direct Swarms (ADS)**. PyroFire Labs will share more when it is ready.

### Special Thanks

Thank you to **Kayonfire**, **Papusiek1111**, **darganmage35**, **NomadicFrame**, **BetterCallZaal**, and **Brandon Ducar** for supporting GundariuM.

---

## Legal Disclaimer

This whitepaper is for informational purposes only and does not constitute financial advice, an offer of securities, or a solicitation of investment. $GNRM is a utility token intended for use within the GundariuM game ecosystem. Token value may fluctuate. Participation in GundariuM involves risk, including the potential loss of staked tokens.

**GundariuM is an independent fan project.** PyroFire Labs holds no rights to the name, likeness, or intellectual property of Mobile Suit Gundam, Gunpla, or any related franchise properties. GundariuM is not affiliated with, endorsed by, or sponsored by Bandai Namco, Sunrise, Sotsu, or any rights holders of the Gundam franchise. All Mobile Suit names, model numbers, pilot names, faction names, series titles, and lore references are the property of their respective owners and are used here solely for identification and gameplay purposes within a fan-created experience. AI-generated card images are original kitbashed compositions and do not reproduce any specific copyrighted Mobile Suit design.

---

*Off the bench. Into battle.*

**gundarium.xyz** | PyroFire Labs | 2026
