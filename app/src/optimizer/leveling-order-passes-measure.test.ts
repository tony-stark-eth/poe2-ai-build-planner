/**
 * Measures the two passive passes of `orderWholeTree` (backward from the full tree, forward in chunks) side by side on the real
 * PoB2 engine under Node: the three reference builds and two builds made by `createBuild` at level 90 on typical gear (a Witch
 * with Comet, a Warrior with a slam skill; the search makes their trees). Not part of the normal test run: it needs the real
 * tree export and a PoB2 clone.
 *
 *   MEASURE_PASSES=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> \
 *   [MEASURE_BUILD=druid-oracle,made-witch-comet] [ORDERM_LEVEL=90] [ORDERM_SEARCH_MS=20000] [ORDERM_WARRIOR_SKILL=Boneshatter] \
 *   node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks --testTimeout=7200000 \
 *     src/optimizer/leveling-order-passes-measure.test.ts
 *
 * With `MEASURE_PUBLISHED=<dir>` the builds are the published best builds instead: per class a file `<Class>.json` in that
 * directory (kept outside the repository) whose `result.winner` names (`id`, `ascendancy`) the entry of `result.final` that
 * holds the PoB code; the code is decoded and loaded as XML like a reference build (`MEASURE_BUILD` then lists classes).
 *
 * Per build and pass one JSON line (`what: "pass"`): the mean of the goal's figure (ratio to the full tree) over the numbers of
 * points 1..N for all points, the first 20 and the first 40; how many nodes that are not small lie within the first 20
 * points; evaluations and seconds; and the first 20 nodes (names stay in the output file, never in the repository). The figure
 * of every prefix is the one `setTree` gives on a second engine (the passive pass with the full ascendancy), not what the
 * order recorded; `recordedDiffers` counts the steps whose recorded stats the engine did not repeat (steps the engine was
 * asked about: not the nodes inside a chunk).
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { CreateBuildRequest, Stats, TreeSpec } from "../engine/protocol";
import { mapBuildInfo, treeSpecOf } from "../engine/session";
import type { BuildState } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import type { GoalOptions } from "./goal";
import {
  FallbackEvaluator,
  heldToDrop,
  orderWholeTree,
  type PassivePass,
  type WholeOrderResult,
} from "./leveling-order";
import { createMade, poolOver, searchMadeTree, startEngine } from "./measure-helpers";
import { PoolEvaluator } from "./pool-evaluator";

const env = process.env;
const enabled = Boolean(env.MEASURE_PASSES && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const dir = join(__dirname, "../../engine/reference");
const LEVEL = Number(env.ORDERM_LEVEL ?? 90);
const searchMs = Number(env.ORDERM_SEARCH_MS ?? 20000);
const REFERENCE = ["mercenary-gemling-1", "mercenary-gemling-2", "druid-oracle"];
const MADE: Record<string, CreateBuildRequest> = {
  "made-witch-comet": { className: "Witch", skill: "Comet", level: LEVEL, gear: "typical" },
  "made-warrior-slam": {
    className: "Warrior",
    skill: env.ORDERM_WARRIOR_SKILL ?? "Boneshatter",
    level: LEVEL,
    gear: "typical",
  },
};
const PUBLISHED = env.MEASURE_PUBLISHED;
const CLASSES = ["Druid", "Huntress", "Mercenary", "Monk", "Ranger", "Sorceress", "Warrior", "Witch"];
const builds = env.MEASURE_BUILD
  ? env.MEASURE_BUILD.split(",")
  : PUBLISHED
    ? CLASSES
    : [...REFERENCE, ...Object.keys(MADE)];

/** The PoB code of a class's published winner, as XML. */
function publishedXml(className: string): string {
  const file = JSON.parse(readFileSync(join(PUBLISHED as string, `${className}.json`), "utf8")) as {
    result: {
      winner: { id: string; ascendancy: string };
      final: { id: string; ascendancy: string; code: string }[];
    };
  };
  const { winner, final } = file.result;
  const entry = final.find((f) => f.id === winner.id && f.ascendancy === winner.ascendancy);
  if (!entry) throw new Error(`${className}: the winner is not among the final builds`);
  return inflateSync(Buffer.from(entry.code.replace(/-/g, "+").replace(/_/g, "/"), "base64")).toString(
    "utf8",
  );
}
const PASSES: PassivePass[] = ["backward", "forward"];

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 700)}\n`);
};
const round = (x: number, digits = 5): number => Math.round(x * 10 ** digits) / 10 ** digits;

interface Subject {
  name: string;
  pob: PobEngine;
  helper: PobEngine;
  state: BuildState;
  extras: number[];
  held: number[][];
  weaponSetNodes: Record<string, number[]>;
  level: number;
  damageKey: "CombinedDPS" | "TotalDPS";
  goal: GoalOptions;
  made?: Record<string, unknown>;
}

describe.skipIf(!enabled)("the two passive passes on the real engine", () => {
  let graph: TreeGraph;
  beforeAll(() => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
  });
  const engine = (): Promise<PobEngine> => startEngine(env.POB2_CLONE as string);
  const damageKeyOf = (stats: Stats): "CombinedDPS" | "TotalDPS" =>
    (stats.CombinedDPS ?? 0) > 0 ? "CombinedDPS" : "TotalDPS";
  const isAsc = (i: number): boolean => (graph.nodes[i]?.ascendancy ?? -1) >= 0;

  function specOf(s: Subject, state: BuildState, dropped: readonly number[] = []): TreeSpec {
    const gone = new Set(dropped.map((i) => graph.nodes[i]?.id));
    const spec = treeSpecOf(
      graph,
      state,
      s.extras.filter((id) => !gone.has(id)),
    );
    const present = new Set(spec.nodes);
    return {
      ...spec,
      level: s.level,
      weaponSetNodes: Object.fromEntries(
        Object.entries(s.weaponSetNodes).map(([set, ids]) => [set, ids.filter((id) => present.has(id))]),
      ),
    };
  }

  async function referenceSubject(name: string): Promise<Subject> {
    const [pob, helper] = [await engine(), await engine()];
    const xml = PUBLISHED ? publishedXml(name) : readFileSync(join(dir, `${name}.xml`), "utf8");
    const info = pob.loadBuild(xml);
    helper.loadBuild(xml);
    const inSets = new Set(Object.values(info.weaponSetNodes).flat());
    const mapped = mapBuildInfo(graph, {
      ...info,
      nodes: info.nodes.filter((id) => !inSets.has(id)),
      weaponSetNodes: {},
    });
    if ("error" in mapped) throw new Error(mapped.error);
    const extras = [
      ...new Set([
        ...mapped.detached.map((i) => graph.nodes[i]?.id as number),
        ...mapped.hidden.map((i) => (i >= 0 && graph.nodes[i] ? graph.nodes[i].id : i)),
        ...inSets,
      ]),
    ];
    const damageKey = damageKeyOf(info.stats);
    return {
      name,
      pob,
      helper,
      state: mapped.state,
      extras,
      held: [
        ...Object.values(info.weaponSetNodes).map((ids) =>
          ids.flatMap((id) => graph.indexById.get(id) ?? []),
        ),
        [...mapped.detached],
      ],
      weaponSetNodes: info.weaponSetNodes,
      level: info.level,
      damageKey,
      goal: { kind: "damage", damageKey },
    };
  }

  async function madeSubject(name: string): Promise<Subject> {
    const [pob, helper] = [await engine(), await engine()];
    const made = createMade(graph, pob, MADE[name] as CreateBuildRequest);
    const { info, request, extras, mapped } = made;
    if (info.skillDisabled !== null) throw new Error(`skill disabled: ${info.skillDisabled}`);
    const searched = await searchMadeTree(graph, pob, made, searchMs);
    const damageKey = damageKeyOf(info.stats);
    const subject: Subject = {
      name,
      pob,
      helper,
      state: { ...searched.state, level: LEVEL },
      extras,
      held: [[...mapped.detached]],
      weaponSetNodes: {},
      level: LEVEL,
      damageKey,
      goal: { kind: "damage", damageKey },
      made: searched.made,
    };
    helper.createBuild(request);
    const spec = specOf(subject, subject.state);
    pob.setTree(spec);
    helper.setTree(spec);
    return subject;
  }

  for (const name of builds) {
    it(name, async () => {
      const s = name in MADE ? await madeSubject(name) : await referenceSubject(name);
      const figureOf = (stats: Stats): number => (stats[s.damageKey] as number | null) ?? 0;
      const fullFigure = figureOf(s.pob.evaluate({ add: [], remove: [] }));
      const toDrop = heldToDrop(graph, s.state, s.held);
      const ascendancy = [...s.state.allocated].filter(isAsc);

      /** The tree after the first `k` passive steps, with the full ascendancy. */
      const prefixState = (order: WholeOrderResult, k: number): BuildState => {
        const allocated = new Set<number>(ascendancy);
        for (const step of order.passive.slice(0, k)) for (const i of step.nodes) allocated.add(i);
        return {
          ...s.state,
          allocated,
          attributes: new Map([...s.state.attributes].filter(([i]) => allocated.has(i))),
        };
      };
      /** The mean of the figure over the points 1..n (the figure of the largest prefix of at most p points). */
      const mean = (steps: readonly { pointsSpent: number; figure: number }[], n: number): number => {
        let sum = 0;
        let at = -1;
        for (let p = 1; p <= n; p++) {
          while (at + 1 < steps.length && (steps[at + 1] as { pointsSpent: number }).pointsSpent <= p) at++;
          // before the first step the tree is the class start with the ascendancy: the figure of the first step's start
          sum +=
            (at < 0 ? (steps[0] as { figure: number }).figure : (steps[at] as { figure: number }).figure) /
            fullFigure;
        }
        return n === 0 ? 1 : sum / n;
      };

      for (const pass of PASSES) {
        let fallbacks = 0;
        const evaluator = new FallbackEvaluator(
          new PoolEvaluator(poolOver(s.pob).pool, graph),
          s.state,
          async (state, candidate) => {
            await new Promise((done) => setTimeout(done));
            fallbacks++;
            return s.helper.setTree(specOf(s, state, candidate.remove)).stats;
          },
        );
        const t0 = performance.now();
        const order = await orderWholeTree({
          graph,
          state: s.state,
          goal: s.goal,
          evaluator,
          notOrdered: s.extras,
          held: s.held,
          pass,
        });
        const seconds = (performance.now() - t0) / 1000;

        const verified: { pointsSpent: number; figure: number }[] = [];
        let recordedDiffers = 0;
        order.passive.forEach((step, k) => {
          const state = prefixState(order, k + 1);
          const applied = s.helper.setTree(specOf(s, state, toDrop(state.allocated)));
          const figure = figureOf(applied.stats);
          verified.push({ pointsSpent: step.pointsSpent, figure });
          if (step.valued !== false && !Object.is(figure, figureOf(step.stats))) recordedDiffers++;
        });
        const total = order.passive.at(-1)?.pointsSpent ?? 0;
        const nodes = order.passive.flatMap((st) => st.nodes);
        const early = order.passive.filter((st) => st.pointsSpent <= 20).flatMap((st) => st.nodes);
        const describeNode = (i: number): string =>
          `${graph.nodes[i]?.name ?? "?"} (${graph.nodes[i]?.kind ?? "?"})`;
        out({
          what: "pass",
          build: name,
          pass,
          made: pass === "backward" ? s.made : undefined,
          passivePoints: total,
          meanAll: round(mean(verified, total)),
          mean20: round(mean(verified, Math.min(20, total))),
          mean40: round(mean(verified, Math.min(40, total))),
          pointsToFirstNotSmall:
            order.passive.find((st) => st.nodes.some((i) => graph.nodes[i]?.kind !== "small"))?.pointsSpent ??
            null,
          notSmallIn20: early.filter((i) => graph.nodes[i]?.kind !== "small").length,
          evaluations: order.evaluations,
          seconds: round(seconds, 1),
          refused: evaluator.refused,
          fallbacks,
          shortestPathSteps: order.shortestPathSteps,
          recordedDiffers,
          stopReason: order.stopReason,
          first20: early.map(describeNode),
          lastEqualsFull: Object.is((verified.at(-1) as { figure: number }).figure, fullFigure),
        });
        expect(order.stopReason).toBe("finished");
        expect(nodes).toHaveLength([...s.state.allocated].filter((i) => !isAsc(i)).length);
      }
    });
  }
});
