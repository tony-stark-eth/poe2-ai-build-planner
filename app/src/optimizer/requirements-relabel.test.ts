/**
 * Experiment: how much of the requirement phase's cost could the attribute nodes of the search's own tree carry? For each
 * pair of the skill-fit study: search without the phase, relabel the attribute nodes of the result by the remaining gap,
 * search with the phase, and (off-class pairs) once more with seed 2. Run like requirements-measure.test.ts.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { BuildInfo, NodeChange, Stats } from "../engine/protocol";
import { mapBuildInfo, treeSpecOf } from "../engine/session";
import { type Attribute, type BuildState, setAttribute } from "../tree/build";
import { buildGraph, canStep, type TreeGraph } from "../tree/model";
import { rootNodes } from "../tree/path";
import { type EvaluationPool, PoolEvaluator } from "./pool-evaluator";
import { attributeGaps, meetRequirements } from "./requirements";
import { createOptimiserRun } from "./run";
import type { SearchResult } from "./search";

const env = process.env;
const enabled = Boolean(env.MEASURE_REQUIREMENTS && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const LEVEL = 60;
const SECONDS = Number(env.MEASURE_SECONDS ?? 20);
const PAIRS: [string, string, boolean][] = [
  ["Witch", "Armour Breaker", true],
  ["Warrior", "Arc", true],
  ["Warrior", "Blood Hunt", true],
  ["Warrior", "Armour Breaker", false],
];
const CHOICES: { choice: Attribute; key: "str" | "dex" | "int"; stat: "Str" | "Dex" | "Int" }[] = [
  { choice: "strength", key: "str", stat: "Str" },
  { choice: "dexterity", key: "dex", stat: "Dex" },
  { choice: "intelligence", key: "int", stat: "Int" },
];
const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 600)}\n`);
};
const percent = (value: number, base: number): number => Math.round((value / base - 1) * 10000) / 100;

describe.skipIf(!enabled)("relabelling the attribute nodes of the search's own tree", () => {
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

  const pool = (): EvaluationPool & { size: number } => ({
    size: 1,
    async evaluateMany(candidates: readonly NodeChange[]) {
      return { status: "ok", value: pob.evaluateMany(candidates).results };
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

  async function search(cls: string, skill: string, meetRequirements: boolean, seed: number) {
    const { state } = make(cls, skill);
    const run = createOptimiserRun({ pool: pool(), graph });
    await run.start(state, { goal: "damage", timeLimitMs: SECONDS * 1000, seed, meetRequirements });
    const end = run.state.value;
    if (end.kind !== "done") throw new Error(`run ended as ${end.kind}`);
    return { base: state, result: end.result as SearchResult };
  }

  const attributeNodes = (state: BuildState): number[] =>
    [...state.allocated].filter((i) => graph.nodes[i]?.attribute);
  const counts = (state: BuildState, nodes: readonly number[]) => {
    const c = { strength: 0, dexterity: 0, intelligence: 0 };
    for (const i of nodes) c[state.attributes.get(i) ?? "strength"]++;
    return c;
  };

  /** Steps from the class start through the allocated tree, for every allocated node. */
  function distances(state: BuildState): Map<number, number> {
    const dist = new Map<number, number>();
    const queue = rootNodes(graph, state.classIndex, state.ascendancyIndex);
    for (const r of queue) dist.set(r, 0);
    for (let k = 0; k < queue.length; k++) {
      const u = queue[k] as number;
      for (let e = graph.adjStart[u] as number; e < (graph.adjStart[u + 1] as number); e++) {
        const v = graph.adjTo[e] as number;
        if (dist.has(v) || !state.allocated.has(v) || !canStep(graph, u, v)) continue;
        dist.set(v, (dist.get(u) as number) + 1);
        queue.push(v);
      }
    }
    return dist;
  }

  const damage = (s: Stats): number => s.CombinedDPS as number;

  for (const [cls, skill, offClass] of PAIRS) {
    it(`${cls} with ${skill}`, async () => {
      const label = { cls, skill };
      const without = await search(cls, skill, false, 1);
      const withPhase = await search(cls, skill, true, 1);
      const baseStats = without.result.baseStats;
      const base = without.base;
      const gap0 = attributeGaps(baseStats);

      // 1. attribute nodes of the "without" tree; overlap with the phase's own nodes
      const tree = without.result.state;
      const treeAttr = attributeNodes(tree);
      const evaluator = new PoolEvaluator(pool(), graph);
      const phase = await meetRequirements({
        space: { graph, base, fixed: new Set(), locked: new Set(), redistributable: 0 },
        evaluator,
      });
      const phaseNodes = [...(phase?.state.allocated ?? [])].filter((i) => !base.allocated.has(i));
      const phaseAttr = phaseNodes.filter((i) => graph.nodes[i]?.attribute);
      out({
        ...label,
        what: "nodes",
        baseGap: gap0,
        withoutAttributeNodes: treeAttr.length,
        withoutChoices: counts(tree, treeAttr),
        withoutNodes: tree.allocated.size - base.allocated.size,
        phaseNodes: phaseNodes.length,
        phaseAttributeNodes: phaseAttr.length,
        phaseNodesInWithout: phaseNodes.filter((i) => tree.allocated.has(i)).length,
        phaseAttributeNodesInWithout: phaseAttr.filter((i) => tree.allocated.has(i)).length,
      });

      // 2. relabel in order of distance from the class start
      const dist = distances(tree);
      const ordered = [...treeAttr].sort(
        (a, b) =>
          (dist.get(a) ?? 0) - (dist.get(b) ?? 0) ||
          (graph.nodes[a]?.id as number) - (graph.nodes[b]?.id as number),
      );
      const remaining = { ...gap0 };
      let current = tree;
      const steps: unknown[] = [];
      const ev = async (s: BuildState) =>
        (
          await evaluator.evaluate([
            {
              add: [...s.allocated].filter((i) => !base.allocated.has(i)).sort((x, y) => x - y),
              remove: [],
              attributes: Object.fromEntries([...s.attributes].filter(([i]) => !base.allocated.has(i))),
            },
          ])
        )[0] as Stats;
      for (const node of ordered) {
        if (remaining.str + remaining.dex + remaining.int === 0) break;
        const want = CHOICES.reduce((best, a) => (remaining[a.key] > remaining[best.key] ? a : best));
        const other = CHOICES.find((a) => a !== want) as (typeof CHOICES)[number];
        const labelled = setAttribute(graph, current, node, want.choice);
        const control = setAttribute(graph, current, node, other.choice);
        const [sWant, sOther] = [await ev(labelled), await ev(control)];
        const gives = (sWant[want.stat] as number) - (sOther[want.stat] as number);
        remaining[want.key] = Math.max(0, remaining[want.key] - gives);
        current = labelled;
        steps.push({ node: graph.nodes[node]?.id, dist: dist.get(node), choice: want.choice, gives });
      }
      const applied = pob.setTree({ ...treeSpecOf(graph, current, []), level: LEVEL });
      const gapAfter = attributeGaps(applied.stats);
      out({
        ...label,
        what: "relabel",
        relabelled: steps.length,
        steps,
        gapBefore: attributeGaps(without.result.stats),
        gapAfter,
        damageWithout: damage(without.result.stats),
        damageRelabelled: damage(applied.stats),
        relabelledVsWithoutPercent: percent(damage(applied.stats), damage(without.result.stats)),
        relabelledVsWithPercent: percent(damage(applied.stats), damage(withPhase.result.stats)),
        withVsWithoutPercent: percent(damage(withPhase.result.stats), damage(without.result.stats)),
        ehpRelabelledVsWithoutPercent: percent(
          applied.stats.TotalEHP as number,
          without.result.stats.TotalEHP as number,
        ),
      });

      // 3. the seed
      if (offClass) {
        const second = await search(cls, skill, true, 2);
        out({
          ...label,
          what: "seed2",
          withSeed1: damage(withPhase.result.stats),
          withSeed2: damage(second.result.stats),
          seed2VsSeed1Percent: percent(damage(second.result.stats), damage(withPhase.result.stats)),
          seed2VsWithoutPercent: percent(damage(second.result.stats), damage(without.result.stats)),
          gapSeed2: attributeGaps(second.result.stats),
          requirementsSeed2: second.result.requirements,
        });
      }
      expect(true).toBe(true);
    });
  }
});
