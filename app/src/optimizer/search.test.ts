import { describe, expect, it } from "vitest";
import { allocateNodes, createBuild, invariantProblems, points } from "../tree/build";
import { FakeEvaluator, type FakeModel, indexOf, makeArms } from "./fake";
import { isValid, type SearchSpace } from "./moves";
import { optimise, type SearchOptions } from "./search";

const graph = makeArms();
const ix = (id: number) => indexOf(graph, id);
const ids = (nodes: Iterable<number>) =>
  [...nodes].map((i) => graph.nodes[i]?.id as number).sort((a, b) => a - b);

/** Budget of 4 passive points on top of the base build (601 602 fixed, 701 702 loose). */
const base = allocateNodes(graph, createBuild(0, 10), [601, 602, 701, 702].map(ix));
const fixed = new Set([ix(601), ix(602)]);

// A and B pay only together (+100); alone they give nothing. C, D, E pay a little each.
const synergyModel: FakeModel = {
  damage: { 102: 0, 202: 0, 302: 10, 402: 8, 502: 6, 602: -5, 702: -3 },
  synergy: [{ ids: [102, 202], bonus: 100 }],
};

function run(model: FakeModel, extra: Partial<SearchOptions> = {}, seed = 1) {
  const evaluator = new FakeEvaluator(graph, base, model);
  let t = 0;
  const result = optimise(graph, base, {
    evaluator,
    goal: { kind: "damage" },
    seed,
    clock: () => t++,
    timeLimitMs: 1e9,
    fixed,
    limits: { passive: 8 },
    ...extra,
  });
  return { evaluator, result };
}

function checkValid(state: Parameters<typeof isValid>[1], extra: Partial<SearchSpace> = {}) {
  const space: SearchSpace = {
    graph,
    base,
    fixed,
    locked: new Set(),
    redistributable: 0,
    limits: { passive: 8 },
    ...extra,
  };
  expect(invariantProblems(graph, state)).toEqual([]);
  expect(isValid(space, state)).toBe(true);
  expect(points(graph, state).passive.used).toBeLessThanOrEqual(8);
  for (const f of fixed) expect(state.allocated.has(f)).toBe(true);
}

describe("greedy baseline", () => {
  it("takes the best gain per point first and ignores branches that give nothing alone", async () => {
    const { result } = run(synergyModel);
    const r = await result;
    // 4 free points: C (10) and D (8); A and B alone are worth nothing.
    expect(ids(r.baselineState.allocated)).toEqual([301, 302, 401, 402, 601, 602, 701, 702]);
    expect(r.baselineScore).toBeCloseTo(110 / 92);
  });
});

describe("local search", () => {
  it("finds the pair that only pays together, which greedy misses", async () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { result } = run(synergyModel, {}, seed);
      const r = await result;
      expect(r.baselineScore).toBeCloseTo(110 / 92);
      expect(r.score).toBeCloseTo(192 / 92);
      expect(ids(r.state.allocated)).toEqual([101, 102, 201, 202, 601, 602, 701, 702]);
      expect(r.stats.TotalDPS).toBe(192);
      expect(r.baselineStats.TotalDPS).toBe(110);
      expect(ids(r.taken.flatMap((b) => b.nodes))).toEqual([101, 102, 201, 202]);
      expect(r.dropped).toEqual([]);
      checkValid(r.state);
    }
  });

  it("moves loose base points only when allowed", async () => {
    const closed = await run(synergyModel, { limits: { passive: 4 } }).result;
    expect(ids(closed.state.allocated)).toEqual([601, 602, 701, 702]);
    const open = await run(synergyModel, { limits: { passive: 4 }, redistributable: 2 }).result;
    // 702 is worth -3: dropping the loose arm frees two points, then the best two points are C (+10).
    expect(ids(open.state.allocated)).toEqual([301, 302, 601, 602]);
    checkValid(open.state, { redistributable: 2, limits: { passive: 4 } });
  });

  it("is never worse than the greedy baseline, with or without synergy", async () => {
    const plain: FakeModel = { damage: { 102: 5, 202: 7, 302: 10, 402: 8, 502: 6 } };
    const r = await run(plain).result;
    expect(r.score).toBeGreaterThanOrEqual(r.baselineScore);
    checkValid(r.state);
  });

  it("keeps fixed nodes even when they are harmful, and never takes locked ones", async () => {
    const harmful: FakeModel = { damage: { 602: -50, 302: 10, 102: 3 } };
    const r = await run(harmful, { locked: new Set([ix(301)]), redistributable: 10 }).result;
    expect(r.state.allocated.has(ix(602))).toBe(true);
    expect(r.state.allocated.has(ix(301))).toBe(false);
    expect(r.state.allocated.has(ix(302))).toBe(false);
  });
});

describe("repeatability", () => {
  it("same seed and evaluator give the same result and the same evaluation count", async () => {
    const a = await run(synergyModel, {}, 7).result;
    const b = await run(synergyModel, {}, 7).result;
    expect(ids(a.state.allocated)).toEqual(ids(b.state.allocated));
    expect(a.evaluations).toBe(b.evaluations);
    expect(a.seed).toBe(7);
  });

  it("does not touch Math.random or Date.now", async () => {
    const random = Math.random;
    const now = Date.now;
    Math.random = () => {
      throw new Error("Math.random used");
    };
    Date.now = () => {
      throw new Error("Date.now used");
    };
    try {
      await run(synergyModel).result;
    } finally {
      Math.random = random;
      Date.now = now;
    }
  });

  it("sends each round as one batch", async () => {
    const { evaluator, result } = run(synergyModel);
    const r = await result;
    expect(evaluator.calls[0]).toBe(1);
    expect(evaluator.calls.reduce((a, b) => a + b, 0)).toBe(r.evaluations);
    expect(evaluator.calls.some((n) => n > 1)).toBe(true);
    expect(evaluator.calls.length).toBeLessThan(r.evaluations);
  });
});

describe("stopping", () => {
  it("returns the best so far when cancelled", async () => {
    const controller = new AbortController();
    const evaluator = new FakeEvaluator(graph, base, synergyModel, (call) => {
      if (call === 3) controller.abort();
    });
    const r = await optimise(graph, base, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => 0,
      fixed,
      limits: { passive: 8 },
      signal: controller.signal,
    });
    expect(r.stopReason).toBe("aborted");
    expect(r.score).toBeGreaterThanOrEqual(r.baselineScore);
    checkValid(r.state);
    expect(evaluator.calls).toHaveLength(3);
  });

  it("stops at the time limit with a result", async () => {
    let t = 0;
    const evaluator = new FakeEvaluator(graph, base, synergyModel, () => {
      t += 10;
    });
    const r = await optimise(graph, base, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t,
      timeLimitMs: 25,
      fixed,
      limits: { passive: 8 },
    });
    expect(r.stopReason).toBe("timeout");
    checkValid(r.state);
  });

  it("stops at the evaluation budget", async () => {
    const r = await run(synergyModel, { maxEvaluations: 5 }).result;
    expect(r.stopReason).toBe("budget");
    expect(r.evaluations).toBeLessThan(5 + 100);
  });

  it("reports progress with a growing evaluation count", async () => {
    const seen: number[] = [];
    let last: number | null = null;
    await run(synergyModel, {
      onProgress: (p) => {
        seen.push(p.evaluations);
        last = p.bestScore;
      },
    }).result;
    expect(seen.length).toBeGreaterThan(3);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(last).toBeCloseTo(192 / 92);
  });

  it("ends by itself after patience runs out", async () => {
    const r = await run(synergyModel, { patience: 2 }).result;
    expect(r.stopReason).toBe("finished");
  });
});

describe("evaluator trouble and constraints", () => {
  it("ignores candidates the engine cannot evaluate", async () => {
    const model: FakeModel = { damage: { 302: 10, 402: 8 }, failing: new Set([302]) };
    const r = await run(model).result;
    expect(r.state.allocated.has(ix(302))).toBe(false);
    expect(r.state.allocated.has(ix(402))).toBe(true);
  });

  it("throws when the base build cannot be evaluated", async () => {
    const model: FakeModel = { damage: {}, failing: new Set([601]) };
    await expect(run(model).result).rejects.toThrow(/base build/);
  });

  it("drops candidates that break a hard constraint", async () => {
    // C pays most but costs 60 Str; the build needs 80.
    const model: FakeModel = { damage: { 302: 50, 402: 8 }, strength: { 302: -60 } };
    const r = await run(model, { goal: { kind: "damage", requirements: { Str: 80, Dex: 0, Int: 0 } } })
      .result;
    expect(r.state.allocated.has(ix(302))).toBe(false);
    expect(r.state.allocated.has(ix(402))).toBe(true);
  });
});

describe("budget", () => {
  it("sends chunks of at most chunkSize candidates", async () => {
    const { evaluator, result } = run(synergyModel, { chunkSize: 4 });
    await result;
    expect(Math.max(...evaluator.calls)).toBeLessThanOrEqual(4);
  });

  it("evaluates at most batchSize candidates per round", async () => {
    const { evaluator, result } = run(synergyModel, { batchSize: 6, chunkSize: 100 });
    await result;
    expect(Math.max(...evaluator.calls)).toBeLessThanOrEqual(6);
  });

  it("never goes over maxEvaluations", async () => {
    const { result } = run(synergyModel, { maxEvaluations: 7, chunkSize: 4 });
    const r = await result;
    expect(r.evaluations).toBeLessThanOrEqual(7);
    expect(r.stopReason).toBe("budget");
  });

  it("tries the key node with the best prior first", async () => {
    const seen: number[][] = [];
    const inner = new FakeEvaluator(graph, base, synergyModel);
    const evaluator = {
      evaluate: (candidates: Parameters<FakeEvaluator["evaluate"]>[0]) => {
        seen.push(candidates.flatMap((c) => ids(c.add)));
        return inner.evaluate(candidates);
      },
    };
    await optimise(graph, base, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => 0,
      fixed,
      limits: { passive: 8 },
      batchSize: 1,
      patience: 0,
      prior: new Map([[ix(502), 9]]),
    });
    expect(seen[1]).toEqual([501, 502]);
  });

  it("does not take a branch longer than maxTakeCost", async () => {
    const model: FakeModel = { damage: { 803: 1000 } };
    const far = await run(model, { limits: { passive: 20 }, maxTakeCost: 2 }).result;
    expect(far.state.allocated.has(ix(803))).toBe(false);
    const near = await run(model, { limits: { passive: 20 }, maxTakeCost: 3 }).result;
    expect(near.state.allocated.has(ix(803))).toBe(true);
  });
});
