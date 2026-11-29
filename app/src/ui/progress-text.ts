import type { Stats } from "../engine/protocol";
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

const signed = (gain: number): string => `${gain >= 0 ? "+" : "-"}${Math.abs(gain).toFixed(1)} %`;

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
    const damageKey = figures.base.CombinedDPS ? "CombinedDPS" : "TotalDPS";
    const damage = stepGain("damage", figures.base, figures.best, damageKey);
    const defence = stepGain("defence", figures.base, figures.best, damageKey);
    if (damage !== null && defence !== null)
      return `Best so far: Damage ${signed(damage)}, defence ${signed(defence)}`;
  }
  const gain = (score - 1) * 100;
  return `Best so far: ${GOAL_NAME[goal]} ${signed(gain)}`;
}
