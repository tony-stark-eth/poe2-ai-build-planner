import type { ChosenSupport } from "../engine/protocol";
import { aboutLoss, aboutPercent } from "../guide/gear";

/** The fixed text under the list of Support Gems: when the percentages were measured and what they do not mean. */
export const SUPPORT_REASONS_TEXT =
  "Picked by calculated damage, one at a time. Each percentage is what the gem adds with the others in place, measured before helper skills; they do not add up to the numbers at the top. Some only pay off under conditions the calculation does not check. Tap one to leave it out: the planner then picks another in its place, so you lose less than the percentage.";

/** Added to the fixed text when a gem of the list costs damage: the percentage sentence does not fit it. */
export const SUPPORT_LOSS_TEXT =
  " A gem that says less damage works against the others in this build; leaving it out raises the damage.";

/** The fixed text for a list without numbers (a build made before the numbers existed, opened again). */
export const SUPPORT_PLAIN_TEXT =
  "Picked by calculated damage. Some only pay off under conditions the calculation does not check. Tap one to leave it out.";

/** The fixed text under the list: it speaks about percentages only when the list shows one. */
export function supportsText(supports: readonly Pick<ChosenSupport, "name" | "adds">[]): string {
  if (!supports.some((s) => supportReason(s) !== undefined)) return SUPPORT_PLAIN_TEXT;
  const loses = supports.some((s) => s.adds !== undefined && aboutLoss(s.adds) !== undefined);
  return loses ? SUPPORT_REASONS_TEXT + SUPPORT_LOSS_TEXT : SUPPORT_REASONS_TEXT;
}

/** The line under a Support Gem: its number as a sentence; undefined for a gem without the field (a build made before). */
export function supportReason(support: Pick<ChosenSupport, "name" | "adds">): string | undefined {
  if (support.adds === undefined || !Number.isFinite(support.adds)) return undefined;
  const loss = aboutLoss(support.adds);
  if (loss !== undefined) return `${support.name}: ${loss} with it now.`;
  const percent = aboutPercent(support.adds);
  if (percent === undefined) return `${support.name}: almost nothing now.`;
  return `${support.name}: ${percent} more damage with it.`;
}
