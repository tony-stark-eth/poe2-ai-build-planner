/**
 * The build library: an index plus one tree key and one engine key per build, over the key-value store.
 * Pure TypeScript, no signals, no DOM. The takeover of the one build the app kept before the library
 * is the part where a mistake costs the player's build: it copies, writes the index last and never
 * deletes the old keys.
 */
import type { KeyValueStore } from "../data/kv";
import { buildKey, LEGACY_BUILD_VERSION } from "../data/tree-version";

export type BuildOrigin = "user" | "import" | "new-build" | "assistant";

export interface LibraryEntry {
  readonly id: string;
  readonly name: string;
  readonly gameVersion: string;
  readonly className: string;
  readonly ascendancy: string;
  readonly level: number;
  readonly skillName: string | null;
  readonly origin: BuildOrigin;
  readonly changedAt: number;
  readonly deleted?: true;
  /** Numbers of the saved versions of this build, oldest first (`library:rev:<id>:<n>`); at most `MAX_VERSIONS`. */
  readonly revs?: readonly number[];
  /** The number the next saved version gets; it only counts up. */
  readonly nextRev?: number;
  /** Set when an assistant changed the build: the number of the saved version from before its last change. */
  readonly assistant?: number;
  /** Why the mark was set: "tree" when the tree on screen could not hold the build; absent means an assistant changed it. */
  readonly assistantWhy?: "tree";
  /**
   * The level the player's character has (2 to 100), for the guide to mark their step. A display input: it is not part of the
   * build, so it changes neither the build's tree nor any fingerprint, and a copy keeps it.
   */
  readonly playerLevel?: number;
}

export interface LibraryIndex {
  readonly version: 1;
  readonly nextId: number;
  /** The open build of each game version. */
  readonly active: Readonly<Record<string, string>>;
  readonly entries: readonly LibraryEntry[];
}

/** The short facts of a stored tree that the index repeats. */
export interface TreeFacts {
  readonly className: string;
  readonly ascendancy: string | null;
  readonly level: number;
}

export const INDEX_KEY = "library:index";
const TREE_KEY_PREFIX = "library:tree:";
const ENGINE_KEY_PREFIX = "library:engine:";
export const treeKey = (id: string) => `${TREE_KEY_PREFIX}${id}`;
export const engineKey = (id: string) => `${ENGINE_KEY_PREFIX}${id}`;
export const revKey = (id: string, n: number) => `library:rev:${id}:${n}`;

/** How many saved versions a build keeps. */
export const MAX_VERSIONS = 10;

/** A saved version of a build: what an assistant's change can be taken back to. */
export interface SavedVersion {
  readonly version: 1;
  readonly name: string;
  readonly className: string;
  readonly ascendancy: string;
  readonly level: number;
  readonly skillName: string | null;
  readonly tree: unknown;
  /** The engine part; undefined when the build had none. */
  readonly engine: unknown;
}

/** Keys of the app before the library (read by the takeover only). */
const LEGACY_TREE_KEY = "build:current";
const LEGACY_ENGINE_KEY = "engine:last-import";
const TREE_PREFIX = "build:current:";
const DEFAULT_NAME = "My build";

export interface LibraryDeps {
  now: () => number;
  /** The game version on screen at the first start, for the takeover of the engine part. */
  chosenVersion: string;
}

export interface Library {
  /** The open build of a game version, or null. */
  activeId(gameVersion: string): string | null;
  readTree(id: string): Promise<unknown>;
  readEngine(id: string): Promise<unknown>;
  /** Writes the tree of the open build of the version (creating the entry when there is none). */
  writeTree(gameVersion: string, saved: TreeFacts): Promise<void>;
  /** Writes the engine part of the open build of the version (creating the entry when there is none). */
  writeEngine(gameVersion: string, value: unknown): Promise<void>;
  /** Writes the engine part of a build by its id (no entry is made); a late write cannot land in another entry. */
  writeEngineOf(id: string, value: unknown): Promise<void>;
  /** A copy of the index as the library holds it now. */
  index(): LibraryIndex;
  /** A new entry, made the open build of its game version; answers its id. Tree and engine part are written first. */
  create(gameVersion: string, options: CreateOptions): Promise<string>;
  /** Takes over an entry that is still empty: new name and origin, nothing else changes. */
  retake(id: string, options: { name: string; origin: BuildOrigin }): Promise<void>;
  /** Renames a build (trimmed, 1 to 60 characters); false when refused. */
  rename(id: string, name: string): Promise<boolean>;
  /** Copies tree and engine part into a new entry that is not opened; answers its id, null when refused. */
  copy(id: string, name: string): Promise<string | null>;
  /** Makes the build the open one of its game version; false for an unknown or deleted build. */
  setOpen(gameVersion: string, id: string): Promise<boolean>;
  /** The name of the main skill the entry shows. */
  setSkillName(id: string, name: string | null): Promise<void>;
  /** The level of the player's character for this build (a whole number from 2 to 100); null, or any other value, removes it. */
  setPlayerLevel(id: string, level: number | null): Promise<void>;
  /** First step of deleting: the entry stays until the next start. False for the open build and unknown ids. */
  markDeleted(id: string): Promise<boolean>;
  /** Takes `markDeleted` back. */
  restore(id: string): Promise<boolean>;
  /**
   * Saves the stored state of a build (tree, name, engine part) as a new version and drops the oldest beyond
   * `MAX_VERSIONS`; answers its number, null for an unknown build. Write the tree first when it may be behind.
   */
  saveVersion(id: string): Promise<number | null>;
  /** Marks the build as changed by an assistant (the number of the version from before), or takes the mark off (null). */
  markAssistant(id: string, rev: number | null, why?: "tree"): Promise<void>;
  /** Puts a saved version back as the build's stored state and removes the version; false when it is not there. */
  restoreVersion(id: string, n: number): Promise<boolean>;
  /** The saved version, or null. */
  readVersion(id: string, n: number): Promise<SavedVersion | null>;
}

export interface CreateOptions {
  readonly name: string;
  readonly origin: BuildOrigin;
  /** A `SavedBuild`; the entry's class, ascendancy and level come from it. */
  readonly tree?: unknown;
  /** The engine part (see `EnginePart`). */
  readonly engine?: unknown;
}

/** The engine part of a build as stored: what the session needs to load it again. `mainSkill` is the session's index. */
export interface EnginePart {
  readonly version: 1;
  readonly xml: string;
  readonly code: string;
  readonly assumed?: unknown;
  readonly mainSkill?: number;
}

export const MAX_NAME = 60;

/** The name stored for a name the player typed: trimmed, 1 to 60 characters; null when that does not hold. */
export function cleanName(name: string): string | null {
  const t = name.trim();
  return t.length >= 1 && t.length <= MAX_NAME ? t : null;
}

/**
 * The name proposed for a new build of a game version: "Class / Ascendancy, Skill" (empty parts are left out), with
 * " (2)", " (3)" when a build of that game version has the name already.
 */
export function proposeName(
  entries: readonly LibraryEntry[],
  gameVersion: string,
  className: string,
  ascendancy: string | null,
  skillName: string | null,
): string {
  const who = [className, ascendancy ?? ""].filter((p) => p !== "").join(" / ");
  const base = [who, skillName ?? ""].filter((p) => p !== "").join(", ") || DEFAULT_NAME;
  const taken = new Set(
    entries.filter((e) => e.gameVersion === gameVersion && !e.deleted).map((e) => e.name),
  );
  let name = base.slice(0, MAX_NAME);
  for (let n = 2; taken.has(name); n++) {
    const suffix = ` (${n})`;
    name = `${base.slice(0, MAX_NAME - suffix.length)}${suffix}`;
  }
  return name;
}

const asText = (v: unknown): string => (typeof v === "string" ? v : "");

function factsOf(raw: unknown): { className: string; ascendancy: string; level: number } {
  const s = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    className: asText(s.className),
    ascendancy: asText(s.ascendancy),
    level: typeof s.level === "number" ? s.level : 0,
  };
}

function newEntry(id: string, gameVersion: string, raw: unknown, now: number): LibraryEntry {
  return {
    id,
    name: DEFAULT_NAME,
    gameVersion,
    ...factsOf(raw),
    skillName: null,
    origin: "user",
    changedAt: now,
  };
}

function isVersion(v: unknown): v is SavedVersion {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return s.version === 1 && typeof s.name === "string" && typeof s.level === "number";
}

function isIndex(v: unknown): v is LibraryIndex {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    s.version === 1 &&
    typeof s.nextId === "number" &&
    typeof s.active === "object" &&
    s.active !== null &&
    Array.isArray(s.entries)
  );
}

/** Writes only where nothing is stored yet: the takeover never replaces library data. */
async function putIfAbsent(store: KeyValueStore, key: string, value: unknown): Promise<void> {
  if ((await store.get(key)) === undefined) await store.put(key, value);
}

/** The highest number among the ids that have a tree or an engine key (0 when none). */
async function highestId(store: KeyValueStore): Promise<number> {
  let highest = 0;
  for (const prefix of [TREE_KEY_PREFIX, ENGINE_KEY_PREFIX]) {
    for (const key of await store.keys(prefix)) {
      const match = /^b(\d+)$/.exec(key.slice(prefix.length));
      if (match) highest = Math.max(highest, Number(match[1]));
    }
  }
  return highest;
}

/** Orders game versions such as "0.5.5" and "1.0.0" by their numbers, oldest first; other parts compare as text. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    const nx = /^\d+$/.test(x) ? Number(x) : Number.NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : Number.NaN;
    const d = Number.isNaN(nx) || Number.isNaN(ny) ? (x < y ? -1 : x > y ? 1 : 0) : nx - ny;
    if (d !== 0) return d;
  }
  return 0;
}

/** Builds the index of the app's old keys and writes the copies. The index itself is written by the caller, last. */
async function takeOver(store: KeyValueStore, deps: LibraryDeps): Promise<LibraryIndex> {
  const listed = (await store.keys(TREE_PREFIX)).map((k) => k.slice(TREE_PREFIX.length));
  const versions = new Set(listed);
  if (!versions.has(LEGACY_BUILD_VERSION) && (await store.get(LEGACY_TREE_KEY)) !== undefined) {
    versions.add(LEGACY_BUILD_VERSION);
  }
  const entries: LibraryEntry[] = [];
  const active: Record<string, string> = {};
  let n = 1;
  for (const version of [...versions].sort()) {
    const versioned = await store.get(buildKey(version));
    const raw = versioned !== undefined ? versioned : await store.get(LEGACY_TREE_KEY);
    const id = `b${n++}`;
    await putIfAbsent(store, treeKey(id), raw);
    // The facts come from what the key holds, which may be newer than the old key.
    entries.push(newEntry(id, version, await store.get(treeKey(id)), deps.now()));
    active[version] = id;
  }
  const engine = await store.get(LEGACY_ENGINE_KEY);
  if (engine !== undefined) {
    // The engine part belongs to a stored tree: the one of the version on screen when it has one, else the newest stored.
    // A first start on a new game version must not part the old build from its engine part.
    const stored = [...versions].sort(compareVersions);
    const owner = versions.has(deps.chosenVersion) ? deps.chosenVersion : stored[stored.length - 1];
    let id = owner === undefined ? undefined : active[owner];
    if (id === undefined) {
      id = `b${n++}`;
      entries.push(newEntry(id, deps.chosenVersion, undefined, deps.now()));
      active[deps.chosenVersion] = id;
    }
    await putIfAbsent(store, engineKey(id), engine);
  }
  return { version: 1, nextId: Math.max(n, (await highestId(store)) + 1), active, entries };
}

export const DEFAULT_BUILD_NAME = DEFAULT_NAME;

/**
 * An untouched build: the name it started with, nothing allocated, no engine part. A new build takes such an entry over
 * instead of adding one, and it does not count as a build the player kept.
 */
export function isUntouched(name: string, allocated: number, engine: unknown): boolean {
  return name === DEFAULT_NAME && allocated === 0 && engine === undefined;
}

/**
 * Whether the open build is untouched, judged on its stored tree and on the screen together: both must hold no node. The
 * screen alone is not enough: while another build is being opened, the library already names the new entry and the
 * screen still shows the old tree (desktop test of 9 December). The stored tree alone is not enough either: the screen can
 * be ahead of the last save.
 */
export function isUntouchedOpen(
  name: string,
  storedTree: unknown,
  onScreen: number,
  engine: unknown,
): boolean {
  return isUntouched(name, Math.max(storedNodeCount(storedTree), onScreen), engine);
}

/** How many nodes a stored tree allocates (0 for anything that is not a tree). */
export function storedNodeCount(tree: unknown): number {
  const nodes = typeof tree === "object" && tree !== null ? (tree as { nodes?: unknown }).nodes : undefined;
  return Array.isArray(nodes) ? nodes.length : 0;
}

export async function openLibrary(store: KeyValueStore, deps: LibraryDeps): Promise<Library> {
  const stored = await store.get(INDEX_KEY);
  let index: LibraryIndex;
  if (isIndex(stored)) {
    index = stored;
  } else {
    index = await takeOver(store, deps);
    await store.put(INDEX_KEY, index);
  }

  // Builds marked as deleted in the last session are removed now: keys first, the index last.
  if (index.entries.some((e) => e.deleted)) {
    const gone = index.entries.filter((e) => e.deleted);
    const kept = index.entries.filter((e) => !e.deleted);
    const active = Object.fromEntries(
      Object.entries(index.active).filter(([, id]) => kept.some((e) => e.id === id)),
    );
    for (const e of gone) {
      await store.delete(treeKey(e.id));
      await store.delete(engineKey(e.id));
      for (const n of e.revs ?? []) await store.delete(revKey(e.id, n));
    }
    index = { ...index, active, entries: kept };
    await store.put(INDEX_KEY, index);
  }

  // One chain for every write: the index in memory is the only source of the next index write.
  let chain: Promise<unknown> = Promise.resolve();
  const queue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = chain.then(job, job);
    chain = run.catch(() => {});
    return run;
  };

  /** The open entry of a version, created (and the index written) when there is none. */
  async function ensure(gameVersion: string, raw: unknown): Promise<LibraryEntry> {
    const id = index.active[gameVersion];
    const found = id === undefined ? undefined : index.entries.find((e) => e.id === id);
    if (found) return found;
    const fresh = newEntry(`b${index.nextId}`, gameVersion, raw, deps.now());
    index = {
      ...index,
      nextId: index.nextId + 1,
      active: { ...index.active, [gameVersion]: fresh.id },
      entries: [...index.entries, fresh],
    };
    return fresh;
  }

  /** Replaces one entry in the index and writes the index. */
  async function patch(id: string, change: Partial<LibraryEntry>): Promise<void> {
    index = { ...index, entries: index.entries.map((e) => (e.id === id ? { ...e, ...change } : e)) };
    await store.put(INDEX_KEY, index);
  }
  const find = (id: string) => index.entries.find((e) => e.id === id);

  return {
    activeId: (gameVersion) => index.active[gameVersion] ?? null,
    create: (gameVersion, options) =>
      queue(async () => {
        const name = cleanName(options.name) ?? DEFAULT_NAME;
        const id = `b${index.nextId}`;
        if (options.tree !== undefined) await store.put(treeKey(id), options.tree);
        if (options.engine !== undefined) await store.put(engineKey(id), options.engine);
        const entry: LibraryEntry = {
          ...newEntry(id, gameVersion, options.tree, deps.now()),
          name,
          origin: options.origin,
        };
        index = {
          ...index,
          nextId: index.nextId + 1,
          active: { ...index.active, [gameVersion]: id },
          entries: [...index.entries, entry],
        };
        await store.put(INDEX_KEY, index);
        return id;
      }),
    retake: (id, options) =>
      queue(async () => {
        const name = cleanName(options.name);
        if (name && find(id)) await patch(id, { name, origin: options.origin, changedAt: deps.now() });
      }),
    rename: (id, name) =>
      queue(async () => {
        const clean = cleanName(name);
        const entry = find(id);
        if (!clean || !entry || entry.deleted) return false;
        await patch(id, { name: clean, changedAt: deps.now() });
        return true;
      }),
    copy: (id, name) =>
      queue(async () => {
        const clean = cleanName(name);
        const entry = find(id);
        if (!clean || !entry || entry.deleted) return null;
        const copyId = `b${index.nextId}`;
        const tree = await store.get(treeKey(id));
        const engine = await store.get(engineKey(id));
        if (tree !== undefined) await store.put(treeKey(copyId), tree);
        if (engine !== undefined) await store.put(engineKey(copyId), engine);
        const {
          deleted: _no,
          revs: _revs,
          nextRev: _next,
          assistant: _assistant,
          assistantWhy: _why,
          ...rest
        } = entry;
        index = {
          ...index,
          nextId: index.nextId + 1,
          entries: [
            ...index.entries,
            { ...rest, id: copyId, name: clean, origin: "user", changedAt: deps.now() },
          ],
        };
        await store.put(INDEX_KEY, index);
        return copyId;
      }),
    setOpen: (gameVersion, id) =>
      queue(async () => {
        const entry = find(id);
        if (!entry || entry.deleted || entry.gameVersion !== gameVersion) return false;
        if (index.active[gameVersion] === id) return true;
        index = { ...index, active: { ...index.active, [gameVersion]: id } };
        await store.put(INDEX_KEY, index);
        return true;
      }),
    setSkillName: (id, name) =>
      queue(async () => {
        const entry = find(id);
        if (entry && entry.skillName !== name) await patch(id, { skillName: name });
      }),
    setPlayerLevel: (id, level) =>
      queue(async () => {
        const entry = find(id);
        if (!entry) return;
        const keep = typeof level === "number" && Number.isInteger(level) && level >= 2 && level <= 100;
        if (keep) {
          if (entry.playerLevel !== level) await patch(id, { playerLevel: level });
        } else if (entry.playerLevel !== undefined) {
          const { playerLevel: _no, ...rest } = entry;
          index = { ...index, entries: index.entries.map((e) => (e.id === id ? rest : e)) };
          await store.put(INDEX_KEY, index);
        }
      }),
    markDeleted: (id) =>
      queue(async () => {
        const entry = find(id);
        if (!entry || entry.deleted || index.active[entry.gameVersion] === id) return false;
        await patch(id, { deleted: true });
        return true;
      }),
    restore: (id) =>
      queue(async () => {
        const entry = find(id);
        if (!entry?.deleted) return false;
        const { deleted: _no, ...rest } = entry;
        index = { ...index, entries: index.entries.map((e) => (e.id === id ? rest : e)) };
        await store.put(INDEX_KEY, index);
        return true;
      }),
    saveVersion: (id) =>
      queue(async () => {
        const entry = find(id);
        if (!entry || entry.deleted) return null;
        const n = entry.nextRev ?? 1;
        const saved: SavedVersion = {
          version: 1,
          name: entry.name,
          className: entry.className,
          ascendancy: entry.ascendancy,
          level: entry.level,
          skillName: entry.skillName,
          tree: await store.get(treeKey(id)),
          engine: await store.get(engineKey(id)),
        };
        await store.put(revKey(id, n), saved);
        const all = [...(entry.revs ?? []), n];
        const dropped = all.slice(0, Math.max(0, all.length - MAX_VERSIONS));
        // the index first: a version that is not listed is harmless, a listed one that is gone is not
        await patch(id, { revs: all.slice(dropped.length), nextRev: n + 1 });
        for (const old of dropped) await store.delete(revKey(id, old));
        return n;
      }),
    markAssistant: (id, rev, why) =>
      queue(async () => {
        const entry = find(id);
        if (!entry) return;
        const { assistant: _gone, assistantWhy: _why, ...rest } = entry;
        index = {
          ...index,
          entries: index.entries.map((e) =>
            e.id === id
              ? rev === null
                ? rest
                : { ...rest, assistant: rev, ...(why === "tree" && { assistantWhy: "tree" as const }) }
              : e,
          ),
        };
        await store.put(INDEX_KEY, index);
      }),
    readVersion: async (id, n) => {
      const v = await store.get(revKey(id, n));
      return isVersion(v) ? v : null;
    },
    restoreVersion: (id, n) =>
      queue(async () => {
        const entry = find(id);
        const v = await store.get(revKey(id, n));
        if (!entry || entry.deleted || !isVersion(v) || !(entry.revs ?? []).includes(n)) return false;
        if (v.tree !== undefined) await store.put(treeKey(id), v.tree);
        if (v.engine !== undefined) await store.put(engineKey(id), v.engine);
        else await store.delete(engineKey(id));
        const { assistant: _gone, assistantWhy: _why, ...rest } = entry;
        const restored: LibraryEntry = {
          ...rest,
          name: v.name,
          className: v.className,
          ascendancy: v.ascendancy,
          level: v.level,
          skillName: v.skillName,
          revs: (entry.revs ?? []).filter((r) => r !== n),
          changedAt: deps.now(),
        };
        index = { ...index, entries: index.entries.map((e) => (e.id === id ? restored : e)) };
        await store.put(INDEX_KEY, index);
        await store.delete(revKey(id, n));
        return true;
      }),
    readTree: (id) => store.get(treeKey(id)),
    readEngine: (id) => store.get(engineKey(id)),
    index: () => index,
    writeTree: (gameVersion, saved) =>
      queue(async () => {
        const before = index;
        const entry = await ensure(gameVersion, saved);
        const created = index !== before;
        await store.put(treeKey(entry.id), saved);
        const facts = factsOf(saved);
        const changed =
          created ||
          entry.className !== facts.className ||
          entry.ascendancy !== facts.ascendancy ||
          entry.level !== facts.level;
        if (!changed) return;
        const updated = { ...entry, ...facts, changedAt: deps.now() };
        index = { ...index, entries: index.entries.map((e) => (e.id === entry.id ? updated : e)) };
        await store.put(INDEX_KEY, index);
      }),
    writeEngineOf: (id, value) =>
      queue(async () => {
        const entry = find(id);
        if (entry && !entry.deleted) await store.put(engineKey(id), value);
      }),
    writeEngine: (gameVersion, value) =>
      queue(async () => {
        const before = index;
        const entry = await ensure(gameVersion, undefined);
        await store.put(engineKey(entry.id), value);
        if (index !== before) await store.put(INDEX_KEY, index);
      }),
  };
}
