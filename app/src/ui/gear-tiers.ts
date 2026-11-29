import type { GearTier } from "../engine/protocol";

/** The gear tiers a new build can assume, in the order shown, each with a plain line for the player. */
export const GEAR_TIER_CHOICES: readonly { tier: GearTier; label: string; line: string }[] = [
  { tier: "starter", label: "Starter", line: "What you find while levelling" },
  { tier: "typical", label: "Typical", line: "Decent rares for your level" },
  { tier: "strong", label: "Strong", line: "Well-rolled rares, traded or crafted" },
];

/** The label before the tier buttons: the buttons name the tier, the label says what they are for. */
export function gearLabelText(level: number): string {
  return `Assumed gear, level ${level}`;
}
