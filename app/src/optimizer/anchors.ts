/**
 * Nodes of the build the search must not remove, found from the tree alone, so that no candidate is wasted on a removal
 * the engine refuses.
 */
import { canStep, type TreeGraph } from "../tree/model";

/**
 * The nodes of `allocated` whose removal alone cuts at least one outside node off the class start, walking only
 * `allocated` and `outside`. Outside nodes the start does not reach to begin with (detached ones) are ignored, and so are
 * nodes that are outside themselves. `start` are the start nodes of the class and the ascendancy. Sorted.
 */
export function anchorsOf(
  graph: TreeGraph,
  allocated: ReadonlySet<number>,
  outside: ReadonlySet<number>,
  start: readonly number[],
): number[] {
  const targets = [...outside].filter((i) => !allocated.has(i));
  if (targets.length === 0) return [];
  const walkable = (i: number): boolean => allocated.has(i) || outside.has(i);
  const reach = (without: number): Set<number> => {
    const seen = new Set<number>(start);
    const queue = [...start];
    for (let k = 0; k < queue.length; k++) {
      const u = queue[k] as number;
      const end = graph.adjStart[u + 1] as number;
      for (let e = graph.adjStart[u] as number; e < end; e++) {
        const v = graph.adjTo[e] as number;
        if (v === without || seen.has(v) || !walkable(v) || !canStep(graph, u, v)) continue;
        seen.add(v);
        queue.push(v);
      }
    }
    return seen;
  };
  const connected = targets.filter((i) => reach(-1).has(i));
  if (connected.length === 0) return [];
  const out: number[] = [];
  for (const a of [...allocated].sort((x, y) => x - y)) {
    if (outside.has(a)) continue;
    const left = reach(a);
    if (connected.some((i) => !left.has(i))) out.push(a);
  }
  return out;
}

const LOOSE_ALLOCATION = /can be allocated without being connected/i;

/**
 * The allocated nodes whose mods let other nodes be allocated without a connection. The engine refuses every candidate
 * that removes one (the nodes that hang on nothing else would drop out as well), so the search keeps them.
 */
export function looseAllocators(graph: TreeGraph, allocated: ReadonlySet<number>): number[] {
  return [...allocated]
    .filter((i) => graph.nodes[i]?.stats.some((line) => LOOSE_ALLOCATION.test(line)))
    .sort((a, b) => a - b);
}
