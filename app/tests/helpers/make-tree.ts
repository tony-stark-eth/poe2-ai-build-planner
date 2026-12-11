import type { TreeExport, TreeNode } from "../../src/data/tree-format";

/** Compact description of an invented tree for tests. Names are made up. */
export interface NodeSpec {
  id: number;
  name?: string;
  kind?: "small" | "notable" | "keystone" | "socket" | "mastery";
  /** Class start of these class indices. */
  start?: number[];
  asc?: string;
  ascStart?: boolean;
  free?: boolean;
  attribute?: boolean;
  choiceParent?: boolean;
  /** Id of the parent when this is an option. */
  optionOf?: number;
  grants?: number;
  unlock?: number[];
  stats?: string[];
}

export interface TreeSpec {
  classes?: {
    name: string;
    ascendancies?: { id: string; name: string | null }[];
    /** Base strength, dexterity and intelligence. */
    base?: [number, number, number];
  }[];
  nodes: NodeSpec[];
  /** Pairs of node ids. */
  edges: [number, number][];
}

export function makeTree(spec: TreeSpec): TreeExport {
  const nodes: Record<string, TreeNode> = {
    root: { group: 0, orbit: 0, orbitIndex: 0, out: [], in: [], edges: [] },
  };
  for (const n of spec.nodes) {
    const node: TreeNode = {
      id: `n${n.id}`,
      skill: n.id,
      name: n.name ?? `Node ${n.id}`,
      stats: n.stats ?? [],
      icon: "",
      group: 1,
      orbit: 0,
      orbitIndex: 0,
      x: n.id * 10,
      y: 0,
      out: [],
      in: [],
      edges: [],
    };
    if (n.kind === "notable") node.isNotable = true;
    if (n.kind === "keystone") node.isKeystone = true;
    if (n.kind === "socket") node.isJewelSocket = true;
    if (n.kind === "mastery") node.isMastery = true;
    if (n.start) node.classStartIndex = n.start;
    if (n.asc) node.ascendancyId = n.asc;
    if (n.ascStart) node.isAscendancyStart = true;
    if (n.free) node.isFree = true;
    if (n.attribute) node.isGenericAttribute = true;
    if (n.choiceParent) node.isMultipleChoice = true;
    if (n.optionOf !== undefined) {
      node.isMultipleChoiceOption = true;
      node.multipleChoiceParent = n.optionOf;
    }
    if (n.grants) node.grantedPassivePoints = n.grants;
    if (n.unlock) node.unlockConstraint = { nodes: n.unlock };
    nodes[String(n.id)] = node;
  }
  const edges = spec.edges.map(([from, to], i) => {
    (nodes[String(from)] as TreeNode).out.push(String(to));
    (nodes[String(to)] as TreeNode).in.push(String(from));
    (nodes[String(from)] as TreeNode).edges?.push(i);
    (nodes[String(to)] as TreeNode).edges?.push(i);
    return { from, to };
  });
  return {
    tree: "Invented",
    classes: (spec.classes ?? [{ name: "Tester" }]).map((c) => ({
      name: c.name,
      ...(c.base ? { base_str: c.base[0], base_dex: c.base[1], base_int: c.base[2] } : {}),
      ascendancies: c.ascendancies ?? [],
    })),
    groups: {},
    nodes,
    edges,
    jewelSlots: [],
    min_x: 0,
    min_y: 0,
    max_x: 1000,
    max_y: 0,
  } as TreeExport;
}

/** Small deterministic random numbers (mulberry32). */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
