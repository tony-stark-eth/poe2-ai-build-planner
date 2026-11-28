// The optimiser as the player drives it: setup, a running search, a proposal. No DOM, no Pixi; the interface reads the
// signals. The search itself is `createOptimiserRun`; this adds the choices, the proposal and what ends it.
import { computed, effect, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import {
  createOptimiserRun,
  type EvaluationPool,
  type RunGoal,
  type RunState,
  type SearchResult,
} from "../optimizer";
import { type BuildState, points } from "../tree/build";
import type { TreeGraph } from "../tree/model";

export type OptimisePhase = "closed" | "setup" | "running" | "proposal" | "notice";

export interface Proposal {
  result: SearchResult;
  /** Graph indices the proposal adds to and removes from the build on screen. */
  added: readonly number[];
  removed: readonly number[];
  /** True when the proposal changes nothing (no better tree was found). */
  empty: boolean;
}

/** How long a search may run. */
export const TIME_LIMIT_MS = 30_000;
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
  /**
   * Graph indices of nodes of the build that the search must not remove: those whose points the app counts differently
   * from the search (weapon-set nodes, nodes PoB2 gives for free). Taking them back would look like spare points.
   */
  fixed?: ReadonlySignal<ReadonlySet<number>>;
  /** Takes the proposal over as one step of the history. */
  apply(state: BuildState): void;
  clock?: () => number;
}

/** The first line of an engine message, without the traceback Lua appends. */
export function plainMessage(message: string): string {
  const cut = message.indexOf(" stack traceback");
  return (cut >= 0 ? message.slice(0, cut) : message).split("\n")[0]?.trim() ?? "";
}

const sortedDifference = (from: ReadonlySet<number>, without: ReadonlySet<number>): number[] =>
  [...from].filter((i) => !without.has(i)).sort((a, b) => a - b);

export function createOptimise(deps: OptimiseDeps): {
  phase: ReadonlySignal<OptimisePhase>;
  goal: Signal<RunGoal>;
  /** Allocated points the search may move: 0, 5, 10 or 20. */
  movable: Signal<number>;
  run: ReadonlySignal<RunState>;
  proposal: ReadonlySignal<Proposal | null>;
  /** Text for the "notice" phase (build changed, engine error). */
  notice: ReadonlySignal<string>;
  /** True from start until the run ended; the heat map waits while it is true. */
  busy: ReadonlySignal<boolean>;
  open(): void;
  close(): void;
  start(): void;
  finish(): void;
  cancel(): void;
  applyProposal(): void;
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
  const busy = computed(() => phase.value === "running");

  /** The build the search or the proposal belongs to. */
  let startBase: BuildState | null = null;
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

  const onRun = (state: RunState): void => {
    run.value = state;
    if (phase.peek() !== "running") return;
    if (state.kind === "done") {
      const base = startBase;
      if (!base) return;
      const mine = state.result.state.allocated;
      const added = sortedDifference(mine, base.allocated);
      const removed = sortedDifference(base.allocated, mine);
      proposal.value = {
        result: state.result,
        added,
        removed,
        empty: added.length === 0 && removed.length === 0,
      };
      phase.value = "proposal";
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
  };

  return {
    phase,
    goal,
    movable,
    run,
    proposal,
    notice,
    busy,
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
      proposal.value = null;
      phase.value = "running";
      // The search may spend what the header shows as free: the points of the build state plus those free points.
      const used = points(g, b);
      void runnerFor(pool, g).start(b, {
        goal: goal.peek(),
        redistributable: movable.peek(),
        locked: deps.outside.peek(),
        ...(deps.fixed && { fixed: deps.fixed.peek() }),
        limits: {
          passive: used.passive.used + deps.freePoints.peek(),
          ascendancy: used.ascendancy.used + deps.freeAscendancyPoints.peek(),
        },
        timeLimitMs: TIME_LIMIT_MS,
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
      phase.value = "closed";
      proposal.value = null;
      if (!p.empty) deps.apply(p.result.state);
    },
    discard() {
      proposal.value = null;
      phase.value = "closed";
    },
    dispose() {
      stopWatching();
      runner?.run.cancel();
      runner?.unsubscribe();
      runner = null;
    },
  };
}
