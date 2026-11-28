/**
 * Moves of the passive tree search: take a notable (keystone) through the cheapest path, drop a leaf branch, or both
 * (a swap). Every state a move produces is checked with the tree code of M1 (`../tree`); the evaluator is never asked
 * whether a tree is valid.
 *
 * First version, left alone on purpose: weapon-set points, the choice of an attribute for attribute nodes (a newly
 * taken attribute node gets the class default of `allocateNodes`), jewel sockets and the jewels in them. Nodes the
 * build holds without a connection to the tree are not part of the state and so never touched.
 */
import { allocateNodes, type BuildState, deallocate, invariantProblems, points } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { computeReach, pathTo, rootNodes } from "../tree/path";
import { nodeCost, poolOf } from "../tree/rules";
import { pick, randomInt } from "./rng";
import type { Branch, Candidate, Rng } from "./types";

export interface SearchSpace {
  readonly graph: TreeGraph;
  /** The build the search starts from; candidates are differences to it. */
  readonly base: BuildState;
  /** Allocated nodes that stay (class start is implied). */
  readonly fixed: ReadonlySet<number>;
  /** Nodes the user blocked: never taken. */
  readonly locked: ReadonlySet<number>;
  /** Point maxima; default are the maxima of `points()` for the build's level. */
  readonly limits?: { passive?: number; ascendancy?: number };
  /** Points of the base build (not of nodes the search added) that may be dropped, to be spent elsewhere. */
  readonly redistributable: number;
  /** Notables to consider taking; default every enterable notable and keystone of the main tree and the chosen ascendancy. */
  readonly keyNodes?: readonly number[];
}

export type MoveKind = "take" | "drop" | "swap" | "compound";

export interface Move {
  readonly kind: MoveKind;
  readonly state: BuildState;
  readonly taken: readonly Branch[];
  readonly dropped: readonly Branch[];
}

const byNumber = (a: number, b: number): number => a - b;
const sorted = (nodes: Iterable<number>): number[] => [...nodes].sort(byNumber);

export function stateKey(state: BuildState): string {
  return sorted(state.allocated).join(",");
}

/** Difference of a state to the base build, as the evaluator takes it. */
export function candidateOf(base: BuildState, state: BuildState): Candidate {
  return {
    add: sorted([...state.allocated].filter((i) => !base.allocated.has(i))),
    remove: sorted([...base.allocated].filter((i) => !state.allocated.has(i))),
  };
}

export function candidateKey(candidate: Candidate): string {
  return `${candidate.add.join(",")}|${candidate.remove.join(",")}`;
}

/** Points still free in each pool; negative when the state spends more than the maximum. */
export function freePoints(space: SearchSpace, state: BuildState): { passive: number; ascendancy: number } {
  const p = points(space.graph, state);
  return {
    passive: (space.limits?.passive ?? p.passive.max) - p.passive.used,
    ascendancy: (space.limits?.ascendancy ?? p.ascendancy.max) - p.ascendancy.used,
  };
}

/** Whether the state is a valid tree for the search: connected, within the point limits, fixed nodes untouched. */
export function isValid(space: SearchSpace, state: BuildState): boolean {
  const { graph, base } = space;
  if (state.classIndex !== base.classIndex || state.ascendancyIndex !== base.ascendancyIndex) return false;
  if (invariantProblems(graph, state).length > 0) return false;
  for (const i of space.fixed) if (!state.allocated.has(i)) return false;
  let redistributed = 0;
  for (const i of base.allocated) if (!state.allocated.has(i)) redistributed += nodeCost(graph, i);
  if (redistributed > space.redistributable) return false;
  for (const i of state.allocated) if (!base.allocated.has(i) && space.locked.has(i)) return false;
  const free = freePoints(space, state);
  return free.passive >= 0 && free.ascendancy >= 0;
}

function branchOf(key: number, nodes: Iterable<number>): Branch {
  return { key, nodes: sorted(nodes) };
}

function isKeyKind(graph: TreeGraph, i: number): boolean {
  const kind = graph.nodes[i]?.kind;
  return kind === "notable" || kind === "keystone";
}

/** Notables worth taking: the explicit list, or every enterable notable of the regions the build may use. */
export function keyNodesOf(space: SearchSpace): readonly number[] {
  if (space.keyNodes) return sorted(space.keyNodes);
  const { graph, base } = space;
  const out: number[] = [];
  for (let i = 0; i < graph.count; i++) {
    const node = graph.nodes[i];
    if (!node || graph.enterable[i] !== 1 || !isKeyKind(graph, i)) continue;
    if (node.ascendancy >= 0 && node.ascendancy !== base.ascendancyIndex) continue;
    out.push(i);
  }
  return out;
}

/** Branches that can be taken: the cheapest path to each key node, as long as the points suffice. */
export function takeMoves(space: SearchSpace, state: BuildState): Move[] {
  const { graph } = space;
  const reach = computeReach(graph, state);
  const free = freePoints(space, state);
  const moves: Move[] = [];
  for (const key of keyNodesOf(space)) {
    if (state.allocated.has(key) || space.locked.has(key)) continue;
    const path = pathTo(reach, key);
    if (path === null || path.length === 0 || path.some((i) => space.locked.has(i))) continue;
    const cost = { passive: 0, ascendancy: 0 };
    for (const i of path) cost[poolOf(graph, i)] += nodeCost(graph, i);
    if (cost.passive > free.passive || cost.ascendancy > free.ascendancy) continue;
    const next = allocateNodes(graph, state, path);
    if (next === state || !isValid(space, next)) continue;
    moves.push({ kind: "take", state: next, taken: [branchOf(key, path)], dropped: [] });
  }
  return moves;
}

/**
 * Leaf branches: each non-fixed notable (and each non-fixed leaf node) with what hangs on it, then trimmed of the
 * small nodes that only led to it. Dropping a branch never disconnects anything else.
 */
export function leafBranches(space: SearchSpace, state: BuildState): { branch: Branch; state: BuildState }[] {
  const { graph } = space;
  const roots = new Set(rootNodes(graph, state.classIndex, state.ascendancyIndex));
  const seen = new Set<string>();
  const out: { branch: Branch; state: BuildState }[] = [];
  const allocated = sorted(state.allocated);

  const isLeaf = (node: number, within: ReadonlySet<number>): boolean => {
    let neighbours = 0;
    const end = graph.adjStart[node + 1] as number;
    for (let e = graph.adjStart[node] as number; e < end; e++) {
      const v = graph.adjTo[e] as number;
      if ((within.has(v) || roots.has(v)) && graph.nodes[v]?.ascendancy === graph.nodes[node]?.ascendancy)
        neighbours++;
    }
    if (neighbours > 1) return false;
    for (const other of within) if (graph.nodes[other]?.unlock.includes(node)) return false;
    return true;
  };

  for (const seed of allocated) {
    if (space.fixed.has(seed) || nodeCost(graph, seed) === 0) continue;
    if (!isKeyKind(graph, seed) && !isLeaf(seed, state.allocated)) continue;
    let next = deallocate(graph, state, seed);
    if (next === state) continue;
    // Trim the small nodes that only led here.
    for (let again = true; again; ) {
      again = false;
      for (const i of sorted(next.allocated)) {
        if (space.fixed.has(i) || graph.nodes[i]?.kind !== "small" || nodeCost(graph, i) === 0) continue;
        if (!isLeaf(i, next.allocated)) continue;
        next = deallocate(graph, next, i);
        again = true;
        break;
      }
    }
    const removed = allocated.filter((i) => !next.allocated.has(i));
    if (removed.some((i) => space.fixed.has(i))) continue;
    const key = removed.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    if (isValid(space, next)) out.push({ branch: branchOf(seed, removed), state: next });
  }
  return out;
}

export function dropMoves(space: SearchSpace, state: BuildState): Move[] {
  return leafBranches(space, state).map(({ branch, state: next }) => ({
    kind: "drop" as const,
    state: next,
    taken: [],
    dropped: [branch],
  }));
}

/**
 * Swaps: drop one leaf branch, then take one branch with the points that freed. At most `limit` of them, a random
 * selection when there are more.
 */
export function swapMoves(space: SearchSpace, state: BuildState, rng: Rng, limit: number): Move[] {
  const all: Move[] = [];
  for (const drop of dropMoves(space, state)) {
    for (const take of takeMoves(space, drop.state)) {
      all.push({ kind: "swap", state: take.state, taken: take.taken, dropped: drop.dropped });
    }
  }
  if (all.length <= limit) return all;
  const chosen = new Set<number>();
  while (chosen.size < limit) chosen.add(randomInt(rng, all.length));
  return [...chosen].sort(byNumber).map((i) => all[i] as Move);
}

/** Up to two random drops followed by up to two random takes: the moves that reach branches that only pay together. */
export function compoundMove(space: SearchSpace, state: BuildState, rng: Rng): Move | null {
  let drops = randomInt(rng, 3);
  let takes = randomInt(rng, 3);
  if (drops === 0 && takes === 0) takes = 1;
  let current = state;
  const dropped: Branch[] = [];
  const taken: Branch[] = [];
  for (; drops > 0; drops--) {
    const choice = pick(rng, leafBranches(space, current));
    if (!choice) break;
    current = choice.state;
    dropped.push(choice.branch);
  }
  for (; takes > 0; takes--) {
    const choice = pick(rng, takeMoves(space, current));
    if (!choice) break;
    current = choice.state;
    taken.push(...choice.taken);
  }
  if (current === state || stateKey(current) === stateKey(state)) return null;
  return { kind: "compound", state: current, taken, dropped };
}

/**
 * Restart perturbation: drop random leaf branches until about `fraction` of the points the search may move are free,
 * then refill with random takes until nothing affordable is left.
 */
export function perturb(space: SearchSpace, state: BuildState, rng: Rng, fraction: number): Move | null {
  const { graph } = space;
  const spent = [...state.allocated].filter((i) => !space.base.allocated.has(i)).length;
  let target = Math.max(1, Math.round(spent * fraction));
  let current = state;
  const dropped: Branch[] = [];
  const taken: Branch[] = [];
  while (target > 0) {
    const choice = pick(rng, leafBranches(space, current));
    if (!choice) break;
    target -= choice.branch.nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0);
    current = choice.state;
    dropped.push(choice.branch);
  }
  for (;;) {
    const choice = pick(rng, takeMoves(space, current));
    if (!choice) break;
    current = choice.state;
    taken.push(...choice.taken);
  }
  if (stateKey(current) === stateKey(state)) return null;
  return { kind: "compound", state: current, taken, dropped };
}

/** Connected groups of nodes, as branches: how a finished difference to the base build is reported. */
export function groupBranches(graph: TreeGraph, nodes: readonly number[]): Branch[] {
  const left = new Set(nodes);
  const out: Branch[] = [];
  for (const start of sorted(nodes)) {
    if (!left.has(start)) continue;
    const group = [start];
    left.delete(start);
    for (let k = 0; k < group.length; k++) {
      const u = group[k] as number;
      const end = graph.adjStart[u + 1] as number;
      for (let e = graph.adjStart[u] as number; e < end; e++) {
        const v = graph.adjTo[e] as number;
        if (left.delete(v)) group.push(v);
      }
    }
    const members = sorted(group);
    const key = members.filter((i) => isKeyKind(graph, i)).pop() ?? (members[members.length - 1] as number);
    out.push(branchOf(key, members));
  }
  return out;
}
