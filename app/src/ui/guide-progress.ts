import type { GuideState } from "../engine/guide-session";

/** The line under the progress bar of a running guide. */
export function guideProgressText(state: Extract<GuideState, { kind: "running" }>): string {
  if (state.phase === "order") return "Ordering the passive tree";
  if (state.phase === "stand-in") return "Choosing the skill to play before the main skill can be used";
  const step = Math.min(state.done + 1, Math.max(state.total, 1));
  return `Calculating step ${step} of ${state.total}`;
}
