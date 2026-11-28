/**
 * Connecting several target nodes at once: which targets are still open, what the cheapest
 * connection found so far costs, and when the exact result from the worker replaces the fast
 * approximation.
 */
import { type BuildState, createBuild } from "./build";
import type { TreeGraph } from "./model";
import { type Connection, connectTargets, connectTargetsExact, rootNodes } from "./path";
import { nodeCost, poolOf } from "./rules";

export interface Plan {
  /** Nodes to allocate, none of them allocated yet. */
  readonly nodes: readonly number[];
  /** Points in total. */
  readonly cost: number;
  readonly passive: number;
  readonly ascendancy: number;
  /** True when no cheaper connection can exist (the exact search ran, or one target only). */
  readonly exact: boolean;
}

/** Targets that are not part of the build yet and not a start node. Keeps the order, drops repeats. */
export function pendingTargets(graph: TreeGraph, state: BuildState, targets: readonly number[]): number[] {
  const roots = rootNodes(graph, state.classIndex, state.ascendancyIndex);
  const seen = new Set<number>();
  const open: number[] = [];
  for (const t of targets) {
    if (seen.has(t) || state.allocated.has(t) || roots.includes(t) || !graph.nodes[t]) continue;
    seen.add(t);
    open.push(t);
  }
  return open;
}

/** Points of the nodes, split by pool (ascendancy points are counted apart from passive points). */
export function costOfNodes(
  graph: TreeGraph,
  nodes: Iterable<number>,
): { total: number; passive: number; ascendancy: number } {
  let passive = 0;
  let ascendancy = 0;
  for (const i of nodes) {
    if (nodeCost(graph, i) === 0) continue;
    if (poolOf(graph, i) === "ascendancy") ascendancy++;
    else passive++;
  }
  return { total: passive + ascendancy, passive, ascendancy };
}

function toPlan(graph: TreeGraph, connection: Connection, exact: boolean): Plan {
  const cost = costOfNodes(graph, connection.nodes);
  return {
    nodes: connection.nodes,
    cost: cost.total,
    passive: cost.passive,
    ascendancy: cost.ascendancy,
    exact,
  };
}

/** Fast approximation; null when one of the targets cannot be connected to the build. */
export function approximatePlan(
  graph: TreeGraph,
  state: BuildState,
  targets: readonly number[],
): Plan | null {
  const open = pendingTargets(graph, state, targets);
  if (open.length === 0) return null;
  const connection = connectTargets(graph, state, open);
  // One target is a plain shortest path, which is already the best there is.
  return connection ? toPlan(graph, connection, open.length === 1) : null;
}

/** Whether the exact search is worth starting: at least two open targets and not more than it supports. */
export function exactApplies(open: number): boolean {
  return open >= 2 && open <= 8;
}

/** Takes the exact result when it is cheaper than the approximation; either way the plan is final. */
export function improvePlan(graph: TreeGraph, plan: Plan, exact: Connection | null): Plan {
  if (exact && exact.cost < plan.cost) return toPlan(graph, exact, true);
  return plan.exact ? plan : { ...plan, exact: true };
}

/** What the worker needs: the build reduced to the parts that matter for path finding. */
export interface SolveRequest {
  readonly id: number;
  readonly classIndex: number;
  readonly ascendancyIndex: number;
  readonly allocated: readonly number[];
  readonly targets: readonly number[];
}

export function requestFor(id: number, state: BuildState, targets: readonly number[]): SolveRequest {
  return {
    id,
    classIndex: state.classIndex,
    ascendancyIndex: state.ascendancyIndex,
    allocated: [...state.allocated],
    targets: [...targets],
  };
}

/** Runs the exact search for a request. Used by the worker and, without one, directly. */
export function solveExact(graph: TreeGraph, request: SolveRequest): Connection | null {
  const state: BuildState = {
    ...createBuild(request.classIndex),
    ascendancyIndex: request.ascendancyIndex,
    allocated: new Set(request.allocated),
  };
  const open = pendingTargets(graph, state, request.targets);
  return exactApplies(open.length) ? connectTargetsExact(graph, state, open) : null;
}
