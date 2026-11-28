import { createCache, type TreeCache } from "./cache";
import { dataUrl, TREE_SOURCE, type TreeSource } from "./sources";
import { parseTreeExport, type TreeExport, TreeFormatError } from "./tree-format";

export type DataOrigin = "network" | "cache";

export interface DataState {
  version: string;
  commit: string;
  /** ISO timestamp of when the data was downloaded. */
  loadedAt: string;
  origin: DataOrigin;
}

export interface LoadedTree {
  data: TreeExport;
  state: DataState;
}

/** Thrown when neither the network nor the cache can provide data. */
export class LoadError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "LoadError";
  }
}

export interface LoadOptions {
  source?: TreeSource;
  cache?: TreeCache;
  fetch?: typeof fetch;
  now?: () => Date;
}

/**
 * Downloads, checks and stores the tree export. When the network fails, the last stored
 * state is used. A download that arrives but has the wrong format is an error, never masked
 * by the cache.
 */
export async function loadTree(options: LoadOptions = {}): Promise<LoadedTree> {
  const source = options.source ?? TREE_SOURCE;
  const cache = options.cache ?? createCache();
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const now = options.now ?? (() => new Date());

  let text: string;
  try {
    const response = await doFetch(dataUrl(source));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    text = await response.text();
  } catch (networkError) {
    const stored = (await cache.get(source.commit)) ?? (await cache.latest());
    if (stored) {
      return {
        data: stored.data,
        state: { version: stored.version, commit: stored.commit, loadedAt: stored.loadedAt, origin: "cache" },
      };
    }
    const reason = networkError instanceof Error ? networkError.message : String(networkError);
    throw new LoadError(
      `Could not download the skill tree data (${reason}) and nothing is stored yet.`,
      networkError,
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new TreeFormatError("(root)", `is not valid JSON (${e instanceof Error ? e.message : String(e)})`);
  }
  const data = parseTreeExport(json);
  const state: DataState = {
    version: source.version,
    commit: source.commit,
    loadedAt: now().toISOString(),
    origin: "network",
  };
  await cache.put({ commit: state.commit, version: state.version, loadedAt: state.loadedAt, data });
  return { data, state };
}
