import { isAddress, zeroAddress } from "viem";
import { ArenaClient } from "./ArenaClient";

export default function ArenaPage() {
  const publicMode = process.env.GUNDARIUM_PUBLIC_DEMO === "1";
  const candidate = process.env.GUNDARIUM_ARENA_ROSTER_ADDRESS?.trim();
  const rosterAddress = publicMode && candidate && isAddress(candidate) && candidate.toLowerCase() !== zeroAddress
    ? candidate
    : null;

  return <ArenaClient publicMode={publicMode} rosterAddress={rosterAddress} />;
}
