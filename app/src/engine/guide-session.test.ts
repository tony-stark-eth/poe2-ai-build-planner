import { signal } from "@preact/signals";
import { describe, expect, it } from "vitest";
import { exactAnswers, input } from "../guide/fixtures";
import { assembleGuide } from "../guide/guide";
import type { GuideDeps, GuideOptions, GuideOutcome } from "../guide/make";
import { createGuideSession, type GuideSessionDeps } from "./guide-session";

const guideOf = () => assembleGuide(input({ answers: exactAnswers() }));
const FAKE_DEPS = {} as GuideDeps;
const settle = () => new Promise((done) => setTimeout(done, 0));

/** A `make` that waits for the test: `finish` answers the run that is waiting. */
function script() {
  const calls: Array<{ options: GuideOptions; finish: (o: GuideOutcome) => void }> = [];
  const make: NonNullable<GuideSessionDeps["make"]> = (_deps, options = {}) =>
    new Promise<GuideOutcome>((resolve) => {
      calls.push({ options, finish: resolve });
      options.signal?.addEventListener("abort", () => resolve({ status: "aborted" }));
    });
  return { make, calls };
}

function setup(over: Partial<GuideSessionDeps> = {}) {
  const fingerprint = signal<string | null>("build-1");
  const optimising = { running: false };
  const s = script();
  const session = createGuideSession({
    prepare: async () => ({ deps: FAKE_DEPS }),
    fingerprint,
    optimiseRunning: () => optimising.running,
    make: s.make,
    ...over,
  });
  return { session, fingerprint, optimising, ...s };
}

describe("the guide of the app session", () => {
  it("goes idle, running (order, then checkpoints), ready", async () => {
    const { session, calls } = setup();
    const seen: string[] = [];
    session.guide.subscribe((g) =>
      seen.push(g.kind === "running" ? `${g.phase} ${g.done}/${g.total}` : g.kind),
    );
    const run = session.makeGuideNow();
    expect(session.guide.value.kind).toBe("running");
    await settle();
    calls[0]?.options.onProgress?.({ phase: "order", done: 3, total: 10 });
    calls[0]?.options.onProgress?.({ phase: "checkpoints", done: 2, total: 9 });
    calls[0]?.finish({ status: "ok", guide: guideOf(), order: { evaluations: 1, refused: 0, fallbacks: 0 } });
    await run;
    expect(seen).toEqual(["idle", "order 0/0", "order 3/10", "checkpoints 2/9", "ready"]);
    const state = session.guide.value;
    expect(state.kind === "ready" && state.madeFor).toBe("build-1");
    expect(state.kind === "ready" && state.text).toMatch(/^# /);
    expect(session.guideStale.value).toBe(false);
  });

  it("fits first when asked to, and names the guide after the fit: the build it fitted is the one it was made for", async () => {
    const order: string[] = [];
    const { session, calls, fingerprint } = setup({
      beforeMake: async () => {
        order.push("fit");
        fingerprint.value = "build-1-fitted";
      },
      prepare: async () => {
        order.push("prepare");
        return { deps: FAKE_DEPS };
      },
    });
    const run = session.makeGuideNow();
    expect(session.guide.value.kind).toBe("running");
    await settle();
    calls[0]?.finish({ status: "ok", guide: guideOf(), order: { evaluations: 1, refused: 0, fallbacks: 0 } });
    await run;
    expect(order).toEqual(["fit", "prepare"]);
    const state = session.guide.value;
    expect(state.kind === "ready" && state.madeFor).toBe("build-1-fitted");
    expect(session.guideStale.value).toBe(false);
  });

  it("fails with the sentence when the fit before the guide fails", async () => {
    const { session } = setup({
      beforeMake: async () => {
        throw new Error("The gear and gems could not be chosen. Try again.");
      },
    });
    await session.makeGuideNow();
    expect(session.guide.value).toEqual({
      kind: "failed",
      message: "The gear and gems could not be chosen. Try again.",
    });
  });

  it("goes back to idle when a first run is cancelled, and ignores what the run still says", async () => {
    const { session, calls } = setup();
    const run = session.makeGuideNow();
    await settle();
    session.cancelGuide();
    expect(session.guide.value).toEqual({ kind: "idle" });
    calls[0]?.options.onProgress?.({ phase: "order", done: 1, total: 2 });
    await run;
    expect(session.guide.value).toEqual({ kind: "idle" });
  });

  it("goes back to the earlier ready guide when a second run is cancelled", async () => {
    const { session, calls, fingerprint } = setup();
    const first = session.makeGuideNow();
    await settle();
    calls[0]?.finish({ status: "ok", guide: guideOf(), order: { evaluations: 1, refused: 0, fallbacks: 0 } });
    await first;
    const before = session.guide.value;
    fingerprint.value = "build-2";
    const second = session.makeGuideNow();
    await settle();
    expect(session.guide.value.kind).toBe("running");
    session.cancelGuide();
    expect(session.guide.value).toBe(before);
    await second;
  });

  it("is superseded or failed as the run says, and forgets that once told", async () => {
    const { session, calls } = setup();
    const a = session.makeGuideNow();
    await settle();
    calls[0]?.finish({ status: "superseded" });
    await a;
    expect(session.guide.value).toEqual({ kind: "superseded" });
    session.forgetOutcome();
    expect(session.guide.value).toEqual({ kind: "idle" });
    const b = session.makeGuideNow();
    await settle();
    calls[1]?.finish({ status: "failed", message: "The engine broke." });
    await b;
    expect(session.guide.value).toEqual({ kind: "failed", message: "The engine broke." });
  });

  it("fails with the sentence when there is nothing to make a guide for, and when make throws", async () => {
    const none = setup({ prepare: async () => ({ error: "There is no build with numbers yet." }) });
    await none.session.makeGuideNow();
    expect(none.session.guide.value).toEqual({
      kind: "failed",
      message: "There is no build with numbers yet.",
    });
    const boom = setup({
      make: async () => {
        throw new Error("boom");
      },
    });
    await boom.session.makeGuideNow();
    expect(boom.session.guide.value).toEqual({ kind: "failed", message: "boom" });
  });

  it("is refused while Optimise runs, and while a guide is being made", async () => {
    const { session, calls, optimising } = setup();
    optimising.running = true;
    await session.makeGuideNow();
    expect(session.guide.value).toEqual({ kind: "idle" });
    expect(calls).toHaveLength(0);
    optimising.running = false;
    const run = session.makeGuideNow();
    await settle();
    await session.makeGuideNow();
    expect(calls).toHaveLength(1);
    session.cancelGuide();
    await run;
  });

  it("is stale after the tree changed and after the main skill changed", async () => {
    const { session, calls, fingerprint } = setup();
    const run = session.makeGuideNow();
    await settle();
    calls[0]?.finish({ status: "ok", guide: guideOf(), order: { evaluations: 1, refused: 0, fallbacks: 0 } });
    await run;
    expect(session.guideStale.value).toBe(false);
    fingerprint.value = "build-1 with another tree";
    expect(session.guideStale.value).toBe(true);
    fingerprint.value = "build-1";
    expect(session.guideStale.value).toBe(false);
    fingerprint.value = "build-1 with another main skill";
    expect(session.guideStale.value).toBe(true);
  });
});
