import { describe, expect, it } from "vitest";
import { exactAnswers, input } from "../guide/fixtures";
import { assembleGuide } from "../guide/guide";
import { fakeDeps, fakeGuide, fakeOptimise } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";
import type { ToolDeps } from "./types";

const guideTool = (deps: ToolDeps, args: unknown = {}) => createTools(deps).callTool("get_guide", args);
const guide = () => assembleGuide(input({ answers: exactAnswers() }));
const ready = () => ({ kind: "ready" as const, guide: guide(), text: "# Guide\n", madeFor: "x" });

describe("get_guide", () => {
  it("has a valid schema with one optional flag", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_guide");
    expectValidSchema(info?.inputSchema ?? {});
    expect(info?.inputSchema.required).toBeUndefined();
    expect(Object.keys(info?.inputSchema.properties ?? {})).toEqual(["restart"]);
    expect(info?.description).toMatch(/about a minute/);
    expect(info?.description).toMatch(/Path of Building/);
  });

  it("starts the run when there is no guide and answers its progress, then the progress again", async () => {
    const fake = fakeGuide();
    const deps = fakeDeps({ guide: fake.handle });
    expect(await guideTool(deps)).toEqual({
      ok: true,
      result: { status: "running", phase: "order", done: 0, total: 0 },
    });
    expect(fake.calls).toEqual(["make"]);
    fake.state.value = { kind: "running", phase: "checkpoints", done: 4, total: 9 };
    expect(await guideTool(deps)).toEqual({
      ok: true,
      result: { status: "running", phase: "checkpoints", done: 4, total: 9 },
    });
    expect(fake.calls).toEqual(["make"]);
  });

  it("answers the guide and its Markdown when ready and fresh, without starting a run", async () => {
    const fake = fakeGuide(ready());
    const answer = await guideTool(fakeDeps({ guide: fake.handle }));
    expect(answer.ok && (answer.result as { status: string }).status).toBe("ready");
    expect(answer.ok && (answer.result as { text: string }).text).toBe("# Guide\n");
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
});
