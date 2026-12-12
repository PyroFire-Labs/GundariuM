import assert from "node:assert/strict";
import { test } from "node:test";
import { drawArenaOpponent, eligibleArenaOpponents, type ArenaFrame } from "./matchmaking.ts";

const player: ArenaFrame = {
  tokenId: 1n,
  rarityIndex: 2,
  traits: {
    name: "Apex player",
    series: "UC",
    faction: "EFSF",
    pilotName: "Training pilot",
    rarity: "Rare",
    hp: 100,
    armorType: "Standard",
    primaryWeapon: "Beam Rifle",
    primaryDamage: 30,
    secondaryWeapon: "Saber",
    secondaryDamage: 15,
    tertiaryWeapon: "Cannons",
    tertiaryDamage: 30,
    specialAttack: "Full Burst",
    specialDamage: 45,
  },
};

function opponent(tokenId: bigint, overrides: Partial<ArenaFrame["traits"]> = {}): ArenaFrame {
  return { tokenId, rarityIndex: player.rarityIndex, traits: { ...player.traits, ...overrides } };
}

test("a Base frame matches the same on-chain rarity and never its own token", () => {
  const apex = opponent(2n);
  const omega = { ...opponent(3n, { rarity: "Legendary" }), rarityIndex: 4 };
  assert.deepEqual(eligibleArenaOpponents(player, [player, apex, omega, apex]), [apex]);
  assert.deepEqual(eligibleArenaOpponents(omega, [player, apex]), []);
});

test("matching uses HP, move power and armor modifiers to screen out one-sided fights", () => {
  const comparable = opponent(2n, { hp: 115, armorType: "Luna Titanium" });
  const highHealth = opponent(3n, { hp: 160 });
  const highDamage = opponent(4n, { specialDamage: 100 });
  const armorCounter = opponent(5n, { armorType: "I-Field" });
  const lowHealth = opponent(6n, { hp: 50 });
  assert.deepEqual(
    eligibleArenaOpponents(player, [comparable, highHealth, highDamage, armorCounter, lowHealth]),
    [comparable],
  );
});

test("invalid stats and unknown on-chain rarities do not enter the draw", () => {
  const malformed = opponent(2n, { hp: 0 });
  const unknown = { ...opponent(3n), rarityIndex: 99 };
  assert.deepEqual(eligibleArenaOpponents(player, [malformed, unknown]), []);
  assert.deepEqual(eligibleArenaOpponents(unknown, [{ ...unknown, tokenId: 4n }]), []);
  assert.deepEqual(eligibleArenaOpponents(malformed, [player]), []);
});

test("the draw supports multiple equal opponents, avoids immediate repeats and permits a single rematch", () => {
  const choices = [opponent(2n), opponent(3n), opponent(4n)];
  assert.equal(drawArenaOpponent(choices, undefined, () => 0), choices[0]);
  assert.equal(drawArenaOpponent(choices, undefined, () => 0.99), choices[2]);
  assert.equal(drawArenaOpponent(choices, choices[0].tokenId, () => 0), choices[1]);
  assert.equal(drawArenaOpponent([choices[0]], choices[0].tokenId), choices[0]);
  assert.equal(drawArenaOpponent([]), undefined);
});
