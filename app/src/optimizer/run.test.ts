import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import type { NodePowerResult, Outcome } from "../engine/pool";
import type { NodeChange, PowerStat, Stats } from "../engine/protocol";
import { allocateNodes, type BuildState, createBuild, points, setAttribute } from "../tree/build";
import { buildGraph } from "../tree/model";
import { indexOf, statsOf } from "./fake";
import type { EvaluationPool } from "./pool-evaluator";
import { createOptimiserRun, type RunOptions, type RunState, wholeTreeKey } from "./run";

// Class start 1. Arm 1: attribute node 101, notable 102. Arm 2: attribute node 201, notable 202. A long chain 301..315
// ends in the notable 316, 16 points away: beyond what the prior is asked for.
const chain = Array.from({ length: 15 }, (_, k) => 301 + k);
const graph = buildGraph(
  makeTree({
    nodes: [
      { id: 1, start: [0], name: "START" },
      { id: 101, attribute: true },
      { id: 102, kind: "notable" },
      { id: 201, attribute: true },
      { id: 202, kind: "notable" },
      ...chain.map((id) => ({ id })),
      { id: 316, kind: "notable" },
    ],
    edges: [
      [1, 101],
      [101, 102],
      [1, 201],
      [201, 202],
      [1, 301],
      ...chain.slice(1).map((id, k): [number, number] => [chain[k] as number, id]),
      [315, 316],
    ],
  }),
);
const index = (id: number) => indexOf(graph, id);

// A wide tree for the budget tests: forty notables hang on the start, so a search has many trees to try.
const wideIds = Array.from({ length: 40 }, (_, k) => 501 + k);
const wide = buildGraph(
  makeTree({
    nodes: [{ id: 1, start: [0], name: "START" }, ...wideIds.map((id) => ({ id, kind: "notable" as const }))],
    edges: wideIds.map((id): [number, number] => [1, id]),
  }),
);
const base = createBuild(0, 10);

type Attributes = NodePowerResult["attributes"];

class FakePool implements EvaluationPool {
  size = 3;
  powerRequests: { stat: PowerStat; nodeIds: readonly number[] | undefined }[] = [];
  batches: NodeChange[][] = [];
  /** Base figures per stat of the power answers. */
  baseOf: Partial<Stats> = { CombinedDPS: 100, TotalDPS: 100, TotalEHP: 100 };
  attributes: Attributes = { strength: 1, dexterity: 1, intelligence: 1 };
  /** Called before each answer of evaluateMany (the n-th call, from 1); may return a replacement outcome. */
  onEvaluate?: (call: number) => Promise<Outcome<(Stats | null)[]>> | undefined;
  /** Defence falls by the damage gain of a candidate. */
  ehpFollowsLoss = false;
  /** Strength the skill needs; Strength is 10 plus 5 for each attribute node chosen as strength. 0: no requirement. */
  needStr = 0;
  /** The same for Intelligence. */
  needInt = 0;
  /** When set, nodePower waits for it. */
  gate: Promise<void> | null = null;
  /** When set, only these node ids add damage; every other node adds nothing. */
  valued: ReadonlySet<number> | null = null;

  async evaluateMany(candidates: readonly NodeChange[]): Promise<Outcome<(Stats | null)[]>> {
    this.batches.push(candidates.map((c) => ({ ...c })));
    const replaced = this.onEvaluate?.(this.batches.length);
    if (replaced) return replaced;
    return {
      status: "ok",
      value: candidates.map((c) => {
        const worth = (id: number): number => (this.valued === null || this.valued.has(id) ? id : 0);
        const gain =
          c.add.reduce((a, b) => a + worth(b), 0) / 10 - c.remove.reduce((a, b) => a + worth(b), 0) / 10;
        return statsOf({
          CombinedDPS: this.baseOf.CombinedDPS ? 100 + gain : 0,
          TotalDPS: 100 + gain,
          TotalEHP: this.ehpFollowsLoss ? 100 - Math.max(0, gain) : 100,
          Str: 10 + 5 * Object.values(c.attributes ?? {}).filter((a) => a === "strength").length,
          ReqStr: this.needStr,
          Int: 10 + 5 * Object.values(c.attributes ?? {}).filter((a) => a === "intelligence").length,
          ReqInt: this.needInt,
        });
      }),
    };
  }

  async nodePower(stat: PowerStat, nodeIds?: readonly number[]): Promise<Outcome<NodePowerResult>> {
    this.powerRequests.push({ stat, nodeIds });
    if (this.gate) await this.gate;
    const power: Record<string, number | null> = {};
    for (const id of nodeIds ?? []) power[String(id)] = id / 100;
    return {
      status: "ok",
      value: { base: statsOf(this.baseOf), power, attributes: this.attributes },
    };
  }

  async powerGroups(): Promise<Outcome<number[][]>> {
    return { status: "ok", value: [] };
  }
}

let useGraph = graph;
function setup(pool = new FakePool(), time = { now: 0, step: 1 }) {
  const run = createOptimiserRun({ pool, graph: useGraph, clock: () => (time.now += time.step) });
  const seen: RunState[] = [];
  run.state.subscribe((s) => seen.push(s));
  return { pool, run, seen };
}

const options = { goal: "damage" as const, maxEvaluations: 200 };

describe("optimiser run", () => {
  it("asks the prior only for key nodes that are near", async () => {
    const { pool, run } = setup();
    await run.start(base, options);
    expect(pool.powerRequests[0]).toEqual({ stat: "CombinedDPS", nodeIds: [102, 202] });
  });

  it("chooses the attribute with the largest power and hands it to the search", async () => {
    const pool = new FakePool();
    pool.attributes = { strength: 1, dexterity: 5, intelligence: 3 };
    const { run } = setup(pool);
    await run.start(base, options);
    const added = pool.batches.flat().filter((c) => c.attributes);
    expect(added.length).toBeGreaterThan(0);
    for (const c of added)
      for (const choice of Object.values(c.attributes ?? {})) expect(choice).toBe("dexterity");
  });

  it("falls back to the class default when no attribute has power above zero", async () => {
    for (const attributes of [
      { strength: null, dexterity: null, intelligence: null },
      { strength: 0, dexterity: -2, intelligence: null },
      null,
    ] as Attributes[]) {
      const pool = new FakePool();
      pool.attributes = attributes;
      const { run } = setup(pool);
      await run.start(base, options);
      const added = pool.batches.flat().filter((c) => c.attributes);
      expect(added.length).toBeGreaterThan(0);
      for (const c of added)
        for (const choice of Object.values(c.attributes ?? {})) expect(choice).toBe("strength");
    }
  });

  it("asks again with TotalDPS when the base figure of CombinedDPS is null or zero", async () => {
    for (const combined of [null, 0]) {
      const pool = new FakePool();
      pool.baseOf = { CombinedDPS: combined, TotalDPS: 100, TotalEHP: 100 };
      const { run, seen } = setup(pool);
      await run.start(base, options);
      expect(pool.powerRequests.map((r) => r.stat)).toEqual(["CombinedDPS", "TotalDPS"]);
      const last = seen[seen.length - 1];
      expect(last?.kind).toBe("done");
      // the goal follows TotalDPS: the figure rose, so the result gained
      if (last?.kind === "done") expect(last.result.score).toBeGreaterThan(1);
    }
  });

  it("keeps the key of the run it was given, and takes the larger figure's key when it is not given", async () => {
    const larger = new FakePool();
    larger.baseOf = { CombinedDPS: 0, TotalDPS: 100, TotalEHP: 100 };
    await setup(larger).run.start(base, options);
    expect(larger.powerRequests.map((r) => r.stat)).toEqual(["CombinedDPS", "TotalDPS"]);
    // a later round starts from another tree and keeps the key of the first one
    const kept = new FakePool();
    kept.baseOf = { CombinedDPS: 0, TotalDPS: 100, TotalEHP: 100 };
    await setup(kept).run.start(base, { ...options, damageKey: "CombinedDPS" });
    expect(kept.powerRequests.map((r) => r.stat)).toEqual(["CombinedDPS"]);
  });

  it("asks for both figures when the goal is balanced, and for defence alone when it is defence", async () => {
    const both = setup();
    await both.run.start(base, { ...options, goal: "balanced" });
    expect(both.pool.powerRequests.map((r) => r.stat)).toEqual(["CombinedDPS", "TotalEHP"]);
    const defence = setup();
    await defence.run.start(base, { ...options, goal: "defence" });
    expect(defence.pool.powerRequests.map((r) => r.stat)).toEqual(["TotalEHP"]);
  });

  it("walks through preparing, searching and done, with growing counts", async () => {
    const { run, seen } = setup();
    await run.start(base, options);
    const kinds = seen.map((s) => s.kind);
    expect(kinds[0]).toBe("idle");
    // preparing: first without a count, then with the nodes valued of how many, growing to the total
    const preparing = seen.filter((s) => s.kind === "preparing");
    expect(preparing.length).toBeGreaterThan(2);
    expect(preparing[0]).toEqual({ kind: "preparing" });
    const counted = preparing.slice(1).flatMap((s) => (s.kind === "preparing" ? [s] : []));
    expect(counted[0]).toMatchObject({ done: 0 });
    expect(counted.every((s) => s.total === counted[0]?.total)).toBe(true);
    const valued = counted.map((s) => s.done ?? 0);
    expect([...valued].sort((a, b) => a - b)).toEqual(valued);
    expect(valued[valued.length - 1]).toBe(counted[0]?.total);
    const rest = kinds.filter((k) => k !== "preparing");
    expect(kinds[1]).toBe("preparing");
    expect(rest.slice(1, -1).every((k) => k === "searching")).toBe(true);
    expect(rest[rest.length - 1]).toBe("done");
    const counts = seen.flatMap((s) => (s.kind === "searching" ? [s.evaluations] : []));
    expect(counts.length).toBeGreaterThan(1);
    expect(counts[0]).toBe(0);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
  });

  it("writes progress at most every 100 ms of the clock, plus the last one", async () => {
    const { run, seen } = setup(new FakePool(), { now: 0, step: 0 });
    await run.start(base, options);
    expect(seen.filter((s) => s.kind === "searching")).toHaveLength(2);
  });

  it("keeps the tree within the limits it is given", async () => {
    const net = (pool: FakePool) =>
      Math.max(...pool.batches.flat().map((c) => c.add.length - c.remove.length));
    const unlimited = setup();
    await unlimited.run.start(base, options);
    expect(net(unlimited.pool)).toBeGreaterThan(2);

    const limited = setup();
    await limited.run.start(base, { ...options, limits: { passive: points(graph, base).passive.used + 2 } });
    expect(net(limited.pool)).toBeLessThanOrEqual(2);
  });

  it("ends with a result at least as good as the base build", async () => {
    const { run, seen } = setup();
    await run.start(base, options);
    const last = seen[seen.length - 1];
    expect(last?.kind).toBe("done");
    if (last?.kind !== "done") return;
    expect(last.result.score).toBeGreaterThanOrEqual(1);
    expect(last.result.stats.TotalDPS as number).toBeGreaterThan(100);
    expect(last.result.state.allocated.size).toBeGreaterThan(0);
  });

  it("can be cancelled while preparing", async () => {
    const pool = new FakePool();
    pool.gate = new Promise(() => {});
    const { run, seen } = setup(pool);
    const done = run.start(base, options);
    expect(seen[seen.length - 1]?.kind).toBe("preparing");
    run.cancel();
    await done;
    expect(seen[seen.length - 1]).toEqual({ kind: "stopped", reason: "cancelled" });
    expect(pool.batches).toEqual([]);
  });

  it("can be cancelled while searching, and shows no result", async () => {
    const pool = new FakePool();
    let release!: () => void;
    pool.onEvaluate = (call) =>
      call === 2 ? new Promise<Outcome<(Stats | null)[]>>(() => {}).finally(release) : undefined;
    const { run, seen } = setup(pool);
    const done = run.start(base, options);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen[seen.length - 1]?.kind).toBe("searching");
    run.cancel();
    await done;
    expect(seen[seen.length - 1]).toEqual({ kind: "stopped", reason: "cancelled" });
    expect(seen.some((s) => s.kind === "done")).toBe(false);
    // a second cancel changes nothing
    const length = seen.length;
    run.cancel();
    expect(seen).toHaveLength(length);
  });

  it("finishes early with the best result so far", async () => {
    const pool = new FakePool();
    pool.onEvaluate = (call) => (call === 2 ? new Promise<Outcome<(Stats | null)[]>>(() => {}) : undefined);
    const { run, seen } = setup(pool);
    const done = run.start(base, options);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen[seen.length - 1]?.kind).toBe("searching");
    run.finish();
    await done;
    const last = seen[seen.length - 1];
    expect(last?.kind).toBe("done");
    if (last?.kind === "done") {
      expect(last.result.stopReason).toBe("aborted");
      expect(last.result.score).toBeGreaterThanOrEqual(1);
    }
    // nothing to finish any more
    const length = seen.length;
    run.finish();
    expect(seen).toHaveLength(length);
  });

  it("ends as stopped when finish comes before the base build is calculated", async () => {
    const pool = new FakePool();
    pool.onEvaluate = () => new Promise<Outcome<(Stats | null)[]>>(() => {});
    const { run, seen } = setup(pool);
    const done = run.start(base, options);
    await new Promise((resolve) => setTimeout(resolve, 20));
    run.finish();
    await done;
    expect(seen[seen.length - 1]).toEqual({ kind: "stopped", reason: "cancelled" });
  });

  it("cancels when finish is asked while preparing", async () => {
    const pool = new FakePool();
    pool.gate = new Promise(() => {});
    const { run, seen } = setup(pool);
    const done = run.start(base, options);
    run.finish();
    await done;
    expect(seen[seen.length - 1]).toEqual({ kind: "stopped", reason: "cancelled" });
    expect(seen.some((s) => s.kind === "done")).toBe(false);
  });

  it("stops when the build changed", async () => {
    const pool = new FakePool();
    pool.onEvaluate = (call) => (call === 2 ? Promise.resolve({ status: "superseded" }) : undefined);
    const { run, seen } = setup(pool);
    await run.start(base, options);
    expect(seen[seen.length - 1]).toEqual({ kind: "stopped", reason: "build-changed" });
  });

  it("reports any other failure with its message", async () => {
    const pool = new FakePool();
    pool.onEvaluate = () => Promise.reject(new Error("boom"));
    const { run, seen } = setup(pool);
    await run.start(base, options);
    expect(seen[seen.length - 1]).toEqual({ kind: "error", message: "boom" });
  });

  it("cancels a running search when a second one starts", async () => {
    const pool = new FakePool();
    pool.gate = new Promise(() => {});
    const { run, seen } = setup(pool);
    const first = run.start(base, options);
    pool.gate = null;
    const second = run.start(base, options);
    await Promise.all([first, second]);
    expect(seen[seen.length - 1]?.kind).toBe("done");
    expect(seen.filter((s) => s.kind === "done")).toHaveLength(1);
    expect(pool.powerRequests).toHaveLength(2);
  });

  it("keeps the nodes that outside nodes hang on", async () => {
    const pool = new FakePool();
    const { run } = setup(pool);
    // 102 is a weapon-set node: not in the state, never taken; it hangs on 101
    const held = allocateNodes(graph, base, [index(101)]);
    await run.start(held, { ...options, redistributable: 5, locked: new Set([index(102)]) });
    expect(pool.batches.flat().length).toBeGreaterThan(1);
    expect(pool.batches.flat().some((c) => c.remove.includes(101))).toBe(false);
    // without the outside node the same node may be moved
    const free = new FakePool();
    await setup(free).run.start(held, { ...options, redistributable: 5 });
    expect(free.batches.flat().some((c) => c.remove.includes(101))).toBe(true);
  });

  it("ignores a fixed node that the build state does not hold, and still finds the better tree", async () => {
    // 316 is a node the engine holds for free or in a weapon set: fixed by the caller, not in the state
    const outside = new FakePool();
    const { run, seen } = setup(outside);
    await run.start(base, { ...options, fixed: new Set([index(316)]), locked: new Set([index(316)]) });
    expect(outside.batches.flat().length).toBeGreaterThan(1);
    const last = seen[seen.length - 1];
    expect(last?.kind).toBe("done");
    if (last?.kind !== "done") return;
    expect(last.result.stats.TotalDPS as number).toBeGreaterThan(100);
    expect(last.result.state.allocated.size).toBeGreaterThan(0);
    // a fixed node the state does hold still stays
    const held = allocateNodes(graph, base, [index(101)]);
    const keep = new FakePool();
    await setup(keep).run.start(held, {
      ...options,
      redistributable: 5,
      fixed: new Set([index(101), index(316)]),
    });
    expect(keep.batches.flat().length).toBeGreaterThan(1);
    expect(keep.batches.flat().some((c) => c.remove.includes(101))).toBe(false);
  });

  describe("weapon-set nodes do not conduct", () => {
    // Start 1; 100 an ordinary node of the build; 200 a weapon-set node of the build next to 100; 500 a valuable notable
    // next to 200. With `viaStart` a second way to 500 leads over the ordinary node 400 from the start.
    const wall = (viaStart: boolean) => {
      const g = buildGraph(
        makeTree({
          nodes: [
            { id: 1, start: [0], name: "START" },
            { id: 100 },
            { id: 200 },
            { id: 500, kind: "notable" },
            ...(viaStart ? [{ id: 400 }] : []),
          ],
          edges: [
            [1, 100],
            [100, 200],
            [200, 500],
            ...(viaStart
              ? ([
                  [1, 400],
                  [400, 500],
                ] as [number, number][])
              : []),
          ],
        }),
      );
      const at = (id: number) => indexOf(g, id);
      const held = allocateNodes(g, createBuild(0, 10), [at(100), at(200)]);
      return { g, at, held };
    };
    const runOn = async (viaStart: boolean) => {
      const { g, at, held } = wall(viaStart);
      const pool = new FakePool();
      const run = createOptimiserRun({
        pool,
        graph: g,
        clock: (
          (t) => () =>
            (t += 1)
        )(0),
      });
      await run.start(held, {
        ...options,
        redistributable: 0,
        locked: new Set([at(200)]),
        lockedGroups: [new Set([at(200)])],
        fixed: new Set([at(200)]),
      });
      const end = run.state.value;
      if (end.kind !== "done") throw new Error(`run ended as ${end.kind}`);
      return { pool, end, at };
    };

    it("never builds on a weapon-set node", async () => {
      const { pool, end, at } = await runOn(false);
      expect(pool.batches.flat().some((c) => c.add.includes(500))).toBe(false);
      expect(end.result.state.allocated.has(at(500))).toBe(false);
      // candidates name node ids; the weapon-set node and the node it hangs on stay in the result
      expect(end.result.state.allocated.has(at(200))).toBe(true);
      expect(end.result.state.allocated.has(at(100))).toBe(true);
    });

    it("builds on the node when an ordinary path reaches it", async () => {
      const { pool, end, at } = await runOn(true);
      expect(pool.batches.flat().some((c) => c.add.includes(500) && c.add.includes(400))).toBe(true);
      expect(pool.batches.flat().every((c) => !c.remove.includes(200))).toBe(true);
      expect(end.result.state.allocated.has(at(500))).toBe(true);
      expect(end.result.state.allocated.has(at(200))).toBe(true);
    });
  });

  describe("on a slow device", () => {
    // 30 arms of a small node and a notable: the prior has 30 nodes to ask for.
    const arms = Array.from({ length: 30 }, (_, k) => k + 1);
    const slowGraph = buildGraph(
      makeTree({
        nodes: [
          { id: 1, start: [0], name: "START" },
          ...arms.flatMap((k) => [{ id: 1000 + k }, { id: 2000 + k, kind: "notable" as const }]),
        ],
        edges: arms.flatMap((k): [number, number][] => [
          [1, 1000 + k],
          [1000 + k, 2000 + k],
        ]),
      }),
    );

    class SlowPool extends FakePool {
      constructor(
        private readonly time: { now: number },
        private readonly evaluationMs: number,
        private readonly nodeMs: number,
      ) {
        super();
      }
      override async evaluateMany(candidates: readonly NodeChange[]) {
        this.time.now += this.evaluationMs * candidates.length;
        return super.evaluateMany(candidates);
      }
      override async nodePower(stat: PowerStat, nodeIds?: readonly number[]) {
        this.time.now += this.nodeMs * (nodeIds?.length ?? 0);
        return super.nodePower(stat, nodeIds);
      }
    }

    it("hands over the proposal at most 3 s after the limit, the prior included", async () => {
      // a phone: 70 ms per candidate, 1.2 s per node of the prior (two figures for the balanced goal)
      const time = { now: 0 };
      const pool = new SlowPool(time, 70, 1200);
      const run = createOptimiserRun({ pool, graph: slowGraph, clock: () => time.now });
      await run.start(createBuild(0, 10), { goal: "balanced", timeLimitMs: 30_000, meetRequirements: true });
      const end = run.state.value;
      expect(end.kind).toBe("done");
      expect(time.now).toBeLessThanOrEqual(33_000);
      // the prior stopped when its share was used: not every node was asked for
      const asked = new Set(pool.powerRequests.flatMap((r) => r.nodeIds ?? []));
      expect(asked.size).toBeLessThan(30);
      expect(asked.size).toBeGreaterThan(0);
    });

    it("asks every node of the prior when the device is fast", async () => {
      const time = { now: 0 };
      const pool = new SlowPool(time, 1, 1);
      const run = createOptimiserRun({ pool, graph: slowGraph, clock: () => time.now });
      await run.start(createBuild(0, 10), { goal: "balanced", timeLimitMs: 30_000, maxEvaluations: 100 });
      expect(new Set(pool.powerRequests.flatMap((r) => r.nodeIds ?? [])).size).toBe(30);
    });
  });

  it("keeps a node that grants a skill: the engine's candidate numbers keep the skill after its node is gone", async () => {
    const g = buildGraph(
      makeTree({
        nodes: [
          { id: 1, start: [0], name: "START" },
          { id: 101, stats: ["Grants Skill: <underline>{Summon Infernal Hound}"] },
          { id: 201 },
          { id: 202, kind: "notable" },
        ],
        edges: [
          [1, 101],
          [1, 201],
          [201, 202],
        ],
      }),
    );
    const held = allocateNodes(g, createBuild(0, 10), [indexOf(g, 101)]);
    const pool = new FakePool();
    await createOptimiserRun({
      pool,
      graph: g,
      clock: (
        (t) => () =>
          (t += 1)
      )(0),
    }).start(held, {
      ...options,
      redistributable: 5,
    });
    expect(pool.batches.flat().length).toBeGreaterThan(1);
    expect(pool.batches.flat().some((c) => c.remove.includes(101))).toBe(false);
  });

  it("passes keep on to the goal: a gain that costs too much defence is not taken", async () => {
    const free = new FakePool();
    free.ehpFollowsLoss = true;
    const without = setup(free);
    await without.run.start(base, options);
    const doneFree = without.seen[without.seen.length - 1];
    const kept = new FakePool();
    kept.ehpFollowsLoss = true;
    const withKeep = setup(kept);
    await withKeep.run.start(base, { ...options, keep: 0.9 });
    const doneKept = withKeep.seen[withKeep.seen.length - 1];
    if (doneFree?.kind !== "done" || doneKept?.kind !== "done") throw new Error("a run did not finish");
    expect(doneFree.result.state.allocated.size).toBeGreaterThan(0);
    // every added id is worth a gain of at least 10: defence falls below 90
    expect(doneKept.result.state.allocated.size).toBe(0);
  });

  describe("requirements by choosing attributes", () => {
    const pool = (needInt: number) => {
      const p = new FakePool();
      p.attributes = { strength: 0, dexterity: 0, intelligence: 0 };
      p.needInt = needInt;
      return p;
    };
    const finished = (seen: RunState[]) => {
      const last = seen[seen.length - 1];
      if (last?.kind !== "done") throw new Error(`run ended as ${last?.kind}`);
      return last.result;
    };
    const zero = { str: 0, dex: 0, int: 0 };

    it("gives the attribute nodes the search adds the needed choice, with no phase and no extra node", async () => {
      const plainPool = pool(20);
      const plain = setup(plainPool);
      await plain.run.start(base, options);
      const withPool = pool(20);
      const { run, seen } = setup(withPool);
      await run.start(base, { ...options, meetRequirements: true });
      const result = finished(seen);
      expect(result.requirements).toEqual({ chosen: { str: 0, dex: 0, int: 2 }, missing: zero });
      // the same nodes as without the option, only their choices differ
      expect([...result.state.allocated].sort()).toEqual([...finished(plain.seen).state.allocated].sort());
      expect(result.state.attributes.get(index(101))).toBe("intelligence");
      expect(result.state.attributes.get(index(201))).toBe("intelligence");
      expect(result.stats.Int).toBe(20);
      expect(result.baseStats.Int).toBe(10);
    });

    it("leaves the choices of attribute nodes the build already holds alone", async () => {
      const held = allocateNodes(graph, base, [index(101)]);
      const { run, seen } = setup(pool(20));
      await run.start(held, { ...options, meetRequirements: true });
      const result = finished(seen);
      expect(result.state.attributes.get(index(101))).toBe(held.attributes.get(index(101)));
      expect(result.state.attributes.get(index(201))).toBe("intelligence");
    });

    it("falls back to the phase when the attribute nodes of the proposal are not enough, and says what is missing", async () => {
      const fake = pool(40);
      const { run, seen } = setup(fake);
      await run.start(base, { ...options, meetRequirements: true });
      const result = finished(seen);
      // the tree holds two attribute nodes: 20 of the 30 needed
      expect(result.requirements?.missing).toEqual({ str: 0, dex: 0, int: 20 });
      expect(result.requirements?.chosen.int).toBe(2);
    });

    it("fills the points the fallback search leaves free, as the first search does", async () => {
      // four attribute nodes on the start, and three arms of a small node and a notable; only two notables add damage.
      // Intelligence is short: the attribute nodes go in first (the fallback), the search takes the two notables, and the
      // third notable, which adds nothing, takes the last two points only when the fallback search fills
      const attrs = [601, 602, 603, 604];
      const arms = [701, 702, 703];
      const world = buildGraph(
        makeTree({
          nodes: [
            { id: 1, start: [0], name: "START" },
            ...attrs.map((id) => ({ id, attribute: true })),
            ...arms.flatMap((id) => [{ id }, { id: id + 100, kind: "notable" as const }]),
          ],
          edges: [
            ...attrs.map((id): [number, number] => [1, id]),
            ...arms.flatMap((id): [number, number][] => [
              [1, id],
              [id, id + 100],
            ]),
          ],
        }),
      );
      const fake = pool(40);
      fake.valued = new Set([801, 802]);
      useGraph = world;
      try {
        const { run, seen } = setup(fake);
        await run.start(createBuild(0, 20), {
          goal: "damage",
          meetRequirements: true,
          limits: { passive: 10 },
          budget: {
            evaluations: 100,
            priorNodes: 100,
            fallbackEvaluations: 50,
            secondEvaluations: 0,
            cleanupEvaluations: 0,
            fillEvaluations: 100,
            safetyMs: 600_000,
          },
        });
        const result = finished(seen);
        const ids = [...result.state.allocated].map((i) => world.nodes[i]?.id).sort();
        // the fallback's result: every attribute node, both notables with damage, and the third arm
        expect(ids).toEqual([601, 602, 603, 604, 701, 702, 703, 801, 802, 803]);
        expect(points(world, result.state).passive.used).toBe(10);
      } finally {
        useGraph = graph;
      }
    });

    it("reports zeros when nothing is missing, and nothing without the option", async () => {
      const on = setup(pool(5));
      await on.run.start(base, { ...options, meetRequirements: true });
      expect(finished(on.seen).requirements).toEqual({ chosen: zero, missing: zero });
      const off = setup(pool(20));
      await off.run.start(base, options);
      expect(finished(off.seen).requirements).toBeUndefined();
    });

    it("works on the build without the weapon-set nodes and puts them back into the result", async () => {
      // 301 is a weapon-set node: a wall, in the build, never touched by the search or the relabelling
      const given = allocateNodes(graph, base, [index(301)]);
      const fake = pool(20);
      const { run, seen } = setup(fake);
      await run.start(given, {
        ...options,
        meetRequirements: true,
        locked: new Set([index(301)]),
        lockedGroups: [new Set([index(301)])],
      });
      const result = finished(seen);
      expect(result.state.allocated.has(index(301))).toBe(true);
      expect(result.baselineState.allocated.has(index(301))).toBe(true);
      expect(result.state.attributes.get(index(101))).toBe("intelligence");
      expect(result.requirements).toEqual({ chosen: { str: 0, dex: 0, int: 2 }, missing: zero });
      for (const c of fake.batches.flat()) {
        expect(c.add).not.toContain(301);
        expect(c.remove).not.toContain(301);
      }
    });

    it("gives the same result twice", async () => {
      const a = setup(pool(20));
      await a.run.start(base, { ...options, meetRequirements: true });
      const b = setup(pool(20));
      await b.run.start(base, { ...options, meetRequirements: true });
      expect([...finished(a.seen).state.attributes]).toEqual([...finished(b.seen).state.attributes]);
    });
  });
});

describe("several proposals from one search", () => {
  /** More nodes pay more damage and cost defence, so the floors give different trees. */
  function trading(): FakePool {
    const pool = new FakePool();
    pool.evaluateMany = async (candidates) => {
      pool.batches.push(candidates.map((c) => ({ ...c })));
      return {
        status: "ok",
        value: candidates.map((c) => {
          const gain = c.add.reduce((a, b) => a + b, 0) / 10 - c.remove.reduce((a, b) => a + b, 0) / 10;
          return statsOf({
            CombinedDPS: 100 + gain,
            TotalDPS: 100 + gain,
            TotalEHP: 100 - 4 * (c.add.length - c.remove.length),
          });
        }),
      };
    };
    return pool;
  }

  async function runWith(pool: FakePool, over: Partial<RunOptions> = {}) {
    const { run, seen } = setup(pool);
    await run.start(base, { ...options, goal: "damage", candidates: true, ...over });
    const end = seen[seen.length - 1];
    if (end?.kind !== "done") throw new Error(`ended as ${end?.kind}`);
    return end.result;
  }

  const damage = (c: { stats: Stats }) => c.stats.TotalDPS as number;

  it("shows as balanced exactly what the search without proposals gives", async () => {
    const single = await runWith(trading(), { candidates: false, keep: 0.9, maxEvaluations: 400 });
    const several = await runWith(trading(), { maxEvaluations: 400 });
    expect(several.state.allocated).toEqual(single.state.allocated);
    expect(several.stats).toEqual(single.stats);
    const balanced = several.candidates?.find((c) => c.kind === "balanced");
    expect(balanced?.state.allocated).toEqual(single.state.allocated);
  });

  it("takes the bold proposal from the neighbours the search saw, when no time is left for a second search", async () => {
    const result = await runWith(trading(), { maxEvaluations: 400, timeLimitMs: 8000 });
    const list = result.candidates ?? [];
    const balanced = list.find((c) => c.kind === "balanced");
    const bold = list.find((c) => c.kind === "bold");
    expect(bold).toBeDefined();
    expect(damage(bold as never)).toBeGreaterThan(damage(balanced as never));
    // it keeps its floor of defence, and the balanced one keeps its own
    expect((bold?.stats.TotalEHP as number) / 100).toBeGreaterThanOrEqual(0.75 - 1e-9);
    expect((balanced?.stats.TotalEHP as number) / 100).toBeGreaterThanOrEqual(0.9 - 1e-9);
  });

  it("runs a second search only with time left, from the balanced tree, and never loses against the neighbours", async () => {
    const tight = trading();
    const none = await runWith(tight, { maxEvaluations: 400, timeLimitMs: 8000 });
    const roomy = trading();
    const more = await runWith(roomy, { maxEvaluations: 400, timeLimitMs: 600_000 });
    // the second search asks for more
    expect(roomy.batches.length).toBeGreaterThan(tight.batches.length);
    const boldNone = none.candidates?.find((c) => c.kind === "bold");
    const boldMore = more.candidates?.find((c) => c.kind === "bold");
    expect(damage(boldMore as never)).toBeGreaterThanOrEqual(damage(boldNone as never));
    // the balanced proposal is the same either way
    expect(more.state.allocated).toEqual(none.state.allocated);
  });

  it("lists a bold proposal only when it beats the balanced one, and a safe one only when it differs", async () => {
    const list = (await runWith(trading(), { maxEvaluations: 400 })).candidates ?? [];
    const balanced = list.find((c) => c.kind === "balanced");
    for (const c of list) {
      if (c.kind === "bold") expect(damage(c)).toBeGreaterThan(damage(balanced as never));
      if (c.kind === "safe") expect(c.state.allocated).not.toEqual(balanced?.state.allocated);
    }
    expect(new Set(list.map((c) => c.kind)).size).toBe(list.length);
    const same = await runWith(new FakePool(), { maxEvaluations: 200 });
    expect(same.candidates?.map((c) => c.kind)).toEqual(["balanced"]);
    expect(same.state.allocated).toEqual(same.candidates?.[0]?.state.allocated);
    const both = await runWith(new FakePool(), { goal: "balanced", maxEvaluations: 200 });
    expect(both.candidates).toBeUndefined();
  });

  it("proposes the unchanged build when no tree keeps the loosest floor", async () => {
    const pool = new FakePool();
    // every added node costs half of the defence: no tree keeps 75 %
    pool.evaluateMany = async (candidates) => ({
      status: "ok",
      value: candidates.map((c) =>
        statsOf({
          CombinedDPS: 100 + c.add.length,
          TotalDPS: 100 + c.add.length,
          TotalEHP: 100 - 50 * (c.add.length - c.remove.length),
        }),
      ),
    });
    const result = await runWith(pool, { maxEvaluations: 300 });
    expect(result.candidates).toEqual([]);
    expect(result.state.allocated).toEqual(base.allocated);
    expect(result.stats).toEqual(result.baseStats);
  });

  it("is today's single search when candidates are not asked for", async () => {
    const result = await runWith(new FakePool(), { candidates: false, maxEvaluations: 200 });
    expect(result.candidates).toBeUndefined();
  });

  describe("with a budget", () => {
    beforeAll(() => {
      useGraph = wide;
    });
    afterAll(() => {
      useGraph = graph;
    });
    const budget = {
      evaluations: 60,
      priorNodes: 100,
      fallbackEvaluations: 20,
      secondEvaluations: 20,
      safetyMs: 600_000,
    };
    const finished = (seen: RunState[]) => {
      const last = seen[seen.length - 1];
      if (last?.kind !== "done") throw new Error(`ended as ${last?.kind}`);
      return last.result;
    };
    const shape = (r: ReturnType<typeof finished>) => ({
      nodes: [...r.state.allocated].sort((a, b) => a - b),
      score: r.score,
      evaluations: r.evaluations,
      candidates: r.candidates?.map((c) => [c.kind, [...c.state.allocated].sort((a, b) => a - b)]),
    });
    const free = createBuild(0, 12);

    it("gives the same result for any chunk size, that is for any number of helpers", async () => {
      const results = [];
      for (const size of [2, 4, 12]) {
        const pool = new FakePool();
        pool.size = size; // chunks of 8, 18 and 66
        const { run, seen } = setup(pool);
        await run.start(free, { goal: "damage", candidates: true, budget });
        results.push(shape(finished(seen)));
      }
      expect(results[0]?.evaluations).toBeGreaterThan(8);
      expect(results[1]).toEqual(results[0]);
      expect(results[2]).toEqual(results[0]);
    });

    it("gives the same result however fast the clock runs (the prior's part size follows the time)", async () => {
      const results = [];
      for (const step of [0.001, 1, 5000]) {
        const { run, seen } = setup(new FakePool(), { now: 0, step });
        await run.start(free, { goal: "damage", candidates: true, budget });
        results.push(shape(finished(seen)));
      }
      expect(results[1]).toEqual(results[0]);
      expect(results[2]).toEqual(results[0]);
    });

    it("asks for no more nodes than priorNodes, nearest first", async () => {
      const pool = new FakePool();
      const { run } = setup(pool);
      await run.start(free, { goal: "damage", budget: { ...budget, priorNodes: 1 } });
      expect(pool.powerRequests[0]?.nodeIds).toEqual([501]);
    });

    it("tries no more trees than the budget allows, and says nothing about stopping early", async () => {
      const { run, seen } = setup();
      await run.start(free, { goal: "damage", candidates: true, budget: { ...budget, evaluations: 10 } });
      const r = finished(seen);
      expect(r.evaluations).toBeLessThanOrEqual(10 + budget.secondEvaluations + 8);
      expect(r.stoppedEarly).toBeUndefined();
    });

    it("ends like a finish when the safety net trips, and says so", async () => {
      const pool = new FakePool();
      let open: () => void = () => {};
      pool.gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const { run, seen } = setup(pool);
      const ended = run.start(free, { goal: "damage", budget: { ...budget, safetyMs: 10 } });
      await new Promise((resolve) => setTimeout(resolve, 40));
      open();
      await ended;
      const r = finished(seen);
      expect(r.stoppedEarly).toBe(true);
    });

    describe("the safety net counts silence", () => {
      afterEach(() => vi.useRealTimers());

      /** Every engine call takes 30 ms of timer time, so a whole run lasts far longer than the safety net. */
      class SlowPool extends FakePool {
        override async evaluateMany(candidates: readonly NodeChange[]) {
          await new Promise((resolve) => setTimeout(resolve, 30));
          return super.evaluateMany(candidates);
        }
      }
      const runSlow = async (safetyMs: number) => {
        vi.useFakeTimers();
        const { run, seen } = setup(new SlowPool());
        const started = Date.now();
        const ended = run.start(free, { goal: "damage", candidates: true, budget: { ...budget, safetyMs } });
        await vi.runAllTimersAsync();
        await ended;
        return { result: finished(seen), took: Date.now() - started };
      };

      it("does not stop a run that lasts longer than safetyMs but keeps working, and gives the result of a huge one", async () => {
        const huge = await runSlow(10_000_000);
        expect(huge.took).toBeGreaterThan(200);
        const short = await runSlow(100);
        expect(short.took).toBe(huge.took);
        expect(short.result.stoppedEarly).toBeUndefined();
        expect(shape(short.result)).toEqual(shape(huge.result));
      });

      it("stops a run whose engine answers nothing for safetyMs", async () => {
        vi.useFakeTimers();
        const pool = new FakePool();
        let open: () => void = () => {};
        pool.gate = new Promise<void>((resolve) => {
          open = resolve;
        });
        const { run, seen } = setup(pool);
        const ended = run.start(free, { goal: "damage", budget: { ...budget, safetyMs: 1000 } });
        await vi.advanceTimersByTimeAsync(900);
        expect(seen[seen.length - 1]?.kind).toBe("preparing");
        await vi.advanceTimersByTimeAsync(200);
        open();
        await vi.runAllTimersAsync();
        await ended;
        expect(finished(seen).stoppedEarly).toBe(true);
      });

      it("does not count the time the page is hidden", async () => {
        vi.useFakeTimers();
        let visible = true;
        const listeners = new Set<() => void>();
        const visibility = {
          visible: () => visible,
          subscribe(l: () => void) {
            listeners.add(l);
            return () => listeners.delete(l);
          },
        };
        const set = (v: boolean) => {
          visible = v;
          for (const l of listeners) l();
        };
        const pool = new FakePool();
        let open: () => void = () => {};
        pool.gate = new Promise<void>((resolve) => {
          open = resolve;
        });
        const run = createOptimiserRun({ pool, graph: useGraph, clock: () => 0, visibility });
        const seen: RunState[] = [];
        run.state.subscribe((s) => seen.push(s));
        const ended = run.start(free, { goal: "damage", budget: { ...budget, safetyMs: 1000 } });
        await vi.advanceTimersByTimeAsync(600);
        set(false);
        await vi.advanceTimersByTimeAsync(3_600_000);
        set(true);
        await vi.advanceTimersByTimeAsync(300);
        expect(seen[seen.length - 1]?.kind).toBe("preparing");
        await vi.advanceTimersByTimeAsync(200);
        open();
        await vi.runAllTimersAsync();
        await ended;
        expect(finished(seen).stoppedEarly).toBe(true);
      });
    });
  });
});

describe("whole-tree table of one run", () => {
  /** The build holds the attribute nodes 101 and 201 as Intelligence; the skill needs 20 Strength, so the pass has work. */
  const held = (() => {
    let s = allocateNodes(graph, base, [index(101), index(201)]);
    for (const id of [101, 201]) s = setAttribute(graph, s, index(id), "intelligence");
    return s;
  })();

  /** More nodes pay more damage and cost defence (as in "several proposals"), and the figures show the attribute gap. */
  function pool(): FakePool {
    const p = new FakePool();
    p.needStr = 20;
    p.evaluateMany = async (candidates) => {
      p.batches.push(candidates.map((c) => ({ ...c })));
      return {
        status: "ok",
        value: candidates.map((c) => {
          const gain = c.add.reduce((a, b) => a + b, 0) / 10 - c.remove.reduce((a, b) => a + b, 0) / 10;
          return statsOf({
            CombinedDPS: 100 + gain,
            TotalDPS: 100 + gain,
            TotalEHP: 100 - 4 * (c.add.length - c.remove.length),
            Str: 10,
            ReqStr: 20,
          });
        }),
      };
    };
    return p;
  }

  /** The whole-tree calculation: 10 of each attribute plus 5 per attribute node of its choice; the skill needs 20 Strength. */
  const calculate = (state: BuildState): Stats => {
    const have = { strength: 10, dexterity: 10, intelligence: 10 };
    for (const [i, choice] of state.attributes) if (state.allocated.has(i)) have[choice] += 5;
    return statsOf({
      CombinedDPS: 100 + [...state.allocated].length,
      TotalDPS: 100 + [...state.allocated].length,
      TotalEHP: 100,
      Str: have.strength,
      Dex: have.dexterity,
      Int: have.intelligence,
      ReqStr: 20,
      ReqDex: 0,
      ReqInt: 0,
    });
  };

  const clock = () => {
    let t = 0;
    return () => (t += 1);
  };
  const call = { goal: "damage" as const, maxEvaluations: 400, candidates: true, meetRequirements: true };

  /** A runner whose whole-tree calculation records the key of every tree it is asked for. */
  function runner(answer: (state: BuildState) => Stats | null = calculate) {
    const asked: string[] = [];
    const run = createOptimiserRun({
      pool: pool(),
      graph,
      clock: clock(),
      verify: async (s) => {
        asked.push(wholeTreeKey(s));
        return answer(s);
      },
    });
    return { run, asked };
  }
  const done = (run: { state: { value: RunState } }) => {
    const end = run.state.value;
    if (end.kind !== "done") throw new Error(`ended as ${end.kind}`);
    return end;
  };

  it("calculates each distinct tree once, though the passes over the proposals ask for it again", async () => {
    const { run, asked } = runner();
    await run.start(held, call);
    const end = done(run);
    // the pass over the first result takes three trees; the passes over the two proposals meet the same ones again
    expect(asked.length).toBe(3);
    expect(new Set(asked).size).toBe(asked.length);
    // the answers are the whole-tree calculation of each tree, as without a table: every proposal holds the re-chosen
    // choices and the numbers that calculation gives for its tree
    const list = end.result.candidates ?? [];
    expect(list.length).toBeGreaterThan(1);
    for (const c of list) {
      expect(c.state.attributes.get(index(101))).toBe("strength");
      expect(c.state.attributes.get(index(201))).toBe("strength");
      expect(c.stats).toEqual(calculate(c.state));
    }
    expect(end.result.stats).toEqual(calculate(end.result.state));
  });

  it("names the pass and counts the calculations really asked of the engine", async () => {
    const { run, asked } = runner();
    const seen: number[] = [];
    run.state.subscribe((s) => {
      if (s.kind === "searching" && s.rechoose) seen.push(s.rechoose.calculations);
    });
    await run.start(held, call);
    expect(asked.length).toBe(3);
    // the first pass counts 0 (its start), 1, 2, 3; the passes over the proposals answer from the table and stay at 3
    expect(seen.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(Math.max(...seen)).toBe(3);
    expect(seen.length).toBeGreaterThan(4);
    // the field is gone once the passes have ended
    expect(done(run).kind).toBe("done");
    for (const s of [run.state.value]) expect("rechoose" in s).toBe(false);
  });

  it("counts every request in `wholeTree` and the repeats in `trees` of the part", async () => {
    const { run } = runner();
    await run.start(held, call);
    const parts = done(run).profile?.parts;
    expect(parts?.firstRechoose).toMatchObject({ wholeTree: 3, trees: 0 });
    expect(parts?.treatRechoose).toMatchObject({ wholeTree: 6, trees: 6 });
  });

  it("keeps the table for one run only", async () => {
    const { run, asked } = runner();
    await run.start(held, call);
    expect(asked.length).toBe(3);
    await run.start(held, call);
    // the second run asks for the trees of the first again
    expect(asked.length).toBe(6);
    expect(asked.slice(3)).toEqual(asked.slice(0, 3));
  });

  it("does not remember a missing answer", async () => {
    const { run, asked } = runner(() => null);
    await run.start(held, call);
    // each pass asks for its first tree again and gets nothing; with a remembered answer the later passes would not ask
    expect(asked.length).toBeGreaterThan(1);
    expect(new Set(asked).size).toBeLessThan(asked.length);
    const parts = Object.entries(done(run).profile?.parts ?? {}).filter(([name]) =>
      name.endsWith("Rechoose"),
    );
    expect(parts.length).toBeGreaterThan(0);
    // none of the requests was served from the table
    expect(parts.every(([, part]) => part.trees === 0)).toBe(true);
  });
});
