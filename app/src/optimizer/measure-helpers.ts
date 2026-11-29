/**
 * What the measurements on the real engine share (`leveling-order-measure.test.ts`, `../guide/make-guide-measure.test.ts`):
 * starting an engine under Node, a pool-shaped object over one engine, and a made build with a searched tree.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PobEngine } from "../engine/host";
import type { CreateBuildRequest, NodeChange } from "../engine/protocol";
import { mapBuildInfo } from "../engine/session";
import { allocateNodes, type BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { computeReach, pathTo, UNREACHED } from "../tree/path";
import { nodeCost, pointsOf } from "../tree/rules";
import type { EvaluationPool } from "./pool-evaluator";
import { createOptimiserRun } from "./run";

/** A PoB2 engine from a clone, as the engine tests start one. */
export async function startEngine(clone: string): Promise<PobEngine> {
  const loader = join(__dirname, "../../engine/node/load.mjs");
  const { pobEngine } = (await import(/* @vite-ignore */ loader)) as {
    pobEngine: (o: { clone: string; manifest: unknown }) => Promise<{ pob: PobEngine }>;
  };
  const manifest = JSON.parse(readFileSync(join(__dirname, "../engine/pob-manifest.json"), "utf8"));
  return (await pobEngine({ clone, manifest })).pob;
}

/** A pool-shaped object over one engine; counts candidates, refusals and their reasons. */
export function poolOver(pob: PobEngine) {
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

/** A build the engine made (`createBuild`) with its tree mapped onto the graph. */
export interface MadeBuild {
  request: CreateBuildRequest;
  info: ReturnType<PobEngine["createBuild"]>;
  mapped: Exclude<ReturnType<typeof mapBuildInfo>, { error: string }>;
  /** PoB2 ids the build holds that the state does not. */
  extras: number[];
}

/** Makes the build on `pob` (the skill by its name) and maps it; throws when the skill is unknown or the tree does not map. */
export function createMade(graph: TreeGraph, pob: PobEngine, named: CreateBuildRequest): MadeBuild {
  const skill = pob.listSkills().find((x) => x.name === named.skill);
  if (!skill) throw new Error(`no skill named ${named.skill}`);
  const request = { ...named, skill: skill.id };
  const info = pob.createBuild(request);
  const mapped = mapBuildInfo(graph, info);
  if ("error" in mapped) throw new Error(mapped.error);
  const extras = [
    ...mapped.detached.map((i) => graph.nodes[i]?.id as number),
    ...mapped.hidden.map((i) => (i >= 0 && graph.nodes[i] ? graph.nodes[i].id : i)),
  ];
  return { request, info, mapped, extras };
}

/**
 * The search's tree for a made build (`searchMs` of search on `pob`, which holds the made build). With `force`, the nodes that
 * grant a skill are put in the ascendancy by hand, then as many of the search's own ascendancy nodes as the eight points allow
 * (the search never takes such a node: the calculator cannot add it).
 */
export async function searchMadeTree(
  graph: TreeGraph,
  pob: PobEngine,
  made: MadeBuild,
  searchMs: number,
  force?: number[],
): Promise<{ state: BuildState; made: Record<string, unknown> }> {
  const { info, mapped } = made;
  const free = new Set(info.points.freeNodes.flatMap((id) => graph.indexById.get(id) ?? []));
  const start = pointsOf(graph, mapped.state, [], new Set(), { extra: info.points.extra, free });
  const { pool } = poolOver(pob);
  const run = createOptimiserRun({ pool, graph });
  const startedAt = performance.now();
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
  const used = pointsOf(graph, state, [], new Set(), { extra: info.points.extra, free });
  const out: Record<string, unknown> = {
    searchMs,
    searchNodes: state.allocated.size,
    searchElapsedMs: Math.round(performance.now() - startedAt),
    searchStopReason: end.result.stopReason,
    searchEvaluations: end.result.evaluations,
    baseNodes: mapped.state.allocated.size,
    limits: { passive: start.passive.max, ascendancy: start.ascendancy.max },
    baseUsed: { passive: start.passive.used, ascendancy: start.ascendancy.used },
    searchUsed: { passive: used.passive.used, ascendancy: used.ascendancy.used },
    searchAscendancyNodes: [...state.allocated].filter((i) => (graph.nodes[i]?.ascendancy ?? -1) >= 0).length,
    requirements: end.result.requirements ? JSON.stringify(end.result.requirements).slice(0, 600) : null,
  };
  if (force) {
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
    out.forced = force;
    out.ascendancyPoints = ascUsed(state);
  }
  return { state, made: out };
}
