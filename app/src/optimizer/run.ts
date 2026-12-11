// One run of the search as the user sees it: preparing (node power for the prior), searching, then a result, a stop or an
// error. No DOM, no Pixi; the signals are read by the interface. Every number comes from the engine pool.
import { type ReadonlySignal, signal } from "@preact/signals";
import { type DamageKey, damageKeyOf } from "../engine/figure";
import type { Visibility } from "../engine/limits";
import type { Attribute, Stats } from "../engine/protocol";
import { addPart, type RoundParts } from "../timings";
import { type BuildState, defaultAttribute } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { computeReach, rootNodes, UNREACHED } from "../tree/path";
import { nodeCost, poolOf } from "../tree/rules";
import { anchorsOf, jewelAnchors, looseAllocators, skillGranters } from "./anchors";
import { CandidateArchive, FLOORS, type ResultCandidate, stateOfCandidate } from "./archive";
import type { RunBudget } from "./budget";
import { createGoal, type GoalKind, type GoalOptions } from "./goal";
import { DEFAULT_MAX_TAKE_COST, freePoints, keyNodesOf, type SearchSpace, stateKey } from "./moves";
import { BuildChangedError, type EvaluationPool, PoolEvaluator } from "./pool-evaluator";
import {
  attributeGaps,
  changedChoices,
  meetRequirements,
  noCounts,
  type Rechosen,
  type RequirementsPhase,
  rechooseAttributes,
  relabelAttributes,
  totalGap,
} from "./requirements";
import { optimise, type SearchResult } from "./search";
import { type Silence, watchSilence } from "./silence";
import type { Progress } from "./types";

export type RunGoal = GoalKind;

/** Where the seconds of one run went (see `RoundParts`); `seconds` is the run's own total, the parts add to it with "remainder". */
export interface RunProfile {
  seconds: number;
  parts: RoundParts;
  /** The trees (`wholeTreeKey`) the run calculated as a whole; the check of a proposal can count which of its trees were among them. */
  verified: ReadonlySet<string>;
}

/** A tree with the choices of its attribute nodes, for counting whole-tree calculations of the same tree (timing only). */
export const wholeTreeKey = (state: BuildState): string =>
  `${[...state.allocated].sort((a, b) => a - b).join(",")}|${[...state.attributes]
    .sort((a, b) => a[0] - b[0])
    .map(([i, c]) => `${i}${c}`)
    .join(",")}`;

export type RunState =
  | { kind: "idle" }
  | {
      kind: "preparing";
      /** The nodes valued so far of how many the preparation asks for; absent before that is known. */
      done?: number;
      total?: number;
    }
  | {
      kind: "searching";
      evaluations: number;
      bestScore: number | null;
      bestStats?: Stats | null;
      baseStats?: Stats | null;
      phase: Progress["phase"];
      elapsedMs: number;
      /** With a budget: share (0 to 1) of the trees the budget allows that the run has tried. */
      budgetShare: number | null;
      /**
       * Set while a pass re-chooses the attribute nodes the build already has: the whole-build calculations this run's
       * passes have asked of the engine so far (answers from the run's table do not count). No total: it is not known.
       */
      rechoose?: { calculations: number };
    }
  | { kind: "done"; result: SearchResult; profile?: RunProfile }
  | { kind: "stopped"; reason: "cancelled" | "build-changed" }
  | { kind: "error"; message: string };

export interface RunOptions {
  goal: RunGoal;
  /**
   * Bounds the run by counts and not by the clock (see `budget.ts`): `timeLimitMs` and `maxEvaluations` are then ignored
   * and the answer does not depend on the speed of the device. Default none.
   */
  budget?: RunBudget;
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
  /**
   * Meet the attribute requirements of the skill and the gear: the attribute nodes the proposal adds take the needed
   * choices, and when that is not enough free points go into attribute nodes first. Default false.
   */
  meetRequirements?: boolean;
  /** Share of the other side the result must keep (see `GoalOptions.keep`); none by default. */
  keep?: number;
  /**
   * Hand out up to three proposals (safe, balanced, bold) from this one search, for the goals damage and defence: the
   * search runs with the loosest floor and an archive keeps the best tree per floor. `result.state` is the balanced one.
   * Replaces `keep`. Default false.
   */
  candidates?: boolean;
  /** Default 1. */
  seed?: number;
  /**
   * The build the player has, when `base` (the first argument of `start`) is another tree: the helpers hold `base`, and the
   * points the search may move or has added are counted against this build. Default the base.
   */
  origin?: BuildState;
  /**
   * The numbers of the build the player has, when `base` is another tree: the other side's floors (`keep`, the archive's
   * safe, balanced and bold) are shares of these, not of the base's.
   */
  reference?: Stats;
  /**
   * The damage key the whole optimiser run keeps (the key of the build it started from). A later round starts from another
   * tree and takes this key instead of deciding again; left out, the run takes the key of its own base.
   */
  damageKey?: DamageKey;
}

export interface RunDeps {
  /** The engine pool or a fake. `size` is the number of workers. */
  pool: EvaluationPool & { readonly size?: number };
  graph: TreeGraph;
  /** Milliseconds; default `performance.now`. */
  clock?: () => number;
  /**
   * The numbers of a whole tree of the build (the app's `setTree` beside the display, or the fit), for the pass that changes the
   * choice of attribute nodes the build already has: a candidate cannot name such a choice. Without it the pass does not run.
   */
  verify?: (state: BuildState) => Promise<Stats | null>;
  /**
   * Whether that pass may run now; absent means yes. The app allows it only for a build that wears a unique item: the search's
   * own numbers often show a gap the whole-tree calculation does not have, and finding that out costs a calculation of ten
   * seconds and more in every round, which a build without a unique item must not pay.
   */
  rechoose?: () => boolean;
  /** Where the page says whether it is visible; the safety net leaves hidden time out. Default the page's own. */
  visibility?: Visibility;
  /** Milliseconds for the safety net, a clock that moves with the timers. Default `Date.now`. */
  now?: () => number;
}

/** How far past `maxTakeCost` a key node may be and still be asked for its power (paths get shorter as the tree grows). */
const PRIOR_REACH_MARGIN = 4;
const PROGRESS_INTERVAL_MS = 100;
/** The least time the second search (from the balanced tree, with the loosest floor) gets. */
const MIN_SECOND_MS = 5000;
/** The least time the fallback search gets; without that much time left it does not run. */
const MIN_FALLBACK_MS = 5000;
/** Share of the time limit the node power for the prior may use; nodes not asked for have no estimate. */
const PRIOR_SHARE = 0.35;
/** Time kept for what follows the search (the relabelling pass), taken out of the search's limit. */
const AFTER_SEARCH_MS = 2000;
/** The relabelling pass may run this long past the limit. */
const OVERRUN_MS = 2000;
/** Nodes in the first part of the prior; later parts are sized to take about `PRIOR_PART_MS`. */
const FIRST_PRIOR_PART = 8;
const PRIOR_PART_MS = 1000;
const MAX_PRIOR_PART = 96;
const CHOICES: readonly Attribute[] = ["strength", "dexterity", "intelligence"];

interface Attempt {
  result: SearchResult;
}

interface PowerPart {
  base: number | null;
  power: ReadonlyMap<number, number>;
  attributes: Record<Attribute, number | null> | null;
}

/** Change relative to the base figure; 0 when the base figure is missing or zero. */
const relative = (gain: number | undefined, base: number | null): number =>
  gain === undefined || base === null || base === 0 ? 0 : gain / base;

/** A proposal of the search as the result lists it. */
function asCandidate(kind: ResultCandidate["kind"], r: SearchResult, score: number): ResultCandidate {
  return {
    kind,
    floor: FLOORS[kind],
    state: r.state,
    stats: r.stats,
    score,
    ...(r.requirements && { requirements: r.requirements }),
  };
}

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
    const { graph } = deps;
    // Timing only: every engine call goes through `counted`, which books it to the part the run is in.
    const profileStart = (deps.clock ?? (() => performance.now()))();
    const parts: RoundParts = {};
    // One run has one build and one frame, so a whole tree gives the same numbers every time: a tree asked for again is
    // answered from here (the passes over the proposals meet the same trees again).
    const verified = new Map<string, Stats>();
    /** Whole-tree calculations really asked of the engine in this run's re-choice passes. */
    let calculated = 0;
    const log: { part: string; seconds: number; calls: number; trees: number }[] = [];
    // The safety net counts silence: every sign of progress (an engine call that came back, a whole-tree calculation, a
    // change of part) starts it again. Created below, once the run has shown its first state.
    let silence: Silence | undefined;
    const sign = (): void => silence?.sign();
    let current = "setup";
    const wall = (): number => (deps.clock ?? (() => performance.now()))();
    const book = (part: string, seconds: number, calls: number, trees: number): void => {
      sign();
      log.push({ part, seconds, calls, trees });
      addPart(parts, part, { seconds: 0, calls, trees });
    };
    const timed = async <T>(part: string, work: () => Promise<T>): Promise<T> => {
      const was = current;
      current = part;
      sign();
      const t = wall();
      try {
        return await work();
      } finally {
        addPart(parts, part, { seconds: (wall() - t) / 1000 });
        current = was;
        sign();
      }
    };
    const pool: typeof deps.pool = {
      get size() {
        return deps.pool.size;
      },
      async evaluateMany(candidates) {
        const t = wall();
        const part = current;
        try {
          return await deps.pool.evaluateMany(candidates);
        } finally {
          book(part, (wall() - t) / 1000, 1, candidates.length);
        }
      },
      async nodePower(stat, nodeIds, options) {
        const t = wall();
        const part = current;
        try {
          return await deps.pool.nodePower(stat, nodeIds, options);
        } finally {
          book(part, (wall() - t) / 1000, 1, nodeIds?.length ?? 0);
        }
      },
      async powerGroups() {
        const t = wall();
        const part = current;
        try {
          return await deps.pool.powerGroups();
        } finally {
          book(part, (wall() - t) / 1000, 1, 0);
        }
      },
    };
    /** After a search: the clean-up's and the filling's trees are the last ones it asked for; their calls move to parts of their own. */
    const splitTail = (label: string, from: number, found: SearchResult): void => {
      const move = (to: string, trees: number): void => {
        let need = trees;
        for (let i = log.length - 1; i >= from && need > 0; i--) {
          const e = log[i] as (typeof log)[number];
          if (e.part !== label) continue;
          need -= e.trees;
          addPart(parts, label, { seconds: -e.seconds, calls: -e.calls, trees: -e.trees });
          addPart(parts, to, { seconds: e.seconds, calls: e.calls, trees: e.trees });
          e.part = to;
        }
      };
      move(`${label}Fill`, found.fill?.evaluations ?? 0);
      move(`${label}Cleanup`, found.cleanup?.evaluations ?? 0);
    };
    const live = (): boolean => active === controller;
    const show = (next: RunState): void => {
      if (live()) state.value = next;
    };
    show({ kind: "preparing" });
    // The safety net: a run that outlasts `safetyMs` ends like a tap on "Finish". While it still prepares, the prior stops
    // and the search tries nothing but the base build.
    const budget = options.budget;
    let tripped = false;
    if (budget)
      silence = watchSilence({
        ms: budget.safetyMs,
        ...(deps.visibility && { visibility: deps.visibility }),
        ...(deps.now && { now: deps.now }),
        trip: () => {
          if (!live()) return;
          tripped = true;
          if (state.peek().kind !== "preparing") controller.abort();
        },
      });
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
      for (const i of skillGranters(graph, base.allocated)) fixed.add(i);
      const origin = options.origin && withoutNodes(options.origin, walls);
      const space: SearchSpace = {
        graph,
        base,
        ...(origin && { origin }),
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

      // The limit counts from the start of the run: the prior is asked for in parts, nearest nodes first, and ends when its share
      // of the limit is used; the search gets what is left.
      const runStarted = clock();
      current = "prior";
      const timeLimit = options.timeLimitMs ?? 60_000;
      const deadline = runStarted + timeLimit;
      const asker = new PoolEvaluator(pool, graph);
      const sorted = [...near].sort((a, b) => (reach.cost[a] as number) - (reach.cost[b] as number) || a - b);
      const order = budget ? sorted.slice(0, budget.priorNodes) : sorted;
      let damageKey: DamageKey = options.damageKey ?? "CombinedDPS";
      const powers = new Map<
        string,
        { base: number | null; power: Map<number, number>; attributes: PowerPart["attributes"] }
      >();
      const merge = (stat: string, part: PowerPart): void => {
        const held = powers.get(stat) ?? {
          base: part.base,
          power: new Map<number, number>(),
          attributes: part.attributes,
        };
        for (const [i, v] of part.power) held.power.set(i, v);
        powers.set(stat, held);
      };
      const askPart = async (
        stat: "CombinedDPS" | "TotalDPS" | "TotalEHP",
        nodes: readonly number[],
        first: boolean,
      ): Promise<(PowerPart & { key: DamageKey }) | null> => {
        const answer = await asker.nodePower(stat, nodes, controller.signal, { attributes: first });
        return (
          answer && {
            base: answer.base[stat],
            power: answer.power,
            attributes: answer.attributes,
            key: damageKeyOf(answer.base),
          }
        );
      };
      const priorStarted = wall();
      let taken = 0;
      let size = FIRST_PRIOR_PART;
      show({ kind: "preparing", done: 0, total: order.length });
      while (taken < order.length && !controller.signal.aborted) {
        const slice = order.slice(taken, taken + size);
        const first = taken === 0;
        const partStarted = clock();
        if (options.goal !== "defence") {
          let part = await askPart(damageKey, slice, first);
          // the key of the build the run starts from (damageKeyOf): asked again only when it is not the one asked first
          if (part && first && options.damageKey === undefined && part.key !== damageKey) {
            damageKey = part.key;
            part = await askPart(damageKey, slice, true);
          }
          if (part) merge(damageKey, part);
        }
        if (options.goal !== "damage" && !controller.signal.aborted) {
          const part = await askPart("TotalEHP", slice, first);
          if (part) merge("TotalEHP", part);
        }
        taken += slice.length;
        show({ kind: "preparing", done: taken, total: order.length });
        const perNode = Math.max(1, clock() - partStarted) / slice.length;
        size = Math.max(4, Math.min(MAX_PRIOR_PART, Math.round(PRIOR_PART_MS / perNode)));
        // With a budget the count of nodes ends the prior (the part size above follows the time but changes no answer).
        if (budget ? tripped : clock() - runStarted >= timeLimit * PRIOR_SHARE) break;
      }
      addPart(parts, "prior", { seconds: (wall() - priorStarted) / 1000 });
      current = "other";
      if (controller.signal.aborted || !live()) return;
      const powerParts: PowerPart[] = [...powers.values()];
      if (powerParts.length === 0) throw new Error("The engine gave no node power.");

      const prior = new Map<number, number>();
      for (const i of near) {
        if (!powerParts.some((p) => p.power.has(i))) continue;
        prior.set(
          i,
          powerParts.reduce((sum, p) => sum + relative(p.power.get(i), p.base), 0),
        );
      }
      let attribute = defaultAttribute(graph, base.classIndex);
      let bestPower = 0;
      for (const choice of CHOICES) {
        const power = powerParts.reduce(
          (sum, p) => sum + relative(p.attributes?.[choice] ?? undefined, p.base),
          0,
        );
        if (power > bestPower) {
          bestPower = power;
          attribute = choice;
        }
      }

      const helpers = Math.max(1, (pool.size ?? 1) - 1);
      const several = options.candidates === true && options.goal !== "balanced";
      // The main search is today's: with several proposals it keeps what the balanced class keeps.
      const keep = several ? FLOORS.balanced : options.keep;
      const goalOptions: GoalOptions = {
        kind: options.goal,
        damageKey,
        ...(keep !== undefined && { keep }),
        ...(options.reference && { keepReference: options.reference }),
      };
      const archive = several
        ? new CandidateArchive(options.goal as "damage" | "defence", damageKey, options.reference)
        : null;
      let evaluations = 0;
      // What the budget allows in all, for the progress bar; the fallback phase is not counted, it may not run.
      const budgetTotal = budget ? budget.evaluations + (several ? budget.secondEvaluations : 0) : 0;

      /** One search from the build on screen, or from the tree of the fallback phase. */
      const searchFrom = async (
        phase: RequirementsPhase | null,
        limit: number,
        /** With a budget: the trees this search may try. */
        count: number,
        /** The floor of the other side for this search; default the run's. */
        floor?: number,
        /** True when the archive should see this search's evaluations. */
        watched = false,
        /** Trees the clean-up at the end may try, and the filling of free points after it. */
        cleanup = 0,
        fill = 0,
        label = "search",
      ): Promise<SearchResult> => {
        const started = clock();
        const was = current;
        current = label;
        const logFrom = log.length;
        sign();
        let shown = Number.NEGATIVE_INFINITY;
        let pending: Progress | null = null;
        const showProgress = (p: Progress): void => {
          shown = clock();
          pending = null;
          show({
            kind: "searching",
            evaluations: p.evaluations,
            bestScore: p.bestScore,
            bestStats: p.bestStats ?? null,
            baseStats: p.baseStats ?? null,
            phase: p.phase,
            elapsedMs: shown - started,
            budgetShare: budget ? Math.min(1, (evaluations + p.evaluations) / budgetTotal) : null,
          });
        };
        showProgress({ evaluations: 0, bestScore: null, phase: "baseline" });
        const found = await optimise(graph, base, {
          evaluator:
            archive && watched
              ? archive.watch(new PoolEvaluator(pool, graph, attribute))
              : new PoolEvaluator(pool, graph, attribute),
          goal: floor !== undefined ? { ...goalOptions, keep: floor } : goalOptions,
          seed: options.seed ?? 1,
          clock,
          ...(budget
            ? { ignoreClock: true, maxEvaluations: tripped ? 0 : count }
            : {
                timeLimitMs: limit,
                ...(options.maxEvaluations !== undefined && { maxEvaluations: options.maxEvaluations }),
              }),
          redistributable: options.redistributable ?? 0,
          ...(origin && { origin }),
          ...(cleanup > 0 && { cleanupEvaluations: cleanup }),
          ...(fill > 0 && { fillEvaluations: fill }),
          ...(budget?.fillNeutral === false && { neutralFill: false }),
          ...(budget?.fillSmalls && { fillSmalls: true }),
          fixed: space.fixed,
          locked: space.locked,
          ...(limits && { limits }),
          prior,
          attribute,
          ...(phase && { baseStats: phase.baseStats }),
          ...(phase &&
            stateKey(phase.state) !== stateKey(base) && {
              start: { state: phase.state, stats: phase.stats },
            }),
          chunkSize: Math.max(8, 6 * helpers),
          signal: controller.signal,
          onProgress: (p) => {
            if (clock() - shown >= PROGRESS_INTERVAL_MS) showProgress(p);
            else pending = p;
          },
        });
        const last = pending as Progress | null;
        if (last && live()) showProgress(last);
        evaluations += found.evaluations;
        addPart(parts, label, { seconds: (clock() - started) / 1000 });
        splitTail(label, logFrom, found);
        current = was;
        sign();
        return found;
      };

      /** The result with its added attribute nodes given the choices the requirements need. */
      const relabelled = async (
        found: SearchResult,
        phase: RequirementsPhase | null,
        label: string,
      ): Promise<Attempt> => {
        const spent = phase?.spent ?? noCounts();
        const own = new Set(phase ? [...phase.state.allocated].filter((i) => !base.allocated.has(i)) : []);
        // Asked without the signal: a finished (aborted) search still gets its few evaluations.
        const pass = await timed(`${label}Relabel`, () =>
          relabelAttributes({
            graph,
            base,
            state: found.state,
            stats: found.stats,
            evaluator: new PoolEvaluator(pool, graph, attribute),
            skip: own,
            cancelled: () => !live() || (!budget && clock() > deadline + OVERRUN_MS),
          }),
        );
        evaluations += pass.evaluations;
        // the build's own attribute nodes change their choice (no points): a whole-tree calculation per step
        let tree = pass.state;
        let stats = pass.stats;
        let rechosen: Rechosen[] = [];
        if (
          deps.verify &&
          options.meetRequirements &&
          (deps.rechoose?.() ?? true) &&
          totalGap(attributeGaps(stats)) > 0
        ) {
          const verify = deps.verify;
          const showCalculations = (): void => {
            const now = state.peek();
            if (now.kind === "searching") show({ ...now, rechoose: { calculations: calculated } });
          };
          showCalculations();
          const more = await timed(`${label}Rechoose`, () =>
            rechooseAttributes({
              graph,
              base,
              state: tree,
              stats,
              verify: (s) => {
                // `trees` of this part counts the calculations of a tree the run had calculated before
                const whole = withNodes(s, given, walls);
                const key = wholeTreeKey(whole);
                const known = verified.get(key);
                addPart(parts, `${label}Rechoose`, { wholeTree: 1, trees: known ? 1 : 0 });
                if (known) return Promise.resolve(known);
                return verify(whole).then((answer) => {
                  if (answer) verified.set(key, answer);
                  calculated++;
                  sign();
                  showCalculations();
                  return answer;
                });
              },
              skip: space.locked,
              cancelled: () => !live() || (!budget && clock() > deadline + OVERRUN_MS),
            }),
          );
          const after = state.peek();
          if (after.kind === "searching" && after.rechoose) {
            const { rechoose: _over, ...plain } = after;
            show(plain);
          }
          evaluations += more.evaluations;
          tree = more.state;
          stats = more.stats;
          rechosen = more.rechosen;
        }
        const goal = createGoal(goalOptions, found.baseStats, found.baselineStats);
        const chosen = {
          str: spent.str + pass.chosen.str,
          dex: spent.dex + pass.chosen.dex,
          int: spent.int + pass.chosen.int,
        };
        return {
          result: {
            ...found,
            state: tree,
            stats,
            // a relabelling that breaks a constraint stands: a skill the player cannot use gives nothing
            score: goal.score(stats) ?? found.score,
            requirements: {
              chosen,
              missing: attributeGaps(stats),
              ...(rechosen.length > 0 && { rechosen }),
            },
          },
        };
      };

      let attempt: Attempt;
      // What the prior used is out of the limit, and so is the time the relabelling pass needs afterwards.
      const first = await searchFrom(
        null,
        Math.max(1, deadline - clock() - AFTER_SEARCH_MS),
        budget?.evaluations ?? 0,
        undefined,
        true,
        budget?.cleanupEvaluations ?? 0,
        budget?.fillEvaluations ?? 0,
      );
      // A cancel has dropped `active`; an abort alone is a finish and keeps the best result.
      if (!live()) return;
      attempt = options.meetRequirements ? await relabelled(first, null, "first") : { result: first };
      if (!live()) return;

      // Fallback: the attribute nodes of the proposal were not enough, so free points go into attribute nodes first.
      let replaced = false;
      const missing = attempt.result.requirements?.missing;
      // It runs only when the limit leaves it the time; a search that used the limit leaves none.
      const left = deadline - clock() - AFTER_SEARCH_MS;
      if (
        (budget ? !tripped : left >= MIN_FALLBACK_MS) &&
        options.meetRequirements &&
        missing &&
        totalGap(missing) > 0 &&
        !controller.signal.aborted &&
        freePoints(space, base).passive > 0
      ) {
        const phase = await timed("fallbackMeet", () =>
          meetRequirements({
            space,
            evaluator: new PoolEvaluator(pool, graph, attribute),
            signal: controller.signal,
          }),
        );
        if (phase && !controller.signal.aborted && live()) {
          evaluations += phase.evaluations;
          const second = await relabelled(
            await searchFrom(
              phase,
              left,
              budget?.fallbackEvaluations ?? 0,
              undefined,
              false,
              0,
              // the filling too: the attribute nodes put in first leave fewer points, and those still go somewhere
              budget?.fillEvaluations ?? 0,
              "fallback",
            ),
            phase,
            "fallback",
          );
          const a = attempt.result;
          const b = second.result;
          const gapA = totalGap(a.requirements?.missing ?? noCounts());
          const gapB = totalGap(b.requirements?.missing ?? noCounts());
          if (gapB < gapA || (gapB === gapA && b.score > a.score)) {
            attempt = second;
            // meeting the requirements comes first: the proposal is the single result of the second search
            replaced = true;
          }
        }
      }
      if (!live()) return;

      // Several proposals. The balanced one is the search's own result (as without this feature); the archive may hold a
      // better tree for it. Safe and bold come from the archive; a second search from the balanced tree with the loosest
      // floor uses the time the first one left. Every proposal gets the end treatment of a single result.
      let candidates: ResultCandidate[] | null = null;
      if (archive && !replaced) candidates = [];
      if (
        archive &&
        !replaced &&
        (stateKey(attempt.result.state) !== stateKey(base) ||
          changedChoices(base, attempt.result.state).length > 0)
      ) {
        const plain = createGoal({ kind: options.goal, damageKey }, first.baseStats, first.baselineStats);
        const treat = async (state: BuildState, stats: Stats): Promise<SearchResult> =>
          options.meetRequirements
            ? (await relabelled({ ...first, state, stats }, null, "treat")).result
            : { ...first, state, stats };
        let balanced = attempt.result;
        const held = archive.best("balanced");
        const own = archive.primaryOf(balanced.stats) ?? Number.NEGATIVE_INFINITY;
        if (held && (archive.primaryOf(held.stats) ?? Number.NEGATIVE_INFINITY) > own + 1e-9) {
          const better = await treat(stateOfCandidate(base, held.candidate), held.stats);
          if (!live()) return;
          balanced = { ...better, score: plain.score(better.stats) ?? better.score };
          attempt = { result: balanced };
        }
        const balancedPrimary = archive.primaryOf(balanced.stats) ?? Number.NEGATIVE_INFINITY;
        const balancedKey = stateKey(balanced.state);

        // bold: the archive's neighbours between the floors, and a second search from the balanced tree
        let bold: { state: BuildState; stats: Stats } | null = null;
        const bestBold = archive.best("bold");
        if (bestBold) bold = { state: stateOfCandidate(base, bestBold.candidate), stats: bestBold.stats };
        const left2 = deadline - clock() - 2 * AFTER_SEARCH_MS;
        if ((budget ? !tripped : left2 >= MIN_SECOND_MS) && !controller.signal.aborted) {
          const found2 = await searchFrom(
            {
              state: balanced.state,
              stats: balanced.stats,
              baseStats: first.baseStats,
              spent: noCounts(),
              evaluations: 0,
            },
            left2,
            budget?.secondEvaluations ?? 0,
            FLOORS.bold,
            true,
            0,
            0,
            "second",
          );
          if (!live()) return;
          const p2 = archive.primaryOf(found2.stats) ?? Number.NEGATIVE_INFINITY;
          if (
            p2 >
            (bold ? (archive.primaryOf(bold.stats) ?? Number.NEGATIVE_INFINITY) : Number.NEGATIVE_INFINITY)
          )
            bold = { state: found2.state, stats: found2.stats };
        }

        const safe = archive.best("safe");
        if (safe && stateKey(stateOfCandidate(base, safe.candidate)) !== balancedKey) {
          const t = await treat(stateOfCandidate(base, safe.candidate), safe.stats);
          if (!live()) return;
          candidates?.push(asCandidate("safe", t, plain.score(t.stats) ?? t.score));
        }
        candidates?.push(asCandidate("balanced", balanced, balanced.score));
        if (bold && (archive.primaryOf(bold.stats) ?? Number.NEGATIVE_INFINITY) > balancedPrimary + 1e-9) {
          const t = await treat(bold.state, bold.stats);
          if (!live()) return;
          candidates?.push(asCandidate("bold", t, plain.score(t.stats) ?? t.score));
        }
      }
      const profileOf = (): RunProfile => {
        const seconds = (clock() - runStarted) / 1000 + (runStarted - profileStart) / 1000;
        const sum = Object.values(parts).reduce((t, p) => t + p.seconds, 0);
        const out: RoundParts = { ...parts };
        addPart(out, "remainder", { seconds: Math.max(0, seconds - sum) });
        return { seconds, parts: out, verified: new Set(verified.keys()) };
      };
      active = null;
      // The walls (weapon-set nodes) go back into the result; the search and the requirement code worked without them.
      const final = attempt.result;
      state.value = {
        kind: "done",
        result: {
          ...final,
          state: withNodes(final.state, given, walls),
          baselineState: withNodes(final.baselineState, given, walls),
          ...(candidates && {
            candidates: candidates.map((c) => ({ ...c, state: withNodes(c.state, given, walls) })),
          }),
          evaluations,
          ...(tripped ? { stoppedEarly: true } : {}),
        },
        profile: profileOf(),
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
    } finally {
      silence?.stop();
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
