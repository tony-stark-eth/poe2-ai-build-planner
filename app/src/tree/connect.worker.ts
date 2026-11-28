/// <reference lib="webworker" />
/**
 * Exact connection of several targets, off the main thread. Receives the graph once, then one
 * request per change of build or targets. Loaded as a bundled module worker (the content
 * security policy allows `worker-src 'self'`, not eval).
 */
import type { TreeGraph } from "./model";
import { type SolveRequest, solveExact } from "./targets";

type Incoming = { type: "graph"; graph: TreeGraph } | { type: "solve"; request: SolveRequest };

let graph: TreeGraph | null = null;

self.onmessage = (event: MessageEvent<Incoming>) => {
  const message = event.data;
  if (message.type === "graph") {
    graph = message.graph;
    return;
  }
  const { request } = message;
  try {
    const result = graph ? solveExact(graph, request) : null;
    self.postMessage({ id: request.id, result });
  } catch (e) {
    self.postMessage({ id: request.id, result: null, error: e instanceof Error ? e.message : String(e) });
  }
};
