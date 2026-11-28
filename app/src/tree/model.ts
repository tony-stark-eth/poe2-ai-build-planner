import { type BaseAttributes, type NodeKind, normalizeTree, type TreeExport } from "../data/tree-format";

export type { NodeKind } from "../data/tree-format";

export interface GraphNode {
  /** Dense index 0..n-1, the same as the position in `TreeGraph.nodes`. */
  readonly index: number;
  /** Skill id from the export. */
  readonly id: number;
  readonly name: string;
  readonly stats: readonly string[];
  readonly kind: NodeKind;
  readonly attribute: boolean;
  readonly ascendancyStart: boolean;
  readonly multipleChoiceParent: boolean;
  readonly multipleChoiceOption: boolean;
  /** Index of the parent of a multiple-choice option, otherwise -1. */
  readonly optionParent: number;
  readonly free: boolean;
  readonly grantedPassivePoints: number;
  /** Indices of nodes that must be allocated before this one can be taken. */
  readonly unlock: readonly number[];
  readonly ascendancyId: string | null;
  /** Index into `TreeGraph.ascendancies`, -1 for the main tree. */
  readonly ascendancy: number;
  readonly group: number;
  readonly orbit: number;
  readonly orbitIndex: number;
  readonly x: number;
  readonly y: number;
  readonly icon: string;
  /** False for placeholders and mastery decorations. */
  readonly walkable: boolean;
}

export interface GraphEdge {
  readonly from: number;
  readonly to: number;
  readonly orbit?: number;
  readonly orbitX?: number;
  readonly orbitY?: number;
}

export interface GraphAscendancy {
  readonly index: number;
  readonly id: string;
  readonly name: string | null;
  /** Index of the class, -1 when no class lists this ascendancy. */
  readonly classIndex: number;
  /** Index of the start node, -1 when the data has none. */
  readonly startNode: number;
  /** Can be chosen: named, has a start node, and the start node is not a placeholder. */
  readonly released: boolean;
}

export interface GraphClass {
  readonly index: number;
  readonly name: string;
  /** Null when the export has no base attributes for the class. */
  readonly baseAttributes: BaseAttributes | null;
  /** Index of the start node, -1 when the data has none. */
  readonly startNode: number;
  /** Indices into `TreeGraph.ascendancies`. */
  readonly ascendancies: readonly number[];
}

export interface TreeGraph {
  readonly count: number;
  readonly nodes: readonly GraphNode[];
  readonly indexById: ReadonlyMap<number, number>;
  /** Neighbours of node i are `adjTo[adjStart[i] .. adjStart[i + 1])` (compressed sparse rows). */
  readonly adjStart: Uint32Array;
  readonly adjTo: Uint32Array;
  readonly edges: readonly GraphEdge[];
  readonly classes: readonly GraphClass[];
  readonly ascendancies: readonly GraphAscendancy[];
  readonly bounds: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  };
  /** 1 for nodes a path may enter: walkable and not a class or ascendancy start. */
  readonly enterable: Uint8Array;
}

/** Builds the immutable graph. Node indices follow ascending skill ids. */
export function buildGraph(raw: TreeExport): TreeGraph {
  const tree = normalizeTree(raw);
  const indexById = new Map<number, number>();
  tree.nodes.forEach((n, i) => {
    indexById.set(n.id, i);
  });
  const n = tree.nodes.length;

  // Ascendancies: those listed by classes first, then any that only nodes mention.
  const ascendancyIndex = new Map<string, number>();
  const ascendancies: GraphAscendancy[] = [];
  const classes: GraphClass[] = tree.classes.map((c, classIndex) => {
    const own: number[] = [];
    for (const a of c.ascendancies) {
      const index = ascendancies.length;
      const startNode = a.startId === null ? -1 : (indexById.get(a.startId) ?? -1);
      const startNormalized = startNode >= 0 ? tree.nodes[startNode] : undefined;
      ascendancyIndex.set(a.id, index);
      own.push(index);
      ascendancies.push({
        index,
        id: a.id,
        name: a.name,
        classIndex,
        startNode,
        released: a.name !== null && startNormalized !== undefined && !startNormalized.placeholder,
      });
    }
    const startNode = c.startId === null ? -1 : (indexById.get(c.startId) ?? -1);
    return {
      index: classIndex,
      name: c.name,
      baseAttributes: c.baseAttributes,
      startNode,
      ascendancies: own,
    };
  });
  for (const node of tree.nodes) {
    if (node.ascendancyId !== null && !ascendancyIndex.has(node.ascendancyId)) {
      const index = ascendancies.length;
      ascendancyIndex.set(node.ascendancyId, index);
      ascendancies.push({
        index,
        id: node.ascendancyId,
        name: null,
        classIndex: -1,
        startNode: -1,
        released: false,
      });
    }
  }

  const nodes: GraphNode[] = tree.nodes.map((node, index) => ({
    index,
    id: node.id,
    name: node.name,
    stats: node.stats,
    kind: node.kind,
    attribute: node.attribute,
    ascendancyStart: node.ascendancyStart,
    multipleChoiceParent: node.multipleChoiceParent,
    multipleChoiceOption: node.multipleChoiceOption,
    optionParent: node.optionParentId === null ? -1 : (indexById.get(node.optionParentId) ?? -1),
    free: node.free,
    grantedPassivePoints: node.grantedPassivePoints,
    unlock: node.unlockIds.flatMap((id) => {
      const i = indexById.get(id);
      return i === undefined ? [] : [i];
    }),
    ascendancyId: node.ascendancyId,
    ascendancy: node.ascendancyId === null ? -1 : (ascendancyIndex.get(node.ascendancyId) ?? -1),
    group: node.group,
    orbit: node.orbit,
    orbitIndex: node.orbitIndex,
    x: node.x,
    y: node.y,
    icon: node.icon,
    // TODO(rule): PoB2 lets a path end on a mastery node (PassiveSpec.lua `GetAllocationPath`, it only
    // refuses to continue past one). In export 0.5.5 masteries have no stats, and all 368 of them are
    // connected: 644 connections, 631 to notables and 13 to plain passives, none to another mastery;
    // 365 have an icon and 21 carry an unlock constraint. Because connections do touch them they are
    // neither drawn nor walkable for now (measured in real.test.ts). Revisit with the mastery effects.
    walkable: !node.placeholder && node.kind !== "mastery",
  }));

  const edges: GraphEdge[] = [];
  const degree = new Uint32Array(n);
  for (const e of tree.edges) {
    const from = indexById.get(e.from);
    const to = indexById.get(e.to);
    if (from === undefined || to === undefined) continue;
    const edge: { -readonly [K in keyof GraphEdge]: GraphEdge[K] } = { from, to };
    if (e.orbit !== undefined) edge.orbit = e.orbit;
    if (e.orbitX !== undefined) edge.orbitX = e.orbitX;
    if (e.orbitY !== undefined) edge.orbitY = e.orbitY;
    edges.push(edge);
    degree[from] = (degree[from] ?? 0) + 1;
    degree[to] = (degree[to] ?? 0) + 1;
  }
  const adjStart = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) adjStart[i + 1] = (adjStart[i] ?? 0) + (degree[i] ?? 0);
  const fill = adjStart.slice(0, n);
  const adjTo = new Uint32Array(adjStart[n] ?? 0);
  for (const e of edges) {
    adjTo[fill[e.from] as number] = e.to;
    fill[e.from] = (fill[e.from] as number) + 1;
    adjTo[fill[e.to] as number] = e.from;
    fill[e.to] = (fill[e.to] as number) + 1;
  }

  const enterable = new Uint8Array(n);
  nodes.forEach((node, i) => {
    enterable[i] = node.walkable && node.kind !== "classStart" && !node.ascendancyStart ? 1 : 0;
  });

  return {
    count: n,
    nodes,
    indexById,
    adjStart,
    adjTo,
    edges,
    classes,
    ascendancies,
    bounds: tree.bounds,
    enterable,
  };
}

/** Calls `visit` for each neighbour of node `i`. */
export function forEachNeighbour(graph: TreeGraph, i: number, visit: (neighbour: number) => void): void {
  const end = graph.adjStart[i + 1] as number;
  for (let k = graph.adjStart[i] as number; k < end; k++) visit(graph.adjTo[k] as number);
}

/**
 * Whether a path may step from `from` to `to`: the target must be enterable and both nodes must
 * belong to the same region (main tree or the same ascendancy). The border between the main
 * tree and an ascendancy is never crossed; an ascendancy is reached through its own start node.
 */
export function canStep(graph: TreeGraph, from: number, to: number): boolean {
  return graph.enterable[to] === 1 && graph.nodes[from]?.ascendancy === graph.nodes[to]?.ascendancy;
}
