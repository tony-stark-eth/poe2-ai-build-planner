import type { GuideState } from "../engine/guide-session";

/** The line under the progress bar of a running guide. */
export function guideProgressText(state: Extract<GuideState, { kind: "running" }>): string {
  if (state.phase === "order") return "Ordering the passive tree";
  const step = Math.min(state.done + 1, Math.max(state.total, 1));
  return `Calculating step ${step} of ${state.total}`;
}
