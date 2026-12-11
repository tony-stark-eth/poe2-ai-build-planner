import type { StepInfo } from "../engine/client";
import { damageKeyOf } from "../engine/figure";
import type { Stats, StepKey } from "../engine/protocol";
import type { EngineState } from "../engine/session";
import type { RunGoal } from "../optimizer";
import { stepGain } from "./order-rows";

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

const GOAL_NAME: Record<RunGoal, string> = {
  damage: "Damage",
  defence: "Defence",
  balanced: "Damage and defence",
};

const signed = (gain: number): string => `${gain >= 0 ? "+" : "-"}${Math.abs(gain).toFixed(1)}%`;

/**
 * `Best so far: Damage +3.2 %`; null while no tree is known that beats the limits. `score` is the ratio to the start.
 * With the goal "Both" and the figures of the best tree, damage and defence are named apart:
 * `Best so far: Damage +12.0 %, defence +5.0 %`.
 */
export function bestText(
  goal: RunGoal,
  score: number | null,
  figures?: { best: Stats | null; base: Stats | null },
): string | null {
  if (score === null || !Number.isFinite(score)) return null;
  if (goal === "balanced" && figures?.best && figures.base) {
    const damageKey = damageKeyOf(figures.base);
    const damage = stepGain("damage", figures.base, figures.best, damageKey);
    const defence = stepGain("defence", figures.base, figures.best, damageKey);
    if (damage !== null && defence !== null)
      return `Best so far: Damage ${signed(damage)}, defence ${signed(defence)}`;
  }
  const gain = (score - 1) * 100;
  return `Best so far: ${GOAL_NAME[goal]} ${signed(gain)}`;
}

/** Whether every figure of a `Best so far` line is 0.0 %: no gain to show in the colour of a gain. */
export function bestIsZero(text: string): boolean {
  const figures = text.match(/[+-]\d+\.\d%/g) ?? [];
  return figures.length > 0 && figures.every((f) => /^[+-]0\.0%$/.test(f));
}

/** The steps in the order a command takes them; the bar of a command counts them. */
const STEP_ORDER: readonly StepKey[] = ["gear", "supports", "helpers", "quests", "numbers"];

/** What a step of the engine says, with `(n of m)` where the step counts something a person knows (gear pieces, gem rounds). */
export function stepText(step: StepInfo): string {
  const at = Math.min(step.done + 1, step.total);
  switch (step.key) {
    case "gear":
      return `Choosing gear (${at} of ${step.total})`;
    case "supports":
      return `Choosing Support Gems (${at} of ${step.total})`;
    case "helpers":
      return "Choosing helper skills";
    case "quests":
      return "Choosing quest rewards";
    case "numbers":
      return "Calculating the numbers";
  }
}

/** How far a command is (0 to 1): the steps it has behind it, and inside the step `done` of `total`. */
export function stepFraction(step: StepInfo): number {
  const index = STEP_ORDER.indexOf(step.key);
  return Math.min(1, (index + step.done / step.total) / STEP_ORDER.length);
}

/**
 * What the New build dialog says while it makes a build: the engine start (with its file count), the step the engine
 * reports, or, once a command has answered, that the build is loading. `seen`: a step was reported before. No time estimates.
 */
export function createProgress(input: { engine: EngineState; step: StepInfo | null; seen: boolean }): {
  text: string;
  fraction: number;
} {
  const { engine, step, seen } = input;
  if (step) return { text: stepText(step), fraction: stepFraction(step) };
  if (seen) return { text: "Loading the build", fraction: 1 };
  if (engine.kind === "starting") {
    const share = engine.total > 0 ? engine.done / engine.total : 0;
    return { text: "Starting the calculator", fraction: 0.2 * share };
  }
  return { text: "Starting the calculator", fraction: 0 };
}

/** What the Optimise panel says while it prepares: the nodes valued of how many, or the part that runs. */
export function preparingText(run: { done?: number; total?: number }): string {
  if (run.total !== undefined && run.total > 0 && run.done !== undefined)
    return `Preparing: valuing nodes (${run.done} of ${run.total})`;
  return "Preparing: valuing nodes";
}

/** What the panel says after the search ended and until the proposal is shown. */
export function checkingText(checking: { at: number; of: number } | null): string {
  return checking ? `Checking the result (${checking.at} of ${checking.of})` : "Checking the result";
}

/**
 * The line while Optimise re-chooses the attribute nodes the build already has (only for a build that wears a unique item):
 * `done` calculations of the whole build have come back, so the one under way is the next. No total and no time estimate:
 * the number of steps is not known beforehand.
 */
export function rechooseText(done: number): string {
  return `Moving attribute points so you can wear the item, step ${done + 1}`;
}

/** The round a run is in (`at` of up to `of`); a run that cannot go in rounds has none. */
export interface RoundInfo {
  at: number;
  of: number;
  /** True in the last pass that spends free points: it is a search of its own, not another round. */
  last?: boolean;
}

/** A line of the panel with the round in front of it: `Round 2 of up to 3: Tried 1,240 trees`; the line itself when there are no rounds. */
export function roundText(round: RoundInfo | null, line: string): string {
  if (!round) return line;
  return round.last ? `Last pass: ${line}` : `Round ${round.at} of up to ${round.of}: ${line}`;
}
