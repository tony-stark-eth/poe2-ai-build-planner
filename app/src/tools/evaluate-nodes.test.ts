import { describe, expect, it, vi } from "vitest";
import { statsOf } from "../optimizer/fake";
import { baseNumbers, fakeDeps } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";
import type { ToolDeps } from "./types";

const evaluate = (input: unknown, deps: ToolDeps) => createTools(deps).callTool("evaluate_nodes", input);

const better = () => ({ ...baseNumbers(), TotalDPS: 1200, TotalEHP: 1900 });

interface Answer {
  before: Record<string, number | null>;
  after: Record<string, number | null>;
  changes: { stat: string; before: string; after: string; change: string | null }[];
  added: { id: number; name: string; kind: string }[];
  removed: { id: number; name: string; kind: string }[];
  points: { passive: { before: number; after: number } };
  source: string;
  note?: string;
}

const resultOf = (answer: Awaited<ReturnType<typeof evaluate>>): Answer => {
  expect(answer.ok).toBe(true);
  return (answer.ok ? answer.result : {}) as unknown as Answer;
};

describe("evaluate_nodes", () => {
  it("has a valid schema", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "evaluate_nodes");
    expectValidSchema(info?.inputSchema ?? {});
    expect(info?.inputSchema.required).toEqual(["add"]);
  });

  it("adds a node with the path a click would take and gives before and after", async () => {
    const calls: [number[], number[]][] = [];
    const deps = fakeDeps({
      evaluate: async (add, remove) => {
        calls.push([add, remove]);
        return better();
      },
    });
    const result = resultOf(await evaluate({ add: [104] }, deps));
    expect(calls).toEqual([[[103, 104], []]]);
    expect(result.before.TotalDPS).toBe(1000);
    expect(result.after.TotalDPS).toBe(1200);
    expect(result.added.map((n) => n.id)).toEqual([103, 104]);
    expect(result.added[1]).toEqual({ id: 104, name: "Omega", kind: "keystone" });
    expect(result.removed).toEqual([]);
    expect(result.changes.find((c) => c.stat === "TotalDPS")).toMatchObject({
      before: "1,000",
      after: "1,200",
      change: "+20.0 %",
    });
    expect(result.points.passive).toMatchObject({ before: 2, after: 4 });
    expect(result.source).toBe("Path of Building 2, commit 0123456");
  });

  it("removes a node and what hangs on it", async () => {
    const calls: [number[], number[]][] = [];
    const deps = fakeDeps({
      evaluate: async (add, remove) => {
        calls.push([add, remove]);
        return statsOf({ TotalDPS: 800 });
      },
    });
    const result = resultOf(await evaluate({ add: [], remove: [101] }, deps));
    expect(calls).toEqual([[[], [101, 102]]]);
    expect(result.removed.map((n) => n.id)).toEqual([101, 102]);
    expect(result.points.passive).toMatchObject({ before: 2, after: 0 });
  });

  it("adds and removes in one change", async () => {
    const calls: [number[], number[]][] = [];
    const deps = fakeDeps({
      evaluate: async (add, remove) => {
        calls.push([add, remove]);
        return better();
      },
    });
    resultOf(await evaluate({ add: [202], remove: [102] }, deps));
    expect(calls).toEqual([[[201, 202], [102]]]);
  });

  it("notes the default attribute for attribute nodes", async () => {
    const result = resultOf(await evaluate({ add: [301] }, fakeDeps({ evaluate: async () => better() })));
    expect(result.note).toContain("default attribute");
  });

  it("leaves the build as it was", async () => {
    const deps = fakeDeps({ evaluate: async () => better() });
    const build = deps.build();
    const allocated = [...(build?.allocated ?? [])];
    await evaluate({ add: [104] }, deps);
    expect(deps.build()).toBe(build);
    expect([...(deps.build()?.allocated ?? [])]).toEqual(allocated);
  });

  it("says so when the engine refuses the change", async () => {
    const answer = await evaluate({ add: [104] }, fakeDeps({ evaluate: async () => null }));
    expect(answer).toEqual({
      ok: false,
      error: expect.stringContaining("The engine cannot calculate this change."),
    });
  });

  it("turns an engine error with Lua text into a sentence", async () => {
    const lua = fakeDeps({
      evaluate: async () => {
        throw new Error(
          "Modules/CalcPerform.lua:88: attempt to index a nil value (field 'x')\nstack traceback:\n\t[C]: in ?",
        );
      },
    });
    expect(await evaluate({ add: [104] }, lua)).toEqual({
      ok: false,
      error: "The engine could not calculate this change.",
    });
    const plain = fakeDeps({
      evaluate: async () => {
        throw new Error("The build changed while candidates were evaluated");
      },
    });
    expect(await evaluate({ add: [104] }, plain)).toEqual({
      ok: false,
      error: "The build changed while candidates were evaluated.",
    });
  });

  it("says so when the engine is off or there are no numbers", async () => {
    const off = fakeDeps({ engineOn: false, stats: null });
    expect(await evaluate({ add: [104] }, off)).toEqual({
      ok: false,
      error: expect.stringContaining("engine is off"),
    });
    const none = fakeDeps({ stats: null, evaluate: async () => better() });
    expect(await evaluate({ add: [104] }, none)).toEqual({
      ok: false,
      error: expect.stringContaining("no build with numbers"),
    });
    const noPool = fakeDeps({});
    expect(await evaluate({ add: [104] }, noPool)).toEqual({
      ok: false,
      error: expect.stringContaining("no build with numbers"),
    });
  });

  it.each([
    [{}, 'The field "add" is missing.'],
    [{ add: "104" }, 'The field "add" must be a list, not a string.'],
    [{ add: [1.5] }, 'An entry of the field "add" must be a whole number.'],
    [{ add: ["x"] }, 'An entry of the field "add" must be a number, not a string.'],
    [{ add: [], remove: "x" }, 'The field "remove" must be a list, not a string.'],
    [{ add: Array.from({ length: 41 }, (_, k) => k) }, 'The field "add" must hold at most 40 entries.'],
    [{ add: [] }, "Give at least one node id to add or remove."],
    [{ add: [999] }, "There is no node with id 999 in this tree."],
    [{ add: [], remove: [999] }, "There is no node with id 999 in this tree."],
    [{ add: [102] }, "Alpha (id 102) is already in the build."],
    [{ add: [], remove: [202] }, "Beta (id 202) is not in the build, so it cannot be removed."],
    [{ add: [104], remove: [104] }, "Omega (id 104) is in both lists."],
    [{ add: [401] }, "Island (id 401) cannot be connected to this build, so it cannot be added."],
  ])("rejects wrong input %j", async (input, error) => {
    const run = vi.fn(async () => better());
    const answer = await evaluate(input, fakeDeps({ evaluate: run }));
    expect(answer).toEqual({ ok: false, error });
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses more than 40 ids in all", async () => {
    const deps = fakeDeps({ evaluate: async () => better() });
    const answer = await evaluate(
      {
        add: Array.from({ length: 30 }, (_, k) => k + 1000),
        remove: Array.from({ length: 11 }, (_, k) => k + 2000),
      },
      deps,
    );
    expect(answer).toEqual({ ok: false, error: "Give at most 40 node ids in all." });
  });
});

describe("evaluate_nodes while the engine calculates again", () => {
  it("refuses instead of comparing against the old numbers", async () => {
    const answer = await evaluate({ add: [103] }, fakeDeps({ buildSettled: async () => false }));
    expect(answer.ok).toBe(false);
    expect(!answer.ok && answer.error).toContain("calculated again");
  });
});
