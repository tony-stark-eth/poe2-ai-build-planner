import { isMarkingLevel, stepOfLevel } from "./blocks";
import type { Guide, OrderNode } from "./guide";
import { nodesForPoints, pointsOfNodes } from "./order-points";

/** A node of the player's step that is not taken yet, with the first level whose points reach it (null: no level of the table does). */
export type NodeReach = { node: OrderNode; level: number | null };

/** For the player's step: the nodes the level's points do not reach yet, per list. */
export type StepReach = { passive: NodeReach[]; ascendancy: NodeReach[] };

type Given = { passive: number; ascendancy: number };

function listReach(
  list: readonly OrderNode[],
  before: number,
  table: readonly Given[],
  key: keyof Given,
  playerLevel: number,
): NodeReach[] {
  const reachedAt = (level: number) =>
    nodesForPoints(list, Math.max(0, (table[level - 1] as Given)[key] - before));
  const taken = reachedAt(Math.min(playerLevel, table.length));
  const out: NodeReach[] = [];
  // the count of nodes a level buys never falls with the level, so the search for each node moves on only
  let level = 1;
  for (let k = taken; k < list.length; k++) {
    while (level <= table.length && reachedAt(level) <= k) level += 1;
    out.push({ node: list[k] as OrderNode, level: level <= table.length ? level : null });
  }
  return out;
}

/**
 * For each node of the player's step that the points of the player's level do not buy yet: the first level that does.
 * Counts along the order and `pointsByLevel`; null when the level marks nothing, the guide has no step or no table.
 */
export function reachLevels(guide: Guide, playerLevel: unknown): StepReach | null {
  if (!isMarkingLevel(playerLevel)) return null;
  const table = guide.pointsByLevel;
  if (!table || table.length === 0) return null;
  const at = stepOfLevel(guide, playerLevel);
  if (at < 0) return null;
  const step = guide.sections[at] as Guide["sections"][number];
  const earlier = guide.sections.slice(0, at);
  const spent = (pick: (s: Guide["sections"][number]) => OrderNode[]) =>
    earlier.reduce((n, s) => n + pointsOfNodes(pick(s), pick(s).length), 0);
  return {
    passive: listReach(
      step.passiveNodes,
      spent((s) => s.passiveNodes),
      table,
      "passive",
      playerLevel,
    ),
    ascendancy: listReach(
      step.ascendancyNodes,
      spent((s) => s.ascendancyNodes),
      table,
      "ascendancy",
      playerLevel,
    ),
  };
}

/** One line of the list: the big nodes of one level (small ones before them folded in), or the rest line when `more` is set. */
export type ReachGroup = {
  level: number;
  toLevel?: number;
  names: string[];
  small: number;
  more?: number;
};

/**
 * Folds the small nodes into the next big one, joins neighbours of the same level, keeps `max` groups and counts the rest.
 * Nodes no level reaches are only counted.
 */
export function reachGroups(
  list: readonly NodeReach[],
  max = 4,
): { groups: ReachGroup[]; unreachable: number } {
  const reachable = list.filter((r): r is { node: OrderNode; level: number } => r.level !== null);
  const unreachable = list.length - reachable.length;
  const groups: ReachGroup[] = [];
  let small = 0;
  let smallLevel = 0;
  const push = (level: number, names: string[], folded: number) => {
    const last = groups.at(-1);
    // join only when no small node lies between the two big ones, or the line would put them after the small nodes
    if (last && last.level === level && folded === 0 && last.names.length > 0) last.names.push(...names);
    else groups.push({ level, names, small: folded });
  };
  for (const { node, level } of reachable) {
    if (node.kind === "small") {
      small += 1;
      smallLevel = level;
      continue;
    }
    push(level, [node.name], small);
    small = 0;
  }
  // Small nodes after the last big one stay their own group, so the card never says they come before it.
  if (small > 0) groups.push({ level: smallLevel, names: [], small });
  if (groups.length <= max) return { groups, unreachable };
  const rest = groups.slice(max);
  const count = rest.reduce((n, g) => n + g.names.length + g.small, 0);
  const first = (rest[0] as ReachGroup).level;
  const last = (rest.at(-1) as ReachGroup).level;
  return {
    groups: [
      ...groups.slice(0, max),
      { level: first, ...(last !== first && { toLevel: last }), names: [], small: 0, more: count },
    ],
    unreachable,
  };
}
