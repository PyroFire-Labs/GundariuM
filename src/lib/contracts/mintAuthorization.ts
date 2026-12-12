import { encodeAbiParameters, keccak256, stringToHex, type Address, type Hex } from "viem";
import { MINT_ABI } from "./abis/MintAuthorization";
import { rarityToIndex, type TraitSet, type ArmorType } from "../../types/nft";

export interface MintAuthorization {
  id: Hex;
  recipient: Address;
  chainId: number;
  deadline: number;
  signature: Hex;
}

const ARMOR_TYPE_MAP: Record<ArmorType, number> = {
  Standard: 0,
  Gundanium: 1,
  "Phase Shift": 2,
  "I-Field": 3,
  "GN Particle": 4,
  "Luna Titanium": 5,
};

export function traitsToOnchain(traits: TraitSet) {
  return {
    name: traits.name,
    series: traits.series,
    faction: traits.faction,
    pilotName: traits.pilotName,
    rarity: rarityToIndex(traits.rarity),
    armorType: ARMOR_TYPE_MAP[traits.armorType],
    hp: traits.hp,
    primaryWeapon: traits.primaryWeapon,
    primaryDamage: traits.primaryDamage,
    secondaryWeapon: traits.secondaryWeapon,
    secondaryDamage: traits.secondaryDamage,
    tertiaryWeapon: traits.tertiaryWeapon,
    tertiaryDamage: traits.tertiaryDamage,
    specialAttack: traits.specialAttack,
    specialDamage: traits.specialDamage,
    repaintColor: traits.repaintColor ?? "",
    decalId: traits.decalId ?? "",
  };
}

const traitsParam = MINT_ABI.find(item => item.name === "mintAuthorized")!.inputs[1];

export function mintTypedData(contract: Address, uri: string, traits: TraitSet,
  permit: Omit<MintAuthorization, "signature">) {
  const traitsHash = keccak256(encodeAbiParameters([traitsParam], [traitsToOnchain(traits)]));
  return {
    domain: { name: "GundariuM Mint", version: "2", chainId: permit.chainId, verifyingContract: contract },
    primaryType: "Mint",
    types: { Mint: [
      { name: "recipient", type: "address" }, { name: "uriHash", type: "bytes32" },
      { name: "traitsHash", type: "bytes32" }, { name: "id", type: "bytes32" },
      { name: "deadline", type: "uint256" },
    ] },
    message: { recipient: permit.recipient, uriHash: keccak256(stringToHex(uri)), traitsHash,
      id: permit.id, deadline: BigInt(permit.deadline) },
  } as const;
}
