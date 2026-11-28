/**
 * Path finding on the tree.
 *
 * Which nodes block a path, derived from Path of Building 2 (`PassiveSpec.lua`,
 * `PassiveSpecClass:BuildPathFromNode` and `GetAllocationPath`, read only):
 * - class starts and ascendancy starts are never entered (only used as roots),
 * - a path does not pass through a mastery node (here masteries are not walkable at all),
 * - a path stays inside one region: main tree, or one ascendancy,
 * - a node with an `unlockConstraint` can only be entered while its listed nodes are allocated.
 * Unnamed placeholder nodes (unreleased ascendancies) are not walkable.
 */
import type { BuildState } from "./build";
import { canStep, type TreeGraph } from "./model";
import { nodeCost } from "./rules";

export const UNREACHED = -1;
export const EXACT_LIMIT = 8;

export interface Reach {
  /** Points needed to connect each node (0 for allocated nodes and roots), UNREACHED if impossible. */
  readonly cost: Int32Array;
  /** Previous node on the cheapest path, -1 for roots and unreached nodes. */
  readonly prev: Int32Array;
  /** 1 for nodes that are already part of the build or are its start nodes. */
  readonly root: Uint8Array;
}

export interface Connection {
  /** Nodes to allocate, none of them allocated yet. */
  readonly nodes: number[];
  /** Points the nodes cost. */
  readonly cost: number;
}

/** Start nodes of the class and of the chosen ascendancy. */
export function rootNodes(graph: TreeGraph, classIndex: number, ascendancyIndex: number): number[] {
  const roots: number[] = [];
  const classStart = graph.classes[classIndex]?.startNode ?? -1;
  if (classStart >= 0) roots.push(classStart);
  const ascendancyStart = graph.ascendancies[ascendancyIndex]?.startNode ?? -1;
  if (ascendancyStart >= 0) roots.push(ascendancyStart);
  return roots;
}

function unlocked(graph: TreeGraph, v: number, allocated: Uint8Array): boolean {
  const unlock = graph.nodes[v]?.unlock ?? [];
  for (const u of unlock) if (allocated[u] !== 1) return false;
  return true;
}

function maskOf(graph: TreeGraph, nodes: Iterable<number>): Uint8Array {
  const mask = new Uint8Array(graph.count);
  for (const i of nodes) mask[i] = 1;
  return mask;
}

/**
 * One multi-source search from every allocated node and the start nodes. Cheapest way to
 * connect every node, counting only unallocated nodes that cost a point.
 */
export function computeReach(graph: TreeGraph, state: BuildState): Reach {
  const n = graph.count;
  const cost = new Int32Array(n).fill(UNREACHED);
  const prev = new Int32Array(n).fill(-1);
  const root = new Uint8Array(n);
  const allocated = maskOf(graph, state.allocated);
  let current: number[] = [];
  for (const i of [...rootNodes(graph, state.classIndex, state.ascendancyIndex), ...state.allocated]) {
    if (root[i] === 1) continue;
    root[i] = 1;
    cost[i] = 0;
    current.push(i);
    allocated[i] = 1;
  }
  const { adjStart, adjTo } = graph;
  for (let level = 0; current.length > 0; level++) {
    const next: number[] = [];
    for (let k = 0; k < current.length; k++) {
      const u = current[k] as number;
      if (cost[u] !== level) continue;
      const end = adjStart[u + 1] as number;
      for (let e = adjStart[u] as number; e < end; e++) {
        const v = adjTo[e] as number;
        if (!canStep(graph, u, v) || !unlocked(graph, v, allocated)) continue;
        const w = allocated[v] === 1 ? 0 : nodeCost(graph, v);
        const c = level + w;
        const old = cost[v] as number;
        if (old === UNREACHED || c < old) {
          cost[v] = c;
          prev[v] = u;
          (w === 0 ? current : next).push(v);
        }
      }
    }
    current = next;
  }
  return { cost, prev, root };
}

/**
 * Nodes to allocate to connect `target`, ordered from the build outwards, target last.
 * Empty when the target is already part of the build; null when it cannot be connected.
 */
export function pathTo(reach: Reach, target: number): number[] | null {
  if ((reach.cost[target] ?? UNREACHED) === UNREACHED) return null;
  const path: number[] = [];
  for (let v = target; (reach.root[v] ?? 1) === 0; v = reach.prev[v] as number) path.push(v);
  return path.reverse();
}

/**
 * The part of `allocated` that is connected to the start nodes. Nodes whose unlock
 * condition is not met by the connected nodes are dropped too.
 */
export function connectedAllocated(
  graph: TreeGraph,
  classIndex: number,
  ascendancyIndex: number,
  allocated: ReadonlySet<number>,
): Set<number> {
  const roots = rootNodes(graph, classIndex, ascendancyIndex);
  let candidates = new Set(allocated);
  for (;;) {
    const mask = maskOf(graph, candidates);
    const visited = new Uint8Array(graph.count);
    const queue = [...roots];
    const reached = new Set<number>();
    for (let k = 0; k < queue.length; k++) {
      const u = queue[k] as number;
      const end = graph.adjStart[u + 1] as number;
      for (let e = graph.adjStart[u] as number; e < end; e++) {
        const v = graph.adjTo[e] as number;
        if (mask[v] !== 1 || visited[v] === 1 || !canStep(graph, u, v) || !unlocked(graph, v, mask)) continue;
        visited[v] = 1;
        reached.add(v);
        queue.push(v);
      }
    }
    let stable = true;
    const kept = new Set<number>();
    for (const v of reached) {
      const unlock = graph.nodes[v]?.unlock ?? [];
      if (unlock.every((u) => visited[u] === 1 || roots.includes(u))) kept.add(v);
      else stable = false;
    }
    if (stable) return kept;
    candidates = kept;
  }
}

function costOf(graph: TreeGraph, nodes: Iterable<number>): number {
  let sum = 0;
  for (const i of nodes) sum += nodeCost(graph, i);
  return sum;
}

function withNodes(state: BuildState, extra: Iterable<number>): BuildState {
  return { ...state, allocated: new Set([...state.allocated, ...extra]) };
}

function goalsOf(graph: TreeGraph, state: BuildState, targets: readonly number[]): number[] {
  const roots = rootNodes(graph, state.classIndex, state.ascendancyIndex);
  const goals = new Set<number>();
  for (const t of targets) if (!state.allocated.has(t) && !roots.includes(t)) goals.add(t);
  return [...goals].filter((t) => graph.nodes[t] !== undefined);
}

/** Removes added nodes one by one while every goal stays connected. */
function prune(graph: TreeGraph, state: BuildState, added: number[], goals: readonly number[]): number[] {
  const keep = new Set(added);
  const goalSet = new Set(goals);
  for (const node of [...added].reverse()) {
    if (goalSet.has(node)) continue;
    keep.delete(node);
    const connected = connectedAllocated(
      graph,
      state.classIndex,
      state.ascendancyIndex,
      new Set([...state.allocated, ...keep]),
    );
    if (!goals.every((g) => connected.has(g))) keep.add(node);
  }
  return added.filter((i) => keep.has(i));
}

/** Greedily attaches the cheapest remaining goal to `base` plus `added`. Null if one cannot be reached. */
function attachGoals(
  graph: TreeGraph,
  base: BuildState,
  start: number[],
  goals: readonly number[],
): number[] | null {
  const added = [...start];
  const have = new Set(added);
  for (;;) {
    const reach = computeReach(graph, withNodes(base, added));
    let best = -1;
    for (const g of goals) {
      if (have.has(g) || base.allocated.has(g)) continue;
      const c = reach.cost[g] as number;
      if (c === UNREACHED) return null;
      if (best === -1 || c < (reach.cost[best] as number)) best = g;
    }
    if (best === -1) return added;
    let grew = false;
    for (const node of pathTo(reach, best) ?? []) {
      if (!have.has(node)) {
        have.add(node);
        added.push(node);
        grew = true;
      }
    }
    if (!grew) return null;
  }
}

/**
 * Fast approximation for connecting several targets: attach the nearest target again and
 * again, then try to improve by detaching each target and attaching it a second time.
 * Never cheaper than `connectTargetsExact`. Null if a target cannot be connected.
 */
export function connectTargets(
  graph: TreeGraph,
  state: BuildState,
  targets: readonly number[],
): Connection | null {
  const goals = goalsOf(graph, state, targets);
  let added = attachGoals(graph, state, [], goals);
  if (added === null) return null;
  added = prune(graph, state, added, goals);
  let best = costOf(graph, added);
  for (let round = 0; round < 3; round++) {
    let improved = false;
    for (const g of goals) {
      const others = goals.filter((x) => x !== g);
      const trimmed = prune(
        graph,
        state,
        added.filter((i) => i !== g),
        others,
      );
      const again = attachGoals(graph, state, trimmed, goals);
      if (again === null) continue;
      const candidate = prune(graph, state, again, goals);
      const c = costOf(graph, candidate);
      if (c < best) {
        added = candidate;
        best = c;
        improved = true;
      }
    }
    if (!improved) break;
  }
  return { nodes: added, cost: best };
}

/** Binary min-heap of numbers. */
class MinHeap {
  private readonly items: number[] = [];
  get size(): number {
    return this.items.length;
  }
  push(value: number): void {
    const a = this.items;
    let i = a.length;
    a.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((a[parent] as number) <= value) break;
      a[i] = a[parent] as number;
      i = parent;
    }
    a[i] = value;
  }
  pop(): number {
    const a = this.items;
    const top = a[0] as number;
    const last = a.pop() as number;
    if (a.length > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= a.length) break;
        if (child + 1 < a.length && (a[child + 1] as number) < (a[child] as number)) child++;
        if ((a[child] as number) >= last) break;
        a[i] = a[child] as number;
        i = child;
      }
      a[i] = last;
    }
    return top;
  }
}

const INF = 1 << 29;

/**
 * TODO(rule): unlock conditions are checked against the current build only, so a target that
 * needs another new node as its unlock is reported as unreachable.
 *
 * Cheapest set of nodes that connects all targets to the build (node-weighted Steiner tree,
 * Dreyfus-Wagner). At most EXACT_LIMIT unallocated targets. Null if a target cannot be connected.
 */
export function connectTargetsExact(
  graph: TreeGraph,
  state: BuildState,
  targets: readonly number[],
): Connection | null {
  const goals = goalsOf(graph, state, targets);
  const k = goals.length;
  if (k > EXACT_LIMIT)
    throw new RangeError(`Exact connection supports at most ${EXACT_LIMIT} targets, got ${k}.`);
  if (k === 0) return { nodes: [], cost: 0 };
  const reach = computeReach(graph, state);
  if (goals.some((g) => reach.cost[g] === UNREACHED)) return null;

  const n = graph.count;
  const allocated = maskOf(graph, state.allocated);
  // Weight of taking a node: 0 for nodes already in the build and the start nodes.
  const weight = new Uint8Array(n);
  for (let i = 0; i < n; i++) weight[i] = reach.root[i] === 1 || allocated[i] === 1 ? 0 : nodeCost(graph, i);
  const full = (1 << k) - 1;
  const dp = new Int32Array((full + 1) * n).fill(INF);
  const split = new Int32Array((full + 1) * n);
  const via = new Int32Array((full + 1) * n).fill(-1);
  goals.forEach((g, i) => {
    dp[(1 << i) * n + g] = weight[g] as number;
  });

  for (let mask = 1; mask <= full; mask++) {
    const base = mask * n;
    const low = mask & -mask;
    if ((mask & (mask - 1)) !== 0) {
      for (let sub = (mask - 1) & mask; sub > 0; sub = (sub - 1) & mask) {
        if ((sub & low) === 0) continue;
        const a = sub * n;
        const b = (mask ^ sub) * n;
        for (let v = 0; v < n; v++) {
          const da = dp[a + v] as number;
          const db = dp[b + v] as number;
          if (da >= INF || db >= INF) continue;
          const c = da + db - (weight[v] as number);
          if (c < (dp[base + v] as number)) {
            dp[base + v] = c;
            split[base + v] = sub;
            via[base + v] = -1;
          }
        }
      }
    }
    const heap = new MinHeap();
    for (let v = 0; v < n; v++) {
      const d = dp[base + v] as number;
      if (d < INF) heap.push(d * n + v);
    }
    while (heap.size > 0) {
      const key = heap.pop();
      const v = key % n;
      const d = (key - v) / n;
      if (d > (dp[base + v] as number)) continue;
      const end = graph.adjStart[v + 1] as number;
      for (let e = graph.adjStart[v] as number; e < end; e++) {
        const x = graph.adjTo[e] as number;
        // x becomes the new top of the tree and steps into v.
        if (!canStep(graph, x, v) || (graph.enterable[x] !== 1 && reach.root[x] !== 1)) continue;
        const c = d + (weight[x] as number);
        if (c < (dp[base + x] as number)) {
          dp[base + x] = c;
          split[base + x] = 0;
          via[base + x] = v;
          heap.push(c * n + x);
        }
      }
    }
  }

  let bestNode = -1;
  let bestCost = INF;
  for (let v = 0; v < n; v++) {
    const d = dp[full * n + v] as number;
    const r = reach.cost[v] as number;
    if (d >= INF || r === UNREACHED) continue;
    const total = d + r - (weight[v] as number);
    if (total < bestCost) {
      bestCost = total;
      bestNode = v;
    }
  }
  if (bestNode === -1) return null;

  const chosen = new Set<number>();
  const collect = (mask: number, v: number): void => {
    chosen.add(v);
    const at = mask * n + v;
    const s = split[at] as number;
    if (s !== 0) {
      collect(s, v);
      collect(mask ^ s, v);
    } else if ((via[at] as number) !== -1) {
      collect(mask, via[at] as number);
    }
  };
  collect(full, bestNode);
  for (const node of pathTo(reach, bestNode) ?? []) chosen.add(node);
  const nodes = [...chosen].filter((i) => reach.root[i] !== 1 && !state.allocated.has(i));
  return { nodes, cost: costOf(graph, nodes) };
}
