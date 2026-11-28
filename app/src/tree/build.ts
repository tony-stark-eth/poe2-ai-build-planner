import type { TreeGraph } from "./model";
import { computeReach, connectedAllocated, pathTo } from "./path";
import { type EnginePoints, type ExtraPoints, MAX_LEVEL, MIN_LEVEL, type Points, pointsOf } from "./rules";

export type Attribute = "strength" | "dexterity" | "intelligence";

/**
 * The attribute a new attribute node starts with: the highest base attribute of the class, ties
 * resolved as strength, then dexterity, then intelligence. Strength when the export has no base
 * attributes for the class.
 */
export function defaultAttribute(graph: TreeGraph, classIndex: number): Attribute {
  const base = graph.classes[classIndex]?.baseAttributes;
  if (!base) return "strength";
  if (base.strength >= base.dexterity && base.strength >= base.intelligence) return "strength";
  return base.dexterity >= base.intelligence ? "dexterity" : "intelligence";
}

/**
 * Immutable state of a build. Node numbers are graph indices. `allocated` never contains the
 * start nodes; they are implied by the class and the ascendancy.
 */
export interface BuildState {
  readonly classIndex: number;
  /** Index into `TreeGraph.ascendancies`, -1 for none. */
  readonly ascendancyIndex: number;
  readonly level: number;
  readonly allocated: ReadonlySet<number>;
  /** Chosen attribute for each allocated attribute node. */
  readonly attributes: ReadonlyMap<number, Attribute>;
}

const clampLevel = (level: number): number => Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(level)));

export function createBuild(classIndex: number, level: number = MIN_LEVEL): BuildState {
  return {
    classIndex,
    ascendancyIndex: -1,
    level: clampLevel(level),
    allocated: new Set(),
    attributes: new Map(),
  };
}

export function setLevel(state: BuildState, level: number): BuildState {
  const next = clampLevel(level);
  return next === state.level ? state : { ...state, level: next };
}

/** Changing the class resets the tree and the ascendancy. */
export function setClass(graph: TreeGraph, state: BuildState, classIndex: number): BuildState {
  if (classIndex === state.classIndex || !graph.classes[classIndex]) return state;
  return createBuild(classIndex, state.level);
}

/**
 * Chooses the ascendancy of the class (-1 for none). Allocated ascendancy nodes are removed.
 * An ascendancy that does not belong to the class or is not released is refused.
 */
export function setAscendancy(graph: TreeGraph, state: BuildState, ascendancyIndex: number): BuildState {
  if (ascendancyIndex === state.ascendancyIndex) return state;
  if (ascendancyIndex !== -1) {
    const asc = graph.ascendancies[ascendancyIndex];
    if (!asc?.released || asc.classIndex !== state.classIndex) return state;
  }
  const keep = [...state.allocated].filter((i) => (graph.nodes[i]?.ascendancy ?? -1) < 0);
  return normalise(graph, { ...state, ascendancyIndex }, keep);
}

/** Rebuilds the state from the given nodes, dropping what is not connected and stale attribute choices. */
function normalise(graph: TreeGraph, state: BuildState, nodes: Iterable<number>): BuildState {
  const allocated = connectedAllocated(graph, state.classIndex, state.ascendancyIndex, new Set(nodes));
  const attributes = new Map<number, Attribute>();
  for (const i of allocated) {
    if (graph.nodes[i]?.attribute) {
      attributes.set(i, state.attributes.get(i) ?? defaultAttribute(graph, state.classIndex));
    }
  }
  return { ...state, allocated, attributes };
}

/**
 * Adds nodes to the build. Taking an option of a multiple-choice node replaces any other
 * option of the same parent (PoB2 `PassiveSpecClass:AllocNode`).
 */
export function allocateNodes(graph: TreeGraph, state: BuildState, nodes: readonly number[]): BuildState {
  const fresh = nodes.filter((i) => !state.allocated.has(i));
  if (fresh.length === 0) return state;
  const next = new Set(state.allocated);
  for (const i of fresh) next.add(i);
  for (const i of fresh) {
    const parent = graph.nodes[i]?.optionParent ?? -1;
    if (parent < 0) continue;
    for (const other of next) {
      if (other !== i && graph.nodes[other]?.optionParent === parent && !fresh.includes(other)) {
        next.delete(other);
      }
    }
  }
  return normalise(graph, state, next);
}

/** Allocates the node and the cheapest path that connects it. Unchanged if it cannot be connected. */
export function allocate(graph: TreeGraph, state: BuildState, node: number): BuildState {
  if (state.allocated.has(node)) return state;
  const path = pathTo(computeReach(graph, state), node);
  if (path === null || path.length === 0) return state;
  return allocateNodes(graph, state, path);
}

/**
 * The nodes that would disappear when `node` is removed: the node itself and everything that
 * is only connected through it. Empty if the node is not allocated.
 */
export function deallocationPreview(graph: TreeGraph, state: BuildState, node: number): Set<number> {
  if (!state.allocated.has(node)) return new Set();
  const rest = new Set(state.allocated);
  rest.delete(node);
  const connected = connectedAllocated(graph, state.classIndex, state.ascendancyIndex, rest);
  const removed = new Set<number>();
  for (const i of state.allocated) if (!connected.has(i)) removed.add(i);
  return removed;
}

export function deallocate(graph: TreeGraph, state: BuildState, node: number): BuildState {
  const removed = deallocationPreview(graph, state, node);
  if (removed.size === 0) return state;
  return normalise(
    graph,
    state,
    [...state.allocated].filter((i) => !removed.has(i)),
  );
}

export function setAttribute(
  graph: TreeGraph,
  state: BuildState,
  node: number,
  attribute: Attribute,
): BuildState {
  if (!state.allocated.has(node) || !graph.nodes[node]?.attribute) return state;
  if (state.attributes.get(node) === attribute) return state;
  return { ...state, attributes: new Map(state.attributes).set(node, attribute) };
}

/** The option taken of a multiple-choice node, or -1. */
export function chosenOption(graph: TreeGraph, state: BuildState, parent: number): number {
  for (const i of state.allocated) if (graph.nodes[i]?.optionParent === parent) return i;
  return -1;
}

export function points(
  graph: TreeGraph,
  state: BuildState,
  weaponSets: readonly ReadonlySet<number>[] = [],
  detached: ReadonlySet<number> = new Set(),
  engine?: EnginePoints,
  extra?: ExtraPoints,
): Points {
  return pointsOf(graph, state, weaponSets, detached, engine, extra);
}

/**
 * Problems with the build, empty when it is valid: every allocated node must be connected to
 * the class start (ascendancy nodes to the start of the chosen ascendancy), and only one option
 * of a multiple-choice node may be taken.
 */
export function invariantProblems(graph: TreeGraph, state: BuildState): string[] {
  const problems: string[] = [];
  const connected = connectedAllocated(graph, state.classIndex, state.ascendancyIndex, state.allocated);
  const options = new Map<number, number>();
  for (const i of state.allocated) {
    const node = graph.nodes[i];
    if (!node) {
      problems.push(`node ${i} does not exist`);
      continue;
    }
    if (!connected.has(i)) problems.push(`node ${node.id} is not connected to a start`);
    if (node.ascendancy >= 0 && node.ascendancy !== state.ascendancyIndex) {
      problems.push(`node ${node.id} belongs to another ascendancy`);
    }
    if (node.optionParent >= 0) {
      if (options.has(node.optionParent)) problems.push(`two options of node ${node.optionParent} are taken`);
      options.set(node.optionParent, i);
    }
  }
  return problems;
}
