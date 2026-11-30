import { computed, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { Guide } from "../guide/guide";
import { type GuideDeps, type GuideOutcome, makeGuide } from "../guide/make";
import { guideText } from "../guide/text";

/** What the app knows about the leveling guide of the build on screen. It lives in memory only. */
export type GuideState =
  | { kind: "idle" }
  | {
      kind: "running";
      phase: "order" | "stand-in" | "checkpoints";
      done: number;
      total: number;
      /** In the phase "stand-in": the level whose skills are being tried. */
      level?: number;
    }
  | { kind: "ready"; guide: Guide; text: string; madeFor: string }
  | { kind: "superseded" }
  | { kind: "failed"; message: string };

export interface GuideSessionDeps {
  /**
   * Everything `makeGuide` needs for the build on screen, built the way the measurement builds it (evaluator over the
   * pool's helpers, `verify`, held and not ordered nodes, goal, pin); a sentence when the build cannot have a guide.
   */
  prepare(): Promise<{ deps: GuideDeps } | { error: string }>;
  /** Names the build on screen (tree, main skill, assumed gear); null while there is none. */
  fingerprint: ReadonlySignal<string | null>;
  /** True while Optimise searches; the guide is not started then. */
  optimiseRunning(): boolean;
  /** Runs before a guide is made, after the run shows as running: the app chooses gear and gems again when the tree changed. */
  beforeMake?(): Promise<void>;
  /** Replaced in tests. */
  make?: typeof makeGuide;
}

export interface GuideSession {
  guide: Signal<GuideState>;
  /** True when a guide is ready and the build on screen is not the one it was made for. */
  guideStale: ReadonlySignal<boolean>;
  /**
   * Makes the guide for the build on screen. Does nothing while a guide is being made or while Optimise runs. The state is
   * `running` before the first await, so a caller sees the run at once. Never rejects; the outcome is in `guide`.
   */
  makeGuideNow(): Promise<void>;
  /** Stops a run and goes back to the state before it (idle, or the earlier ready guide). Does nothing otherwise. */
  cancelGuide(): void;
  /** After a superseded or failed answer was given: back to idle. */
  forgetOutcome(): void;
}

export function createGuideSession(deps: GuideSessionDeps): GuideSession {
  const guide = signal<GuideState>({ kind: "idle" });
  const guideStale = computed(() => {
    const g = guide.value;
    return g.kind === "ready" && g.madeFor !== deps.fingerprint.value;
  });
  const make = deps.make ?? makeGuide;
  let current: { controller: AbortController; before: GuideState } | null = null;

  async function makeGuideNow(): Promise<void> {
    if (current || deps.optimiseRunning()) return;
    const controller = new AbortController();
    const before = guide.peek().kind === "running" ? { kind: "idle" as const } : guide.peek();
    const run = { controller, before };
    current = run;
    const live = (): boolean => current === run;
    guide.value = { kind: "running", phase: "order", done: 0, total: 0 };
    let outcome: GuideOutcome;
    let madeFor: string | null = null;
    try {
      // a build whose gear and gems were chosen for an earlier tree is fitted first, so the guide is for the build as shown
      await deps.beforeMake?.();
      if (!live()) return;
      madeFor = deps.fingerprint.peek();
      const prepared = await deps.prepare();
      if (!live()) return;
      if ("error" in prepared) outcome = { status: "failed", message: prepared.error };
      else
        outcome = await make(prepared.deps, {
          signal: controller.signal,
          onProgress: (p) => {
            if (live()) guide.value = { kind: "running", ...p };
          },
        });
    } catch (e) {
      outcome = { status: "failed", message: e instanceof Error ? e.message : String(e) };
    }
    if (!live()) return;
    current = null;
    if (outcome.status === "ok")
      guide.value = {
        kind: "ready",
        guide: outcome.guide,
        text: guideText(outcome.guide),
        madeFor: madeFor ?? "",
      };
    else if (outcome.status === "aborted") guide.value = before;
    else if (outcome.status === "superseded") guide.value = { kind: "superseded" };
    else guide.value = { kind: "failed", message: outcome.message };
  }

  return {
    guide,
    guideStale,
    makeGuideNow,
    cancelGuide() {
      if (!current) return;
      const { controller, before } = current;
      current = null;
      controller.abort();
      guide.value = before;
    },
    forgetOutcome() {
      const kind = guide.peek().kind;
      if (kind === "superseded" || kind === "failed") guide.value = { kind: "idle" };
    },
  };
}
