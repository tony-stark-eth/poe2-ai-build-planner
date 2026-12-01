import type { ChosenCompanion, ChosenTrigger, RejectedCompanion } from "../engine/protocol";
import { listNames } from "./list-names";
import { gainText } from "./order-rows";

/** The one sentence under the helper skills' buttons. */
export const HELPER_SKILLS_NOTE = "Picked by calculated damage, within the curse, mark and Spirit limits.";

const ROLES: Record<string, string> = {
  curse: "Curse",
  mark: "Mark",
  buff: "Buff",
  offering: "Offering",
};

/** The role as a word: "Curse", "Mark", "Buff", "Offering"; any other role capitalised; empty when unknown. */
export function roleText(role: string): string {
  return ROLES[role] ?? (role === "" ? "" : role.charAt(0).toUpperCase() + role.slice(1));
}

const REASONS: Record<string, string> = {
  limit: "the curse or mark limit is reached",
  spirit: "not enough Spirit",
  gain: "too small a gain",
  count: "four are chosen",
};

/** Why a candidate was not chosen, in plain words; the engine's own text for a reason this does not know. */
export function reasonText(reason: string): string {
  return REASONS[reason] ?? (reason === "" ? "not chosen" : reason);
}

/** "+18.0 %" for a fraction of the damage figure; empty when the engine did not keep the gain (null). */
export function gainOf(gain: number | null): string {
  return gain === null ? "" : gainText(gain * 100);
}

/** The text of a helper skill's button: "Curse · +18.0 %", a buff or offering adds " · Spirit 60"; no gain, no gain part. */
export function companionDetail(c: Pick<ChosenCompanion, "role" | "gain" | "spirit">): string {
  return [roleText(c.role), gainOf(c.gain), c.spirit > 0 ? `Spirit ${Math.round(c.spirit)}` : ""]
    .filter((p) => p !== "")
    .join(" · ");
}

/**
 * The line's text: `Helper skills: A and B`, or `Helper skills: none`; with none chosen and candidates rejected, the reason of
 * the best one follows (`none · Vulnerability: not enough Spirit`).
 */
export function lineText(
  chosen: readonly Pick<ChosenCompanion, "name">[],
  rejected: readonly Pick<RejectedCompanion, "name" | "reason">[],
): string {
  if (chosen.length > 0) return `Helper skills: ${listNames(chosen.map((c) => c.name))}`;
  const best = rejected[0];
  return best ? `Helper skills: none · ${best.name}: ${reasonText(best.reason)}` : "Helper skills: none";
}

/** The line about the skill the planner chose to trigger the main skill: its name, and that the main skill works only with it. */
export function triggerText(trigger: Pick<ChosenTrigger, "name" | "supports">): string {
  const gems =
    trigger.supports === undefined
      ? ""
      : ` · Support Gems: ${trigger.supports.length === 0 ? "none yet" : trigger.supports.map((g) => g.name).join(", ")}`;
  return `Trigger skill: ${trigger.name} · your main skill works only while you use it${gems}`;
}
