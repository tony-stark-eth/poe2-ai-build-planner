import type { Stats } from "../engine/protocol";
import type { OrderStep, RunGoal } from "../optimizer";
import type { TreeGraph } from "../tree/model";
import { nodeCost } from "../tree/rules";

/** Points the nodes of a step cost. */
export const stepCost = (graph: TreeGraph, step: OrderStep): number =>
  step.nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0);

/** `Point 3`, `Points 4 to 6`; ascendancy points are counted for themselves: `Ascendancy point 2`. */
export function pointsLabel(step: OrderStep, cost: number, ascendancy: boolean): string {
  const last = step.pointsSpent;
  const first = last - cost + 1;
  const noun = ascendancy ? "Ascendancy point" : "Point";
  if (cost <= 0) return "No point";
  return cost === 1
    ? `${noun} ${last}`
    : `${ascendancy ? "Ascendancy points" : "Points"} ${first} to ${last}`;
}

/** The name of the node that pays, and how many nodes lie on the way to it. */
export function stepTitle(graph: TreeGraph, step: OrderStep): { name: string; onTheWay: number } {
  const last = step.nodes[step.nodes.length - 1];
  return { name: (last !== undefined && graph.nodes[last]?.name) || "Node", onTheWay: step.nodes.length - 1 };
}

/**
 * The gain of a step over the step before, in per cent of the goal's figure: damage for damage, EHP for defence, both
 * multiplied for balanced. Null when a figure is missing or not above zero.
 */
export function stepGain(
  goal: RunGoal,
  before: Stats,
  after: Stats,
  damageKey: "CombinedDPS" | "TotalDPS",
): number | null {
  const ratio = (key: "CombinedDPS" | "TotalDPS" | "TotalEHP"): number | null => {
    const was = before[key];
    const now = after[key];
    return was === null || now === null || !(was > 0) ? null : now / was;
  };
  const damage = ratio(damageKey);
  const defence = ratio("TotalEHP");
  const value =
    goal === "damage"
      ? damage
      : goal === "defence"
        ? defence
        : damage === null || defence === null
          ? null
          : damage * defence;
  return value === null ? null : (value - 1) * 100;
}

export function gainText(percent: number | null): string {
  if (percent === null) return "";
  return `${percent >= 0 ? "+" : "-"}${Math.abs(percent).toFixed(1)} %`;
}

/** How a gain is drawn: green above 0.0 % as shown, the warning colour below, plain text when it rounds to 0.0 %. */
export function gainTone(percent: number | null): "gain" | "loss" | "same" {
  if (percent === null) return "same";
  const shown = Number(Math.abs(percent).toFixed(1));
  if (shown === 0) return "same";
  return percent > 0 ? "gain" : "loss";
}

/** The quiet row above the list when the proposal takes points back: how many, and what that alone does. */
export function takebackRow(
  removed: number,
  goal: RunGoal,
  base: Stats,
  start: Stats | null,
  damageKey: "CombinedDPS" | "TotalDPS",
): { text: string; gain: string; tone: "gain" | "loss" | "same" } | null {
  if (removed <= 0) return null;
  const percent = start ? stepGain(goal, base, start, damageKey) : null;
  return {
    text: `First take back ${removed} ${removed === 1 ? "point" : "points"}`,
    gain: gainText(percent),
    tone: gainTone(percent),
  };
}
