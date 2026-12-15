import type { KitbashTraits } from "@/types/nft";

const PALETTE_CALLSIGNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(orange|rusty)\b/i, "Ember"],
  [/\b(red|crimson|maroon|pink)\b/i, "Cinder"],
  [/\b(green|olive|emerald|lime)\b/i, "Grove"],
  [/\b(teal|aurora|iridescent)\b/i, "Prism"],
  [/\b(purple|violet)\b/i, "Dusk"],
  [/\b(black|charcoal|midnight|navy)\b/i, "Shadow"],
  [/\b(gold|tan|brown)\b/i, "Amber"],
  [/\b(blue)\b/i, "Azure"],
  [/\b(white|silver|chrome|arctic)\b/i, "Frost"],
];

const STANDARD_ROLES = ["Vanguard", "Lancer", "Sentry", "Ranger"] as const;
const FRAME_ROLES: Record<string, readonly [string, string, string, string]> = {
  "Heavy Armor": ["Bulwark", "Bastion", "Ward", "Anchor"],
  "High Mobility": ["Strider", "Courier", "Kestrel", "Comet"],
  Sniper: ["Watcher", "Rook", "Sparrow", "Lookout"],
  Commander: ["Marshal", "Captain", "Herald", "Warden"],
  Berserker: ["Breaker", "Ravager", "Raider", "Reaver"],
  Stealth: ["Wraith", "Phantom", "Cipher", "Specter"],
  "Full Armor": ["Citadel", "Rampart", "Garrison", "Aegis"],
};

export function pickFallbackName({ colorway, frameType }: Pick<KitbashTraits, "colorway" | "frameType">): string {
  const callsign = PALETTE_CALLSIGNS.find(([pattern]) => pattern.test(colorway))?.[1] ?? "Slate";
  const roles = Object.hasOwn(FRAME_ROLES, frameType) ? FRAME_ROLES[frameType] : STANDARD_ROLES;
  const [roleDraw, ...designation] = crypto.getRandomValues(new Uint8Array(9));
  const role = roles[roleDraw % roles.length];
  const code = designation.map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();

  return `${callsign} ${role}-${code}`;
}

const ALLOWED_CHARS = /^[a-zA-Z0-9\- ]+$/;

// Terms with no plausible legitimate substring overlap — checked against a
// normalized (letters-only, lowercased) form so spacing / hyphen / digit
// evasion still gets caught ("f u c k", "f-u-c-k", "fu5ck" all normalize to
// "fuck").
const BLOCKED_UNAMBIGUOUS: readonly string[] = [
  // Profanity
  "fuck", "shit", "bitch", "cunt", "pussy", "asshole", "bastard", "whore", "slut",
  // Racial / ethnic slurs
  "nigger", "nigga", "chink", "kike", "wetback", "gook", "raghead", "towelhead", "beaner",
  // Antisemitic / Nazi-glorifying
  "hitler", "sieghei", "kkk", "jewboy",
  // Homophobic / transphobic
  "faggot", "tranny",
  // Sexual violence
  "molest",
];

// Terms that are substrings of legitimate words ("ashkenazi" contains "nazi",
// "drape" contains "rape", "spicy" contains "spic", "cocktail" contains
// "cock", "pedometer" contains "pedo"). Enforced with word-boundary regex on
// the original lowercased string so real-word usage passes but the slur
// standing alone is blocked.
const BLOCKED_AMBIGUOUS: readonly string[] = [
  "cock", "spic", "nazi", "rape", "pedo",
];

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z]/g, "");
}

function containsBlockedContent(name: string): boolean {
  const lower = name.toLowerCase();
  const normalized = normalize(lower);
  for (const word of BLOCKED_UNAMBIGUOUS) {
    if (normalized.includes(word)) return true;
  }
  for (const word of BLOCKED_AMBIGUOUS) {
    if (new RegExp(`\\b${word}\\b`).test(lower)) return true;
  }
  return false;
}

/**
 * Strict client-side validator for user-typed names.
 * Enforces ASCII-only, 32-char cap, no "gundam", no offensive content.
 */
export function validateCustomName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > 32) return "Name must be 32 characters or less.";
  if (!ALLOWED_CHARS.test(trimmed)) {
    return "Letters, numbers, spaces, and hyphens only.";
  }
  const normalized = normalize(trimmed);
  if (normalized.includes("gundam")) {
    return "Name cannot include that word.";
  }
  if (containsBlockedContent(trimmed)) {
    return "Name contains language not permitted.";
  }
  return null;
}

/**
 * Content-only server-side gate. Accepts Unicode in older saved names while
 * still blocking disallowed content when a client bypasses the form check.
 */
export function validateNameContent(name: string): string | null {
  if (!name || name.trim().length === 0) return "Name required";
  if (name.length > 64) return "Name too long";
  const normalized = normalize(name);
  if (normalized.includes("gundam")) return "Invalid name";
  if (containsBlockedContent(name)) return "Invalid name";
  return null;
}
