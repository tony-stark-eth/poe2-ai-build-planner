// Runs the Lua engine and PoB2 on it. Independent of the environment: the Web Worker and the Node scripts under
// app/engine/ use this file. Imports only types, so that Node can run it directly.
import type {
  Attribute,
  BuildInfo,
  CheckpointInfo,
  CheckpointRequest,
  CreateBuildRequest,
  EvaluationError,
  GameFile,
  GearTier,
  ItemCheck,
  NewBuildInfo,
  NodeChange,
  PowerStat,
  SkillInfo,
  Stats,
  StepKey,
  TreeConversion,
  TreeResult,
  TreeSpec,
  UncountedLine,
  UniqueChunk,
  UniqueCounts,
  UniqueSlot,
  UniqueWear,
  WearSlot,
  WornMeasure,
} from "./protocol";

/** The part of the Emscripten file system that is used here. */
export interface EmFS {
  mkdir(path: string): void;
  writeFile(path: string, data: Uint8Array | string): void;
  readFile(path: string): Uint8Array;
  readdir(path: string): string[];
  stat(path: string): { mode: number };
  isDir(mode: number): boolean;
  chdir(path: string): void;
  mount(type: unknown, opts: unknown, mountpoint: string): unknown;
  filesystems: Record<string, unknown>;
}

/** The module made by lua.js (see app/engine/build.sh). */
export interface LuaModule {
  FS: EmFS;
  _malloc(n: number): number;
  _free(p: number): void;
  _engine_open(): number;
  _engine_run(code: number, name: number): number;
  _engine_call(fn: number, arg: number): number;
  _engine_status(): number;
  _engine_memory(): number;
  _engine_lua_kb(): number;
  UTF8ToString(p: number): string;
  stringToUTF8(s: string, p: number, max: number): void;
  lengthBytesUTF8(s: string): number;
}

export type LuaFactory = (options: Record<string, unknown>) => Promise<LuaModule>;

/** Error raised by Lua code; `message` holds the Lua message with a traceback. */
export class LuaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LuaError";
  }
}

export interface LuaEngine {
  readonly module: LuaModule;
  /** Runs a chunk of Lua source; returns its first result as text. */
  run(code: string, name: string): string;
  /** Calls engine_api[fn](arg) in Lua; returns its result as text. */
  call(fn: string, arg?: string): string;
  /** Size of the WebAssembly memory in bytes. */
  memoryBytes(): number;
  /** Memory in use by the Lua state in KiB. */
  luaKb(): number;
  /** Lines the engine printed. */
  readonly log: string[];
}

/**
 * The line our Lua prints to say it is still working (app/engine/lua/prelude.lua, section 9). It is not kept in `log`;
 * `onAlive` is called instead. Printing is the one way out of Lua the build has, and it reaches the page at once.
 */
export const ALIVE_LINE = "@@alive@@";

/**
 * The line our Lua prints for each file it compiled (dialect.lua). Unlike the alive line, which only says the engine runs, it
 * says the start moved on; `onProgress` is called instead of keeping it in `log`.
 */
export const PROGRESS_LINE = "@@progress@@";

/** The start of the line our Lua prints for a step of a running command (prelude.lua, section 10): `@@step@@ key done total`. */
export const STEP_PREFIX = "@@step@@ ";

// A Record, so the compiler asks for every key of StepKey; host.ts imports types only, so it cannot use protocol.ts's list.
const STEP_KEY_SET: Record<StepKey, true> = {
  gear: true,
  supports: true,
  helpers: true,
  quests: true,
  numbers: true,
};

/** Reads a step line; null for any other text, an unknown key or numbers that make no sense. */
export function parseStepLine(line: string): { key: StepKey; done: number; total: number } | null {
  if (!line.startsWith(STEP_PREFIX)) return null;
  const [key, done, total] = line.slice(STEP_PREFIX.length).split(" ");
  const d = Number(done);
  const t = Number(total);
  if (key === undefined || !Object.hasOwn(STEP_KEY_SET, key)) return null;
  if (!Number.isInteger(d) || !Number.isInteger(t) || d < 0 || t < 1 || d > t) return null;
  return { key: key as StepKey, done: d, total: t };
}

/** Starts the module and opens a Lua state. */
export async function createLuaEngine(
  createLua: LuaFactory,
  onPrint?: (line: string) => void,
  onAlive?: () => void,
  onStep?: (step: { key: StepKey; done: number; total: number }) => void,
  onProgress?: () => void,
): Promise<LuaEngine> {
  const log: string[] = [];
  const sink = (line: string) => {
    if (line === ALIVE_LINE) {
      onAlive?.();
      return;
    }
    if (line === PROGRESS_LINE) {
      onProgress?.();
      return;
    }
    if (line.startsWith(STEP_PREFIX)) {
      const step = parseStepLine(line);
      if (step) onStep?.(step);
      return;
    }
    log.push(line);
    if (log.length > 500) log.shift();
    onPrint?.(line);
  };
  const m = await createLua({ noInitialRun: true, print: sink, printErr: sink });
  m._engine_open();

  const withStrings = <T>(strings: string[], f: (ptrs: number[]) => T): T => {
    const ptrs = strings.map((s) => {
      const size = m.lengthBytesUTF8(s) + 1;
      const p = m._malloc(size);
      m.stringToUTF8(s, p, size);
      return p;
    });
    try {
      return f(ptrs);
    } finally {
      for (const p of ptrs) m._free(p);
    }
  };
  const result = (ptr: number): string => {
    const text = m.UTF8ToString(ptr);
    if (m._engine_status() !== 0) throw new LuaError(text);
    return text;
  };
  return {
    module: m,
    log,
    run: (code, name) =>
      withStrings([code, name], ([c, n]) => result(m._engine_run(c as number, n as number))),
    call: (fn, arg = "") =>
      withStrings([fn, arg], ([f, a]) => result(m._engine_call(f as number, a as number))),
    memoryBytes: () => m._engine_memory(),
    luaKb: () => m._engine_lua_kb(),
  };
}

/** Where the files of PoB2 live in the engine's file system. The working directory is `${POB_ROOT}/src`. */
export const POB_ROOT = "/pob2";

function makeDirs(fs: EmFS, dir: string, made: Set<string>): void {
  let current = "";
  for (const part of dir.split("/").filter(Boolean)) {
    current += `/${part}`;
    if (made.has(current)) continue;
    try {
      fs.mkdir(current);
    } catch {
      // exists
    }
    made.add(current);
  }
}

/** Writes files (path relative to the PoB2 root, as in the manifest) into the engine's file system. */
export function writePobFiles(engine: LuaEngine, files: Iterable<readonly [string, Uint8Array]>): void {
  const fs = engine.module.FS;
  const made = new Set<string>();
  for (const [path, data] of files) {
    const full = `${POB_ROOT}/${path}`;
    makeDirs(fs, full.slice(0, full.lastIndexOf("/")), made);
    fs.writeFile(full, data);
  }
}

/** The Lua files of the engine itself (app/engine/lua), as text. */
export interface Shims {
  dialect: string;
  report: string;
  prelude: string;
  api: string;
}

export function writeShims(engine: LuaEngine, shims: Shims): void {
  const fs = engine.module.FS;
  makeDirs(fs, "/engine", new Set());
  fs.writeFile("/engine/dialect.lua", shims.dialect);
  fs.writeFile("/engine/report.lua", shims.report);
  fs.writeFile("/engine/prelude.lua", shims.prelude);
  fs.writeFile("/engine/api.lua", shims.api);
}

/** Time spent in the Lua files of PoB2 so far, ms (api.lua `compileTimes`). */
export interface CompileTimes {
  /** Translating PoB2's syntax (dialect.lua), summed over the files. */
  translateMs: number;
  /** Compiling the translated text to Lua functions (`load`), summed over the files. */
  compileMs: number;
  /** Files compiled. */
  files: number;
  /** Files that went through the tokenizer (the ones the pre-check found something in), and their size in bytes. */
  translated: number;
  translatedBytes: number;
}

export interface PobEngine {
  readonly engine: LuaEngine;
  readonly startMs: number;
  /** Of the start-up: how much of `startMs` went into translating and compiling. */
  readonly startTimes: CompileTimes;
  /** Translate and compile times since the start of the start-up. */
  compileTimes(): CompileTimes;
  /** Loads a build (XML), calculates it and returns what PoB2 holds for it. */
  loadBuild(xml: string): BuildInfo;
  /** The skills a player can choose as the main skill (api.lua `listSkills`). */
  listSkills(): SkillInfo[];
  /** The skills (default: all) that give a damage figure (api.lua `usableSkills`); the worker's build is replaced. */
  usableSkills(ids?: string[]): string[];
  /** How many unique items fit each place (api.lua `listUniques`); nothing is calculated. */
  listUniques(slots?: UniqueSlot[]): UniqueCounts;
  /** A part of the unique items measured in the build as it stands (api.lua `rankUniques`); the build is not touched. */
  rankUniques(request?: { slots?: UniqueSlot[]; offset?: number; limit?: number }): UniqueChunk;
  /** Unique items worn in the build as held, the other pieces taking over their resistances (api.lua `measureWorn`); the build is not touched. */
  measureWorn(request: { candidates: UniqueWear[]; tier?: GearTier | undefined }): {
    candidates: WornMeasure[];
  };
  /** An item as the game copies it, measured in each place it fits (api.lua `checkItem`); the build is not touched. */
  checkItem(request: { text: string; slot?: WearSlot | undefined }): ItemCheck;
  /** The rules PoB2 holds as JSON text, the same text every time (api.lua `rules`); the build is not touched. */
  rules(): string;
  /** A build's XML converted to the newest tree (api.lua `convertBuildXml`); the engine holds the loaded build afterwards. */
  convertBuildXml(xml: string, to?: string): TreeConversion;
  /** The ids of the passive nodes with stat lines of one tree as JSON text (api.lua `treeNodeIds`); the build is not touched. */
  treeNodeIds(version?: string): string;
  /** The nodes that change with the class, with each option's name and stat lines, as JSON text (api.lua `classVariants`); the build is not touched. */
  classVariants(version?: string): string;
  /** The level and support rules of one skill as JSON text (api.lua `skillRules`); the build is not touched. */
  skillRules(skill: string): string;
  /** Replaces the build by a new one made from nothing (api.lua `createBuild`). */
  createBuild(request: CreateBuildRequest): NewBuildInfo;
  /** Replaces the gear createBuild made by the gear of a tier (api.lua `setGearTier`); refuses a build with its own items. */
  setGearTier(tier: GearTier): NewBuildInfo;
  /** The made build at a character level with a partial tree (api.lua `checkpoint`); the build is changed. */
  checkpoint(request: CheckpointRequest): CheckpointInfo;
  /** Chooses the support gems again without the gems (ids) left out (api.lua `setSupports`); refuses a build with its own items. */
  setSupports(exclude: string[], onlyIfBetter?: boolean, supportsExcluded?: string[]): NewBuildInfo;
  /** Chooses the helper skills again without the skills (ids) left out (api.lua `setCompanions`); refuses a build with its own items. */
  setCompanions(exclude: string[]): NewBuildInfo;
  /** Puts a passive tree into the loaded build and calculates. */
  setTree(tree: TreeSpec): TreeResult;
  /** Chooses the skill group (1-based) the numbers refer to. */
  setMainSkill(index: number): Stats;
  /** The build as PoB2 saves it. */
  exportBuild(): string;
  /** The lines of the build PoB2 did not (fully) understand (api.lua `uncounted`); no calculation. */
  uncounted(): { lines: UncountedLine[] };
  /** The .build file for the game's build planner, made by PoB2's exporter (api.lua `exportGameFile`); no calculation. */
  exportGameFile(name?: string): GameFile;
  /** The numbers of the build with these nodes added and removed; the build stays as it is (api.lua `evaluate`). */
  evaluate(change: NodeChange): Stats;
  /** `evaluate` for a list in one call; null for a candidate that cannot be evaluated (see `errors`). */
  evaluateMany(candidates: readonly NodeChange[]): {
    results: (Stats | null)[];
    errors: EvaluationError[];
  };
  /** The change of `stat` when one node is added, for each node (api.lua `nodePower`). */
  /** The nodes `nodePower` calculates by default, grouped by equal effect (api.lua `powerGroups`). */
  powerGroups(): { groups: number[][] };
  nodePower(
    stat: PowerStat,
    nodeIds?: readonly number[],
    attributes?: boolean,
  ): {
    base: Stats;
    power: Record<string, number | null>;
    attributes: Record<Attribute, number | null> | null;
  };
}

/**
 * Starts PoB2 on an engine whose file system already holds its files (see writePobFiles) and the shims
 * (see writeShims).
 */
export function startPob(engine: LuaEngine): PobEngine {
  engine.module.FS.chdir(`${POB_ROOT}/src`);
  engine.run('dofile("/engine/api.lua")', "=api");
  const started = JSON.parse(engine.call("start")) as { startMs: number } & CompileTimes;
  return {
    engine,
    startMs: started.startMs,
    startTimes: {
      translateMs: started.translateMs,
      compileMs: started.compileMs,
      files: started.files,
      translated: started.translated,
      translatedBytes: started.translatedBytes,
    },
    compileTimes: () => JSON.parse(engine.call("compileTimes")) as CompileTimes,
    loadBuild: (xml) => JSON.parse(engine.call("loadBuild", xml)) as BuildInfo,
    listSkills: () => JSON.parse(engine.call("listSkills")) as SkillInfo[],
    usableSkills: (ids) =>
      (JSON.parse(engine.call("usableSkills", JSON.stringify(ids ? { ids } : {}))) as { ids: string[] }).ids,
    listUniques: (slots) =>
      JSON.parse(engine.call("listUniques", JSON.stringify(slots ? { slots } : {}))) as UniqueCounts,
    rankUniques: (request) =>
      JSON.parse(engine.call("rankUniques", JSON.stringify(request ?? {}))) as UniqueChunk,
    measureWorn: (request) =>
      JSON.parse(engine.call("measureWorn", JSON.stringify(request))) as { candidates: WornMeasure[] },
    checkItem: (request) => JSON.parse(engine.call("checkItem", JSON.stringify(request))) as ItemCheck,
    rules: () => engine.call("rules"),
    convertBuildXml: (xml, to) =>
      JSON.parse(
        engine.call("convertBuildXml", JSON.stringify({ xml, ...(to && { to }) })),
      ) as TreeConversion,
    treeNodeIds: (version) => engine.call("treeNodeIds", JSON.stringify(version ? { version } : {})),
    classVariants: (version) => engine.call("classVariants", JSON.stringify(version ? { version } : {})),
    skillRules: (skill) => engine.call("skillRules", JSON.stringify({ skill })),
    createBuild: (request) => JSON.parse(engine.call("createBuild", JSON.stringify(request))) as NewBuildInfo,
    setGearTier: (tier) => JSON.parse(engine.call("setGearTier", JSON.stringify({ tier }))) as NewBuildInfo,
    checkpoint: (request) => JSON.parse(engine.call("checkpoint", JSON.stringify(request))) as CheckpointInfo,
    setSupports: (exclude, onlyIfBetter, supportsExcluded) =>
      JSON.parse(
        engine.call(
          "setSupports",
          JSON.stringify({
            exclude,
            ...(onlyIfBetter && { onlyIfBetter }),
            ...(supportsExcluded?.length && { supportsExcluded }),
          }),
        ),
      ) as NewBuildInfo,
    setCompanions: (exclude) =>
      JSON.parse(engine.call("setCompanions", JSON.stringify({ exclude }))) as NewBuildInfo,
    setTree: (tree) => JSON.parse(engine.call("setTree", JSON.stringify(tree))) as TreeResult,
    setMainSkill: (index) =>
      (JSON.parse(engine.call("setMainSkill", String(index))) as { stats: Stats }).stats,
    exportBuild: () => engine.call("exportBuild"),
    uncounted: () => JSON.parse(engine.call("uncounted")) as { lines: UncountedLine[] },
    exportGameFile: (name) => JSON.parse(engine.call("exportGameFile", name ?? "")) as GameFile,
    evaluate: (change) =>
      (JSON.parse(engine.call("evaluate", JSON.stringify(change))) as { stats: Stats }).stats,
    evaluateMany: (candidates) =>
      JSON.parse(engine.call("evaluateMany", JSON.stringify({ candidates }))) as {
        results: (Stats | null)[];
        errors: EvaluationError[];
      },
    powerGroups: () => JSON.parse(engine.call("powerGroups")) as { groups: number[][] },
    nodePower: (stat, nodeIds, attributes) =>
      JSON.parse(engine.call("nodePower", JSON.stringify({ stat, nodeIds, attributes }))) as {
        base: Stats;
        power: Record<string, number | null>;
        attributes: Record<Attribute, number | null> | null;
      },
  };
}
