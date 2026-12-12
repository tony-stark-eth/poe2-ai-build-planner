import { computed, effect, type Signal, signal } from "@preact/signals";
import type { KeyValueStore } from "../data/kv";
import { pobTreeFolder } from "../data/tree-version";
import { pointsAtLevel } from "../guide/checkpoints";
import { type GuideDeps, type GuideOptions, type GuideOutcome, makeGuide } from "../guide/make";
import { appLibrary } from "../library/app-library";
import { proposeName } from "../library/library";
import { publishIndex } from "../library/library-state";
import { takeInList, untouchedOpenId } from "../library/list-gate";
import { heldKeystones } from "../optimizer/anchors";
import { type EvaluationPool, PoolEvaluator } from "../optimizer/pool-evaluator";
import { parseClassVariants } from "../tree/class-variants";
import { record } from "../tree/history";
import type { TreeGraph } from "../tree/model";
import { ASCENDANCY_POINTS_MAX, setLevelPoints } from "../tree/rules";
import { browserWays } from "../ui/game-file";
import { createHeat, type PowerSource } from "../ui/heat";
import { createOptimise } from "../ui/optimise";
import { NO_PINS, pins } from "../ui/pins";
import { saveBuild } from "../ui/saved-build";
import { skillGroupName } from "../ui/skill-name";
import {
  build,
  classJump,
  clearTargets,
  detachedActive,
  detachedIndices,
  engineClassVariants,
  engineOn,
  enginePoints,
  engineTreeIds,
  extraPoints,
  flushSave,
  forgetDetachedClear,
  graph,
  history,
  importedDetached,
  points,
  proposalPreview,
  reach,
  selected,
  source,
  textGraph,
  weaponSetIndices,
} from "../ui/state";
import { bestDriving, bestRunning } from "./best-state";
import { loadEngineId, usableCacheKey } from "./engine-id";
import { figureNumber } from "./figure";
import { createEngineFileStore, loadPobFiles, type PobFilesProgress, sha256Hex } from "./files";
import { buildGuideDeps } from "./guide-deps";
import { createGuideSession } from "./guide-session";
import { POB_MANIFEST } from "./manifest";
import {
  detectPoolSize,
  EnginePool,
  type MemoryReport,
  type NodePowerResult,
  type Outcome,
  type SlotStatus,
} from "./pool";
import type { PowerStat } from "./protocol";
import { createRankSession } from "./rank-session";
import { type RulesData, rulesPack } from "./rules-pack";
import { createSession, type NewEntry, type PoolLike, type StartProgress } from "./session";
import { spawnEngineWorker } from "./spawn";
import { StandInCache } from "./stand-in-cache";
import type { UniqueFindings } from "./unique-find";
import { createUniqueSession, type UniqueContext, type UniqueSession } from "./unique-session";
import { screenWake } from "./wake-lock";

declare global {
  interface Window {
    /** Test hook: replaces the engine start (Playwright fakes the engine without the network). */
    __plannerEngine?: (onProgress: (p: StartProgress) => void) => Promise<PoolLike>;
    /** Test hook: makes the leveling guide instead of `makeGuide` (the fake engine of Playwright cannot calculate one). */
    __plannerGuide?: (options: GuideOptions) => Promise<GuideOutcome>;
    /** Test hook: the unique-item job's answer instead of the pool's (the fake engine of Playwright cannot measure items). */
    __plannerUniques?: (options: {
      signal: AbortSignal;
      onProgress: (phase: "measuring" | "fitting", done: number, total: number) => void;
    }) => Promise<UniqueFindings | { refused: string } | { failed: string }>;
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
  /** Reads the memory limit, the peak and the restarts of the pool when called. */
  memory: () => MemoryReport;
}

/** Set once the app's real engine has started; stays undefined with the test hook. */
export const appEngineStart: Signal<AppEngineStart | undefined> = signal(undefined);

/**
 * Asks the engine which passive nodes (with stat lines) its tree for the tree on screen has, once per engine start and again
 * when the player switches to another tree PoB2 knows (the pool keeps the answers). The comparison itself is `treeComparison`.
 * Advisory: when the engine cannot answer nothing is shown.
 */
let checkedPool: PoolLike | null = null;
async function askEngineTree(pool: PoolLike, version: string): Promise<void> {
  const folder = pobTreeFolder(version);
  if (!pool.treeNodeIds || folder === null || !engineOn.peek()) return;
  try {
    const parsed = JSON.parse(await pool.treeNodeIds(folder)) as { ids?: unknown };
    if (checkedPool !== pool || !Array.isArray(parsed.ids)) return;
    engineTreeIds.value = { folder, ids: parsed.ids.filter((x): x is number => typeof x === "number") };
  } catch {
    // advisory only
  }
}

effect(() => {
  const version = source.value.version;
  if (checkedPool) void askEngineTree(checkedPool, version);
});

/** Asks the engine for the nodes that change with the class, once per engine start and per tree PoB2 knows (the pool keeps the answers). Advisory: without an answer the export's text shows. */
async function askClassVariants(pool: PoolLike, version: string): Promise<void> {
  const folder = pobTreeFolder(version);
  if (!pool.classVariants || folder === null || !engineOn.peek()) return;
  try {
    const variants = parseClassVariants(await pool.classVariants(folder));
    if (checkedPool !== pool) return;
    engineClassVariants.value = { folder, variants };
  } catch {
    // advisory only
  }
}

effect(() => {
  const version = source.value.version;
  if (checkedPool) void askClassVariants(checkedPool, version);
});

async function startRealPool(onProgress: (p: StartProgress) => void): Promise<PoolLike> {
  const pool = await startPool(onProgress);
  checkedPool = pool;
  engineTreeIds.value = null;
  engineClassVariants.value = null;
  void askEngineTree(pool, source.peek().version);
  void askClassVariants(pool, source.peek().version);
  return pool;
}

async function startPool(onProgress: (p: StartProgress) => void): Promise<PoolLike> {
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
    usableCache: {
      store: createEngineFileStore(),
      key: usableCacheKey(POB_MANIFEST.commit, await loadEngineId()),
    },
  });
  appEngineStart.value = {
    readMs,
    files: { total: last?.total ?? 0, cached: last?.cached ?? 0, bytes: last?.bytes ?? 0 },
    totalMs: performance.now() - startedAt,
    workers: pool.size,
    status: () => pool.status(),
    memory: () => pool.memoryReport(),
  };
  return pool;
}

/**
 * The open entry when it is still untouched (nothing allocated in its stored tree nor on screen, the name it started with,
 * no engine part), else null. Call it inside `withList`, so that the open entry and the screen are the same build.
 */
export async function untouchedOpenEntry(): Promise<string | null> {
  return untouchedOpenId(await appLibrary(), source.peek().version, () => build.peek()?.allocated.size ?? 0);
}

/**
 * The library entry whose engine part the session holds: set when the session reads an entry's engine part or an import
 * becomes an entry, and the one `engineKeep` writes to, so a late write never lands in another entry than its own.
 */
export const heldEntryId: Signal<string | null> = signal(null);

/** The working entry of a best-build run (see `NewEntry.scratch`); null outside a run. */
export const scratch: { id: string | null } = { id: null };

/**
 * An import or a build made from nothing gets its own entry and becomes the open build. The tree of the build that was open
 * is written first. An open build that is still untouched (nothing allocated, no engine part, the name it started with)
 * is taken over instead, so that no empty "My build" stays in the list.
 */
function openNewEntry(entry: NewEntry): Promise<void> {
  // never interleaved with opening another build: in between, the screen is not yet the open entry's
  return takeInList(entry.current, () => takeNewEntry(entry));
}

async function takeNewEntry(entry: NewEntry): Promise<void> {
  const g = graph.peek();
  if (!g) return;
  await flushSave();
  const library = await appLibrary();
  const version = source.peek().version;
  if (entry.scratch) {
    // a working build of the best-build rule: one entry of its own, written over for every build of the run
    const tree = saveBuild(g, entry.state);
    const workName = "Best build (working)";
    let id: string;
    if (scratch.id !== null && library.activeId(version) === scratch.id) {
      id = scratch.id;
      await library.retake(id, { name: workName, origin: entry.origin });
      await library.writeTree(version, tree);
      await library.writeEngine(version, entry.engine);
    } else {
      id = await library.create(version, {
        name: workName,
        origin: entry.origin,
        tree,
        engine: entry.engine,
      });
      scratch.id = id;
    }
    await library.setSkillName(id, entry.skillName);
    heldEntryId.value = id;
    publishIndex(library);
    return;
  }
  const className = g.classes[entry.state.classIndex]?.name ?? "";
  const ascendancy = g.ascendancies[entry.state.ascendancyIndex]?.name ?? null;
  const name = proposeName(library.index().entries, version, className, ascendancy, entry.skillName);
  const tree = saveBuild(g, entry.state);
  const untouched = await untouchedOpenEntry();
  let id: string;
  if (untouched !== null) {
    id = untouched;
    await library.retake(id, { name, origin: entry.origin });
    await library.writeTree(version, tree);
    await library.writeEngine(version, entry.engine);
  } else {
    id = await library.create(version, { name, origin: entry.origin, tree, engine: entry.engine });
  }
  await library.setSkillName(id, entry.skillName);
  heldEntryId.value = id;
  publishIndex(library);
}

/**
 * Reads the rules of the pinned PoB2 and the campaign facts once and tells the point rules what a character has at a level (the
 * guide's `pointsAtLevel`). Without campaign facts for the game version the old counts stay. Never rejects.
 */
let pointRulesLoaded: Promise<void> | null = null;
function loadPointRules(): Promise<void> {
  pointRulesLoaded ??= (async () => {
    try {
      const answer = await session.rulesText();
      if ("error" in answer) {
        pointRulesLoaded = null;
        return;
      }
      const pack = await rulesPack(answer.text, POB_MANIFEST);
      const campaign = pack.campaign;
      if (campaign === null) return;
      const rules = pack.rules as unknown as RulesData;
      setLevelPoints((level) => {
        const at = pointsAtLevel(rules, campaign, level);
        const flat = Math.max(0, (level - 1) * rules.levels.passivePointsPerLevel);
        // facts that do not name the first trial leave the ascendancy points uncounted: the full eight stay then
        const counted = !at.assumed.some((a) => /ascendancy points are not counted/.test(a));
        return {
          passive: at.passive,
          ascendancy: counted ? at.ascendancy : ASCENDANCY_POINTS_MAX,
          quest: at.passive - flat,
        };
      });
    } catch {
      pointRulesLoaded = null;
    }
  })();
  return pointRulesLoaded;
}

export const session = createSession({
  graph,
  history,
  startPool: startRealPool,
  engineKeep: () => ({
    async read() {
      const library = await appLibrary();
      const id = library.activeId(source.peek().version);
      heldEntryId.value = id;
      return id === null ? undefined : library.readEngine(id);
    },
    async write(value, skillName) {
      const library = await appLibrary();
      const version = source.peek().version;
      // the entry the engine's build belongs to; the open one only before any entry was bound
      const id = heldEntryId.peek() ?? library.activeId(version);
      if (id === null) return;
      await library.writeEngineOf(id, value);
      if (skillName !== undefined) await library.setSkillName(id, skillName);
      publishIndex(library);
    },
  }),
  pointRules: loadPointRules,
  treeFolder: () => pobTreeFolder(source.peek().version),
  compareBlocked: () => {
    if (optimise.busy.peek()) return "Wait until Optimise has finished, then compare.";
    if (bestRunning.peek()) return "Wait until the best build is found, then compare.";
    return yieldUniques();
  },
  newEntry: openNewEntry,
  weaponSets: weaponSetIndices,
  detached: importedDetached,
  detachedActive,
  points: enginePoints,
  extraPoints,
  saveWays: browserWays(),
  clipboard: typeof navigator === "undefined" ? undefined : navigator.clipboard,
  onBuildCreated: () => {
    if (optimiseAvailable.peek()) optimise.open();
  },
  onImported: () => {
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
export function searchPool(): EvaluationPool | null {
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

/** The re-pick of support gems and helper skills that follows an applied proposal; resolves when it is done. */
let repicking: Promise<void> = Promise.resolve();
export const whenRepicked = (): Promise<void> => repicking;

/** The optimiser: the choices, the search on the real pool and the proposal. */
export const optimise = createOptimise({
  graph,
  build,
  pool: searchPool,
  freePoints: freePassivePoints,
  freeAscendancyPoints,
  verify: session.verify,
  // only a build that wears a unique item pays for the pass that switches held attribute nodes
  rechoose: () => (session.assumedGear.peek()?.uniques?.length ?? 0) > 0,
  fit: session.fitProposal,
  canRound: () => {
    const pool = session.evaluationPool();
    return session.assumedGear.peek() !== null && !!pool?.fitOnHelper && !!pool.setFrame;
  },
  screenChoice: session.screenChoice,
  setFrame: session.setFrame,
  outside: outsideNodes,
  outsideGroups: weaponSetIndices,
  fixed: fixedNodes,
  avoided: avoidedNodes,
  apply(state) {
    const h = history.peek();
    if (h) history.value = record(h, state);
  },
  afterApply() {
    repicking = session.applyFit().then((r) => {
      if (r.error) session.repickError.value = r.error;
    });
  },
  blocked: () =>
    (session.making.peek() || session.fitting.peek()) && !bestDriving.value
      ? "Gear and gems are being chosen. Optimise can start when that is done."
      : guideSession.guide.peek().kind === "running"
        ? "The leveling guide is being made. Optimise is free again when it has finished."
        : rankSession.running.peek() && !bestDriving.value
          ? "Skills are being ranked for an assistant. Optimise is free again when that has finished."
          : bestRunning.peek() && !bestDriving.value
            ? "The best-build rule is running. Optimise is free again when it has finished or was cancelled."
            : yieldUniques(),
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

/** Names the build the guide is made for: the saved tree, the main skill and the assumed gear; null without a build. */
const guideFingerprint = computed(() => {
  const g = graph.value;
  const b = build.value;
  if (!g || !b || session.stats.value === null) return null;
  const main = session.skillGroups.value.find((x) => x.index === session.mainSkill.value);
  const a = session.assumedGear.value;
  return JSON.stringify([
    saveBuild(g, b),
    session.mainSkill.value,
    main ? skillGroupName(main) : null,
    a && [
      a.tier,
      a.level,
      a.supports.map((x) => x.id || x.name),
      a.excluded.map((x) => x.id),
      a.companions?.map((x) => x.id) ?? null,
      a.companionsExcluded?.map((x) => x.id) ?? null,
      // the unique items worn, only when there are some, so that a build without them keeps its fingerprint
      ...(a.uniques && a.uniques.length > 0 ? [a.uniques.map((u) => `${u.slot}:${u.name}`)] : []),
    ],
  ]);
});

let rankStore: KeyValueStore | null | undefined;

/** The stand-in measurements of the guide, kept per session and, as far as the device allows, across restarts. */
export const standInCache = new StandInCache(() => {
  try {
    rankStore ??= createEngineFileStore();
  } catch {
    rankStore = null;
  }
  return rankStore;
});

/** The leveling guide of the build on screen: made on request, kept in memory, stale once the build changes. */
export const guideSession = createGuideSession({
  beforeMake: async () => {
    if (!session.notFitted.peek()) return;
    const result = await session.fit();
    if (result.error) throw new Error(result.error);
  },
  prepare: () =>
    window.__plannerGuide
      ? Promise.resolve({ deps: {} as GuideDeps })
      : buildGuideDeps(
          session,
          {
            graph: () => textGraph.peek(),
            build: () => build.peek(),
            searchPool,
            weaponSets: () => weaponSetIndices.peek(),
            detached: () => detachedIndices.peek(),
          },
          standInCache,
        ),
  make: (deps, options) =>
    window.__plannerGuide ? window.__plannerGuide(options ?? {}) : makeGuide(deps, options),
  fingerprint: guideFingerprint,
  optimiseRunning: () =>
    optimise.phase.peek() === "running" ||
    rankSession.running.peek() ||
    bestRunning.peek() ||
    yieldUniques() !== null,
});

/** The skill ranking an assistant asks for: one build per skill on the pool's helpers, kept per commit, rules, class, level and tier. */
export const rankSession = createRankSession({
  skills: () => session.skills(),
  usable: () => session.usableSkills(),
  measure: () => {
    const pool = session.evaluationPool();
    const rank = pool?.rankSkills?.bind(pool);
    return rank ? (request, options) => rank(request, options) : null;
  },
  store: () => {
    try {
      rankStore ??= createEngineFileStore();
    } catch {
      rankStore = null;
    }
    return rankStore;
  },
  commit: POB_MANIFEST.commit,
  optimiseRunning: () => optimise.phase.peek() === "running",
  guideRunning: () => guideSession.guide.peek().kind === "running",
  otherRunning: () => bestRunning.peek() || yieldUniques() !== null,
});

/**
 * The measurement of unique items gives way to everything else: a search, the guide, a skill ranking, the best-build rule
 * and a writing tool end it instead of being refused (the guide dialog starts it without a tap, so it must never stand in
 * the player's way). It can be started again; its first measurement is kept by the pool. Always answers null ("nothing
 * blocks"), so that it stands where a refusal sentence would.
 */
export function yieldUniques(): null {
  if (uniqueSession.running.peek()) uniqueSession.cancel();
  return null;
}

/** The held request parts the fits of the unique-item job need (read when a run starts, see `uniqueContext`). */
let uniquePenalty: number | undefined;

const hashOf = async (text: string): Promise<string> =>
  (await sha256Hex(new TextEncoder().encode(text))).slice(0, 16);

/** The inputs of a run of the unique-item job for the build on screen, or the sentence why it has none. */
async function uniqueContext(): Promise<{ context: UniqueContext } | { refused: string }> {
  const fingerprint = guideFingerprint.peek();
  const state = build.peek();
  const stats = session.stats.peek();
  if (fingerprint === null || !state || stats === null)
    return { refused: "There is no build with numbers yet; the player has to make or open one first." };
  const assumed = session.assumedGear.peek();
  if (!assumed)
    return {
      refused:
        "This build has its own items (it was imported, not made by the planner), so unique items cannot be fitted to it. Only a build the planner made, with assumed gear, can wear them.",
    };
  if (session.making.peek() || session.fitting.peek())
    return { refused: "Gear and gems are being chosen. Ask again in a moment." };
  if (session.notFitted.peek())
    return {
      refused:
        "The tree was changed by hand after the gear and gems were chosen, so the numbers on screen are not the fit's. Choose gear and gems again first.",
    };
  const damage = figureNumber(stats);
  const totalEhp = stats.TotalEHP;
  if (!(damage > 0) || typeof totalEhp !== "number" || !(totalEhp > 0))
    return {
      refused: "The build has no damage figure or no hit points, so there is nothing to compare with.",
    };
  await session.needsForMain();
  uniquePenalty = await session.penaltyAtLevel(state.level);
  const key = `${POB_MANIFEST.commit}:${await loadEngineId()}:${await hashOf(fingerprint)}`;
  return {
    context: {
      fingerprint,
      key,
      level: state.level,
      tier: assumed.tier,
      worn: [...(assumed.uniques ?? [])],
      header: { damage, totalEhp },
    },
  };
}

/** The unique items of the build on screen: a first measurement of every item, then a fit with the item worn for the best few. */
const realUniqueSession = createUniqueSession({
  fingerprint: guideFingerprint,
  context: uniqueContext,
  rank: (context, options) =>
    session.evaluationPool()?.rankUniques?.({
      key: `${context.key}:worn:${context.level}:${context.tier}`,
      signal: options.signal,
      onProgress: options.onProgress,
      worn: { level: context.level, tier: context.tier },
    }) ?? null,
  fit: (_context, wear) => {
    const pool = session.evaluationPool();
    const state = build.peek();
    if (!pool?.fitOnHelper || !state) return null;
    const request = session.fitRequestFor(state, uniquePenalty, { uniques: wear });
    return request ? pool.fitOnHelper(request) : null;
  },
  parallel: () => {
    const size = (session.evaluationPool() as { size?: number } | null)?.size ?? 1;
    return Math.max(1, size - 1);
  },
  store: () => {
    try {
      rankStore ??= createEngineFileStore();
    } catch {
      rankStore = null;
    }
    return rankStore;
  },
  optimiseRunning: () => optimise.phase.peek() === "running",
  guideRunning: () => guideSession.guide.peek().kind === "running",
  rankRunning: () => rankSession.running.peek(),
  // the best-build rule itself measures unique items (`bestDriving`); a run of anyone else waits for it
  otherRunning: () => bestRunning.peek() && !bestDriving.value,
});

/**
 * The session of the unique items; with the test hook `__plannerUniques` the job's answer is the hook's (its progress, its wait and its
 * findings are the test's), the state, `stale`, cancel and the blocking stay the session's.
 */
export const uniqueSession: UniqueSession = {
  ...realUniqueSession,
  async start() {
    const hook = window.__plannerUniques;
    if (!hook) return realUniqueSession.start();
    const state = realUniqueSession.state;
    const fingerprint = guideFingerprint.peek();
    if (state.peek().kind === "running") return "started";
    if (fingerprint === null) return { refused: "There is no build with numbers." };
    const now = state.peek();
    if (now.kind === "ready" && now.findings.fingerprint === fingerprint) return "started";
    state.value = { kind: "running", fingerprint, phase: "measuring", done: 0, total: 0 };
    const mine = state.peek();
    const controller = new AbortController();
    uniqueHookRun = controller;
    const answer = await hook({
      signal: controller.signal,
      onProgress: (phase, done, total) => {
        if (state.peek() === mine || state.peek().kind === "running")
          state.value = { kind: "running", fingerprint, phase, done, total };
      },
    });
    if (controller.signal.aborted) return "started";
    uniqueHookRun = null;
    if ("refused" in answer) {
      state.value = { kind: "idle" };
      return { refused: answer.refused };
    }
    state.value =
      "failed" in answer
        ? { kind: "failed", fingerprint, message: answer.failed }
        : { kind: "ready", fingerprint, findings: { ...answer, fingerprint } };
    return "started";
  },
  cancel() {
    uniqueHookRun?.abort();
    uniqueHookRun = null;
    realUniqueSession.cancel();
    if (realUniqueSession.state.peek().kind === "running") realUniqueSession.state.value = { kind: "idle" };
  },
};
let uniqueHookRun: AbortController | null = null;

/**
 * The screen stays awake while a long run is busy (the fit, Optimise, the guide, the ranking, the best-build rule, the engine start): a phone
 * that dims the screen slows the page down or stops it.
 */
effect(() => {
  const busy =
    session.fitting.value ||
    session.engine.value.kind === "starting" ||
    optimise.phase.value === "running" ||
    guideSession.guide.value.kind === "running" ||
    rankSession.running.value ||
    uniqueSession.running.value ||
    bestRunning.value;
  if (!busy) return;
  return screenWake.hold();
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
