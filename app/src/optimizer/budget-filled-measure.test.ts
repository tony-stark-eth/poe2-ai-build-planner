/**
 * Measures what a budget (`budget.ts`) buys when a filled build is improved: the three reference builds in
 * `engine/reference/` as they are, ten points may be moved, goal damage, several proposals. One JSON line per run to
 * `MEASURE_OUT`. Not part of the normal test run.
 *
 *   MEASURE_BUDGET_FILLED=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> \
 *     node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks src/optimizer/budget-filled-measure.test.ts
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { Stats } from "../engine/protocol";
import { mapBuildInfo } from "../engine/session";
import { points, setLevel } from "../tree/build";
import { buildGraph } from "../tree/model";
import type { RunBudget } from "./budget";
import { poolOver, startEngine } from "./measure-helpers";
import { createOptimiserRun } from "./run";

const env = process.env;
const enabled = Boolean(env.MEASURE_BUDGET_FILLED && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const dir = join(__dirname, "../../engine/reference");
const names = ["mercenary-gemling-1", "mercenary-gemling-2", "druid-oracle"];
const all = 1_000_000;
const MOVE = 10;

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 1000)}\n`);
};
const damageOf = (s: Stats): number | null => ((s.CombinedDPS ?? 0) > 0 ? s.CombinedDPS : s.TotalDPS);
const budgetFor = (evaluations: number, priorNodes = all): RunBudget => ({
  evaluations,
  priorNodes,
  fallbackEvaluations: Math.round(evaluations / 4),
  secondEvaluations: Math.round(evaluations / 4),
  safetyMs: 3 * 60 * 60 * 1000,
});

describe.skipIf(!enabled)("what a budget buys on filled builds", () => {
  it("measures the reference builds", { timeout: 6 * 60 * 60 * 1000 }, async () => {
    const graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
    for (const name of names) {
      const pob = await startEngine(env.POB2_CLONE as string);
      const info = pob.loadBuild(readFileSync(join(dir, `${name}.xml`), "utf8"));
      const inSets = new Set(Object.values(info.weaponSetNodes).flat());
      const mapped = mapBuildInfo(graph, {
        ...info,
        nodes: info.nodes.filter((id) => !inSets.has(id)),
        weaponSetNodes: {},
      });
      if ("error" in mapped) throw new Error(mapped.error);
      const lockedGroups = Object.values(info.weaponSetNodes).map(
        (ids) =>
          new Set(ids.map((id) => graph.indexById.get(id)).filter((i): i is number => i !== undefined)),
      );
      const locked = new Set<number>(mapped.detached);
      for (const id of [
        ...mapped.hidden.map((i) => (i >= 0 && graph.nodes[i] ? graph.nodes[i].id : i)),
        ...inSets,
      ]) {
        const i = graph.indexById.get(id);
        if (i !== undefined) locked.add(i);
      }
      const [used, , w1, w2, , max] = pob.engine.call("countPoints").split(",").map(Number) as number[];
      const free = (max as number) - ((used as number) - Math.min(w1 as number, w2 as number));
      const state = setLevel(
        mapped.state,
        Math.max(1, Math.min(100, free + points(graph, mapped.state).passive.used - 23)),
      );
      out({ what: "loaded", name, damage: damageOf(info.stats), ehp: info.stats.TotalEHP, free });

      const runOnce = async (label: string, budget: RunBudget) => {
        const { pool, counters } = poolOver(pob);
        const asked = new Set<number>();
        let powerMs = 0;
        const nodePower = pool.nodePower.bind(pool);
        pool.nodePower = async (stat, nodeIds, options) => {
          const t = performance.now();
          const answer = await nodePower(stat, nodeIds, options);
          powerMs += performance.now() - t;
          for (const id of nodeIds ?? []) asked.add(id);
          return answer;
        };
        const run = createOptimiserRun({ pool, graph });
        const t0 = performance.now();
        await run.start(state, {
          goal: "damage",
          redistributable: MOVE,
          locked,
          lockedGroups,
          candidates: true,
          meetRequirements: true,
          seed: 1,
          budget,
        });
        const seconds = (performance.now() - t0) / 1000;
        const end = run.state.value;
        if (end.kind !== "done") throw new Error(`${label} ended as ${end.kind}`);
        const r = end.result;
        out({
          what: "run",
          label: `${name} ${label}`,
          damage: damageOf(r.stats),
          ehp: r.stats.TotalEHP,
          baseDamage: damageOf(r.baseStats),
          nearNodes: asked.size,
          trees: r.evaluations,
          seconds: Math.round(seconds * 10) / 10,
          priorSeconds: Math.round(powerMs / 100) / 10,
          proposals: r.candidates?.map((c) => c.kind),
          refused: counters.refused,
        });
      };
      for (const n of [1000, 2000, 4000]) await runOnce(`evals=${n}`, budgetFor(n));
      for (const p of [150, 400]) await runOnce(`evals=2000 prior=${p}`, budgetFor(2000, p));
    }
  });
});
