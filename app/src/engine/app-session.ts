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
import { loadPobFiles } from "./files";
import { detectPoolSize, EnginePool } from "./pool";
import { createSession, type PoolLike, type StartProgress } from "./session";
import { spawnEngineWorker } from "./spawn";

declare global {
  interface Window {
    /** Test hook: replaces the engine start (Playwright fakes the engine without the network). */
    __plannerEngine?: (onProgress: (p: StartProgress) => void) => Promise<PoolLike>;
  }
}

async function startRealPool(onProgress: (p: StartProgress) => void): Promise<PoolLike> {
  const hook = window.__plannerEngine;
  if (hook) return hook(onProgress);
  const files = await loadPobFiles({ onProgress: (p) => onProgress({ done: p.done, total: p.total }) });
  onProgress("start");
  return EnginePool.start({ createWorker: spawnEngineWorker, files, size: detectPoolSize() });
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
