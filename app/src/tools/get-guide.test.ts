import { describe, expect, it } from "vitest";
import { exactAnswers, input } from "../guide/fixtures";
import { assembleGuide } from "../guide/guide";
import { guideText } from "../guide/text";
import { GUIDE_WAIT_SENTENCE } from "../guide/wait";
import { fakeDeps, fakeFindings, fakeGuide, fakeOptimise, fakeUniques } from "./fakes";
import { GUIDE_WAIT_SECONDS } from "./get-guide";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";
import type { ToolDeps } from "./types";
import { nudgeWaiting } from "./waiting";

const guideTool = (deps: ToolDeps, args: Record<string, unknown> = {}) =>
  createTools(deps).callTool("get_guide", { wait: false, ...args });
const waiting = (deps: ToolDeps, args: Record<string, unknown> = {}) =>
  createTools(deps).callTool("get_guide", args);
const guide = () => assembleGuide(input({ answers: exactAnswers() }));
const text = () => guideText(guide());
const ready = () => ({ kind: "ready" as const, guide: guide(), text: text(), madeFor: "x" });
type Answer = { ok: true; result: Record<string, unknown> };

describe("get_guide", () => {
  it("has a valid schema with one optional flag", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_guide");
    expectValidSchema(info?.inputSchema ?? {});
    expect(info?.inputSchema.required).toBeUndefined();
    expect(Object.keys(info?.inputSchema.properties ?? {})).toEqual([
      "restart",
      "wait",
      "checkpoint",
      "playerLevel",
      "page",
    ]);
    expect(info?.description).toMatch(/a few minutes/);
    expect(info?.description).toMatch(/45 seconds/);
    expect(info?.description).not.toMatch(/some wait in between/);
    expect(info?.description).toMatch(/Path of Building/);
  });

  it("starts the run when there is no guide and answers its progress, then the progress again", async () => {
    const fake = fakeGuide();
    const deps = fakeDeps({ guide: fake.handle });
    expect(await guideTool(deps, { wait: false })).toEqual({
      ok: true,
      result: { status: "running", phase: "order", done: 0, total: 0, note: GUIDE_WAIT_SENTENCE },
    });
    expect(fake.calls).toEqual(["make"]);
    fake.state.value = { kind: "running", phase: "checkpoints", done: 4, total: 9 };
    expect(await guideTool(deps, { wait: false })).toEqual({
      ok: true,
      result: { status: "running", phase: "checkpoints", done: 4, total: 9, note: GUIDE_WAIT_SENTENCE },
    });
    expect(fake.calls).toEqual(["make"]);
  });

  it("answers the short form when ready and fresh, without starting a run", async () => {
    const fake = fakeGuide(ready());
    const answer = await guideTool(fakeDeps({ guide: fake.handle }));
    expect(answer.ok && (answer.result as { status: string }).status).toBe("ready");
    expect(answer.ok && Object.keys(answer.result as object).sort()).toEqual(["parts", "status", "summary"]);
    expect(answer.ok && (answer.result as { parts: unknown }).parts).toEqual({ checkpoints: 3, pages: 1 });
    expect(answer.ok && JSON.parse(JSON.stringify(answer.result))).toEqual(answer.ok && answer.result);
    expect(fake.calls).toEqual([]);
  });

  it("makes a new guide when the one it has is stale, or when restart is asked", async () => {
    const stale = fakeGuide(ready());
    stale.stale.value = true;
    expect(await guideTool(fakeDeps({ guide: stale.handle }))).toMatchObject({
      ok: true,
      result: { status: "running" },
    });
    expect(stale.calls).toEqual(["make"]);
    const fresh = fakeGuide(ready());
    expect(await guideTool(fakeDeps({ guide: fresh.handle }), { restart: true })).toMatchObject({
      ok: true,
      result: { status: "running" },
    });
    expect(fresh.calls).toEqual(["make"]);
  });

  it("does not start a second run while one runs, even with restart", async () => {
    const fake = fakeGuide({ kind: "running", phase: "order", done: 1, total: 5 });
    await guideTool(fakeDeps({ guide: fake.handle }), { restart: true });
    expect(fake.calls).toEqual([]);
  });

  it("answers busy while Optimise runs, and still answers a fresh guide", async () => {
    const optimise = fakeOptimise("running");
    const fake = fakeGuide();
    expect(await guideTool(fakeDeps({ guide: fake.handle, optimise: optimise.handle }))).toEqual({
      ok: true,
      result: { status: "busy" },
    });
    expect(fake.calls).toEqual([]);
    const done = fakeGuide(ready());
    const answer = await guideTool(fakeDeps({ guide: done.handle, optimise: optimise.handle }));
    expect(answer.ok && (answer.result as { status: string }).status).toBe("ready");
  });

  it("answers failed and superseded once; the next call starts again", async () => {
    const failed = fakeGuide({ kind: "failed", message: "The engine broke." });
    const deps = fakeDeps({ guide: failed.handle });
    expect(await guideTool(deps)).toEqual({
      ok: true,
      result: { status: "failed", message: "The engine broke." },
    });
    expect(await guideTool(deps)).toMatchObject({ ok: true, result: { status: "running" } });
    const superseded = fakeGuide({ kind: "superseded" });
    const other = fakeDeps({ guide: superseded.handle });
    expect(await guideTool(other)).toEqual({ ok: true, result: { status: "superseded" } });
    expect(await guideTool(other)).toMatchObject({ ok: true, result: { status: "running" } });
  });

  it("answers superseded, not busy, when a run ended with a guide of an older build", async () => {
    const fake = fakeGuide();
    fake.hooks.onMake = () => {
      fake.state.value = ready();
      fake.stale.value = true;
    };
    const deps = fakeDeps({ guide: fake.handle });
    expect(await guideTool(deps)).toEqual({ ok: true, result: { status: "superseded" } });
    fake.hooks.onMake = () => {};
    expect(await guideTool(deps)).toMatchObject({ ok: true, result: { status: "running" } });
  });

  it("says why when there is no tree, no engine or no build with numbers", async () => {
    expect(await guideTool(fakeDeps({ engineOn: false }))).toMatchObject({ ok: false });
    expect(await guideTool(fakeDeps({ stats: null }))).toMatchObject({ ok: false });
    expect(await guideTool(fakeDeps({ optimiseAvailable: false }))).toMatchObject({ ok: false });
  });

  it("cannot change the build: the dependencies hold no writing function and the build stays the same", async () => {
    const fake = fakeGuide();
    const deps = fakeDeps({ guide: fake.handle });
    const before = deps.build();
    await guideTool(deps);
    await guideTool(deps, { restart: true });
    expect(deps.build()).toBe(before);
    expect(Object.keys(deps.guide).sort()).toEqual(["cancel", "forgetOutcome", "make", "stale", "state"]);
    expect(fake.calls).not.toContain("cancel");
    for (const key of Object.keys(deps)) expect(key).not.toMatch(/^(set|apply|write|save|import|allocate)/i);
  });

  it("makes Optimise refuse while the guide is being made", async () => {
    const fake = fakeGuide({ kind: "running", phase: "order", done: 0, total: 0 });
    const answer = await createTools(fakeDeps({ guide: fake.handle })).callTool("optimise", {
      goal: "damage",
    });
    expect(answer).toMatchObject({ ok: false });
    expect(!answer.ok && answer.error).toMatch(/guide/);
  });

  it("answers one checkpoint in full, or one page of the text, never both, and names the valid range", async () => {
    const fake = fakeGuide(ready());
    const deps = fakeDeps({ guide: fake.handle });
    const one = (await guideTool(deps, { checkpoint: 2 })) as Answer;
    expect(Object.keys(one.result).sort()).toEqual(["checkpoint", "status"]);
    expect(one.result.checkpoint).toMatchObject({ checkpoint: 2, of: 3, level: 12 });
    const pageOne = (await guideTool(deps, { page: 1 })) as Answer;
    expect(pageOne.result).toEqual({ status: "ready", page: 1, pages: 1, text: text() });
    expect(await guideTool(deps, { checkpoint: 1, page: 1 })).toMatchObject({ ok: false });
    const bad = await guideTool(deps, { checkpoint: 4 });
    expect(!bad.ok && bad.error).toMatch(/1 to 3/);
    const badPage = await guideTool(deps, { page: 2 });
    expect(!badPage.ok && badPage.error).toMatch(/1 to 1/);
    expect(await guideTool(deps, { checkpoint: 0 })).toMatchObject({ ok: false });
  });

  describe("the player's level", () => {
    const level = (stored: number | null = null) => ({
      get: () => stored,
      set: async () => {},
    });

    it("answers youAreHere in the summary and marks the page, and leaves the guide alone without a level", async () => {
      const fake = fakeGuide(ready());
      const deps = fakeDeps({ guide: fake.handle });
      const plain = (await guideTool(deps)) as Answer;
      expect(JSON.stringify(plain.result)).not.toContain("youAreHere");
      const marked = (await guideTool(deps, { playerLevel: 8 })) as Answer;
      const summary = marked.result.summary as { youAreHere: Record<string, unknown> };
      expect(summary.youAreHere).toMatchObject({
        level: 8,
        checkpoint: 2,
        from: 6,
        to: 12,
        have: { behind: { level: 5 } },
        towards: { skill: "Skill Z", supportGems: ["Support A", "Support B"] },
      });
      const { youAreHere: _no, ...rest } = summary;
      expect(rest).toEqual((plain.result.summary as object) ?? {});
      const page = (await guideTool(deps, { page: 1, playerLevel: 8 })) as Answer;
      expect(page.result.text).toBe(guideText(guide(), { playerLevel: 8 }));
      expect(page.result.text).toContain("you are here");
      expect(((await guideTool(deps, { page: 1 })) as Answer).result.text).toBe(text());
    });

    it("uses the level stored with the open build when none is passed, and a passed one wins", async () => {
      const deps = { ...fakeDeps({ guide: fakeGuide(ready()).handle }), playerLevel: level(13) };
      const stored = (await guideTool(deps)) as Answer;
      expect((stored.result.summary as { youAreHere: { checkpoint: number } }).youAreHere.checkpoint).toBe(3);
      const passed = (await guideTool(deps, { playerLevel: 3 })) as Answer;
      expect((passed.result.summary as { youAreHere: { checkpoint: number } }).youAreHere.checkpoint).toBe(1);
      const one = (await guideTool(deps, { playerLevel: 1 })) as Answer;
      expect(JSON.stringify(one.result)).not.toContain("youAreHere");
    });

    it("refuses a level that is not a whole number from 1 to 100, with a sentence", async () => {
      const deps = fakeDeps({ guide: fakeGuide(ready()).handle });
      for (const bad of [0, 101, 2.5, "ten", null]) {
        const answer = await guideTool(deps, { playerLevel: bad });
        expect(answer.ok).toBe(false);
        expect(!answer.ok && answer.error).toMatch(/playerLevel|level/);
      }
    });
  });

  describe("waiting", () => {
    it("returns when the run is ready, without waiting for the time", async () => {
      const fake = fakeGuide();
      let slept = 0;
      fake.hooks.onMake = () => {
        queueMicrotask(() => {
          fake.state.value = ready();
        });
      };
      const deps = fakeDeps({
        guide: fake.handle,
        sleep: () => {
          slept++;
          return new Promise(() => {});
        },
      });
      const answer = (await waiting(deps)) as Answer;
      expect(answer.result.status).toBe("ready");
      expect(answer.result.summary).toBeDefined();
      expect(fake.calls).toEqual(["make"]);
      expect(slept).toBe(1);
    });

    it("waits for 45 seconds at most and then answers the progress", async () => {
      const fake = fakeGuide({ kind: "running", phase: "checkpoints", done: 2, total: 9 });
      const waited: number[] = [];
      const deps = fakeDeps({
        guide: fake.handle,
        sleep: async (ms) => {
          waited.push(ms);
        },
      });
      expect(await waiting(deps)).toEqual({
        ok: true,
        result: { status: "running", phase: "checkpoints", done: 2, total: 9, note: GUIDE_WAIT_SENTENCE },
      });
      expect(waited).toEqual([GUIDE_WAIT_SECONDS * 1000]);
      expect(GUIDE_WAIT_SECONDS).toBe(45);
      expect(fake.calls).toEqual([]);
    });

    it("answers the progress at once when another request arrives", async () => {
      const fake = fakeGuide({ kind: "running", phase: "checkpoints", done: 2, total: 9 });
      // the time never runs out here: only the nudge ends the wait
      const deps = fakeDeps({ guide: fake.handle, sleep: () => new Promise<void>(() => undefined) });
      const pending = waiting(deps);
      const timer = setInterval(nudgeWaiting, 1);
      try {
        expect(await pending).toEqual({
          ok: true,
          result: { status: "running", phase: "checkpoints", done: 2, total: 9, note: GUIDE_WAIT_SENTENCE },
        });
      } finally {
        clearInterval(timer);
      }
    });

    it("answers at once with wait: false, without sleeping", async () => {
      const fake = fakeGuide({ kind: "running", phase: "order", done: 0, total: 0 });
      const deps = fakeDeps({
        guide: fake.handle,
        sleep: () => {
          throw new Error("must not sleep");
        },
      });
      expect(await waiting(deps, { wait: false })).toMatchObject({ ok: true, result: { status: "running" } });
    });

    it("answers failed and superseded that end the wait, and a checkpoint after a wait", async () => {
      const failing = fakeGuide();
      failing.hooks.onMake = () => {
        queueMicrotask(() => {
          failing.state.value = { kind: "failed", message: "It broke." };
        });
      };
      const never = () => new Promise<void>(() => {});
      expect(await waiting(fakeDeps({ guide: failing.handle, sleep: never }))).toEqual({
        ok: true,
        result: { status: "failed", message: "It broke." },
      });
      const fake = fakeGuide();
      fake.hooks.onMake = () => {
        queueMicrotask(() => {
          fake.state.value = ready();
        });
      };
      const answer = (await waiting(fakeDeps({ guide: fake.handle, sleep: never }), {
        checkpoint: 3,
      })) as Answer;
      expect(answer.result.checkpoint).toMatchObject({ checkpoint: 3 });
    });
  });
});

describe("get_guide and the unique items", () => {
  const readyUniques = (stale = false) => {
    const fake = fakeUniques({ kind: "ready", fingerprint: "fp", findings: fakeFindings() });
    fake.stale.value = stale;
    return fake;
  };

  it("says in the summary that nothing was measured, and does not start the job", async () => {
    const uniques = fakeUniques();
    const answer = (await guideTool(
      fakeDeps({ guide: fakeGuide(ready()).handle, uniques: uniques.handle }),
    )) as Answer;
    expect((answer.result.summary as Record<string, unknown>).uniques).toEqual({
      status: "not measured",
      next: "call get_uniques",
    });
    expect(uniques.calls).toEqual([]);
  });

  it("puts the shown rows into the summary and the block into the text pages when findings for the build are ready", async () => {
    const deps = fakeDeps({ guide: fakeGuide(ready()).handle, uniques: readyUniques().handle });
    const answer = (await guideTool(deps)) as Answer;
    const part = (
      answer.result.summary as { uniques: { status: string; shown: Array<Record<string, unknown>> } }
    ).uniques;
    expect(part.status).toBe("measured");
    expect(part.shown.map((r) => [r.name, r.verdict, r.damagePercent, r.survivalPercent])).toEqual([
      ["Item A", "better", 10, 2],
      ["Item B", "trade", 30, -20],
    ]);
    const parts = (answer.result.parts as { pages: number }).pages;
    let all = "";
    for (let page = 1; page <= parts; page++) {
      const p = (await guideTool(deps, { page })) as Answer;
      all += p.result.text as string;
    }
    expect(all).toContain("## Unique items worth looking for");
    expect(all).toContain("Item A (from level 10): +10 % damage, +2 % survival");
  });

  it("leaves the block out for findings that belong to another build", async () => {
    const deps = fakeDeps({ guide: fakeGuide(ready()).handle, uniques: readyUniques(true).handle });
    const page = (await guideTool(deps, { page: 1 })) as Answer;
    expect(page.result.text).not.toContain("Unique items worth looking for");
    expect(page.result.text).toBe(text().slice(0, (page.result.text as string).length));
  });
});
