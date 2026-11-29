/**
 * Measures the order of all points of a tree (`leveling-order.ts`) on the real PoB2 engine under Node: the three reference
 * builds and two builds made by `createBuild` (the search makes their tree; one holds an ascendancy node that grants a
 * skill, one has no ascendancy). Not part of the normal test run: it needs the real tree export and a PoB2 clone.
 *
 *   MEASURE_ORDER=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> \
 *   [MEASURE_BUILD=mercenary-gemling-1,made-infernalist,made-ranger] [ORDERM_LEVEL=90] [ORDERM_SEARCH_MS=20000] [ORDERM_SKIP_FALLBACK=1] \
 *   node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks --testTimeout=7200000 \
 *     src/optimizer/leveling-order-measure.test.ts
 *
 * Two engines per build: the first holds the full build and answers the order's candidates; the second (the pool's
 * "helper") calculates whole trees with `setTree`: for the candidates the first refuses (the fallback) and for the check
 * of every prefix. One JSON line per build (`what: "order"`), with the figures of the order run with the fallback and of the
 * run without it (`fast`), and of the alternative, the backward order (from the full tree, repeatedly remove the leaf
 * whose removal loses least; the reversed list is the order).
 *
 * The check of a prefix: the tree of the first k steps (the passive pass with the full ascendancy; the ascendancy pass on
 * the full passive tree) goes through `setTree` on the second engine. PoB2's `countPoints` (used, ascendancy used) must
 * differ from its count for the full tree by what the app's count differs (`pointsOf`), and the goal figure must equal the
 * one the order recorded for that step. The quality figure is the mean of the goal figure over the points 1..N (the
 * figure of the largest prefix of at most p points), relative to the full tree.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { CreateBuildRequest, NodeChange, Stats, TreeSpec } from "../engine/protocol";
import { mapBuildInfo, treeSpecOf } from "../engine/session";
import { allocateNodes, type BuildState, deallocationPreview } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { computeReach, pathTo, UNREACHED } from "../tree/path";
import { nodeCost, pointsOf } from "../tree/rules";
import { skillGranters } from "./anchors";
import { createGoal, type GoalOptions } from "./goal";
import {
  FallbackEvaluator,
  heldToDrop,
  orderWholeTree,
  type WholeOrderResult,
  withHeldNodes,
} from "./leveling-order";
import { type EvaluationPool, PoolEvaluator } from "./pool-evaluator";
import { createOptimiserRun } from "./run";
import type { Candidate, Evaluator } from "./types";

const env = process.env;
const enabled = Boolean(env.MEASURE_ORDER && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const dir = join(__dirname, "../../engine/reference");
const LEVEL = Number(env.ORDERM_LEVEL ?? 90);
const searchMs = Number(env.ORDERM_SEARCH_MS ?? 20000);
const REFERENCE = ["mercenary-gemling-1", "mercenary-gemling-2", "druid-oracle"];
const MADE: Record<string, { request: CreateBuildRequest; force?: number[] }> = {
  // Infernalist: "Loyal Hellhound" (node 17754) grants a skill
  "made-infernalist": {
    request: {
      className: "Witch",
      ascendancyName: "Infernalist",
      skill: "Fireball",
      level: LEVEL,
      gear: "typical",
    },
    force: [17754],
  },
  "made-ranger": {
    request: { className: "Ranger", skill: "Lightning Arrow", level: LEVEL, gear: "typical" },
  },
};
const builds = env.MEASURE_BUILD ? env.MEASURE_BUILD.split(",") : [...REFERENCE, ...Object.keys(MADE)];

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 600)}\n`);
};
const round = (x: number, digits = 5): number => Math.round(x * 10 ** digits) / 10 ** digits;

interface Subject {
  name: string;
  /** Holds the full build; answers the order's candidates. */
  pob: PobEngine;
  /** Calculates whole trees (fallback and check). */
  helper: PobEngine;
  state: BuildState;
  /** PoB2 ids the build holds that the state does not. */
  extras: number[];
  /** The nodes of `extras` the tree knows (graph indices): weapon-set and detached nodes. */
  held: number[][];
  /** Nodes the build holds that are connected to nothing the tree knows (graph indices). */
  detached: number[];
  weaponSetNodes: Record<string, number[]>;
  level: number;
  damageKey: "CombinedDPS" | "TotalDPS";
  goal: GoalOptions;
  /** What the made build did before the order (search, forced nodes). */
  made?: Record<string, unknown>;
}

describe.skipIf(!enabled)("the order of all points on the real engine", () => {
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

  /** A pool-shaped object over one engine; counts candidates, refusals and their reasons. */
  function poolOver(pob: PobEngine) {
    const counters = {
      evaluations: 0,
      refused: 0,
      reasons: {} as Record<string, number>,
      ms: 0,
      samples: [] as unknown[],
    };
    const pool: EvaluationPool & { size: number } = {
      size: 1,
      async evaluateMany(candidates: readonly NodeChange[]) {
        const t = performance.now();
        const answer = pob.evaluateMany(candidates);
        counters.ms += performance.now() - t;
        counters.evaluations += candidates.length;
        counters.refused += answer.results.filter((r) => r === null).length;
        for (const e of answer.errors.slice(0, 1)) {
          if (!(counters.samples.length >= 3))
            counters.samples.push({ message: e.message.slice(0, 600), remove: candidates[e.index]?.remove });
        }
        for (const e of answer.errors) {
          const reason = e.message.replace(/\d+/g, "N").slice(0, 100);
          counters.reasons[reason] = (counters.reasons[reason] ?? 0) + 1;
        }
        return { status: "ok", value: answer.results };
      },
      async nodePower(stat, nodeIds, options) {
        return { status: "ok", value: pob.nodePower(stat, nodeIds, options?.attributes) };
      },
      async powerGroups() {
        return { status: "ok", value: pob.powerGroups().groups };
      },
    };
    return { pool, counters };
  }

  const figureOf = (s: Subject, stats: Stats): number => (stats[s.damageKey] as number | null) ?? 0;
  const damageKeyOf = (stats: Stats): "CombinedDPS" | "TotalDPS" =>
    (stats.CombinedDPS ?? 0) > 0 ? "CombinedDPS" : "TotalDPS";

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
    const xml = readFileSync(join(dir, `${name}.xml`), "utf8");
    const info = pob.loadBuild(xml);
    helper.loadBuild(xml);
    const inSets = new Set(Object.values(info.weaponSetNodes).flat());
    // the weapon-set nodes are left out of the state, as in search-measure.test.ts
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
      detached: [...mapped.detached],
      weaponSetNodes: info.weaponSetNodes,
      level: info.level,
      damageKey,
      goal: { kind: "damage", damageKey },
    };
  }

  async function madeSubject(name: string): Promise<Subject> {
    const { request: named, force } = MADE[name] as (typeof MADE)[string];
    const [pob, helper] = [await engine(), await engine()];
    const skill = pob.listSkills().find((x) => x.name === named.skill);
    if (!skill) throw new Error(`no skill named ${named.skill}`);
    const request = { ...named, skill: skill.id };
    const info = pob.createBuild(request);
    if (info.skillDisabled !== null) throw new Error(`skill disabled: ${info.skillDisabled}`);
    const mapped = mapBuildInfo(graph, info);
    if ("error" in mapped) throw new Error(mapped.error);
    const extras = [
      ...mapped.detached.map((i) => graph.nodes[i]?.id as number),
      ...mapped.hidden.map((i) => (i >= 0 && graph.nodes[i] ? graph.nodes[i].id : i)),
    ];
    const free = new Set(info.points.freeNodes.flatMap((id) => graph.indexById.get(id) ?? []));
    const start = pointsOf(graph, mapped.state, [], new Set(), { extra: info.points.extra, free });
    const { pool } = poolOver(pob);
    const run = createOptimiserRun({ pool, graph });
    await run.start(mapped.state, {
      goal: "damage",
      redistributable: 0,
      locked: new Set<number>(mapped.detached),
      limits: { passive: start.passive.max, ascendancy: start.ascendancy.max },
      timeLimitMs: searchMs,
      candidates: false,
      meetRequirements: true,
      seed: 1,
    });
    const end = run.state.value;
    if (end.kind !== "done") throw new Error(`the search ended as ${end.kind}`);
    let state = end.result.state;
    const made: Record<string, unknown> = { searchMs, searchNodes: state.allocated.size };
    if (force) {
      // the search never takes a node that grants a skill (the calculator cannot add it): put the forced nodes in the
      // ascendancy, then as many of the search's own ascendancy nodes as the eight points allow
      const searchAsc = [...state.allocated].filter((i) => (graph.nodes[i]?.ascendancy ?? -1) >= 0);
      let current: BuildState = {
        ...state,
        allocated: new Set([...state.allocated].filter((i) => !searchAsc.includes(i))),
        attributes: new Map(),
      };
      current = {
        ...current,
        attributes: new Map([...state.attributes].filter(([i]) => current.allocated.has(i))),
      };
      const ascUsed = (st: BuildState): number =>
        [...st.allocated]
          .filter((i) => (graph.nodes[i]?.ascendancy ?? -1) >= 0)
          .reduce((n, i) => n + nodeCost(graph, i), 0);
      const take = (target: number): void => {
        const reach = computeReach(graph, current);
        if ((reach.cost[target] as number) === UNREACHED) return;
        const path = pathTo(reach, target);
        if (!path) return;
        const next = allocateNodes(graph, current, path);
        if (ascUsed(next) <= 8) current = next;
      };
      for (const id of force) take(graph.indexById.get(id) as number);
      for (const i of searchAsc) take(i);
      state = current;
      made.forced = force;
      made.ascendancyPoints = ascUsed(state);
    }
    const damageKey = damageKeyOf(info.stats);
    const subject: Subject = {
      name,
      pob,
      helper,
      state: { ...state, level: LEVEL },
      extras,
      held: [[...mapped.detached]],
      detached: [...mapped.detached],
      weaponSetNodes: {},
      level: LEVEL,
      damageKey,
      goal: { kind: "damage", damageKey },
      made,
    };
    // both engines hold the same full build: the search's tree on the made build
    helper.createBuild(request);
    const spec = specOf(subject, subject.state);
    pob.setTree(spec);
    helper.setTree(spec);
    return subject;
  }

  /** The tree after the first `k` steps of the passive pass, then of the ascendancy pass. */
  function prefixState(s: Subject, order: WholeOrderResult, k: number): BuildState {
    const isAsc = (i: number): boolean => (graph.nodes[i]?.ascendancy ?? -1) >= 0;
    const steps = [...order.passive, ...order.ascendancy];
    const allocated = new Set<number>(k <= order.passive.length ? [...s.state.allocated].filter(isAsc) : []);
    if (k > order.passive.length) for (const i of s.state.allocated) if (!isAsc(i)) allocated.add(i);
    for (const step of steps.slice(0, k)) for (const i of step.nodes) allocated.add(i);
    return {
      ...s.state,
      allocated,
      attributes: new Map([...s.state.attributes].filter(([i]) => allocated.has(i))),
    };
  }

  /** Figures over the points 1..total: the figure of the largest prefix of at most p points, relative to the full tree. */
  function quality(
    steps: readonly { pointsSpent: number; figure: number }[],
    full: number,
    total: number,
    startFigure: number,
  ): number {
    let sum = 0;
    let at = -1;
    for (let p = 1; p <= total; p++) {
      while (at + 1 < steps.length && (steps[at + 1] as { pointsSpent: number }).pointsSpent <= p) at++;
      sum += (at < 0 ? startFigure : (steps[at] as { figure: number }).figure) / full;
    }
    return total === 0 ? 1 : sum / total;
  }

  /** The alternative: from the full tree remove the leaf whose removal loses least; the reversed list is the order. */
  async function backward(
    s: Subject,
    evaluator: Evaluator,
    full: Stats,
  ): Promise<{ passive: BackStep[]; ascendancy: BackStep[]; evaluations: number }> {
    const goal = createGoal({ ...s.goal, constraints: false }, full);
    const isAsc = (i: number): boolean => (graph.nodes[i]?.ascendancy ?? -1) >= 0;
    let evaluations = 0;
    const run = async (part: (i: number) => boolean): Promise<BackStep[]> => {
      let state = s.state;
      const removed: { node: number; after: Stats | null }[] = [];
      for (;;) {
        const leaves = [...state.allocated]
          .filter((i) => part(i))
          .sort((a, b) => a - b)
          .filter((i) => deallocationPreview(graph, state, i).size === 1);
        if (leaves.length === 0) break;
        const candidates: Candidate[] = leaves.map((i) => ({
          add: [],
          remove: [...s.state.allocated]
            .filter((j) => !state.allocated.has(j) || j === i)
            .sort((a, b) => a - b),
        }));
        const answers = await evaluator.evaluate(candidates);
        evaluations += leaves.length;
        let best = -1;
        let bestScore = Number.NEGATIVE_INFINITY;
        answers.forEach((a, k) => {
          const score = a ? (goal.score(a) ?? Number.NEGATIVE_INFINITY) : Number.NEGATIVE_INFINITY;
          if (score > bestScore) {
            bestScore = score;
            best = k;
          }
        });
        if (best < 0) best = 0;
        const node = leaves[best] as number;
        removed.push({ node, after: answers[best] ?? null });
        const allocated = new Set(state.allocated);
        allocated.delete(node);
        state = {
          ...state,
          allocated,
          attributes: new Map([...state.attributes].filter(([i]) => allocated.has(i))),
        };
      }
      // forward step i takes the node removed at position N+1-i; its tree is the one after the removals before that
      const n = removed.length;
      const steps: BackStep[] = [];
      let spent = 0;
      for (let i = 1; i <= n; i++) {
        const r = removed[n - i] as { node: number; after: Stats | null };
        spent += nodeCost(graph, r.node);
        // the tree after taking r.node is the tree before removing it: the answer of the removal before, or the full tree
        const stats = n - i - 1 >= 0 ? (removed[n - i - 1] as { after: Stats | null }).after : full;
        steps.push({ nodes: [r.node], pointsSpent: spent, stats });
      }
      return steps;
    };
    const passive = await run((i) => !isAsc(i));
    const ascendancy = await run(isAsc);
    return { passive, ascendancy, evaluations };
  }
  interface BackStep {
    nodes: number[];
    pointsSpent: number;
    stats: Stats | null;
  }

  for (const name of builds) {
    it(name, async () => {
      const s = name in MADE ? await madeSubject(name) : await referenceSubject(name);
      const full = s.pob.evaluate({ add: [], remove: [] });
      const fullFigure = figureOf(s, full);
      // PoB2's count for the full tree (used, ascendancy used), and the app's
      // PoB2's count: the points it charges (used minus the weapon sets' shared part) and the ascendancy's
      const count = (pob: PobEngine): { used: number; asc: number; extra: number } => {
        const [used, asc, w1, w2, extra] = pob.engine.call("countPoints").split(",").map(Number) as number[];
        return {
          used: (used as number) - Math.min(w1 as number, w2 as number),
          asc: asc as number,
          extra: extra as number,
        };
      };
      const fullPob = count(s.pob);
      const inSets = new Set(Object.values(s.weaponSetNodes).flat());
      const setIndices = Object.values(s.weaponSetNodes).map(
        (ids) => new Set(ids.flatMap((id) => graph.indexById.get(id) ?? [])),
      );
      const allSet = new Set([...setIndices].flatMap((x) => [...x]));
      const detached = s.detached.filter((i) => !allSet.has(i));
      // the app's count of a prefix, with the held nodes that are still connected
      const appCount = (state: BuildState, dropped: readonly number[]): { used: number; asc: number } => {
        const gone = new Set(dropped);
        const p = pointsOf(
          graph,
          state,
          setIndices.map((x) => new Set([...x].filter((i) => !gone.has(i)))),
          new Set(detached.filter((i) => !gone.has(i))),
          { extra: fullPob.extra, free: new Set() },
        );
        return { used: p.passive.used, asc: p.ascendancy.used };
      };
      const toDrop = heldToDrop(graph, s.state, s.held);
      const fullApp = appCount(s.state, []);
      void inSets;
      const grantNodes = skillGranters(graph, s.state.allocated);
      const notOrdered = s.extras;
      const nodeCount = s.state.allocated.size;

      // 1. without the fallback: how often does the engine refuse?
      const fast = poolOver(s.pob);
      const t0 = performance.now();
      const fastOrder = await orderWholeTree({
        graph,
        state: s.state,
        goal: s.goal,
        evaluator: new PoolEvaluator(fast.pool, graph),
        notOrdered,
        held: s.held,
      });
      const fastMs = performance.now() - t0;

      if (env.ORDERM_ONLY_FAST === "1") {
        out({
          what: "fast",
          build: name,
          held: s.held.flat().map((i) => graph.nodes[i]?.id),
          extras: s.extras,
          refused: fast.counters.refused,
          samples: fast.counters.samples,
          stateIds: [...s.state.allocated].map((i) => graph.nodes[i]?.id),
        });
        return;
      }
      // 2. with it: the calculation of the whole tree on the second engine for the refused ones
      const withFallback = poolOver(s.pob);
      let verifyMs = 0;
      const fallback = new FallbackEvaluator(
        new PoolEvaluator(withFallback.pool, graph),
        s.state,
        async (state, candidate) => {
          // let the test runner's messages through: the engine calls block the event loop
          await new Promise((done) => setTimeout(done));
          const t = performance.now();
          try {
            return s.helper.setTree(specOf(s, state, candidate.remove)).stats;
          } finally {
            verifyMs += performance.now() - t;
          }
        },
      );
      const t1 = performance.now();
      const order = await orderWholeTree({
        graph,
        state: s.state,
        goal: s.goal,
        evaluator: fallback,
        notOrdered,
        held: s.held,
      });
      const ms = performance.now() - t1;

      // 3. the check of every prefix on the second engine
      const steps = [...order.passive, ...order.ascendancy];
      const startFigure = figureOf(s, order.startStats as Stats);
      let differing = 0;
      let countDiffers = 0;
      let worst = 0;
      const tCheck = performance.now();
      const verified: number[] = [];
      for (let k = 1; k <= steps.length; k++) {
        const state = prefixState(s, order, k);
        const dropped = toDrop(state.allocated);
        const applied = s.helper.setTree(specOf(s, state, dropped));
        const pobCount = count(s.helper);
        const app = appCount(state, dropped);
        // the engine's count of the full tree is the reference: what the app does not know (hidden nodes) is a constant
        if (
          pobCount.used - fullPob.used !== app.used - fullApp.used ||
          pobCount.asc - fullPob.asc !== app.asc - fullApp.asc
        )
          countDiffers++;
        const figure = figureOf(s, applied.stats);
        verified.push(figure);
        const recorded = figureOf(s, (steps[k - 1] as { stats: Stats }).stats);
        if (!Object.is(figure, recorded)) {
          differing++;
          worst = Math.max(worst, Math.abs(figure - recorded) / Math.max(figure, 1e-9));
        }
      }
      const checkMs = performance.now() - tCheck;
      // the last prefix is the full tree
      const lastFigure = verified[verified.length - 1] as number;

      // quality (passive pass; and the ascendancy pass on its own)
      const passiveSteps = order.passive.map((st) => ({
        pointsSpent: st.pointsSpent,
        figure: figureOf(s, st.stats),
      }));
      const ascSteps = order.ascendancy.map((st) => ({
        pointsSpent: st.pointsSpent,
        figure: figureOf(s, st.stats),
      }));
      const passiveTotal = order.passive.at(-1)?.pointsSpent ?? 0;
      const ascTotal = order.ascendancy.at(-1)?.pointsSpent ?? 0;
      const passiveVerified = order.passive.map((st, k) => ({
        pointsSpent: st.pointsSpent,
        figure: verified[k] as number,
      }));
      const qualityForward = quality(passiveSteps, fullFigure, passiveTotal, startFigure);
      const qualityForwardVerified = quality(passiveVerified, fullFigure, passiveTotal, startFigure);
      const qualityForwardAsc = quality(ascSteps, fullFigure, ascTotal, fullFigure);

      // 4. the alternative
      const tB = performance.now();
      const back = await backward(
        s,
        withHeldNodes(
          new FallbackEvaluator(
            new PoolEvaluator(poolOver(s.pob).pool, graph),
            s.state,
            async (state, candidate) => {
              await new Promise((done) => setTimeout(done));
              return s.helper.setTree(specOf(s, state, candidate.remove)).stats;
            },
          ),
          graph,
          s.state,
          s.held,
        ),
        full,
      );
      const backMs = performance.now() - tB;
      const backFigures = (list: BackStep[]) =>
        list.map((st) => ({ pointsSpent: st.pointsSpent, figure: st.stats ? figureOf(s, st.stats) : 0 }));
      // the start of the backward passive order is the class start with the full ascendancy: its first removal's tree
      const qualityBackward = quality(backFigures(back.passive), fullFigure, passiveTotal, startFigure);
      const qualityBackwardAsc = quality(backFigures(back.ascendancy), fullFigure, ascTotal, fullFigure);
      const sameSteps = back.passive.length === order.passive.length;

      out({
        what: "order",
        build: name,
        made: s.made,
        nodes: nodeCount,
        passivePoints: passiveTotal,
        ascendancyPoints: ascTotal,
        steps: steps.length,
        passiveSteps: order.passive.length,
        ascendancySteps: order.ascendancy.length,
        evaluations: order.evaluations,
        refused: fallback.refused,
        fallbacks: fallback.fallbacks,
        shortestPathSteps: order.shortestPathSteps,
        ms: Math.round(ms),
        fallbackMs: Math.round(verifyMs),
        notOrdered: order.notOrdered.length,
        grantsSkillNodes: grantNodes.length,
        stopReason: order.stopReason,
        prefixesChecked: steps.length,
        prefixesDiffering: differing,
        worstRelativeDifference: round(worst),
        prefixCountDiffers: countDiffers,
        checkMs: Math.round(checkMs),
        fullCountMatches: fullApp.used === fullPob.used && fullApp.asc === fullPob.asc,
        fullCount: { pob: fullPob, app: fullApp },
        heldNodes: s.held.flat().length,
        lastPrefixEqualsFull: Object.is(lastFigure, fullFigure),
        fast: {
          evaluations: fastOrder.evaluations,
          refusedCandidates: fast.counters.refused,
          reasons: fast.counters.reasons,
          samples: fast.counters.samples,
          shortestPathSteps: fastOrder.shortestPathSteps,
          ms: Math.round(fastMs),
          sameOrderAsFallback:
            JSON.stringify([...fastOrder.passive, ...fastOrder.ascendancy].map((x) => x.nodes)) ===
            JSON.stringify(steps.map((x) => x.nodes)),
        },
        quality: {
          forward: round(qualityForward),
          forwardVerified: round(qualityForwardVerified),
          backward: round(qualityBackward),
          forwardAscendancy: round(qualityForwardAsc),
          backwardAscendancy: round(qualityBackwardAsc),
          startRelative: round(startFigure / fullFigure),
        },
        backward: {
          evaluations: back.evaluations,
          ms: Math.round(backMs),
          steps: back.passive.length,
          sameSteps,
        },
      });
      expect(order.stopReason).toBe("finished");
      expect(steps.flatMap((x) => x.nodes)).toHaveLength(nodeCount);
    });
  }
});
