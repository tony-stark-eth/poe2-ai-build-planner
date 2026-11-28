// One run of the search as the user sees it: preparing (node power for the prior), searching, then a result, a stop or an
// error. No DOM, no Pixi; the signals are read by the interface. Every number comes from the engine pool.
import { type ReadonlySignal, signal } from "@preact/signals";
import type { Attribute } from "../engine/protocol";
import { type BuildState, defaultAttribute } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { computeReach, rootNodes, UNREACHED } from "../tree/path";
import { nodeCost, poolOf } from "../tree/rules";
import { anchorsOf, jewelAnchors, looseAllocators } from "./anchors";
import type { GoalKind } from "./goal";
import { DEFAULT_MAX_TAKE_COST, keyNodesOf, type SearchSpace, stateKey } from "./moves";
import { BuildChangedError, type EvaluationPool, PoolEvaluator } from "./pool-evaluator";
import { attributeGaps, meetRequirements, type RequirementsPhase } from "./requirements";
import { optimise, type SearchResult } from "./search";
import type { Progress } from "./types";

export type RunGoal = GoalKind;

export type RunState =
  | { kind: "idle" }
  | { kind: "preparing" }
  | {
      kind: "searching";
      evaluations: number;
      bestScore: number | null;
      phase: Progress["phase"];
      elapsedMs: number;
    }
  | { kind: "done"; result: SearchResult }
  | { kind: "stopped"; reason: "cancelled" | "build-changed" }
  | { kind: "error"; message: string };

export interface RunOptions {
  goal: RunGoal;
  /** Default 60 000. */
  timeLimitMs?: number;
  maxEvaluations?: number;
  /** Points of the base build the search may move. Default 0. */
  redistributable?: number;
  fixed?: ReadonlySet<number>;
  locked?: ReadonlySet<number>;
  /** Groups of `locked` nodes that conduct only among themselves (the nodes of each weapon set). */
  lockedGroups?: readonly ReadonlySet<number>[];
  /** Most points the tree may spend in each pool; default the pools' maximum. Lets the caller leave out points held outside the build. */
  limits?: { passive?: number; ascendancy?: number };
  /** Spend free points on attribute nodes first until the skill and the gear can be used. Default false. */
  meetRequirements?: boolean;
  /** Share of the other side the result must keep (see `GoalOptions.keep`); none by default. */
  keep?: number;
  /** Default 1. */
  seed?: number;
}

export interface RunDeps {
  /** The engine pool or a fake. `size` is the number of workers. */
  pool: EvaluationPool & { readonly size?: number };
  graph: TreeGraph;
  /** Milliseconds; default `performance.now`. */
  clock?: () => number;
}

/** How far past `maxTakeCost` a key node may be and still be asked for its power (paths get shorter as the tree grows). */
const PRIOR_REACH_MARGIN = 4;
const PROGRESS_INTERVAL_MS = 100;
const CHOICES: readonly Attribute[] = ["strength", "dexterity", "intelligence"];

interface PowerPart {
  base: number | null;
  power: ReadonlyMap<number, number>;
  attributes: Record<Attribute, number | null> | null;
}

/** Change relative to the base figure; 0 when the base figure is missing or zero. */
const relative = (gain: number | undefined, base: number | null): number =>
  gain === undefined || base === null || base === 0 ? 0 : gain / base;

/** The state without `nodes` (and their attribute choices). */
function withoutNodes(state: BuildState, nodes: ReadonlySet<number>): BuildState {
  if (nodes.size === 0) return state;
  const allocated = new Set([...state.allocated].filter((i) => !nodes.has(i)));
  const attributes = new Map([...state.attributes].filter(([i]) => !nodes.has(i)));
  return { ...state, allocated, attributes };
}

/** `state` with the `nodes` of `from` put back. */
function withNodes(state: BuildState, from: BuildState, nodes: ReadonlySet<number>): BuildState {
  if (nodes.size === 0) return state;
  const allocated = new Set([...state.allocated, ...nodes]);
  const attributes = new Map(state.attributes);
  for (const i of nodes) {
    const choice = from.attributes.get(i);
    if (choice !== undefined) attributes.set(i, choice);
  }
  return { ...state, allocated, attributes };
}

/** Points the nodes cost in one pool. */
const cost = (graph: TreeGraph, nodes: ReadonlySet<number>, pool: "passive" | "ascendancy"): number =>
  [...nodes].reduce((sum, i) => sum + (poolOf(graph, i) === pool ? nodeCost(graph, i) : 0), 0);

export function createOptimiserRun(deps: RunDeps): {
  state: ReadonlySignal<RunState>;
  /** Starts a search from `base`; a running one is cancelled first. Resolves when the run has ended. */
  start(base: BuildState, options: RunOptions): Promise<void>;
  cancel(): void;
  /** Ends a running search early; the run ends as `done` with the best result so far. While preparing it cancels. */
  finish(): void;
} {
  const state = signal<RunState>({ kind: "idle" });
  const clock = deps.clock ?? (() => performance.now());
  let active: AbortController | null = null;

  const cancel = (): void => {
    const controller = active;
    if (!controller) return;
    active = null;
    controller.abort();
    state.value = { kind: "stopped", reason: "cancelled" };
  };

  const finish = (): void => {
    const controller = active;
    if (!controller) return;
    if (state.value.kind === "preparing") cancel();
    else controller.abort();
  };

  async function run(controller: AbortController, given: BuildState, options: RunOptions): Promise<void> {
    const { graph, pool } = deps;
    const live = (): boolean => active === controller;
    const show = (next: RunState): void => {
      if (live()) state.value = next;
    };
    show({ kind: "preparing" });
    try {
      // The nodes of the locked groups (weapon sets) are walls for the search: PoB2 lets a weapon-set node conduct only to
      // nodes of its own set, so a node the search adds must reach the start through ordinary nodes. The search runs on
      // the build without them (connection, paths and removals then never use them) and they are put back into the
      // result. Candidates are differences to the build the engine holds, so they stay there untouched. The points they
      // cost leave the limits, the other counts stay as the caller gave them.
      const walls = new Set<number>();
      for (const group of options.lockedGroups ?? [])
        for (const i of group) if (given.allocated.has(i)) walls.add(i);
      const base = withoutNodes(given, walls);
      const locked = new Set<number>(options.locked);
      for (const group of options.lockedGroups ?? []) for (const i of group) locked.add(i);
      const limits = options.limits && {
        ...(options.limits.passive !== undefined && {
          passive: options.limits.passive - cost(graph, walls, "passive"),
        }),
        ...(options.limits.ascendancy !== undefined && {
          ascendancy: options.limits.ascendancy - cost(graph, walls, "ascendancy"),
        }),
      };
      // Nodes that outside nodes hang on, and nodes the engine never lets a candidate remove, stay. The caller's fixed
      // nodes count only when the build state holds them: nodes the engine gives for free and weapon-set nodes that
      // hang loose are not in the state, so the search can neither remove nor keep them, and `isValid` refuses every
      // state that lacks a fixed node.
      const fixed = new Set([...(options.fixed ?? [])].filter((i) => base.allocated.has(i)));
      for (const i of anchorsOf(
        graph,
        base.allocated,
        locked,
        rootNodes(graph, base.classIndex, base.ascendancyIndex),
        options.lockedGroups,
      ))
        fixed.add(i);
      for (const i of jewelAnchors(
        graph,
        base.allocated,
        locked,
        rootNodes(graph, base.classIndex, base.ascendancyIndex),
        options.lockedGroups,
      ))
        fixed.add(i);
      for (const i of looseAllocators(graph, base.allocated)) fixed.add(i);
      const space: SearchSpace = {
        graph,
        base,
        fixed,
        locked,
        redistributable: options.redistributable ?? 0,
        ...(limits && { limits }),
      };
      const reach = computeReach(graph, base);
      const near = keyNodesOf(space).filter((i) => {
        const cost = reach.cost[i] as number;
        return (
          !base.allocated.has(i) &&
          !space.locked.has(i) &&
          cost !== UNREACHED &&
          cost <= DEFAULT_MAX_TAKE_COST + PRIOR_REACH_MARGIN
        );
      });

      const asker = new PoolEvaluator(pool, graph);
      const ask = async (stat: "CombinedDPS" | "TotalDPS" | "TotalEHP"): Promise<PowerPart | null> => {
        const answer = await asker.nodePower(stat, near, controller.signal);
        return answer && { base: answer.base[stat], power: answer.power, attributes: answer.attributes };
      };
      let damageKey: "CombinedDPS" | "TotalDPS" = "CombinedDPS";
      const parts: PowerPart[] = [];
      if (options.goal !== "defence") {
        let part = await ask("CombinedDPS");
        if (part && !part.base) {
          damageKey = "TotalDPS";
          part = await ask("TotalDPS");
        }
        if (part) parts.push(part);
      }
      if (options.goal !== "damage" && !controller.signal.aborted) {
        const part = await ask("TotalEHP");
        if (part) parts.push(part);
      }
      if (controller.signal.aborted || !live()) return;
      if (parts.length === 0) throw new Error("The engine gave no node power.");

      const prior = new Map<number, number>();
      for (const i of near) {
        if (!parts.some((p) => p.power.has(i))) continue;
        prior.set(
          i,
          parts.reduce((sum, p) => sum + relative(p.power.get(i), p.base), 0),
        );
      }
      let attribute = defaultAttribute(graph, base.classIndex);
      let bestPower = 0;
      for (const choice of CHOICES) {
        const power = parts.reduce(
          (sum, p) => sum + relative(p.attributes?.[choice] ?? undefined, p.base),
          0,
        );
        if (power > bestPower) {
          bestPower = power;
          attribute = choice;
        }
      }

      // The requirement phase: its tree is where the search starts.
      let phase: RequirementsPhase | null = null;
      if (options.meetRequirements) {
        phase = await meetRequirements({
          space,
          evaluator: new PoolEvaluator(pool, graph, attribute),
          signal: controller.signal,
        });
        if (controller.signal.aborted || !live()) return;
      }
      const startsApart = phase !== null && stateKey(phase.state) !== stateKey(base);

      const helpers = Math.max(1, (pool.size ?? 1) - 1);
      const started = clock();
      let shown = Number.NEGATIVE_INFINITY;
      let pending: Progress | null = null;
      const showProgress = (p: Progress): void => {
        shown = clock();
        pending = null;
        show({
          kind: "searching",
          evaluations: p.evaluations,
          bestScore: p.bestScore,
          phase: p.phase,
          elapsedMs: shown - started,
        });
      };
      showProgress({ evaluations: 0, bestScore: null, phase: "baseline" });
      const found = await optimise(graph, base, {
        evaluator: new PoolEvaluator(pool, graph, attribute),
        goal: { kind: options.goal, damageKey, ...(options.keep !== undefined && { keep: options.keep }) },
        seed: options.seed ?? 1,
        clock,
        timeLimitMs: options.timeLimitMs ?? 60_000,
        ...(options.maxEvaluations !== undefined && { maxEvaluations: options.maxEvaluations }),
        redistributable: options.redistributable ?? 0,
        fixed: space.fixed,
        locked: space.locked,
        ...(limits && { limits }),
        prior,
        attribute,
        ...(phase && { baseStats: phase.baseStats }),
        ...(phase && startsApart && { start: { state: phase.state, stats: phase.stats } }),
        chunkSize: Math.max(8, 6 * helpers),
        signal: controller.signal,
        onProgress: (p) => {
          if (clock() - shown >= PROGRESS_INTERVAL_MS) showProgress(p);
          else pending = p;
        },
      });
      const result: SearchResult = {
        ...found,
        state: withNodes(found.state, given, walls),
        baselineState: withNodes(found.baselineState, given, walls),
      };
      // A cancel has dropped `active`; an abort alone is a finish and keeps the best result.
      if (!live()) return;
      const last = pending as Progress | null;
      if (last) showProgress(last);
      active = null;
      state.value = {
        kind: "done",
        result: phase
          ? {
              ...result,
              evaluations: result.evaluations + phase.evaluations,
              requirements: { spent: phase.spent, missing: attributeGaps(result.stats) },
            }
          : result,
      };
    } catch (error) {
      if (!live()) return;
      active = null;
      // Finished before the base build was calculated: there is no result to show.
      if (controller.signal.aborted) {
        state.value = { kind: "stopped", reason: "cancelled" };
        return;
      }
      state.value =
        error instanceof BuildChangedError
          ? { kind: "stopped", reason: "build-changed" }
          : { kind: "error", message: error instanceof Error ? error.message : String(error) };
    }
  }

  return {
    state,
    start(base, options) {
      cancel();
      const controller = new AbortController();
      active = controller;
      return run(controller, base, options);
    },
    cancel,
    finish,
  };
}
