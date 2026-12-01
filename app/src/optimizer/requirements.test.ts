import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { type Attribute, allocateNodes, type BuildState, createBuild, setAttribute } from "../tree/build";
import { buildGraph } from "../tree/model";
import { indexOf, statsOf } from "./fake";
import { createGoal } from "./goal";
import type { SearchSpace } from "./moves";
import { orderPoints } from "./order";
import {
  attributeGaps,
  changedChoices,
  meetRequirements,
  rechooseAttributes,
  rechosenOf,
  relabelAttributes,
} from "./requirements";
import type { Candidate, Evaluator } from "./types";

// Class start 1. Arm A: small 101, attribute nodes 102, 103, 104. Arm B: attribute nodes 201, 202. Arm C: attribute 301.
// Arm D: a notable 401 behind the small node 400, worth damage.
const graph = buildGraph(
  makeTree({
    nodes: [
      { id: 1, start: [0], name: "START" },
      { id: 101 },
      { id: 102, attribute: true },
      { id: 103, attribute: true },
      { id: 104, attribute: true },
      { id: 201, attribute: true },
      { id: 202, attribute: true },
      { id: 301, attribute: true },
      { id: 400 },
      { id: 401, kind: "notable" },
    ],
    edges: [
      [1, 101],
      [101, 102],
      [102, 103],
      [103, 104],
      [1, 201],
      [201, 202],
      [1, 301],
      [1, 400],
      [400, 401],
    ],
  }),
);
const ix = (id: number) => indexOf(graph, id);
const idsOf = (nodes: Iterable<number>) =>
  [...nodes].map((i) => graph.nodes[i]?.id as number).sort((a, b) => a - b);
const base = createBuild(0, 30);

interface Need {
  str: number;
  dex: number;
  int: number;
}

/** Attributes 10 each plus 5 per attribute node of the choice; the requirements are fixed; damage grows with every node. */
class AttributeEvaluator implements Evaluator {
  calls = 0;
  constructor(
    private readonly need: Need,
    private readonly ignoreChoices = false,
  ) {}
  async evaluate(candidates: readonly Candidate[]) {
    this.calls++;
    return candidates.map((c) => {
      const have = { strength: 10, dexterity: 10, intelligence: 10 };
      if (!this.ignoreChoices)
        for (const choice of Object.values(c.attributes ?? {})) have[choice as Attribute] += 5;
      const damage = 100 + c.add.length + (c.add.includes(ix(401)) ? 50 : 0);
      return statsOf({
        TotalDPS: damage,
        TotalEHP: 100,
        Str: have.strength,
        Dex: have.dexterity,
        Int: have.intelligence,
        ReqStr: this.need.str,
        ReqDex: this.need.dex,
        ReqInt: this.need.int,
        Spirit: 0,
        SpiritUnreserved: null,
      });
    });
  }
}

const space = (extra: Partial<SearchSpace> = {}): SearchSpace => ({
  graph,
  base,
  fixed: new Set(),
  locked: new Set(),
  redistributable: 0,
  ...extra,
});

describe("attributeGaps", () => {
  it("is the missing amount per attribute, rounded up, and 0 where met or a figure is absent", () => {
    const stats = statsOf({ Str: 10, ReqStr: 12.2, Dex: 20, ReqDex: 5, Int: null, ReqInt: 9 });
    expect(attributeGaps(stats)).toEqual({ str: 3, dex: 0, int: 0 });
    expect(attributeGaps(statsOf({ Str: 1, ReqStr: null }))).toEqual({ str: 0, dex: 0, int: 0 });
  });
});

describe("meetRequirements", () => {
  it("does nothing when nothing is missing, after one evaluation", async () => {
    const evaluator = new AttributeEvaluator({ str: 10, dex: 0, int: 0 });
    const r = await meetRequirements({ space: space(), evaluator });
    expect(r?.state).toBe(base);
    expect(r?.spent).toEqual({ str: 0, dex: 0, int: 0 });
    expect(r?.evaluations).toBe(1);
  });

  it("takes the nearest attribute nodes, ties by node id, with the choice of the gap, path nodes counted", async () => {
    // Strength 10 needs 26: four nodes. 201 and 301 cost 1 (201 first), then 202 (1), 301 (1), then 102 behind 101 (2).
    const r = await meetRequirements({
      space: space(),
      evaluator: new AttributeEvaluator({ str: 26, dex: 0, int: 0 }),
    });
    expect(idsOf(r?.state.allocated ?? [])).toEqual([101, 102, 201, 202, 301]);
    expect(r?.spent).toEqual({ str: 5, dex: 0, int: 0 });
    for (const id of [102, 201, 202, 301]) expect(r?.state.attributes.get(ix(id))).toBe("strength");
    expect(r?.stats && attributeGaps(r.stats)).toEqual({ str: 0, dex: 0, int: 0 });
    expect(r?.evaluations).toBe(5);
  });

  it("gives each step the attribute with the largest gap at that moment, strength first on a tie", async () => {
    const r = await meetRequirements({
      space: space(),
      evaluator: new AttributeEvaluator({ str: 20, dex: 0, int: 15 }),
    });
    expect(r?.state.attributes.get(ix(201))).toBe("strength");
    expect(r?.state.attributes.get(ix(202))).toBe("strength");
    expect(r?.state.attributes.get(ix(301))).toBe("intelligence");
    expect(r?.spent).toEqual({ str: 2, dex: 0, int: 1 });
  });

  it("stops when the free points are used up and leaves the gap", async () => {
    const evaluator = new AttributeEvaluator({ str: 40, dex: 0, int: 0 });
    const r = await meetRequirements({ space: space({ limits: { passive: 2 } }), evaluator });
    expect(idsOf(r?.state.allocated ?? [])).toEqual([201, 202]);
    expect(r?.stats && attributeGaps(r.stats).str).toBe(20);
  });

  it("never takes locked nodes or a path through them", async () => {
    const r = await meetRequirements({
      space: space({ locked: new Set([ix(201), ix(301)]) }),
      evaluator: new AttributeEvaluator({ str: 15, dex: 0, int: 0 }),
    });
    // 202 only through 201: out; so arm A
    expect(idsOf(r?.state.allocated ?? [])).toEqual([101, 102]);
  });

  it("ends without nodes when none can be reached", async () => {
    const all = new Set([102, 103, 104, 201, 202, 301].map(ix));
    const r = await meetRequirements({
      space: space({ locked: all }),
      evaluator: new AttributeEvaluator({ str: 30, dex: 0, int: 0 }),
    });
    expect(r?.state).toBe(base);
  });

  it("drops a step that did not shrink the gap and ends", async () => {
    const evaluator = new AttributeEvaluator({ str: 30, dex: 0, int: 0 }, true);
    const r = await meetRequirements({ space: space(), evaluator });
    expect(r?.state).toBe(base);
    expect(r?.evaluations).toBe(2);
    expect(r?.spent).toEqual({ str: 0, dex: 0, int: 0 });
  });

  it("gives the same nodes twice and answers null for an aborted run", async () => {
    const need = { str: 26, dex: 0, int: 8 };
    const a = await meetRequirements({ space: space(), evaluator: new AttributeEvaluator(need) });
    const b = await meetRequirements({ space: space(), evaluator: new AttributeEvaluator(need) });
    expect(idsOf(a?.state.allocated ?? [])).toEqual(idsOf(b?.state.allocated ?? []));
    const controller = new AbortController();
    controller.abort();
    expect(
      await meetRequirements({
        space: space(),
        evaluator: new AttributeEvaluator(need),
        signal: controller.signal,
      }),
    ).toBeNull();
  });

  it("leaves the levelling order complete: every point of the proposal, once", async () => {
    const need = { str: 26, dex: 0, int: 0 };
    const phase = await meetRequirements({ space: space(), evaluator: new AttributeEvaluator(need) });
    const to = allocateNodes(graph, phase?.state ?? base, [ix(400), ix(401)]);
    const order = await orderPoints({
      graph,
      from: base,
      to,
      goal: { kind: "damage", keep: 0.9 },
      evaluator: new AttributeEvaluator(need),
    });
    expect(order.stopReason).toBe("finished");
    const taken = order.passive.flatMap((step) => step.nodes);
    expect(idsOf(taken)).toEqual(idsOf(to.allocated));
    expect(new Set(taken).size).toBe(taken.length);
  });
});

describe("relabelAttributes", () => {
  const added = allocateNodes(graph, base, [ix(201), ix(202), ix(301), ix(101), ix(102)]);
  const statsFor = async (need: Need, state = added, ignore = false) =>
    (await new AttributeEvaluator(need, ignore).evaluate([candidateOfState(state)]))[0] as ReturnType<
      typeof statsOf
    >;
  // the added nodes as a candidate relative to `base`
  function candidateOfState(state: typeof added): Candidate {
    return {
      add: [...state.allocated].sort((a, b) => a - b),
      remove: [],
      attributes: Object.fromEntries(state.attributes),
    };
  }

  it("gives the added attribute nodes the attribute with the largest gap, lowest node id first", async () => {
    const need = { str: 0, dex: 0, int: 25 };
    const r = await relabelAttributes({
      graph,
      base,
      state: added,
      stats: await statsFor(need),
      evaluator: new AttributeEvaluator(need),
    });
    // 102, 201, 202, 301 are attribute nodes; the default choice is strength; Int 10 needs 25: three nodes
    expect(r.chosen).toEqual({ str: 0, dex: 0, int: 3 });
    for (const id of [102, 201, 202]) expect(r.state.attributes.get(ix(id))).toBe("intelligence");
    expect(r.state.attributes.get(ix(301))).toBe("strength");
    expect(attributeGaps(r.stats)).toEqual({ str: 0, dex: 0, int: 0 });
    expect(r.evaluations).toBe(3);
  });

  it("leaves the attribute nodes of the base build alone", async () => {
    const held = allocateNodes(graph, createBuild(0, 30), [ix(201)]);
    const state = allocateNodes(graph, held, [ix(202)]);
    const need = { str: 0, dex: 0, int: 30 };
    const evaluator = new AttributeEvaluator(need);
    const stats = (
      await evaluator.evaluate([{ add: [ix(202)], remove: [], attributes: { [ix(202)]: "strength" } }])
    )[0];
    const r = await relabelAttributes({
      graph,
      base: held,
      state,
      stats: stats as NonNullable<typeof stats>,
      evaluator,
    });
    expect(r.state.attributes.get(ix(201))).toBe(held.attributes.get(ix(201)));
    expect(r.state.attributes.get(ix(202))).toBe("intelligence");
  });

  it("undoes a step that does not shrink the gap and ends", async () => {
    const need = { str: 0, dex: 0, int: 25 };
    const r = await relabelAttributes({
      graph,
      base,
      state: added,
      stats: await statsFor(need, added, true),
      evaluator: new AttributeEvaluator(need, true),
    });
    expect(r.state).toBe(added);
    expect(r.chosen).toEqual({ str: 0, dex: 0, int: 0 });
    expect(r.evaluations).toBe(1);
  });

  it("does nothing when nothing is missing, and skips the nodes it is told to", async () => {
    const met = await statsFor({ str: 5, dex: 0, int: 5 });
    const none = await relabelAttributes({
      graph,
      base,
      state: added,
      stats: met,
      evaluator: new AttributeEvaluator({ str: 5, dex: 0, int: 5 }),
    });
    expect(none.evaluations).toBe(0);
    const need = { str: 0, dex: 0, int: 25 };
    const skipped = await relabelAttributes({
      graph,
      base,
      state: added,
      stats: await statsFor(need),
      evaluator: new AttributeEvaluator(need),
      skip: new Set([ix(102)]),
    });
    expect(skipped.state.attributes.get(ix(102))).toBe("strength");
  });
});

describe("goal with a start tree", () => {
  it("takes the constraints from the start and the score from the build on screen", () => {
    const screen = statsOf({ TotalDPS: 100, Str: 10, ReqStr: 30 });
    const start = statsOf({ TotalDPS: 100, Str: 25, ReqStr: 30 });
    const goal = createGoal({ kind: "damage" }, screen, start);
    // the start's own shortfall of 5 is the floor
    expect(goal.violations(start)).toEqual([]);
    expect(goal.violations({ ...start, Str: 24 })).toEqual(["Str below requirement"]);
    expect(goal.score({ ...start, TotalDPS: 150 })).toBe(1.5);
    // without a start the build on screen sets the floor
    expect(createGoal({ kind: "damage" }, screen).violations({ ...start, Str: 15 })).toEqual([]);
  });
});

describe("rechooseAttributes", () => {
  /** Five attribute nodes the build holds, all Intelligence: Int 35, Str and Dex 10. */
  const held = (): BuildState => {
    let s = allocateNodes(graph, base, [ix(101), ix(102), ix(103), ix(104), ix(201), ix(202)]);
    for (const id of [102, 103, 104, 201, 202]) s = setAttribute(graph, s, ix(id), "intelligence");
    return s;
  };
  /** The whole-tree calculation: 10 of each attribute plus 5 per attribute node of its choice; the requirements are fixed. */
  const calc =
    (need: Need, log: BuildState[] = []) =>
    async (state: BuildState) => {
      log.push(state);
      const have = { strength: 10, dexterity: 10, intelligence: 10 };
      for (const [i, choice] of state.attributes) if (state.allocated.has(i)) have[choice] += 5;
      return statsOf({
        TotalDPS: 100,
        TotalEHP: 100,
        Str: have.strength,
        Dex: have.dexterity,
        Int: have.intelligence,
        ReqStr: need.str,
        ReqDex: need.dex,
        ReqInt: need.int,
        Spirit: 0,
        SpiritUnreserved: null,
      });
    };
  const statsOfState = async (s: BuildState, need: Need) =>
    (await calc(need)(s)) as ReturnType<typeof statsOf>;

  it("closes a gap with one node when the other attribute has a surplus", async () => {
    const need = { str: 15, dex: 0, int: 20 };
    const s = held();
    const out = await rechooseAttributes({
      graph,
      base: s,
      state: s,
      stats: await statsOfState(s, need),
      verify: calc(need),
    });
    expect(out.rechosen).toEqual([{ from: "intelligence", to: "strength", count: 1 }]);
    expect(attributeGaps(out.stats)).toEqual({ str: 0, dex: 0, int: 0 });
    expect(changedChoices(s, out.state)).toEqual([ix(102)]);
    expect(out.state.attributes.get(ix(102))).toBe("strength");
    expect(out.state.allocated).toEqual(s.allocated);
  });

  it("changes several nodes, in node id order, until the gap is closed", async () => {
    const need = { str: 25, dex: 0, int: 20 };
    const s = held();
    const out = await rechooseAttributes({
      graph,
      base: s,
      state: s,
      stats: await statsOfState(s, need),
      verify: calc(need),
    });
    expect(out.rechosen).toEqual([{ from: "intelligence", to: "strength", count: 3 }]);
    expect(idsOf(changedChoices(s, out.state))).toEqual([102, 103, 104]);
    expect(attributeGaps(out.stats)).toEqual({ str: 0, dex: 0, int: 0 });
  });

  it("changes nothing when no attribute has a surplus, and calculates nothing for nodes it cannot use", async () => {
    const need = { str: 15, dex: 0, int: 35 };
    const s = held();
    const log: BuildState[] = [];
    const out = await rechooseAttributes({
      graph,
      base: s,
      state: s,
      stats: await statsOfState(s, need),
      verify: calc(need, log),
    });
    expect(out.state).toBe(s);
    expect(out.rechosen).toEqual([]);
    expect(log.length).toBe(1);
  });

  it("does nothing, without a calculation, when nothing is missing", async () => {
    const need = { str: 5, dex: 0, int: 20 };
    const s = held();
    const log: BuildState[] = [];
    const out = await rechooseAttributes({
      graph,
      base: s,
      state: s,
      stats: await statsOfState(s, need),
      verify: calc(need, log),
    });
    expect(out.state).toBe(s);
    expect(out.evaluations).toBe(0);
    expect(log).toEqual([]);
  });

  it("undoes a step that opens another gap", async () => {
    // Intelligence has a surplus of 3, a node moves 5: Strength would be met, Intelligence would fall 2 short
    const need = { str: 15, dex: 0, int: 32 };
    const s = held();
    const stats = await statsOfState(s, need);
    expect(attributeGaps(stats)).toEqual({ str: 5, dex: 0, int: 0 });
    const out = await rechooseAttributes({ graph, base: s, state: s, stats, verify: calc(need) });
    expect(out.rechosen).toEqual([]);
    expect(out.state).toBe(s);
  });

  it("stops after the most steps it may calculate", async () => {
    const need = { str: 40, dex: 0, int: 0 };
    const s = held();
    const log: BuildState[] = [];
    const out = await rechooseAttributes({
      graph,
      base: s,
      state: s,
      stats: await statsOfState(s, need),
      verify: calc(need, log),
      maxSteps: 2,
    });
    expect(log.length).toBe(3);
    expect(out.rechosen).toEqual([{ from: "intelligence", to: "strength", count: 2 }]);
  });

  it("leaves nodes the base build lacks, nodes it is told to skip and cancelled runs alone", async () => {
    const need = { str: 15, dex: 0, int: 20 };
    const s = held();
    const stats = await statsOfState(s, need);
    const none = createBuild(0, 30);
    const added = await rechooseAttributes({ graph, base: none, state: s, stats, verify: calc(need) });
    expect(added.state).toBe(s);
    const skipped = await rechooseAttributes({
      graph,
      base: s,
      state: s,
      stats,
      verify: calc(need),
      skip: new Set([ix(102)]),
    });
    expect(idsOf(changedChoices(s, skipped.state))).toEqual([103]);
    const log: BuildState[] = [];
    const cancelled = await rechooseAttributes({
      graph,
      base: s,
      state: s,
      stats,
      verify: calc(need, log),
      cancelled: () => true,
    });
    expect(cancelled.state).toBe(s);
    expect(log).toEqual([]);
  });

  it("gives the same result twice, and nothing when the whole-tree calculation fails", async () => {
    const need = { str: 25, dex: 0, int: 20 };
    const s = held();
    const stats = await statsOfState(s, need);
    const a = await rechooseAttributes({ graph, base: s, state: s, stats, verify: calc(need) });
    const b = await rechooseAttributes({ graph, base: s, state: s, stats, verify: calc(need) });
    expect([...a.state.attributes]).toEqual([...b.state.attributes]);
    expect(a.rechosen).toEqual(b.rechosen);
    const failed = await rechooseAttributes({ graph, base: s, state: s, stats, verify: async () => null });
    expect(failed.state).toBe(s);
  });

  it("names what a proposal changed in the nodes the build holds, per pair, in a fixed order", () => {
    const s = held();
    let next = setAttribute(graph, s, ix(103), "strength");
    next = setAttribute(graph, next, ix(102), "strength");
    next = setAttribute(graph, next, ix(201), "dexterity");
    expect(rechosenOf(s, next)).toEqual([
      { from: "intelligence", to: "dexterity", count: 1 },
      { from: "intelligence", to: "strength", count: 2 },
    ]);
    expect(rechosenOf(s, s)).toEqual([]);
  });
});
