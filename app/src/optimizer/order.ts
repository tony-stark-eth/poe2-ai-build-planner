/**
 * The order in which to take the nodes a search proposed: strongest gain per point first, every prefix a connected tree.
 * A step is the shortest path through the nodes still to take to one of them; its value is the goal's gain over the
 * path length. All numbers come from the evaluator.
 */
import type { Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import { canStep, type TreeGraph } from "../tree/model";
import { rootNodes } from "../tree/path";
import { nodeCost } from "../tree/rules";
import { createGoal, type GoalOptions } from "./goal";
import { candidateOf } from "./moves";
import type { Evaluator } from "./types";

export interface OrderStep {
  /** Graph indices taken in this step, in the order to click them (a connected path ending in the node that pays). */
  nodes: readonly number[];
  /** Stats of the build after this step; after the closing step of an aborted run, those of the step before. */
  stats: Stats;
  /** Points spent after this step, counted from the first step of the list. */
  pointsSpent: number;
  /** false when `stats` are those of the tree before this step, because the engine was asked about a longer chunk. */
  valued?: boolean;
}

export interface OrderResult {
  /** Passive nodes, first to last. */
  passive: readonly OrderStep[];
  /** Ascendancy nodes, ordered among themselves (their points do not come from levels). */
  ascendancy: readonly OrderStep[];
  /** Stats of the tree before step 1 (the proposal without the nodes to take); null when there was nothing to order. */
  startStats: Stats | null;
  evaluations: number;
  /** Candidates the evaluator answered with null (refused by the engine); they lose against every accepted one. */
  refused: number;
  /** Steps taken as the shortest path because no candidate of the round was acceptable. */
  shortestPathSteps: number;
  stopReason: "finished" | "aborted";
}

export interface OrderInput {
  graph: TreeGraph;
  /** The tree the player has now. Nodes of `from` missing in `to` count as taken back before step 1. */
  from: BuildState;
  /** The proposed tree. */
  to: BuildState;
  goal: GoalOptions;
  /** Evaluates candidates as differences to `from`, like the search's evaluator. */
  evaluator: Evaluator;
  /**
   * The tree the evaluator's candidates are differences to (what the engine holds); `from` when absent. The whole-tree
   * order (`leveling-order.ts`) sets it to the full tree, while `from` is the class start: every candidate is then the
   * full tree minus nodes. The goal's reference is the engine's tree.
   */
  engine?: BuildState;
  /**
   * The ascendancy nodes of `to` stay in the tree during the passive pass (the passive order is valued with the full
   * ascendancy); the ascendancy pass then starts from the full passive tree without them. By default they are not in
   * the tree while the passive pass runs.
   */
  passiveWithAscendancy?: boolean;
  signal?: AbortSignal;
  onProgress?(done: number, total: number): void;
}

/** Candidates evaluated per batch; later batches only when a candidate not yet re-evaluated could still win. */
export const ORDER_BATCH_SIZE = 12;
/** Remembered value of a candidate that broke a hard constraint or that the engine refused. */
const REJECTED = -1e18;

interface Path {
  /** Click order, ending in the target. */
  nodes: number[];
}

export async function orderPoints(input: OrderInput): Promise<OrderResult> {
  const { graph, from, to, evaluator, signal } = input;
  const engine = input.engine ?? from;
  const added = [...to.allocated].filter((i) => !from.allocated.has(i)).sort((a, b) => a - b);
  const total = added.length;
  if (total === 0)
    return {
      passive: [],
      ascendancy: [],
      startStats: null,
      evaluations: 0,
      refused: 0,
      shortestPathSteps: 0,
      stopReason: "finished",
    };

  const isAscendancy = (i: number): boolean => (graph.nodes[i]?.ascendancy ?? -1) >= 0;
  const remaining = new Set(added);
  const sortedNeighbours = (u: number): number[] => {
    const out: number[] = [];
    const end = graph.adjStart[u + 1] as number;
    for (let e = graph.adjStart[u] as number; e < end; e++) out.push(graph.adjTo[e] as number);
    return out.sort((a, b) => a - b);
  };
  const neighbourCache = new Map<number, number[]>();
  const neighbours = (u: number): number[] => {
    const cached = neighbourCache.get(u);
    if (cached) return cached;
    const fresh = sortedNeighbours(u);
    neighbourCache.set(u, fresh);
    return fresh;
  };
  const roots = rootNodes(graph, to.classIndex, to.ascendancyIndex);

  const stateOf = (allocated: ReadonlySet<number>): BuildState => {
    const attributes = new Map([...to.attributes].filter(([i]) => allocated.has(i)));
    return { ...to, allocated, attributes };
  };
  const cost = (nodes: readonly number[]): number => nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0);

  let evaluations = 0;
  let refused = 0;
  let shortestPathSteps = 0;
  const evaluate = async (states: readonly BuildState[]): Promise<(Stats | null)[]> => {
    if (states.length === 0) return [];
    if (signal?.aborted) return states.map(() => null);
    const answers = await evaluator.evaluate(
      states.map((s) => candidateOf(engine, s)),
      signal,
    );
    evaluations += states.length;
    const out = states.map((_, k) => answers[k] ?? null);
    refused += out.filter((a) => a === null).length;
    return out;
  };

  // The tree before step 1: `to` without the nodes to take. The goal's reference is `from`, as in the search.
  const current = new Set(
    [...to.allocated].filter((i) => !remaining.has(i) || (input.passiveWithAscendancy && isAscendancy(i))),
  );
  // Asked without the signal: even an aborted run needs numbers for its closing step.
  const first = await evaluator.evaluate([
    candidateOf(engine, engine),
    candidateOf(engine, stateOf(current)),
  ]);
  evaluations += 2;
  const baseline = first[0] ?? null;
  const startStats = first[1] ?? null;
  if (!baseline) throw new Error("The engine could not evaluate the current build.");
  const goal = createGoal(input.goal, baseline);
  let stats: Stats = startStats ?? baseline;
  const beforeStep1: Stats = stats;
  // The last number the goal gave for an accepted tree: what a gain is measured against when the tree now is rejected.
  let level = goal.score(stats) ?? goal.score(baseline) ?? 0;
  let done = 0;
  let halted = signal?.aborted === true;

  /** Shortest path from the tree now to each remaining node of `pool`, through nodes of `pool` only. */
  const paths = (pool: ReadonlySet<number>): Map<number, Path> => {
    const prev = new Map<number, number>();
    const order: number[] = [];
    const queue = [...[...current, ...roots].sort((a, b) => a - b)];
    const seen = new Set(queue);
    for (let k = 0; k < queue.length; k++) {
      const u = queue[k] as number;
      for (const v of neighbours(u)) {
        if (seen.has(v) || !pool.has(v) || !canStep(graph, u, v)) continue;
        seen.add(v);
        prev.set(v, u);
        order.push(v);
        queue.push(v);
      }
    }
    const out = new Map<number, Path>();
    for (const target of order) {
      const nodes: number[] = [];
      for (let v: number | undefined = target; v !== undefined && pool.has(v); v = prev.get(v)) nodes.push(v);
      nodes.reverse();
      // a node that only unlocks after nodes outside the path cannot be clicked yet
      const have = new Set(current);
      const unlocked = nodes.every((v) => {
        const ok = (graph.nodes[v]?.unlock ?? []).every((u) => have.has(u));
        have.add(v);
        return ok;
      });
      if (unlocked) out.set(target, { nodes });
    }
    return out;
  };

  const steps: OrderStep[] = [];
  let spent = 0;
  const take = (nodes: readonly number[], after: Stats): void => {
    for (const i of nodes) {
      current.add(i);
      remaining.delete(i);
    }
    spent += cost(nodes);
    stats = after;
    steps.push({ nodes: [...nodes], stats: after, pointsSpent: spent });
    done += nodes.length;
    input.onProgress?.(done, total);
  };

  /** Orders the nodes of one pass; remembered values live as long as the pass. */
  const orderPass = async (pool: Set<number>): Promise<void> => {
    const remembered = new Map<number, number>();
    while (pool.size > 0) {
      if (signal?.aborted) {
        halted = true;
        return;
      }
      const candidates = paths(pool);
      if (candidates.size === 0) return;
      const ranked = [...candidates.keys()].sort(
        (a, b) => (remembered.get(b) ?? Infinity) - (remembered.get(a) ?? Infinity) || a - b,
      );
      type Best = { target: number; value: number; stats: Stats };
      let best = null as Best | null;
      for (let at = 0; at < ranked.length; at += ORDER_BATCH_SIZE) {
        const next = remembered.get(ranked[at] as number) ?? Infinity;
        if (best && next <= best.value) break;
        const batch = ranked.slice(at, at + ORDER_BATCH_SIZE);
        const answers = await evaluate(
          batch.map((t) => stateOf(new Set([...current, ...(candidates.get(t) as Path).nodes]))),
        );
        if (signal?.aborted) {
          halted = true;
          return;
        }
        batch.forEach((target, k) => {
          const answer = answers[k] ?? null;
          const score = answer && goal.score(answer);
          if (!answer || score === null || score === undefined) {
            remembered.set(target, REJECTED);
            return;
          }
          const length = Math.max(1, cost((candidates.get(target) as Path).nodes));
          const value = (score - level) / length;
          remembered.set(target, value);
          if (best === null || value > best.value || (value === best.value && target < best.target))
            best = { target, value, stats: answer };
        });
      }
      const chosen = best as Best | null;
      if (chosen) {
        const nodes = (candidates.get(chosen.target) as Path).nodes;
        level += chosen.value * Math.max(1, cost(nodes));
        take(nodes, chosen.stats);
        for (const i of nodes) pool.delete(i);
      } else {
        // nothing acceptable: the shortest path, the build repairs itself later
        const target = [...candidates.keys()].sort(
          (a, b) =>
            (candidates.get(a) as Path).nodes.length - (candidates.get(b) as Path).nodes.length || a - b,
        )[0] as number;
        const nodes = (candidates.get(target) as Path).nodes;
        shortestPathSteps++;
        take(nodes, stats);
        for (const i of nodes) pool.delete(i);
      }
    }
  };

  const passiveNodes = new Set(added.filter((i) => !isAscendancy(i)));
  const ascendancyNodes = new Set(added.filter(isAscendancy));
  // Ascendancy nodes come after the whole passive tree: they are not in the tree while the passive pass runs.
  for (const i of ascendancyNodes) remaining.delete(i);
  await orderPass(passiveNodes);
  const passive = steps.splice(0);
  spent = 0;
  for (const i of ascendancyNodes) remaining.add(i);
  // the ascendancy pass starts without its nodes, on the whole passive tree
  if (input.passiveWithAscendancy) for (const i of ascendancyNodes) current.delete(i);
  if (!halted) await orderPass(ascendancyNodes);
  const ascendancy = steps.splice(0);

  const leftPassive = [...passiveNodes];
  const leftAscendancy = [...ascendancyNodes];
  if (!halted && leftPassive.length === 0 && leftAscendancy.length === 0)
    return {
      passive,
      ascendancy,
      startStats: beforeStep1,
      evaluations,
      refused,
      shortestPathSteps,
      stopReason: "finished",
    };
  // Aborted, or nodes no path reaches: the rest in one closing step, in an order that stays connected where it can.
  const closing = (left: number[], list: OrderStep[], from0: number): void => {
    if (left.length === 0) return;
    const pool = new Set(left);
    const nodes: number[] = [];
    while (pool.size > 0) {
      const reach = paths(pool);
      if (reach.size === 0) {
        nodes.push(...[...pool].sort((a, b) => a - b));
        break;
      }
      const target = [...reach.keys()].sort(
        (a, b) => (reach.get(a) as Path).nodes.length - (reach.get(b) as Path).nodes.length || a - b,
      )[0] as number;
      for (const i of (reach.get(target) as Path).nodes) {
        nodes.push(i);
        current.add(i);
        pool.delete(i);
      }
    }
    list.push({ nodes, stats, pointsSpent: from0 + cost(nodes) });
  };
  closing(leftPassive, passive, passive[passive.length - 1]?.pointsSpent ?? 0);
  closing(leftAscendancy, ascendancy, ascendancy[ascendancy.length - 1]?.pointsSpent ?? 0);
  return {
    passive,
    ascendancy,
    startStats: beforeStep1,
    evaluations,
    refused,
    shortestPathSteps,
    stopReason: halted ? "aborted" : "finished",
  };
}
