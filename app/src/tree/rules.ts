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
import { type ReadonlySignal, signal } from "@preact/signals";
import type { BuildState } from "./build";
import type { TreeGraph } from "./model";

/** What a character has at a level, from the rules of the pinned PoB2 and the campaign facts. */
export interface PointsAtLevel {
  passive: number;
  ascendancy: number;
  /** The passive points of the quests reached at this level (part of `passive`). */
  quest: number;
}

const levelPointsSignal = signal<((level: number) => PointsAtLevel) | null>(null);
/**
 * How many points a character has at a level, once the rules and the campaign facts are loaded: the guide's `pointsAtLevel`.
 * Until then (and for a game version without campaign facts) null, and `pointsOf` counts one point per level plus every quest
 * point and 8 ascendancy points at any level.
 */
export const levelPoints: ReadonlySignal<((level: number) => PointsAtLevel) | null> = levelPointsSignal;
export const setLevelPoints = (provider: ((level: number) => PointsAtLevel) | null): void => {
  levelPointsSignal.value = provider;
};

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 100;
/** `Build.lua` `EstimatePlayerProgress`: `ascMax`. */
// TODO(rule): the game gives ascendancy points from the labyrinth trials (2, 4, 6, 8), not by level;
// PoB2 only warns above 8, so the cap is the constant 8.
export const ASCENDANCY_POINTS_MAX = 8;

/**
 * Quest points of the game: `Build.lua` `maxWeaponSets` is the questPoints of the last act, and PoB2 always adds them to
 * the passive maximum (`99 + maxWeaponSets + extra`). The app takes them in at once, whatever the level.
 */
export const QUEST_POINTS = 24;

/** From the engine: points granted by mods (`ExtraPoints`) and allocated nodes that cost nothing (graph indices). */
export interface EnginePoints {
  extra: number;
  free: ReadonlySet<number>;
}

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
  /** The limit: the game's maximum plus `extra`. */
  max: number;
  /** Points the build was imported with beyond the game's maximum; they stay allowed. */
  extra: number;
}

/** Points per pool that an imported build holds beyond the maximum. */
export interface ExtraPoints {
  passive: number;
  ascendancy: number;
}

export const NO_EXTRA_POINTS: ExtraPoints = { passive: 0, ascendancy: 0 };

/** What an imported build holds beyond the maximum of each pool, taken once from the build as imported. */
export function extraPointsOf(points: Points): ExtraPoints {
  return {
    passive: Math.max(0, points.passive.used - points.passive.max),
    ascendancy: Math.max(0, points.ascendancy.used - points.ascendancy.max),
  };
}

const poolName = (n: number, pool: string) => `${n} ${pool} point${n === 1 ? "" : "s"}`;

/** The quiet note for a build that came with more points than Path of Building counts; empty when it did not. */
export function extraPointsNote(extra: ExtraPoints, level?: number): string {
  const parts = [
    extra.passive > 0 ? poolName(extra.passive, "passive") : "",
    extra.ascendancy > 0 ? poolName(extra.ascendancy, "ascendancy") : "",
  ].filter((t) => t !== "");
  if (parts.length === 0) return "";
  const than =
    level !== undefined && levelPoints.peek()
      ? `a character has at level ${level}`
      : "Path of Building counts";
  return `This character has ${parts.join(" and ")} more than ${than}. The planner keeps ${extra.passive + extra.ascendancy === 1 ? "it" : "them"}.`;
}

export interface Points {
  passive: PointCount;
  ascendancy: PointCount;
}

/**
 * Used and maximum points. `weaponSets` (graph indices of the nodes in each weapon set, as imported from a
 * PoB2 build) change the passive count: a point spent in a weapon set is shared between the sets, so the
 * passive points used are the nodes outside any weapon set plus the larger of the sets' sizes (PoB2 `Build.lua`:
 * used minus the smaller set). `detached` are nodes the build holds without a connection (jewel effects); they
 * count like allocated nodes. `engine` is what PoB2's own count says about the build (api.lua `points`): the points mods
 * grant replace the app's own sum of the tree's granted points, and its free nodes cost nothing.
 */
export function pointsOf(
  graph: TreeGraph,
  state: BuildState,
  weaponSets: readonly ReadonlySet<number>[] = [],
  detached: ReadonlySet<number> = NO_NODES,
  engine?: EnginePoints,
  extra: ExtraPoints = NO_EXTRA_POINTS,
): Points {
  let passive = 0;
  let ascendancy = 0;
  let granted = 0;
  const inSet = weaponSets.map(() => 0);
  const count = (i: number) => {
    const node = graph.nodes[i];
    if (!node) return;
    granted += node.grantedPassivePoints;
    if (nodeCost(graph, i) === 0 || engine?.free.has(i)) return;
    if (poolOf(graph, i) === "ascendancy") {
      ascendancy++;
      return;
    }
    let shared = false;
    weaponSets.forEach((set, k) => {
      if (set.has(i)) {
        inSet[k] = (inSet[k] ?? 0) + 1;
        shared = true;
      }
    });
    if (!shared) passive++;
  };
  for (const i of state.allocated) count(i);
  for (const i of detached) if (!state.allocated.has(i)) count(i);
  const byLevel = levelPointsSignal.value?.(state.level);
  return {
    passive: {
      used: passive + Math.max(0, ...inSet),
      max:
        (byLevel ? byLevel.passive : state.level - 1 + QUEST_POINTS) +
        (engine ? engine.extra : granted) +
        extra.passive,
      extra: extra.passive,
    },
    ascendancy: {
      used: ascendancy,
      max: (byLevel ? byLevel.ascendancy : ASCENDANCY_POINTS_MAX) + extra.ascendancy,
      extra: extra.ascendancy,
    },
  };
}

const NO_NODES: ReadonlySet<number> = new Set();
