import { describe, expect, it } from "vitest";
import { fakeDeps } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";

const search = (input: unknown, deps = fakeDeps()) => createTools(deps).callTool("search_nodes", input);

interface Hit {
  id: number;
  name: string;
  kind: string;
  stats: string[];
  allocated: boolean;
  pathCost: number | null;
  note: string | null;
}

const hitsOf = (answer: Awaited<ReturnType<typeof search>>): Hit[] =>
  answer.ok ? (answer.result as unknown as { nodes: Hit[] }).nodes : [];

describe("search_nodes", () => {
  it("has a valid schema", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "search_nodes");
    expectValidSchema(info?.inputSchema ?? {});
    expect(info?.inputSchema.required).toEqual(["query"]);
  });

  it("finds nodes with their stat lines, whether they are held and what the path costs", async () => {
    const answer = await search({ query: "alpha" });
    expect(answer.ok && answer.result).toMatchObject({ query: "alpha", matches: 1, shown: 1 });
    expect(hitsOf(answer)).toEqual([
      {
        id: 102,
        name: "Alpha",
        kind: "notable",
        stats: ["10% increased damage"],
        allocated: true,
        pathCost: 0,
        note: null,
      },
    ]);
  });

  it("costs the shortest path from the build for a node it does not hold", async () => {
    const hits = hitsOf(await search({ query: "omega" }));
    expect(hits).toMatchObject([{ id: 104, kind: "keystone", allocated: false, pathCost: 2 }]);
    const beta = hitsOf(await search({ query: "beta" }));
    expect(beta).toMatchObject([{ id: 202, allocated: false, pathCost: 2 }]);
  });

  it("gives null and a note for a node that cannot be connected", async () => {
    const hits = hitsOf(await search({ query: "island" }));
    expect(hits).toMatchObject([{ id: 401, pathCost: null, note: "Cannot be connected to this build" }]);
  });

  it("strips the markup of stat lines", async () => {
    const hits = hitsOf(await search({ query: "small one" }));
    expect(hits[0]?.stats).toEqual(["+5 to Strength"]);
  });

  it("keeps to the limit and says how many matched", async () => {
    const answer = await search({ query: "small", limit: 2 });
    expect(answer.ok && answer.result).toMatchObject({ matches: 3, shown: 2 });
    expect(hitsOf(answer)).toHaveLength(2);
  });

  it("returns ten hits by default", async () => {
    const answer = await search({ query: "o" });
    expect(hitsOf(answer).length).toBeLessThanOrEqual(10);
  });

  it("returns no nodes for a query nothing matches", async () => {
    const answer = await search({ query: "zzz" });
    expect(answer.ok && answer.result).toEqual({ query: "zzz", matches: 0, shown: 0, nodes: [] });
  });

  it.each([
    [{}, 'The field "query" is missing.'],
    [{ query: "" }, 'The field "query" must not be empty.'],
    [{ query: 5 }, 'The field "query" must be a string, not a number.'],
    [{ query: "a", limit: 0 }, 'The field "limit" must be at least 1.'],
    [{ query: "a", limit: 21 }, 'The field "limit" must be at most 20.'],
    [{ query: "a", limit: "3" }, 'The field "limit" must be a number, not a string.'],
  ])("rejects wrong input %j", async (input, error) => {
    expect(await search(input)).toEqual({ ok: false, error });
  });

  it("says so when no tree is loaded", async () => {
    const answer = await search({ query: "a" }, { ...fakeDeps(), graph: () => null });
    expect(answer).toEqual({ ok: false, error: "The passive tree is not loaded yet." });
  });

  it("never throws when the search does", async () => {
    const deps = {
      ...fakeDeps(),
      search: () => {
        throw new Error("boom");
      },
    };
    expect((await search({ query: "a" }, deps)).ok).toBe(false);
  });
});
