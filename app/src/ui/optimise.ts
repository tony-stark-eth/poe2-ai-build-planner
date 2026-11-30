// The optimiser as the player drives it: setup, a running search, a proposal. No DOM, no Pixi; the interface reads the
// signals. The search itself is `createOptimiserRun`; this adds the choices, the proposal and what ends it.
import { computed, effect, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { Stats } from "../engine/protocol";
import type { FitAnswer } from "../engine/session";
import {
  branchKey,
  type CandidateKind,
  candidateOf,
  composeState,
  createGoal,
  createOptimiserRun,
  differingStats,
  type EvaluationPool,
  type NodeValues,
  OPTIMISE_BUDGET,
  type OrderResult,
  orderPoints,
  PoolEvaluator,
  type ProposalBranch,
  pointsOver,
  type ResultCandidate,
  type RunBudget,
  type RunGoal,
  type RunOptions,
  type RunState,
  type SearchResult,
  splitBranches,
} from "../optimizer";
import { addCheck, type RoundTiming, recordSearch, type SearchTiming, startApply } from "../timings";
import { type BuildState, defaultAttribute, points } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { stepGain } from "./order-rows";
import type { RoundInfo } from "./progress-text";

/** The most rounds one run searches: after each, the proposal's tree is fitted and, when the fit chose differently, searched again. */
export const MAX_ROUNDS = 3;
/** A round must beat the best one before it by more than this (per cent of the goal's figure) to be shown instead. */
const BETTER_BY = 1e-9;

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
  /**
   * Points the search spent on the other figure because no take raised the goal's (free points are not left unspent); null
   * when there are none. No gain of the goal's figure is claimed for them.
   */
  filled: { points: number; figure: "defence" | "damage" } | null;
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

/** One of the proposals of a search as the choice row shows it: what it does to the goal and to the other side. */
export interface CandidateRow {
  kind: CandidateKind;
  goal: number | null;
  other: number | null;
  /** True once the tree was calculated with setTree; until then the figures are the search's own. */
  checked: boolean;
}

/** The levelling order of a proposal: not asked for, being worked out, ready, or failed. */
export type OrderState =
  | { phase: "idle" }
  | { phase: "working"; done: number; total: number }
  | { phase: "ready"; result: OrderResult }
  | { phase: "failed"; message: string };

/** The order of an applied proposal, kept to read until the build changes again. */
export interface KeptOrder {
  result: OrderResult;
  goal: RunGoal;
  baseStats: Stats;
  /** How many nodes the proposal took back. */
  removed: number;
}

/** The steps of an order as the list shows them: the passive steps, then the ascendancy steps. */
export const stepsOf = (result: OrderResult) => [...result.passive, ...result.ascendancy];

/** Share of the other side (defence for damage, damage for defence) a proposal must keep. */
export const KEEP_OTHER_SIDE = 0.9;
/** The one quiet line under the goal choice, per goal. */
export const GOAL_NOTE: Record<RunGoal, string> = {
  damage:
    "You get up to three proposals: one that loses no defence, one that keeps 90 % of it, one that keeps 75 %.",
  defence:
    "You get up to three proposals: one that loses no damage, one that keeps 90 % of it, one that keeps 75 %.",
  balanced: "Raises damage and defence together.",
};
/** The choices for the number of allocated points the search may take back. */
export const MOVABLE_CHOICES: readonly number[] = [0, 5, 10, 20];

export interface OptimiseDeps {
  graph: ReadonlySignal<TreeGraph | null>;
  build: ReadonlySignal<BuildState | null>;
  /** The pool for candidates, null when the engine cannot evaluate (no build, or a fake without evaluateMany). */
  pool: () => (EvaluationPool & { size?: number }) | null;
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
  /**
   * The fit of a proposal's tree on a helper: the numbers, what it chose (`choiceKey`) and the fitted build as a PoB code; null
   * when the build is not one the planner made or the engine cannot say. Used in place of `verify` when it answers.
   */
  fit?: (state: BuildState) => Promise<FitAnswer | null>;
  /** True when a run may go in rounds: the build is one the planner made, and the pool can fit on a helper and hold a frame. */
  canRound?: () => boolean;
  /** What the fit that made the gear, gems and helper skills on screen chose; null when that is not known. */
  screenChoice?: () => string | null;
  /** The helpers calculate on this build (a PoB code) in place of the build on screen until `null`. */
  setFrame?: (code: string | null) => Promise<void>;
  /** Takes the proposal over as one step of the history. */
  apply(state: BuildState): void;
  /** Called once after a proposal is applied; it is not waited for. */
  afterApply?: () => void;
  clock?: () => number;
  /** A sentence while Optimise must not search (the leveling guide is being made); null otherwise. */
  blocked?: () => string | null;
}

/** The first line of an engine message, without the traceback Lua appends. */
export function plainMessage(message: string): string {
  const cut = message.indexOf(" stack traceback");
  return (cut >= 0 ? message.slice(0, cut) : message).split("\n")[0]?.trim() ?? "";
}

/** The search's result as the proposal of one candidate: its tree and numbers, and only its own requirement lines. */
export function resultOfCandidate(found: SearchResult, c: ResultCandidate, stats: Stats): SearchResult {
  const { requirements: _balanced, ...rest } = found;
  return {
    ...rest,
    state: c.state,
    stats,
    score: c.score,
    ...(c.requirements && { requirements: c.requirements }),
  };
}

/**
 * True when `setTree`'s numbers for a proposal differ from the search's own and are no better than the build for the goal.
 * A missing figure cannot say the proposal is worse.
 */
function worseThan(
  found: SearchResult,
  goal: RunGoal,
  checked: { stats: Stats; differed: string[] },
): boolean {
  if (checked.differed.length === 0) return false;
  const damageKey = found.baseStats.CombinedDPS ? "CombinedDPS" : "TotalDPS";
  const gain = stepGain(goal, found.baseStats, checked.stats, damageKey);
  return gain !== null && gain <= 0;
}

/** True when two states hold the same nodes. */
const sameTree = (a: BuildState, b: BuildState): boolean =>
  a.allocated.size === b.allocated.size && [...a.allocated].every((i) => b.allocated.has(i));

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
  /** Allocated points the search may move: 0, 5, 10 or 20. */
  movable: Signal<number>;
  run: ReadonlySignal<RunState>;
  /** The round the run is in (of up to how many); null for a run that cannot go in rounds. */
  round: ReadonlySignal<RoundInfo | null>;
  proposal: ReadonlySignal<Proposal | null>;
  /** Text for the "notice" phase (build changed, engine error). */
  notice: ReadonlySignal<string>;
  /** True from start until the run ended; the heat map waits while it is true. */
  busy: ReadonlySignal<boolean>;
  /** The proposals of the search to choose from; null unless there are at least two. */
  candidates: ReadonlySignal<readonly CandidateRow[] | null>;
  /** The proposal shown. */
  chosenKind: ReadonlySignal<CandidateKind | null>;
  /** True while a chosen proposal is being checked; another choice waits. */
  choosing: ReadonlySignal<boolean>;
  /** Which proposal the check after the search is at (1-based) of how many wait; null when only one is, or none is checked. */
  checking: ReadonlySignal<{ at: number; of: number } | null>;
  chooseCandidate(kind: CandidateKind): void;
  /** The levelling order of the proposal shown. */
  order: ReadonlySignal<OrderState>;
  /** The order of the proposal that was applied, until the build changes again; null when none was asked for. */
  keptOrder: ReadonlySignal<KeptOrder | null>;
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
  /** Starts the search; `budget` replaces the budget of the button (the best-build rule's small pre-selection). */
  start(options?: { budget?: RunBudget; rounds?: boolean }): void;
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
  const round = signal<RoundInfo | null>(null);
  const proposal = signal<Proposal | null>(null);
  const notice = signal("");
  const order = signal<OrderState>({ phase: "idle" });
  const keptOrder = signal<KeptOrder | null>(null);
  /** The build as it stood right after Apply; the kept order belongs to it. */
  let keptFor: BuildState | null = null;
  const stopKeptWatch = effect(() => {
    const now = deps.build.value;
    if (keptFor !== null && now !== keptFor) {
      keptFor = null;
      keptOrder.value = null;
    }
  });
  const candidateStats = signal<ReadonlyMap<CandidateKind, { stats: Stats; checked: boolean }>>(new Map());
  const chosenKind = signal<CandidateKind | null>(null);
  const choosing = signal(false);
  const checking = signal<{ at: number; of: number } | null>(null);
  /** The search's result with its candidates, while the proposal of one of them is shown. */
  const foundResult = signal<SearchResult | null>(null);
  const candidates = computed<readonly CandidateRow[] | null>(() => {
    const p = proposal.value;
    const found = foundResult.value;
    const list = found?.candidates;
    if (!p || !found || !list || list.length < 2) return null;
    const damageKey = found.baseStats.CombinedDPS ? "CombinedDPS" : "TotalDPS";
    const other = p.goal === "damage" ? "defence" : "damage";
    return list.map((c) => {
      const held = candidateStats.value.get(c.kind);
      const stats = held?.stats ?? c.stats;
      return {
        kind: c.kind,
        goal: stepGain(p.goal, found.baseStats, stats, damageKey),
        other: stepGain(other, found.baseStats, stats, damageKey),
        checked: held?.checked ?? false,
      };
    });
  });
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
    if (phase.value === "proposal") return;
    resetOrder();
    foundResult.value = null;
    chosenKind.value = null;
    choosing.value = false;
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
    void endRounds();
    notice.value = text;
    phase.value = "notice";
  };

  /**
   * The search is done: the tree is calculated once with `setTree` (beside the display), and the proposal shows those numbers.
   * The timings say whether they differed from the search's own, and the console names the stats that did.
   */
  /** The proposal for a tree of the build on screen. */
  const proposalFor = (result: SearchResult, base: BuildState): Proposal => {
    const mine = result.state.allocated;
    const added = sortedDifference(mine, base.allocated);
    const removed = sortedDifference(base.allocated, mine);
    return {
      result,
      added,
      removed,
      empty: added.length === 0 && removed.length === 0,
      goal: startGoal,
      base,
      limits: startLimits,
      filled:
        result.fill && result.fill.spent > 0
          ? { points: result.fill.spent, figure: result.fill.figure }
          : null,
    };
  };

  /**
   * Calculates a tree beside the display: the fit of the tree when the build is one the planner made (`deps.fit`), else
   * `setTree` (`deps.verify`); null when that is not possible or fails.
   */
  const checkTree = async (
    state: BuildState,
    searched: Stats,
  ): Promise<{ stats: Stats; seconds: number; differed: string[]; fit: FitAnswer | null } | null> => {
    if (!deps.verify && !deps.fit) return null;
    const t = performance.now();
    try {
      const fit = deps.fit ? await deps.fit(state) : null;
      const calculated = fit?.stats ?? (deps.verify ? await deps.verify(state) : null);
      if (!calculated) return null;
      const differed = differingStats(searched, calculated);
      if (differed.length > 0)
        console.warn(
          `The proposal's numbers differ from setTree: ${differed.map((k) => `${k} ${searched[k]} against ${calculated[k]}`).join(", ")}`,
        );
      return { stats: calculated, seconds: (performance.now() - t) / 1000, differed, fit };
    } catch (e) {
      console.warn(`The proposal could not be checked: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };

  // ---- rounds ----
  /** What one round came to, once its tree was checked. */
  interface Checked {
    found: SearchResult;
    /** The tree shown for the round and its checked numbers. */
    result: SearchResult;
    list: ResultCandidate[];
    held: Map<CandidateKind, { stats: Stats; checked: boolean }>;
    check: SearchTiming["verify"];
    /** The fit of the shown tree; null when it was not fitted. */
    fit: FitAnswer | null;
    /** False when no tree of the round held up (the proposal is then empty). */
    kept: boolean;
  }
  interface Round extends Checked {
    at: number;
    /** The checked gain of the goal's figure against the build on screen, in per cent. */
    gain: number | null;
  }
  /** The rounds that beat the one before, in order; the last is the best. */
  let rounds: Round[] = [];
  let roundLog: RoundTiming[] = [];
  let roundAt = 1;
  let roundsOn = false;
  let roundStarted = 0;
  /** The tree the running round searches from (round 1: the build on screen). */
  let roundFrom: BuildState | null = null;
  /** The numbers of the build on screen the figures are measured against. */
  let screenStats: Stats | null = null;
  /** What the fit chose that the running round's candidates were calculated with; null when not known. */
  let frameChoice: string | null = null;
  let stopRequested = false;
  let framed = false;
  /** Seconds the searches of the run took, without the checks. */
  let searchSeconds = 0;
  let runCall: RunOptions | null = null;
  /** Trees the filling of free points may try, once, after the rounds; 0 when the searches fill by themselves. */
  let fillCount = 0;
  /** Set while the filling stage's search runs: it hands over the result. */
  let fillResolve: ((result: SearchResult | null) => void) | null = null;
  /** What the first round's preparation found out about the nodes; later rounds order their candidates by it. */
  let nodeValues: NodeValues | null = null;

  const endRounds = async (): Promise<void> => {
    if (!framed) return;
    framed = false;
    try {
      await deps.setFrame?.(null);
    } catch (e) {
      console.warn(`The helpers could not be set back: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const damageKeyOf = (stats: Stats): "CombinedDPS" | "TotalDPS" =>
    stats.CombinedDPS ? "CombinedDPS" : "TotalDPS";

  /** A later round's result with its figures against the build on screen: its own base is the tree of the round before. */
  const onScreen = (r: SearchResult, screen: Stats): SearchResult => {
    const goal = createGoal({ kind: startGoal, damageKey: damageKeyOf(screen) }, screen);
    const rescore = (stats: Stats, was: number): number => goal.score(stats) ?? was;
    return {
      ...r,
      baseStats: screen,
      score: rescore(r.stats, r.score),
      ...(r.candidates && {
        candidates: r.candidates.map((c) => ({ ...c, score: rescore(c.stats, c.score) })),
      }),
    };
  };

  /**
   * The tree of a round is calculated once beside the display (the fit, or `setTree`), and the proposal shows those numbers.
   * The shown tree first, then the other proposals in their order, until one holds up. "gone" when the run was cancelled or the
   * build changed while the checks ran.
   */
  const checkRound = async (
    found: SearchResult,
    at: number,
    unchanged: boolean,
  ): Promise<Checked | "gone"> => {
    const base = startBase as BuildState;
    const from = roundFrom ?? base;
    let result = found;
    let check: SearchTiming["verify"] = null;
    let fit: FitAnswer | null = null;
    let list = found.candidates ?? [];
    let kept: { state: BuildState; stats: Stats; kind?: CandidateKind } | null = null;
    const held = new Map<CandidateKind, { stats: Stats; checked: boolean }>();
    if (!unchanged) {
      const shownFirst = list.find((c) => sameTree(c.state, found.state));
      const queue: { state: BuildState; stats: Stats; kind?: CandidateKind }[] = [
        shownFirst
          ? { state: shownFirst.state, stats: shownFirst.stats, kind: shownFirst.kind }
          : { state: found.state, stats: found.stats },
        ...list
          .filter((c) => c !== shownFirst)
          .map((c) => ({ state: c.state, stats: c.stats, kind: c.kind })),
      ];
      const dropped = new Set<CandidateKind>();
      for (const [index, item] of queue.entries()) {
        checking.value = queue.length > 1 ? { at: index + 1, of: queue.length } : null;
        const checked = await checkTree(item.state, item.stats);
        // cancelled, or the build changed, while the check ran
        if (phase.peek() !== "running" || startBase !== base || roundAt !== at) return "gone";
        if (checked && worseThan(found, startGoal, checked)) {
          if (item.kind) dropped.add(item.kind);
          continue;
        }
        if (item.kind)
          held.set(item.kind, { stats: checked?.stats ?? item.stats, checked: checked !== null });
        kept = { ...item, stats: checked?.stats ?? item.stats };
        if (checked) {
          check = { seconds: checked.seconds, differed: checked.differed };
          fit = checked.fit;
        }
        break;
      }
      list = list.filter((c) => !dropped.has(c.kind));
    }
    if (kept) {
      result = { ...found, state: kept.state, stats: kept.stats };
      if (kept.kind) {
        const c = found.candidates?.find((x) => x.kind === kept?.kind);
        if (c) result = resultOfCandidate(found, c, kept.stats);
      }
      // what the clean-up and the filling did belongs to the search's own tree, not to another proposal
      if (!sameTree(result.state, found.state)) {
        const { fill: _fill, cleanup: _cleanup, ...rest } = result;
        result = rest;
      }
    } else if (!unchanged) {
      // every proposal came out worse than the build: the panel says nothing better was found
      result = { ...found, state: from, stats: found.baseStats, score: 1 };
      list = [];
    }
    return { found, result, list, held, check, fit, kept: kept !== null };
  };

  /** The proposal of a round, shown in place of the running search. */
  const present = (c: Checked, base: BuildState): void => {
    const shown = c.list.find((x) => sameTree(x.state, c.result.state));
    candidateStats.value = new Map(
      c.list.map((x) => [x.kind, c.held.get(x.kind) ?? { stats: x.stats, checked: false }]),
    );
    const found = { ...c.found, candidates: c.list };
    foundResult.value = c.list.length > 1 ? found : null;
    chosenKind.value = c.list.length > 1 ? (shown?.kind ?? null) : null;
    choosing.value = false;
    checking.value = null;
    proposal.value = proposalFor(c.result, base);
    phase.value = "proposal";
    const evaluations = roundLog.reduce((sum, r) => sum + r.evaluations, 0);
    recordSearch({
      goal: startGoal,
      move: runInfo.move,
      free: runInfo.free,
      seconds: searchSeconds,
      evaluations: evaluations > 0 ? evaluations : c.result.evaluations,
      stopReason: c.result.stopReason,
      gain: Number.isFinite(c.result.score) ? (c.result.score - 1) * 100 : null,
      helpers: Math.max(1, (deps.pool()?.size ?? 1) - 1),
      verify: c.check,
      ...(roundsOn && { rounds: roundLog }),
    });
  };

  /** Ends the rounds with the best one (or the empty first round) and shows its proposal. */
  const conclusion = async (empty: Checked | null, base: BuildState): Promise<void> => {
    let best = rounds.at(-1) ?? empty;
    if (!best) return;
    const at = rounds.length > 0 ? (rounds.at(-1) as Round).at : 1;
    // the free points are filled once, on the round that is shown (see `fillStage`)
    if (fillCount > 0 && rounds.length > 0 && !stopRequested) {
      const filled = await fillStage(rounds[rounds.length - 1] as Round, base);
      if (phase.peek() !== "running" || startBase !== base) return;
      if (filled) {
        rounds[rounds.length - 1] = filled;
        best = filled;
      }
    }
    roundLog = roundLog.map((r) => ({ ...r, shown: r.round === at }));
    await endRounds();
    if (phase.peek() !== "running" || startBase !== base) return;
    present(best, base);
  };

  /**
   * Free points go to the other figure once, after the rounds: a search from the shown round's tree on its fitted build that
   * does nothing but the filling, then one check. Filling in every round changed the gear and gems and so brought another round.
   * Null when nothing was filled, the filled tree is not checked as at least as good, or the run was stopped.
   */
  const fillStage = async (round: Round, base: BuildState): Promise<Round | null> => {
    const g = deps.graph.peek();
    const pool = deps.pool();
    const call = runCall;
    if (!g || !pool || !call || !round.fit || !screenStats) return null;
    const started = performance.now();
    try {
      await deps.setFrame?.(round.fit.code);
      framed = true;
    } catch {
      return null;
    }
    if (phase.peek() !== "running" || startBase !== base) return null;
    roundFrom = round.result.state;
    const out = await new Promise<SearchResult | null>((resolve) => {
      fillResolve = resolve;
      void runnerFor(pool, g).start(round.result.state, {
        ...call,
        origin: base,
        reference: screenStats as Stats,
        ...(nodeValues && { reuse: nodeValues }),
        candidates: false,
        meetRequirements: false,
        budget: {
          ...(call.budget as RunBudget),
          evaluations: 0,
          fallbackEvaluations: 0,
          secondEvaluations: 0,
          cleanupEvaluations: 0,
          fillEvaluations: fillCount,
        },
      });
    });
    if (!out || sameTree(out.state, round.result.state) || phase.peek() !== "running" || startBase !== base)
      return null;
    const checked = await checkTree(out.state, out.stats);
    if (phase.peek() !== "running" || startBase !== base || !checked?.fit) return null;
    const key = damageKeyOf(screenStats);
    const gain = stepGain(startGoal, screenStats, checked.stats, key);
    if (gain === null || round.gain === null || gain < round.gain - BETTER_BY) return null;
    const old = round.result.state;
    const result: SearchResult = {
      ...round.result,
      state: out.state,
      stats: checked.stats,
      ...(out.fill && { fill: out.fill }),
    };
    roundLog.push({
      round: round.at,
      evaluations: out.evaluations,
      seconds: (performance.now() - started) / 1000,
      gain,
      damage: checked.stats.TotalDPS ?? null,
      ascendancy: points(g, out.state).ascendancy.used,
      cleaned: null,
      next: `free points filled: ${(out.fill?.spent ?? 0) + (out.fill?.gained ?? 0)}`,
      shown: false,
    });
    return {
      ...round,
      result,
      list: round.list.map((c) =>
        sameTree(c.state, old) ? { ...c, state: out.state, stats: checked.stats } : c,
      ),
      check: { seconds: checked.seconds, differed: checked.differed },
      fit: checked.fit,
      gain,
    };
  };

  /** Searches again from `from`, with every candidate calculated on the build the helpers hold now. */
  const beginRound = (from: BuildState): boolean => {
    const g = deps.graph.peek();
    const pool = deps.pool();
    if (!g || !pool || !runCall || !startBase) return false;
    roundFrom = from;
    roundStarted = performance.now();
    void runnerFor(pool, g).start(from, {
      ...runCall,
      ...(roundAt > 1 && {
        origin: startBase,
        ...(screenStats && { reference: screenStats }),
        ...(nodeValues && { reuse: nodeValues }),
      }),
    });
    return true;
  };

  /**
   * A round's search is done: its tree is checked, and the run goes on with another round, or ends with the best round. The
   * checked figure of a round decides which one is shown; ties keep the earlier round.
   */
  const conclude = async (searched: SearchResult): Promise<void> => {
    const base = startBase;
    if (!base) return;
    const at = roundAt;
    searchSeconds += (performance.now() - roundStarted) / 1000;
    if (at === 1) {
      screenStats = searched.baseStats;
      nodeValues = searched.nodeValues ?? null;
    }
    const screen = screenStats ?? searched.baseStats;
    const from = roundFrom ?? base;
    const found = at === 1 ? searched : onScreen(searched, screen);
    const cleaned = found.cleanup ? found.cleanup.dropped : null;
    const g = deps.graph.peek();
    const row = (gain: number | null, then: string, kept: SearchResult | null = null): RoundTiming => ({
      round: at,
      evaluations: found.evaluations,
      seconds: (performance.now() - roundStarted) / 1000,
      gain,
      damage: kept?.stats.TotalDPS ?? null,
      ascendancy: kept && g ? points(g, kept.state).ascendancy.used : null,
      cleaned,
      next: then,
      shown: false,
    });
    // "Stop" in a later round shows the best checked round so far; the running round is not checked
    if (stopRequested && rounds.length > 0) {
      roundLog.push(row(null, "stopped"));
      await conclusion(null, base);
      return;
    }
    // a first round that raised nothing for the goal is "nothing better" whatever the clean-up moved: taking inert nodes out
    // of a converged tree (the filling puts others in) is no proposal, and checking it would cost a fit and a second stage
    const noGain =
      at === 1 && found.score <= 1 + 1e-4 && (found.candidates ?? []).every((c) => c.score <= 1 + 1e-4);
    const unchanged = sameTree(found.state, from) || noGain;
    const checked: Checked | "gone" = unchanged
      ? {
          found,
          result: noGain ? { ...found, state: from, stats: found.baseStats, score: 1 } : found,
          list: found.candidates ?? [],
          held: new Map(),
          check: null,
          fit: null,
          kept: false,
        }
      : await checkRound(found, at, false);
    if (checked === "gone") return;

    const key = damageKeyOf(screen);
    const gain = checked.kept ? stepGain(startGoal, screen, checked.result.stats, key) : null;
    const before = rounds.at(-1);
    const better =
      checked.kept &&
      (before === undefined || (gain !== null && before.gain !== null && gain > before.gain + BETTER_BY));
    if (better) rounds.push({ ...checked, at, gain });

    let then: string;
    if (!roundsOn) then = "single";
    else if (!better)
      then = unchanged
        ? "nothing better (the search found no other tree)"
        : checked.kept
          ? "nothing better (the checked figure is not above the round before)"
          : "nothing better (the checks gave nothing above the build)";
    else if (stopRequested) then = "stopped";
    else if (at >= MAX_ROUNDS) then = "three rounds";
    else if (found.stoppedEarly) then = "stopped early";
    else if (!checked.fit || checked.fit.choice === "") then = "no fit";
    else if (checked.fit.choice === frameChoice) then = "fit repeated";
    else then = "next round";
    roundLog.push(row(gain, then, checked.kept ? checked.result : null));

    if (then === "next round" && checked.fit) {
      try {
        await deps.setFrame?.(checked.fit.code);
        framed = true;
      } catch (e) {
        console.warn(
          `The helpers could not take the fitted build: ${e instanceof Error ? e.message : String(e)}`,
        );
        roundLog[roundLog.length - 1] = row(gain, "no fit", checked.kept ? checked.result : null);
      }
      if (phase.peek() !== "running" || startBase !== base || roundAt !== at) return;
      if (framed) {
        frameChoice = checked.fit.choice;
        roundAt = at + 1;
        round.value = { at: roundAt, of: MAX_ROUNDS };
        checking.value = null;
        if (beginRound(checked.result.state)) return;
      }
    }
    await conclusion(checked, base);
  };

  /** Shows another proposal of the search; its tree is checked with `setTree` first, one check at a time. */
  const chooseCandidate = (kind: CandidateKind): void => {
    const found = foundResult.value;
    const base = startBase;
    const c = found?.candidates?.find((x) => x.kind === kind);
    if (!found || !base || !c || phase.peek() !== "proposal" || choosing.peek() || chosenKind.peek() === kind)
      return;
    choosing.value = true;
    void (async () => {
      let stats = candidateStats.peek().get(kind)?.stats ?? c.stats;
      let checked = candidateStats.peek().get(kind)?.checked ?? false;
      if (!checked) {
        const calculated = await checkTree(c.state, stats);
        if (calculated && worseThan(found, startGoal, calculated)) {
          // the check shows it is no better than the build: it is not offered any more
          if (phase.peek() === "proposal" && startBase === base && foundResult.peek() === found) {
            const rest = (found.candidates ?? []).filter((x) => x.kind !== kind);
            candidateStats.value = new Map([...candidateStats.peek()].filter(([k]) => k !== kind));
            foundResult.value = { ...found, candidates: rest };
          }
          choosing.value = false;
          return;
        }
        if (calculated) {
          stats = calculated.stats;
          checked = true;
          addCheck({ seconds: calculated.seconds, differed: calculated.differed });
        }
      }
      // closed, or the build changed, while the check ran
      if (phase.peek() !== "proposal" || startBase !== base || foundResult.peek() !== found) {
        choosing.value = false;
        return;
      }
      candidateStats.value = new Map(candidateStats.peek()).set(kind, { stats, checked });
      chosenKind.value = kind;
      proposal.value = proposalFor(resultOfCandidate(found, c, stats), base);
      choosing.value = false;
    })();
  };

  const onRun = (state: RunState): void => {
    run.value = state;
    if (phase.peek() !== "running") return;
    if (fillResolve && (state.kind === "done" || state.kind === "stopped" || state.kind === "error")) {
      const hand = fillResolve;
      fillResolve = null;
      hand(state.kind === "done" ? state.result : null);
      return;
    }
    if (state.kind === "done") {
      void conclude(state.result);
    } else if (state.kind === "stopped") {
      if (state.reason === "build-changed") showNotice("The build changed, so the search stopped.");
      else if (stopRequested && rounds.length > 0 && startBase) {
        // "Stop" while a later round prepares: the best checked round so far is shown
        const row = roundLog.at(-1);
        if (!row || row.round !== roundAt)
          roundLog.push({
            round: roundAt,
            evaluations: 0,
            seconds: 0,
            gain: null,
            damage: null,
            ascendancy: null,
            cleaned: null,
            next: "stopped",
            shown: false,
          });
        void conclusion(null, startBase);
      } else {
        void endRounds();
        phase.value = "setup";
      }
    } else if (state.kind === "error") {
      showNotice(`The search failed: ${plainMessage(state.message)}`);
    }
  };

  /** One runner per pool and tree. */
  function runnerFor(pool: EvaluationPool & { size?: number }, graph: TreeGraph) {
    if (runner?.pool === pool && runner.graph === graph) return runner.run;
    runner?.run.cancel();
    runner?.unsubscribe();
    const made = createOptimiserRun({ pool, graph, ...(deps.clock && { clock: deps.clock }) });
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
    void endRounds();
  };

  return {
    phase,
    goal,
    movable,
    run,
    round,
    proposal,
    notice,
    busy,
    order,
    keptOrder,
    candidates,
    chosenKind,
    choosing,
    checking,
    chooseCandidate,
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
    start(options) {
      const reason = deps.blocked?.() ?? null;
      if (reason !== null) {
        showNotice(reason);
        return;
      }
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
      checking.value = null;
      rounds = [];
      roundLog = [];
      roundAt = 1;
      stopRequested = false;
      searchSeconds = 0;
      screenStats = null;
      nodeValues = null;
      roundsOn =
        options?.rounds !== false &&
        deps.fit !== undefined &&
        deps.setFrame !== undefined &&
        deps.canRound?.() === true;
      frameChoice = roundsOn ? (deps.screenChoice?.() ?? null) : null;
      const budget = options?.budget ?? OPTIMISE_BUDGET;
      fillCount = roundsOn ? (budget.fillEvaluations ?? 0) : 0;
      fillResolve = null;
      round.value = roundsOn ? { at: 1, of: MAX_ROUNDS } : null;
      phase.value = "running";
      // The search may spend what the header shows as free: the points of the build state plus those free points.
      const used = points(g, b);
      startLimits = {
        passive: used.passive.used + deps.freePoints.peek(),
        ascendancy: used.ascendancy.used + deps.freeAscendancyPoints.peek(),
      };
      runCall = {
        goal: goal.peek(),
        redistributable: movable.peek(),
        locked: deps.avoided
          ? new Set([...deps.outside.peek(), ...deps.avoided.peek()])
          : deps.outside.peek(),
        ...(deps.outsideGroups && { lockedGroups: deps.outsideGroups.peek() }),
        ...(deps.fixed && { fixed: deps.fixed.peek() }),
        limits: startLimits,
        budget: roundsOn && fillCount > 0 ? { ...budget, fillEvaluations: 0 } : budget,
        candidates: true,
        meetRequirements: true,
        seed: 1,
      };
      roundFrom = b;
      roundStarted = performance.now();
      void runnerFor(pool, g).start(b, runCall);
    },
    finish() {
      if (phase.peek() !== "running") return;
      stopRequested = true;
      runner?.run.finish();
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
      const asked = order.peek();
      phase.value = "closed";
      proposal.value = null;
      if (!p.empty && tree && !nothing) {
        startApply();
        deps.apply(tree);
        deps.afterApply?.();
        if (asked.phase === "ready") {
          keptFor = deps.build.peek();
          keptOrder.value = {
            result: asked.result,
            goal: p.goal,
            baseStats: p.result.baseStats,
            removed: removed.length,
          };
        }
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
      stopKeptWatch();
      stopResetWatch();
      stopRejectedWatch();
      stopCompositionWatch();
      evalRun?.abort();
      orderRun?.abort();
      runner?.run.cancel();
      runner?.unsubscribe();
      runner = null;
      void endRounds();
    },
  };
}
