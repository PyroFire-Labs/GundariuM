# GundariuM development checkpoint

**December 14, 2026**

## Locked product direction

The [December 14 Workshop and Campaign Mining goal](gundarium-workshop-campaign-goal.md) is the governing game design. The Workshop shows the same Gundar-Frame as a 2D mint card and an interactive 3D asset. Arena uses real-time authoritative combat. Campaign uses seeded dives, verified progress, and the approved claims, lifetime cap, and halving design. The brief distinguishes production requirements from prototype calibration values. Keep that distinction when implementing the locked design.

The 3D implementation uses a cloud-hosted AI asset generation and graphics rendering model in a GPU-enabled development workspace. Start with Gundar-1 and White Knight as reference assets. Verify that the worker produces a frame the browser can display and Unity can import with the expected scale, materials, rig, and sockets. The first 48 GB GPU benchmark measures cold and warm timings, peak memory, cleanup effort, and cost per accepted Frame. The model release, provider, GPU SKU, render workflow and delivery timings are implementation decisions measured against the locked design. The gameplay server and proof worker have separate resource needs. [Server requirements and purchase plan](gundarium-server-requirements-and-purchase-plan.md)

## Production and migration status

| Area | Verified status and next action |
| --- | --- |
| Website and Redis | Live site on the existing UpCloud CPU VPS with self-hosted Redis. The cutover restored 203 keys. Post-cutover leaderboard, wallet, EXP and mint checks passed. Heartflare #91 was the production mint smoke test. |
| Recovery | A fresh VPS Redis snapshot was copied to a Mac and successfully restored in an isolated container with 205 keys, 29 leaderboard entries and 36 EXP cache records. The [production bundle script](../scripts/backup-production-vps.sh) adds the production images, routing, scheduler and resource inventory. A complete bundle run and full application restore are pending. |
| Former services | The Vercel cron jobs were disabled and the live site was cut over. Vercel and its old Upstash database are outside the live request path. Billing and account termination are provider-side administrative checks. |
| Target | Vultr is the preferred replacement for the provider-hosted workloads. Start with a Chicago CPU deployment if available. GPU stock, promo applicability, and all-in cash spend are checkout checks. The first-month cap is $100. The planned purchase window is December 15, 2026, 5:00–11:59 p.m. CST. |
| Cutover | Keep the existing Cloudflare origin serving while testing Vultr privately. After readiness and a restore test, pause writes, take a final Redis snapshot, restore it on Vultr, and switch Cloudflare routing. Re-enable writers in one place. Keep the existing origin available until the new origin passes production checks. |

Cloudflare remains the domain registrar and DNS/TLS control plane. Doppler remains the source for application secrets and supplies them at runtime. Existing Base contracts and token identity remain on Base, with the same asset and metadata references. Keep runtime secrets, private Redis contents, and recovery archives outside GitHub.

## Using the remaining UpCloud credit

Use eligible Cloud Server resources during the current overlap for production continuity, backup preparation and a migration rehearsal within the account quota. UpCloud’s standard trial documentation says unused trial balance expires and deployed trial services are removed at expiry without the ordinary account upgrade. The GPU deployment screen requires payment based on the original promotional credit. Continued CPU use therefore cannot be assumed to lower that threshold. UpCloud also documents manual support activation for some bonus-credit GPU use. The account-specific notice and a written support confirmation govern this account. [UpCloud trial terms](https://upcloud.com/docs/getting-started/free-trial/#when-trial-ends) · [GPU eligibility](https://upcloud.com/docs/products/gpu-servers/availability/) · [Bonus-credit limitations](https://upcloud.com/docs/getting-started/billing/bonus-credits/)
