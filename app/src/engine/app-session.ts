import { type Signal, signal } from "@preact/signals";
import { appStore } from "../data/kv";
import {
  classJump,
  clearTargets,
  detachedActive,
  enginePoints,
  forgetDetachedClear,
  graph,
  history,
  importedDetached,
  selected,
  weaponSetIndices,
} from "../ui/state";
import { loadPobFiles, type PobFilesProgress } from "./files";
import { detectPoolSize, EnginePool, type SlotStatus } from "./pool";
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
  const pool = await EnginePool.start({ createWorker: spawnEngineWorker, files, size: detectPoolSize() });
  appEngineStart.value = {
    readMs,
    files: { total: last?.total ?? 0, cached: last?.cached ?? 0, bytes: last?.bytes ?? 0 },
    totalMs: performance.now() - startedAt,
    workers: pool.size,
    status: () => pool.status(),
  };
  return pool;
}

export const session = createSession({
  graph,
  history,
  startPool: startRealPool,
  store: appStore,
  weaponSets: weaponSetIndices,
  detached: importedDetached,
  detachedActive,
  points: enginePoints,
  clipboard: typeof navigator === "undefined" ? undefined : navigator.clipboard,
  onImported: () => {
    selected.value = -1;
    clearTargets();
    classJump.value++;
    forgetDetachedClear();
  },
});
