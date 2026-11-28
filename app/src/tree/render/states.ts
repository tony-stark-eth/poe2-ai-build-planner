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

/**
 * Flags kept in the look bytes next to the look itself (low three bits): the search is active
 * and the node does not match (dimmed), or it matches.
 */
export const DIM = 8;
export const HIT = 16;
const LOOK_MASK = 7;
/** The look without the search flags. */
export const lookOf = (value: number): NodeLook => (value & LOOK_MASK) as NodeLook;

export const EdgeLook = {
  normal: 0,
  allocated: 1,
  add: 2,
  remove: 3,
} as const;
export type EdgeLook = (typeof EdgeLook)[keyof typeof EdgeLook];

/** Premultiplied RGBA bytes per edge look. See `edgeColor` for the dimmed ones. */
export const EDGE_COLORS: readonly (readonly [number, number, number, number])[] = [
  premultiply(0x5c, 0x58, 0x4c, 0.85),
  premultiply(0xe2, 0xb8, 0x50, 1),
  premultiply(0x7c, 0xc4, 0xff, 1),
  premultiply(0xe0, 0x68, 0x5a, 1),
];

type Rgba = readonly [number, number, number, number];

/** Share of the colour that stays when a connection is dimmed by the search. */
const EDGE_DIM = 0.22;
const EDGE_COLORS_DIMMED: readonly Rgba[] = EDGE_COLORS.map(
  ([r, g, b, a]) => [r, g, b, a].map((c) => Math.round(c * EDGE_DIM)) as unknown as Rgba,
);

/** Colour of an edge look byte, dimmed when the DIM flag is set. */
export function edgeColor(value: number): Rgba {
  const look = value & LOOK_MASK;
  const table = (value & DIM) === 0 ? EDGE_COLORS : EDGE_COLORS_DIMMED;
  return table[look] ?? (EDGE_COLORS[0] as Rgba);
}

function premultiply(r: number, g: number, b: number, a: number): [number, number, number, number] {
  return [Math.round(r * a), Math.round(g * a), Math.round(b * a), Math.round(a * 255)];
}

export interface Preview {
  /** Nodes a click would add. */
  readonly add: readonly number[];
  /** Nodes a click would remove. */
  readonly remove: readonly number[];
}

const NO_DETACHED: ReadonlySet<number> = new Set();

export const NO_PREVIEW: Preview = { add: [], remove: [] };

export interface Looks {
  readonly nodes: Uint8Array;
  readonly edges: Uint8Array;
}

/**
 * `reachCost` is the cost per node from `computeReach` for the build (optional); nodes with cost
 * 1 that touch the build are shown as allocatable. `hits` is the search mask (1 per match), or
 * null when no search is active: then non-matching nodes get the DIM flag, matching ones HIT, and
 * a connection is dimmed unless one of its ends matches. `detached` are nodes the build holds without a connection
 * (jewel effects): they look allocated.
 */
export function computeLooks(
  graph: TreeGraph,
  state: BuildState,
  preview: Preview,
  reachCost?: Int32Array,
  hits: Uint8Array | null = null,
  detached: ReadonlySet<number> = NO_DETACHED,
): Looks {
  const n = graph.count;
  const owned = new Uint8Array(n);
  for (const i of state.allocated) owned[i] = 1;
  for (const i of rootNodes(graph, state.classIndex, state.ascendancyIndex)) owned[i] = 1;
  for (const i of detached) owned[i] = 1;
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

  if (hits) {
    for (let i = 0; i < n; i++) nodes[i] = (nodes[i] as number) | (hits[i] === 1 ? HIT : DIM);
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
    if (hits && hits[a] !== 1 && hits[b] !== 1) edges[k] = (edges[k] as number) | DIM;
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
