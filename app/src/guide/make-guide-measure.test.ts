/**
 * Measures `makeGuide` (`make.ts`) on the real PoB2 engine under Node for one build: an Infernalist Witch with Raging Spirits at
 * level 100, made by `createBuild`. The search makes the tree as the order measurement does it, then `makeGuide` runs twice on
 * that tree. Not part of the normal test run: it needs the real tree export and a PoB2 clone.
 *
 *   MEASURE_GUIDE=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> MEASURE_GUIDE_TEXT=<file.md> \
 *   [MEASURE_GUIDE_PDF=<file.pdf>] [MEASURE_HELPERS=1] [GUIDEM_SEARCH_MS=20000] node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks \
 *     src/guide/make-guide-measure.test.ts
 *
 * With `MEASURE_HELPERS=1` the build is made with helper skills and every checkpoint is asked with them; at the end the last
 * checkpoint's helper skills and damage figure are compared with what `createBuild` and `setCompanions` give for the same tree.
 *
 * Three engines: the first holds the full build and answers the order's candidates, the second calculates whole trees with
 * `setTree` (the fallback), the third answers the `checkpoint` requests one after another. The guide's text goes to
 * `MEASURE_GUIDE_TEXT`, never into the repository.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import manifest from "../engine/pob-manifest.json";
import type { CheckpointInfo, Stats } from "../engine/protocol";
import { treeSpecOf } from "../engine/session";
import { FallbackEvaluator, withHeldNodes } from "../optimizer/leveling-order";
import { createMade, poolOver, searchMadeTree, startEngine } from "../optimizer/measure-helpers";
import { orderPoints } from "../optimizer/order";
import { PoolEvaluator } from "../optimizer/pool-evaluator";
import { buildGraph } from "../tree/model";
import { type Guide, type GuideBuild, type GuideOrder, guideRequests, type OrderNode } from "./guide";
import { type GuideDeps, makeGuide } from "./make";
import { guidePdf } from "./pdf";
import { guideText } from "./text";

const env = process.env;
const enabled = Boolean(
  env.MEASURE_GUIDE && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT && env.MEASURE_GUIDE_TEXT,
);
const searchMs = Number(env.GUIDEM_SEARCH_MS ?? 20000);
const withHelpers = env.MEASURE_HELPERS === "1";

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 1500)}\n`);
};
const damageOf = (s: Stats): number | null => ((s.CombinedDPS ?? 0) > 0 ? s.CombinedDPS : s.TotalDPS);

describe.skipIf(!enabled)("makeGuide on the real engine", () => {
  it("Infernalist Witch with Raging Spirits at level 100", { timeout: 3 * 60 * 60 * 1000 }, async () => {
    const graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
    const clone = env.POB2_CLONE as string;
    const [pob, helper, cp] = [await startEngine(clone), await startEngine(clone), await startEngine(clone)];
    const request = {
      className: "Witch",
      ascendancyName: "Infernalist",
      skill: env.MEASURE_SKILL ?? "Raging Spirits",
      level: 100,
      gear: "typical",
      ...(withHelpers && { companions: true }),
    } as const;
    const made = createMade(graph, pob, request);
    const skill = { id: made.request.skill, name: env.MEASURE_SKILL ?? "Raging Spirits" };
    out({
      what: "skill",
      skill,
      skillDisabled: made.info.skillDisabled,
      TotalDPS: made.info.stats.TotalDPS,
      CombinedDPS: made.info.stats.CombinedDPS,
      gearTier: made.info.gearTier,
      supports: made.info.supports.map((x) => x.name),
    });
    const figure = damageOf(made.info.stats);
    if (made.info.skillDisabled !== null || !figure) {
      out({ what: "stopped", reason: "the skill gives no damage figure" });
      return;
    }

    // the order measurement's search: the same forced node of the Infernalist
    const searched = await searchMadeTree(graph, pob, made, searchMs, [17754]);
    const state = { ...searched.state, level: 100 };
    const spec = treeSpecOf(graph, state, made.extras);
    const full = { ...spec, level: 100 };
    pob.setTree(full);
    helper.createBuild(made.request);
    helper.setTree(full);
    cp.createBuild(made.request);

    const deps = (ledger: {
      answers: CheckpointInfo[];
      /** The same requests without `questsUpTo`: what the guide gave before quest rewards counted by area level. */
      without?: CheckpointInfo[];
      checkpointMs: number;
      startedAt: number;
    }): GuideDeps => ({
      graph,
      state,
      build: {
        className: "Witch",
        ascendancyName: "Infernalist",
        level: 100,
        skill,
        gearTier: "typical",
        exclude: [],
        goal: "Damage",
        ...(withHelpers && { companions: { exclude: [] } }),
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
        const t = performance.now();
        ledger.startedAt = t;
        const value: CheckpointInfo[] = [];
        const without: CheckpointInfo[] = [];
        for (const r of list) {
          await new Promise((done) => setTimeout(done));
          const { questsUpTo: _unused, ...plain } = r;
          without.push(cp.checkpoint(plain));
          value.push(cp.checkpoint(r));
          options.onProgress?.(value.length, list.length);
        }
        ledger.answers = value;
        ledger.without = without;
        ledger.checkpointMs = performance.now() - t;
        return { status: "ok", value };
      },
    });

    const runs: Array<{ text: string; row: Record<string, unknown> }> = [];
    let firstGuide: Guide | null = null;
    for (const label of ["first", "second"]) {
      const ledger = {
        answers: [] as CheckpointInfo[],
        without: undefined as CheckpointInfo[] | undefined,
        checkpointMs: 0,
        startedAt: 0,
      };
      const t0 = performance.now();
      const result = await makeGuide(deps(ledger));
      const total = performance.now() - t0;
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      const { guide } = result;
      firstGuide ??= guide;
      const text = guideText(guide);
      runs.push({
        text,
        row: {
          what: "guide",
          run: label,
          nodes: state.allocated.size + made.extras.length,
          passiveNodes: guide.sections.reduce((n, s) => n + s.passiveNodes.length, 0),
          ascendancyNodes: guide.sections.reduce((n, s) => n + s.ascendancyNodes.length, 0),
          notOrdered: guide.notOrdered.length,
          checkpoints: guide.sections.map((s) => ({ level: s.level, label: s.label })),
          orderMs: Math.round(ledger.startedAt - t0),
          checkpointMs: Math.round(ledger.checkpointMs),
          totalMs: Math.round(total),
          order: result.order,
          header: guide.header,
          assumptions: guide.assumptions,
          textBytes: text.length,
          notes: guide.sections.flatMap((s) => s.notes.map((n) => ({ level: s.level, note: n }))),
          questsComparison: guide.sections.map((s, i) => {
            const part = (a: CheckpointInfo | undefined) =>
              a && {
                Spirit: a.stats.Spirit,
                Fire: a.stats.FireResist,
                Cold: a.stats.ColdResist,
                Lightning: a.stats.LightningResist,
                Life: a.stats.Life,
                damage: damageOf(a.stats),
                helpers: (a.companions ?? []).map((c) => c.name),
                quests: a.quests,
              };
            return { level: s.level, before: part(ledger.without?.[i]), after: part(ledger.answers[i]) };
          }),
          sections: guide.sections.map((s, i) => ({
            level: s.level,
            points: s.points,
            counted: ledger.answers[i]?.counted,
            unknownNodes: ledger.answers[i]?.unknownNodes,
            damage: s.answer ? damageOf(s.answer.stats) : null,
            skillUsable: s.answer?.skillUsable,
            gemLevel: s.answer?.gemLevel,
            supports: s.answer?.supports.map((x) => x.name),
            nodesPassive: s.passiveNodes.length,
            nodesAscendancy: s.ascendancyNodes.length,
          })),
        },
      });
    }
    const [a, b] = runs as [(typeof runs)[number], (typeof runs)[number]];
    writeFileSync(env.MEASURE_GUIDE_TEXT as string, a.text);
    if (env.MEASURE_GUIDE_PDF) writeFileSync(env.MEASURE_GUIDE_PDF, guidePdf(firstGuide as Guide).bytes);
    const attributeNodes = (firstGuide as Guide).sections
      .flatMap((x) => x.passiveNodes)
      .filter((n) => n.name === "Attribute");
    if (withHelpers) {
      // what the app would show for the same tree: a made build with helper skills, the tree set, the helper skills chosen again
      const lastAnswer = (firstGuide as Guide).sections.at(-1)?.answer;
      helper.createBuild(made.request);
      helper.setTree(full);
      const plain = helper.setCompanions([]); // the made build's own support gems, as chosen for the level-100 start tree
      const repicked = helper.setSupports([]); // the support gems chosen again for this tree, as Apply does
      const again = helper.setCompanions([]);
      const ids = (list: Array<{ id: string }> | undefined | null) => (list ?? []).map((c) => c.id);
      out({
        what: "compare-last-checkpoint",
        guideHelpers: ids(lastAnswer?.helpers),
        buildHelpers: ids(again.companions),
        sameHelpers: ids(lastAnswer?.helpers).join() === ids(again.companions).join(),
        guideDamage: lastAnswer ? damageOf(lastAnswer.stats) : null,
        buildDamage: damageOf(again.stats),
        buildDamageWithoutRepick: damageOf(plain.stats),
        buildDamageAfterSupportsOnly: damageOf(repicked.stats),
        guideSupports: lastAnswer?.supports.map((x) => x.id),
        buildSupports: again.supports.map((x) => x.id),
        guideGemLevel: lastAnswer?.gemLevel,
        buildGemLevel: again.skillGroups.find((g) => g.index === again.mainSkillGroup)?.gemLevel,
      });
    }
    out({
      ...a.row,
      helpers: withHelpers,
      identical: a.text === b.text,
      secondMs: { orderMs: b.row.orderMs, checkpointMs: b.row.checkpointMs, totalMs: b.row.totalMs },
      stateAttributeChoices: state.attributes.size,
      attributeNodesInGuide: attributeNodes.length,
      attributeNodesWithChoice: attributeNodes.filter((n) => n.attribute !== undefined).length,
      search: searched.made,
      skillDamageAtCreate: figure,
    });
    expect(b.text).toBe(a.text);

    // the forward order for the same tree (numbers only): orderPoints from the class start, the ascendancy in the passive pass
    const forwardEvaluator = withHeldNodes(
      new FallbackEvaluator(new PoolEvaluator(poolOver(pob).pool, graph), state, async (tree, candidate) => {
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
      }),
      graph,
      state,
      [[...made.mapped.detached]],
    );
    const tF = performance.now();
    const forward = await orderPoints({
      graph,
      from: { ...state, allocated: new Set(), attributes: new Map() },
      to: state,
      engine: state,
      passiveWithAscendancy: true,
      goal: {
        kind: "damage",
        damageKey: (pob.evaluate({ add: [], remove: [] }).CombinedDPS ?? 0) > 0 ? "CombinedDPS" : "TotalDPS",
      },
      evaluator: forwardEvaluator,
    });
    const forwardMs = performance.now() - tF;
    const isAsc = (i: number): boolean => (graph.nodes[i]?.ascendancy ?? -1) >= 0;
    const nodeOf = (i: number): OrderNode => {
      const n = graph.nodes[i];
      const attribute = state.attributes.get(i);
      return {
        id: n?.id ?? -1,
        name: n?.name ?? "Unknown node",
        kind: n?.kind ?? "small",
        ...(attribute !== undefined && { attribute }),
      };
    };
    const clicks = [...forward.passive, ...forward.ascendancy].flatMap((x) => [...x.nodes]);
    const forwardOrder: GuideOrder = {
      passive: clicks.filter((i) => !isAsc(i)).map(nodeOf),
      ascendancy: clicks.filter(isAsc).map(nodeOf),
      notOrdered: [],
    };
    const g = firstGuide as Guide;
    const build: GuideBuild = {
      className: "Witch",
      ascendancyName: "Infernalist",
      level: 100,
      skill,
      gearTier: "typical",
      exclude: [],
      goal: "Damage",
    };
    const requests = guideRequests({
      order: forwardOrder,
      checkpoints: g.sections.map((x) => ({ level: x.level, label: x.label })),
      points: g.sections.map((x) => ({ ...x.points, assumed: [] })),
      build,
      pack: { rules: JSON.parse(await pob.rules()) },
    });
    const tC = performance.now();
    const forwardAnswers: CheckpointInfo[] = [];
    for (const r of requests) {
      await new Promise((done) => setTimeout(done));
      forwardAnswers.push(cp.checkpoint(r));
    }
    out({
      what: "forward",
      forwardOrderMs: Math.round(forwardMs),
      forwardCheckpointMs: Math.round(performance.now() - tC),
      evaluations: forward.evaluations,
      passiveNodes: forwardOrder.passive.length,
      ascendancyNodes: forwardOrder.ascendancy.length,
      firstNodes: clicks
        .slice(0, 18)
        .map((i) => `${nodeOf(i).name}${nodeOf(i).attribute ? `: ${nodeOf(i).attribute}` : ""}`),
      damage: g.sections.map((x, i) => ({
        level: x.level,
        backward: x.answer ? damageOf(x.answer.stats) : null,
        forward: damageOf((forwardAnswers[i] as CheckpointInfo).stats),
        forwardCounted: (forwardAnswers[i] as CheckpointInfo).counted.used,
      })),
    });
  });
});
