import type { WorkerLike } from "./client";

/** A new engine worker (a bundled module worker). Kept apart so that tests can use pool.ts without a browser. */
export function spawnEngineWorker(): WorkerLike {
  return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as WorkerLike;
}
