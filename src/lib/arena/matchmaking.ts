import { armorMultiplier, getWeapon, type BattleCard } from "../battle/deterministicSim.ts";
import type { TraitSet } from "../../types/nft";
import { toFrameStats } from "./frameStats.ts";

export interface ArenaFrame {
  tokenId: bigint;
  rarityIndex: number;
  traits: TraitSet;
}

const STANDARD_WEAPONS = ["primary", "secondary", "tertiary"] as const;
const MAX_POWER_RATIO = 1.35;

export function hasArenaStats(frame: ArenaFrame): boolean {
  return Number.isInteger(frame.rarityIndex) &&
    frame.rarityIndex >= 0 &&
    frame.rarityIndex <= 4 &&
    toFrameStats(frame.traits).ok;
}

function effectiveDamage(attacker: BattleCard, defender: BattleCard): number {
  const average = STANDARD_WEAPONS.reduce((total, slot) => {
    return total + getWeapon(attacker, slot).damage * armorMultiplier(slot, defender.armorType);
  }, 0) / STANDARD_WEAPONS.length;
  const special = attacker.specialDamage * armorMultiplier("special", defender.armorType);

  // One charged special can follow three standard attacks. Apply the same
  // estimate to both frames to compare their stats independently of AI moves.
  return (3 * average + Math.max(average, special)) / 4;
}

export function eligibleArenaOpponents<T extends ArenaFrame>(player: ArenaFrame, roster: T[]): T[] {
  if (!hasArenaStats(player)) return [];

  const seen = new Set<bigint>([player.tokenId]);
  return roster.filter((enemy) => {
    if (enemy.rarityIndex !== player.rarityIndex || seen.has(enemy.tokenId) || !hasArenaStats(enemy)) return false;
    seen.add(enemy.tokenId);

    const playerPower = effectiveDamage(player.traits, enemy.traits) * player.traits.hp;
    const enemyPower = effectiveDamage(enemy.traits, player.traits) * enemy.traits.hp;
    return Math.max(playerPower, enemyPower) <= MAX_POWER_RATIO * Math.min(playerPower, enemyPower);
  });
}

export function drawArenaOpponent<T extends ArenaFrame>(
  eligible: T[],
  previousTokenId?: bigint,
  random: () => number = Math.random,
): T | undefined {
  const choices = eligible.length > 1 ? eligible.filter((frame) => frame.tokenId !== previousTokenId) : eligible;
  return choices[Math.floor(random() * choices.length)];
}
