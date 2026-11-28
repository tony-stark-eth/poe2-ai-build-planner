import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { Stats } from "../engine/protocol";
import { type BuildState, createBuild, invariantProblems, points } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { statsOf } from "./fake";
import { isValid, type SearchSpace } from "./moves";
import { createRng } from "./rng";
import { optimise } from "./search";
import type { Candidate, Evaluator } from "./types";

/** Runs only with `TREE_EXPORT=/path/to/data.json`. Node values are invented from the node index, not from the export. */
const file = process.env.TREE_EXPORT;
const MAX_EVALUATIONS = 2500;
const LEVEL = 100;

/** Fake engine: damage is 1000 plus a seeded value per node (notables worth more). Times itself. */
class IndexEvaluator implements Evaluator {
  elapsed = 0;
  calls = 0;
  private readonly value: Float64Array;
  private readonly baseSum: number;
  constructor(graph: TreeGraph, base: BuildState, seed: number) {
    const rng = createRng(seed);
    this.value = new Float64Array(graph.count);
    for (let i = 0; i < graph.count; i++) {
      const scale = graph.nodes[i]?.kind === "notable" ? 20 : 1;
      this.value[i] = (rng() - 0.2) * scale;
    }
    this.baseSum = [...base.allocated].reduce((sum, i) => sum + (this.value[i] as number), 0);
  }
  async evaluate(candidates: readonly Candidate[]): Promise<readonly (Stats | null)[]> {
    const t = performance.now();
    this.calls++;
    const out = candidates.map((c) => {
      let sum = this.baseSum;
      for (const i of c.add) sum += this.value[i] as number;
      for (const i of c.remove) sum -= this.value[i] as number;
      return statsOf({ TotalDPS: 1000 + sum, TotalEHP: 100 });
    });
    this.elapsed += performance.now() - t;
    return out;
  }
}

describe.skipIf(!file)("optimizer on the real tree", () => {
  let graph: TreeGraph;
  beforeAll(() => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(file as string, "utf8"))));
  });

  async function bench(label: string, base: BuildState, redistributable: number, maxEvaluations: number) {
    const evaluator = new IndexEvaluator(graph, base, 11);
    let rounds = 0;
    const started = performance.now();
    const result = await optimise(graph, base, {
      evaluator,
      goal: { kind: "damage" },
      seed: 5,
      clock: () => performance.now(),
      timeLimitMs: 10 * 60_000,
      redistributable,
      maxEvaluations,
      onProgress: () => {
        rounds++;
      },
    });
    const total = performance.now() - started;
    const own = total - evaluator.elapsed;
    console.log(
      `[optimizer ${label}] calls=${evaluator.calls} evaluations=${result.evaluations} ` +
        `own=${own.toFixed(0)} ms (${(own / result.evaluations).toFixed(2)} ms per evaluation) ` +
        `score=${result.score.toFixed(3)} greedy=${result.baselineScore.toFixed(3)} stop=${result.stopReason} chunks=${rounds}`,
    );
    const space: SearchSpace = { graph, base, fixed: new Set(), locked: new Set(), redistributable };
    expect(invariantProblems(graph, result.state)).toEqual([]);
    expect(isValid(space, result.state)).toBe(true);
    const p = points(graph, result.state);
    expect(p.passive.used).toBeLessThanOrEqual(p.passive.max);
    expect(result.evaluations).toBeLessThanOrEqual(MAX_EVALUATIONS);
    expect(result.score).toBeGreaterThanOrEqual(result.baselineScore);
    expect(own / result.evaluations).toBeLessThan(5);
    return result;
  }

  it("empty tree, all points free", async () => {
    const classIndex = graph.classes.findIndex((c) => c.startNode >= 0);
    await bench("empty", createBuild(classIndex, LEVEL), 0, MAX_EVALUATIONS);
  }, 120_000);

  it("100 points spent, 20 may be moved", async () => {
    const classIndex = graph.classes.findIndex((c) => c.startNode >= 0);
    const empty = createBuild(classIndex, LEVEL);
    // The greedy result with 100 points becomes the build to improve.
    const evaluator = new IndexEvaluator(graph, empty, 11);
    const first = await optimise(graph, empty, {
      evaluator,
      goal: { kind: "damage" },
      seed: 5,
      clock: () => performance.now(),
      limits: { passive: 100 },
      patience: 0,
      maxEvaluations: 1500,
    });
    const spent = points(graph, first.baselineState).passive.used;
    console.log(`[optimizer start state] ${spent} points spent by greedy`);
    await bench("100 spent, 20 movable", first.baselineState, 20, MAX_EVALUATIONS);
  }, 120_000);
});
