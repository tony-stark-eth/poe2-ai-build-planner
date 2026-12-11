import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { allocateNodes, createBuild, invariantProblems, points, setAscendancy } from "../tree/build";
import { buildGraph } from "../tree/model";
import { FakeEvaluator, type FakeModel, indexOf, makeArms } from "./fake";
import { isValid, type SearchSpace } from "./moves";
import { optimise, type SearchOptions } from "./search";
import type { Candidate } from "./types";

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

describe("known base stats and a start tree", () => {
  it("does not evaluate the base build again when its stats are given", async () => {
    const evaluator = new FakeEvaluator(graph, base, synergyModel);
    const baseStats = evaluator.statsFor(
      new Set(base.allocated.size ? [...base.allocated].map((i) => graph.nodes[i]?.id as number) : []),
    );
    const asked: Candidate[] = [];
    const spy = {
      evaluate: (c: readonly Candidate[]) => {
        asked.push(...c);
        return evaluator.evaluate(c);
      },
    };
    const r = await optimise(graph, base, {
      evaluator: spy,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => 0,
      fixed,
      limits: { passive: 8 },
      baseStats: baseStats as NonNullable<typeof baseStats>,
    });
    expect(asked.some((c) => c.add.length === 0 && c.remove.length === 0)).toBe(false);
    expect(r.baseStats).toBe(baseStats);
    expect(r.score).toBeGreaterThan(1);
  });

  it("starts from the given tree and never ends below it", async () => {
    const start = allocateNodes(graph, base, [ix(302)]);
    const evaluator = new FakeEvaluator(graph, base, synergyModel);
    const startStats = evaluator.statsFor(
      new Set([...start.allocated].map((i) => graph.nodes[i]?.id as number)),
    );
    const r = await optimise(graph, base, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => 0,
      fixed,
      limits: { passive: 8 },
      start: { state: start, stats: startStats as NonNullable<typeof startStats> },
      maxEvaluations: 40,
    });
    // 302 is worth +10: the greedy result starts there and keeps it
    expect(r.baselineState.allocated.has(ix(302))).toBe(true);
    expect(r.baselineScore).toBeGreaterThanOrEqual(110 / 92 - 1e-9);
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

describe("restarts", () => {
  it("keeps trying after a restart the engine cannot evaluate, and counts only searched restarts against patience", async () => {
    // A and D cannot be evaluated; once the search has seen that, a restart must avoid them instead of ending the run.
    const model: FakeModel = { damage: { 302: 10, 502: 6, 602: -5, 702: -3 }, failing: new Set([102, 402]) };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const none = run(model, { patience: 0 }, seed);
      await none.result;
      const one = run(model, { patience: 1 }, seed);
      await one.result;
      // one restart that was searched costs its start and at least one round of the local search
      expect(one.evaluator.calls.length - none.evaluator.calls.length).toBeGreaterThanOrEqual(2);
    }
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

describe("greedy phase on an empty tree", () => {
  const ARMS = 30;
  // Class start 1; every arm has a small node 100k+1 and a notable 100k+2 (cost 2), all worth the same.
  const wide = buildGraph(
    makeTree({
      nodes: [
        { id: 1, start: [0], name: "START" },
        ...Array.from({ length: ARMS }, (_, k) => [
          { id: 100 * (k + 1) + 1 },
          { id: 100 * (k + 1) + 2, kind: "notable" as const },
        ]).flat(),
      ],
      edges: Array.from({ length: ARMS }, (_, k): [number, number][] => [
        [1, 100 * (k + 1) + 1],
        [100 * (k + 1) + 1, 100 * (k + 1) + 2],
      ]).flat(),
    }),
  );
  const empty = createBuild(0, 10);
  const model: FakeModel = {
    damage: Object.fromEntries(Array.from({ length: ARMS }, (_, k) => [100 * (k + 1) + 2, 5])),
  };
  const prior = new Map(
    Array.from({ length: ARMS }, (_, k) => [indexOf(wide, 100 * (k + 1) + 2), 1] as [number, number]),
  );

  async function search(extra: Partial<SearchOptions>) {
    const evaluator = new FakeEvaluator(wide, empty, model);
    let greedyEvaluations = 0;
    let t = 0;
    const result = await optimise(wide, empty, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t++,
      timeLimitMs: 1e9,
      limits: { passive: 10 },
      prior,
      onProgress: (p) => {
        if (p.phase === "baseline") greedyEvaluations = p.evaluations;
      },
      ...extra,
    });
    return { result, greedyEvaluations };
  }

  it("stays within its share of the budget and still spends every point that gains", async () => {
    const { result, greedyEvaluations } = await search({ maxEvaluations: 400 });
    expect(greedyEvaluations).toBeLessThanOrEqual(200);
    // the greedy result is a prefix of the end result
    expect(result.baselineState.allocated.size).toBeGreaterThan(0);
    for (const i of result.baselineState.allocated) expect(result.state.allocated.has(i)).toBe(true);
    expect(result.state.allocated.size).toBe(10);
    expect(result.stats.TotalDPS).toBe(100 + 5 * 5);
  });

  it("uses far fewer evaluations than a greedy phase that evaluates a full batch for every pick", async () => {
    const fresh = await search({});
    const old = await search({ greedyBatchSize: 48, greedyShare: 1 });
    // measured with these arms: 1 + 30 + 4 * 12 = 79 against 1 + 30 + 29 + 28 + 27 + 26 = 141 evaluations
    expect(old.greedyEvaluations).toBeGreaterThanOrEqual(135);
    expect(fresh.greedyEvaluations).toBeLessThanOrEqual(80);
    expect(fresh.result.state.allocated.size).toBe(10);
  });

  it("ends the greedy phase at its share of the time limit with the injected clock", async () => {
    let t = 0;
    const evaluator = new FakeEvaluator(wide, empty, model, () => {
      t += 10;
    });
    let greedyEvaluations = 0;
    await optimise(wide, empty, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t,
      timeLimitMs: 100,
      limits: { passive: 10 },
      prior,
      onProgress: (p) => {
        if (p.phase === "baseline") greedyEvaluations = p.evaluations;
      },
    });
    // every call advances the clock by 10: the share of 50 ms ends the greedy phase after a few rounds
    expect(greedyEvaluations).toBeLessThan(1 + 30 + 12 * 4);
  });

  it("gives the same result twice", async () => {
    const a = await search({ maxEvaluations: 300 });
    const b = await search({ maxEvaluations: 300 });
    expect([...a.result.state.allocated].sort()).toEqual([...b.result.state.allocated].sort());
    expect(a.result.evaluations).toBe(b.result.evaluations);
  });
});

describe("attribute choice of new nodes", () => {
  // Class start 1; arm k (1..4): attribute node 100k+1, notable 100k+2.
  const attrGraph = buildGraph(
    makeTree({
      nodes: [
        { id: 1, start: [0], name: "START" },
        ...[1, 2, 3, 4].flatMap((k) => [
          { id: 100 * k + 1, attribute: true },
          { id: 100 * k + 2, kind: "notable" as const },
        ]),
      ],
      edges: [1, 2, 3, 4].flatMap((k): [number, number][] => [
        [1, 100 * k + 1],
        [100 * k + 1, 100 * k + 2],
      ]),
    }),
  );
  const empty = createBuild(0, 10);

  it("sends the option's choice with every added attribute node and keeps it in the result", async () => {
    const inner = new FakeEvaluator(attrGraph, empty, { damage: { 102: 10, 202: 8, 302: 6, 402: 4 } });
    const seen: Candidate[] = [];
    const evaluator = {
      evaluate: (candidates: readonly Candidate[]) => {
        seen.push(...candidates);
        return inner.evaluate(candidates);
      },
    };
    const r = await optimise(attrGraph, empty, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => 0,
      limits: { passive: 4 },
      attribute: "intelligence",
    });
    const attributeNodes = new Set([101, 201, 301, 401].map((id) => indexOf(attrGraph, id)));
    const added = seen.filter((c) => c.add.some((i) => attributeNodes.has(i)));
    expect(added.length).toBeGreaterThan(0);
    for (const c of added) {
      for (const i of c.add.filter((n) => attributeNodes.has(n)))
        expect(c.attributes?.[i]).toBe("intelligence");
    }
    expect(r.state.allocated.size).toBe(4);
    for (const i of r.state.allocated) {
      if (attributeNodes.has(i)) expect(r.state.attributes.get(i)).toBe("intelligence");
    }
  });
});

describe("clean-up at the end", () => {
  /** A search that ends at once on its budget, from a given tree: only the clean-up works on it. */
  async function cleanFrom(
    model: FakeModel,
    extra: readonly number[],
    options: Partial<SearchOptions> = {},
    startBase = base,
  ) {
    const evaluator = new FakeEvaluator(graph, startBase, model);
    const state = allocateNodes(graph, startBase, extra.map(ix));
    const stats = evaluator.statsFor(new Set(ids(state.allocated))) as NonNullable<
      ReturnType<FakeEvaluator["statsFor"]>
    >;
    let t = 0;
    const result = await optimise(graph, startBase, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t++,
      ignoreClock: true,
      maxEvaluations: 1,
      fixed,
      limits: { passive: 8 },
      start: { state, stats },
      cleanupEvaluations: 300,
      ...options,
    });
    return { result, evaluator };
  }

  it("takes out a tip that adds nothing, with the node that only led to it, and gives the points to the best take", async () => {
    // 301 and 302 were a path to a notable that stopped paying; 102 (with 101) pays.
    const model: FakeModel = { damage: { 101: 0, 102: 10, 302: 0, 602: -5, 702: -3 } };
    const { result } = await cleanFrom(model, [301, 302]);
    expect(ids(result.state.allocated)).toEqual([101, 102, 601, 602, 701, 702]);
    expect(result.cleanup?.dropped).toBe(2);
    expect(result.cleanup?.respent).toBe(2);
    expect(result.stats.TotalDPS).toBe(102);
    checkValid(result.state);
  });

  it("counts an equal score as not falling, and keeps a node the score needs", async () => {
    const worthless: FakeModel = { damage: { 302: 0, 602: -5, 702: -3 } };
    const gone = (await cleanFrom(worthless, [301, 302])).result;
    expect(ids(gone.state.allocated)).toEqual([601, 602, 701, 702]);
    // freed points find no gain: they stay free
    expect(gone.cleanup).toMatchObject({ dropped: 2, respent: 0 });
    const paying: FakeModel = { damage: { 302: 1, 602: -5, 702: -3 } };
    const kept = (await cleanFrom(paying, [301, 302])).result;
    expect(ids(kept.state.allocated)).toEqual([301, 302, 601, 602, 701, 702]);
    expect(kept.cleanup).toMatchObject({ dropped: 0, respent: 0 });
  });

  it("never takes out a fixed node or a point of the build it may not move", async () => {
    const model: FakeModel = { damage: { 602: 0, 702: 0 } };
    const r = (await cleanFrom(model, [])).result;
    // 602 is fixed, 702 belongs to the build and no points may move
    expect(ids(r.state.allocated)).toEqual([601, 602, 701, 702]);
    const open = (await cleanFrom(model, [], { redistributable: 2 })).result;
    expect(ids(open.state.allocated)).toEqual([601, 602]);
  });

  it("counts the points of the origin, not of the tree it starts from, as the player's", async () => {
    // the search starts from base + 301 302 (what an earlier round added); the player's build is the plain base
    const start = allocateNodes(graph, base, [301, 302].map(ix));
    const model: FakeModel = { damage: { 302: 0, 602: -5, 702: -3 } };
    const evaluator = new FakeEvaluator(graph, start, model);
    const stats = evaluator.statsFor(new Set(ids(start.allocated))) as NonNullable<
      ReturnType<FakeEvaluator["statsFor"]>
    >;
    let t = 0;
    const r = await optimise(graph, start, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t++,
      ignoreClock: true,
      maxEvaluations: 1,
      fixed,
      limits: { passive: 8 },
      origin: base,
      baseStats: stats,
      cleanupEvaluations: 300,
    });
    // 301 and 302 are not the player's points, so they may go although nothing may be redistributed
    expect(ids(r.state.allocated)).toEqual([601, 602, 701, 702]);
    // without the origin the same search may not touch them (they count as the build's own)
    const without = await optimise(graph, start, {
      evaluator: new FakeEvaluator(graph, start, model),
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t++,
      ignoreClock: true,
      maxEvaluations: 1,
      fixed,
      limits: { passive: 8 },
      cleanupEvaluations: 300,
    });
    expect(ids(without.state.allocated)).toEqual([301, 302, 601, 602, 701, 702]);
  });

  it("stays within its own trees, adds them to the count and leaves the stop reason alone", async () => {
    const model: FakeModel = { damage: { 101: 0, 102: 10, 302: 0, 602: -5, 702: -3 } };
    const small = (await cleanFrom(model, [301, 302], { cleanupEvaluations: 3 })).result;
    expect(small.cleanup?.evaluations).toBeLessThanOrEqual(3);
    const full = (await cleanFrom(model, [301, 302])).result;
    expect(full.stopReason).toBe("budget");
    expect(full.evaluations).toBeGreaterThan(1 + (full.cleanup?.evaluations ?? 0) - 1);
    const none = (await cleanFrom(model, [301, 302], { cleanupEvaluations: 0 })).result;
    expect(none.cleanup).toBeUndefined();
    expect(ids(none.state.allocated)).toEqual([301, 302, 601, 602, 701, 702]);
  });

  it("gives the same tree every time and does not run after a stop by the signal", async () => {
    const model: FakeModel = { damage: { 101: 0, 102: 10, 302: 0, 602: -5, 702: -3 } };
    const a = (await cleanFrom(model, [301, 302])).result;
    const b = (await cleanFrom(model, [301, 302])).result;
    expect(ids(b.state.allocated)).toEqual(ids(a.state.allocated));
    expect(b.cleanup).toEqual(a.cleanup);
    const stop = new AbortController();
    stop.abort();
    const aborted = await cleanFrom(model, [301, 302], { signal: stop.signal }).catch(() => null);
    // an aborted run has no use for a clean-up: either it ends without one or it throws before the base is calculated
    expect(aborted === null || aborted.result.cleanup === undefined).toBe(true);
  });
});

describe("filling free points", () => {
  /** Ends at once on its budget from the base build: only the filling works. */
  async function fillFrom(model: FakeModel, extra: Partial<SearchOptions> = {}, limit = 8) {
    const evaluator = new FakeEvaluator(graph, base, model);
    let t = 0;
    return optimise(graph, base, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t++,
      ignoreClock: true,
      maxEvaluations: 1,
      fixed,
      limits: { passive: limit },
      fillEvaluations: 200,
      ...extra,
    });
  }

  it("gives free points to the take that raises the other figure most per point, while the goal's score holds", async () => {
    const model: FakeModel = { damage: { 602: -5, 702: -3 }, defence: { 102: 30, 202: 10, 302: 1 } };
    const r = await fillFrom(model);
    // 4 free points: the arm with 30 first, then the one with 10; damage did not change
    expect(ids(r.state.allocated)).toEqual([101, 102, 201, 202, 601, 602, 701, 702]);
    expect(r.fill).toMatchObject({ spent: 4, figure: "defence" });
    expect(r.stats.TotalDPS).toBe(92);
    expect(r.stats.TotalEHP).toBe(140);
    checkValid(r.state);
  });

  it("does not take what lowers the goal's score or the other figure", async () => {
    const model: FakeModel = { damage: { 602: -5, 702: -3, 102: -1 }, defence: { 102: 30, 202: 10 } };
    const r = await fillFrom(model);
    // 102 raises defence but lowers damage; the arm of 202 raises defence; the rest is neutral and fills the other points
    expect(ids(r.state.allocated)).not.toContain(102);
    expect(ids(r.state.allocated)).toEqual(expect.arrayContaining([201, 202]));
    // a take that lowers the other figure is left out, however many points stay free
    const lowers = await fillFrom({ damage: { 602: -5, 702: -3 }, defence: { 302: -5 } });
    expect(ids(lowers.state.allocated)).not.toContain(302);
  });

  it("spends every point when no take raises either figure: the cheapest take that lowers neither, ties by node", async () => {
    const r = await fillFrom({ damage: { 602: -5, 702: -3 } });
    const base = [601, 602, 701, 702];
    expect(ids(r.state.allocated).length).toBe(base.length + 4);
    expect(r.fill).toMatchObject({ spent: 4, gained: 0 });
    // the same tree every time
    const again = await fillFrom({ damage: { 602: -5, 702: -3 } });
    expect(ids(again.state.allocated)).toEqual(ids(r.state.allocated));
    // the figures did not fall
    expect(r.stats.TotalDPS).toBe(92);
    expect(r.stats.TotalEHP).toBe(100);
  });

  it("leaves the points free that only a node without an effect could use when neutralFill is false", async () => {
    const model: FakeModel = { damage: { 602: -5, 702: -3 } };
    const off = await fillFrom(model, { neutralFill: false });
    expect(ids(off.state.allocated)).toEqual([601, 602, 701, 702]);
    expect(off.fill?.spent).toBe(0);
    // a node that raises the other figure is still taken
    const other = await fillFrom(
      { damage: { 602: -5, 702: -3 }, defence: { 102: 30 } },
      { neutralFill: false },
    );
    expect(ids(other.state.allocated)).toContain(102);
  });

  it("gives a single free point to a small node when no notable is within its reach (the notables cost two)", async () => {
    // one free point: every arm's notable lies behind its small node and costs two, so no take aimed at a notable fits
    const model: FakeModel = { damage: { 602: -5, 702: -3 }, defence: { 301: 7 } };
    const r = await fillFrom(model, { fillSmalls: true }, 5);
    expect(r.fill).toMatchObject({ spent: 1, figure: "defence" });
    // the small node that raises the other figure, not just any
    expect(ids(r.state.allocated)).toEqual([301, 601, 602, 701, 702]);
    // with no figure to raise, the cheapest small node by id; a notable never fits
    const neutral = await fillFrom({ damage: { 602: -5, 702: -3 } }, { fillSmalls: true }, 5);
    expect(neutral.fill).toMatchObject({ spent: 1, gained: 0 });
    expect(ids(neutral.state.allocated)).toEqual([101, 601, 602, 701, 702]);
    // only when neutralFill allows it
    const off = await fillFrom({ damage: { 602: -5, 702: -3 } }, { fillSmalls: true, neutralFill: false }, 5);
    expect(ids(off.state.allocated)).toEqual([601, 602, 701, 702]);
    // and a search that did not ask for it leaves the point free: the requirements may need it
    const plain = await fillFrom({ damage: { 602: -5, 702: -3 } }, {}, 5);
    expect(ids(plain.state.allocated)).toEqual([601, 602, 701, 702]);
    checkValid(neutral.state, { limits: { passive: 5 } });
  });

  it("breaks a tie by node and does nothing without a budget", async () => {
    const tie: FakeModel = { damage: { 602: -5, 702: -3 }, defence: { 102: 10, 202: 10, 302: 10 } };
    const r = await fillFrom(tie, {}, 6);
    expect(ids(r.state.allocated)).toEqual([101, 102, 601, 602, 701, 702]);
    const off = await fillFrom(tie, { fillEvaluations: 0 });
    expect(off.fill).toBeUndefined();
    expect(ids(off.state.allocated)).toEqual([601, 602, 701, 702]);
  });

  it("spends the free points of the balanced goal too, where neither figure falls, and names no figure", async () => {
    // no take raises either figure: the points go to takes that lower neither (the owner's run left one point free)
    const r = await fillFrom({ damage: { 602: -5, 702: -3 } }, { goal: { kind: "balanced" } });
    expect(ids(r.state.allocated).length).toBe(8);
    expect(r.fill).toMatchObject({ spent: 4, gained: 0, figure: null });
    expect(r.stats.TotalDPS).toBe(92);
    expect(r.stats.TotalEHP).toBe(100);
    const again = await fillFrom({ damage: { 602: -5, 702: -3 } }, { goal: { kind: "balanced" } });
    expect(ids(again.state.allocated)).toEqual(ids(r.state.allocated));
    // 102 keeps the score (115/92 times 80/100 is 1) but lowers survival: never a neutral take, although it is the first by node
    const trade = await fillFrom(
      { damage: { 602: -5, 702: -3, 102: 23 }, defence: { 102: -20 } },
      { goal: { kind: "balanced" } },
    );
    expect(ids(trade.state.allocated)).not.toContain(102);
    expect(trade.stats.TotalEHP).toBe(100);
    // a take that raises the score is taken first
    const gain = await fillFrom(
      { damage: { 602: -5, 702: -3 }, defence: { 302: 10 } },
      { goal: { kind: "balanced" } },
    );
    expect(ids(gain.state.allocated)).toContain(302);
    expect(gain.fill?.gained).toBe(2);
  });

  it("fills a defence goal with the damage figure, counts its own trees and gives the same tree every time", async () => {
    const model: FakeModel = { damage: { 302: 10, 602: -5, 702: -3 } };
    const a = await fillFrom(model, { goal: { kind: "defence" } });
    expect(a.fill).toMatchObject({ figure: "damage" });
    expect(ids(a.state.allocated)).toContain(302);
    const b = await fillFrom(model, { goal: { kind: "defence" } });
    expect(ids(b.state.allocated)).toEqual(ids(a.state.allocated));
    const small = await fillFrom({ damage: {}, defence: { 102: 30 } }, { fillEvaluations: 2 });
    expect(small.fill?.evaluations).toBeLessThanOrEqual(2);
    expect(small.stopReason).toBe("budget");
  });
});

describe("filling many free points with a small budget", () => {
  it("tries again only the takes that can still beat the best, so a budget of 60 trees spends six points among 40 takes", async () => {
    // forty arms of a small node and a notable: no node changes a figure, so every take is neutral
    const nodes: { id: number; start?: number[]; name?: string; kind?: "notable" }[] = [
      { id: 1, start: [0], name: "START" },
    ];
    const edges: [number, number][] = [];
    for (let k = 1; k <= 40; k++) {
      nodes.push({ id: 1000 + k }, { id: 2000 + k, kind: "notable" });
      edges.push([1, 1000 + k], [1000 + k, 2000 + k]);
    }
    const wide = buildGraph(makeTree({ nodes, edges }));
    const start = createBuild(0, 10);
    const run = () => {
      let t = 0;
      return optimise(wide, start, {
        evaluator: new FakeEvaluator(wide, start, { damage: {} }),
        goal: { kind: "damage" },
        seed: 1,
        clock: () => t++,
        ignoreClock: true,
        maxEvaluations: 1,
        limits: { passive: 6 },
        fillEvaluations: 60,
      });
    };
    const r = await run();
    // trying every take in every step (40, then 39) leaves the budget empty after two takes: two points stayed free
    expect(points(wide, r.state).passive.used).toBe(6);
    expect(r.fill?.spent).toBe(6);
    expect(r.fill?.evaluations).toBeLessThanOrEqual(60);
    // the cheapest takes by node id, the same every time
    const idsOf = (nodes: Iterable<number>) => [...nodes].map((i) => wide.nodes[i]?.id).sort();
    expect(idsOf(r.state.allocated)).toEqual([1001, 1002, 1003, 2001, 2002, 2003]);
    expect(idsOf((await run()).state.allocated)).toEqual(idsOf(r.state.allocated));
  });
});

describe("filling with a small node of the ascendancy", () => {
  it("takes a small node on its own when it raises the goal's figure, and counts its point apart", async () => {
    // a take aims at a notable: 902 leads nowhere and 901 adds nothing, so only the filling can find 902
    const world = buildGraph(
      makeTree({
        classes: [{ name: "Class", ascendancies: [{ id: "asc", name: "Asc" }] }],
        nodes: [
          { id: 1, start: [0], name: "START" },
          { id: 900, asc: "asc", ascStart: true },
          { id: 901, asc: "asc", kind: "notable" },
          { id: 902, asc: "asc" },
        ],
        edges: [
          [1, 900],
          [900, 901],
          [900, 902],
        ],
      }),
    );
    const start = setAscendancy(world, createBuild(0, 10), 0);
    const evaluator = new FakeEvaluator(world, start, { damage: { 902: 10 } });
    let t = 0;
    const r = await optimise(world, start, {
      evaluator,
      goal: { kind: "damage" },
      seed: 1,
      clock: () => t++,
      ignoreClock: true,
      maxEvaluations: 1,
      limits: { passive: 0, ascendancy: 2 },
      fillEvaluations: 100,
    });
    const idsOf = (nodes: Iterable<number>) => [...nodes].map((i) => world.nodes[i]?.id).sort();
    expect(idsOf(r.state.allocated)).toContain(902);
    expect(r.stats.TotalDPS).toBe(110);
    // the second point has nothing left that raises a figure: the notable that adds nothing takes it
    expect(r.fill).toMatchObject({ gained: 1, spent: 1 });
  });
});
