import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { allocateNodes, createBuild } from "../tree/build";
import { fakeDeps, idx, toolGraph } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";

const call = (deps = fakeDeps()) => createTools(deps).callTool("get_build", {});

describe("get_build", () => {
  it("has a valid schema", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_build");
    expect(info).toBeDefined();
    expectValidSchema(info?.inputSchema ?? {});
  });

  it("describes the build and gives the numbers of the stats bar", async () => {
    const answer = await call();
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.result).toMatchObject({
      class: "Tester",
      ascendancy: null,
      level: 40,
      mainSkill: "Test Skill",
      keystones: [],
      notables: ["Alpha"],
      smallPassives: 1,
      treeVersion: "9.9.9",
      pobCommit: "0123456789abcdef0123456789abcdef01234567",
      numbersMissing: null,
      source: "Path of Building 2, commit 0123456",
    });
    const result = answer.result as { numbers: Record<string, number | null>; points: unknown };
    expect(result.numbers).toMatchObject({ TotalDPS: 1000, Life: 500, TotalEHP: 2000, FireResist: 75 });
    expect(Object.keys(result.numbers)).toContain("Spirit");
    expect(result.points).toMatchObject({ passive: { used: 2 }, ascendancy: { used: 0 } });
  });

  it("names the keystones the build holds", async () => {
    const graph = toolGraph();
    const build = allocateNodes(
      graph,
      createBuild(0, 90),
      [101, 102, 103, 104].map((id) => idx(graph, id)),
    );
    const answer = await call(fakeDeps({ graph, build }));
    expect(answer.ok && answer.result).toMatchObject({
      keystones: ["Omega"],
      notables: ["Alpha"],
      smallPassives: 2,
    });
  });

  it("passes null values on as null", async () => {
    const answer = await call(fakeDeps({ stats: statsOf({ TotalDPS: null, Life: 1 }) }));
    const numbers = answer.ok ? (answer.result as { numbers: Record<string, number | null> }).numbers : {};
    expect(numbers.TotalDPS).toBeNull();
    expect(numbers.Life).toBe(1);
  });

  it("says why there are no numbers", async () => {
    const off = await call(fakeDeps({ stats: null, engineOn: false }));
    expect(off.ok && off.result).toMatchObject({
      numbers: null,
      numbersMissing: expect.stringContaining("engine is off"),
      class: "Tester",
    });
    const none = await call(fakeDeps({ stats: null, engineKind: "idle" }));
    expect(none.ok && none.result).toMatchObject({
      numbers: null,
      numbersMissing: expect.stringContaining("No build with numbers"),
    });
    const starting = await call(fakeDeps({ stats: null, engineKind: "starting" }));
    expect(starting.ok && starting.result).toMatchObject({
      numbersMissing: expect.stringContaining("starting"),
    });
  });

  it("refuses input it does not know", async () => {
    const answer = await createTools(fakeDeps()).callTool("get_build", { verbose: true });
    expect(answer).toEqual({ ok: false, error: 'The field "verbose" is not known to this tool.' });
  });

  it("says so when the tree is not loaded", async () => {
    const deps = { ...fakeDeps(), graph: () => null };
    expect(await call(deps)).toEqual({ ok: false, error: "The passive tree is not loaded yet." });
  });

  it("answers with a sentence when a dependency throws", async () => {
    const deps = {
      ...fakeDeps(),
      stats: () => {
        throw new Error("src/Classes/Calc.lua:9: boom");
      },
    };
    const answer = await call(deps);
    expect(answer.ok).toBe(false);
  });
});
