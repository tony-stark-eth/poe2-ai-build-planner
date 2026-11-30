/**
 * Measures what a budget (`budget.ts`) buys on the real PoB2 engine under Node: three made builds with an empty tree, goal
 * damage, several proposals. Rows go to `MEASURE_OUT` as JSON lines. Not part of the normal test run: it needs the real tree
 * export and a PoB2 clone.
 *
 *   MEASURE_BUDGET=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> [BUDGET_PART=evals|prior|repeat] \
 *     node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks src/optimizer/budget-measure.test.ts
 *
 * `BUDGET_PART` picks the table (default all): `evals` (evaluations 500 to 4000, prior for all near nodes), `prior` (at 2000
 * the prior for 150, 400 and all near nodes), `repeat` (the chosen constants twice on the Witch; `BUDGET_CHOSEN` is a JSON
 * RunBudget).
 */
import { appendFileSync, readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { CreateBuildRequest, Stats } from "../engine/protocol";
import { buildGraph } from "../tree/model";
import { pointsOf } from "../tree/rules";
import type { RunBudget } from "./budget";
import { createMade, poolOver, startEngine } from "./measure-helpers";
import { createOptimiserRun } from "./run";

const env = process.env;
const enabled = Boolean(env.MEASURE_BUDGET && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const part = env.BUDGET_PART ?? "all";

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 1200)}\n`);
};
const damageOf = (s: Stats): number | null => ((s.CombinedDPS ?? 0) > 0 ? s.CombinedDPS : s.TotalDPS);

const all = 1_000_000;
const budgetFor = (evaluations: number, priorNodes = all): RunBudget => ({
  evaluations,
  priorNodes,
  fallbackEvaluations: Math.round(evaluations / 4),
  secondEvaluations: Math.round(evaluations / 4),
  safetyMs: 3 * 60 * 60 * 1000,
});

describe.skipIf(!enabled)("what a budget buys", () => {
  it("measures three builds", { timeout: 6 * 60 * 60 * 1000 }, async () => {
    const graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
    const clone = env.POB2_CLONE as string;
    const requests: { label: string; request: Omit<CreateBuildRequest, "skill"> & { skill: string } }[] = [
      {
        label: "Witch 60 Raging Spirits",
        request: { className: "Witch", level: 60, skill: "Raging Spirits", gear: "typical" },
      },
      {
        label: "Sorceress 100 Arc",
        request: { className: "Sorceress", level: 100, skill: "Arc", gear: "typical" },
      },
    ];
    const engines = new Map<string, PobEngine>();
    const warrior = await startEngine(clone);
    const maces = warrior
      .listSkills()
      .filter((s) => s.weaponTypes.some((w) => /mace/i.test(w)) && s.minLevel <= 90);
    const usable = new Set(warrior.usableSkills(maces.map((s) => s.id)));
    const mace = maces.find((s) => usable.has(s.id));
    if (!mace) throw new Error("no usable mace skill");
    requests.push({
      label: `Warrior 90 ${mace.name}`,
      request: { className: "Warrior", level: 90, skill: mace.name, gear: "typical" },
    });
    engines.set(requests[2]?.label as string, warrior);

    const runOnce = async (
      label: string,
      pob: PobEngine,
      made: ReturnType<typeof createMade>,
      budget: RunBudget,
    ) => {
      const { info, mapped } = made;
      const free = new Set(info.points.freeNodes.flatMap((id) => graph.indexById.get(id) ?? []));
      const start = pointsOf(graph, mapped.state, [], new Set(), { extra: info.points.extra, free });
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
      await run.start(mapped.state, {
        goal: "damage",
        redistributable: 0,
        locked: new Set<number>(mapped.detached),
        limits: { passive: start.passive.max, ascendancy: start.ascendancy.max },
        candidates: true,
        meetRequirements: true,
        seed: 1,
        budget,
      });
      const seconds = (performance.now() - t0) / 1000;
      const end = run.state.value;
      if (end.kind !== "done") throw new Error(`${label} ended as ${end.kind}`);
      const r = end.result;
      const row = {
        what: "run",
        label,
        budget,
        damage: damageOf(r.stats),
        ehp: r.stats.TotalEHP,
        baseDamage: damageOf(r.baseStats),
        nodes: r.state.allocated.size,
        nearNodes: asked.size,
        trees: r.evaluations,
        seconds: Math.round(seconds * 10) / 10,
        priorSeconds: Math.round(powerMs / 100) / 10,
        proposals: r.candidates?.map((c) => c.kind),
        nodeList: [...r.state.allocated].sort((a, b) => a - b).join(","),
        refused: counters.refused,
      };
      out(row);
      return row;
    };

    for (const { label, request } of requests) {
      const pob = engines.get(label) ?? (await startEngine(clone));
      const made = createMade(graph, pob, request);
      out({ what: "made", label, damage: damageOf(made.info.stats), skillDisabled: made.info.skillDisabled });
      if (part === "all" || part === "evals")
        for (const n of [500, 1000, 2000, 4000])
          await runOnce(`${label} evals=${n}`, pob, made, budgetFor(n));
      if (part === "all" || part === "prior")
        for (const p of [150, 400, all])
          await runOnce(`${label} evals=2000 prior=${p}`, pob, made, budgetFor(2000, p));
      if (part === "repeat" && label.startsWith("Witch")) {
        const chosen = JSON.parse(env.BUDGET_CHOSEN as string) as RunBudget;
        await runOnce(`${label} repeat 1`, pob, made, chosen);
        await runOnce(`${label} repeat 2`, pob, made, chosen);
      }
    }
  });
});
