/**
 * Nodes of the build the search must not remove, found from the tree alone, so that no candidate is wasted on a removal
 * the engine refuses.
 */
import { LOOSE_ALLOCATION_STAT } from "../data/tree-format";
import { canStep, type TreeGraph } from "../tree/model";

/**
 * The nodes of `allocated` whose removal alone cuts at least one outside node off the class start, walking only
 * `allocated` and `outside`. A walk may step from the build's nodes to outside nodes, and from an outside node only to
 * another outside node (a weapon-set node conducts only within its own set, so it is no second way to a node of the
 * build). Outside nodes the start does not reach to begin with (detached ones) are ignored, and so are nodes that are
 * outside themselves. `start` are the start nodes of the class and the ascendancy. `groups` are the outside nodes that
 * belong together (the nodes of one weapon set): a step between two outside nodes needs a group that holds both, as soon
 * as one of them is in a group. Sorted.
 */
export function anchorsOf(
  graph: TreeGraph,
  allocated: ReadonlySet<number>,
  outside: ReadonlySet<number>,
  start: readonly number[],
  groups: readonly ReadonlySet<number>[] = [],
): number[] {
  const targets = [...outside].filter((i) => !allocated.has(i));
  if (targets.length === 0) return [];
  const sameGroup = (u: number, v: number): boolean =>
    groups.some((g) => g.has(u) && g.has(v)) || !groups.some((g) => g.has(u) || g.has(v));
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
        if (outside.has(u) && !outside.has(v)) continue;
        if (outside.has(u) && !sameGroup(u, v)) continue;
        seen.add(v);
        queue.push(v);
      }
    }
    return seen;
  };
  const reachedAtFirst = reach(-1);
  const connected = targets.filter((i) => reachedAtFirst.has(i));
  if (connected.length === 0) return [];
  const out: number[] = [];
  for (const a of [...allocated].sort((x, y) => x - y)) {
    if (outside.has(a)) continue;
    const left = reach(a);
    if (connected.some((i) => !left.has(i))) out.push(a);
  }
  return out;
}

/**
 * The allocated nodes whose mods let other nodes be allocated without a connection, and, when there is one, the allocated
 * keystones: the loose nodes hang on the keystones around them (the allocator names a radius of allocated keystones), so
 * taking a keystone back drops them. The engine refuses every candidate that removes either kind, so the search keeps
 * them. Sorted.
 */
export function looseAllocators(graph: TreeGraph, allocated: ReadonlySet<number>): number[] {
  const allocators = [...allocated].filter((i) =>
    graph.nodes[i]?.stats.some((line) => LOOSE_ALLOCATION_STAT.test(line)),
  );
  if (allocators.length === 0) return [];
  const keystones = [...allocated].filter((i) => graph.nodes[i]?.kind === "keystone");
  return [...new Set([...allocators, ...keystones])].sort((a, b) => a - b);
}

/**
 * The nodes of `allocated` that grant a skill ("Grants Skill: Summon Infernal Hound"). The engine's candidate calculation
 * keeps a skill that a removed node granted (its damage stays in the numbers, `setTree` drops it), so these nodes stay.
 * Sorted.
 */
export function skillGranters(graph: TreeGraph, allocated: ReadonlySet<number>): number[] {
  return [...allocated]
    .filter((i) => graph.nodes[i]?.stats.some((line) => GRANTS_SKILL.test(line)))
    .sort((a, b) => a - b);
}

const GRANTS_SKILL = /^Grants Skill:/i;

/**
 * The keystones of `allocated`. A keystone changes what the whole build is (Chaos Inoculation sets life to 1, Mind Over
 * Matter takes damage from mana), so the search keeps the ones the build holds; it may still take new ones. Sorted.
 */
export function heldKeystones(graph: TreeGraph, allocated: ReadonlySet<number>): number[] {
  return [...allocated].filter((i) => graph.nodes[i]?.kind === "keystone").sort((a, b) => a - b);
}

/**
 * The nodes that detached outside nodes hang on through jewels: when the build holds outside nodes the start does not
 * reach (they are allocated by a jewel's radius), the engine ties them to the jewel sockets and the nodes that connect
 * the sockets to the start. Those sockets and the nodes on the way to them are kept. Empty when every outside node is
 * reached. Sorted.
 */
export function jewelAnchors(
  graph: TreeGraph,
  allocated: ReadonlySet<number>,
  outside: ReadonlySet<number>,
  start: readonly number[],
  groups: readonly ReadonlySet<number>[] = [],
): number[] {
  const sockets = [...allocated].filter((i) => graph.nodes[i]?.kind === "jewelSocket");
  if (sockets.length === 0) return [];
  const detached = [...outside].filter((i) => !allocated.has(i));
  if (detached.length === 0) return [];
  // a detached node is one that no walk from the start reaches
  const without = new Set(allocated);
  for (const i of sockets) without.delete(i);
  const targets = new Set([...outside, ...sockets]);
  const reached = new Set<number>(start);
  const queue = [...start];
  for (let k = 0; k < queue.length; k++) {
    const u = queue[k] as number;
    const end = graph.adjStart[u + 1] as number;
    for (let e = graph.adjStart[u] as number; e < end; e++) {
      const v = graph.adjTo[e] as number;
      if (reached.has(v) || !(allocated.has(v) || outside.has(v)) || !canStep(graph, u, v)) continue;
      reached.add(v);
      queue.push(v);
    }
  }
  if (!detached.some((i) => !reached.has(i))) return [];
  const path = anchorsOf(graph, without, targets, start, groups);
  return [...new Set([...sockets, ...path])].filter((i) => !outside.has(i)).sort((a, b) => a - b);
}
