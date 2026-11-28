// The optimiser as the player drives it: setup, a running search, a proposal. No DOM, no Pixi; the interface reads the
// signals. The search itself is `createOptimiserRun`; this adds the choices, the proposal and what ends it.
import { computed, effect, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { Stats } from "../engine/protocol";
import {
  branchKey,
  candidateOf,
  composeState,
  createOptimiserRun,
  differingStats,
  type EvaluationPool,
  type OrderResult,
  orderPoints,
  PoolEvaluator,
  type ProposalBranch,
  pointsOver,
  type RunDeps,
  type RunGoal,
  type RunState,
  type SearchResult,
  splitBranches,
} from "../optimizer";
import { recordSearch, type SearchTiming, startApply } from "../timings";
import { type BuildState, defaultAttribute, points } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { stepGain } from "./order-rows";

export type OptimisePhase = "closed" | "setup" | "running" | "proposal" | "notice";

export interface Proposal {
  result: SearchResult;
  /** Graph indices the proposal adds to and removes from the build on screen. */
  added: readonly number[];
  removed: readonly number[];
  /** True when the proposal changes nothing (no better tree was found). */
  empty: boolean;
  /** What the search that made it improved. */
  goal: RunGoal;
  /** The build on screen the proposal was made for. */
  base: BuildState;
  /** The most passive and ascendancy points the search could spend (what the build uses plus what is free). */
  limits: { passive: number; ascendancy: number };
}

/** What a branch is worth, in per cent: for the goal, and for the other side (null for a balanced goal). */
export interface BranchFigure {
  goal: number | null;
  other: number | null;
}

/** The engine's answer for the tree the switches make: its numbers and the figure of each branch. */
export interface Composition {
  /** Stats of the composed tree; the proposal's own until the first answer. */
  totals: Stats;
  figures: ReadonlyMap<string, BranchFigure | null>;
  /** True while a newer composition is being calculated: the numbers shown are the earlier answer. */
  computing: boolean;
  /** True once an answer for the first composition has come. */
  answered: boolean;
  failed: string | null;
}

/** The points of the composed tree against the limit. */
export interface PointsLine {
  used: number;
  limit: number;
  /** Points over the limit; 0 when it fits. */
  over: number;
}

/** The levelling order of a proposal: not asked for, being worked out, ready, or failed. */
export type OrderState =
  | { phase: "idle" }
  | { phase: "working"; done: number; total: number }
  | { phase: "ready"; result: OrderResult }
  | { phase: "failed"; message: string };

/** The steps of an order as the list shows them: the passive steps, then the ascendancy steps. */
export const stepsOf = (result: OrderResult) => [...result.passive, ...result.ascendancy];

/** How long a run may take, from the tap to the proposal: the node values it starts from and the search itself. */
export const TIME_LIMIT_MS = 45_000;
/** Kept free of the limit for the check of the proposal with `setTree` (about 1.2 s on a phone, 0.5 s on a desktop). */
const CHECK_RESERVE_MS = 1500;
/** Share of the other side (defence for damage, damage for defence) a proposal must keep. */
export const KEEP_OTHER_SIDE = 0.9;
/** The one quiet line under the goal choice, per goal. */
export const GOAL_NOTE: Record<RunGoal, string> = {
  damage: `Keeps at least ${Math.round(KEEP_OTHER_SIDE * 100)} % of your defence.`,
  defence: `Keeps at least ${Math.round(KEEP_OTHER_SIDE * 100)} % of your damage.`,
  balanced: "Raises damage and defence together.",
};
/** The choices for the number of allocated points the search may take back. */
export const MOVABLE_CHOICES: readonly number[] = [0, 5, 10, 20];

export interface OptimiseDeps {
  graph: ReadonlySignal<TreeGraph | null>;
  build: ReadonlySignal<BuildState | null>;
  /** The pool for candidates, null when the engine cannot evaluate (no build, or a fake without evaluateMany). */
  pool: () => (EvaluationPool & { size?: number }) | null;
  /** The node values the app calculates in the background (see the optimizer's prior cache); optional. */
  prior?: RunDeps["prior"];
  /** How far that calculation is for the tree on screen; null when there is none. */
  priorStatus?: ReadonlySignal<{ done: number; total: number } | null>;
  /** Free passive points of the build on screen. */
  freePoints: ReadonlySignal<number>;
  /** Free ascendancy points of the build on screen. */
  freeAscendancyPoints: ReadonlySignal<number>;
  /**
   * Graph indices the engine holds although the build state does not (weapon-set nodes, nodes allocated without a
   * connection, nodes the tree cannot show). The search never takes them, and the points they cost are not free.
   */
  outside: ReadonlySignal<ReadonlySet<number>>;
  /** The nodes of each weapon set among `outside`: they conduct only within their own set. */
  outsideGroups?: ReadonlySignal<readonly ReadonlySet<number>[]>;
  /** Graph indices the player marked as avoided: the search never takes them and no path runs through them. */
  avoided?: ReadonlySignal<ReadonlySet<number>>;
  /**
   * Graph indices of nodes of the build that the search must not remove: those whose points the app counts differently
   * from the search (weapon-set nodes, nodes PoB2 gives for free). Taking them back would look like spare points.
   */
  fixed?: ReadonlySignal<ReadonlySet<number>>;
  /**
   * The numbers the engine gives for a tree of the build on screen, calculated beside the display (`setTree` on a helper);
   * null when it cannot say. The proposal shows these numbers; the search's own are compared with them.
   */
  verify?: (state: BuildState) => Promise<Stats | null>;
  /** Takes the proposal over as one step of the history. */
  apply(state: BuildState): void;
  clock?: () => number;
}

/** The first line of an engine message, without the traceback Lua appends. */
export function plainMessage(message: string): string {
  const cut = message.indexOf(" stack traceback");
  return (cut >= 0 ? message.slice(0, cut) : message).split("\n")[0]?.trim() ?? "";
}

const flip = (set: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

const sortedDifference = (from: ReadonlySet<number>, without: ReadonlySet<number>): number[] =>
  [...from].filter((i) => !without.has(i)).sort((a, b) => a - b);

export function createOptimise(deps: OptimiseDeps): {
  phase: ReadonlySignal<OptimisePhase>;
  goal: Signal<RunGoal>;
  /** Percent of the node values ready for the tree on screen; null when nothing is being prepared or all are ready. */
  priorPercent: ReadonlySignal<number | null>;
  /** Allocated points the search may move: 0, 5, 10 or 20. */
  movable: Signal<number>;
  run: ReadonlySignal<RunState>;
  proposal: ReadonlySignal<Proposal | null>;
  /** Text for the "notice" phase (build changed, engine error). */
  notice: ReadonlySignal<string>;
  /** True from start until the run ended; the heat map waits while it is true. */
  busy: ReadonlySignal<boolean>;
  /** The levelling order of the proposal shown. */
  order: ReadonlySignal<OrderState>;
  /** Index into the passive steps followed by the ascendancy steps; null for none. */
  selectedStep: Signal<number | null>;
  /** Graph indices of the selected step's nodes; null while no step is selected. */
  selectedNodes: ReadonlySignal<readonly number[] | null>;
  /** The branches of the proposal shown: added ones first, then removed ones. */
  branches: ReadonlySignal<readonly ProposalBranch[]>;
  /** Keys of the branches that are switched off. */
  rejected: ReadonlySignal<ReadonlySet<string>>;
  /** The tree the switches make. */
  composed: ReadonlySignal<BuildState | null>;
  /** The nodes the composed tree adds to and takes from the build on screen. */
  shown: ReadonlySignal<{ added: readonly number[]; removed: readonly number[] }>;
  composition: ReadonlySignal<Composition | null>;
  pointsLine: ReadonlySignal<PointsLine | null>;
  /** Asks the view to show a branch: the nodes and a number that makes repeated asks distinct. */
  branchFocus: ReadonlySignal<{ nodes: readonly number[]; seq: number } | null>;
  /** Switches a branch on or off. */
  toggleBranch(key: string): void;
  focusBranch(key: string): void;
  open(): void;
  close(): void;
  start(): void;
  finish(): void;
  cancel(): void;
  applyProposal(): void;
  /** Works out the order to take the proposed nodes while levelling. */
  showOrder(): void;
  discard(): void;
  dispose(): void;
} {
  const phase = signal<OptimisePhase>("closed");
  const goal = signal<RunGoal>("damage");
  const defaultMovable = (): number => (deps.freePoints.peek() > 0 ? 0 : 10);
  const movable = signal(defaultMovable());
  const run = signal<RunState>({ kind: "idle" });
  const proposal = signal<Proposal | null>(null);
  const notice = signal("");
  const order = signal<OrderState>({ phase: "idle" });
  const selectedStep = signal<number | null>(null);
  const busy = computed(
    () => phase.value === "running" || order.value.phase === "working" || evaluating.value,
  );
  const selectedNodes = computed(() => {
    const o = order.value;
    const at = selectedStep.value;
    return o.phase === "ready" && at !== null ? (stepsOf(o.result)[at]?.nodes ?? null) : null;
  });
  const rejected = signal<ReadonlySet<string>>(new Set());
  const branchFocus = signal<{ nodes: readonly number[]; seq: number } | null>(null);
  const composition = signal<Composition | null>(null);
  const branches = computed<readonly ProposalBranch[]>(() => {
    const p = proposal.value;
    const g = deps.graph.value;
    return p && g && !p.empty ? splitBranches(g, p.base, p.result.state) : [];
  });
  const composed = computed<BuildState | null>(() => {
    const p = proposal.value;
    return p ? composeState(p.base, p.result.state, branches.value, rejected.value) : null;
  });
  const shown = computed(() => {
    const p = proposal.value;
    const c = composed.value;
    return p && c
      ? {
          added: sortedDifference(c.allocated, p.base.allocated),
          removed: sortedDifference(p.base.allocated, c.allocated),
        }
      : { added: [], removed: [] };
  });
  const pointsLine = computed<PointsLine | null>(() => {
    const p = proposal.value;
    const c = composed.value;
    const g = deps.graph.value;
    if (!p || !c || !g) return null;
    const used = points(g, c);
    return {
      used: used.passive.used,
      limit: p.limits.passive,
      over:
        pointsOver(used.passive.used, p.limits.passive) +
        pointsOver(used.ascendancy.used, p.limits.ascendancy),
    };
  });
  let evalRun: AbortController | null = null;
  const evaluating = computed(() => composition.value?.computing === true);
  let orderRun: AbortController | null = null;
  /** The goal of the search that made the proposal. */
  let startGoal: RunGoal = "damage";
  /** What the Debug panel needs of the run: when it began, the points to move, the free points. */
  let runInfo = { t0: 0, move: 0, free: 0 };

  const resetOrder = (): void => {
    orderRun?.abort();
    orderRun = null;
    order.value = { phase: "idle" };
    selectedStep.value = null;
  };
  // The order belongs to the proposal on screen only.
  const stopOrderWatch = effect(() => {
    if (phase.value !== "proposal") resetOrder();
  });

  // A new proposal starts with every branch accepted.
  const stopResetWatch = effect(() => {
    const started = proposal.value;
    if (!started) composition.value = null;
    rejected.value = new Set();
    branchFocus.value = null;
    evalRun?.abort();
    evalRun = null;
    composition.value = null;
  });

  // The order belongs to the composition it was worked out for.
  const stopRejectedWatch = effect(() => {
    rejected.value;
    resetOrder();
  });

  // One evaluation of the composed tree and of each branch switched the other way; the newest one counts.
  const stopCompositionWatch = effect(() => {
    const p = proposal.value;
    const state = composed.value;
    const list = branches.value;
    const off = rejected.value;
    if (phase.value !== "proposal" || !p || !state || list.length === 0) {
      evalRun?.abort();
      evalRun = null;
      return;
    }
    const g = deps.graph.peek();
    const pool = deps.pool();
    if (!g || !pool) return;
    evalRun?.abort();
    const controller = new AbortController();
    evalRun = controller;
    const live = (): boolean => evalRun === controller;
    const previous = composition.peek();
    composition.value = {
      totals: previous?.totals ?? p.result.stats,
      figures: previous?.figures ?? new Map(),
      computing: true,
      answered: previous?.answered ?? false,
      failed: null,
    };
    const flipped = list.map((b) => composeState(p.base, p.result.state, list, flip(off, branchKey(b))));
    const damageKey = p.result.baseStats.CombinedDPS ? "CombinedDPS" : "TotalDPS";
    const evaluator = new PoolEvaluator(pool, g, defaultAttribute(g, p.base.classIndex));
    void evaluator
      .evaluate(
        [state, ...flipped].map((s) => candidateOf(p.base, s)),
        controller.signal,
      )
      .then((answers) => {
        if (!live() || controller.signal.aborted) return;
        const totals = answers[0] ?? null;
        const figures = new Map<string, BranchFigure | null>();
        list.forEach((b, k) => {
          const other = answers[k + 1] ?? null;
          const key = branchKey(b);
          if (!totals || !other) {
            figures.set(key, null);
            return;
          }
          // what having the branch accepted is worth against having it rejected, the rest as the switches say
          const accepted = off.has(key) ? other : totals;
          const rejectedStats = off.has(key) ? totals : other;
          figures.set(key, {
            goal: stepGain(p.goal, rejectedStats, accepted, damageKey),
            other:
              p.goal === "balanced"
                ? null
                : stepGain(p.goal === "damage" ? "defence" : "damage", rejectedStats, accepted, damageKey),
          });
        });
        composition.value = {
          totals: totals ?? p.result.stats,
          figures,
          computing: false,
          answered: totals !== null,
          failed: null,
        };
      })
      .catch((e: unknown) => {
        if (!live() || controller.signal.aborted) return;
        composition.value = {
          totals: composition.peek()?.totals ?? p.result.stats,
          figures: new Map(),
          computing: false,
          answered: false,
          failed: plainMessage(e instanceof Error ? e.message : String(e)),
        };
      });
  });

  /** The build the search or the proposal belongs to. */
  let startBase: BuildState | null = null;
  /** The points the search may spend, kept for the proposal. */
  let startLimits = { passive: 0, ascendancy: 0 };
  let runner: {
    pool: object;
    graph: object;
    run: ReturnType<typeof createOptimiserRun>;
    unsubscribe: () => void;
  } | null = null;

  const showNotice = (text: string): void => {
    notice.value = text;
    phase.value = "notice";
  };

  /**
   * The search is done: the tree is calculated once with `setTree` (beside the display), and the proposal shows those numbers.
   * The timings say whether they differed from the search's own, and the console names the stats that did.
   */
  const conclude = async (found: SearchResult): Promise<void> => {
    const base = startBase;
    if (!base) return;
    const searchSeconds = (performance.now() - runInfo.t0) / 1000;
    const mine = found.state.allocated;
    const added = sortedDifference(mine, base.allocated);
    const removed = sortedDifference(base.allocated, mine);
    const empty = added.length === 0 && removed.length === 0;
    let result = found;
    let check: SearchTiming["verify"] = null;
    if (deps.verify && !empty) {
      const t = performance.now();
      try {
        const calculated = await deps.verify(found.state);
        if (calculated) {
          const differed = differingStats(found.stats, calculated);
          check = { seconds: (performance.now() - t) / 1000, differed };
          if (differed.length > 0)
            console.warn(
              `The proposal's numbers differ from setTree: ${differed.map((k) => `${k} ${found.stats[k]} against ${calculated[k]}`).join(", ")}`,
            );
          result = { ...found, stats: calculated };
        }
      } catch (e) {
        console.warn(`The proposal could not be checked: ${e instanceof Error ? e.message : String(e)}`);
      }
      // cancelled, or the build changed, while the check ran
      if (phase.peek() !== "running" || startBase !== base) return;
    }
    proposal.value = {
      result,
      added,
      removed,
      empty,
      goal: startGoal,
      base,
      limits: startLimits,
    };
    phase.value = "proposal";
    recordSearch({
      goal: startGoal,
      move: runInfo.move,
      free: runInfo.free,
      seconds: searchSeconds,
      evaluations: result.evaluations,
      stopReason: result.stopReason,
      gain: Number.isFinite(result.score) ? (result.score - 1) * 100 : null,
      helpers: Math.max(1, (deps.pool()?.size ?? 1) - 1),
      verify: check,
      ...(result.priorUse && { prior: result.priorUse }),
    });
  };

  const onRun = (state: RunState): void => {
    run.value = state;
    if (phase.peek() !== "running") return;
    if (state.kind === "done") {
      void conclude(state.result);
    } else if (state.kind === "stopped") {
      if (state.reason === "build-changed") showNotice("The build changed, so the search stopped.");
      else phase.value = "setup";
    } else if (state.kind === "error") {
      showNotice(`The search failed: ${plainMessage(state.message)}`);
    }
  };

  /** One runner per pool and tree. */
  function runnerFor(pool: EvaluationPool & { size?: number }, graph: TreeGraph) {
    if (runner?.pool === pool && runner.graph === graph) return runner.run;
    runner?.run.cancel();
    runner?.unsubscribe();
    const made = createOptimiserRun({
      pool,
      graph,
      ...(deps.clock && { clock: deps.clock }),
      ...(deps.prior && { prior: deps.prior }),
    });
    runner = { pool, graph, run: made, unsubscribe: made.state.subscribe(onRun) };
    return made;
  }

  // A change of the build that did not come from applying the proposal ends the search or drops the proposal.
  const stopWatching = effect(() => {
    const now = deps.build.value;
    if (now === startBase) return;
    const current = phase.peek();
    if (current === "running") {
      showNotice("The build changed, so the search stopped.");
      runner?.run.cancel();
    } else if (current === "proposal") {
      phase.value = "closed";
      proposal.value = null;
    }
  });

  const cancel = (): void => {
    if (phase.peek() !== "running") return;
    phase.value = "setup";
    runner?.run.cancel();
  };

  const priorPercent = computed(() => {
    const p = deps.priorStatus?.value;
    if (!p || p.total === 0 || p.done >= p.total) return null;
    return Math.floor((p.done / p.total) * 100);
  });

  return {
    phase,
    goal,
    priorPercent,
    movable,
    run,
    proposal,
    notice,
    busy,
    order,
    selectedStep,
    selectedNodes,
    branches,
    rejected,
    composed,
    shown,
    composition,
    pointsLine,
    branchFocus,
    toggleBranch(key) {
      rejected.value = flip(rejected.peek(), key);
    },
    focusBranch(key) {
      const b = branches.peek().find((x) => branchKey(x) === key);
      if (b) branchFocus.value = { nodes: b.nodes, seq: (branchFocus.peek()?.seq ?? 0) + 1 };
    },
    open() {
      if (phase.peek() === "running") return;
      movable.value = defaultMovable();
      proposal.value = null;
      phase.value = "setup";
    },
    close() {
      cancel();
      proposal.value = null;
      phase.value = "closed";
    },
    start() {
      const g = deps.graph.peek();
      const b = deps.build.peek();
      const pool = deps.pool();
      if (!g || !b || !pool) {
        showNotice("The search needs a build with numbers.");
        return;
      }
      startBase = b;
      startGoal = goal.peek();
      startLimits = { passive: 0, ascendancy: 0 };
      runInfo = { t0: performance.now(), move: movable.peek(), free: deps.freePoints.peek() };
      proposal.value = null;
      phase.value = "running";
      // The search may spend what the header shows as free: the points of the build state plus those free points.
      const used = points(g, b);
      startLimits = {
        passive: used.passive.used + deps.freePoints.peek(),
        ascendancy: used.ascendancy.used + deps.freeAscendancyPoints.peek(),
      };
      void runnerFor(pool, g).start(b, {
        goal: goal.peek(),
        redistributable: movable.peek(),
        locked: deps.avoided
          ? new Set([...deps.outside.peek(), ...deps.avoided.peek()])
          : deps.outside.peek(),
        ...(deps.outsideGroups && { lockedGroups: deps.outsideGroups.peek() }),
        ...(deps.fixed && { fixed: deps.fixed.peek() }),
        limits: startLimits,
        timeLimitMs: TIME_LIMIT_MS - CHECK_RESERVE_MS,
        keep: KEEP_OTHER_SIDE,
        meetRequirements: true,
        seed: 1,
      });
    },
    finish() {
      if (phase.peek() === "running") runner?.run.finish();
    },
    cancel,
    applyProposal() {
      const p = proposal.peek();
      if (phase.peek() !== "proposal" || !p) return;
      const tree = composed.peek();
      const line = pointsLine.peek();
      if (!p.empty && line && line.over > 0) return;
      const { added, removed } = shown.peek();
      const nothing = added.length === 0 && removed.length === 0;
      phase.value = "closed";
      proposal.value = null;
      if (!p.empty && tree && !nothing) {
        startApply();
        deps.apply(tree);
      }
    },
    showOrder() {
      const p = proposal.peek();
      const g = deps.graph.peek();
      const base = startBase;
      const pool = deps.pool();
      if (phase.peek() !== "proposal" || !p || p.empty || !g || !base || !pool) return;
      if (order.peek().phase === "working") return;
      resetOrder();
      const controller = new AbortController();
      orderRun = controller;
      const live = (): boolean => orderRun === controller;
      order.value = { phase: "working", done: 0, total: shown.peek().added.length };
      const damageKey = p.result.baseStats.CombinedDPS ? "CombinedDPS" : "TotalDPS";
      void orderPoints({
        graph: g,
        from: base,
        to: composed.peek() ?? p.result.state,
        goal: { kind: p.goal, damageKey },
        evaluator: new PoolEvaluator(pool, g, defaultAttribute(g, base.classIndex)),
        signal: controller.signal,
        onProgress: (done, total) => {
          if (live()) order.value = { phase: "working", done, total };
        },
      })
        .then((result) => {
          if (live() && !controller.signal.aborted) order.value = { phase: "ready", result };
        })
        .catch((e: unknown) => {
          if (live() && !controller.signal.aborted)
            order.value = {
              phase: "failed",
              message: plainMessage(e instanceof Error ? e.message : String(e)),
            };
        });
    },
    discard() {
      proposal.value = null;
      phase.value = "closed";
    },
    dispose() {
      stopWatching();
      stopOrderWatch();
      stopResetWatch();
      stopRejectedWatch();
      stopCompositionWatch();
      evalRun?.abort();
      orderRun?.abort();
      runner?.run.cancel();
      runner?.unsubscribe();
      runner = null;
    },
  };
}
