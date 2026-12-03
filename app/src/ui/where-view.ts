import { formatGuideNumber } from "../guide/blocks";
import type { ReachGroup } from "../guide/reach";

const plural = (n: number, one: string, many: string) => `${formatGuideNumber(n)} ${n === 1 ? one : many}`;

const joinNames = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The English lines of "Still ahead in this step" for one list of nodes. `buildLevel` is the highest level of the points table. */
export function laterLines(
  result: { groups: readonly ReachGroup[]; unreachable: number },
  kind: "passive" | "ascendancy",
  buildLevel: number,
): string[] {
  const tag = kind === "ascendancy" ? " (ascendancy)" : "";
  const word = kind === "ascendancy" ? "ascendancy " : "";
  const lines = result.groups.map((g) => {
    if (g.more !== undefined) {
      const span = g.toLevel === undefined ? `Level ${g.level}` : `Level ${g.level} to ${g.toLevel}`;
      return `${span}: ${formatGuideNumber(g.more)} more ${word}${g.more === 1 ? "node" : "nodes"}`;
    }
    const smalls = plural(g.small, "small node", "small nodes");
    const text =
      g.names.length === 0
        ? smalls
        : g.small === 0
          ? joinNames(g.names)
          : `${joinNames(g.names)}, after ${smalls}`;
    return `Level ${g.level}: ${text}${tag}`;
  });
  if (result.unreachable > 0) {
    lines.push(
      `${formatGuideNumber(result.unreachable)} ${word}${result.unreachable === 1 ? "node needs" : "nodes need"} more points than level ${buildLevel} gives.`,
    );
  }
  return lines;
}
