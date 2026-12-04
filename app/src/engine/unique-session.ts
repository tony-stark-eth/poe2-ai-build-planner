import { computed, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { KeyValueStore } from "../data/kv";
import type { NewBuildCode, Outcome, UniqueRanking } from "./pool";
import type { GearTier, UniqueWear } from "./protocol";
import {
  failedRow,
  orderRows,
  pickUniques,
  rowOf,
  type UniqueFindings,
  type UniqueHeader,
  type UniquePick,
  type UniqueRow,
  wearWith,
} from "./unique-find";

/** What the job needs to know about the build on screen when it starts. */
export interface UniqueContext {
  /** Names the build (tree, main skill, assumed gear, worn uniques); the findings are for exactly this one. */
  fingerprint: string;
  /** The key the pool keeps the first stage under and the store keeps the findings under (build, PoB2 commit, engine). */
  key: string;
  level: number;
  tier: GearTier;
  /** The unique items the build wears now. */
  worn: UniqueWear[];
  /** What the header shows: the numbers every row is compared with. */
  header: UniqueHeader;
}

export type UniquePhase = "measuring" | "fitting";

export type UniqueState =
  | { kind: "idle" }
  | { kind: "running"; fingerprint: string; phase: UniquePhase; done: number; total: number }
  | { kind: "ready"; fingerprint: string; findings: UniqueFindings }
  | { kind: "failed"; fingerprint: string; message: string }
  | { kind: "superseded" };

export interface UniqueSessionDeps {
  /** Names the build on screen; null while there is none. */
  fingerprint: ReadonlySignal<string | null>;
  /** The inputs of a run for the build on screen, or the sentence why it has none (its own items, no numbers, being made). */
  context(): Promise<{ context: UniqueContext } | { refused: string }>;
  /** The first stage and the estimate (`pool.rankUniques` with `worn`); null while the engine is not running. */
  rank(
    context: UniqueContext,
    options: { signal: AbortSignal; onProgress: (done: number, total: number) => void },
  ): Promise<Outcome<UniqueRanking>> | null;
  /** One fit of the build with these unique items (`pool.fitOnHelper` with the build's own request); null when the engine cannot. */
  fit(context: UniqueContext, wear: UniqueWear[]): Promise<Outcome<NewBuildCode>> | null;
  /** How many fits may run at once (the evaluation workers of the pool). */
  parallel(): number;
  /** Where findings are kept between runs (the engine file store). */
  store(): KeyValueStore | null;
  /** True while Optimise searches. */
  optimiseRunning(): boolean;
  /** True while the leveling guide is made. */
  guideRunning(): boolean;
  /** True while a skill ranking runs. */
  rankRunning(): boolean;
  /** True while another long run (the best-build rule) holds the engine. */
  otherRunning?(): boolean;
}

export type UniqueStart = "started" | "busy" | { refused: string };

export interface UniqueSession {
  state: Signal<UniqueState>;
  /** True while the job runs. */
  running: ReadonlySignal<boolean>;
  /** True when findings are ready and the build on screen is not the one they were made for. */
  stale: ReadonlySignal<boolean>;
  /**
   * Starts the job for the build on screen, or answers at once from what is kept for it. "busy" while Optimise, the guide, a
   * ranking or the best-build rule runs (or the job runs for another build); `{ refused }` with a sentence for a build the job
   * cannot work on. The state is `running` before the first await. Never rejects; the outcome is in `state`.
   */
  start(): Promise<UniqueStart>;
  /** Stops a run. The state goes back to idle. */
  cancel(): void;
  /** After a failed or superseded answer was given: back to idle. */
  forgetOutcome(): void;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "";

/** The key findings are kept under; `v1` is the format of `UniqueFindings`. */
export const findingsKey = (contextKey: string): string => `uniques:v1:${contextKey}`;

/** True when a stored value has the shape of findings for this build (anything else is asked again). */
function validFindings(value: unknown, fingerprint: string): value is UniqueFindings {
  if (typeof value !== "object" || value === null) return false;
  const f = value as Partial<UniqueFindings>;
  return (
    f.fingerprint === fingerprint &&
    Array.isArray(f.rows) &&
    typeof f.candidates === "number" &&
    typeof f.measured === "number" &&
    typeof f.header === "object" &&
    f.header !== null
  );
}

/**
 * What the app knows about the unique items of the build on screen: the first stage on the ranking (one measurement per item),
 * a fit with the item worn for the best few, and the verdict of each. Kept per build fingerprint in memory and in the store.
 */
export function createUniqueSession(deps: UniqueSessionDeps): UniqueSession {
  const state = signal<UniqueState>({ kind: "idle" });
  const memory = new Map<string, UniqueFindings>();
  let current: { fingerprint: string; controller: AbortController } | null = null;
  const running = computed(() => state.value.kind === "running");
  const stale = computed(() => {
    const s = state.value;
    return s.kind === "ready" && s.findings.fingerprint !== deps.fingerprint.value;
  });

  async function kept(context: UniqueContext): Promise<UniqueFindings | undefined> {
    const hit = memory.get(context.fingerprint);
    if (hit) return hit;
    const stored = await deps
      .store()
      ?.get<unknown>(findingsKey(context.key))
      .catch(() => undefined);
    if (!validFindings(stored, context.fingerprint)) return undefined;
    memory.set(context.fingerprint, stored);
    return stored;
  }

  async function keep(context: UniqueContext, findings: UniqueFindings): Promise<void> {
    memory.set(context.fingerprint, findings);
    await deps
      .store()
      ?.put(findingsKey(context.key), findings)
      .catch(() => {});
  }

  /** Runs `job` for every item with at most `limit` at once, in the order of the list. */
  async function inParallel<T, R>(
    items: readonly T[],
    limit: number,
    stop: () => boolean,
    job: (item: T, index: number) => Promise<R>,
  ): Promise<Array<R | undefined>> {
    const out: Array<R | undefined> = new Array(items.length).fill(undefined);
    let next = 0;
    const worker = async () => {
      while (next < items.length && !stop()) {
        const index = next++;
        out[index] = await job(items[index] as T, index);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
    return out;
  }

  async function run(context: UniqueContext, controller: AbortController): Promise<void> {
    const live = () => current?.controller === controller;
    const progress = (phase: UniquePhase, done: number, total: number) => {
      if (live()) state.value = { kind: "running", fingerprint: context.fingerprint, phase, done, total };
    };
    const superseded = () => {
      if (!live()) return;
      current = null;
      state.value = { kind: "superseded" };
    };
    try {
      const hit = await kept(context);
      if (hit) {
        if (!live()) return;
        current = null;
        state.value = { kind: "ready", fingerprint: context.fingerprint, findings: hit };
        return;
      }
      if (!live()) return;
      if (deps.fingerprint.peek() !== context.fingerprint) return superseded();
      const rank = deps.rank(context, {
        signal: controller.signal,
        onProgress: (done, total) => progress("measuring", done, total),
      });
      if (!rank) throw new Error("The calculation engine is not running.");
      const ranked = await rank;
      if (!live()) return;
      if (ranked.status !== "ok") return superseded();
      const picks = pickUniques(ranked.value, { level: context.level, worn: context.worn });
      progress("fitting", 0, picks.length);
      let done = 0;
      let gone = false;
      let thrown = 0;
      const stop = () => gone || controller.signal.aborted || !live();
      const rows = await inParallel(picks, deps.parallel(), stop, async (pick: UniquePick) => {
        const request = deps.fit(context, wearWith(context.worn, pick));
        if (!request) throw new Error("The calculation engine is not running.");
        let row: UniqueRow;
        try {
          const outcome = await request;
          if (outcome.status !== "ok") {
            gone = true;
            return undefined;
          }
          row = rowOf(pick, outcome.value, context.header);
        } catch (e) {
          thrown++;
          row = failedRow(pick, message(e) || "The engine could not fit it");
        }
        done++;
        progress("fitting", done, picks.length);
        return row;
      });
      if (!live()) return;
      if (controller.signal.aborted) return;
      if (gone || rows.some((r) => r === undefined)) return superseded();
      if (picks.length > 0 && thrown === picks.length) throw new Error("No unique item could be calculated.");
      const findings: UniqueFindings = {
        fingerprint: context.fingerprint,
        level: context.level,
        tier: context.tier,
        header: context.header,
        candidates: ranked.value.total,
        measured: picks.length - thrown,
        rows: orderRows(rows as UniqueRow[]),
      };
      // the build changed while the fits ran: they are right for the old build, kept under its key, but not what is on screen
      // (a fit that threw may work next time: such findings are shown, not kept)
      if (thrown === 0) await keep(context, findings);
      if (!live()) return;
      current = null;
      if (deps.fingerprint.peek() !== context.fingerprint) {
        state.value = { kind: "superseded" };
        return;
      }
      state.value = { kind: "ready", fingerprint: context.fingerprint, findings };
    } catch (e) {
      if (!live()) return;
      current = null;
      state.value = {
        kind: "failed",
        fingerprint: context.fingerprint,
        message: message(e) || "The unique items could not be measured.",
      };
    }
  }

  return {
    state,
    running,
    stale,
    async start() {
      const fingerprint = deps.fingerprint.peek();
      if (current) return current.fingerprint === fingerprint ? "started" : "busy";
      if (deps.optimiseRunning() || deps.guideRunning() || deps.rankRunning() || deps.otherRunning?.())
        return "busy";
      if (fingerprint === null) return { refused: "There is no build with numbers." };
      const s = state.peek();
      if (s.kind === "ready" && s.findings.fingerprint === fingerprint) return "started";
      const controller = new AbortController();
      current = { fingerprint, controller };
      state.value = { kind: "running", fingerprint, phase: "measuring", done: 0, total: 0 };
      const before = s;
      const asked = await deps.context().catch((e: unknown) => ({ refused: message(e) || "Not possible." }));
      if (current?.controller !== controller) return "started";
      if ("refused" in asked) {
        current = null;
        state.value = before.kind === "running" ? { kind: "idle" } : before;
        return { refused: asked.refused };
      }
      if (asked.context.fingerprint !== fingerprint) {
        current = null;
        state.value = { kind: "idle" };
        return "busy";
      }
      void run(asked.context, controller);
      return "started";
    },
    cancel() {
      if (!current) return;
      const { controller } = current;
      current = null;
      controller.abort();
      state.value = { kind: "idle" };
    },
    forgetOutcome() {
      const k = state.peek().kind;
      if (k === "failed" || k === "superseded") state.value = { kind: "idle" };
    },
  };
}
