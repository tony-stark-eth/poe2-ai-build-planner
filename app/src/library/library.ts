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
  /** A copy of the index as the library holds it now. */
  index(): LibraryIndex;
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
    let id = active[deps.chosenVersion];
    if (id === undefined) {
      id = `b${n++}`;
      entries.push(newEntry(id, deps.chosenVersion, undefined, deps.now()));
      active[deps.chosenVersion] = id;
    }
    await putIfAbsent(store, engineKey(id), engine);
  }
  return { version: 1, nextId: Math.max(n, (await highestId(store)) + 1), active, entries };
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

  return {
    activeId: (gameVersion) => index.active[gameVersion] ?? null,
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
    writeEngine: (gameVersion, value) =>
      queue(async () => {
        const before = index;
        const entry = await ensure(gameVersion, undefined);
        await store.put(engineKey(entry.id), value);
        if (index !== before) await store.put(INDEX_KEY, index);
      }),
  };
}
