/**
 * Moves of the passive tree search: take a notable (keystone) through the cheapest path, drop a leaf branch, or both
 * (a swap). Every state a move produces is checked with the tree code of M1 (`../tree`); the evaluator is never asked
 * whether a tree is valid.
 *
 * First version, left alone on purpose: weapon-set points, jewel sockets and the jewels in them. Every attribute node a
 * move adds gets the one choice in `SearchSpace.attribute` (the class default when absent). Nodes the
 * build holds without a connection to the tree are not part of the state and so never touched.
 */
import {
  type Attribute,
  allocateNodes,
  type BuildState,
  invariantProblems,
  points,
  setAttribute,
} from "../tree/build";
import { canStep, type TreeGraph } from "../tree/model";
import { computeReach, pathTo, rootNodes, UNREACHED } from "../tree/path";
import { nodeCost, poolOf } from "../tree/rules";
import { pick, randomInt } from "./rng";
import type { Branch, Candidate, Rng } from "./types";

export interface SearchSpace {
  readonly graph: TreeGraph;
  /** The build the search starts from; candidates are differences to it. */
  readonly base: BuildState;
  /**
   * The build the player has, when the search starts from another tree (a later round starts from the tree of the round
   * before, the helpers hold that one). Points "moved" and "added" count against this build. Default `base`.
   */
  readonly origin?: BuildState;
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
  /** Longest path in points a take may cost. Default 10. */
  readonly maxTakeCost?: number;
  /** The choice of every attribute node a move adds; default the class default of `allocateNodes`. */
  readonly attribute?: Attribute;
}

export const DEFAULT_MAX_TAKE_COST = 10;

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
  const add = sorted([...state.allocated].filter((i) => !base.allocated.has(i)));
  const attributes: Record<number, Attribute> = {};
  let chosen = false;
  for (const i of add) {
    const choice = state.attributes.get(i);
    if (choice === undefined) continue;
    attributes[i] = choice;
    chosen = true;
  }
  return {
    add,
    remove: sorted([...base.allocated].filter((i) => !state.allocated.has(i))),
    ...(chosen && { attributes }),
  };
}

/** Equal candidates have equal keys; the attribute choices are the third part, left out when there are none. */
export function candidateKey(candidate: Candidate): string {
  const key = `${candidate.add.join(",")}|${candidate.remove.join(",")}`;
  const choices = Object.entries(candidate.attributes ?? {})
    .map(([i, choice]) => [Number(i), choice] as const)
    .sort((a, b) => a[0] - b[0]);
  return choices.length === 0 ? key : `${key}|${choices.map(([i, choice]) => `${i}:${choice}`).join(",")}`;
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
  for (const i of originOf(space).allocated) if (!state.allocated.has(i)) redistributed += nodeCost(graph, i);
  if (redistributed > space.redistributable) return false;
  for (const i of state.allocated) if (!base.allocated.has(i) && space.locked.has(i)) return false;
  const free = freePoints(space, state);
  return free.passive >= 0 && free.ascendancy >= 0;
}

/** The build whose points count as the player's own: the origin, else the base. */
const originOf = (space: SearchSpace): BuildState => space.origin ?? space.base;

function branchOf(key: number, nodes: Iterable<number>): Branch {
  return { key, nodes: sorted(nodes) };
}

function isKeyKind(graph: TreeGraph, i: number): boolean {
  const kind = graph.nodes[i]?.kind;
  return kind === "notable" || kind === "keystone";
}

const keyCache = new WeakMap<SearchSpace, readonly number[]>();

/** Notables worth taking: the explicit list, or every enterable notable of the regions the build may use. */
export function keyNodesOf(space: SearchSpace): readonly number[] {
  const cached = keyCache.get(space);
  if (cached) return cached;
  let out: number[];
  if (space.keyNodes) out = sorted(space.keyNodes);
  else {
    const { graph, base } = space;
    out = [];
    for (let i = 0; i < graph.count; i++) {
      const node = graph.nodes[i];
      if (!node || graph.enterable[i] !== 1 || !isKeyKind(graph, i)) continue;
      if (node.ascendancy >= 0 && node.ascendancy !== base.ascendancyIndex) continue;
      out.push(i);
    }
  }
  keyCache.set(space, out);
  return out;
}

/** A branch that could be taken: no state is built until `applyTake`. `cost` is the points of the whole path. */
export interface TakeCandidate {
  readonly key: number;
  readonly path: readonly number[];
  readonly cost: number;
}

/**
 * The key nodes that can be taken from `state`: the cheapest path to each, at most `maxTakeCost` points long, within
 * the free points, not through locked nodes. Sorted by key. One search over the tree, no states built.
 */
export function takeCandidates(
  space: SearchSpace,
  state: BuildState,
  /** Nodes to consider besides the key nodes (small nodes the filling of free points may take on their own). */
  extra: readonly number[] = [],
): TakeCandidate[] {
  const { graph } = space;
  const reach = computeReach(graph, state);
  const free = freePoints(space, state);
  const longest = space.maxTakeCost ?? DEFAULT_MAX_TAKE_COST;
  const out: TakeCandidate[] = [];
  for (const key of [...keyNodesOf(space), ...extra]) {
    if (state.allocated.has(key) || space.locked.has(key)) continue;
    const c = reach.cost[key] as number;
    if (c === UNREACHED || c > longest) continue;
    const path = pathTo(reach, key);
    if (path === null || path.length === 0 || path.some((i) => space.locked.has(i))) continue;
    const cost = { passive: 0, ascendancy: 0 };
    for (const i of path) cost[poolOf(graph, i)] += nodeCost(graph, i);
    if (cost.passive > free.passive || cost.ascendancy > free.ascendancy) continue;
    out.push({ key, path, cost: cost.passive + cost.ascendancy });
  }
  return out;
}

/**
 * The small nodes of the build's ascendancy that can be entered. A take aims at a notable, so a small node that leads to nothing
 * (or only to a notable the engine refuses) is never taken by the search; the filling of free points may take it alone.
 */
export function ascendancySmalls(space: SearchSpace): number[] {
  const { graph, base } = space;
  const out: number[] = [];
  for (let i = 0; i < graph.count; i++) {
    const node = graph.nodes[i];
    if (
      !node ||
      graph.enterable[i] !== 1 ||
      node.kind !== "small" ||
      node.ascendancy !== base.ascendancyIndex
    )
      continue;
    if (node.ascendancy >= 0) out.push(i);
  }
  return out;
}

/**
 * The small nodes of the passive tree that can be entered. The search takes a small node only on the way to a notable; the filling
 * of free points turns to them last, when no take aimed at a notable or an ascendancy node can use the points left (a single free
 * point with no notable next to the tree would stay free otherwise).
 */
export function passiveSmalls(space: SearchSpace): number[] {
  const { graph } = space;
  const out: number[] = [];
  for (let i = 0; i < graph.count; i++) {
    const node = graph.nodes[i];
    if (!node || graph.enterable[i] !== 1 || node.kind !== "small" || node.ascendancy >= 0) continue;
    out.push(i);
  }
  return out;
}

/** Builds the state of a take; null when it is not a valid tree. */
export function applyTake(space: SearchSpace, state: BuildState, candidate: TakeCandidate): Move | null {
  let next = allocateNodes(space.graph, state, candidate.path);
  if (next === state) return null;
  if (space.attribute) {
    for (const i of candidate.path) {
      if (space.graph.nodes[i]?.attribute && next.allocated.has(i) && !state.allocated.has(i))
        next = setAttribute(space.graph, next, i, space.attribute);
    }
  }
  if (!isValid(space, next)) return null;
  return { kind: "take", state: next, taken: [branchOf(candidate.key, candidate.path)], dropped: [] };
}

/** Every take from `state`, built. For tests and small trees; the search builds only the ones it evaluates. */
export function takeMoves(space: SearchSpace, state: BuildState): Move[] {
  const out: Move[] = [];
  for (const c of takeCandidates(space, state)) {
    const move = applyTake(space, state, c);
    if (move) out.push(move);
  }
  return out;
}

/** One random take, or null when none works. */
export function pickTake(space: SearchSpace, state: BuildState, rng: Rng): Move | null {
  const candidates = takeCandidates(space, state);
  for (let tries = 0; tries < 3; tries++) {
    const c = pick(rng, candidates);
    if (!c) return null;
    const move = applyTake(space, state, c);
    if (move) return move;
  }
  return null;
}

export interface LeafBranch {
  readonly branch: Branch;
  /** The state without the branch; not checked, use `isValid`. */
  build(): BuildState;
}

/** The state without the nodes `removed` and their attribute choices; not checked, use `isValid`. */
export function without(state: BuildState, removed: ReadonlySet<number>): BuildState {
  const allocated = new Set<number>();
  for (const i of state.allocated) if (!removed.has(i)) allocated.add(i);
  const attributes = new Map<number, Attribute>();
  for (const [i, a] of state.attributes) if (allocated.has(i)) attributes.set(i, a);
  return { ...state, allocated, attributes };
}

/** What leaf and branch finding need of a state: the neighbours of a node, what stays connected, whether a node is a leaf. */
function treeTools(graph: TreeGraph, state: BuildState) {
  const roots = rootNodes(graph, state.classIndex, state.ascendancyIndex);
  const rootSet = new Set(roots);
  const neighbours = (u: number): number[] => {
    const out: number[] = [];
    const end = graph.adjStart[u + 1] as number;
    for (let e = graph.adjStart[u] as number; e < end; e++) out.push(graph.adjTo[e] as number);
    return out;
  };
  const connectedWithin = (allowed: ReadonlySet<number>): Set<number> => {
    const seen = new Set<number>();
    const queue = [...roots];
    for (let k = 0; k < queue.length; k++) {
      const u = queue[k] as number;
      for (const v of neighbours(u)) {
        if (allowed.has(v) && !seen.has(v) && canStep(graph, u, v)) {
          seen.add(v);
          queue.push(v);
        }
      }
    }
    return seen;
  };
  const isLeaf = (node: number, within: ReadonlySet<number>): boolean => {
    let count = 0;
    for (const v of neighbours(node)) {
      if ((within.has(v) || rootSet.has(v)) && graph.nodes[v]?.ascendancy === graph.nodes[node]?.ascendancy)
        count++;
    }
    if (count > 1) return false;
    for (const other of within) if (graph.nodes[other]?.unlock.includes(node)) return false;
    return true;
  };
  return { neighbours, connectedWithin, isLeaf };
}

const leafCache = new WeakMap<SearchSpace, WeakMap<BuildState, LeafBranch[]>>();

/**
 * Leaf branches: each non-fixed notable (and each non-fixed leaf node) with what hangs on it, then trimmed of the
 * small nodes that only led to it. Works on the allocated nodes only (a few hundred at most) and builds a state only
 * when asked; unlock conditions are left to `isValid`. The answer is cached per state.
 */
export function leafBranches(space: SearchSpace, state: BuildState): LeafBranch[] {
  let perState = leafCache.get(space);
  if (!perState) {
    perState = new WeakMap();
    leafCache.set(space, perState);
  }
  const cached = perState.get(state);
  if (cached) return cached;

  const { graph } = space;
  const origin = originOf(space);
  const { neighbours, connectedWithin, isLeaf } = treeTools(graph, state);

  let moved = 0;
  for (const i of origin.allocated) if (!state.allocated.has(i)) moved += nodeCost(graph, i);

  const seen = new Set<string>();
  const out: LeafBranch[] = [];
  for (const seed of sorted(state.allocated)) {
    if (space.fixed.has(seed) || nodeCost(graph, seed) === 0) continue;
    if (!isKeyKind(graph, seed) && !isLeaf(seed, state.allocated)) continue;
    const rest = new Set(state.allocated);
    rest.delete(seed);
    const keep = connectedWithin(rest);
    const removed = new Set<number>([seed]);
    for (const i of state.allocated) if (!keep.has(i)) removed.add(i);
    // Trim the small nodes that only led here.
    const stack = [...removed].flatMap(neighbours);
    while (stack.length > 0) {
      const i = stack.pop() as number;
      if (!keep.has(i) || space.fixed.has(i) || graph.nodes[i]?.kind !== "small" || nodeCost(graph, i) === 0)
        continue;
      if (!isLeaf(i, keep)) continue;
      keep.delete(i);
      removed.add(i);
      stack.push(...neighbours(i));
    }
    let blocked = false;
    let fromBase = 0;
    for (const i of removed) {
      if (space.fixed.has(i)) blocked = true;
      if (origin.allocated.has(i)) fromBase += nodeCost(graph, i);
    }
    if (blocked || moved + fromBase > space.redistributable) continue;
    const members = sorted(removed);
    const id = members.join(",");
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ branch: branchOf(seed, members), build: () => without(state, removed) });
  }
  perState.set(state, out);
  return out;
}

/**
 * The nodes of `state` that can go alone: not fixed, costing a point, with at most one link into the tree and nothing that
 * unlocks through them; the tree without one of them (`without`) is still connected. In the order of the nodes' ids. A
 * state is built and checked for each, so the answer is the valid single removals.
 */
export function leafNodeDrops(space: SearchSpace, state: BuildState): { node: number; state: BuildState }[] {
  const { graph } = space;
  const { isLeaf } = treeTools(graph, state);
  const out: { node: number; state: BuildState }[] = [];
  const byId = [...state.allocated].sort(
    (a, b) => (graph.nodes[a]?.id ?? 0) - (graph.nodes[b]?.id ?? 0) || a - b,
  );
  for (const node of byId) {
    if (space.fixed.has(node) || nodeCost(graph, node) === 0 || !isLeaf(node, state.allocated)) continue;
    const next = without(state, new Set([node]));
    if (isValid(space, next)) out.push({ node, state: next });
  }
  return out;
}

export function dropMoves(space: SearchSpace, state: BuildState): Move[] {
  const out: Move[] = [];
  for (const leaf of leafBranches(space, state)) {
    const next = leaf.build();
    if (isValid(space, next)) out.push({ kind: "drop", state: next, taken: [], dropped: [leaf.branch] });
  }
  return out;
}

/**
 * Swaps: drop one leaf branch, then take one branch with the points that freed. Pairs are sampled first and only the
 * sampled pairs are built: at most `limit` swaps, fewer when the sampling meets the same pair again.
 */
export function swapMoves(space: SearchSpace, state: BuildState, rng: Rng, limit: number): Move[] {
  const drops = leafBranches(space, state);
  if (drops.length === 0) return [];
  const afterDrop = new Map<number, { state: BuildState; takes: TakeCandidate[] }>();
  const seen = new Set<string>();
  const out: Move[] = [];
  for (let attempt = 0; attempt < limit * 4 && out.length < limit; attempt++) {
    const d = randomInt(rng, drops.length);
    let entry = afterDrop.get(d);
    if (!entry) {
      const next = (drops[d] as LeafBranch).build();
      entry = { state: next, takes: takeCandidates(space, next) };
      afterDrop.set(d, entry);
    }
    const take = pick(rng, entry.takes);
    if (!take || seen.has(`${d}:${take.key}`)) continue;
    seen.add(`${d}:${take.key}`);
    const move = applyTake(space, entry.state, take);
    if (move)
      out.push({
        kind: "swap",
        state: move.state,
        taken: move.taken,
        dropped: [(drops[d] as LeafBranch).branch],
      });
  }
  return out;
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
    current = choice.build();
    dropped.push(choice.branch);
  }
  for (; takes > 0; takes--) {
    const choice = pickTake(space, current, rng);
    if (!choice) break;
    current = choice.state;
    taken.push(...choice.taken);
  }
  if (current === state || !isValid(space, current) || stateKey(current) === stateKey(state)) return null;
  return { kind: "compound", state: current, taken, dropped };
}

/**
 * Restart perturbation: drop random leaf branches until about `fraction` of the points the search added are free,
 * then refill with random takes until nothing affordable is left.
 */
export function perturb(space: SearchSpace, state: BuildState, rng: Rng, fraction: number): Move | null {
  const { graph } = space;
  // what the restart gives up is what this search added to the tree it started from (not the origin: a later round would
  // give up half of the whole tree)
  const spent = [...state.allocated].filter((i) => !space.base.allocated.has(i)).length;
  let target = Math.max(1, Math.round(spent * fraction));
  let current = state;
  const dropped: Branch[] = [];
  const taken: Branch[] = [];
  while (target > 0) {
    const choice = pick(rng, leafBranches(space, current));
    if (!choice) break;
    target -= choice.branch.nodes.reduce((sum, i) => sum + nodeCost(graph, i), 0);
    current = choice.build();
    dropped.push(choice.branch);
  }
  for (;;) {
    const choice = pickTake(space, current, rng);
    if (!choice) break;
    current = choice.state;
    taken.push(...choice.taken);
  }
  if (!isValid(space, current) || stateKey(current) === stateKey(state)) return null;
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
