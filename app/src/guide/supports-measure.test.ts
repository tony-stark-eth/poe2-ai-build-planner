/**
 * Measures what `prefer` (`prefer.ts`) does to the leveling guide on the real PoB2 engine under Node: one made build at level 100
 * with the search's tree; `makeGuide` runs once with the finished build's Support Gems, and every checkpoint is answered twice,
 * without `prefer` (before) and with it (after). Per step the Support Gems and the damage figure, the gems that leave and come back,
 * and every fall of the figure between two steps. Not part of the normal test run.
 *
 *   MEASURE_SUPPORTS=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> MEASURE_CLASS=Witch MEASURE_ASC=Infernalist \
 *   MEASURE_SKILL=<skill name> [MEASURE_FORCE=17754] [GUIDEM_SEARCH_MS=8000] node --stack-size=4000 node_modules/vitest/vitest.mjs run \
 *     --pool=forks src/guide/supports-measure.test.ts
 */
import { appendFileSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import manifest from "../engine/pob-manifest.json";
import type { CheckpointInfo, Stats } from "../engine/protocol";
import { treeSpecOf } from "../engine/session";
import { createMade, poolOver, searchMadeTree, startEngine } from "../optimizer/measure-helpers";
import { PoolEvaluator } from "../optimizer/pool-evaluator";
import { buildGraph } from "../tree/model";
import { endgamePenaltyOf, fitRequest } from "./fit";
import { type GuideDeps, makeGuide } from "./make";

const env = process.env;
const enabled = Boolean(
  env.MEASURE_SUPPORTS && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT && env.MEASURE_SKILL,
);
const damageOf = (s: Stats): number | null => ((s.CombinedDPS ?? 0) > 0 ? s.CombinedDPS : s.TotalDPS);
const out = (row: Record<string, unknown>): void => {
  appendFileSync(env.MEASURE_OUT as string, `${JSON.stringify(row)}\n`);
};

/** The gems that leave between steps and the ones that come back later, for one list of steps. */
function churn(lists: string[][]): { left: number; returned: number } {
  let left = 0;
  let returned = 0;
  const gone = new Set<string>();
  lists.forEach((now, i) => {
    for (const id of now) if (gone.delete(id)) returned++;
    const before = lists[i - 1] ?? [];
    for (const id of before)
      if (!now.includes(id)) {
        left++;
        gone.add(id);
      }
  });
  return { left, returned };
}

describe.skipIf(!enabled)("prefer on the real engine", () => {
  it("before and after", { timeout: 2 * 60 * 60 * 1000 }, async () => {
    const graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
    const clone = env.POB2_CLONE as string;
    const [pob, helper, cp] = [await startEngine(clone), await startEngine(clone), await startEngine(clone)];
    const className = env.MEASURE_CLASS ?? "Witch";
    const ascendancyName = env.MEASURE_ASC ?? "Infernalist";
    const made = createMade(graph, pob, {
      className,
      ascendancyName,
      skill: env.MEASURE_SKILL as string,
      level: 100,
      gear: "typical",
    });
    const skill = { id: made.request.skill, name: env.MEASURE_SKILL as string };
    const searched = await searchMadeTree(
      graph,
      pob,
      made,
      Number(env.GUIDEM_SEARCH_MS ?? 8000),
      env.MEASURE_FORCE ? [Number(env.MEASURE_FORCE)] : undefined,
    );
    const state = { ...searched.state, level: 100 };
    const full = { ...treeSpecOf(graph, state, made.extras), level: 100 };
    pob.setTree(full);
    helper.createBuild(made.request);
    helper.setTree(full);
    cp.createBuild(made.request);
    // the finished build's Support Gems as the app has them after the fit: the checkpoint request of the full tree at level 100
    const finished = cp.checkpoint(
      fitRequest({
        className,
        ascendancyName,
        level: 100,
        nodes: full.nodes,
        attributeChoices: full.attributeChoices,
        tier: "typical",
        exclude: [],
        companions: null,
        resistancePenalty: endgamePenaltyOf(pob.rules()),
      }),
    ).supports;
    out({
      what: "finished",
      className,
      skill: skill.name,
      supports: finished.map((s) => `${s.name} (T${s.tier})`),
    });

    const before: CheckpointInfo[] = [];
    const after: CheckpointInfo[] = [];
    const levels: number[] = [];
    const prefers: (string[] | undefined)[] = [];
    const deps: GuideDeps = {
      graph,
      state,
      build: {
        className,
        ascendancyName,
        level: 100,
        skill,
        gearTier: "typical",
        exclude: [],
        goal: "Damage",
        supports: finished.map((s) => ({ id: s.id, tier: s.tier })),
      },
      goal: {
        kind: "damage",
        damageKey: (pob.evaluate({ add: [], remove: [] }).CombinedDPS ?? 0) > 0 ? "CombinedDPS" : "TotalDPS",
      },
      pin: manifest,
      appVersion: "0.0.0-test",
      engineId: "eeee0000ffff1111",
      notOrdered: made.extras,
      held: [[...made.mapped.detached]],
      evaluator: new PoolEvaluator(poolOver(pob).pool, graph),
      verify: async (tree, candidate) => {
        await new Promise((done) => setTimeout(done));
        const gone = new Set(candidate.remove.map((i) => graph.nodes[i]?.id));
        return helper.setTree({
          ...treeSpecOf(
            graph,
            tree,
            made.extras.filter((id) => !gone.has(id)),
          ),
          level: 100,
        }).stats;
      },
      rules: async () => pob.rules(),
      skillRules: async (id) => pob.skillRules(id),
      checkpoints: async (list, options) => {
        for (const r of list) {
          await new Promise((done) => setTimeout(done));
          const { prefer, ...plain } = r;
          levels.push(r.level);
          prefers.push(prefer);
          before.push(cp.checkpoint(plain));
          after.push(cp.checkpoint(r));
          options.onProgress?.(after.length, list.length);
        }
        return { status: "ok", value: after };
      },
    };
    const result = await makeGuide(deps);
    expect(result.status).toBe("ok");

    const names = (a: CheckpointInfo) => a.supports.map((s) => s.name);
    const steps = levels.map((level, i) => ({
      level,
      prefer: prefers[i]?.length ?? 0,
      usable:
        (before[i] as CheckpointInfo).skillDisabled === null ||
        (before[i] as CheckpointInfo).skillDisabled === undefined,
      beforeSupports: names(before[i] as CheckpointInfo),
      beforeFigure: damageOf((before[i] as CheckpointInfo).stats),
      afterSupports: names(after[i] as CheckpointInfo),
      afterFigure: damageOf((after[i] as CheckpointInfo).stats),
    }));
    const falls = (key: "beforeFigure" | "afterFigure") =>
      steps.flatMap((s, i) => {
        const p = steps[i - 1];
        const a = p?.[key];
        const b = s[key];
        return p && a && b && b < a ? [{ from: p.level, to: s.level, was: a, now: b }] : [];
      });
    out({
      what: "result",
      className,
      skill: skill.name,
      steps,
      churnBefore: churn(before.map((a) => a.supports.map((s) => s.id))),
      churnAfter: churn(after.map((a) => a.supports.map((s) => s.id))),
      fallsBefore: falls("beforeFigure"),
      fallsAfter: falls("afterFigure"),
      lastEqual:
        JSON.stringify((before.at(-1) as CheckpointInfo).supports) ===
        JSON.stringify((after.at(-1) as CheckpointInfo).supports),
    });
  });
});
