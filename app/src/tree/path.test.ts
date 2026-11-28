import { describe, expect, it } from "vitest";
import { random } from "../../tests/helpers/make-tree";
import { randomGraph } from "../../tests/helpers/random-graph";
import { ix, makeWorld } from "../../tests/helpers/world";
import { allocate, allocateNodes, createBuild } from "./build";
import {
  computeReach,
  connectedAllocated,
  connectTargets,
  connectTargetsExact,
  EXACT_LIMIT,
  pathTo,
  UNREACHED,
} from "./path";
import { nodeCost } from "./rules";

const world = makeWorld();
const idsOf = (nodes: readonly number[]) => nodes.map((i) => world.nodes[i]?.id);

describe("computeReach and pathTo", () => {
  const reach = computeReach(world, createBuild(0, 10));

  it("counts points, not steps, and treats free nodes as free", () => {
    expect(reach.cost[ix(world, 10)]).toBe(1);
    expect(reach.cost[ix(world, 12)]).toBe(3);
    expect(reach.cost[ix(world, 16)]).toBe(1);
    expect(reach.cost[ix(world, 17)]).toBe(2);
  });

  it("starts from the class start with cost 0", () => {
    expect(reach.cost[ix(world, 1)]).toBe(0);
    expect(pathTo(reach, ix(world, 1))).toEqual([]);
  });

  it("does not enter other starts, other ascendancies, masteries, placeholders or locked nodes", () => {
    for (const id of [2, 30, 40, 41, 50, 51, 60, 61, 80, 81, 70]) {
      expect(reach.cost[ix(world, id)]).toBe(UNREACHED);
      expect(pathTo(reach, ix(world, id))).toBeNull();
    }
  });

  it("returns the path from the build outwards, target last", () => {
    expect(idsOf(pathTo(reach, ix(world, 14)) ?? [])).toEqual([10, 11, 13, 14]);
  });

  it("starts from every allocated node, at cost 0", () => {
    const state = allocateNodes(
      world,
      createBuild(0, 10),
      [10, 11, 13].map((id) => ix(world, id)),
    );
    const r = computeReach(world, state);
    expect(r.cost[ix(world, 14)]).toBe(1);
    expect(r.cost[ix(world, 13)]).toBe(0);
    expect(idsOf(pathTo(r, ix(world, 14)) ?? [])).toEqual([14]);
  });

  it("reaches ascendancy nodes only with the ascendancy chosen, through its start", () => {
    const state = { ...createBuild(0, 10), ascendancyIndex: 0 };
    const r = computeReach(world, state);
    expect(r.cost[ix(world, 41)]).toBe(1);
    expect(r.cost[ix(world, 42)]).toBe(1);
    expect(r.cost[ix(world, 44)]).toBe(2);
    expect(r.cost[ix(world, 10)]).toBe(1);
  });

  it("finds a node on a full-size random graph within the cost bound", () => {
    const g = randomGraph(11, 200, 150);
    const r = computeReach(g, createBuild(0, 100));
    for (let i = 0; i < g.count; i++) expect(r.cost[i]).not.toBe(UNREACHED);
  });
});

describe("connectedAllocated", () => {
  it("drops nodes that hang in the air", () => {
    const set = new Set([ix(world, 11), ix(world, 12)]);
    expect(connectedAllocated(world, 0, -1, set).size).toBe(0);
    set.add(ix(world, 10));
    expect(connectedAllocated(world, 0, -1, set).size).toBe(3);
  });
});

/** Brute force: cheapest set of extra nodes that connects all goals. */
function bruteForce(graph: ReturnType<typeof randomGraph>, allocated: Set<number>, goals: number[]): number {
  const pool = [...Array(graph.count).keys()].filter((i) => graph.enterable[i] === 1 && !allocated.has(i));
  let best = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 1 << pool.length; mask++) {
    const chosen = pool.filter((_, k) => (mask >> k) & 1);
    const connected = connectedAllocated(graph, 0, -1, new Set([...allocated, ...chosen]));
    if (!goals.every((g) => allocated.has(g) || connected.has(g))) continue;
    best = Math.min(
      best,
      chosen.reduce((sum, i) => sum + nodeCost(graph, i), 0),
    );
  }
  return best;
}

describe("connecting several targets", () => {
  it("connects two branches with a shared stem", () => {
    const state = createBuild(0, 20);
    const targets = [14, 17].map((id) => ix(world, id));
    for (const connect of [connectTargets, connectTargetsExact]) {
      const result = connect(world, state, targets);
      expect(result?.cost).toBe(5); // 10, 11, 13, 14 and (16 free) 17 and 10 shared: 4 + 1
      expect(idsOf(result?.nodes ?? []).sort()).toEqual([10, 11, 13, 14, 16, 17].sort());
    }
  });

  it("returns nothing to do for allocated targets and null for unreachable ones", () => {
    const state = allocate(world, createBuild(0, 20), ix(world, 12));
    expect(connectTargets(world, state, [ix(world, 11)])).toEqual({ nodes: [], cost: 0 });
    expect(connectTargetsExact(world, state, [ix(world, 11)])).toEqual({ nodes: [], cost: 0 });
    expect(connectTargets(world, state, [ix(world, 30)])).toBeNull();
    expect(connectTargetsExact(world, state, [ix(world, 13), ix(world, 30)])).toBeNull();
  });

  it("refuses more than eight targets for the exact version", () => {
    const g = randomGraph(5, 20);
    const targets = [...Array(EXACT_LIMIT + 1).keys()].map((k) => 5 + k);
    expect(() => connectTargetsExact(g, createBuild(0, 100), targets)).toThrow(RangeError);
  });

  it("applying the result gives a valid build with the targets", () => {
    const state = createBuild(0, 20);
    const targets = [14, 17, 12].map((id) => ix(world, id));
    const result = connectTargetsExact(world, state, targets);
    const next = allocateNodes(world, state, result?.nodes ?? []);
    for (const t of targets) expect(next.allocated.has(t)).toBe(true);
    expect(next.allocated.size).toBe(result?.nodes.length);
  });

  it.each([...Array(30).keys()])(
    "random graph %i: exact equals brute force, approximation is never cheaper",
    (seed) => {
      const rand = random(seed + 1000);
      const graph = randomGraph(seed + 1, 9, 6 + (seed % 6));
      // a random connected start state
      let state = createBuild(0, 100);
      const preset = Math.floor(rand() * 3);
      for (let k = 0; k < preset; k++) state = allocate(graph, state, Math.floor(rand() * graph.count));
      const goals = new Set<number>();
      const wanted = 1 + Math.floor(rand() * 4);
      while (goals.size < wanted) goals.add(1 + Math.floor(rand() * (graph.count - 1)));
      const targets = [...goals];

      const expected = bruteForce(graph, new Set(state.allocated), targets);
      const exact = connectTargetsExact(graph, state, targets);
      const approx = connectTargets(graph, state, targets);
      expect(exact?.cost).toBe(expected);
      expect(approx).not.toBeNull();
      expect(approx?.cost ?? 0).toBeGreaterThanOrEqual(expected);
      // both results really connect the targets
      for (const result of [exact, approx]) {
        const connected = connectedAllocated(
          graph,
          0,
          -1,
          new Set([...state.allocated, ...(result?.nodes ?? [])]),
        );
        for (const t of targets) expect(connected.has(t)).toBe(true);
        expect(result?.nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0)).toBe(result?.cost);
      }
    },
  );
});
