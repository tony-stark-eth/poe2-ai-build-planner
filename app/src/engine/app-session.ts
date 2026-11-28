import { computed, effect, type Signal, signal } from "@preact/signals";
import { appStore } from "../data/kv";
import { heldKeystones } from "../optimizer/anchors";
import { type EvaluationPool, PoolEvaluator } from "../optimizer/pool-evaluator";
import { PriorCache, treeKeyOf } from "../optimizer/prior-cache";
import { createPriorJob } from "../optimizer/prior-job";
import { recordPrior } from "../timings";
import { record } from "../tree/history";
import type { TreeGraph } from "../tree/model";
import { createHeat, type PowerSource } from "../ui/heat";
import { createOptimise } from "../ui/optimise";
import { NO_PINS, pins } from "../ui/pins";
import {
  build,
  classJump,
  clearTargets,
  detachedActive,
  detachedIndices,
  enginePoints,
  extraPoints,
  forgetDetachedClear,
  graph,
  history,
  importedDetached,
  points,
  proposalPreview,
  reach,
  selected,
  weaponSetIndices,
} from "../ui/state";
import { createEngineFileStore, loadPobFiles, type PobFilesProgress } from "./files";
import { POB_MANIFEST } from "./manifest";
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
  const pool = await EnginePool.start({
    createWorker: spawnEngineWorker,
    files,
    size: detectPoolSize(),
    usableCache: { store: createEngineFileStore(), key: POB_MANIFEST.commit },
  });
  appEngineStart.value = {
    readMs,
    files: { total: last?.total ?? 0, cached: last?.cached ?? 0, bytes: last?.bytes ?? 0 },
    totalMs: performance.now() - startedAt,
    workers: pool.size,
    status: () => pool.status(),
  };
  return pool;
}

/** Counts the imports and new builds: node values never carry over from one build to another. */
let buildSeq = 0;

export const session = createSession({
  graph,
  history,
  startPool: startRealPool,
  store: appStore,
  weaponSets: weaponSetIndices,
  detached: importedDetached,
  detachedActive,
  points: enginePoints,
  extraPoints,
  clipboard: typeof navigator === "undefined" ? undefined : navigator.clipboard,
  onBuildCreated: () => {
    buildSeq++;
    if (optimiseAvailable.peek()) optimise.open();
  },
  onImported: () => {
    buildSeq++;
    selected.value = -1;
    clearTargets();
    classJump.value++;
    forgetDetachedClear();
    pins.value = NO_PINS;
  },
});

/**
 * What the heat map asks of the pool beyond the session's `PoolLike`. The real pool and the fakes of the tests offer
 * these methods or not; without `nodePower` the heat map is not offered.
 */
export interface PowerPool {
  nodePower?(
    stat: PowerStat,
    nodeIds?: readonly number[],
    options?: { attributes?: boolean },
  ): Promise<Outcome<NodePowerResult>>;
  /** Groups of PoB2 node ids that have the same effect (one calculation serves the group). */
  powerGroups?(): Promise<Outcome<number[][]>>;
}

const powerPool = (): (PoolLike & PowerPool) | null => session.evaluationPool();

/** True when a build is loaded and the pool can calculate the power of nodes. */
export const heatAvailable = computed(
  () => session.stats.value !== null && typeof powerPool()?.nodePower === "function",
);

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

const unsupported = () => Promise.reject(new Error("The engine pool does not offer this"));

let cached: { pool: object; graph: object; evaluator: PoolEvaluator } | null = null;

/** One evaluator over the started pool and the tree; methods the pool lacks (fakes) reject. */
function evaluator(): PoolEvaluator | null {
  const pool = powerPool();
  const g = graph.peek();
  if (!pool?.nodePower || !g) return null;
  if (cached?.pool === pool && cached.graph === g) return cached.evaluator;
  const made = new PoolEvaluator(
    {
      nodePower: pool.nodePower.bind(pool),
      powerGroups: pool.powerGroups ? pool.powerGroups.bind(pool) : unsupported,
      evaluateMany: unsupported,
    },
    g,
  );
  cached = { pool, graph: g, evaluator: made };
  return made;
}

const powerSource: PowerSource = {
  async groups(signal) {
    const pool = powerPool();
    const ev = evaluator();
    if (!pool || !ev) return null;
    return pool.powerGroups ? ev.powerGroups(signal) : candidateNodes();
  },
  async power(stat, indices, withAttributes, signal) {
    const answer = await evaluator()?.nodePower(stat, indices, signal, { attributes: withAttributes });
    if (!answer) return null;
    return {
      base: answer.base[stat],
      power: answer.power,
      attributes: withAttributes ? answer.attributes : null,
    };
  },
};

/** The pool when it can evaluate candidates and name node powers (the real pool; the fakes of some tests cannot). */
function searchPool(): EvaluationPool | null {
  const pool = powerPool();
  return pool && typeof pool.nodePower === "function" && "evaluateMany" in pool && "powerGroups" in pool
    ? (pool as unknown as EvaluationPool)
    : null;
}

/** True when a build with numbers is loaded and the pool can evaluate candidates and name node powers. */
export const optimiseAvailable = computed(() => session.stats.value !== null && searchPool() !== null);

/** Free passive points of the build on screen. */
export const freePassivePoints = computed(() => {
  const p = points.value;
  return p ? Math.max(0, p.passive.max - p.passive.used) : 0;
});

/** Free ascendancy points of the build on screen. */
export const freeAscendancyPoints = computed(() => {
  const p = points.value;
  return p ? Math.max(0, p.ascendancy.max - p.ascendancy.used) : 0;
});

/**
 * Graph indices the engine holds although the build state does not: the weapon-set nodes, and the nodes allocated
 * without a connection or that the tree cannot show (the session sends these along on every tree). The hidden ones
 * are nodes of the graph that cannot be walked (masteries, placeholders); the ids PoB2 knows and the graph does not
 * have no index and cannot be taken anyway.
 */
const outsideNodes = computed<ReadonlySet<number>>(() => {
  const g = graph.value;
  const out = new Set<number>();
  if (!g) return out;
  for (const set of weaponSetIndices.value) for (const i of set) out.add(i);
  for (const i of detachedIndices.value) out.add(i);
  for (const id of session.extraNodes.value) {
    const i = g.indexById.get(id);
    if (i !== undefined) out.add(i);
  }
  return out;
});

/**
 * Nodes of the build the search leaves alone: weapon-set nodes and the nodes PoB2 gives for free (their points are counted
 * apart), and the keystones the build holds (a keystone changes what the build is; the search may still take new ones).
 */
const fixedNodes = computed<ReadonlySet<number>>(() => {
  const g = graph.value;
  const out = new Set<number>();
  if (!g) return out;
  for (const set of weaponSetIndices.value) for (const i of set) out.add(i);
  for (const id of enginePoints.value?.freeNodes ?? []) {
    const i = g.indexById.get(id);
    if (i !== undefined) out.add(i);
  }
  const held = build.value;
  if (held) for (const i of heldKeystones(g, held.allocated)) out.add(i);
  for (const i of indicesOf(g, pins.value.kept)) out.add(i);
  return out;
});

/** Graph indices of the nodes with these skill ids (ids the tree does not have are left out). */
const indicesOf = (g: TreeGraph, ids: ReadonlySet<number>): number[] =>
  [...ids].flatMap((id) => g.indexById.get(id) ?? []);

/** The nodes the player marked to be avoided. */
const avoidedNodes = computed<ReadonlySet<number>>(() => {
  const g = graph.value;
  return new Set(g ? indicesOf(g, pins.value.avoided) : []);
});

/**
 * The node values the searches start from: calculated while the app is idle, kept in memory and in the store. A value is
 * fresh for the tree it was calculated for and stale (still usable) for another tree of the same build.
 */
const PRIOR_STORE_KEY = "optimise:node-values";
const priorCache = new PriorCache();
const priorBuildId = (): string => {
  const b = build.peek();
  return `${buildSeq}|${POB_MANIFEST.commit}|${session.mainSkill.peek()}|${b?.classIndex ?? -1}|${b?.ascendancyIndex ?? -1}`;
};
const priorContext = (): string => `${POB_MANIFEST.commit}|${session.mainSkill.peek()}`;
const priorSource = {
  cache: priorCache,
  keyOf: (state: Parameters<typeof treeKeyOf>[0]) => treeKeyOf(state, priorContext()),
  buildId: priorBuildId,
};
void appStore()
  .get(PRIOR_STORE_KEY)
  .then((kept) => priorCache.restore(kept))
  .catch(() => {});
let priorSaved = 0;
const priorJob = createPriorJob({
  graph: () => graph.peek(),
  cache: priorCache,
  idle: () => (session.evaluationPool() as { idle?: boolean } | null)?.idle ?? true,
  async power(stat, indices, options) {
    const ev = evaluator();
    return ev ? ev.nodePower(stat, indices, undefined, options) : null;
  },
  state() {
    const b = build.peek();
    if (!b || !optimiseAvailable.peek() || session.engine.peek().kind === "calculating") return null;
    return { build: b, key: priorSource.keyOf(b), buildId: priorBuildId() };
  },
  onPart() {
    const done = priorJob.status.peek();
    const now = performance.now();
    if (done && (now - priorSaved > 5000 || done.done >= done.total)) {
      priorSaved = now;
      void appStore()
        .put(PRIOR_STORE_KEY, priorCache.snapshot())
        .catch(() => {});
    }
  },
});
effect(() => {
  if (optimiseAvailable.value) priorJob.start();
});
effect(() => {
  recordPrior(priorJob.status.value);
});

/** The optimiser: the choices, the search on the real pool and the proposal. */
export const optimise = createOptimise({
  graph,
  build,
  pool: searchPool,
  prior: priorSource,
  priorStatus: priorJob.status,
  freePoints: freePassivePoints,
  freeAscendancyPoints,
  verify: session.verify,
  outside: outsideNodes,
  outsideGroups: weaponSetIndices,
  fixed: fixedNodes,
  avoided: avoidedNodes,
  apply(state) {
    const h = history.peek();
    if (h) history.value = record(h, state);
  },
});

/** The proposal (or the selected step of its order) shows on the tree like a path to allocate and a removal. */
effect(() => {
  const p = optimise.proposal.value;
  const step = optimise.selectedNodes.value;
  const shown = optimise.shown.value;
  // A selected step of the order shows alone; otherwise the proposal as the branch switches make it.
  proposalPreview.value =
    p && !p.empty ? (step ? { add: step, remove: [] } : { add: shown.added, remove: shown.removed }) : null;
});

/** The heat map of node value: the mode the player chose and the values as far as they are calculated. */
export const heat = createHeat({
  graph,
  reach,
  stats: session.stats,
  busy: computed(() => {
    const kind = session.engine.value.kind;
    return kind === "calculating" || kind === "starting" || optimise.busy.value;
  }),
  source: powerSource,
});
