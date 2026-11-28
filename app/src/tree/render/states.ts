/**
 * What each node and connection looks like, from the build and the current preview. Pure; the
 * scene only repaints what changed.
 */
import type { BuildState } from "../build";
import type { TreeGraph } from "../model";
import { rootNodes } from "../path";

export const NodeLook = {
  normal: 0,
  /** Next to the build: one point away. */
  canAllocate: 1,
  /** On the previewed path. */
  add: 2,
  allocated: 3,
  /** Allocated, and would be removed by the previewed removal. */
  remove: 4,
} as const;
export type NodeLook = (typeof NodeLook)[keyof typeof NodeLook];

export const EdgeLook = {
  normal: 0,
  allocated: 1,
  add: 2,
  remove: 3,
} as const;
export type EdgeLook = (typeof EdgeLook)[keyof typeof EdgeLook];

/** Premultiplied RGBA bytes per edge look. */
export const EDGE_COLORS: readonly (readonly [number, number, number, number])[] = [
  premultiply(0x5c, 0x58, 0x4c, 0.85),
  premultiply(0xe2, 0xb8, 0x50, 1),
  premultiply(0x7c, 0xc4, 0xff, 1),
  premultiply(0xe0, 0x68, 0x5a, 1),
];

function premultiply(r: number, g: number, b: number, a: number): [number, number, number, number] {
  return [Math.round(r * a), Math.round(g * a), Math.round(b * a), Math.round(a * 255)];
}

export interface Preview {
  /** Nodes a click would add. */
  readonly add: readonly number[];
  /** Nodes a click would remove. */
  readonly remove: readonly number[];
}

export const NO_PREVIEW: Preview = { add: [], remove: [] };

export interface Looks {
  readonly nodes: Uint8Array;
  readonly edges: Uint8Array;
}

/**
 * `reachCost` is the cost per node from `computeReach` for the build (optional); nodes with cost
 * 1 that touch the build are shown as allocatable.
 */
export function computeLooks(
  graph: TreeGraph,
  state: BuildState,
  preview: Preview,
  reachCost?: Int32Array,
): Looks {
  const n = graph.count;
  const owned = new Uint8Array(n);
  for (const i of state.allocated) owned[i] = 1;
  for (const i of rootNodes(graph, state.classIndex, state.ascendancyIndex)) owned[i] = 1;
  const add = new Uint8Array(n);
  for (const i of preview.add) add[i] = 1;
  const remove = new Uint8Array(n);
  for (const i of preview.remove) remove[i] = 1;

  const nodes = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (remove[i] === 1) nodes[i] = NodeLook.remove;
    else if (owned[i] === 1) nodes[i] = NodeLook.allocated;
    else if (add[i] === 1) nodes[i] = NodeLook.add;
    else if (reachCost && reachCost[i] === 1 && touches(graph, i, owned)) nodes[i] = NodeLook.canAllocate;
  }

  const edges = new Uint8Array(graph.edges.length);
  graph.edges.forEach((e, k) => {
    const a = e.from;
    const b = e.to;
    const ownA = owned[a] === 1;
    const ownB = owned[b] === 1;
    if ((remove[a] === 1 && (ownB || remove[b] === 1)) || (remove[b] === 1 && ownA)) {
      edges[k] = EdgeLook.remove;
    } else if ((add[a] === 1 || add[b] === 1) && (add[a] === 1 || ownA) && (add[b] === 1 || ownB)) {
      edges[k] = EdgeLook.add;
    } else if (ownA && ownB && sameRegion(graph, a, b)) {
      edges[k] = EdgeLook.allocated;
    }
  });
  return { nodes, edges };
}

function sameRegion(graph: TreeGraph, a: number, b: number): boolean {
  return graph.nodes[a]?.ascendancy === graph.nodes[b]?.ascendancy;
}

function touches(graph: TreeGraph, i: number, owned: Uint8Array): boolean {
  const end = graph.adjStart[i + 1] as number;
  for (let k = graph.adjStart[i] as number; k < end; k++) {
    const j = graph.adjTo[k] as number;
    if (owned[j] === 1 && sameRegion(graph, i, j)) return true;
  }
  return false;
}
