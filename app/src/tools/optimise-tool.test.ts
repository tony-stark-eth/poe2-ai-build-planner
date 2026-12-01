import { describe, expect, it } from "vitest";
import type { SearchResult } from "../optimizer/search";
import { allocateNodes } from "../tree/build";
import type { Proposal } from "../ui/optimise";
import { baseNumbers, fakeDeps, fakeOptimise, idx, toolGraph } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";
import type { ToolDeps } from "./types";

const optimise = (input: unknown, deps: ToolDeps) => createTools(deps).callTool("optimise", input);

/** A proposal that adds 103 and 104 (a keystone) to the build, or none at all. */
function proposalFor(deps: ToolDeps, goal: Proposal["goal"], empty = false): Proposal {
  const graph = toolGraph();
  const base = deps.build();
  if (!base) throw new Error("no build");
  const state = empty
    ? base
    : allocateNodes(
        graph,
        base,
        [103, 104].map((id) => idx(graph, id)),
      );
  const added = empty ? [] : [103, 104].map((id) => idx(graph, id));
  return {
    result: {
      state,
      stats: empty ? baseNumbers() : { ...baseNumbers(), TotalDPS: 1300, TotalEHP: 1800 },
      baseStats: baseNumbers(),
    } as SearchResult,
    added,
    removed: [],
    empty,
    goal,
    base,
    limits: { passive: 6, ascendancy: 0 },
    filled: null,
  };
}

describe("optimise", () => {
  it("has a valid schema", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "optimise");
    expectValidSchema(info?.inputSchema ?? {});
    expect(info?.inputSchema.required).toEqual(["goal"]);
    expect(info?.inputSchema.properties?.seconds).toBeUndefined();
  });

  it("waits for a build in the making before it starts, and says so when that takes too long", async () => {
    const fake = fakeOptimise();
    let settled = false;
    const deps = fakeDeps({
      optimise: fake.handle,
      buildSettled: async () => {
        await new Promise((r) => setTimeout(r, 5));
        expect(fake.calls).toEqual([]);
        settled = true;
        return true;
      },
    });
    fake.hooks.onStart = () => {
      expect(settled).toBe(true);
      fake.proposal.value = proposalFor(deps, "damage");
      fake.phase.value = "proposal";
    };
    expect((await optimise({ goal: "damage" }, deps)).ok).toBe(true);

    const late = fakeOptimise();
    const answer = await optimise(
      { goal: "damage" },
      fakeDeps({ optimise: late.handle, buildSettled: async () => false }),
    );
    expect(answer).toEqual({
      ok: false,
      error: "The build is still being made: its gear and gems are being chosen. Ask again in a moment.",
    });
    expect(late.calls).toEqual([]);
  });

  it("starts the search with the goal, waits for it and returns the proposal without applying it", async () => {
    const fake = fakeOptimise();
    const deps = fakeDeps({ optimise: fake.handle });
    fake.hooks.onStart = () => {
      setTimeout(() => {
        fake.proposal.value = proposalFor(deps, "damage");
        fake.phase.value = "proposal";
      }, 5);
    };
    const answer = await optimise({ goal: "damage" }, deps);
    expect(fake.calls).toEqual(["open", "start:damage"]);
    expect(answer.ok).toBe(true);
    const result = answer.ok ? (answer.result as Record<string, unknown>) : {};
    expect(result).toMatchObject({
      goal: "damage",
      found: true,
      gain: "+30.0 %",
      applied: false,
      added: { keystones: ["Omega"], notables: [], small: 1 },
      removed: { keystones: [], notables: [], small: 0 },
      points: { passive: { before: 2, after: 4, most: 6 } },
      source: "Path of Building 2, commit 0123456",
    });
    expect((result.before as Record<string, number>).TotalDPS).toBe(1000);
    expect((result.after as Record<string, number>).TotalDPS).toBe(1300);
    // the panel still shows it; the build is untouched
    expect(fake.phase.value).toBe("proposal");
    expect(deps.build()?.allocated.size).toBe(2);
  });

  it("names the attribute nodes the proposal changes in the words the panel uses", async () => {
    const fake = fakeOptimise();
    const graph = toolGraph();
    const base = deps0();
    function deps0() {
      const plain = fakeDeps();
      const held = plain.build();
      if (!held) throw new Error("no build");
      return { ...held, attributes: new Map([[idx(graph, 101), "intelligence" as const]]) };
    }
    const deps = fakeDeps({ optimise: fake.handle, build: base });
    fake.hooks.onStart = () => {
      const p = proposalFor(deps, "damage", true);
      fake.proposal.value = {
        ...p,
        empty: false,
        result: {
          ...p.result,
          state: { ...base, attributes: new Map([[idx(graph, 101), "strength" as const]]) },
        } as SearchResult,
      };
      fake.phase.value = "proposal";
    };
    const answer = await optimise({ goal: "damage" }, deps);
    const result = answer.ok ? (answer.result as Record<string, unknown>) : {};
    expect(result.requirements).toEqual({
      rechosenText: "1 attribute node you already have changes from Intelligence to Strength.",
      rechosen: [{ from: "intelligence", to: "strength", nodes: 1 }],
    });
  });

  it("maps both to the balanced goal", async () => {
    const fake = fakeOptimise();
    const deps = fakeDeps({ optimise: fake.handle });
    fake.hooks.onStart = () => {
      fake.proposal.value = proposalFor(deps, "balanced");
      fake.phase.value = "proposal";
    };
    const answer = await optimise({ goal: "both" }, deps);
    expect(fake.calls).toContain("start:balanced");
    expect(answer.ok && answer.result).toMatchObject({ goal: "both" });
  });

  it("keeps the choices of an open setup panel", async () => {
    const fake = fakeOptimise("setup");
    const deps = fakeDeps({ optimise: fake.handle });
    fake.hooks.onStart = () => {
      fake.proposal.value = proposalFor(deps, "defence");
      fake.phase.value = "proposal";
    };
    await optimise({ goal: "defence" }, deps);
    expect(fake.calls).toEqual(["start:defence"]);
  });

  it("says when nothing better was found", async () => {
    const fake = fakeOptimise();
    const deps = fakeDeps({ optimise: fake.handle });
    fake.hooks.onStart = () => {
      fake.proposal.value = proposalFor(deps, "damage", true);
      fake.phase.value = "proposal";
    };
    const answer = await optimise({ goal: "damage" }, deps);
    expect(answer.ok && answer.result).toMatchObject({
      found: false,
      gainPercent: null,
      note: "The search found nothing better than the build as it is.",
    });
  });

  it("refuses while a search runs and does not start another", async () => {
    const fake = fakeOptimise("running");
    const answer = await optimise({ goal: "damage" }, fakeDeps({ optimise: fake.handle }));
    expect(answer).toEqual({
      ok: false,
      error: "A search is already running. Wait until it ends, then ask again.",
    });
    expect(fake.calls).toEqual([]);
  });

  it("refuses when the engine is off or there are no numbers", async () => {
    const fake = fakeOptimise();
    expect(await optimise({ goal: "damage" }, fakeDeps({ engineOn: false, optimise: fake.handle }))).toEqual({
      ok: false,
      error: expect.stringContaining("engine is off"),
    });
    for (const setup of [{ stats: null }, { optimiseAvailable: false }]) {
      const answer = await optimise({ goal: "damage" }, fakeDeps({ ...setup, optimise: fake.handle }));
      expect(answer).toEqual({ ok: false, error: expect.stringContaining("no build with numbers") });
    }
    expect(fake.calls).toEqual([]);
  });

  it("gives the reason when the search fails, without Lua text", async () => {
    const fake = fakeOptimise();
    fake.hooks.onStart = () => {
      fake.notice.value =
        "The search failed: The build changed while candidates were evaluated stack traceback: [C]";
      fake.phase.value = "notice";
    };
    expect(await optimise({ goal: "damage" }, fakeDeps({ optimise: fake.handle }))).toEqual({
      ok: false,
      error: "The search failed: The build changed while candidates were evaluated",
    });
  });

  it("says when the search was stopped by the player", async () => {
    const fake = fakeOptimise();
    fake.hooks.onStart = () => {
      fake.phase.value = "setup";
    };
    expect(await optimise({ goal: "damage" }, fakeDeps({ optimise: fake.handle }))).toEqual({
      ok: false,
      error: "The search was stopped before it ended.",
    });
  });

  it("answers that the search is running when it outlasts the wait, keeps it going, and answers the proposal on the next call", async () => {
    const fake = fakeOptimise();
    const deps = fakeDeps({ optimise: fake.handle, searchWaitMs: 20 });
    const first = await optimise({ goal: "damage" }, deps);
    expect(first.ok && first.result).toMatchObject({ status: "running", goal: "damage" });
    expect(first.ok && JSON.stringify(first.result)).toContain("keep calling");
    expect(fake.calls).not.toContain("cancel");
    expect(fake.phase.value).toBe("running");
    // a second call while it runs waits again and does not start another search
    fake.round.value = { at: 2, of: 3 };
    const again = await optimise({ goal: "damage" }, deps);
    expect(again.ok && again.result).toMatchObject({
      status: "running",
      step: expect.stringContaining("Round 2 of up to 3"),
    });
    expect(fake.calls.filter((c) => c.startsWith("start"))).toHaveLength(1);
    // the run ends between two calls: the next call has the proposal
    fake.proposal.value = proposalFor(deps, "damage");
    fake.phase.value = "proposal";
    const done = await optimise({ goal: "damage" }, deps);
    expect(done.ok && done.result).toMatchObject({ goal: "damage", found: true, applied: false });
    expect(fake.calls.filter((c) => c.startsWith("start"))).toHaveLength(1);
  });

  it("names the points that went to the other figure and claims no gain for them", async () => {
    const fake = fakeOptimise();
    const deps = fakeDeps({ optimise: fake.handle });
    fake.hooks.onStart = () => {
      fake.proposal.value = { ...proposalFor(deps, "damage"), filled: { points: 2, figure: "defence" } };
      fake.phase.value = "proposal";
    };
    const answer = await optimise({ goal: "damage" }, deps);
    expect(answer.ok && answer.result).toMatchObject({ filledPoints: 2, filledFor: "effective hit points" });
  });

  it.each([
    [{}, 'The field "goal" is missing.'],
    [{ goal: "speed" }, 'The field "goal" must be one of "damage", "defence", "both".'],
    [{ goal: 1 }, 'The field "goal" must be a string, not a number.'],
    [{ goal: "damage", seconds: 30 }, 'The field "seconds" is not known to this tool.'],
  ])("rejects wrong input %j", async (input, error) => {
    const fake = fakeOptimise();
    expect(await optimise(input, fakeDeps({ optimise: fake.handle }))).toEqual({ ok: false, error });
    expect(fake.calls).toEqual([]);
  });
});
