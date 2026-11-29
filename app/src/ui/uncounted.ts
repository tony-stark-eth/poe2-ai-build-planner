import type { UncountedLine } from "../engine/protocol";

const GROUPS: ReadonlyArray<{ source: UncountedLine["source"]; title: string }> = [
  { source: "node", title: "Passive tree" },
  { source: "item", title: "Items" },
  { source: "gem", title: "Gems" },
];

/** The label of the button: how many effects the numbers leave out. */
export function uncountedLabel(count: number): string {
  return `${count} ${count === 1 ? "effect" : "effects"} not counted`;
}

/** The lines grouped by where they come from, in a fixed order; groups without lines are left out. */
export function groupUncounted(
  lines: readonly UncountedLine[],
): Array<{ source: UncountedLine["source"]; title: string; lines: UncountedLine[] }> {
  return GROUPS.map((g) => ({ ...g, lines: lines.filter((l) => l.source === g.source) })).filter(
    (g) => g.lines.length > 0,
  );
}
