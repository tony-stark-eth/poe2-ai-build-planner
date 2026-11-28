import { createStore, type KeyValueStore } from "../data/kv";
import { manifestBytes, POB_MANIFEST, type PobManifest } from "./manifest";

export interface PobFilesProgress {
  /** Files that are ready (from the cache or downloaded). */
  done: number;
  total: number;
  /** Bytes of the ready files. */
  bytes: number;
  totalBytes: number;
  /** How many of the ready files came from the cache. */
  cached: number;
  /** Retries so far, over all files. */
  retries: number;
}

export interface PobFilesOptions {
  manifest?: PobManifest;
  /** Where downloaded files are kept between runs. Defaults to a separate IndexedDB database. */
  store?: KeyValueStore;
  fetch?: typeof fetch;
  /** Parallel requests. Default 8. */
  concurrency?: number;
  /** Attempts per file, the first one included. Default 4. */
  attempts?: number;
  /** Wait before the second attempt in ms; doubles for each further one. Default 300. */
  retryDelayMs?: number;
  onProgress?: (progress: PobFilesProgress) => void;
  signal?: AbortSignal;
  /** Base URL of the raw file host. Default raw.githubusercontent.com. */
  baseUrl?: string;
}

/** A file that could not be loaded. `message` names the file; `cause` holds the last error. */
export class PobFilesError extends Error {
  constructor(
    message: string,
    readonly path: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "PobFilesError";
  }
}

const BLOB = "pob-blob:";
const INDEX = "pob-index:";

export function createEngineFileStore(): KeyValueStore {
  // Own database, no copy of the 24 MB in memory.
  return createStore(globalThis.indexedDB, { dbName: "poe2planner-engine", mirror: false });
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("This environment has no Web Crypto (needs a secure context)");
  const digest = await subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>);
  let hex = "";
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

export function fileUrl(
  manifest: PobManifest,
  path: string,
  baseUrl = "https://raw.githubusercontent.com",
): string {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${baseUrl}/${manifest.repo}/${manifest.commit}/${encoded}`;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

/** Errors worth another attempt: no connection, a server error, rate limiting, a damaged download. */
class Retryable extends Error {}

/**
 * Loads the files of the manifest: from the cache where the checksum is known, otherwise from GitHub. Eight requests
 * run in parallel; every file is retried and checked against its SHA-256. The cache keeps files by checksum, so a new
 * commit downloads only the files that changed, and a complete run works without a network.
 * Returns [path, bytes] pairs in manifest order.
 */
export async function loadPobFiles(options: PobFilesOptions = {}): Promise<Array<[string, Uint8Array]>> {
  const manifest = options.manifest ?? POB_MANIFEST;
  const store = options.store ?? createEngineFileStore();
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const concurrency = options.concurrency ?? 8;
  const attempts = options.attempts ?? 4;
  const retryDelayMs = options.retryDelayMs ?? 300;
  const { signal } = options;

  const total = manifest.files.length;
  const progress: PobFilesProgress = {
    done: 0,
    total,
    bytes: 0,
    totalBytes: manifestBytes(manifest),
    cached: 0,
    retries: 0,
  };
  const result: Array<[string, Uint8Array]> = new Array(total);
  const emit = () => options.onProgress?.({ ...progress });

  const download = async (path: string, size: number, sha256: string): Promise<Uint8Array> => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      signal?.throwIfAborted();
      try {
        let response: Response;
        try {
          response = await doFetch(fileUrl(manifest, path, options.baseUrl), { signal });
        } catch (e) {
          if (signal?.aborted) throw e;
          throw new Retryable(`network error (${e instanceof Error ? e.message : String(e)})`);
        }
        if (!response.ok) {
          const message = `HTTP ${response.status}`;
          if (response.status >= 500 || response.status === 429 || response.status === 408)
            throw new Retryable(message);
          throw new PobFilesError(`${path}: ${message}`, path);
        }
        let data: Uint8Array;
        try {
          data = new Uint8Array(await response.arrayBuffer());
        } catch (e) {
          if (signal?.aborted) throw e;
          throw new Retryable(`download interrupted (${e instanceof Error ? e.message : String(e)})`);
        }
        if (data.byteLength !== size || (await sha256Hex(data)) !== sha256) {
          throw new Retryable(`checksum differs (got ${data.byteLength} bytes, expected ${size})`);
        }
        return data;
      } catch (e) {
        if (!(e instanceof Retryable)) throw e;
        lastError = e;
        if (attempt < attempts) {
          progress.retries++;
          await sleep(retryDelayMs * 2 ** (attempt - 1), signal);
        }
      }
    }
    throw new PobFilesError(
      `${path}: giving up after ${attempts} attempts (${lastError instanceof Error ? lastError.message : String(lastError)})`,
      path,
      lastError,
    );
  };

  let next = 0;
  let failure: unknown;
  const worker = async () => {
    while (failure === undefined && next < total) {
      const index = next++;
      const file = manifest.files[index];
      if (!file) continue;
      try {
        let data = await store.get<Uint8Array>(BLOB + file.sha256);
        if (data && data.byteLength === file.size) {
          progress.cached++;
        } else {
          data = await download(file.path, file.size, file.sha256);
          await store.put(BLOB + file.sha256, data);
        }
        result[index] = [file.path, data];
        progress.done++;
        progress.bytes += file.size;
        emit();
      } catch (e) {
        failure ??= e;
      }
    }
  };
  emit();
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(total, 1)) }, worker));
  if (failure !== undefined) throw failure;

  // Everything is here: remember the commit, drop files no commit needs any more.
  const wanted = new Set(manifest.files.map((f) => BLOB + f.sha256));
  await store.put(INDEX + manifest.commit, {
    commit: manifest.commit,
    files: total,
    at: new Date().toISOString(),
  });
  for (const key of await store.keys(BLOB)) if (!wanted.has(key)) await store.delete(key);
  for (const key of await store.keys(INDEX)) if (key !== INDEX + manifest.commit) await store.delete(key);
  return result;
}
