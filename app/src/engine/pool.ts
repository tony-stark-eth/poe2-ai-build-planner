// A pool of engine workers. Worker 0 serves the display (every change of the build, the newest wins); the others are
// for batch work (`evaluateMany`, `nodePower`, `powerGroups`), at the same state as the display. The pool knows the state the build should be in; a worker that is behind gets the state
// first. A worker that does not answer in time is stopped and replaced; a worker that has done many calculations, or
// grown too large, is replaced by one that is ready before the old one ends.
import type { KeyValueStore } from "../data/kv";
import { EngineClient, EngineError, EngineWorkerError, type StepInfo, type WorkerLike } from "./client";
import { choiceKey } from "./fit-choice";
import { documentVisibility, type LimitKind, type Visibility, withLimits } from "./limits";
import { decodePobCode, encodePobCode } from "./pob-code";
import type {
  BuildInfo,
  CheckpointInfo,
  CheckpointRequest,
  ChosenCompanion,
  ChosenSupport,
  ChosenTrigger,
  CreateBuildRequest,
  GameFile,
  GearCheckElement,
  GearFacts,
  GearItem,
  GearPlanPiece,
  GearTier,
  ItemCheck,
  NewBuildInfo,
  NodeChange,
  PowerStat,
  QuestChoice,
  RejectedCompanion,
  RequestMap,
  ResultMap,
  SkillInfo,
  Stats,
  TreeConversion,
  TreeResult,
  TreeSpec,
  UncountedLine,
  UniqueCandidate,
  UniqueSlot,
  WearSlot,
  WornUnique,
} from "./protocol";
import { UNIQUE_SLOTS } from "./protocol";
import { WORN_CHUNK, wornPreselection } from "./unique-worn";

/** What `rankSkills` measures: one build per skill, made from nothing with the class, level and gear tier. */
export interface RankMeasureRequest {
  className: string;
  level: number;
  tier: GearTier;
  /** Gem ids of the skills to measure. */
  skills: readonly string[];
  /** Choose Support Gems by calculation (the full build); false: none. */
  supports: boolean;
}

/** The measure of one skill: the engine's answer for its build, or the reason it could not be made. */
export type RankMeasure =
  | { id: string; ok: true; build: NewBuildInfo }
  | { id: string; ok: false; message: string };

/** Answer of `nodePower`: see ResultMap["nodePower"]. */
export type NodePowerResult = Pick<ResultMap["nodePower"], "base" | "power" | "attributes">;

/** The helper-skill fields of an engine answer, only those it sent. */
function companionsOf(
  build: NewBuildInfo,
): Pick<
  NewBuildCode,
  "companions" | "companionsRejected" | "companionsExcluded" | "trigger" | "triggerTried"
> {
  return {
    ...(build.trigger !== undefined && { trigger: build.trigger }),
    ...(build.triggerTried !== undefined && { triggerTried: build.triggerTried }),
    ...(build.companions !== undefined && { companions: build.companions }),
    ...(build.companionsRejected !== undefined && { companionsRejected: build.companionsRejected }),
    ...(build.companionsExcluded !== undefined && { companionsExcluded: build.companionsExcluded }),
  };
}

/** The assumed gear of an engine answer, only what it sent (the plan, the resistance check and the facts of the tier). */
function gearPlanOf(
  build: NewBuildInfo,
): Pick<NewBuildCode, "gearPlan" | "gearCheck" | "gearFacts" | "uniques"> {
  return {
    ...(build.uniques !== undefined && { uniques: build.uniques }),
    ...(build.gearPlan !== undefined && { gearPlan: build.gearPlan }),
    ...(build.gearCheck !== undefined && { gearCheck: build.gearCheck }),
    ...(build.gearFacts != null && { gearFacts: build.gearFacts }),
  };
}

/** A build made from nothing, as a PoB code that is imported like a pasted one. */
export interface NewBuildCode {
  code: string;
  gear: GearItem[];
  /** The tier of the gear, or null for none. */
  gearTier?: GearTier | null;
  /** The character level the engine reports for the build (for setGearTier: the level the gear was made for). */
  level?: number;
  /** Of a support choice with onlyIfBetter: whether the gems changed. */
  changed?: boolean;
  /** The support gems chosen by calculation. */
  supports?: ChosenSupport[];
  /** The mods and bases of the assumed gear, the resistance check and the facts of the tier (absent when the engine did not say). */
  gearPlan?: GearPlanPiece[];
  gearCheck?: GearCheckElement[];
  gearFacts?: GearFacts;
  /** What the engine says of the unique items the request asked for (absent when it asked for none). */
  uniques?: WornUnique[];
  /** The numbers of the build the code holds, as the engine calculated them (the answers of the fit and of setGearTier). */
  stats?: Stats;
  /** The helper skills chosen (createBuild with `companions`, setCompanions); absent when the engine did not say. */
  companions?: ChosenCompanion[];
  /** The candidates that reached the threshold but were not chosen. */
  companionsRejected?: RejectedCompanion[];
  /** The skills the request left out. */
  companionsExcluded?: { id: string; name: string }[];
  /** The skill that triggers the main skill, or null (request `needs`); absent when the engine did not say. */
  trigger?: ChosenTrigger | null;
  triggerTried?: number;
  skillDisabled: string | null;
  /** The quest rewards with a choice that a fit took (checkpoint); absent when the engine did not say. */
  questChoices?: QuestChoice[];
  /** What a fit chose (`choiceKey`): equal for two fits exactly when they chose the same gems, helper skills and gear mods. Only the fits (checkpoint) carry it. */
  choice?: string;
}

export class EngineTimeoutError extends EngineError {
  constructor(message: string) {
    super(message);
    this.name = "EngineTimeoutError";
  }
}

/**
 * Number of workers for a device: desktop cores minus one (1 to 4); phone 1, 2 from 8 GB of device memory, and 3 from 8 GB
 * and 8 cores (a browser reports 8 GB for every device with that much or more).
 */
export function poolSize(device: {
  cores: number;
  deviceMemoryGb: number | undefined;
  coarsePointer: boolean;
}): number {
  if (device.coarsePointer) {
    if ((device.deviceMemoryGb ?? 0) < 8) return 1;
    return device.cores >= 8 ? 3 : 2;
  }
  return Math.min(4, Math.max(1, Math.floor(device.cores) - 1));
}

const MiB = 1024 * 1024;
/**
 * What a worker's WebAssembly memory reaches while it works, measured on the reference builds under Node with the
 * collector pause of 150 that api.lua sets: 397 MB after the start, then 476 to 667 MB after 200 `setTree` calls and 2,000
 * candidates, depending on the build and on when the collector happens to run (with PoB2's own pause of 400 it was 763 to
 * 859 MB). WebAssembly memory never shrinks, and a limit below what a build needs would restart the worker again and
 * again, so the floor is the highest value measured plus one growth step of 96 MB.
 */
const MEMORY_FLOOR = 763 * MiB;
/** The most a worker may hold before it is replaced. */
const MEMORY_CEILING = 1024 * MiB;
/** The share of the device's memory the engine workers together may take. The rest is for the page, the tree and the system. */
const MEMORY_SHARE = 0.5;
/** Device memory assumed when the browser does not say (a small device). */
const MEMORY_UNKNOWN_GB = 2;
/** How far a worker that is over the limit right after its restart may grow before it is restarted again, bytes. */
const MEMORY_GROWTH_ALLOWED = 256 * MiB;

/**
 * The WebAssembly memory above which a worker is replaced: half of the device's memory shared between the workers, from
 * the floor above up to 1 GiB. Unknown device memory counts as 2 GB. A worker is never given less than the floor, since
 * it has to be able to hold one build.
 */
export function memoryLimitFor(deviceMemoryGb: number | undefined, workers: number): number {
  const gb = deviceMemoryGb && deviceMemoryGb > 0 ? deviceMemoryGb : MEMORY_UNKNOWN_GB;
  const share = (gb * 1024 * MiB * MEMORY_SHARE) / Math.max(1, Math.floor(workers));
  return Math.round(Math.min(MEMORY_CEILING, Math.max(MEMORY_FLOOR, share)));
}

function detectDevice() {
  const nav = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined;
  return {
    cores: nav?.hardwareConcurrency ?? 2,
    deviceMemoryGb: nav?.deviceMemory,
    coarsePointer: globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
  };
}

/** poolSize for the browser the code runs in. */
export function detectPoolSize(): number {
  return poolSize(detectDevice());
}

/** memoryLimitFor for the browser the code runs in and a pool of `workers`. */
export function detectMemoryLimit(workers: number): number {
  return memoryLimitFor(detectDevice().deviceMemoryGb, workers);
}

/** The answer to a request on the display worker: its result, or a note that a newer request replaced it. */
export type Outcome<T> = { status: "ok"; value: T } | { status: "superseded" };

export interface PoolOptions {
  /** Makes a new worker (a module worker in the browser, a fake in tests). */
  createWorker: () => WorkerLike;
  /** PoB2's files, read once by files.ts and handed to every worker. */
  files: Array<[string, Uint8Array]>;
  /** Number of workers; default detectPoolSize(). */
  size?: number;
  /**
   * The limits below are what a command is expected to take on a desktop (a phone may need several times that). A call
   * fails when the engine was silent for `silenceMs`, or when the whole call took `hardFactor` times its limit; the
   * engine posts a sign of life a few times a second while it works, and time the page is hidden does not count.
   */
  silenceMs?: number;
  /** A call fails after this many times its limit even when the engine is alive. Default 10. */
  hardFactor?: number;
  /** Where the page says whether it is visible. Default `document.visibilityState`. */
  visibility?: Visibility;
  /** A clock in ms for the limits. Default `Date.now`. */
  now?: () => number;
  /**
   * Time a worker is expected to take to start, ms. Default 180 000: a slow phone starts several workers at once and needs more than a
   * minute (measured at half a CPU for the whole browser on 2026-11-29: the start did not finish within 60 s).
   */
  startTimeoutMs?: number;
  /**
   * A start that signs of life but makes no progress (no file compiled, no stage done) for this long fails like the hard
   * limit does. Default 180 000 ms.
   */
  startStallMs?: number;
  /** Time a calculation (setTree, setMainSkill, exportBuild, a part of a batch) may take, ms. Default 5 000. */
  calcTimeoutMs?: number;
  /** Time loading a build may take, ms. Default 30 000. */
  loadTimeoutMs?: number;
  /**
   * Time the engine may take to choose gear, support gems and helper skills (createBuild, checkpoint), ms. Default 120 000:
   * a fit takes 5 to 10 s on a desktop and several times that on a phone, and a late answer is better than none.
   */
  chooseTimeoutMs?: number;
  /**
   * Time per candidate (evaluateMany) or node (nodePower) added to `calcTimeoutMs` for a batch, ms. Default 300 (a
   * calculation takes 10 to 200 ms depending on the device).
   */
  perItemTimeoutMs?: number;
  /** A worker is replaced after this many calculations (see `candidateWeight`). Default 300. */
  recycleAfter?: number;
  /**
   * What one candidate of evaluateMany or one node of nodePower counts toward `recycleAfter`; a setTree, loadBuild or
   * setMainSkill counts 1. A candidate leaves no state behind (the heap stays under the memory limit, measured over
   * 5,000 evaluations), so the memory limit is what protects the device and the count hardly matters. Default 0.01.
   */
  candidateWeight?: number;
  /** Where the answer of `usableSkills` is kept between runs: a store and a key (the pinned PoB2 commit). Default: memory only. */
  usableCache?: { store: KeyValueStore; key: string };
  /** A worker is replaced when its WebAssembly memory is larger than this, bytes. Default `detectMemoryLimit(size)`. */
  memoryLimitBytes?: number;
}

/** What a worker has been told, and what the pool wants every worker to know. Tokens identify requests. */
interface State {
  version: number;
  loadToken: object | null;
  xml: string | null;
  treeToken: object | null;
  tree: TreeSpec | null;
  mainToken: object | null;
  index: number | null;
}

const emptyState = (): State => ({
  version: 0,
  loadToken: null,
  xml: null,
  treeToken: null,
  tree: null,
  mainToken: null,
  index: null,
});

type Kind = "loadBuild" | "setTree" | "setMainSkill";

interface DisplayRequest {
  kind: Kind;
  token: object;
  resolve: (outcome: Outcome<never>) => void;
  reject: (error: Error) => void;
}

interface Slot {
  index: number;
  client: EngineClient | null;
  /** What this worker has been told; null client means no worker at the moment. */
  applied: State;
  calcs: number;
  memoryBytes: number;
  /** The most `memoryBytes` was, over all the workers this slot has had. */
  peakMemoryBytes: number;
  /** Memory above which this worker is replaced; larger than the pool's limit for a worker that started over it. */
  memoryAllowed: number;
  /** The worker was started to replace one over the limit and has not answered yet. */
  freshFromMemory: boolean;
  recycling: boolean;
  /** Serialises the work on this worker. */
  lock: Promise<unknown>;
  /** Number of jobs waiting for or holding the lock. */
  load: number;
}

export interface SlotStatus {
  index: number;
  alive: boolean;
  /** Version of the build state the worker has been brought to. */
  version: number;
  calcs: number;
  memoryBytes: number;
  peakMemoryBytes: number;
  /** How the start-up of the worker went (phases in ms). */
  startInfo?: ResultMap["init"];
  /** Measure of the first loadBuild the worker did. */
  firstLoad?: Omit<ResultMap["loadBuild"], "build">;
}

/** How the memory of the workers has gone: the limit, the peak of any worker and the replacements by reason. */
export interface MemoryReport {
  limitBytes: number;
  peakBytes: number;
  restarts: { count: number; memory: number };
}

/** Skills per `usableSkills` request (about a second of work on a desktop). */
const USABLE_CHUNK = 25;

/** Builds per `rankSkills` job (about ten seconds of work on a desktop), so that other queued work goes between two chunks. */
const RANK_CHUNK = 4;

/** The sentence for a check that comes while Optimise calculates on a frame. */
export const OPTIMISE_RUNNING = "Wait until Optimise has finished, then check the item.";

/** What the player reads when Path of Building 2 reported an error on a guide's code (its own text is not shown). */
export const GUIDE_UNREADABLE =
  "Path of Building 2 could not read this build. Check that the whole code was copied.";

/** The start of the message a worker gives once Path of Building 2 has shown an error dialog (api.lua `checkHealthy`). */
const POISONED = "PoB2 reported an error and its state cannot be trusted";

/** Unique items per `rankUniques` request (about a third of a second of work on a desktop). */
const UNIQUE_CHUNK = 100;

/** The unique items of a build measured, by place: each list by damage change descending, then name. */
export interface UniqueRanking {
  /** How many items were measured, and how many the engine left out (see `UniqueCounts.skipped`). */
  total: number;
  skipped: { unreleased: number; race: number; classRestricted: number };
  slots: Array<{ slot: UniqueSlot; candidates: UniqueCandidate[] }>;
}

/** The order the ranking keeps: damage change descending, then name (a code point order, so that it is the same everywhere). */
export function compareUniques(a: UniqueCandidate, b: UniqueCandidate): number {
  if (a.damageChange !== b.damageChange) return b.damageChange - a.damageChange;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

const SUPERSEDED: Outcome<never> = { status: "superseded" };

/** The version of a worker that holds a frame: it never equals the version of the wanted state. */
const FRAMED = -1;

export class EnginePool {
  private readonly opts: Required<Omit<PoolOptions, "size" | "usableCache">>;
  private readonly slots: Slot[] = [];
  private readonly desired = emptyState();
  private readonly pending = new Map<object, DisplayRequest>();
  private readonly failed = new WeakSet<object>();
  /** Set by `step` when a failed step had no request waiting (so it was not marked); `catchUp` then stops. */
  private unmarkedFailure = false;
  private inFlight: object | null = null;
  private pumpQueued = false;
  private disposed = false;
  private skillList: Promise<SkillInfo[]> | null = null;
  private newBuildSeq = 0;
  /**
   * A build the evaluation workers hold in place of the one on screen (see `setFrame`), or null. It is a build of its own, so a
   * worker that holds it has a state the pool never wants for the display (`FRAMED`).
   */
  private frame: { token: object; xml: string } | null = null;
  /** The slot that runs the command the player waits for (see `onStep`), or null. */
  private stepSlot: Slot | null = null;
  private readonly stepListeners = new Set<(step: StepInfo | null) => void>();
  private usable: Promise<string[]> | null = null;
  /** The finished rankings of unique items, by the key the caller gave (see `rankUniques`). */
  private readonly uniqueRankings = new Map<string, UniqueRanking>();
  private readonly ruleTexts = new Map<string, Promise<string>>();
  private uncountedAnswer: { version: number; lines: Promise<Outcome<UncountedLine[]>> } | null = null;
  private readonly usableCache: PoolOptions["usableCache"];
  private readonly restarts = { count: 0, memory: 0 };

  private constructor(options: PoolOptions) {
    const size = Math.max(1, Math.floor(options.size ?? detectPoolSize()));
    this.opts = {
      createWorker: options.createWorker,
      files: options.files,
      startTimeoutMs: options.startTimeoutMs ?? 180_000,
      startStallMs: options.startStallMs ?? 180_000,
      silenceMs: options.silenceMs ?? 30_000,
      hardFactor: options.hardFactor ?? 10,
      visibility: options.visibility ?? documentVisibility,
      now: options.now ?? Date.now,
      calcTimeoutMs: options.calcTimeoutMs ?? 5_000,
      loadTimeoutMs: options.loadTimeoutMs ?? 30_000,
      chooseTimeoutMs: options.chooseTimeoutMs ?? 120_000,
      perItemTimeoutMs: options.perItemTimeoutMs ?? 300,
      recycleAfter: options.recycleAfter ?? 300,
      candidateWeight: options.candidateWeight ?? 0.01,
      memoryLimitBytes: options.memoryLimitBytes ?? detectMemoryLimit(size),
    };
    this.usableCache = options.usableCache;
    for (let i = 0; i < size; i++) {
      this.slots.push({
        index: i,
        client: null,
        applied: emptyState(),
        calcs: 0,
        memoryBytes: 0,
        peakMemoryBytes: 0,
        memoryAllowed: this.opts.memoryLimitBytes,
        freshFromMemory: false,
        recycling: false,
        lock: Promise.resolve(),
        load: 0,
      });
    }
  }

  /** Starts the workers. Resolves when worker 0 is ready; rejects when it does not start. */
  static async start(options: PoolOptions): Promise<EnginePool> {
    const pool = new EnginePool(options);
    const starts = pool.slots.map((slot) => pool.exclusive(slot, () => pool.spawn(slot)));
    // The workers beyond the first are not needed to answer; a failure there is found out when they are used.
    for (const p of starts.slice(1)) p.catch(() => {});
    try {
      await starts[0];
    } catch (e) {
      pool.dispose();
      throw e;
    }
    return pool;
  }

  get size(): number {
    return this.slots.length;
  }

  /** The version of the build state; every loadBuild, setTree and setMainSkill makes it larger. */
  get version(): number {
    return this.desired.version;
  }

  status(): SlotStatus[] {
    return this.slots.map((s) => ({
      index: s.index,
      alive: s.client !== null,
      version: s.applied.version,
      calcs: s.calcs,
      memoryBytes: s.memoryBytes,
      peakMemoryBytes: s.peakMemoryBytes,
      startInfo: s.client?.startInfo,
      firstLoad: s.client?.firstLoad,
    }));
  }

  memoryReport(): MemoryReport {
    return {
      limitBytes: this.opts.memoryLimitBytes,
      peakBytes: Math.max(0, ...this.slots.map((s) => s.peakMemoryBytes)),
      restarts: { ...this.restarts },
    };
  }

  // ---- the display worker ----

  /** Loads a build on worker 0. Replaces older pending loads (and what was asked of the older build). */
  loadBuild(xml: string): Promise<Outcome<BuildInfo>> {
    return this.request<BuildInfo>("loadBuild", () => {
      this.desired.xml = xml;
      this.desired.tree = null;
      this.desired.treeToken = null;
      this.desired.index = null;
      this.desired.mainToken = null;
    });
  }

  /** Puts a tree into the build on worker 0. Replaces an older pending setTree. */
  setTree(tree: TreeSpec): Promise<Outcome<TreeResult>> {
    return this.request<TreeResult>("setTree", () => {
      this.desired.tree = tree;
    });
  }

  /** Chooses the main skill group (1-based) on worker 0. Replaces an older pending setMainSkill. */
  setMainSkill(index: number): Promise<Outcome<Stats>> {
    return this.request<Stats>("setMainSkill", () => {
      this.desired.index = index;
    });
  }

  /** The state of the build as PoB2 saves it, from worker 0 once it has caught up with every request so far. */
  async exportBuild(): Promise<string> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const slot = this.slots[0] as Slot;
    return this.exclusive(slot, async () => {
      await this.catchUp(slot, true);
      await this.ensureWorker(slot);
      return (await this.call(slot, "exportBuild", {}, this.opts.calcTimeoutMs)).xml;
    });
  }

  /** The .build file for the game's build planner for the build on screen (api.lua `exportGameFile`); nothing is calculated. */
  async exportGameFile(name?: string): Promise<GameFile> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const slot = this.slots[0] as Slot;
    return this.exclusive(slot, async () => {
      await this.catchUp(slot, true);
      await this.ensureWorker(slot);
      const { json, fileName } = await this.call(
        slot,
        "exportGameFile",
        name === undefined ? {} : { name },
        this.opts.calcTimeoutMs,
      );
      return { json, fileName };
    });
  }

  /**
   * The lines of the build on screen that PoB2 did not (fully) understand (api.lua `uncounted`). Nothing is calculated, so
   * worker 0 answers once it has caught up; the answer is kept for the build state it was taken at.
   */
  uncounted(): Promise<Outcome<UncountedLine[]>> {
    this.assertOpen();
    if (this.desired.loadToken === null) return Promise.reject(new EngineError("No build is loaded"));
    const version = this.desired.version;
    if (this.uncountedAnswer?.version === version) return this.uncountedAnswer.lines;
    const slot = this.slots[0] as Slot;
    const lines = this.exclusive(slot, async () => {
      await this.catchUp(slot, true);
      await this.ensureWorker(slot);
      return (await this.call(slot, "uncounted", {}, this.opts.calcTimeoutMs)).lines;
    }).then(
      (value): Outcome<UncountedLine[]> =>
        version === this.desired.version ? { status: "ok", value } : SUPERSEDED,
    );
    this.uncountedAnswer = { version, lines };
    lines.then(
      (outcome) => {
        if (outcome.status !== "ok" && this.uncountedAnswer?.lines === lines) this.uncountedAnswer = null;
      },
      () => {
        if (this.uncountedAnswer?.lines === lines) this.uncountedAnswer = null;
      },
    );
    return lines;
  }

  /**
   * The skills to choose from, asked of worker 0 once and kept for the life of the pool. The first call calculates every skill,
   * which takes seconds, and leaves worker 0 with an empty build; its next display command brings it back to the current state.
   */
  listSkills(): Promise<SkillInfo[]> {
    this.assertOpen();
    this.skillList ??= this.exclusive(this.slots[0] as Slot, async () => {
      const slot = this.slots[0] as Slot;
      await this.ensureWorker(slot);
      try {
        return (await this.call(slot, "listSkills", {}, this.opts.loadTimeoutMs)).skills;
      } finally {
        if (slot.client) slot.applied = emptyState();
      }
    }).catch((e: unknown) => {
      this.skillList = null;
      throw e;
    });
    return this.skillList;
  }

  /**
   * The ids of the skills that give a damage figure (api.lua `usableSkills`), calculated once per device and data version: the
   * answer is kept in memory and, with `usableCache`, in the store under the pinned PoB2 commit. A cached answer resolves
   * without a calculation. Otherwise a helper worker (worker 0 only in a pool of one) calculates the skills of `listSkills` in
   * chunks of 25, each as a job of its own on the worker's queue, so a search or a node value run that is queued goes before the next
   * chunk. The calculation replaces the worker's build; the last chunk brings the worker back to the current state, and a
   * batch that comes before that brings it back itself. The build on screen on worker 0 is not touched in a larger pool.
   */
  usableSkills(): Promise<string[]> {
    this.assertOpen();
    this.usable ??= this.findUsableSkills().catch((e: unknown) => {
      this.usable = null;
      throw e;
    });
    return this.usable;
  }

  private async findUsableSkills(): Promise<string[]> {
    const cache = this.usableCache;
    const key = cache && `usable-skills:${cache.key}`;
    if (cache && key) {
      const hit = await cache.store.get<string[]>(key).catch(() => undefined);
      if (Array.isArray(hit)) return hit;
    }
    const ids = (await this.listSkills()).map((s) => s.id);
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    const found: string[] = [];
    for (let from = 0; from < ids.length; from += USABLE_CHUNK) {
      const part = ids.slice(from, from + USABLE_CHUNK);
      const last = from + USABLE_CHUNK >= ids.length;
      await this.exclusive(slot, async () => {
        this.assertOpen();
        await this.ensureWorker(slot);
        try {
          const r = await this.call(
            slot,
            "usableSkills",
            { ids: part },
            this.opts.calcTimeoutMs + this.opts.perItemTimeoutMs * part.length,
            part.length,
          );
          found.push(...r.ids);
        } finally {
          // the worker no longer holds the build the pool wants
          if (slot.client) slot.applied = emptyState();
        }
        if (last && this.desired.loadToken !== null) await this.syncForEvaluation(slot);
      });
    }
    if (cache && key) await cache.store.put(key, found).catch(() => {});
    return found;
  }

  /**
   * Every unique item of PoB2's data that fits a place of the build on screen, calculated with the item in the place (api.lua
   * `rankUniques`), by place. A helper brought to the current state counts the candidates (`listUniques`, no calculation) and then
   * measures them in chunks of `UNIQUE_CHUNK`, each a job of its own on the worker's queue, so a search that is queued goes before
   * the next chunk; `onProgress` hears `done` of `total` after each chunk. The command leaves the helper's build as it is, so no
   * state is lost. Superseded (and nothing kept) when the build, the display tree or the main skill changed meanwhile or the
   * `signal` was aborted. With a `key` that names the build and the data (the caller's choice: tree, gear, skill, level, PoB2 commit,
   * engine id, and whether `worn` was asked) a finished ranking is kept in memory and answered at once the next time. With `worn` a
   * second stage follows the chunks (`measureWorn` for the pre-selection, in chunks of `WORN_CHUNK`); `onProgress` then counts the
   * measured candidates and the worn ones together.
   */
  async rankUniques(
    options: {
      key?: string;
      slots?: readonly UniqueSlot[];
      signal?: AbortSignal;
      onProgress?: (done: number, total: number) => void;
      /**
       * The second number: with the build's character level and gear tier, the candidates of `wornPreselection` are measured
       * worn (`measureWorn`) and their rows carry `worn`. Left out: the first number only. A ranking of some `slots` is never kept.
       */
      worn?: { level: number; tier: GearTier };
    } = {},
  ): Promise<Outcome<UniqueRanking>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const kept = options.key === undefined ? undefined : this.uniqueRankings.get(options.key);
    if (kept) {
      options.onProgress?.(kept.total, kept.total);
      return { status: "ok", value: kept };
    }
    const version = this.desired.version;
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    const slots = options.slots ? [...options.slots] : undefined;
    const counts = await this.exclusive(slot, async () => {
      await this.syncForEvaluation(slot);
      return await this.call(slot, "listUniques", slots ? { slots } : {}, this.opts.calcTimeoutMs);
    });
    const found: UniqueCandidate[] = [];
    for (let offset = 0; offset < counts.total; offset += UNIQUE_CHUNK) {
      if (options.signal?.aborted || version !== this.desired.version) return SUPERSEDED;
      const part = await this.exclusive(slot, async () => {
        this.assertOpen();
        await this.syncForEvaluation(slot);
        return await this.call(
          slot,
          "rankUniques",
          { ...(slots && { slots }), offset, limit: UNIQUE_CHUNK },
          this.opts.calcTimeoutMs + this.opts.perItemTimeoutMs * UNIQUE_CHUNK,
          UNIQUE_CHUNK,
        );
      });
      found.push(...part.candidates);
      options.onProgress?.(Math.min(counts.total, offset + UNIQUE_CHUNK), counts.total);
    }
    if (options.signal?.aborted || version !== this.desired.version) return SUPERSEDED;
    if (options.worn) {
      // the pre-selection of the first number, measured worn in chunks (each a job of its own, as above)
      const chosen = wornPreselection(found, options.worn.level);
      const total = counts.total + chosen.length;
      for (let at = 0; at < chosen.length; at += WORN_CHUNK) {
        if (options.signal?.aborted || version !== this.desired.version) return SUPERSEDED;
        const part = chosen.slice(at, at + WORN_CHUNK);
        const answer = await this.exclusive(slot, async () => {
          this.assertOpen();
          await this.syncForEvaluation(slot);
          return await this.call(
            slot,
            "measureWorn",
            { candidates: part.map((c) => ({ slot: c.slot, name: c.name })), tier: options.worn?.tier },
            this.opts.calcTimeoutMs + this.opts.perItemTimeoutMs * 20 * part.length,
            20 * part.length,
          );
        });
        part.forEach((c, i) => {
          const m = answer.candidates[i];
          if (m) c.worn = { damageChange: m.damageChange, survivalChange: m.survivalChange };
        });
        options.onProgress?.(counts.total + Math.min(chosen.length, at + WORN_CHUNK), total);
      }
    }
    if (options.signal?.aborted || version !== this.desired.version) return SUPERSEDED;
    const wanted = new Set<UniqueSlot>(slots ?? UNIQUE_SLOTS);
    const value: UniqueRanking = {
      total: counts.total,
      skipped: counts.skipped,
      slots: UNIQUE_SLOTS.filter((s) => wanted.has(s)).map((s) => ({
        slot: s,
        candidates: found.filter((c) => c.slot === s).sort(compareUniques),
      })),
    };
    if (options.key !== undefined && slots === undefined) this.uniqueRankings.set(options.key, value);
    return { status: "ok", value };
  }

  /**
   * The rules PoB2 holds (api.lua `rules`) as the exact JSON text the engine wrote, kept in memory for the life of the pool
   * only: the text also holds the planner's own assumptions and format (api.lua ships with the app), so a store keyed by the
   * pinned commit would hand out an old text after an app update. A helper answers without a calculation; no build is touched and the state a worker holds stays valid.
   */
  rules(): Promise<string> {
    return this.ruleText(
      "rules",
      async (slot) => (await this.call(slot, "rules", {}, this.opts.loadTimeoutMs)).text,
    );
  }

  /**
   * A build's XML converted to the newest tree PoB2 knows (api.lua `convertBuildXml`), on a helper; the answer says what fell
   * away. Nothing is kept and no build on screen is changed: the helper is marked as holding nothing and caught up behind the
   * answer. An import asks this before it loads the build.
   */
  async convertBuildXml(xml: string, to?: string): Promise<TreeConversion> {
    this.assertOpen();
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    // a conversion that ends in an error may have loaded part of the build: the worker then holds nothing we know of
    let touched = true;
    try {
      return await this.exclusive(slot, async () => {
        await this.ensureWorker(slot);
        const client = slot.client;
        try {
          const conversion = (
            await this.call(slot, "convertBuildXml", { xml, ...(to && { to }) }, this.opts.loadTimeoutMs)
          ).conversion;
          // only a conversion loads a build into the worker; an answer of "nothing to do" leaves it as it was
          touched = conversion.converted;
          return conversion;
        } catch (e) {
          // a worker PoB2 reported an error on is replaced, its text never shown
          if (e instanceof EngineError && e.message.includes(POISONED) && slot.client === client && client) {
            this.lose(slot, client);
            this.replace(slot);
          }
          throw e;
        } finally {
          if (touched && slot.client) slot.applied = emptyState();
        }
      });
    } finally {
      if (touched && this.desired.loadToken !== null)
        void this.exclusive(slot, () => this.syncForEvaluation(slot)).catch(() => {});
    }
  }

  /** The ids of the passive nodes with stat lines of one PoB2 tree (api.lua `treeNodeIds`) as JSON text, kept in memory like `rules`. */
  treeNodeIds(version: string): Promise<string> {
    return this.ruleText(
      `tree-node-ids:${version}`,
      async (slot) => (await this.call(slot, "treeNodeIds", { version }, this.opts.loadTimeoutMs)).text,
    );
  }

  /** The nodes of one PoB2 tree that change with the class (api.lua `classVariants`) as JSON text, kept in memory like `rules`. */
  classVariants(version: string): Promise<string> {
    return this.ruleText(
      `class-variants:${version}`,
      async (slot) => (await this.call(slot, "classVariants", { version }, this.opts.loadTimeoutMs)).text,
    );
  }

  /** The level and support rules of one skill (api.lua `skillRules`) as JSON text, kept in memory like `rules`. Rejects an unknown skill. */
  skillRules(skill: string): Promise<string> {
    return this.ruleText(
      `skill-rules:${skill}`,
      async (slot) => (await this.call(slot, "skillRules", { skill }, this.opts.loadTimeoutMs)).text,
    );
  }

  private ruleText(name: string, ask: (slot: Slot) => Promise<string>): Promise<string> {
    this.assertOpen();
    const known = this.ruleTexts.get(name);
    if (known) return known;
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    const made = this.exclusive(slot, async () => {
      this.assertOpen();
      await this.ensureWorker(slot);
      return ask(slot);
    }).catch((e: unknown) => {
      this.ruleTexts.delete(name);
      throw e;
    });
    this.ruleTexts.set(name, made);
    return made;
  }

  /**
   * Makes a build from nothing on worker 0 and returns it as a PoB code. The state the pool wants is not changed: the caller
   * imports the code like a pasted one. Worker 0 holds the new build until its next display command, which first brings it
   * back to the current state. Superseded when a newer call came before this one started.
   */
  async createBuildCode(request: CreateBuildRequest): Promise<Outcome<NewBuildCode>> {
    this.assertOpen();
    const seq = ++this.newBuildSeq;
    const slot = this.slots[0] as Slot;
    return this.exclusive(slot, async () => {
      if (seq !== this.newBuildSeq) return SUPERSEDED;
      return this.reportingSteps(slot, async () => {
        await this.ensureWorker(slot);
        try {
          const { build } = await this.call(slot, "createBuild", request, this.opts.chooseTimeoutMs);
          const { xml } = await this.call(slot, "exportBuild", {}, this.opts.calcTimeoutMs);
          const value = {
            code: await encodePobCode(xml),
            gear: build.gear,
            gearTier: build.gearTier,
            supports: build.supports,
            ...gearPlanOf(build),
            ...companionsOf(build),
            skillDisabled: build.skillDisabled,
          };
          return { status: "ok", value } as const;
        } finally {
          // the worker no longer holds what the pool wants; the catch-up reloads it
          if (slot.client) slot.applied = emptyState();
        }
      });
    });
  }

  /**
   * The build on screen with gear, support gems and helper skills chosen fresh for its tree and level, as a PoB code: the
   * engine's `checkpoint` with the request (see `fitRequest`), on worker 0 like `setGearTierCode`. The state the pool wants is
   * not changed: the caller imports the code.
   */
  fitCode(request: CheckpointRequest): Promise<Outcome<NewBuildCode>> {
    return this.changeMade("checkpoint", request);
  }

  /**
   * The same on a helper, for a proposal: the build on screen with the request's tree fitted, as a code, with the numbers. The
   * display and its tree stay; the helper is brought back to the current state behind the answer. Superseded when the build
   * changed meanwhile.
   */
  async fitOnHelper(request: CheckpointRequest): Promise<Outcome<NewBuildCode>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const version = this.desired.version;
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    const value = await this.exclusive(slot, () =>
      this.reportingSteps(slot, async () => {
        await this.syncForEvaluation(slot);
        try {
          const { build } = await this.call(slot, "checkpoint", request, this.opts.chooseTimeoutMs);
          const { xml } = await this.call(slot, "exportBuild", {}, this.opts.calcTimeoutMs);
          return await this.codeOf(xml, build);
        } finally {
          if (slot.client) slot.applied = emptyState();
        }
      }),
    );
    void this.exclusive(slot, () => this.syncForEvaluation(slot)).catch(() => {});
    return version === this.desired.version ? { status: "ok", value } : SUPERSEDED;
  }

  /** The answer of a change of the made build: the code of its XML and what the engine said about it. */
  private async codeOf(
    xml: string,
    build: NewBuildInfo & { changed?: boolean; questChoices?: QuestChoice[] },
  ): Promise<NewBuildCode> {
    return {
      code: await encodePobCode(xml),
      choice: choiceKey(build),
      gear: build.gear,
      gearTier: build.gearTier,
      level: build.level,
      stats: build.stats,
      ...(build.changed !== undefined && { changed: build.changed }),
      supports: build.supports,
      ...gearPlanOf(build),
      ...companionsOf(build),
      ...(build.questChoices !== undefined && { questChoices: build.questChoices }),
      skillDisabled: build.skillDisabled,
    };
  }

  private async changeMade<K extends "checkpoint">(
    kind: K,
    request: RequestMap[K],
  ): Promise<Outcome<NewBuildCode>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const seq = ++this.newBuildSeq;
    const slot = this.slots[0] as Slot;
    return this.exclusive(slot, async () => {
      if (seq !== this.newBuildSeq) return SUPERSEDED;
      return this.reportingSteps(slot, async () => {
        await this.catchUp(slot, true);
        await this.ensureWorker(slot);
        try {
          // choosing gear, support gems and helper skills calculates every candidate, so it gets the long limit
          const { build } = await this.call(slot, kind, request, this.opts.chooseTimeoutMs);
          const { xml } = await this.call(slot, "exportBuild", {}, this.opts.calcTimeoutMs);
          return { status: "ok", value: await this.codeOf(xml, build) } as const;
        } finally {
          // the worker holds a build the pool did not ask for; the catch-up reloads it
          if (slot.client) slot.applied = emptyState();
        }
      });
    });
  }

  /**
   * The made build on screen as it would be at each checkpoint (api.lua `checkpoint`), spread over all evaluation slots (worker 0
   * alone in a pool of one). The slots pull from one shared queue. Each slot is brought to the current state once, before its
   * first checkpoint, and keeps its lock for the whole run, so nothing else can load a build between two checkpoints. That is
   * enough because the engine's `checkpoint` sets tree, level, gem level, gear and supports from its request alone: the answer of
   * one does not depend on the one before (the engine test shows it). Afterwards the slot's state counts as unknown and the next
   * catch-up reloads the build. The answer is in the order of `list`, whichever slot was first. Superseded when the build, the
   * display tree or the main skill changed meanwhile (checked before each checkpoint and at the end). An aborted `signal` starts
   * no new checkpoint and answers the gap-free start of the list (what is finished from index 0 up to the first unfinished
   * one). A failure on one slot stops the others and is thrown. `onProgress(done, total)` counts the finished checkpoints.
   */
  async checkpoints(
    list: readonly CheckpointRequest[],
    options: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
  ): Promise<Outcome<CheckpointInfo[]>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const version = this.desired.version;
    // no more slots than checkpoints: a slot that gets none would reload its build afterwards for nothing
    const slots = [...this.evaluationSlots()]
      .sort((a, b) => a.load - b.load)
      .slice(0, Math.max(1, list.length));
    const results: (CheckpointInfo | undefined)[] = new Array(list.length).fill(undefined);
    let next = 0;
    let finished = 0;
    let failure: Error | undefined;
    let superseded = false;
    await Promise.all(
      slots.map((slot) =>
        this.exclusive(slot, async () => {
          if (next >= list.length || failure || superseded || options.signal?.aborted) return;
          await this.syncForEvaluation(slot);
          try {
            while (next < list.length && !failure && !superseded && !options.signal?.aborted) {
              if (version !== this.desired.version) {
                superseded = true;
                return;
              }
              this.assertOpen();
              const index = next++;
              const { build } = await this.call(
                slot,
                "checkpoint",
                list[index] as CheckpointRequest,
                this.opts.chooseTimeoutMs,
              );
              results[index] = build;
              finished++;
              options.onProgress?.(finished, list.length);
            }
          } finally {
            // the helper holds a build the pool did not ask for; the next catch-up reloads it
            if (slot.client) slot.applied = emptyState();
          }
        }).catch((e: unknown) => {
          failure ??= e as Error;
        }),
      ),
    );
    if (failure) throw failure;
    if (superseded || version !== this.desired.version) return SUPERSEDED;
    const start: CheckpointInfo[] = [];
    for (const r of results) {
      if (r === undefined) break;
      start.push(r);
    }
    return { status: "ok", value: start };
  }

  /**
   * One build made from nothing per skill (api.lua `createBuild` with `allMinions`), spread over the evaluation workers (worker 0
   * alone in a pool of one). The workers pull from one shared queue, in chunks of `RANK_CHUNK` builds, each chunk a job of its
   * own on the worker's queue, so other work that is queued goes before the next chunk. The answer is in the order of
   * `request.skills`, whichever worker was first. A build the engine refuses is a measure with `ok: false` and its message;
   * a failure of the worker itself is thrown. An aborted `signal` starts no new chunk and answers what is finished (a gap-free
   * start is not needed: every measure stands alone). `onMeasure` hears each measure as it is done. The calculation replaces
   * the worker's build, so each worker's state counts as unknown afterwards; once the run has ended every worker it used is
   * brought back to the build on screen (as after `usableSkills`), and the display worker is not touched in a larger pool.
   */
  async rankSkills(
    request: RankMeasureRequest,
    options: {
      signal?: AbortSignal;
      onMeasure?: (measure: RankMeasure, done: number, total: number) => void;
    } = {},
  ): Promise<RankMeasure[]> {
    this.assertOpen();
    const list = request.skills;
    const results: (RankMeasure | undefined)[] = new Array(list.length).fill(undefined);
    const slots = [...this.evaluationSlots()]
      .sort((a, b) => a.load - b.load)
      .slice(0, Math.max(1, Math.ceil(list.length / RANK_CHUNK)));
    let next = 0;
    let finished = 0;
    let failure: Error | undefined;
    const stopped = () => failure !== undefined || options.signal?.aborted === true;
    const worker = async (slot: Slot): Promise<void> => {
      let used = false;
      while (next < list.length && !stopped()) {
        const from = next;
        next = Math.min(list.length, next + RANK_CHUNK);
        used = true;
        await this.exclusive(slot, async () => {
          this.assertOpen();
          await this.ensureWorker(slot);
          try {
            for (let i = from; i < Math.min(list.length, from + RANK_CHUNK); i++) {
              if (stopped()) {
                // the unmeasured rest of the chunk goes back to nobody: a stopped run has no use for it
                return;
              }
              const id = list[i] as string;
              let measure: RankMeasure;
              try {
                const { build } = await this.call(
                  slot,
                  "createBuild",
                  {
                    className: request.className,
                    level: request.level,
                    skill: id,
                    gear: request.tier,
                    ...(!request.supports && { supports: 0 }),
                    allMinions: true,
                  },
                  this.opts.chooseTimeoutMs,
                );
                measure = { id, ok: true, build };
              } catch (e) {
                // the engine refuses a build it cannot make; the worker itself failing or timing out is not that
                if (e instanceof EngineTimeoutError || e instanceof EngineWorkerError) throw e;
                measure = {
                  id,
                  ok: false,
                  message: (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "",
                };
              }
              results[i] = measure;
              finished++;
              options.onMeasure?.(measure, finished, list.length);
            }
          } finally {
            // the worker holds a build the pool did not ask for
            if (slot.client) slot.applied = emptyState();
          }
        }).catch((e: unknown) => {
          failure ??= e as Error;
        });
      }
      if (used && this.desired.loadToken !== null && !this.disposed) {
        // put the helper back to the build on screen; a failure here shows up when the helper is used next
        await this.exclusive(slot, async () => {
          await this.syncForEvaluation(slot);
        }).catch(() => {});
      }
    };
    await Promise.all(slots.map((slot) => worker(slot)));
    if (failure) throw failure;
    return results.filter((r): r is RankMeasure => r !== undefined);
  }

  // ---- the other workers ----

  /**
   * Calculates candidates, each a difference to the tree on screen (the display tree; the loaded build's own tree while no
   * setTree has been asked), with the chosen main skill, on the workers other than the display worker. A helper is first
   * brought to the current state (build, display tree, main skill). A pool with one worker uses worker 0 as it is, which is
   * busy for the time. The batch is cut into small parts that the workers take one after the other. `null` marks a
   * candidate the engine refused (see `evaluateMany` in api.lua). Superseded when the build, the display tree or the main
   * skill changed while it ran. `remove` lists must be complete (the caller includes the dependents).
   */
  async evaluateMany(candidates: readonly NodeChange[]): Promise<Outcome<(Stats | null)[]>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const results: (Stats | null)[] = new Array(candidates.length).fill(null);
    if (candidates.length === 0) return { status: "ok", value: results };
    const version = this.desired.version;
    const slots = this.evaluationSlots();
    const size = Math.max(1, Math.ceil(candidates.length / (slots.length * 3)));
    let next = 0;
    let failure: Error | undefined;
    await Promise.all(
      slots.map((slot) =>
        this.exclusive(slot, async () => {
          if (next >= candidates.length || failure) return;
          await this.syncForEvaluation(slot);
          while (next < candidates.length && !failure) {
            const from = next;
            next = Math.min(candidates.length, next + size);
            const part = candidates.slice(from, next);
            const r = await this.call(
              slot,
              "evaluateMany",
              {
                candidates: part.map((c) => ({
                  add: [...c.add],
                  remove: [...c.remove],
                  ...(c.attributes && { attributes: c.attributes }),
                })),
              },
              this.opts.calcTimeoutMs + this.opts.perItemTimeoutMs * part.length,
              part.length * this.opts.candidateWeight,
            );
            r.results.forEach((stats, i) => {
              results[from + i] = stats;
            });
          }
        }).catch((e: unknown) => {
          failure ??= e as Error;
        }),
      ),
    );
    if (failure) throw failure;
    return version === this.desired.version ? { status: "ok", value: results } : SUPERSEDED;
  }

  /**
   * The change of `stat` for each node added alone to the tree on screen (api.lua `nodePower`), cut into parts over the
   * workers when `nodeIds` is given. Without `nodeIds` one worker does the default list (every unallocated node of the
   * tree and of the ascendancy), which takes seconds. `base` is the stats of the build. Only the first part asks for the
   * power of an attribute node (`attributes: false` leaves it out altogether).
   */
  async nodePower(
    stat: PowerStat,
    nodeIds?: readonly number[],
    options: { attributes?: boolean } = {},
  ): Promise<Outcome<NodePowerResult>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const version = this.desired.version;
    const slots = this.evaluationSlots();
    const power: Record<string, number | null> = {};
    let base: Stats | undefined;
    let attributes: NodePowerResult["attributes"] | undefined;
    const parts: (readonly number[] | undefined)[] = [];
    if (nodeIds === undefined) parts.push(undefined);
    else {
      const size = Math.max(1, Math.ceil(nodeIds.length / (slots.length * 3)));
      for (let i = 0; i < nodeIds.length; i += size) parts.push(nodeIds.slice(i, i + size));
      if (parts.length === 0) parts.push([]);
    }
    let next = 0;
    let failure: Error | undefined;
    await Promise.all(
      slots.map((slot) =>
        this.exclusive(slot, async () => {
          if (next >= parts.length || failure) return;
          await this.syncForEvaluation(slot);
          while (next < parts.length && !failure) {
            const first = next === 0;
            const part = parts[next++];
            const askAttributes = options.attributes !== false && first;
            const r = await this.call(
              slot,
              "nodePower",
              {
                stat,
                ...(part && { nodeIds: [...part] }),
                ...(!askAttributes && { attributes: false }),
              },
              part
                ? this.opts.calcTimeoutMs + this.opts.perItemTimeoutMs * part.length
                : this.opts.calcTimeoutMs + this.opts.perItemTimeoutMs * 4000,
              (part?.length ?? 4000) * this.opts.candidateWeight,
            );
            base ??= r.base;
            attributes ??= r.attributes;
            Object.assign(power, r.power);
          }
        }).catch((e: unknown) => {
          failure ??= e as Error;
        }),
      ),
    );
    if (failure) throw failure;
    if (version !== this.desired.version || !base) return SUPERSEDED;
    return { status: "ok", value: { base, power, attributes: attributes ?? null } };
  }

  /**
   * From now on the evaluation workers (`evaluateMany`, `nodePower`, `powerGroups`, `verifyTree`, `fitOnHelper`) calculate on
   * this build, a PoB code, and its own tree, instead of the build and tree on screen; candidates are then differences to that
   * tree. Nothing is loaded until a worker is asked for something. The display worker is not touched in a pool of several; in a
   * pool of one it is the evaluation worker, and the next display request brings it back to the screen. `null` ends it: every
   * evaluation worker is brought back to the build on screen behind the answer (the lock of the slot keeps the next job waiting
   * for that), and the next job finds the screen's build whether or not this has finished. For a search over a tree that is
   * not the one on screen (the rounds of Optimise): the caller sets the frame, searches, and clears it in every case.
   */
  async setFrame(code: string | null): Promise<void> {
    this.assertOpen();
    if (code === null) {
      if (this.frame === null) return;
      this.frame = null;
      if (this.desired.loadToken === null) return;
      await Promise.all(
        this.evaluationSlots().map((slot) =>
          this.exclusive(slot, () => this.syncForEvaluation(slot)).catch(() => {}),
        ),
      );
      return;
    }
    this.frame = { token: {}, xml: await decodePobCode(code) };
  }

  /** Stops every worker. Pending requests fail. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const slot of this.slots) {
      slot.client?.terminate();
      slot.client = null;
    }
    const error = new EngineError("The engine pool was disposed");
    for (const r of this.pending.values()) r.reject(error);
    this.pending.clear();
  }

  // ---- internals ----

  private assertOpen(): void {
    if (this.disposed) throw new EngineError("The engine pool was disposed");
  }

  /**
   * Groups of nodes with the same effect (api.lua `powerGroups`): the nodes `nodePower` calculates by default for the tree on
   * screen, grouped by their mods. No calculation; answered by a helper brought to the current state. Node ids.
   */
  async powerGroups(): Promise<Outcome<number[][]>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const version = this.desired.version;
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    const groups = await this.exclusive(slot, async () => {
      await this.syncForEvaluation(slot);
      return (await this.call(slot, "powerGroups", {}, this.opts.calcTimeoutMs)).groups;
    });
    return version === this.desired.version ? { status: "ok", value: groups } : SUPERSEDED;
  }

  /**
   * The numbers `setTree` gives for a tree, on a helper brought to the current state first. The helper holds the tree
   * afterwards; it is set back to the tree on screen at once, behind this answer (the lock of the slot keeps the next
   * batch waiting for that). A pool with one worker uses worker 0, which the display catches up again. Superseded when the
   * build, the display tree or the main skill changed meanwhile.
   */
  async verifyTree(tree: TreeSpec): Promise<Outcome<Stats>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("No build is loaded");
    const version = this.desired.version;
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    const stats = await this.exclusive(slot, async () => {
      await this.syncForEvaluation(slot);
      const answer = await this.call(slot, "setTree", { tree }, this.opts.calcTimeoutMs);
      this.forgetTree(slot);
      return answer.stats;
    });
    // set back behind the answer
    void this.exclusive(slot, () => this.syncForEvaluation(slot)).catch(() => {});
    return version === this.desired.version ? { status: "ok", value: stats } : SUPERSEDED;
  }

  /**
   * An item as the game copies it, measured in each place it fits in the build on screen (api.lua `checkItem`), on a helper
   * brought to the current state; nothing is kept and no build is changed. Refused with a sentence while a frame is set
   * (Optimise calculates in rounds then, and a helper would measure the frame, not the build on screen). Superseded when
   * the build, the display tree or the main skill changed meanwhile. The engine's own sentences (what it does not
   * recognise, and so on) come as an `EngineError`.
   */
  async checkItem(text: string, slotName?: WearSlot): Promise<Outcome<ItemCheck>> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("Make or import a build first.");
    if (this.frame) throw new EngineError(OPTIMISE_RUNNING);
    const version = this.desired.version;
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    const check = await this.exclusive(slot, async () => {
      if (this.frame) throw new EngineError(OPTIMISE_RUNNING);
      await this.syncForEvaluation(slot);
      const answer = await this.call(
        slot,
        "checkItem",
        { text, ...(slotName && { slot: slotName }) },
        this.opts.calcTimeoutMs + this.opts.perItemTimeoutMs * 40,
        40,
      );
      return answer.check;
    });
    return version === this.desired.version ? { status: "ok", value: check } : SUPERSEDED;
  }

  /**
   * The numbers of another build, a guide's, as its XML (checked by `guideCodeRefusal`) gives them: loaded on a helper
   * that is not brought to the build on screen first, since that would be replaced at once. Nothing is kept and no
   * build is changed: the helper is marked as holding nothing and brought back to the current state (or to the frame,
   * when one is set) behind the answer. The display worker of a pool of several is never touched; in a pool of one it
   * is the helper and the next display request catches it up. A worker that Path of Building 2 reported an error on
   * is replaced.
   */
  async compareGuide(xml: string): Promise<BuildInfo> {
    this.assertOpen();
    if (this.desired.loadToken === null) throw new EngineError("Make or import a build first.");
    const slot = this.evaluationSlots().reduce((best, x) => (x.load < best.load ? x : best));
    try {
      return await this.exclusive(slot, async () => {
        await this.ensureWorker(slot);
        const client = slot.client;
        try {
          return (await this.call(slot, "loadBuild", { xml }, this.opts.loadTimeoutMs)).build;
        } catch (e) {
          if (e instanceof EngineError && e.message.includes(POISONED)) {
            if (slot.client === client && client) {
              this.lose(slot, client);
              this.replace(slot);
            }
            throw new EngineError(GUIDE_UNREADABLE);
          }
          throw e;
        } finally {
          if (slot.client) slot.applied = emptyState();
        }
      });
    } finally {
      void this.exclusive(slot, () => this.syncForEvaluation(slot)).catch(() => {});
    }
  }

  /** Marks the tree a worker holds as not the one on screen, so that the next `sync` sets the right one. */
  private forgetTree(slot: Slot): void {
    const a = slot.applied;
    // without a display tree the loaded build's own tree is the right one: only a new load brings it back
    if (this.desired.treeToken === null) a.loadToken = null;
    a.treeToken = null;
    a.tree = null;
    a.version = -1;
  }

  /** The workers that calculate candidates: all but the display worker, or worker 0 when it is the only one. */
  private evaluationSlots(): Slot[] {
    return this.slots.length > 1 ? this.slots.slice(1) : this.slots;
  }

  /**
   * Brings a worker to the current state: the build, the display tree and the main skill. Worker 0 is caught up the way
   * the display requests do it; a helper through `sync`.
   */
  private async syncForEvaluation(slot: Slot): Promise<void> {
    const frame = this.frame;
    if (frame) {
      await this.ensureWorker(slot);
      await this.sync(
        slot,
        { ...emptyState(), version: FRAMED, loadToken: frame.token, xml: frame.xml },
        false,
      );
      return;
    }
    if (slot.index === 0) {
      await this.catchUp(slot, true);
      await this.ensureWorker(slot);
      return;
    }
    await this.ensureWorker(slot);
    await this.sync(slot, { ...this.desired }, false);
  }

  /** Runs `job` when everything queued before it on the worker is done. */
  private exclusive<T>(slot: Slot, job: () => Promise<T>): Promise<T> {
    slot.load++;
    const run = slot.lock.then(job);
    slot.lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run.finally(() => {
      slot.load--;
    });
  }

  /** A change of the build, asked of the display worker. `change` writes it into the wanted state. */
  private request<T>(kind: Kind, change: () => void): Promise<Outcome<T>> {
    try {
      this.assertOpen();
      if (kind !== "loadBuild" && this.desired.loadToken === null)
        throw new EngineError("No build is loaded");
    } catch (e) {
      return Promise.reject(e);
    }
    const token = {};
    const d = this.desired;
    d.version++;
    if (kind === "loadBuild") d.loadToken = token;
    else if (kind === "setTree") d.treeToken = token;
    else d.mainToken = token;
    change();
    // A newer request replaces older ones of its kind that have not been sent (a load also those of the old build).
    for (const [t, r] of this.pending) {
      if (t === this.inFlight) continue;
      if (r.kind === kind || kind === "loadBuild") {
        this.pending.delete(t);
        r.resolve(SUPERSEDED);
      }
    }
    return new Promise<Outcome<T>>((resolve, reject) => {
      this.pending.set(token, { kind, token, resolve: resolve as DisplayRequest["resolve"], reject });
      this.pump();
    });
  }

  /** Makes sure worker 0 works through the changes until it is at the current state. */
  private pump(): void {
    if (this.pumpQueued) return;
    this.pumpQueued = true;
    const slot = this.slots[0] as Slot;
    void this.exclusive(slot, async () => {
      this.pumpQueued = false;
      await this.catchUp(slot);
    }).catch(() => {});
  }

  /** Brings worker 0 to the current state; without `force` only while a request waits for it. */
  private async catchUp(slot: Slot, force = false): Promise<void> {
    let unmarked = 0;
    while (
      !this.disposed &&
      slot.applied.version !== this.desired.version &&
      (force || this.pending.size > 0)
    ) {
      try {
        await this.ensureWorker(slot);
      } catch (e) {
        // No worker can be started: everything that waits fails now; the next request tries again.
        for (const r of this.pending.values()) r.reject(e as Error);
        this.pending.clear();
        return;
      }
      this.unmarkedFailure = false;
      try {
        await this.sync(slot, { ...this.desired }, true);
      } catch (e) {
        // Each failed step that a request waited for has rejected it and is marked, so the next round goes on without
        // it. A failure nothing waited for (a reload) is not marked: it is tried once more (the worker may have been
        // replaced); a second one fails what waits behind it, since nothing else would answer those requests, and stops.
        if (this.unmarkedFailure && ++unmarked >= 2) {
          for (const r of this.pending.values()) r.reject(e as Error);
          this.pending.clear();
          return;
        }
      }
    }
  }

  /**
   * Brings a worker to `target` (loads the build, sets the tree, chooses the main skill, as far as it is not so
   * yet). With `settle`, the requests behind the steps are answered.
   */
  private async sync(slot: Slot, target: State, settle: boolean): Promise<void> {
    const a = slot.applied;
    if (target.loadToken && a.loadToken !== target.loadToken) {
      const token = target.loadToken;
      if (!this.failed.has(token)) {
        const r = await this.step(slot, token, settle, "loadBuild", () =>
          this.call(slot, "loadBuild", { xml: target.xml as string }, this.opts.loadTimeoutMs),
        );
        this.finish(token, settle, "loadBuild", r?.build);
      }
      a.loadToken = token;
      // A rejected load leaves no build the worker could be given again: a recycle would replay the rejected text.
      a.xml = this.failed.has(token) ? null : target.xml;
      a.treeToken = null;
      a.tree = null;
      a.mainToken = null;
      a.index = null;
    }
    if (target.treeToken && a.treeToken !== target.treeToken) {
      const token = target.treeToken;
      if (!this.failed.has(token)) {
        const tree = target.tree as TreeSpec;
        const r = await this.step(slot, token, settle, "setTree", () =>
          this.call(slot, "setTree", { tree }, this.opts.calcTimeoutMs),
        );
        this.finish(
          token,
          settle,
          "setTree",
          r && { stats: r.stats, unknownNodes: r.unknownNodes, points: r.points },
        );
      }
      a.treeToken = token;
      a.tree = target.tree;
    }
    if (target.mainToken && a.mainToken !== target.mainToken) {
      const token = target.mainToken;
      if (!this.failed.has(token)) {
        const index = target.index as number;
        const r = await this.step(slot, token, settle, "setMainSkill", () =>
          this.call(slot, "setMainSkill", { index }, this.opts.calcTimeoutMs),
        );
        this.finish(token, settle, "setMainSkill", r?.stats);
      }
      a.mainToken = token;
      a.index = target.index;
    }
    a.version = target.version;
  }

  /** Runs one command for a request: on failure the request is rejected, the step is marked, and the error goes on. */
  private async step<T>(
    slot: Slot,
    token: object,
    settle: boolean,
    kind: Kind,
    run: () => Promise<T>,
  ): Promise<T> {
    if (settle) this.inFlight = token;
    try {
      return await run();
    } catch (e) {
      // Only a request that still waits for the step marks it failed: a reload of a build whose own load was answered
      // long ago is not, or the next sync would skip the load and work on an empty build.
      if (settle && !this.pending.has(token)) this.unmarkedFailure = true;
      if (settle && this.pending.has(token)) {
        // The step counts as done, so that it is not tried again (not on this worker and not on a new one).
        this.failed.add(token);
        if (kind === "loadBuild") {
          slot.applied.loadToken = token;
          slot.applied.xml = null;
        } else if (kind === "setTree") slot.applied.treeToken = token;
        else slot.applied.mainToken = token;
        this.pending.get(token)?.reject(e as Error);
        this.pending.delete(token);
      }
      throw e;
    } finally {
      if (settle) this.inFlight = null;
    }
  }

  /** Answers the request behind a step: with the result when it is still the newest of its kind, else superseded. */
  private finish(token: object, settle: boolean, kind: Kind, value: unknown): void {
    if (!settle) return;
    const request = this.pending.get(token);
    if (!request) return;
    this.pending.delete(token);
    const d = this.desired;
    const newest = kind === "loadBuild" ? d.loadToken : kind === "setTree" ? d.treeToken : d.mainToken;
    // A load is always answered: what it says about the build is true whatever was asked since.
    if (kind === "loadBuild" || newest === token) request.resolve({ status: "ok", value } as Outcome<never>);
    else request.resolve(SUPERSEDED);
  }

  // ---- one worker ----

  /** Sends a request with a time limit; a worker that does not answer or fails is replaced. */
  private async call<K extends keyof RequestMap>(
    slot: Slot,
    type: K,
    body: RequestMap[K],
    timeoutMs: number,
    weight = 1,
  ): Promise<ResultMap[K]> {
    const client = slot.client;
    if (!client) throw new EngineError("The engine worker is not running");
    try {
      const result = await this.limited(client, client.request(type, body), type, timeoutMs);
      slot.calcs += weight;
      slot.memoryBytes = (result as { memoryBytes?: number }).memoryBytes ?? slot.memoryBytes;
      slot.peakMemoryBytes = Math.max(slot.peakMemoryBytes, slot.memoryBytes);
      if (slot.freshFromMemory) {
        // A replacement that is over the limit at once would be replaced again by an equal one: it may only grow further.
        slot.freshFromMemory = false;
        if (slot.memoryBytes > slot.memoryAllowed)
          slot.memoryAllowed = slot.memoryBytes + MEMORY_GROWTH_ALLOWED;
      }
      this.maybeRecycle(slot);
      return result;
    } catch (e) {
      if (
        e instanceof EngineTimeoutError ||
        e instanceof EngineWorkerError ||
        (e instanceof EngineError && e.message.includes(POISONED))
      ) {
        this.lose(slot, client);
        this.replace(slot);
      }
      throw e;
    }
  }

  /**
   * Waits for `promise`, the answer of `client`. It fails when the engine was silent for `silenceMs` or the call took
   * `hardFactor` times `expectedMs` (see PoolOptions).
   */
  private limited<T>(
    client: EngineClient,
    promise: Promise<T>,
    what: string,
    expectedMs: number,
    stallMs?: number,
  ): Promise<T> {
    const o = this.opts;
    const hardMs = expectedMs * o.hardFactor;
    return withLimits(promise, {
      silenceMs: o.silenceMs,
      hardMs,
      stallMs,
      watchProgress: stallMs === undefined ? undefined : (onProgress) => client.watchProgress(onProgress),
      visibility: o.visibility,
      now: o.now,
      watch: (onSign) => client.watch(onSign),
      fail: (kind: LimitKind) =>
        new EngineTimeoutError(
          kind === "silence"
            ? `The engine stopped answering ${what}: silent for ${o.silenceMs} ms`
            : what === "init"
              ? `The engine did not start within ${hardMs} ms`
              : `The engine did not answer ${what} within ${hardMs} ms`,
        ),
    });
  }

  /** The worker is gone or stuck: stop it. A new one is started when the slot is needed next. */
  private lose(slot: Slot, client: EngineClient): void {
    if (slot.client !== client) return;
    client.terminate();
    slot.client = null;
    slot.applied = emptyState();
    slot.calcs = 0;
    slot.memoryBytes = 0;
    slot.memoryAllowed = this.opts.memoryLimitBytes;
    slot.freshFromMemory = false;
  }

  /** After a worker was lost: starts a new one and brings it to the current state, without waiting for a request. */
  private replace(slot: Slot): void {
    if (this.disposed) return;
    void this.exclusive(slot, async () => {
      if (slot.client) return;
      await this.spawn(slot);
      if (slot.index === 0) await this.catchUp(slot, true);
      else await this.sync(slot, { ...this.desired, treeToken: null, tree: null }, false);
    }).catch(() => {});
  }

  private async ensureWorker(slot: Slot): Promise<void> {
    if (slot.client) return;
    await this.spawn(slot);
  }

  /** Starts a worker on the slot (the slot has none). */
  private async spawn(slot: Slot): Promise<void> {
    const client = await this.startClient();
    if (this.disposed) {
      client.terminate();
      throw new EngineError("The engine pool was disposed");
    }
    slot.client = client;
    client.watchSteps((step) => {
      if (this.stepSlot === slot) for (const listener of [...this.stepListeners]) listener(step);
    });
    slot.applied = emptyState();
    slot.calcs = 0;
    slot.memoryBytes = 0;
    slot.memoryAllowed = this.opts.memoryLimitBytes;
    slot.freshFromMemory = false;
  }

  /**
   * Calls `listener` with the step reports of the command the player waits for (createBuild, a gear change, a fit), and with
   * null when it has answered. Reports of any other worker are not passed on. Returns a function that stops it.
   */
  onStep(listener: (step: StepInfo | null) => void): () => void {
    this.stepListeners.add(listener);
    return () => this.stepListeners.delete(listener);
  }

  /** Runs `body`, a command on `slot` the player waits for: its step reports go to the `onStep` listeners; null when it ends. */
  private async reportingSteps<T>(slot: Slot, body: () => Promise<T>): Promise<T> {
    this.stepSlot = slot;
    try {
      return await body();
    } finally {
      if (this.stepSlot === slot) {
        this.stepSlot = null;
        for (const listener of [...this.stepListeners]) listener(null);
      }
    }
  }

  /** A new worker that has started PoB2. */
  private async startClient(): Promise<EngineClient> {
    const client = new EngineClient(this.opts.createWorker());
    try {
      await this.limited(
        client,
        client.init(this.opts.files),
        "init",
        this.opts.startTimeoutMs,
        this.opts.startStallMs,
      );
      return client;
    } catch (e) {
      client.terminate();
      throw e;
    }
  }

  private maybeRecycle(slot: Slot): void {
    if (slot.recycling || this.disposed) return;
    const overMemory = slot.memoryBytes > slot.memoryAllowed;
    if (slot.calcs < this.opts.recycleAfter && !overMemory) return;
    slot.recycling = true;
    void this.recycle(slot, overMemory)
      .catch(() => {})
      .finally(() => {
        slot.recycling = false;
      });
  }

  /**
   * Replaces the worker of a slot. The new worker starts and is brought to the state the old one has while the old
   * one keeps working; the old one ends only after the new one has taken its place.
   */
  private async recycle(slot: Slot, forMemory: boolean): Promise<void> {
    const old = slot.client;
    if (!old) return;
    const snapshot = { ...slot.applied };
    const fresh = await this.startClient();
    const next: State = emptyState();
    try {
      if (snapshot.loadToken && snapshot.xml !== null) {
        await this.callOn(fresh, "loadBuild", { xml: snapshot.xml }, this.opts.loadTimeoutMs);
        next.loadToken = snapshot.loadToken;
        next.xml = snapshot.xml;
        if (snapshot.treeToken && snapshot.tree) {
          await this.callOn(fresh, "setTree", { tree: snapshot.tree }, this.opts.calcTimeoutMs);
          next.treeToken = snapshot.treeToken;
          next.tree = snapshot.tree;
        }
        if (snapshot.mainToken && snapshot.index !== null) {
          await this.callOn(fresh, "setMainSkill", { index: snapshot.index }, this.opts.calcTimeoutMs);
          next.mainToken = snapshot.mainToken;
          next.index = snapshot.index;
        }
        next.version = snapshot.version;
      }
    } catch (e) {
      fresh.terminate();
      throw e;
    }
    // The swap happens between two jobs of the slot, so that nothing is sent to the old worker half way.
    await this.exclusive(slot, async () => {
      if (this.disposed || slot.client !== old) {
        fresh.terminate();
        return;
      }
      slot.client = fresh;
      slot.applied = next;
      slot.calcs = 0;
      slot.memoryBytes = 0;
      slot.memoryAllowed = this.opts.memoryLimitBytes;
      slot.freshFromMemory = forMemory;
      this.restarts[forMemory ? "memory" : "count"]++;
      old.terminate();
    });
  }

  private callOn<K extends keyof RequestMap>(
    client: EngineClient,
    type: K,
    body: RequestMap[K],
    timeoutMs: number,
  ): Promise<ResultMap[K]> {
    return this.limited(client, client.request(type, body), type, timeoutMs);
  }
}
