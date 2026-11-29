/**
 * Measures the optimiser run on the real PoB2 engine under Node, on the reference builds. Not part of the normal test run:
 * it needs the real tree export, a PoB2 clone and minutes of time.
 *
 *   MEASURE_SEARCH=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> \
 *   [MEASURE_BUILD=<name>] [MEASURE_LIMITS=20000,60000] [MEASURE_SCENARIOS=a,b] [MEASURE_GOALS=damage,defence] [MEASURE_KEEP=0.9] [MEASURE_REQ=1] \
 *   node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks \
 *     --poolOptions.forks.execArgv=--stack-size=4000 --testTimeout=3600000 src/optimizer/search-measure.test.ts
 *
 * Why Vitest: the search is TypeScript with extensionless imports, which plain Node does not run; Vitest runs it unchanged
 * next to the engine host (`engine/node/load.mjs`). One JSON line per measurement goes to MEASURE_OUT.
 *
 * What it does per build: loads the build into one engine, maps it onto the app's tree, then runs `createOptimiserRun` with
 * a pool-shaped object over that engine. Weapon-set nodes, detached nodes and nodes the tree does not show stay as the
 * build holds them: outside the state, never taken (`locked`), sent along on every setTree. The state's level is set so that the
 * point limits of the search (level - 1 + 24 maxima, the app's own count of the state) leave the free points PoB2 reports.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { BuildInfo, NodeChange, Stats, TreeSpec } from "../engine/protocol";
import { mapBuildInfo, treeSpecOf } from "../engine/session";
import { type BuildState, deallocationPreview, points, setLevel } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { pointsOf } from "../tree/rules";
import type { GoalKind } from "./goal";
import { type EvaluationPool, PoolEvaluator } from "./pool-evaluator";
import { attributeGaps } from "./requirements";
import { createOptimiserRun, type RunState } from "./run";
import type { SearchResult } from "./search";

const env = process.env;
const enabled = Boolean(env.MEASURE_SEARCH && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const dir = join(__dirname, "../../engine/reference");
const BUILDS = ["mercenary-gemling-1", "mercenary-gemling-2", "druid-oracle"];
const builds = env.MEASURE_BUILD ? env.MEASURE_BUILD.split(",") : BUILDS;
const limits = (env.MEASURE_LIMITS ?? "20000,60000").split(",").map(Number);
const scenarios = (env.MEASURE_SCENARIOS ?? "a,b").split(",");
const goals = (env.MEASURE_GOALS ?? "damage,defence").split(",") as GoalKind[];
const MOVE = 15;
const meetRequirements = env.MEASURE_REQ === "1";
const keep = env.MEASURE_KEEP ? Number(env.MEASURE_KEEP) : undefined;
/** MEASURE_CANDIDATES=1: one search hands out up to three proposals; the rows list them. */
const candidates = env.MEASURE_CANDIDATES === "1";

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 400)}\n`);
};
const mb = (bytes: number): number => Math.round(bytes / 1048576);
const percent = (value: number, base: number): number => Math.round((value / base - 1) * 10000) / 100;

interface Loaded {
  pob: PobEngine;
  info: BuildInfo;
  state: BuildState;
  /** Node ids the engine holds that the state does not (detached, hidden, weapon-set nodes). */
  extras: number[];
  locked: Set<number>;
  lockedGroups: Set<number>[];
  weaponSetNodes: Record<string, number[]>;
  pobFree: number;
  figure: (stats: Stats) => number;
  /** The figure of the other side: defence for a damage goal, damage for a defence goal. */
  other: (stats: Stats) => number;
}

describe.skipIf(!enabled)("the optimiser run on the real engine", () => {
  let graph: TreeGraph;
  beforeAll(() => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
  });

  async function engine(): Promise<PobEngine> {
    const loader = join(__dirname, "../../engine/node/load.mjs");
    const { pobEngine } = (await import(/* @vite-ignore */ loader)) as {
      pobEngine: (o: { clone: string; manifest: unknown }) => Promise<{ pob: PobEngine }>;
    };
    const manifest = JSON.parse(readFileSync(join(__dirname, "../engine/pob-manifest.json"), "utf8"));
    return (await pobEngine({ clone: env.POB2_CLONE as string, manifest })).pob;
  }

  function memory(pob: PobEngine) {
    return { wasmMB: mb(pob.engine.memoryBytes()), luaMB: mb(pob.engine.luaKb() * 1024) };
  }

  /** A pool-shaped object over one engine; counts evaluations and refusals and logs memory every 500 evaluations. */
  function poolOver(pob: PobEngine, tag: Record<string, unknown>) {
    const counters = {
      evaluations: 0,
      refused: 0,
      powerNodes: 0,
      powerMs: 0,
      reasons: {} as Record<string, number>,
    };
    const pool: EvaluationPool & { size: number } = {
      size: 1,
      async evaluateMany(candidates: readonly NodeChange[]) {
        const before = Math.floor(counters.evaluations / 500);
        const answer = pob.evaluateMany(candidates);
        counters.evaluations += candidates.length;
        counters.refused += answer.results.filter((r) => r === null).length;
        for (const e of answer.errors) {
          const reason = e.message.replace(/\d+/g, "N").slice(0, 90);
          counters.reasons[reason] = (counters.reasons[reason] ?? 0) + 1;
        }
        if (Math.floor(counters.evaluations / 500) > before)
          out({ ...tag, what: "memory", evaluations: counters.evaluations, ...memory(pob) });
        return { status: "ok", value: answer.results };
      },
      async nodePower(stat, nodeIds, options) {
        const t = performance.now();
        const value = pob.nodePower(stat, nodeIds, options?.attributes);
        counters.powerNodes += nodeIds?.length ?? 0;
        counters.powerMs += performance.now() - t;
        return { status: "ok", value };
      },
      async powerGroups() {
        return { status: "ok", value: pob.powerGroups().groups };
      },
    };
    return { pool, counters };
  }

  function load(pob: PobEngine, name: string, goal: GoalKind): Loaded {
    const xml = readFileSync(join(dir, `${name}.xml`), "utf8");
    const info = pob.loadBuild(xml);
    const weaponSetNodes = info.weaponSetNodes;
    const inSets = new Set(Object.values(weaponSetNodes).flat());
    // the weapon-set nodes are left out of the state: the app's tree code counts them as ordinary points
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
    const lockedGroups = Object.values(weaponSetNodes).map(
      (ids) => new Set(ids.map((id) => graph.indexById.get(id)).filter((i): i is number => i !== undefined)),
    );
    const locked = new Set<number>(mapped.detached);
    for (const id of extras) {
      const i = graph.indexById.get(id);
      if (i !== undefined) locked.add(i);
    }
    const [used, , w1, w2, , max] = pob.engine.call("countPoints").split(",").map(Number) as number[];
    const charged = (used as number) - Math.min(w1 as number, w2 as number);
    const pobFree = (max as number) - charged;
    // the level that makes the search's limit (level - 1 + 24 minus its own count) equal PoB2's free points
    const appUsed = points(graph, mapped.state).passive.used;
    const level = Math.max(1, Math.min(100, pobFree + appUsed - 23));
    const state = setLevel(mapped.state, level);
    const damageKey = (info.stats.CombinedDPS ?? 0) > 0 ? "CombinedDPS" : "TotalDPS";
    const figure = (stats: Stats): number => (goal === "defence" ? stats.TotalEHP : stats[damageKey]) ?? 0;
    const other = (stats: Stats): number => (goal === "defence" ? stats[damageKey] : stats.TotalEHP) ?? 0;
    return { pob, info, state, extras, locked, lockedGroups, weaponSetNodes, pobFree, figure, other };
  }

  const specOf = (l: Loaded, state: BuildState): TreeSpec => {
    const spec = treeSpecOf(graph, state, l.extras);
    const present = new Set(spec.nodes);
    return {
      ...spec,
      level: l.info.level,
      weaponSetNodes: Object.fromEntries(
        Object.entries(l.weaponSetNodes).map(([set, ids]) => [set, ids.filter((id) => present.has(id))]),
      ),
    };
  };

  for (const name of builds) {
    describe(name, () => {
      let pob: PobEngine;
      beforeAll(async () => {
        pob = await engine();
      });

      it("the state of the loaded build gives the engine's numbers and point counts", () => {
        const l = load(pob, name, "damage");
        const { pool } = poolOver(pob, { build: name });
        return new PoolEvaluator(pool, graph).evaluate([{ add: [], remove: [] }]).then(([stats]) => {
          expect(stats).toEqual(l.info.stats);
          const app = points(graph, l.state);
          const [used, ascUsed, w1, w2, extra, max] = pob.engine.call("countPoints").split(",").map(Number);
          out({
            build: name,
            what: "check",
            emptyCandidateEqualsEngine: true,
            stateNodes: l.state.allocated.size,
            extras: l.extras.length,
            weaponSetNodes: Object.values(l.weaponSetNodes).flat().length,
            detachedOrHidden: l.extras.length - new Set(Object.values(l.weaponSetNodes).flat()).size,
            pob: { used, ascUsed, w1, w2, extra, max, free: l.pobFree },
            appPassive: app.passive,
            appAscendancy: app.ascendancy,
            stateLevel: l.state.level,
            appFree: app.passive.max - app.passive.used,
            appWithEngineExtras: pointsOf(graph, l.state, [], new Set(), {
              extra: extra as number,
              free: new Set(),
            }).passive,
          });
        });
      });

      for (const goal of goals) {
        for (const scenario of scenarios) {
          for (const limit of limits) {
            it(`${scenario} ${goal} ${limit / 1000}s`, async () => {
              const l = load(pob, name, goal);
              let base = l.state;
              const originalFigure = l.figure(l.info.stats);
              const tag = { build: name, goal, scenario, limitMs: limit };
              const { pool, counters } = poolOver(pob, tag);
              const evaluator = new PoolEvaluator(pool, graph);
              const dropped: number[] = [];
              if (scenario === "b") {
                // take 15 passive points off: repeatedly the leaf branch whose removal loses least of the goal figure
                const removed = new Set<number>();
                const original = base;
                while (removed.size < MOVE) {
                  const options = new Map<string, number[]>();
                  for (const i of original.allocated) {
                    if (removed.has(i) || l.locked.has(i)) continue;
                    const group = [...deallocationPreview(graph, original, i)];
                    const all = new Set([...removed, ...group]);
                    if (group.some((g) => graph.nodes[g]?.ascendancy !== -1)) continue;
                    if (all.size > MOVE || all.size === removed.size) continue;
                    options.set([...all].sort((x, y) => x - y).join(","), [...all]);
                  }
                  const list = [...options.values()].filter((r) => r.length <= 3 + removed.size);
                  if (list.length === 0) break;
                  const answers = await evaluator.evaluate(list.map((remove) => ({ add: [], remove })));
                  let best = -1;
                  let bestFigure = Number.NEGATIVE_INFINITY;
                  answers.forEach((s, k) => {
                    const f = s ? l.figure(s) : Number.NEGATIVE_INFINITY;
                    if (f > bestFigure) {
                      bestFigure = f;
                      best = k;
                    }
                  });
                  if (best < 0) break;
                  for (const i of list[best] as number[]) removed.add(i);
                }
                dropped.push(...removed);
                const allocated = new Set([...original.allocated].filter((i) => !removed.has(i)));
                const attributes = new Map([...original.attributes].filter(([i]) => allocated.has(i)));
                base = { ...original, allocated, attributes };
                // the engine now holds the reduced build
                const reduced = pob.setTree(specOf(l, base));
                expect(reduced.unknownNodes).toEqual([]);
                counters.evaluations = 0;
                counters.refused = 0;
                counters.reasons = {};
              }
              // the free points of the reduced build, for the search's limit
              const [used, , w1, w2, , max] = pob.engine
                .call("countPoints")
                .split(",")
                .map(Number) as number[];
              const free = (max as number) - ((used as number) - Math.min(w1 as number, w2 as number));
              base = setLevel(base, Math.max(1, Math.min(100, free + points(graph, base).passive.used - 23)));
              const baseFigure = l.figure(pob.evaluate({ add: [], remove: [] }));
              out({
                ...tag,
                what: "start",
                ...memory(pob),
                baseFigure,
                originalFigure,
                free,
                removedPoints: dropped.length,
              });

              const run = createOptimiserRun({ pool, graph });
              let searchingAt: number | null = null;
              const startedAt = performance.now();
              const stop = run.state.subscribe((s: RunState) => {
                if (s.kind === "searching" && searchingAt === null) {
                  searchingAt = performance.now();
                  out({
                    ...tag,
                    what: "prepared",
                    preparingMs: Math.round(searchingAt - startedAt),
                    powerNodes: counters.powerNodes,
                    ...memory(pob),
                  });
                }
              });
              await run.start(base, {
                goal,
                timeLimitMs: limit,
                redistributable: scenario === "a" ? MOVE : 0,
                locked: l.locked,
                lockedGroups: l.lockedGroups,
                seed: 1,
                ...(keep !== undefined && { keep }),
                ...(candidates && { candidates }),
                ...(meetRequirements && { meetRequirements }),
              });
              stop();
              const end = run.state.value;
              const elapsed = performance.now() - startedAt;
              if (end.kind !== "done") {
                out({
                  ...tag,
                  what: "run",
                  kind: end.kind,
                  message: end.kind === "error" ? end.message : undefined,
                });
                throw new Error(`run ended as ${end.kind}`);
              }
              const result: SearchResult = end.result;
              const searched = elapsed - ((searchingAt ?? startedAt) - startedAt);
              // verification: the result tree through setTree gives the numbers the search reported
              const spec = specOf(l, result.state);
              const applied = pob.setTree(spec);
              const differing = (Object.keys(applied.stats) as (keyof Stats)[]).filter(
                (k) => !Object.is(applied.stats[k], result.stats[k]),
              );
              const dropIds = [...base.allocated]
                .filter((i) => !result.state.allocated.has(i))
                .map((i) => graph.nodes[i]?.id);
              const addIds = [...result.state.allocated]
                .filter((i) => !base.allocated.has(i))
                .map((i) => graph.nodes[i]?.id);
              const baseF = l.figure(result.baseStats);
              out({
                ...tag,
                what: "result",
                baseFigure: baseF,
                originalFigure,
                greedyFigure: l.figure(result.baselineStats),
                greedyPercent: percent(l.figure(result.baselineStats), baseF),
                endFigure: l.figure(result.stats),
                endPercent: percent(l.figure(result.stats), baseF),
                otherEndPercent: percent(l.other(result.stats), l.other(result.baseStats)),
                keep,
                candidates,
                overshootMs: Math.round(elapsed - limit),
                proposals: result.candidates?.map((c) => ({
                  kind: c.kind,
                  damagePercent: percent(l.figure(c.stats), baseF),
                  otherPercent: percent(l.other(c.stats), l.other(result.baseStats)),
                  nodes: [...c.state.allocated].filter((i) => !base.allocated.has(i)).length,
                })),
                meetRequirements,
                gapBefore: attributeGaps(l.info.stats),
                gapEnd: attributeGaps(result.stats),
                requirements: result.requirements,
                endVsOriginalPercent:
                  scenario === "b" ? percent(l.figure(result.stats), originalFigure) : undefined,
                evaluations: result.evaluations,
                evaluationsPerSecond: Math.round(result.evaluations / (searched / 1000)),
                searchSeconds: Math.round(searched) / 1000,
                preparingMs: Math.round((searchingAt ?? startedAt) - startedAt),
                powerNodes: counters.powerNodes,
                stopReason: result.stopReason,
                refused: counters.refused,
                refusedReasons: counters.reasons,
                taken: result.taken.length,
                dropped: result.dropped.length,
                verified: differing.length === 0,
                differingKeys: differing.map((k) => `${k} ${result.stats[k]} vs ${applied.stats[k]}`),
                addIds,
                dropIds,
                ...memory(pob),
              });
              // back to the build as loaded for the next run
              const restored = pob.loadBuild(readFileSync(join(dir, `${name}.xml`), "utf8"));
              expect(restored.stats).toEqual(l.info.stats);
              expect(differing).toEqual([]);
            });
          }
        }
      }
    });
  }
});
