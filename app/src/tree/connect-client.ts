import type { TreeGraph } from "./model";
import type { Connection } from "./path";
import { type SolveRequest, solveExact } from "./targets";

/**
 * Runs `solveExact` in a Web Worker. Without Worker support (or when the worker cannot start)
 * the search runs on the calling thread after a short delay, so the answer still arrives. A worker
 * that stops while a request is open rejects it.
 */
export class ExactSolver {
  private worker: Worker | null = null;
  private readonly waiting = new Map<
    number,
    { resolve: (result: Connection | null) => void; reject: (reason: Error) => void }
  >();

  constructor(private readonly graph: TreeGraph) {}

  private start(): Worker | null {
    if (this.worker) return this.worker;
    if (typeof Worker === "undefined") return null;
    try {
      const worker = new Worker(new URL("./connect.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<{ id: number; result: Connection | null }>) => {
        const done = this.waiting.get(event.data.id);
        this.waiting.delete(event.data.id);
        done?.resolve(event.data.result);
      };
      worker.onerror = () => this.fail();
      worker.postMessage({ type: "graph", graph: this.graph });
      this.worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  /** The worker died: what is waiting is rejected, later requests run on the calling thread. */
  private fail(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const done of this.waiting.values()) done.reject(new Error("The connection worker stopped."));
    this.waiting.clear();
  }

  solve(request: SolveRequest): Promise<Connection | null> {
    return new Promise((resolve, reject) => {
      const worker = this.start();
      if (!worker) {
        setTimeout(() => resolve(solveExact(this.graph, request)), 0);
        return;
      }
      this.waiting.set(request.id, { resolve, reject });
      worker.postMessage({ type: "solve", request });
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.waiting.clear();
  }
}
