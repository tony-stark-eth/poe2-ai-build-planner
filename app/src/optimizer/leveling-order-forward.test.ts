import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { allocateNodes, type BuildState, createBuild, invariantProblems, setAscendancy } from "../tree/build";
import { buildGraph } from "../tree/model";
import { FakeEvaluator, type FakeModel, indexOf } from "./fake";
import { orderWholeTree } from "./leveling-order";
import type { Candidate, Evaluator } from "./types";

// Class start 1. Far arm: small 11, 12, 13, notable 14. Near arm: notable 21. Near small 31 with a notable 32 behind it.
// Twin arms: notables 41 and 51 next to the start. Ascendancy: start 900, node 901.
const graph = buildGraph(
  makeTree({
    classes: [{ name: "Class", ascendancies: [{ id: "asc", name: "Asc" }] }],
    nodes: [
      { id: 1, start: [0], name: "START" },
      { id: 11 },
      { id: 12 },
      { id: 13 },
      { id: 14, kind: "notable" },
      { id: 21, kind: "notable" },
      { id: 31 },
      { id: 32, kind: "notable" },
      { id: 41, kind: "notable" },
      { id: 51, kind: "notable" },
      { id: 900, asc: "asc", ascStart: true },
      { id: 901, asc: "asc" },
    ],
    edges: [
      [1, 11],
      [11, 12],
      [12, 13],
      [13, 14],
      [1, 21],
      [1, 31],
      [31, 32],
      [1, 41],
      [1, 51],
      [1, 900],
      [900, 901],
    ],
  }),
);
const ix = (id: number) => indexOf(graph, id);
const idsOf = (nodes: Iterable<number>) => [...nodes].map((i) => graph.nodes[i]?.id as number);
const passiveIds = [11, 12, 13, 14, 21, 31, 32, 41, 51];
const full: BuildState = allocateNodes(
  graph,
  setAscendancy(graph, createBuild(0, 100), 0),
  [...passiveIds, 901].map(ix),
);
const goal = { kind: "damage" } as const;
const run = (model: FakeModel, extra: Partial<Parameters<typeof orderWholeTree>[0]> = {}) =>
  orderWholeTree({
    graph,
    state: full,
    goal,
    evaluator: new FakeEvaluator(graph, full, model),
    pass: "forward",
    ...extra,
  });
const order = async (model: FakeModel) => idsOf((await run(model)).passive.flatMap((s) => s.nodes));

describe("orderWholeTree, forward", () => {
  it("takes every passive node once, one step per node, every prefix connected from the class start", async () => {
    const r = await run({ damage: { 14: 60, 21: 20, 32: 10, 41: 5, 51: 7, 901: 3 } });
    expect(r.stopReason).toBe("finished");
    expect(idsOf(r.passive.flatMap((s) => s.nodes)).sort((a, b) => a - b)).toEqual(passiveIds);
    expect(r.passive.every((s) => s.nodes.length === 1)).toBe(true);
    expect(idsOf(r.ascendancy.flatMap((s) => s.nodes))).toEqual([901]);
    const empty: BuildState = { ...full, allocated: new Set(), attributes: new Map() };
    const allocated = new Set<number>();
    for (const step of [...r.passive, ...r.ascendancy]) {
      for (const i of step.nodes) {
        allocated.add(i);
        expect(invariantProblems(graph, { ...empty, allocated })).toEqual([]);
      }
    }
    r.passive.forEach((s, k) => {
      expect(s.pointsSpent).toBe(k + 1);
    });
  });

  it("takes a near modest cluster before a far valuable one when the far one pays less per point", async () => {
    // far: 60 over 4 points = 15 a point; near 21: 20 a point
    const a = await order({ damage: { 14: 60, 21: 20 } });
    expect(a[0]).toBe(21);
    // far: 100 over 4 points = 25 a point: the whole arm first, in walking order
    const b = await order({ damage: { 14: 100, 21: 20 } });
    expect(b.slice(0, 4)).toEqual([11, 12, 13, 14]);
    expect(b[4]).toBe(21);
  });

  it("gives the stats of the engine to the last node of a chunk, and marks the nodes before it as not valued", async () => {
    const r = await run({ damage: { 14: 100 } });
    expect(r.passive.slice(0, 4).map((s) => s.valued)).toEqual([false, false, false, undefined]);
    // 100 for the class start, 100 for the notable
    expect(r.passive[3]?.stats.TotalDPS).toBe(200);
    expect(r.passive[0]?.stats.TotalDPS).toBe(r.startStats?.TotalDPS);
    expect(r.startStats?.TotalDPS).toBe(100);
  });

  it("breaks ties by fewer points, then by the lower index", async () => {
    // 4 a point for the far arm (16 over 4) and for 21 (4 over 1): the shorter chunk first (the full tree is 128, so the
    // ratios are exact in binary)
    const a = await order({ damage: { 14: 16, 21: 4, 901: 8 } });
    expect(a[0]).toBe(21);
    // equal value, equal length: the lower index of the candidate (41 before 51)
    const b = await order({ damage: { 41: 8, 51: 8, 901: 12 } });
    expect(b.slice(0, 2)).toEqual([41, 51]);
  });

  it("does not offer a small node that is not next to the prefix, so a notable behind it is reached through it", async () => {
    // 32 pays 30; 31 alone pays nothing but is next to the start: it is taken once nothing pays more per point
    const a = await order({ damage: { 32: 30 } });
    expect(a.slice(0, 2)).toEqual([31, 32]);
  });

  it("gives the same result on two calls", async () => {
    const model = { damage: { 14: 60, 21: 20, 32: 10, 41: 5 } };
    expect(await run(model)).toEqual(await run(model));
  });

  it("sends only differences to the full tree, the first one the class start with the ascendancy", async () => {
    const seen: Candidate[] = [];
    const inner = new FakeEvaluator(graph, full, { damage: { 14: 60 } });
    const spy: Evaluator = {
      evaluate: (c, s) => {
        seen.push(...c);
        return inner.evaluate(c, s);
      },
    };
    await run({ damage: {} }, { evaluator: spy });
    expect(seen[0]).toEqual({ add: [], remove: [] });
    expect(seen[1]?.add).toEqual([]);
    expect(seen[1]?.remove).toEqual(passiveIds.map(ix).sort((a, b) => a - b));
    expect(seen.every((c) => c.add.length === 0)).toBe(true);
  });

  it("returns a closing step with the rest when aborted", async () => {
    const controller = new AbortController();
    const evaluator = new FakeEvaluator(graph, full, { damage: { 14: 60, 21: 20 } }, (call) => {
      if (call === 4) controller.abort();
    });
    const r = await run({ damage: {} }, { evaluator, signal: controller.signal });
    expect(r.stopReason).toBe("aborted");
    const all = [...r.passive, ...r.ascendancy].flatMap((s) => s.nodes);
    expect(new Set(all)).toEqual(new Set(full.allocated));
    expect(all).toHaveLength(full.allocated.size);
    expect((r.passive.at(-1)?.nodes.length ?? 0) > 1).toBe(true);
  });

  it("reports progress in points, and counts evaluations and refusals", async () => {
    const progress: [number, number][] = [];
    const inner = new FakeEvaluator(graph, full, { damage: {} });
    const refusing: Evaluator = {
      evaluate: async (c, s) => {
        const answers = await inner.evaluate(c, s);
        return answers.map((a, k) => ((c[k] as Candidate).remove.length <= 1 ? a : null));
      },
    };
    const r = await run(
      { damage: {} },
      { evaluator: refusing, onProgress: (done, total) => progress.push([done, total]) },
    );
    expect(progress.at(-1)).toEqual([passiveIds.length, passiveIds.length]);
    expect(r.refused).toBeGreaterThan(0);
    expect(r.shortestPathSteps).toBeGreaterThan(0);
    expect(r.evaluations).toBeGreaterThan(passiveIds.length);
    // an evaluator that values nothing: lowest index first, still every node once
    expect(idsOf(r.passive.flatMap((s) => s.nodes)).sort((a, b) => a - b)).toEqual(passiveIds);
  });

  it("asks for the held nodes that the prefix leaves without what they hang on to be removed too", async () => {
    // 501 hangs on 12 (a weapon-set node of the build)
    const seen: Candidate[] = [];
    const g2 = buildGraph(
      makeTree({
        classes: [{ name: "Class", ascendancies: [] }],
        nodes: [{ id: 1, start: [0], name: "START" }, { id: 11 }, { id: 12 }, { id: 501 }],
        edges: [
          [1, 11],
          [11, 12],
          [12, 501],
        ],
      }),
    );
    const i2 = (id: number) => indexOf(g2, id);
    const tree = allocateNodes(g2, createBuild(0, 50), [11, 12].map(i2));
    const inner2: Evaluator = {
      evaluate: async (c) => c.map(() => new FakeEvaluator(g2, tree, { damage: {} }).statsFor(new Set())),
    };
    const spy2: Evaluator = {
      evaluate: (c, s) => {
        seen.push(...c);
        return inner2.evaluate(c, s);
      },
    };
    const r = await orderWholeTree({
      graph: g2,
      state: tree,
      goal,
      evaluator: spy2,
      held: [[i2(501)]],
      pass: "forward",
    });
    expect(idsOf(r.passive.flatMap((s) => s.nodes)).length).toBe(2);
    // while 12 is not in the prefix, the candidate takes 501 out of the tree as well
    const withoutTwelve = seen.filter((c) => c.remove.includes(i2(12)));
    expect(withoutTwelve.every((c) => c.remove.includes(i2(501)))).toBe(true);
    expect(withoutTwelve.length).toBeGreaterThan(0);
  });
});
