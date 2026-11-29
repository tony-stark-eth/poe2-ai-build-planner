import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { parseTreeExport } from "../data/tree-format";
import { allocateNodes, type BuildState, createBuild, invariantProblems, setAscendancy } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { FakeEvaluator, type FakeModel, indexOf, statsOf } from "./fake";
import { orderPoints } from "./order";
import type { Candidate, Evaluator } from "./types";

// Class start 1. Arm X: travel nodes 201, 202, notable 203. Arm Y: small 301 then 302. Arm Z: 401, 402, 403 in a row.
// Arm P (the player's own): 701, 702. Ascendancy: start 900, nodes 901 and 902.
const tree = makeTree({
  classes: [{ name: "Class", ascendancies: [{ id: "asc", name: "Asc" }] }],
  nodes: [
    { id: 1, start: [0], name: "START" },
    { id: 201 },
    { id: 202 },
    { id: 203, kind: "notable" },
    { id: 301 },
    { id: 302 },
    { id: 401 },
    { id: 402 },
    { id: 403 },
    { id: 701 },
    { id: 702 },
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
    [1, 701],
    [701, 702],
    [1, 900],
    [900, 901],
    [901, 902],
  ],
});
const graph = buildGraph(tree);
const ix = (id: number) => indexOf(graph, id);
const idsOf = (nodes: Iterable<number>) =>
  [...nodes].map((i) => graph.nodes[i]?.id as number).sort((a, b) => a - b);

const from = allocateNodes(graph, createBuild(0, 50), [701, 702].map(ix));
const stateWith = (ids: number[], ascendancy = false): BuildState =>
  allocateNodes(graph, ascendancy ? setAscendancy(graph, from, 0) : from, ids.map(ix));

const goal = { kind: "damage" } as const;

function order(to: BuildState, model: FakeModel, extra: Partial<Parameters<typeof orderPoints>[0]> = {}) {
  const evaluator = new FakeEvaluator(graph, from, model);
  return { evaluator, result: orderPoints({ graph, from, to, goal, evaluator, ...extra }) };
}

/** Every prefix of the steps, on top of `start`, is a connected tree. */
function expectConnectedPrefixes(
  start: BuildState,
  g: TreeGraph,
  steps: readonly { nodes: readonly number[] }[],
) {
  const allocated = new Set(start.allocated);
  for (const step of steps) {
    for (const i of step.nodes) {
      allocated.add(i);
      // each click is connected to what is there already
      expect(invariantProblems(g, { ...start, allocated, attributes: new Map() })).toEqual([]);
    }
  }
}

const everything = [201, 202, 203, 301, 302, 401, 402, 403];

describe("orderPoints", () => {
  it("returns empty lists for an empty difference", async () => {
    const { evaluator, result } = order(from, { damage: {} });
    expect(await result).toEqual({
      passive: [],
      ascendancy: [],
      startStats: null,
      evaluations: 0,
      refused: 0,
      shortestPathSteps: 0,
      stopReason: "finished",
    });
    expect(evaluator.calls).toEqual([]);
  });

  it("takes every added node once and keeps every prefix connected", async () => {
    const to = stateWith(everything);
    const model: FakeModel = { damage: { 203: 30, 302: 9, 301: 1, 403: 12, 401: 2 } };
    const r = await order(to, model).result;
    expect(r.stopReason).toBe("finished");
    const taken = r.passive.flatMap((s) => s.nodes);
    expect(idsOf(taken)).toEqual(everything);
    expect(new Set(taken).size).toBe(taken.length);
    expectConnectedPrefixes(from, graph, r.passive);
    let spent = 0;
    for (const step of r.passive) {
      spent += step.nodes.length;
      expect(step.pointsSpent).toBe(spent);
    }
    expect(r.ascendancy).toEqual([]);
  });

  it("puts a notable behind two travel nodes first when it pays more per point, and last when it pays less", async () => {
    const to = stateWith([201, 202, 203, 301]);
    // path of 3 points: 60 / 3 = 20 per point against 10 for the adjacent node
    const high = await order(to, { damage: { 203: 60, 301: 10 } }).result;
    expect(high.passive.map((s) => idsOf(s.nodes))).toEqual([[201, 202, 203], [301]]);
    // 21 / 3 = 7 per point
    const low = await order(to, { damage: { 203: 21, 301: 10 } }).result;
    expect(low.passive.map((s) => idsOf(s.nodes))).toEqual([[301], [201, 202, 203]]);
  });

  it("clicks the nodes of a step in path order, ending in the node that pays", async () => {
    const r = await order(stateWith([201, 202, 203]), { damage: { 203: 60 } }).result;
    expect(r.passive).toHaveLength(1);
    expect(r.passive[0]?.nodes).toEqual([ix(201), ix(202), ix(203)]);
  });

  it("never lists nodes the player takes back", async () => {
    // 701 and 702 are in `from` and not in `to`
    const to = allocateNodes(graph, createBuild(0, 50), [201, 202, 203].map(ix));
    const { evaluator, result } = order(to, { damage: { 203: 60, 702: 5 } });
    const r = await result;
    expect(idsOf(r.passive.flatMap((s) => s.nodes))).toEqual([201, 202, 203]);
    // the first state evaluated after the base is the start: the removals are already made
    const seen: Candidate[] = [];
    const spy: Evaluator = {
      evaluate: (c, s) => {
        seen.push(...c);
        return evaluator.evaluate(c, s);
      },
    };
    await orderPoints({ graph, from, to, goal, evaluator: spy });
    expect(seen[0]).toEqual({ add: [], remove: [] });
    expect(seen[1]?.remove).toEqual([ix(701), ix(702)].sort((a, b) => a - b));
    expect(seen.slice(1).every((c) => c.remove.length === 2)).toBe(true);
  });

  it("reports the stats of the tree before step 1, with the takebacks already made", async () => {
    // 702 is worth 5 and is taken back; the start tree has neither it nor the nodes to take
    const takeback = allocateNodes(graph, createBuild(0, 50), [201, 202, 203].map(ix));
    const r = await order(takeback, { damage: { 203: 60, 702: 5 } }).result;
    expect(r.startStats?.TotalDPS).toBe(100);
    expect(r.passive[0]?.stats.TotalDPS).toBeGreaterThan(100);
    // nothing taken back: the start is the build now
    const plain = await order(stateWith([201, 202, 203]), { damage: { 203: 60, 702: 5 } }).result;
    expect(plain.startStats?.TotalDPS).toBe(105);
  });

  it("loses refused candidates against acceptable ones, and still takes the node in the end", async () => {
    const to = stateWith([201, 202, 203, 301, 302]);
    const model: FakeModel = { damage: { 203: 90, 301: 1, 302: 2 }, failing: new Set([302]) };
    const r = await order(to, model).result;
    expect(idsOf(r.passive.flatMap((s) => s.nodes))).toEqual([201, 202, 203, 301, 302]);
    // the refused node 302 has no acceptable candidate of its own: it comes last
    expect(r.passive[r.passive.length - 1]?.nodes).toEqual([ix(302)]);
    expectConnectedPrefixes(from, graph, r.passive);
  });

  it("takes the shortest path when nothing is acceptable", async () => {
    const to = stateWith([201, 202, 203, 301]);
    const r = await order(to, { damage: {}, failing: new Set([201, 301]) }).result;
    // every candidate is refused: the shortest path (one node) with the lower index goes first
    expect(r.passive[0]?.nodes).toEqual([ix(201)]);
    expect(idsOf(r.passive.flatMap((s) => s.nodes))).toEqual([201, 202, 203, 301]);
  });

  it("rejects candidates that break the goal's attribute requirement", async () => {
    const to = stateWith([301, 401]);
    const r = await order(
      to,
      { damage: { 301: 50, 401: 5 }, strength: { 301: -60 } },
      {
        goal: { kind: "damage", requirements: { Str: 80, Dex: 0, Int: 0 } },
      },
    ).result;
    expect(r.passive.map((s) => idsOf(s.nodes))).toEqual([[401], [301]]);
  });

  it("orders ascendancy nodes in a pass of their own, on top of the whole passive tree", async () => {
    const to = stateWith(
      [201, 301, 901, 902].filter((id) => id < 900),
      true,
    );
    const withAsc = allocateNodes(graph, to, [901, 902].map(ix));
    const model: FakeModel = { damage: { 902: 100, 201: 1, 301: 2, 901: 1 } };
    const evaluator = new FakeEvaluator(graph, from, model);
    const r = await orderPoints({ graph, from, to: withAsc, goal, evaluator });
    expect(idsOf(r.passive.flatMap((s) => s.nodes))).toEqual([201, 301]);
    expect(idsOf(r.ascendancy.flatMap((s) => s.nodes))).toEqual([901, 902]);
    expect(r.ascendancy[0]?.pointsSpent).toBe(2);
  });

  it("returns the steps found so far and the rest in one step when aborted", async () => {
    const controller = new AbortController();
    const model: FakeModel = { damage: { 203: 30, 302: 9, 301: 1, 403: 12, 401: 2 } };
    const evaluator = new FakeEvaluator(graph, from, model, (call) => {
      if (call === 3) controller.abort();
    });
    const r = await orderPoints({
      graph,
      from,
      to: stateWith(everything),
      goal,
      evaluator,
      signal: controller.signal,
    });
    expect(r.stopReason).toBe("aborted");
    expect(idsOf(r.passive.flatMap((s) => s.nodes))).toEqual(everything);
    expectConnectedPrefixes(from, graph, r.passive);
    const last = r.passive[r.passive.length - 1];
    expect(last?.nodes.length).toBeGreaterThan(1);
  });

  it("is deterministic and reports progress up to the total", async () => {
    const to = stateWith(everything);
    const model: FakeModel = { damage: { 203: 30, 302: 9, 301: 1, 403: 12, 401: 2 } };
    const progress: [number, number][] = [];
    const a = await order(to, model, { onProgress: (d, t) => progress.push([d, t]) }).result;
    const b = await order(to, model).result;
    expect(a.passive.map((s) => s.nodes)).toEqual(b.passive.map((s) => s.nodes));
    expect(a.evaluations).toBe(b.evaluations);
    expect(progress[progress.length - 1]).toEqual([everything.length, everything.length]);
  });

  it("breaks ties by the lower graph index", async () => {
    const to = stateWith([301, 401]);
    const r = await order(to, { damage: { 301: 5, 401: 5 } }).result;
    const first = r.passive[0]?.nodes[0] as number;
    expect(first).toBe(Math.min(ix(301), ix(401)));
  });
});

describe("evaluation count", () => {
  it("stays well below one evaluation per candidate per round for 100 added nodes", async () => {
    // 10 arms of 10 nodes with scattered values
    const nodes = [{ id: 1, start: [0], name: "START" }];
    const edges: [number, number][] = [];
    const damage: Record<number, number> = {};
    for (let a = 1; a <= 10; a++) {
      for (let k = 1; k <= 10; k++) {
        const id = a * 100 + k;
        nodes.push({ id } as never);
        edges.push([k === 1 ? 1 : id - 1, id]);
        damage[id] = ((a * 37 + k * 91) % 17) / 2;
      }
    }
    const g = buildGraph(makeTree({ nodes, edges }));
    const start = createBuild(0, 100);
    const all = allocateNodes(
      g,
      start,
      nodes.slice(1).map((n) => indexOf(g, n.id)),
    );
    const evaluator = new FakeEvaluator(g, start, { damage });
    const r = await orderPoints({ graph: g, from: start, to: all, goal, evaluator });
    expect(r.passive.flatMap((s) => s.nodes)).toHaveLength(100);
    // naive: a full round of 10..100 candidates for each of the steps
    expect(r.evaluations).toBeLessThan(1500);
  });
});

const file = process.env.TREE_EXPORT;
describe.skipIf(!file)("orderPoints on the real tree", () => {
  it("orders 100 added nodes with connected prefixes in under 5 s", async () => {
    const real = buildGraph(parseTreeExport(JSON.parse(readFileSync(file as string, "utf8"))));
    // grow a tree by taking the cheapest path to each of many notables, until 100 nodes
    let to = createBuild(0, 100);
    const { computeReach, pathTo, UNREACHED } = await import("../tree/path");
    for (let i = 0; i < real.count && to.allocated.size < 100; i++) {
      if (real.nodes[i]?.kind !== "notable" || real.enterable[i] !== 1 || real.nodes[i]?.ascendancy !== -1)
        continue;
      const reach = computeReach(real, to);
      if ((reach.cost[i] as number) === UNREACHED || (reach.cost[i] as number) > 8) continue;
      const path = pathTo(reach, i);
      if (path) to = allocateNodes(real, to, path);
    }
    const start = createBuild(0, 100);
    expect(to.allocated.size).toBeGreaterThanOrEqual(60);
    const value = new Float64Array(real.count).map((_, k) => ((k * 7919) % 13) / 3);
    const evaluator: Evaluator = {
      async evaluate(candidates) {
        return candidates.map((c) =>
          statsOf({ TotalDPS: 1000 + c.add.reduce((s, i) => s + (value[i] as number), 0), TotalEHP: 100 }),
        );
      },
    };
    const t = performance.now();
    const r = await orderPoints({ graph: real, from: start, to, goal, evaluator });
    expect(performance.now() - t).toBeLessThan(5000);
    expect(
      idsOf2(
        real,
        r.passive.flatMap((s) => s.nodes),
      ),
    ).toEqual(idsOf2(real, to.allocated));
    expectConnectedPrefixes(start, real, r.passive);
  });
});

const idsOf2 = (g: TreeGraph, nodes: Iterable<number>) =>
  [...nodes].sort((a, b) => a - b).map((i) => g.nodes[i]?.id);
