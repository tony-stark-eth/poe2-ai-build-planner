import type { TreeExport } from "./tree-format";

/** What is stored together with the data. */
export interface CacheEntry {
  commit: string;
  version: string;
  /** ISO timestamp of the download. */
  loadedAt: string;
  data: TreeExport;
}

export interface TreeCache {
  get(commit: string): Promise<CacheEntry | undefined>;
  /** The most recently stored entry of any commit; used when the network is unavailable. */
  latest(): Promise<CacheEntry | undefined>;
  put(entry: CacheEntry): Promise<void>;
  readonly kind: "indexeddb" | "memory";
}

const DB_NAME = "poe2planner";
const STORE = "tree-data";

export function createMemoryCache(): TreeCache {
  const entries = new Map<string, CacheEntry>();
  return {
    kind: "memory",
    async get(commit) {
      return entries.get(commit);
    },
    async latest() {
      return [...entries.values()].sort((a, b) => b.loadedAt.localeCompare(a.loadedAt))[0];
    },
    async put(entry) {
      entries.set(entry.commit, entry);
    },
  };
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = factory.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(STORE, { keyPath: "commit" });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("IndexedDB is blocked"));
  });
}

/**
 * IndexedDB cache keyed by commit. Falls back to memory when IndexedDB is missing
 * (some WebViews) or fails to open or to write.
 */
export function createCache(factory: IDBFactory | undefined = globalThis.indexedDB): TreeCache {
  const memory = createMemoryCache();
  if (!factory) return memory;

  let dbPromise: Promise<IDBDatabase | undefined> | undefined;
  const db = () => {
    dbPromise ??= openDb(factory).catch(() => undefined);
    return dbPromise;
  };

  const cache: TreeCache = {
    kind: "indexeddb",
    async get(commit) {
      try {
        const d = await db();
        if (d) {
          const found = await request<CacheEntry | undefined>(
            d.transaction(STORE, "readonly").objectStore(STORE).get(commit),
          );
          if (found) return found;
        }
      } catch {
        // fall through to memory
      }
      return memory.get(commit);
    },
    async latest() {
      let best = await memory.latest();
      try {
        const d = await db();
        if (d) {
          const all = await request<CacheEntry[]>(
            d.transaction(STORE, "readonly").objectStore(STORE).getAll(),
          );
          for (const e of all) if (!best || e.loadedAt > best.loadedAt) best = e;
        }
      } catch {
        // memory only
      }
      return best;
    },
    async put(entry) {
      await memory.put(entry);
      try {
        const d = await db();
        if (!d) return;
        const tx = d.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(entry);
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      } catch {
        // stays in memory for this session
      }
    },
  };
  return cache;
}
