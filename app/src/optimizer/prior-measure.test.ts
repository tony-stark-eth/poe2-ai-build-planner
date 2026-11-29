/**
 * Measures the background node values on the real PoB2 engine: how long the job needs to fill the cache when the helper is as
 * slow as a phone, and what a search gains with a full cache against an empty one. The build comes from a file given in
 * MEASURE_XML (a PoB2 build XML); nothing about its content is printed. Not part of the normal test run.
 *
 *   MEASURE_PRIOR=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_XML=<build.xml> MEASURE_OUT=<file.jsonl> \
 *   [MEASURE_THROTTLE_MS=70] [MEASURE_SECONDS=45] node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks \
 *     --testTimeout=3600000 src/optimizer/prior-measure.test.ts
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { NodeChange } from "../engine/protocol";
import { mapBuildInfo } from "../engine/session";
import { type BuildState, points, setLevel } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { type EvaluationPool, PoolEvaluator } from "./pool-evaluator";
import { PriorCache, treeKeyOf } from "./prior-cache";
import { createPriorJob } from "./prior-job";
import { createOptimiserRun } from "./run";

const env = process.env;
const enabled = Boolean(
  env.MEASURE_PRIOR && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_XML && env.MEASURE_OUT,
);
const THROTTLE = Number(env.MEASURE_THROTTLE_MS ?? 0);
const SECONDS = Number(env.MEASURE_SECONDS ?? 45);
/** Allocated points the search may move (the build has no free point). */
const MOVE = Number(env.MEASURE_MOVE ?? 15);
const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 400)}\n`);
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const percent = (value: number, base: number): number => Math.round((value / base - 1) * 10000) / 100;

describe.skipIf(!enabled)("node values in the background, on the real engine", () => {
  let graph: TreeGraph;
  let pob: PobEngine;
  let state: BuildState;
  let locked: Set<number>;
  let lockedGroups: Set<number>[];
  beforeAll(async () => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
    const loader = join(__dirname, "../../engine/node/load.mjs");
    const { pobEngine } = (await import(/* @vite-ignore */ loader)) as {
      pobEngine: (o: { clone: string; manifest: unknown }) => Promise<{ pob: PobEngine }>;
    };
    const manifest = JSON.parse(readFileSync(join(__dirname, "../engine/pob-manifest.json"), "utf8"));
    pob = (await pobEngine({ clone: env.POB2_CLONE as string, manifest })).pob;
    const info = pob.loadBuild(readFileSync(env.MEASURE_XML as string, "utf8"));
    const inSets = new Set(Object.values(info.weaponSetNodes).flat());
    const mapped = mapBuildInfo(graph, {
      ...info,
      nodes: info.nodes.filter((id) => !inSets.has(id)),
      weaponSetNodes: {},
    });
    if ("error" in mapped) throw new Error(mapped.error);
    lockedGroups = Object.values(info.weaponSetNodes).map(
      (ids) => new Set(ids.map((id) => graph.indexById.get(id)).filter((i): i is number => i !== undefined)),
    );
    locked = new Set<number>(mapped.detached);
    for (const g of lockedGroups) for (const i of g) locked.add(i);
    for (const id of [...mapped.hidden, ...inSets]) {
      const i = graph.indexById.get(id);
      if (i !== undefined) locked.add(i);
    }
    const [used, , w1, w2, , max] = pob.engine.call("countPoints").split(",").map(Number) as number[];
    const free = (max as number) - ((used as number) - Math.min(w1 as number, w2 as number));
    const appUsed = points(graph, mapped.state).passive.used;
    state = setLevel(mapped.state, Math.max(1, Math.min(100, free + appUsed - 23)));
    out({
      what: "build",
      engineLevel: info.level,
      stateNodes: state.allocated.size,
      weaponSetNodes: inSets.size,
      detached: mapped.detached.length,
      free,
      searchLevel: state.level,
      throttleMs: THROTTLE,
    });
  });

  /** The engine as a pool; every candidate and every node costs `THROTTLE` ms, as on a phone. */
  const pool = () => {
    const counters = { evaluations: 0, powerNodes: 0 };
    const p: EvaluationPool & { size: number; idle: boolean } = {
      size: 2,
      idle: true,
      async evaluateMany(candidates: readonly NodeChange[]) {
        const t = performance.now();
        const answer = pob.evaluateMany(candidates);
        counters.evaluations += candidates.length;
        await sleep(Math.max(0, candidates.length * THROTTLE - (performance.now() - t)));
        return { status: "ok", value: answer.results };
      },
      async nodePower(stat, nodeIds, options) {
        const t = performance.now();
        const value = pob.nodePower(stat, nodeIds, options?.attributes);
        counters.powerNodes += nodeIds?.length ?? 0;
        await sleep(Math.max(0, (nodeIds?.length ?? 0) * THROTTLE - (performance.now() - t)));
        return { status: "ok", value };
      },
      async powerGroups() {
        return { status: "ok", value: pob.powerGroups().groups };
      },
    };
    return { pool: p, counters };
  };

  const search = async (cache: PriorCache, tag: string) => {
    const { pool: p, counters } = pool();
    const run = createOptimiserRun({
      pool: p,
      graph,
      prior: { cache, keyOf: (s) => treeKeyOf(s, "measure"), buildId: () => "measure" },
    });
    const started = performance.now();
    await run.start(state, {
      goal: "damage",
      timeLimitMs: SECONDS * 1000,
      redistributable: MOVE,
      locked,
      lockedGroups,
      meetRequirements: true,
      seed: 1,
    });
    const end = run.state.value;
    if (end.kind !== "done") throw new Error(`run ended as ${end.kind}`);
    const r = end.result;
    out({
      what: "search",
      tag,
      seconds: Math.round(performance.now() - started) / 1000,
      evaluations: r.evaluations,
      powerNodesAsked: counters.powerNodes,
      priorUse: r.priorUse,
      gainPercent: percent(
        r.stats.CombinedDPS ? (r.stats.CombinedDPS as number) : (r.stats.TotalDPS as number),
        r.baseStats.CombinedDPS ? (r.baseStats.CombinedDPS as number) : (r.baseStats.TotalDPS as number),
      ),
      stop: r.stopReason,
    });
    return r;
  };

  it("fills the cache, then searches with it and without it", async () => {
    const cache = new PriorCache();
    const { pool: p } = pool();
    const asker = new PoolEvaluator({ ...p, evaluateMany: async () => ({ status: "ok", value: [] }) }, graph);
    const job = createPriorJob({
      graph: () => graph,
      cache,
      idle: () => true,
      visible: () => true,
      stillMs: 0,
      state: () => ({ build: state, key: treeKeyOf(state, "measure"), buildId: "measure" }),
      power: (stat, indices, options) => asker.nodePower(stat, indices, undefined, options),
      onError: (e) =>
        out({ what: "job error", message: String(e instanceof Error ? e.message : e).slice(0, 300) }),
    });
    const started = performance.now();
    job.start();
    for (;;) {
      const s = job.status.value;
      if (s && s.total > 0 && s.done >= s.total) break;
      if (performance.now() - started > 600_000) throw new Error("the job did not finish");
      await sleep(100);
    }
    const filled = Math.round(performance.now() - started) / 1000;
    job.stop();
    out({ what: "filled", seconds: filled, nodes: job.status.value?.total, values: cache.size });
    // reload the build as it was: the job did not change it
    const full = await search(cache, "full cache");
    const empty = await search(new PriorCache(), "empty cache");
    out({
      what: "comparison",
      fullVsEmptyGainPoints:
        Math.round(
          (percent(full.stats.CombinedDPS as number, full.baseStats.CombinedDPS as number) -
            percent(empty.stats.CombinedDPS as number, empty.baseStats.CombinedDPS as number)) *
            100,
        ) / 100,
    });
    expect(true).toBe(true);
  });
});
