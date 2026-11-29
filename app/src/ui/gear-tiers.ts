import type { GearTier } from "../engine/protocol";

/** The gear tiers a new build can assume, in the order shown, each with a plain line for the player. */
export const GEAR_TIER_CHOICES: readonly { tier: GearTier; label: string; line: string }[] = [
  { tier: "starter", label: "Starter", line: "What you find while levelling" },
  { tier: "typical", label: "Typical", line: "Decent rares for your level" },
  { tier: "strong", label: "Strong", line: "Well-rolled rares, traded or crafted" },
];

/** The sentence under the stats that says what the numbers assume. */
export function gearNoteText(tier: GearTier, level: number): string {
  const what =
    tier === "starter"
      ? "starter gear"
      : tier === "strong"
        ? "strong, well-rolled rare gear"
        : "typical rare gear";
  return `Numbers assume ${what} for level ${level}.`;
}
