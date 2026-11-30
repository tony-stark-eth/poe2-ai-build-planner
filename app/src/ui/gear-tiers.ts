import type { GearTier } from "../engine/protocol";

/** The gear tiers a new build can assume, in the order shown, each with a plain line for the player. */
export const GEAR_TIER_CHOICES: readonly { tier: GearTier; label: string; line: string }[] = [
  { tier: "starter", label: "Starter", line: "What drops while levelling and in the first maps" },
  {
    tier: "typical",
    label: "Typical",
    line: "Solid gear after some weeks, bought cheaply or crafted simply",
  },
  { tier: "strong", label: "Strong", line: "What characters at the top of the ladder wear" },
];

/** The label before the tier buttons: the buttons name the tier, the label says what they are. */
export const GEAR_LABEL = "Assumed gear";

/** What follows the tier buttons: the level the gear was made for. It may wrap alone on a narrow screen. */
export function gearLevelText(level: number): string {
  return `for level ${level}`;
}

/** Shown beside the tier buttons while the engine chooses the gear again (a few seconds on a phone). */
export const GEAR_BUSY_TEXT = "Choosing gear and gems…";

/** Shown with a "Choose again" button when the tree changed since gear, gems and helper skills were chosen. */
export const NOT_FITTED_TEXT = "Gear and gems were chosen for an earlier tree. ";
