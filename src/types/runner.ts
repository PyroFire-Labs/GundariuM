/**
 * Runner Profile — the dossier-side identity of a wallet on GundariuM.
 *
 * Field naming intentionally uses "runner" prefix on the public-facing
 * concepts — see project_pyrofire_labs.md memory for the brand glossary
 * (Pilots are now Runners).
 */

export interface RunnerSocial {
  platform: "x" | "github" | "discord" | "telegram" | "website" | "other";
  label: string; // display string ("@gundariumgame")
  url?: string; // optional canonical URL
}

export interface RunnerProfile {
  /** The wallet this profile belongs to (lowercased). */
  address: string;

  source: "basename" | "ens" | "custom" | "none";

  /** Display name for the Runner. Falls back to truncated address if absent. */
  runnerName: string | null;

  /** Profile picture URL. */
  pfpUrl: string | null;

  /** Short biography. */
  bio: string | null;

  /** Closest big city (region-level only, never specific). */
  metro: string | null;

  /** Optional personal website URL. */
  website: string | null;

  /** External social handles the user wants associated with their Runner identity. */
  socials: RunnerSocial[];

  /**
   * Starting lineup — a hero Gundar-Frame plus up to 4 support cards, in
   * deploy order (hero first; support[0] deploys if the hero falls, then
   * support[1], etc.). Purely cosmetic/profile-only today — no battle
   * system reads this yet. Stored in KV (Phase 2), owner-editable only.
   */
  lineup?: RunnerLineup | null;
}

export interface RunnerLineup {
  hero: number; // tokenId
  support: number[]; // tokenIds, in fall-back order, max 4
}

/**
 * A wallet without a resolved profile. Use its shortened address in the UI.
 */
export function emptyRunnerProfile(address: string): RunnerProfile {
  return {
    address: address.toLowerCase(),
    source: "none",
    runnerName: null,
    pfpUrl: null,
    bio: null,
    metro: null,
    website: null,
    socials: [],
  };
}
