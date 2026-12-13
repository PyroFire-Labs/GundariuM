# GundariuM 2.0 prelaunch

## Preview and launch

1. Build an Arena preview with `GUNDARIUM_PUBLIC_DEMO=1`, `NEXT_PUBLIC_MINT_ENABLED=true`, and `NEXT_PUBLIC_CHAIN_ID=8453`. Set `GUNDARIUM_ARENA_ROSTER_ADDRESS` to the organizer's Base wallet. The Arena reads that wallet’s GunplaCard NFTs as candidates. Run a connected wallet through Daily Check-in and test a match with an owned Base card. A match needs at least one distinct opponent of the same rarity within the Arena's power range. The public build disables Keeper receipt submission and new 3D model generation.
2. The GunplaCard owner activated the 1 USDC public rate on December 9, 2026. Base confirmed the transaction, and `mintPriceUsdc()` returned `1000000`. Verify the checkout quote and the transaction link on mint success. The Base network fee is separate. [Base transaction](https://basescan.org/tx/0x97dfab91a7a343f06cbb5223c53a6cf78e265b2bc367a70eba17d327a94d5341)
3. Publish the verified site when ready to reopen it. Add the funded Base bounty URL as `GUNDARIUM_POIDH_URL` for the home page. Review the updated [whitepaper source](whitepaper.md) and the website’s downloadable [whitepaper](../public/GundariuMwhitepaper.pdf).
4. Keep the public mint price at 1 USDC until the full GundariuM 2.0 launch. At launch, confirm the post-promo rate with the owner. After the owner’s price change confirms on Base, verify the live quote and removal of the prelaunch banner. The promotion has no calendar cutoff.

The Keeper playtest stays in draft pending Brandon Ducar's response.

[GunplaCard owner controls on BaseScan](https://basescan.org/address/0xA7bc3d31A4863b33854F2d73C77BAf31c4f27a6C#writeProxyContract) · [POIDH bounty and claim guide](https://github.com/picsoritdidnthappen/poidh-app/blob/prod/SKILL.md)

## GNRM staking

Use **Stake** in GundariuM to manage a position in the existing Base stGNRM contract. The page reads the wallet’s balances, allowance and unlock time from Base. Staking and unstaking send the tokens to the connected wallet. Adding to a position resets the lock for that wallet’s position. A successful stake uses the same stGNRM mint event that Daily Tasks checks for EXP.

## X Dossier sharing EXP

A player signs in with their wallet on Daily Tasks and connects X. **Share on X** opens a Dossier card preview and editable text. **Continue to X** opens the draft in X with a short Dossier URL that omits the wallet address. The player can select **Use the original Dossier link** for a live preview on X. The original link includes their wallet address. The player publishes it in X. While Daily Tasks stays open, the app makes up to four checks of recent public posts by the linked account. A direct X post link also works. Previously issued wallet-address Dossier links still resolve. The first verified share each UTC day adds 8 EXP. The post must be public, come from the connected X account, and link to that player’s Dossier. The player earns leaderboard EXP. Shares after the daily reward are available for fun, as are the other social share buttons. The X link lives in the app and can be disconnected from Daily Tasks.

In the [X Developer Console](https://console.x.com/), use a confidential Web App and register `http://127.0.0.1:3000/api/dossier/x-share/callback` for the local test. The OAuth 2.0 Client ID and Client Secret are used for wallet linking. The App-Only Bearer Token is used to read submitted public posts. [X OAuth setup](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)

Store `X_CLIENT_ID`, `X_CLIENT_SECRET`, and `X_BEARER_TOKEN` in the existing `gundarium/dev` Doppler config for local development. GundariuM uses `stg` for staging and `prd` for production. Keep these X credentials in Doppler and outside Vercel sync. [Doppler CLI](https://docs.doppler.com/docs/cli)

Dossier linking requests read-only authorization from each player. Public post verification uses the app-only bearer token. Enable **Publish with disclosure** on a Doppler-backed server with the server-side flag `X_DOSSIER_PUBLISH_ENABLED=1` once the public site serves the short Dossier links. The player reviews the post and authorizes a single publish. GundariuM sets Paid Partnership on creation and credits eligible EXP from the returned post ID. X lists a charge of $0.20 per post with a URL. [X API pricing](https://docs.x.com/x-api/getting-started/pricing)

The publish flow uses the player's access token for that request. It requests no refresh token and stores neither token. The manually generated user access and refresh tokens are unnecessary for Dossier sharing. [X OAuth scopes and refresh tokens](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)

Run from the website relaunch worktree. Install dependencies with `npm ci` on a fresh checkout, then start the local Next.js binary.

```sh
doppler run --project gundarium --config dev --no-fallback -- env \
  GUNDARIUM_PUBLIC_DEMO=1 NEXT_PUBLIC_CHAIN_ID=8453 \
  X_DOSSIER_REDIRECT_URI=http://127.0.0.1:3000/api/dossier/x-share/callback \
  ./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3000
```

Open [local Daily Tasks](http://127.0.0.1:3000/tasks) with the same host as the registered callback. Test linking and disconnecting, a post from the linked account with the wallet’s own Dossier URL, an immediate 8 EXP increase on Daily Tasks, and a second post on the same UTC day.

The public site needs the short Dossier route and access to the same share-link datastore before a new draft’s link will open publicly. On Vercel Production, the server exchanges the project's OIDC token for a short-lived Doppler token and reads the attestation key and X credentials from `gundarium/prd`. Give the Doppler service account read-only access to that production environment. Limit its OIDC identity to the Vercel team issuer, audience and `owner:<team>:project:gundarium:environment:production` subject. Set the resulting `DOPPLER_IDENTITY_ID` and the registered `X_DOSSIER_REDIRECT_URI` in Vercel Production. Keep the attestation key, X credentials and static Doppler tokens out of the Vercel sync. Local development and previews continue to read credentials from their injected environment. [Doppler OIDC](https://docs.doppler.com/docs/service-account-identities) · [Vercel OIDC](https://vercel.com/docs/oidc/reference)

## POIDH bounty draft

**Mint and share a new GundariuM frame**

Mint a brand-new Gundar-Frame for 1 USDC at https://gundarium.xyz/mint on Base after this bounty opens. Share your new frame’s GundariuM card page in a public social post.

Upload a screenshot showing your new mint and token ID to your POIDH claim. In the claim description or a comment tied to your claim, include the direct link to your social post and the Base mint transaction hash or a screenshot that shows it. The post must be accessible to the reviewer. A public Telegram message or public X post works.

We’ll award one Base ETH bounty to the first eligible submission after verifying the mint, the 1 USDC payment, and the social post. Use the minting wallet for your claim where possible. If you use a different wallet, include the minting address so we can verify the mint belongs to you. Each mint can qualify once.

Entries close seven days after the bounty opens or at 11:59 p.m. Central on December 31, 2026, whichever comes first. If you play the Arena too, tell us what felt fair and what you’d change.

### Organizer review

Fund a solo POIDH bounty on Base with approximately $5 worth of ETH. Verify the mint’s successful Base receipt shows an NFT creation from the GunplaCard contract and a 1 USDC payment during the campaign. Match the receipt token ID to the claim and the posted card page. Review the public post, check the mint has not been used by another claim, and confirm control of the minting wallet before approving a claim from a different wallet.
