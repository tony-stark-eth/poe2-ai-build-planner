/**
 * Measures the requirement phase on the real PoB2 engine: build with a skill that does not fit the class (the pairs of the
 * skill-fit study), search with and without `meetRequirements`. Not part of the normal test run.
 *
 *   MEASURE_REQUIREMENTS=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> [MEASURE_LEVEL=60] \
 *   [MEASURE_SECONDS=20] [MEASURE_SEEDS=1,2,3] [MEASURE_FREE=<free points>] [MEASURE_SKILL="Blood Hunt"] node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks \
 *     --testTimeout=3600000 src/optimizer/requirements-measure.test.ts
 *
 * One JSON line per search goes to MEASURE_OUT: the gap before, the points the phase spent, the gap in the result, the
 * damage and defence in percent of the build as it was, and whether `setTree` gives the numbers the search reported.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { BuildInfo, NodeChange, Stats } from "../engine/protocol";
import { mapBuildInfo, treeSpecOf } from "../engine/session";
import { type BuildState, points } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import type { EvaluationPool } from "./pool-evaluator";
import { attributeGaps } from "./requirements";
import { createOptimiserRun } from "./run";

const env = process.env;
const enabled = Boolean(env.MEASURE_REQUIREMENTS && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const LEVEL = Number(env.MEASURE_LEVEL ?? 60);
const SECONDS = Number(env.MEASURE_SECONDS ?? 20);
const FREE = env.MEASURE_FREE ? Number(env.MEASURE_FREE) : undefined;
const SEEDS = (env.MEASURE_SEEDS ?? "1,2,3").split(",").map(Number);
const PAIRS: [string, string][] = [
  ["Witch", "Armour Breaker"],
  ["Warrior", "Arc"],
  ["Warrior", "Blood Hunt"],
  ["Warrior", "Armour Breaker"],
];

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 500)}\n`);
};
const percent = (value: number, base: number): number => Math.round((value / base - 1) * 10000) / 100;

describe.skipIf(!enabled)("the requirement phase on the real engine", () => {
  let graph: TreeGraph;
  let pob: PobEngine;
  beforeAll(async () => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
    const loader = join(__dirname, "../../engine/node/load.mjs");
    const { pobEngine } = (await import(/* @vite-ignore */ loader)) as {
      pobEngine: (o: { clone: string; manifest: unknown }) => Promise<{ pob: PobEngine }>;
    };
    const manifest = JSON.parse(readFileSync(join(__dirname, "../engine/pob-manifest.json"), "utf8"));
    pob = (await pobEngine({ clone: env.POB2_CLONE as string, manifest })).pob;
  });

  const pool = (): EvaluationPool & { size: number; refused: number } => ({
    size: 1,
    refused: 0,
    async evaluateMany(candidates: readonly NodeChange[]) {
      const answer = pob.evaluateMany(candidates);
      this.refused += answer.results.filter((r) => r === null).length;
      return { status: "ok", value: answer.results };
    },
    async nodePower(stat, nodeIds, options) {
      return { status: "ok", value: pob.nodePower(stat, nodeIds, options?.attributes) };
    },
    async powerGroups() {
      return { status: "ok", value: pob.powerGroups().groups };
    },
  });

  const make = (cls: string, skillName: string): { info: BuildInfo; state: BuildState } => {
    const skills = JSON.parse(pob.engine.call("listSkills")) as { id: string; name: string }[];
    const skill = skills.find((s) => s.name === skillName)?.id;
    const info = JSON.parse(
      pob.engine.call("createBuild", JSON.stringify({ className: cls, level: LEVEL, skill })),
    ) as BuildInfo;
    const mapped = mapBuildInfo(graph, info);
    if ("error" in mapped) throw new Error(mapped.error);
    return { info, state: mapped.state };
  };

  for (const [cls, skill] of PAIRS.filter(([, name]) => !env.MEASURE_SKILL || name === env.MEASURE_SKILL)) {
    it(`${cls} with ${skill}`, async () => {
      for (const seed of SEEDS) {
        const results: Record<string, Stats> = {};
        for (const meetRequirements of [false, true]) {
          const { info, state } = make(cls, skill);
          const p = pool();
          const run = createOptimiserRun({ pool: p, graph });
          // every search shows an initial progress with 0 evaluations: a second one means the fallback ran
          let searches = 0;
          const stop = run.state.subscribe((s) => {
            if (s.kind === "searching" && s.evaluations === 0) searches++;
          });
          const started = performance.now();
          await run.start(state, {
            goal: "damage",
            timeLimitMs: SECONDS * 1000,
            seed,
            meetRequirements,
            ...(FREE !== undefined && { limits: { passive: points(graph, state).passive.used + FREE } }),
          });
          stop();
          const end = run.state.value;
          if (end.kind !== "done") throw new Error(`run ended as ${end.kind}`);
          const r = end.result;
          // the result tree through setTree gives the numbers the search reported
          const applied = pob.setTree({ ...treeSpecOf(graph, r.state, []), level: LEVEL });
          const differing = (Object.keys(applied.stats) as (keyof Stats)[]).filter(
            (k) => !Object.is(applied.stats[k], r.stats[k]),
          );
          results[String(meetRequirements)] = r.stats;
          out({
            cls,
            skill,
            level: LEVEL,
            free: FREE,
            seed,
            meetRequirements,
            fallbackRan: searches > 1,
            gapBefore: attributeGaps(info.stats),
            gapAfter: attributeGaps(r.stats),
            requirements: r.requirements,
            allocatedAfter: r.state.allocated.size,
            damageEnd: r.stats.CombinedDPS,
            damagePercent: percent(r.stats.CombinedDPS as number, r.baseStats.CombinedDPS as number),
            defencePercent: percent(r.stats.TotalEHP as number, r.baseStats.TotalEHP as number),
            evaluations: r.evaluations,
            stopReason: r.stopReason,
            seconds: Math.round((performance.now() - started) / 100) / 10,
            verified: differing.length === 0,
            differing: differing.map((k) => `${k} ${r.stats[k]} vs ${applied.stats[k]}`),
          });
          expect(differing).toEqual([]);
        }
        out({
          cls,
          skill,
          seed,
          what: "comparison",
          damageWithVsWithoutPercent: percent(
            results.true?.CombinedDPS as number,
            results.false?.CombinedDPS as number,
          ),
        });
      }
    });
  }
});
