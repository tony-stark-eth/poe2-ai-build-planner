import { computed, type Signal, signal } from "@preact/signals";
import { appStore } from "../data/kv";
import { PoolEvaluator } from "../optimizer/pool-evaluator";
import { createHeat, type PowerSource } from "../ui/heat";
import {
  build,
  classJump,
  clearTargets,
  detachedActive,
  enginePoints,
  forgetDetachedClear,
  graph,
  history,
  importedDetached,
  reach,
  selected,
  weaponSetIndices,
} from "../ui/state";
import { loadPobFiles, type PobFilesProgress } from "./files";
import { detectPoolSize, EnginePool, type NodePowerResult, type Outcome, type SlotStatus } from "./pool";
import type { PowerStat } from "./protocol";
import { createSession, type PoolLike, type StartProgress } from "./session";
import { spawnEngineWorker } from "./spawn";

declare global {
  interface Window {
    /** Test hook: replaces the engine start (Playwright fakes the engine without the network). */
    __plannerEngine?: (onProgress: (p: StartProgress) => void) => Promise<PoolLike>;
  }
}

/** How the app's own engine start went, for the debug panel. */
export interface AppEngineStart {
  /** Time to read the files (cache or network), in ms. */
  readMs: number;
  files: { total: number; cached: number; bytes: number };
  /** Time of EnginePool.start, in ms. */
  totalMs: number;
  workers: number;
  /** Reads the pool's status when called, so the first load shows up once there was one. */
  status: () => SlotStatus[];
}

/** Set once the app's real engine has started; stays undefined with the test hook. */
export const appEngineStart: Signal<AppEngineStart | undefined> = signal(undefined);

async function startRealPool(onProgress: (p: StartProgress) => void): Promise<PoolLike> {
  const hook = window.__plannerEngine;
  if (hook) return hook(onProgress);
  const readStart = performance.now();
  let last: PobFilesProgress | undefined;
  const files = await loadPobFiles({
    onProgress: (p) => {
      last = p;
      onProgress({ done: p.done, total: p.total });
    },
  });
  const readMs = performance.now() - readStart;
  onProgress("start");
  const startedAt = performance.now();
  const pool = await EnginePool.start({ createWorker: spawnEngineWorker, files, size: detectPoolSize() });
  appEngineStart.value = {
    readMs,
    files: { total: last?.total ?? 0, cached: last?.cached ?? 0, bytes: last?.bytes ?? 0 },
    totalMs: performance.now() - startedAt,
    workers: pool.size,
    status: () => pool.status(),
  };
  return pool;
}

export const session = createSession({
  graph,
  history,
  startPool: startRealPool,
  store: appStore,
  weaponSets: weaponSetIndices,
  detached: importedDetached,
  detachedActive,
  points: enginePoints,
  clipboard: typeof navigator === "undefined" ? undefined : navigator.clipboard,
  onImported: () => {
    selected.value = -1;
    clearTargets();
    classJump.value++;
    forgetDetachedClear();
  },
});

/**
 * What the heat map asks of the pool beyond the session's `PoolLike`. The real pool and the fakes of the tests offer
 * these methods or not; without `nodePower` the heat map is not offered.
 */
export interface PowerPool {
  nodePower?(stat: PowerStat, nodeIds?: readonly number[]): Promise<Outcome<NodePowerResult>>;
  /** Groups of PoB2 node ids that have the same effect (one calculation serves the group). */
  powerGroups?(): Promise<Outcome<number[][]>>;
}

const powerPool = (): (PoolLike & PowerPool) | null => session.evaluationPool();

/** True when a build is loaded and the pool can calculate the power of nodes. */
export const heatAvailable = computed(
  () => session.stats.value !== null && typeof powerPool()?.nodePower === "function",
);

function changed(): Error {
  return new Error("The build changed while node power was calculated");
}

/** Nodes the heat map gives a value when the pool cannot say which ones are alike: each one for itself. */
function candidateNodes(): number[][] {
  const g = graph.peek();
  const b = build.peek();
  if (!g || !b) return [];
  const own = b.ascendancyIndex;
  const out: number[][] = [];
  g.nodes.forEach((node, i) => {
    if (b.allocated.has(i) || node.kind === "classStart" || node.ascendancyStart || node.attribute) return;
    if (node.stats.length === 0) return;
    if (node.ascendancy !== -1 && node.ascendancy !== own) return;
    out.push([i]);
  });
  return out;
}

const powerSource: PowerSource = {
  async groups(signal) {
    const pool = powerPool();
    const g = graph.peek();
    if (!pool || !g) return null;
    if (!pool.powerGroups) return candidateNodes();
    const outcome = await pool.powerGroups();
    if (signal.aborted) return null;
    if (outcome.status !== "ok") throw changed();
    return outcome.value.map((ids) => ids.flatMap((id) => g.indexById.get(id) ?? []));
  },
  async power(stat, indices, withAttributes, signal) {
    const pool = powerPool();
    const g = graph.peek();
    if (!pool?.nodePower || !g) return null;
    const nodePower = pool.nodePower.bind(pool);
    const evaluator = new PoolEvaluator(
      {
        nodePower,
        evaluateMany: () => Promise.reject(new Error("The heat map does not evaluate trees")),
      },
      g,
    );
    const answer = await evaluator.nodePower(stat, indices, signal);
    if (!answer) return null;
    return {
      base: answer.base[stat],
      power: answer.power,
      attributes: withAttributes ? answer.attributes : null,
    };
  },
};

/** The heat map of node value: the mode the player chose and the values as far as they are calculated. */
export const heat = createHeat({
  graph,
  reach,
  stats: session.stats,
  busy: computed(() => {
    const kind = session.engine.value.kind;
    return kind === "calculating" || kind === "starting";
  }),
  source: powerSource,
});
