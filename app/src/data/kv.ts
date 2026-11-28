/**
 * Small key-value store on IndexedDB with a memory fallback, for data that is not the tree
 * export itself: atlas files and the saved build. Kept apart from the tree cache database so
 * that its schema stays untouched.
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** All keys that start with `prefix`, sorted. */
  keys(prefix?: string): Promise<string[]>;
  readonly kind: "indexeddb" | "memory";
}

const DB_NAME = "poe2planner-app";
const STORE = "kv";

export interface StoreOptions {
  /** Name of the IndexedDB database. A separate name keeps big data (engine files) apart from the small values. */
  dbName?: string;
  /** Keep every value in memory as well, as a fallback when IndexedDB fails. Off for big values. Default true. */
  mirror?: boolean;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function createMemoryStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    kind: "memory",
    async get<T>(key: string) {
      return map.get(key) as T | undefined;
    },
    async put(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
    async keys(prefix = "") {
      return [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

export function createStore(
  factory: IDBFactory | undefined = globalThis.indexedDB,
  options: StoreOptions = {},
): KeyValueStore {
  const mirror = options.mirror ?? true;
  const memory = createMemoryStore();
  if (!factory) return memory;
  let dbPromise: Promise<IDBDatabase | undefined> | undefined;
  const db = () => {
    dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
      const open = factory.open(options.dbName ?? DB_NAME, 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore(STORE);
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error("IndexedDB is blocked"));
    }).catch(() => undefined);
    return dbPromise;
  };
  return {
    kind: "indexeddb",
    async get<T>(key: string) {
      try {
        const d = await db();
        if (d) {
          const found = await request(d.transaction(STORE, "readonly").objectStore(STORE).get(key));
          if (found !== undefined) return found as T;
        }
      } catch {
        // memory only
      }
      return memory.get<T>(key);
    },
    async put(key, value) {
      if (mirror) await memory.put(key, value);
      try {
        const d = await db();
        if (!d) return;
        const tx = d.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      } catch {
        // stays in memory for this session
      }
    },
    async delete(key) {
      await memory.delete(key);
      try {
        const d = await db();
        if (!d) return;
        const tx = d.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(key);
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      } catch {}
    },
    async keys(prefix = "") {
      const found = new Set(await memory.keys(prefix));
      try {
        const d = await db();
        if (d) {
          const stored = await request(d.transaction(STORE, "readonly").objectStore(STORE).getAllKeys());
          for (const k of stored) if (typeof k === "string" && k.startsWith(prefix)) found.add(k);
        }
      } catch {}
      return [...found].sort();
    },
  };
}

let shared: KeyValueStore | undefined;
/** One store for the whole app. */
export function appStore(): KeyValueStore {
  shared ??= createStore();
  return shared;
}
