import { describe, expect, it } from "vitest";
import { EngineError } from "../engine/client";
import type { Outcome } from "../engine/pool";
import { type NodeChange, type PowerStat, STAT_KEYS, type Stats } from "../engine/protocol";
import { makeArms } from "./fake";
import { type EvaluationPool, PoolEvaluator } from "./pool-evaluator";

const stats = (life: number): Stats =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, k === "Life" ? life : 0])) as unknown as Stats;

class FakePool implements EvaluationPool {
  batches: NodeChange[][] = [];
  attributeOptions: (boolean | undefined)[] = [];
  powerRequests: { stat: PowerStat; nodeIds?: readonly number[] }[] = [];
  next: Promise<Outcome<(Stats | null)[]>> | null = null;
  /** Life = sum of added ids minus sum of removed ids; null when an id is 999. */
  async evaluateMany(candidates: readonly NodeChange[]): Promise<Outcome<(Stats | null)[]>> {
    this.batches.push(candidates.map((c) => ({ ...c, add: [...c.add], remove: [...c.remove] })));
    if (this.next) return this.next;
    return {
      status: "ok",
      value: candidates.map((c) =>
        c.add.includes(999)
          ? null
          : stats(c.add.reduce((a, b) => a + b, 0) - c.remove.reduce((a, b) => a + b, 0)),
      ),
    };
  }
  async powerGroups() {
    return { status: "ok" as const, value: [[101, 102], [7777], [201]] };
  }
  async nodePower(stat: PowerStat, nodeIds?: readonly number[], options?: { attributes?: boolean }) {
    this.attributeOptions.push(options?.attributes);
    this.powerRequests.push(nodeIds ? { stat, nodeIds } : { stat });
    const power: Record<string, number | null> = {};
    for (const id of nodeIds ?? []) power[String(id)] = id === 302 ? null : id / 10;
    power["7"] = 1; // an id that was not asked for is ignored
    return {
      status: "ok" as const,
      value: { base: stats(5), power, attributes: { strength: 1, dexterity: 2, intelligence: 3 } },
    };
  }
}

const graph = makeArms();
const index = (id: number) => graph.indexById.get(id) as number;

describe("PoolEvaluator", () => {
  it("sends node ids, not graph indices, and answers in the order of the candidates", async () => {
    const pool = new FakePool();
    const evaluator = new PoolEvaluator(pool, graph);
    const answers = await evaluator.evaluate([
      { add: [index(101), index(102)], remove: [] },
      { add: [], remove: [index(201)] },
      { add: [index(301)], remove: [index(401)] },
    ]);
    expect(pool.batches).toEqual([
      [
        { add: [101, 102], remove: [] },
        { add: [], remove: [201] },
        { add: [301], remove: [401] },
      ],
    ]);
    expect(answers.map((s) => s?.Life)).toEqual([203, -201, -100]);
  });

  it("names the choice of added attribute nodes: the candidate's own, else the default, else none", async () => {
    const pool = new FakePool();
    // the arms tree has no attribute node: mark nodes 101 and 201 as attribute nodes in a view of the graph
    const marked = {
      nodes: graph.nodes.map((n) => (n.id === 101 || n.id === 201 ? { ...n, attribute: true } : n)),
    };
    const a = index(101);
    const b = index(201);
    await new PoolEvaluator(pool, marked, "dexterity").evaluate([
      { add: [a, b], remove: [], attributes: { [a]: "strength" } },
      { add: [index(102)], remove: [] },
    ]);
    await new PoolEvaluator(pool, marked).evaluate([{ add: [a], remove: [] }]);
    expect(pool.batches[0]).toEqual([
      { add: [101, 201], remove: [], attributes: { "101": "strength", "201": "dexterity" } },
      { add: [102], remove: [] },
    ]);
    expect(pool.batches[1]).toEqual([{ add: [101], remove: [] }]);
  });

  it("passes the engine's refusals on as null", async () => {
    const evaluator = new PoolEvaluator(new FakePool(), graph);
    const answers = await evaluator.evaluate([{ add: [index(101)], remove: [] }]);
    expect(answers[0]?.Life).toBe(101);
    // the fake refuses id 999, which the arms tree does not have: use the pool directly
    const pool = new FakePool();
    pool.next = Promise.resolve({ status: "ok", value: [null, stats(1)] });
    const mixed = await new PoolEvaluator(pool, graph).evaluate([
      { add: [index(101)], remove: [] },
      { add: [index(102)], remove: [] },
    ]);
    expect(mixed).toEqual([null, stats(1)]);
  });

  it("answers an empty batch without asking the pool", async () => {
    const pool = new FakePool();
    expect(await new PoolEvaluator(pool, graph).evaluate([])).toEqual([]);
    expect(pool.batches).toEqual([]);
  });

  it("rejects an index the graph does not have", async () => {
    const evaluator = new PoolEvaluator(new FakePool(), graph);
    await expect(evaluator.evaluate([{ add: [graph.count + 5], remove: [] }])).rejects.toThrow(RangeError);
  });

  it("returns null for everything when the signal is already aborted, and does not ask the pool", async () => {
    const pool = new FakePool();
    const controller = new AbortController();
    controller.abort();
    const answers = await new PoolEvaluator(pool, graph).evaluate(
      [{ add: [index(101)], remove: [] }],
      controller.signal,
    );
    expect(answers).toEqual([null]);
    expect(pool.batches).toEqual([]);
  });

  it("returns at once when the signal aborts while the pool works", async () => {
    const pool = new FakePool();
    pool.next = new Promise(() => {}); // never answers
    const controller = new AbortController();
    const running = new PoolEvaluator(pool, graph).evaluate(
      [
        { add: [index(101)], remove: [] },
        { add: [index(102)], remove: [] },
      ],
      controller.signal,
    );
    controller.abort();
    expect(await running).toEqual([null, null]);
  });

  it("fails when the build changed while the batch ran", async () => {
    const pool = new FakePool();
    pool.next = Promise.resolve({ status: "superseded" });
    await expect(
      new PoolEvaluator(pool, graph).evaluate([{ add: [index(101)], remove: [] }]),
    ).rejects.toThrow(EngineError);
  });

  it("passes a failure of the pool on", async () => {
    const pool = new FakePool();
    pool.next = Promise.reject(new EngineError("boom"));
    await expect(
      new PoolEvaluator(pool, graph).evaluate([{ add: [index(101)], remove: [] }]),
    ).rejects.toThrow("boom");
  });

  it("maps node power back to graph indices and leaves out ids it did not ask for and numbers PoB2 did not give", async () => {
    const pool = new FakePool();
    const evaluator = new PoolEvaluator(pool, graph);
    const r = await evaluator.nodePower("TotalDPS", [index(101), index(302), index(202)]);
    expect(pool.powerRequests).toEqual([{ stat: "TotalDPS", nodeIds: [101, 302, 202] }]);
    expect(r?.base.Life).toBe(5);
    expect(r?.attributes).toEqual({ strength: 1, dexterity: 2, intelligence: 3 });
    expect([...(r?.power ?? [])].sort((a, b) => a[0] - b[0])).toEqual(
      [
        [index(101), 10.1],
        [index(202), 20.2],
      ].sort((a, b) => (a[0] as number) - (b[0] as number)),
    );
    await evaluator.nodePower("TotalDPS", [index(101)], undefined, { attributes: false });
    expect(pool.attributeOptions).toEqual([undefined, false]);
    const controller = new AbortController();
    controller.abort();
    expect(await evaluator.nodePower("TotalDPS", [index(101)], controller.signal)).toBeNull();
  });

  it("maps the groups of equal effect to graph indices and leaves out ids the graph does not have", async () => {
    const groups = await new PoolEvaluator(new FakePool(), graph).powerGroups();
    expect(groups).toEqual([[index(101), index(102)], [index(201)]]);
    const controller = new AbortController();
    controller.abort();
    expect(await new PoolEvaluator(new FakePool(), graph).powerGroups(controller.signal)).toBeNull();
  });
});
