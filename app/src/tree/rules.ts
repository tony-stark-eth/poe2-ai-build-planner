/**
 * Point rules of the game, in one place. Derived from Path of Building 2 (read only, no code
 * copied; commit in scratchpad clone):
 *
 * - Which nodes cost a point: `PassiveSpec.lua`, `PassiveSpecClass:CountAllocNodes`. Everything
 *   allocated counts except class starts, ascendancy starts and nodes with `isFreeAllocate`
 *   (the export calls them `isFree`). Nodes below an ascendancy count towards the ascendancy
 *   pool, except multiple-choice options (`isMultipleChoiceOption`), which cost nothing. All
 *   other nodes, attribute nodes included, cost one passive point.
 * - Points per level: `Build.lua`, `buildMode:EstimatePlayerProgress`. Passive maximum is
 *   `99 + weapon-set quest points + extra`, and the level estimate is `used + 1 - quest points`,
 *   so one point per level above 1. Ascendancy maximum is the constant 8, independent of level.
 *   Extra points come from the stat "Grants N Passive Skill Points" (`ExtraPoints`, parsed in
 *   `ModParser.lua`); in the export these are the nodes with `grantedPassivePoints`.
 */
import type { BuildState } from "./build";
import type { TreeGraph } from "./model";

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 100;
/** `Build.lua` `EstimatePlayerProgress`: `ascMax`. */
// TODO(rule): the game gives ascendancy points from the labyrinth trials (2, 4, 6, 8), not by level;
// PoB2 only warns above 8, so the cap is the constant 8.
export const ASCENDANCY_POINTS_MAX = 8;

// TODO(rule): the 24 weapon-set quest points (Build.lua `maxWeaponSets`, QuestRewards.lua) and
// the Mercenary node that turns 100 passive points into weapon-set points are not modelled; M1
// has no weapon sets.

/**
 * Quest points of the game (`Build.lua` `maxWeaponSets`, the questPoints of the last act). PoB2 always adds them to the
 * passive maximum; the app does so only for builds that come with weapon sets, which spend them (M1 does not model them
 * otherwise).
 */
export const QUEST_POINTS = 24;

export type PointPool = "passive" | "ascendancy";

/** Points a node costs when allocated: 0 or 1. */
export function nodeCost(graph: TreeGraph, i: number): 0 | 1 {
  const node = graph.nodes[i];
  if (!node || node.kind === "classStart" || node.ascendancyStart || node.free) return 0;
  if (node.multipleChoiceOption) return 0;
  return 1;
}

export function poolOf(graph: TreeGraph, i: number): PointPool {
  return (graph.nodes[i]?.ascendancy ?? -1) >= 0 ? "ascendancy" : "passive";
}

export interface PointCount {
  used: number;
  max: number;
}

export interface Points {
  passive: PointCount;
  ascendancy: PointCount;
}

/**
 * Used and maximum points. `weaponSets` (graph indices of the nodes in each weapon set, as imported from a
 * PoB2 build) change the passive count: a point spent in a weapon set is shared between the sets, so the
 * passive points used are the nodes outside any weapon set plus the larger of the sets' sizes (PoB2 `Build.lua`:
 * used minus the smaller set). Builds with weapon sets also get the quest points in the maximum.
 */
export function pointsOf(
  graph: TreeGraph,
  state: BuildState,
  weaponSets: readonly ReadonlySet<number>[] = [],
): Points {
  let passive = 0;
  let ascendancy = 0;
  let granted = 0;
  const inSet = weaponSets.map(() => 0);
  for (const i of state.allocated) {
    const node = graph.nodes[i];
    if (!node) continue;
    granted += node.grantedPassivePoints;
    if (nodeCost(graph, i) === 0) continue;
    if (poolOf(graph, i) === "ascendancy") {
      ascendancy++;
      continue;
    }
    let shared = false;
    weaponSets.forEach((set, k) => {
      if (set.has(i)) {
        inSet[k] = (inSet[k] ?? 0) + 1;
        shared = true;
      }
    });
    if (!shared) passive++;
  }
  return {
    passive: {
      used: passive + Math.max(0, ...inSet),
      max: state.level - 1 + granted + (weaponSets.some((set) => set.size > 0) ? QUEST_POINTS : 0),
    },
    ascendancy: { used: ascendancy, max: ASCENDANCY_POINTS_MAX },
  };
}
