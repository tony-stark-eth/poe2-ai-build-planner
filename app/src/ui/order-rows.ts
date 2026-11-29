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

/** The word for what the goal improves. */
export const GOAL_WORD: Record<RunGoal, string> = {
  damage: "damage",
  defence: "defence",
  balanced: "damage and defence",
};

/** The other side's change shows behind the goal's only when it moves by at least this many per cent. */
export const OTHER_SIDE_MIN = 0.5;

/** `+4.2 % damage`, with `, defence -1.2 %` behind it when that moves; `…` while the engine has not answered. */
export function branchFigureText(
  goal: RunGoal,
  figure: { goal: number | null; other: number | null } | null | undefined,
): string {
  if (!figure || figure.goal === null) return "…";
  const text = `${gainText(figure.goal)} ${GOAL_WORD[goal]}`;
  if (goal === "balanced" || figure.other === null || Math.abs(figure.other) < OTHER_SIDE_MIN) return text;
  return `${text}, ${goal === "damage" ? "defence" : "damage"} ${gainText(figure.other)}`;
}

/** `3 points`, `1 point`. */
export const pointsWord = (n: number): string => `${n} ${n === 1 ? "point" : "points"}`;

/** `12 of 24 points used`, or the warning when the composed tree needs more points than there are. */
export function pointsLineText(line: { used: number; limit: number; over: number }): string {
  return line.over > 0
    ? `${pointsWord(line.over)} too many. Switch off an added branch or let one more old branch go.`
    : `${line.used} of ${line.limit} points used`;
}

/** `+10 % damage, +1 % defence` for a proposal of a damage goal (the goal first); `…` while a figure is missing. */
export function candidateFigureText(
  goal: RunGoal,
  row: { goal: number | null; other: number | null },
): string {
  if (row.goal === null || row.other === null) return "…";
  const whole = (p: number): string => `${p >= 0 ? "+" : "-"}${Math.round(Math.abs(p))} %`;
  const own = goal === "defence" ? "defence" : "damage";
  const side = goal === "defence" ? "damage" : "defence";
  return `${whole(row.goal)} ${own}, ${whole(row.other)} ${side}`;
}

/** The names of the three proposals. */
export const CANDIDATE_LABEL = { safe: "Safe", balanced: "Balanced", bold: "Bold" } as const;
