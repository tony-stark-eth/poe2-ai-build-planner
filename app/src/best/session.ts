// The best-build run as the app and the tools see it: one run at a time, with progress, cancel and the result. The steps are
// in `run.ts`; this holds the state, the guard against other long runs and the signals the interface reads.
import { computed, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import {
  type BestDeps,
  type BestProgress,
  type BestRequest,
  type BestResult,
  type BestStore,
  finalKey,
  runBest,
  runUniquesStage,
} from "./run";
import { isUniquesVersion, uniquesRowKey } from "./uniques";

export type BestState =
  | { kind: "idle" }
  | { kind: "running"; request: BestRequest; progress: BestProgress | null }
  | {
      kind: "ready";
      request: BestRequest;
      result: BestResult;
      /**
       * Present while the stage with unique items runs after the plain result (its latest step; null before the first). The
       * plain result is shown and stored meanwhile; the session counts as running, so everything else waits as for the rule.
       */
      uniques?: { progress: BestProgress | null };
      /** The sentence why the last stage did not run to its end (an error, not a stop). */
      uniquesError?: string;
    }
  | { kind: "failed"; request: BestRequest; message: string };

export interface BestSessionDeps {
  deps(): BestDeps | null;
  store(): BestStore | null;
  /** A sentence while another long run (Optimise, the guide, a ranking) holds the engine; null otherwise. */
  blocked(): string | null;
}

export interface BestSession {
  state: Signal<BestState>;
  running: ReadonlySignal<boolean>;
  /** A sentence for why the last `start` answered "busy"; empty otherwise. */
  busyReason: Signal<string>;
  /**
   * Starts the rule for the request (or goes on from what an earlier run kept; a finished result is opened again). "busy" while
   * something else runs or a run for another request is going; "started" otherwise, also when the same request already runs.
   */
  start(request: BestRequest): "started" | "busy";
  /** Stops the run (or the stage with unique items); the steps finished so far are kept. */
  cancel(): void;
  /**
   * Runs only the stage with unique items on the shown result that has none yet (the player asked for it). "busy" while something
   * else runs; "started" otherwise.
   */
  tryUniques(): "started" | "busy";
  /** Stops the stage with unique items, if it runs, and answers when the winner is back on screen. The plain result stays. */
  stopUniques(): Promise<void>;
  /** After a failed answer was given: back to idle. */
  forgetOutcome(): void;
  /**
   * Makes the second version of the shown result (the winner wearing unique items) a build of the player's list, opens it and
   * waits until it is fitted. An `error` sentence when there is none to take over.
   */
  takeUniques(): Promise<{ error: string | null }>;
}

const same = (a: BestRequest, b: BestRequest): boolean =>
  a.className === b.className && a.gearTier === b.gearTier;

export function createBestSession(options: BestSessionDeps): BestSession {
  const state = signal<BestState>({ kind: "idle" });
  const busyReason = signal("");
  let current: { request: BestRequest; controller: AbortController; deps: BestDeps } | null = null;
  let stage: Promise<void> | null = null;
  // one truth for "the rule holds the engine": the run, and the stage that follows it
  const running = computed(
    () =>
      state.value.kind === "running" || (state.value.kind === "ready" && state.value.uniques !== undefined),
  );

  async function go(
    request: BestRequest,
    controller: AbortController,
    deps: BestDeps,
    store: BestStore,
  ): Promise<void> {
    const live = (): boolean => current?.controller === controller;
    const end = await runBest(deps, request, store, controller.signal, (progress) => {
      if (live()) state.value = { kind: "running", request, progress };
    });
    if (!live()) return;
    if (end.kind === "done") {
      // the plain result stands (stored, shown); the stage with unique items follows by itself only for a result made in this run
      if (end.fresh === true && end.result.withUniques === undefined && deps.uniques) {
        beginStage(request, end.result, controller, deps, store);
        return;
      }
      current = null;
      state.value = { kind: "ready", request, result: end.result };
      return;
    }
    current = null;
    if (end.kind === "failed") state.value = { kind: "failed", request, message: end.message };
    else state.value = { kind: "idle" };
  }

  /** The stage: the state stays `ready` with the result, `uniques` says it runs; `current` stays set, so nothing else starts. */
  function beginStage(
    request: BestRequest,
    result: BestResult,
    controller: AbortController,
    deps: BestDeps,
    store: BestStore,
  ): void {
    current = { request, controller, deps };
    state.value = { kind: "ready", request, result, uniques: { progress: null } };
    const live = (): boolean => current?.controller === controller;
    stage = (async () => {
      const end = await runUniquesStage(deps, result, store, controller.signal, (progress) => {
        if (live()) state.value = { kind: "ready", request, result, uniques: { progress } };
      });
      if (!live()) return;
      current = null;
      if (end.kind === "done") state.value = { kind: "ready", request, result: end.result };
      else if (end.kind === "failed")
        state.value = { kind: "ready", request, result, uniquesError: end.message };
      else state.value = { kind: "ready", request, result };
    })().finally(() => {
      stage = null;
    });
  }

  return {
    state,
    running,
    busyReason,
    start(request) {
      busyReason.value = "";
      if (current) {
        if (same(current.request, request)) return "started";
        busyReason.value = `A best-build run for ${current.request.className} is going. Ask again when it has ended.`;
        return "busy";
      }
      const reason = options.blocked();
      if (reason !== null) {
        busyReason.value = reason;
        return "busy";
      }
      const deps = options.deps();
      const store = options.store();
      if (!deps || !store) {
        busyReason.value = "The calculation engine is not running.";
        return "busy";
      }
      const controller = new AbortController();
      current = { request, controller, deps };
      state.value = { kind: "running", request, progress: null };
      void go(request, controller, deps, store);
      return "started";
    },
    tryUniques() {
      busyReason.value = "";
      const s = state.peek();
      if (s.kind !== "ready" || s.uniques !== undefined || s.result.withUniques !== undefined) return "busy";
      if (current) {
        busyReason.value = "A best-build run is going.";
        return "busy";
      }
      const reason = options.blocked();
      const deps = options.deps();
      const store = options.store();
      if (reason !== null || !deps?.uniques || !store) {
        busyReason.value = reason ?? "The calculation engine is not running.";
        return "busy";
      }
      beginStage(s.request, s.result, new AbortController(), deps, store);
      return "started";
    },
    async stopUniques() {
      const s = state.peek();
      if (s.kind !== "ready" || s.uniques === undefined || !current) return;
      const ending = stage;
      current.controller.abort();
      current.deps.abortWork();
      await ending;
    },
    cancel() {
      if (!current) return;
      current.controller.abort();
      current.deps.abortWork();
      // the run ends itself: it stops the search, puts back what was open and then sets the state to idle
    },
    forgetOutcome() {
      const s = state.peek();
      // the stage with unique items holds the engine: its screen goes away only when it has ended or was stopped
      if (s.kind === "ready" && s.uniques !== undefined) return;
      if (s.kind === "failed" || s.kind === "ready") state.value = { kind: "idle" };
    },
    async takeUniques() {
      const s = state.peek();
      if (s.kind !== "ready") return { error: "There is no best build to take over." };
      const { result } = s;
      const version = result.withUniques;
      if (!result.winner || !isUniquesVersion(version))
        return { error: "There is no version with unique items to take over." };
      const deps = options.deps();
      const store = options.store();
      if (!deps || !store) return { error: "The calculation engine is not running." };
      try {
        const snapshot = await store.snapshot(
          result.key,
          uniquesRowKey(finalKey(result.winner.id, result.winner.ascendancy)),
        );
        if (!snapshot) return { error: "The build with unique items is not kept on this device." };
        const id = await deps.place(null, { snapshot, name: version.buildName, skill: result.winner.name });
        return id === null ? { error: "The build could not be opened." } : { error: null };
      } catch (e) {
        return { error: (e instanceof Error ? e.message : String(e)).split("\n")[0] || "It failed." };
      }
    },
  };
}
