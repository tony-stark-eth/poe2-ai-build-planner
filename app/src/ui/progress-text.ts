import type { EngineState } from "../engine/session";

type Starting = Extract<EngineState, { kind: "starting" }>;

/** What the stats bar says while the engine starts: the phase, and a count where there is one. */
export function startText(state: Starting): string {
  if (state.stage === "start") return "Starting Path of Building 2…";
  if (state.total > 0) return `Loading Path of Building 2: ${state.done} of ${state.total} files`;
  return "Loading Path of Building 2…";
}

/**
 * The longest text of the loading phase, in characters. The note keeps this width (in `ch`, with figures of equal
 * width), so that nothing next to it moves while the count rises. 0 while the total is not known.
 */
export function startTextWidth(state: Starting): number {
  return state.total > 0 ? startText({ ...state, stage: "download", done: state.total }).length : 0;
}
