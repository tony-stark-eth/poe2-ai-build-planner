import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { allocateNodes, type BuildState, createBuild, invariantProblems, setAscendancy } from "../tree/build";
import { buildGraph } from "../tree/model";
import { FakeEvaluator, type FakeModel, indexOf, statsOf } from "./fake";
import { applyCandidate, FallbackEvaluator, orderWholeTree, withHeldNodes } from "./leveling-order";
import type { Candidate, Evaluator } from "./types";

// Class start 1. Arm X: travel nodes 201, 202, notable 203. Arm Y: 301 (an attribute node) then 302. Arm Z: 401, 402, 403.
// Ascendancy: start 900, nodes 901 and 902 (901 then 902).
const graph = buildGraph(
  makeTree({
    classes: [{ name: "Class", ascendancies: [{ id: "asc", name: "Asc" }] }],
    nodes: [
      { id: 1, start: [0], name: "START" },
      { id: 201 },
      { id: 202 },
      { id: 203, kind: "notable" },
      { id: 301, attribute: true },
      { id: 302 },
      { id: 401 },
      { id: 402 },
      { id: 403 },
      { id: 900, asc: "asc", ascStart: true },
      { id: 901, asc: "asc" },
      { id: 902, asc: "asc" },
    ],
    edges: [
      [1, 201],
      [201, 202],
      [202, 203],
      [1, 301],
      [301, 302],
      [1, 401],
      [401, 402],
      [402, 403],
      [1, 900],
      [900, 901],
      [901, 902],
    ],
  }),
);
const ix = (id: number) => indexOf(graph, id);
const idsOf = (nodes: Iterable<number>) => [...nodes].map((i) => graph.nodes[i]?.id as number);
const passiveIds = [201, 202, 203, 301, 302, 401, 402, 403];

const full: BuildState = allocateNodes(
  graph,
  setAscendancy(graph, createBuild(0, 100), 0),
  [...passiveIds, 901, 902].map(ix),
);
const goal = { kind: "damage" } as const;
const model: FakeModel = { damage: { 203: 30, 302: 9, 301: 1, 403: 12, 401: 2, 901: 4, 902: 50 } };

describe("orderWholeTree", () => {
  it("takes every node of the tree once, every prefix connected from the class start", async () => {
    const evaluator = new FakeEvaluator(graph, full, model);
    const r = await orderWholeTree({ graph, state: full, goal, evaluator });
    expect(r.stopReason).toBe("finished");
    expect(idsOf(r.passive.flatMap((s) => s.nodes)).sort((a, b) => a - b)).toEqual(passiveIds);
    expect(idsOf(r.ascendancy.flatMap((s) => s.nodes))).toEqual([901, 902]);
    // the union of all steps is the tree
    const all = [...r.passive, ...r.ascendancy].flatMap((s) => s.nodes);
    expect(new Set(all)).toEqual(new Set(full.allocated));
    expect(all).toHaveLength(full.allocated.size);
    // every click is connected to what is there already: the passive tree first, then the ascendancy on top of it
    const empty: BuildState = { ...full, allocated: new Set(), attributes: new Map() };
    const allocated = new Set<number>();
    for (const step of [...r.passive, ...r.ascendancy]) {
      for (const i of step.nodes) {
        allocated.add(i);
        expect(invariantProblems(graph, { ...empty, allocated })).toEqual([]);
      }
    }
    let spent = 0;
    for (const step of r.passive) {
      spent += step.nodes.length;
      expect(step.pointsSpent).toBe(spent);
    }
    // 902 pays, 901 is on its path: one step
    expect(r.ascendancy.map((s) => s.pointsSpent)).toEqual([2]);
  });

  it("orders strongest gain first, with the full ascendancy in the passive pass", async () => {
    const evaluator = new FakeEvaluator(graph, full, model);
    const r = await orderWholeTree({ graph, state: full, goal, evaluator });
    // 203 pays 30 over three points (10 each), 403 pays 12 over three points
    expect(r.passive[0]?.nodes.map((i) => graph.nodes[i]?.id)).toEqual([201, 202, 203]);
    // the start tree holds the class start and the ascendancy: 100 + 4 + 50
    expect(r.startStats?.TotalDPS).toBe(154);
    expect(r.passive[0]?.stats.TotalDPS).toBe(184);
    // the last step reaches the full tree
    expect(r.ascendancy[r.ascendancy.length - 1]?.stats.TotalDPS).toBe(100 + 30 + 9 + 1 + 12 + 2 + 4 + 50);
  });

  it("gives the same result on two calls", async () => {
    const run = () =>
      orderWholeTree({ graph, state: full, goal, evaluator: new FakeEvaluator(graph, full, model) });
    const a = await run();
    const b = await run();
    expect(b).toEqual(a);
    // ties go to the lower node index
    const tie = await orderWholeTree({
      graph,
      state: full,
      goal,
      evaluator: new FakeEvaluator(graph, full, { damage: { 301: 5, 401: 5 } }),
    });
    expect(tie.passive[0]?.nodes[0]).toBe(Math.min(ix(301), ix(401)));
  });

  it("sends only removals and keeps the choice of an attribute node of the full tree", async () => {
    const choice = { ...full, attributes: new Map([[ix(301), "intelligence" as const]]) };
    expect(choice.attributes.get(ix(301))).toBe("intelligence");
    const seen: Candidate[] = [];
    const inner = new FakeEvaluator(graph, choice, model);
    const spy: Evaluator = {
      evaluate: (c, s) => {
        seen.push(...c);
        return inner.evaluate(c, s);
      },
    };
    await orderWholeTree({ graph, state: choice, goal, evaluator: spy });
    expect(seen.length).toBeGreaterThan(0);
    // no candidate adds a node or names an attribute: the engine keeps its own choice for every node that stays
    expect(seen.every((c) => c.add.length === 0 && c.attributes === undefined)).toBe(true);
    // the first candidate is the full tree itself
    expect(seen[0]).toEqual({ add: [], remove: [] });
  });

  it("returns a closing step with the rest when aborted", async () => {
    const controller = new AbortController();
    const evaluator = new FakeEvaluator(graph, full, model, (call) => {
      if (call === 3) controller.abort();
    });
    const r = await orderWholeTree({ graph, state: full, goal, evaluator, signal: controller.signal });
    expect(r.stopReason).toBe("aborted");
    const all = [...r.passive, ...r.ascendancy].flatMap((s) => s.nodes);
    expect(new Set(all)).toEqual(new Set(full.allocated));
    expect(all).toHaveLength(full.allocated.size);
    expect((r.passive[r.passive.length - 1]?.nodes.length ?? 0) > 1).toBe(true);
    // the closing step keeps the stats of the step before
    const before = r.passive[r.passive.length - 2];
    if (before) expect(r.passive[r.passive.length - 1]?.stats).toEqual(before.stats);
  });

  it("has no hard constraints: a tree that misses the requirements is still ordered by gain", async () => {
    const strict = { kind: "damage" as const, requirements: { Str: 500, Dex: 0, Int: 0 } };
    const evaluator = new FakeEvaluator(graph, full, model);
    const r = await orderWholeTree({ graph, state: full, goal: strict, evaluator });
    expect(r.shortestPathSteps).toBe(0);
    expect(r.passive[0]?.nodes.map((i) => graph.nodes[i]?.id)).toEqual([201, 202, 203]);
  });

  it("names the nodes it does not order, and takes the shortest path where the engine refuses everything", async () => {
    const inner = new FakeEvaluator(graph, full, model);
    // only the full tree itself can be calculated
    const refusing: Evaluator = {
      evaluate: async (c, s) => {
        const answers = await inner.evaluate(c, s);
        return answers.map((a, k) => ((c[k] as Candidate).remove.length === 0 ? a : null));
      },
    };
    const r = await orderWholeTree({ graph, state: full, goal, evaluator: refusing, notOrdered: [777, 888] });
    expect(r.notOrdered).toEqual([777, 888]);
    expect(r.refused).toBeGreaterThan(0);
    // all but the steps that reach the full tree (which the engine can calculate) are the shortest path
    expect(r.shortestPathSteps).toBeGreaterThan(3);
    expect(idsOf(r.passive.flatMap((s) => s.nodes)).sort((a, b) => a - b)).toEqual(passiveIds);
    // the shortest path with the lowest index first: 201 is the first node in the tree's numbering
    expect(r.passive[0]?.nodes).toEqual([Math.min(ix(201), ix(301), ix(401))]);
  });
});

describe("FallbackEvaluator", () => {
  it("answers the candidates the fast evaluator refuses by a calculation of the whole tree", async () => {
    const primary: Evaluator = {
      evaluate: async (c) => c.map((x) => (x.remove.includes(ix(403)) ? null : statsOf({ TotalDPS: 1 }))),
    };
    const asked: BuildState[] = [];
    const fallback = new FallbackEvaluator(primary, full, async (state) => {
      asked.push(state);
      return statsOf({ TotalDPS: 2 });
    });
    const answers = await fallback.evaluate([
      { add: [], remove: [ix(402), ix(403)] },
      { add: [], remove: [ix(302)] },
    ]);
    expect(answers.map((a) => a?.TotalDPS)).toEqual([2, 1]);
    expect(fallback.refused).toBe(1);
    expect(fallback.fallbacks).toBe(1);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.allocated.has(ix(403))).toBe(false);
    expect(asked[0]?.allocated.has(ix(401))).toBe(true);
  });

  it("keeps a candidate null when the calculation fails too, and does not calculate after an abort", async () => {
    const primary: Evaluator = { evaluate: async (c) => c.map(() => null) };
    let calls = 0;
    const fallback = new FallbackEvaluator(primary, full, async () => {
      calls++;
      return null;
    });
    expect(await fallback.evaluate([{ add: [], remove: [ix(403)] }])).toEqual([null]);
    expect(fallback.refused).toBe(1);
    expect(fallback.fallbacks).toBe(0);
    const controller = new AbortController();
    controller.abort();
    await fallback.evaluate([{ add: [], remove: [ix(403)] }], controller.signal);
    expect(calls).toBe(1);
  });
});

describe("applyCandidate", () => {
  it("removes and adds nodes and applies the attribute choices of added ones", () => {
    const base = { ...full, attributes: new Map([[ix(301), "strength" as const]]) };
    const next = applyCandidate(base, {
      add: [],
      remove: [ix(301), ix(302)],
    });
    expect(next.allocated.has(ix(301))).toBe(false);
    expect(next.attributes.size).toBe(0);
    const again = applyCandidate(next, {
      add: [ix(301)],
      remove: [],
      attributes: { [ix(301)]: "dexterity" },
    });
    expect(again.attributes.get(ix(301))).toBe("dexterity");
  });
});

describe("withHeldNodes", () => {
  it("removes the held nodes that hang on removed nodes, and keeps the ones the full tree does not connect", async () => {
    // 501 hangs on 402 (a weapon-set node of the build), 601 hangs on nothing
    const g = buildGraph(
      makeTree({
        nodes: [{ id: 1, start: [0], name: "START" }, { id: 401 }, { id: 402 }, { id: 501 }, { id: 601 }],
        edges: [
          [1, 401],
          [401, 402],
          [402, 501],
        ],
      }),
    );
    const i = (id: number) => indexOf(g, id);
    const tree = allocateNodes(g, createBuild(0, 50), [401, 402].map(i));
    const seen: Candidate[] = [];
    const inner: Evaluator = {
      evaluate: async (c) => {
        seen.push(...c);
        return c.map(() => statsOf({}));
      },
    };
    const evaluator = withHeldNodes(inner, g, tree, [[i(501), i(601)]]);
    await evaluator.evaluate([
      { add: [], remove: [] },
      { add: [], remove: [i(402)] },
      { add: [], remove: [i(401), i(402)] },
    ]);
    expect(seen[0]).toEqual({ add: [], remove: [] });
    expect(seen[1]?.remove).toEqual([i(402), i(501)].sort((a, b) => a - b));
    expect(seen[2]?.remove).toEqual([i(401), i(402), i(501)].sort((a, b) => a - b));
  });

  it("drops loose nodes as soon as the allocator or a keystone around it is missing", async () => {
    const g = buildGraph(
      makeTree({
        nodes: [
          { id: 1, start: [0], name: "START" },
          {
            id: 401,
            stats: [
              "Non-Keystone Passive Skills in Medium Radius of allocated Keystone Passive Skills can be allocated without being connected to your tree",
            ],
          },
          { id: 402, kind: "keystone" },
          { id: 601 },
        ],
        edges: [
          [1, 401],
          [401, 402],
        ],
      }),
    );
    const i = (id: number) => indexOf(g, id);
    const tree = allocateNodes(g, createBuild(0, 50), [401, 402].map(i));
    const seen: Candidate[] = [];
    const inner: Evaluator = {
      evaluate: async (c) => {
        seen.push(...c);
        return c.map(() => statsOf({}));
      },
    };
    await withHeldNodes(inner, g, tree, [[i(601)]]).evaluate([
      { add: [], remove: [] },
      { add: [], remove: [i(402)] },
    ]);
    expect(seen[0]?.remove).toEqual([]);
    expect(seen[1]?.remove).toEqual([i(402), i(601)].sort((a, b) => a - b));
  });
});
