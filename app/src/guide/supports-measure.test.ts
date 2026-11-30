/**
 * Measures what `prefer` (`prefer.ts`) does to the leveling guide on the real PoB2 engine under Node: one made build at level 100
 * with the search's tree; `makeGuide` runs once with the finished build's Support Gems, and every checkpoint is answered twice,
 * without `prefer` (before) and with it (after). Per step the Support Gems and the damage figure, the gems that leave and come back,
 * and every fall of the figure between two steps. Not part of the normal test run.
 *
 *   MEASURE_SUPPORTS=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> MEASURE_CLASS=Witch MEASURE_ASC=Infernalist \
 *   MEASURE_SKILL=<skill name> [MEASURE_FORCE=17754] [MEASURE_WITHIN=0.03,0.05,0.10] [GUIDEM_SEARCH_MS=8000] node --stack-size=4000 node_modules/vitest/vitest.mjs run \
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

    const finishedIds = finished.map((x) => x.id);
    const before: CheckpointInfo[] = [];
    const withins = (env.MEASURE_WITHIN ?? "0.05").split(",").map(Number);
    const chains = new Map<number, CheckpointInfo[]>(withins.map((w) => [w, []]));
    const afters = new Map<number, CheckpointInfo[]>(withins.map((w) => [w, []]));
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
          const { prefer, preferWithin: _within, ...plain } = r;
          levels.push(r.level);
          prefers.push(prefer);
          before.push(cp.checkpoint(plain));
          for (const [w, chain] of chains) {
            // the chain: the step before's gems in its order, then the finished build's gems not in the list
            const own = r.prefer !== undefined;
            const before1 = chain.at(-1);
            const list3 = [...(before1 ? before1.supports.map((x) => x.id) : [])];
            for (const g of finishedIds) if (!list3.includes(g)) list3.push(g);
            chain.push(cp.checkpoint(own ? { ...r, prefer: list3, preferWithin: w } : r));
          }
          for (const [w, list2] of afters)
            list2.push(cp.checkpoint(r.prefer ? { ...r, preferWithin: w } : r));
          options.onProgress?.(before.length, list.length);
        }
        return { status: "ok", value: afters.get(withins[0] as number) as CheckpointInfo[] };
      },
    };
    const result = await makeGuide(deps);
    expect(result.status).toBe("ok");

    const names = (a: CheckpointInfo) => a.supports.map((s) => s.name);
    const falls = (figures: (number | null)[]) =>
      figures.flatMap((b, i) => {
        const a = figures[i - 1];
        return a && b && b < a ? [{ from: levels[i - 1], to: levels[i], was: a, now: b }] : [];
      });
    const greedy = before.map((a) => damageOf(a.stats));
    out({
      what: "greedy",
      className,
      skill: skill.name,
      levels,
      supports: before.map(names),
      figures: greedy,
      churn: churn(before.map((a) => a.supports.map((x) => x.id))),
      falls: falls(greedy),
    });
    for (const [kind, map] of [
      ["result", afters],
      ["chain", chains],
    ] as const)
      for (const [w, after] of map) {
        const figures = after.map((a) => damageOf(a.stats));
        const below = figures.map((f, i) => {
          const g = greedy[i];
          return f && g ? (1 - f / g) * 100 : null;
        });
        const counted = below.filter((x): x is number => x !== null);
        out({
          what: kind,
          within: w,
          className,
          skill: skill.name,
          prefers: prefers.map((p) => p?.length ?? 0),
          supports: after.map(names),
          figures,
          percentBelowGreedy: below,
          maxBelow: Math.max(0, ...counted),
          meanBelow: counted.reduce((n, x) => n + x, 0) / Math.max(1, counted.length),
          churn: churn(after.map((a) => a.supports.map((x) => x.id))),
          falls: falls(figures),
        });
      }
  });
});
