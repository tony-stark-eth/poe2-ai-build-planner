import type { GuideState } from "../engine/guide-session";

/** The line under the progress bar of a running guide. */
export function guideProgressText(state: Extract<GuideState, { kind: "running" }>): string {
  if (state.phase === "order") return "Ordering the passive tree";
  if (state.phase === "stand-in") {
    const head = "Choosing the skill to play before the main skill can be used";
    if (state.total <= 0) return head;
    const tried = `${Math.min(state.done, state.total)} of ${state.total} skills tried`;
    return state.level === undefined
      ? `${head}: ${tried}`
      : `${head}: ${tried}, now the skills of level ${state.level}`;
  }
  const step = Math.min(state.done + 1, Math.max(state.total, 1));
  return `Calculating step ${step} of ${state.total}`;
}
