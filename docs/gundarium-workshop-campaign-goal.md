# GundariuMGame-DevWorkshop+CampaignMining-GOAL

**Design brief · December 14, 2026**

**Checkpoint status** — Joshua locked the game design on December 14, 2026. This file preserves the approved design brief. See the [development checkpoint](gundarium-development-checkpoint.md) for current implementation and the [server requirements and purchase plan](gundarium-server-requirements-and-purchase-plan.md) for current hosting and purchasing decisions. Provider rates and availability quoted in this brief are historical design inputs.

GundariuM players mint a Gundar-Frame, watch it assemble beside its 2D card, and take that same Frame into real-time 3D Arena battles and procedural Campaign dives. Every unique dive that makes verified progress earns newly issued Campaign tokens, including runs that end in defeat. Deeper progress earns more, and extraction earns a bonus. A fixed lifetime cap and an immutable halving schedule govern issuance.

The local Unity 6.3 playtest has Gundar-1 and White Knight models, a seeded tactical battle, and visual movement. Real-time combat, the automated mint reveal, Campaign verification, and the reward contract are goals of this design. The checkout was on `main` at `d369ab798241c3e1be92c66c5271c7d9e3202ccf` when the existing Frame models and Arena scene were inspected. Unity playtest (`unity/README.md` in the local Unity checkout) · Blender sources and Frame references (`unity/Art/README.md` in the local Unity checkout)

## 1. Development and hosting

Use macOS or Ubuntu for day-to-day development with Bash or zsh, Unity 6.3 LTS, Blender, Git, and the web toolchain. Start on the Mac if it handles the Arena viewport. If a remote desktop is useful, trial an Ubuntu 24.04 GPU workstation in a U.S. region and measure input latency from Illinois. Keep the Unity project version and build profiles in Git so either workstation can open the same project. Use an on-demand Windows build and QA environment when validating a Windows release or targeting the Windows IL2CPP toolchain. [Unity 6.3 requirements](https://docs.unity.com/en-us/engine/6000.3/manual/get-started/install-and-upgrade/getting-started-installing-unity/system-requirements) · [Unity command-line builds](https://docs.unity.com/en-us/engine/6000.3/manual/building-and-publishing/build-command-line)

| Workload | Proposed home | Responsibility |
| --- | --- | --- |
| Workshop and game distribution | GundariuM website with object storage and a CDN | Mint flow, card and 3D preview, versioned downloadable client, and published Frame assets. The Unity client renders play on the player's device. |
| Game and service hosting | A small Linux CPU VPS for the private playtest | A headless Unity server for matches and dives, with a service for sessions, jobs, and durable run records. Split those workloads when measurements justify it. |
| Asset generation | On-demand Linux NVIDIA GPU | Generate and texture new mech meshes. Upload finished assets so the worker can stop when the queue clears. |
| Proof generation and claims | Prover offchain, fixed verifier and claim contract on Base | Prove eligible Campaign progress and settle rewards. Benchmark this workload separately from live gameplay and asset generation. |

The UpCloud trial VPS is a candidate for a private CPU game server or job coordinator. Start with one region and load-test match and dive concurrency, simulation tick time, CPU, and memory before sizing production. Unity's Linux Dedicated Server build runs headless and strips graphics and audio work from the server. UpCloud lists a Starter plan with 2 vCPUs and 4 GB RAM at **$14/month** as a paid CPU test baseline. [Unity Dedicated Server builds](https://docs.unity.com/en-us/engine/6000.3/manual/platform-specific/dedicated-server/build) · [Server build optimizations](https://docs.unity.com/en-us/engine/6000.3/manual/platform-specific/dedicated-server/get-started/optimizations) · [UpCloud pricing](https://upcloud.com/global/pricing/)

### GPU spending and shutdown

UpCloud's public GPU locations are in Finland and Sweden. They are candidates for batch jobs. A U.S. interactive desktop should be tested separately. UpCloud GPU compute bills by the started hour and ends when the instance reaches the stopped state. Persistent disks and allocated paid IPv4 addresses keep billing. The trial guide excludes GPUs, while an older configuration page mentions Spot trials. Confirm eligibility in the account before budgeting for credits, and export trial VPS data before the trial expires. [GPU setup and locations](https://upcloud.com/docs/guides/get-started-gpu-servers/) · [GPU billing FAQ](https://upcloud.com/docs/products/gpu-servers/faq/) · [Trial terms](https://upcloud.com/docs/getting-started/free-trial/) · [GPU configurations](https://upcloud.com/docs/products/gpu-servers/configurations/)

| UpCloud GPU | On demand | Spot | 120 on-demand hours, compute only |
| --- | ---: | ---: | ---: |
| L4, 24 GB | $0.79/hr | $0.50/hr | $94.80 |
| L40S, 48 GB | $1.39/hr | $0.70/hr | $166.80 |
| RTX PRO 6000, 96 GB | $2.49/hr | $1.25/hr | $298.80 |
| H100, 80 GB | $2.99/hr | $1.50/hr | $358.80 |

These are published USD rates effective December 14, 2026, before tax. A retained 100 GB Standard disk and one paid public IPv4 add about **$17/month** in the example. At 120 hours, the example totals are approximately **$112 for the L4** and **$184 for the L40S**. [December 14 GPU rates](https://upcloud.com/global/pricing/new-gpu-pricing/) · [Storage and IPv4 rates](https://upcloud.com/global/pricing/)

For the first asset benchmark, Runpod listed a 48 GB RTX A6000 at **$0.69/hr**, or **$3.45 for five compute hours**, plus storage. A Vagon Northern Virginia Windows T4 desktop was quoted at **$0.99/hr plus $7.99/month for 75 GB**, or roughly **$67 for 60 hours**. It provides an interactive workstation comparison if needed. Treat published rates as estimates and check the provider's active quote before starting a paid test. [Runpod GPU pricing](https://www.runpod.io/pricing) · [Vagon regional rates](https://vagon.io/region-prices) · [Vagon storage pricing](https://vagon.io/cloud-computer/pricing)

## 2. Workshop and Gundar-Frame mint reveal

1. **Confirm the paid mint.** Read the successful transaction and expected mint event. Start one durable asset job per chain, collection, and token ID, so a refresh or duplicate delivery returns the existing job.
2. **Show both sides of the reveal.** Place the 2D flip card and 3D preview side by side when space allows. Use the matching environment in the preview while the Frame is being assembled, painted, decaled, and top-coated. The intended fast-path message is “Your Gundar-Frame is being assembled, painted, applying decals, and getting top coated. Your new Gundar-Frame will be ready in a few seconds.” Measure before committing to that timing in production. Keep the preview available on reload and give it a longer-running state when a job takes more time.
3. **Generate the Frame.** Use existing image subscriptions for concept art in the pilot and test TRELLIS.2 on Linux, starting with Gundar-1 and White Knight. Use the card art and existing Blender models as the quality baseline. Budget any automated image API usage separately. Start with standard rigs, rigid armor attachments, sockets, and validated per-chassis colliders. Evaluate UniRig for assisted rigging if useful. Hunyuan3D 2.1 is a candidate only after its territorial license is checked against the selected worker region. [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) · [UniRig](https://github.com/VAST-AI-Research/UniRig) · [Hunyuan3D license](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1/blob/main/LICENSE) · [Gemini API billing](https://ai.google.dev/gemini-api/docs/billing)
4. **Reveal the result.** Publish a mobile-friendly GLB with the same Frame identity, paint, and decals the Unity client uses. Preserve the environment as a separate image from the card generation so the Frame can rotate against it with matching lighting and a ground shadow. Let players drag to orbit, zoom with a mouse or trackpad, and pinch to zoom on mobile. [Browser model viewer controls](https://modelviewer.dev/examples/stagingandcameras/index.html)

Begin with a batch GPU test, then use a queue and workers that scale to zero for the test mint flow. Measure from paid confirmation through first interactive render, both warm and cold. Include image generation, startup, mesh generation, rigging, export, upload, and first load. Track cost per Frame that passes visual and gameplay checks, including retries and manual cleanup. Meshy Pro's published monthly rate of **$20** is a baseline for that comparison. Gemini's end-to-end time and per-mint cost estimates still need measurement. [Meshy plan pricing](https://help.meshy.ai/en/articles/12062933-which-meshy-plan-is-right-for-you-free-vs-pro-vs-premium-vs-ultra) · [Runpod Serverless billing](https://docs.runpod.io/serverless/pricing)

## 3. Arena and Campaign delivery

**Arena gameplay.** The Unity client renders movement, animation, camera, audio, and effects. The server runs the authoritative combat rules for movement, arena boundaries, collisions, hitboxes, attack timing, and damage. Shared chassis profiles keep the generated armor and decals consistent with approved combat geometry. The first real-time Arena slice should make positioning, collisions, and attack timing change the outcome in a duel between the existing Frames.

**Campaign dives.** Start each dive with a unique identity, an assigned seed, a selected Frame, and verifiable difficulty rules. Assemble paths, enemies, and encounter modifiers from authored content. Reuse Arena movement and combat foundations. Award credit for completed objectives, additional depth, and extraction. A player who dies keeps the points already earned. Starting a run or idling before the first qualifying objective earns zero.

**Distribution.** Start with the downloadable desktop client from the GundariuM site. The browser preview is the mint and inspection experience. It can run on mobile independently of any mobile Unity game release. For a future storefront, Epic permits qualifying blockchain PC games under its Blockchain Rider and requires a free base offer. Steam's published onboarding excludes apps built on blockchain technology that issue or allow exchange of crypto or NFTs. Desktop development on Linux keeps a Windows build available, and storefront acceptance depends on the build's features and the store's rules at submission. [Epic blockchain guidelines](https://dev.epicgames.com/docs/epic-games-store/requirements-guidelines/distribution-requirements/blockchain) · [Steam onboarding rules](https://partner.steamgames.com/doc/gettingstarted/onboarding)

## 4. Immutable Campaign mining

### Issuance rules

- Start with zero token supply. Every newly created unit comes from a valid Campaign claim. The contract holds no preminted reserve or team allocation.
- Deploy a fixed token and verification path with no upgrade proxy, discretionary mint role, pause, freeze, or clawback. The approved proof program, scoring rules, halving thresholds, and cap are fixed at production deployment. Base has its own protocol governance. [ERC-20 issuance](https://docs.openzeppelin.com/contracts/5.x/erc20-supply) · [Contract upgrades](https://docs.openzeppelin.com/contracts/5.x/learn/upgrading-smart-contracts) · [Base security model](https://www.base.org/blog/secured-in-layers)
- Bind a claim to its unique dive, wallet, chain, contract, and fixed rules. The same proof can authorize a reward once. The first accepted proof fixes the amount and reserves issuance capacity. The claim mints directly to the bound wallet. Verification and claim may be combined, or the player may claim a previously authorized amount later.
- Count all lifetime authorizations against the cap, including unclaimed amounts. A claim consumes its authorization, and a burn never restores issuance capacity. The schedule runs until rewards fall below the smallest token unit. Any rounding remainder stays unissued.

### What a proof must establish

Use a public, deterministic version of the reward-bearing Campaign rules. A proof must validate the run from its bound initial state and assigned seed, replay or otherwise verify the gameplay inputs, and establish the legal objectives, depth, difficulty, and terminal outcome. The onchain verifier checks the proof against the fixed program. Project-controlled signatures are suitable for private test rewards. Production issuance depends on the proof itself. Give players an independently usable way to generate and submit proofs. A valid execution proof establishes legal progress under the rules. Human participation requires separate evidence. [Execution-proof receipts](https://dev.risczero.com/api/3.0/zkvm/receipts)

Keep Unity presentation and reward verification aligned on outcomes. Before choosing a proof stack, test a compact, deterministic simulation for the reward-bearing state. Measure proving time and cost, verify rejection of impossible progress or a mismatched wallet, and confirm that every terminal path, including death, can produce exactly one valid reward. Keep Campaign content changes within the verifier's published rules for shared reward eligibility.

## 5. Campaign arcs and halvings

**Target a 100-day Campaign arc, with 150 days as the maximum.** The arc runs on the published calendar. The halving follows cumulative verified Campaign points. If players reach the threshold early, the rate drops during the arc. If they reach it late, the point total carries into the next arc. Show the arc countdown and the verified points remaining until the next halving.

Use **100 million tokens as the prototype cap** and **5 million verified points per era as the first calibration scenario**. The lifetime cap is a requirement. Its numerical value, the point threshold, and the per-objective scoring weights need beta evidence before production. Bitcoin's reference schedule measures progress in blocks. GundariuM measures it in verified Campaign points. [Bitcoin Core halving interval](https://github.com/bitcoin/bitcoin/blob/master/src/kernel/chainparams.cpp#L1849)

| Era | Reward per verified point | Maximum issuance in era |
| --- | ---: | ---: |
| 1 | 10 tokens | 50 million |
| 2 | 5 tokens | 25 million |
| 3 | 2.5 tokens | 12.5 million |
| 4 | 1.25 tokens | 6.25 million |
| Later eras | Halves each era | Up to 6.25 million combined |

The contract splits a proof's points at an era boundary. A six-point proof with two points left in Era 1 earns **40 tokens**. Two points earn 10 each, and four earn 5 each. The contract locks that amount on proof acceptance and mints only at claim. Under the example threshold, 50,000 verified points per day reaches the first halving in 100 days, and about 33,333 points per day reaches it in 150 days. The first era accounts for up to half the lifetime authorization, so measure shallow progress, depth, extraction, and automated play before fixing the launch rates.

## 6. First playable milestone

1. **Mint reveal.** Put the existing Gundar-1 asset beside its flip card. Prove desktop orbit and zoom, mobile pinch, and the matching backdrop. Replace the existing asset with one GPU-generated Frame that passes the same checks.
2. **Real-time Arena.** Run one duel with two existing Frames on the Linux test server. Verify responsive movement, boundaries, attack windows, hitboxes, damage, animations, and the behavior under simulated latency. Record server capacity and client performance.
3. **One Campaign dive.** Use an assigned seed, a branching path, and at least one reward-bearing objective. Demonstrate an early defeat after progress, a deeper defeat, and an extraction. Verify increasing rewards across those cases.
4. **Base Sepolia claims.** Prove and claim test rewards. Check rejection of forged progress, wrong-wallet claims, and duplicates. Exercise a claim that crosses a halving, a deferred claim at the cap, and accounting after a burn. Measure proof generation and onchain verification costs before considering mainnet. [Base Sepolia network details](https://docs.base.org/index#network-details)

The prototype should answer four questions before a production commitment. How long does a paid mint take to become interactive? How many live sessions can the CPU host sustain? How long and how much does it cost to prove a dive? How much verified progress does the community generate in an arc?
