/**
 * Every assumption about the format of the skill tree export `data.json` lives in this file.
 *
 * Shape (export 0.5.5):
 * - `classes[]`: { name, base_str, base_dex, base_int, ascendancies: [{ id, name (null if unreleased), ... }] }
 * - `groups`: object keyed by group id: { x, y, orbits: number[], nodes: string[] }
 * - `nodes`: object keyed by node id (a string; the special key "root" has no name and no position).
 *   Fields: group, orbit, orbitIndex, x, y, out[], in[], edges[] (indices into the top-level `edges`),
 *   id, skill, name, icon, stats[]. Flags: isNotable, isKeystone, isJewelSocket, isMastery,
 *   isAscendancyStart, isMultipleChoice, isMultipleChoiceOption. `ascendancyId` marks ascendancy
 *   nodes. `classStartIndex` (array of class indices) marks the start node of a class.
 * - `edges[]`: { from, to } plus optional { orbit, orbitX, orbitY } for arcs. `from` is a number or "root".
 * - `jewelSlots[]`: ids (numbers) of jewel sockets. Not all are keys of `nodes`; the sockets in the tree
 *   are the nodes with `isJewelSocket`.
 * - `min_x`, `min_y`, `max_x`, `max_y`: bounds of the tree in tree coordinates.
 */

export interface TreeAscendancy {
  id: string;
  /** null for ascendancies that exist in the data but are not released yet. */
  name: string | null;
}

export interface TreeClass {
  name: string;
  /** Base attributes of the class (all three present in export 0.5.5; the fixtures may omit them). */
  base_str?: number;
  base_dex?: number;
  base_int?: number;
  ascendancies: TreeAscendancy[];
}

export interface TreeGroup {
  x: number;
  y: number;
  orbits: number[];
  nodes: string[];
}

export interface TreeNode {
  id?: string;
  skill?: number;
  name?: string;
  icon?: string;
  stats?: string[];
  group: number;
  orbit: number;
  orbitIndex: number;
  x?: number;
  y?: number;
  out: string[];
  in: string[];
  edges: number[];
  isNotable?: boolean;
  isKeystone?: boolean;
  isJewelSocket?: boolean;
  isMastery?: boolean;
  isAscendancyStart?: boolean;
  isMultipleChoice?: boolean;
  isMultipleChoiceOption?: boolean;
  /** Attribute node: the player picks strength, dexterity or intelligence. */
  isGenericAttribute?: boolean;
  /** Does not cost a point (3 ascendancy notables in 0.5.5). */
  isFree?: boolean;
  /** Extra passive points the node gives (Druid1 "Passive Point" nodes). */
  grantedPassivePoints?: number;
  /** On a multiple-choice option: the node id (number) of the parent. */
  multipleChoiceParent?: number;
  /** The node can only be taken while these nodes (ids) are allocated. */
  unlockConstraint?: { nodes: number[]; ascendancy?: string };
  ascendancyId?: string;
  classStartIndex?: number[];
  /** The connections of this node are not drawn (12 Smith of Kitava options in 0.5.5). */
  hideConnection?: boolean;
}

export interface TreeEdge {
  from: number | "root";
  to: number;
  orbit?: number;
  orbitX?: number;
  orbitY?: number;
}

export interface TreeExport {
  tree: string;
  classes: TreeClass[];
  groups: Record<string, TreeGroup>;
  nodes: Record<string, TreeNode>;
  edges: TreeEdge[];
  jewelSlots: number[];
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

/** Thrown for any deviation from the expected format; the message names the offending field. */
export class TreeFormatError extends Error {
  constructor(
    readonly path: string,
    readonly problem: string,
  ) {
    super(`Skill tree data is not in the expected format: field "${path}" ${problem}.`);
    this.name = "TreeFormatError";
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function object(v: unknown, path: string): Record<string, unknown> {
  if (v === undefined) throw new TreeFormatError(path, "is missing");
  if (!isObject(v)) throw new TreeFormatError(path, "must be an object");
  return v;
}

function array(v: unknown, path: string): unknown[] {
  if (v === undefined) throw new TreeFormatError(path, "is missing");
  if (!Array.isArray(v)) throw new TreeFormatError(path, "must be an array");
  return v;
}

function num(v: unknown, path: string): number {
  if (v === undefined) throw new TreeFormatError(path, "is missing");
  if (!isNumber(v)) throw new TreeFormatError(path, "must be a number");
  return v;
}

function str(v: unknown, path: string): string {
  if (v === undefined) throw new TreeFormatError(path, "is missing");
  if (typeof v !== "string") throw new TreeFormatError(path, "must be a string");
  return v;
}

function numbers(v: unknown, path: string): number[] {
  const a = array(v, path);
  a.forEach((x, i) => {
    num(x, `${path}[${i}]`);
  });
  return a as number[];
}

function strings(v: unknown, path: string): string[] {
  const a = array(v, path);
  a.forEach((x, i) => {
    str(x, `${path}[${i}]`);
  });
  return a as string[];
}

/** Checks that `raw` has the shape of the export and returns it typed. Throws TreeFormatError. */
export function parseTreeExport(raw: unknown): TreeExport {
  const root = object(raw, "(root)");
  str(root.tree, "tree");
  for (const key of ["min_x", "min_y", "max_x", "max_y"]) num(root[key], key);

  const classes = array(root.classes, "classes");
  classes.forEach((c, i) => {
    const cls = object(c, `classes[${i}]`);
    str(cls.name, `classes[${i}].name`);
    for (const key of ["base_str", "base_dex", "base_int"]) {
      if (cls[key] !== undefined) num(cls[key], `classes[${i}].${key}`);
    }
    array(cls.ascendancies, `classes[${i}].ascendancies`).forEach((a, j) => {
      const asc = object(a, `classes[${i}].ascendancies[${j}]`);
      str(asc.id, `classes[${i}].ascendancies[${j}].id`);
      if (asc.name !== null) str(asc.name, `classes[${i}].ascendancies[${j}].name`);
    });
  });

  const groups = object(root.groups, "groups");
  for (const [id, g] of Object.entries(groups)) {
    const group = object(g, `groups.${id}`);
    num(group.x, `groups.${id}.x`);
    num(group.y, `groups.${id}.y`);
    numbers(group.orbits, `groups.${id}.orbits`);
    strings(group.nodes, `groups.${id}.nodes`);
  }

  const edges = array(root.edges, "edges");
  const nodes = object(root.nodes, "nodes");
  edges.forEach((e, i) => {
    const edge = object(e, `edges[${i}]`);
    if (edge.from !== "root") num(edge.from, `edges[${i}].from`);
    num(edge.to, `edges[${i}].to`);
    for (const end of [edge.from, edge.to]) {
      if (!(String(end) in nodes)) {
        throw new TreeFormatError(`edges[${i}]`, `refers to node ${String(end)}, which is not in "nodes"`);
      }
    }
  });

  for (const [id, n] of Object.entries(nodes)) {
    const p = `nodes.${id}`;
    const node = object(n, p);
    num(node.group, `${p}.group`);
    num(node.orbit, `${p}.orbit`);
    num(node.orbitIndex, `${p}.orbitIndex`);
    if (id !== "root") {
      num(node.x, `${p}.x`);
      num(node.y, `${p}.y`);
      str(node.name, `${p}.name`);
    }
    for (const key of ["out", "in"] as const) {
      for (const target of strings(node[key], `${p}.${key}`)) {
        if (!(target in nodes)) {
          throw new TreeFormatError(`${p}.${key}`, `refers to node ${target}, which is not in "nodes"`);
        }
      }
    }
    if (node.grantedPassivePoints !== undefined) num(node.grantedPassivePoints, `${p}.grantedPassivePoints`);
    if (node.multipleChoiceParent !== undefined) num(node.multipleChoiceParent, `${p}.multipleChoiceParent`);
    if (node.unlockConstraint !== undefined) {
      numbers(object(node.unlockConstraint, `${p}.unlockConstraint`).nodes, `${p}.unlockConstraint.nodes`);
    }
    for (const index of numbers(node.edges, `${p}.edges`)) {
      if (!Number.isInteger(index) || index < 0 || index >= edges.length) {
        throw new TreeFormatError(`${p}.edges`, `contains ${index}, which is not an index into "edges"`);
      }
    }
  }

  // In export 0.5.5, 12 of the 31 entries are not keys of "nodes" (sockets that are not in the tree),
  // so they are only checked for type.
  numbers(root.jewelSlots, "jewelSlots");

  return raw as TreeExport;
}

export interface TreeCounts {
  nodes: number;
  edges: number;
  classes: number;
}

export function countTree(data: TreeExport): TreeCounts {
  return {
    nodes: Object.keys(data.nodes).length,
    edges: data.edges.length,
    classes: data.classes.length,
  };
}

// ---------------------------------------------------------------------------------------------
// Normalised view of the export. Everything outside this file works on these types.
// ---------------------------------------------------------------------------------------------

export type NodeKind = "classStart" | "small" | "notable" | "keystone" | "jewelSocket" | "mastery";

export interface NormalizedNode {
  /** Skill id from the export (the key of `nodes`). */
  id: number;
  name: string;
  /** Unnamed nodes are placeholders (unreleased ascendancies): not drawn, not walkable. */
  placeholder: boolean;
  stats: string[];
  kind: NodeKind;
  attribute: boolean;
  ascendancyStart: boolean;
  multipleChoiceParent: boolean;
  multipleChoiceOption: boolean;
  /** Id of the parent of a multiple-choice option, otherwise null. */
  optionParentId: number | null;
  free: boolean;
  grantedPassivePoints: number;
  /** Ids of nodes that must be allocated before this one can be taken. */
  unlockIds: number[];
  ascendancyId: string | null;
  group: number;
  orbit: number;
  orbitIndex: number;
  x: number;
  y: number;
  icon: string;
}

export interface NormalizedEdge {
  from: number;
  to: number;
  orbit?: number;
  orbitX?: number;
  orbitY?: number;
}

export interface NormalizedAscendancy {
  id: string;
  /** null for ascendancies in the data that are not released. */
  name: string | null;
  startId: number | null;
}

export interface BaseAttributes {
  strength: number;
  dexterity: number;
  intelligence: number;
}

export interface NormalizedClass {
  name: string;
  /** Null when the export carries no base attributes for the class. */
  baseAttributes: BaseAttributes | null;
  startId: number | null;
  ascendancies: NormalizedAscendancy[];
}

export interface NormalizedTree {
  /** Sorted by id. Does not contain the special node "root". */
  nodes: NormalizedNode[];
  /** Undirected, each pair once, never touching "root". */
  edges: NormalizedEdge[];
  classes: NormalizedClass[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

function kindOf(node: TreeNode): NodeKind {
  if (node.classStartIndex !== undefined) return "classStart";
  if (node.isKeystone) return "keystone";
  if (node.isJewelSocket) return "jewelSocket";
  if (node.isMastery) return "mastery";
  if (node.isNotable) return "notable";
  return "small";
}

/** The stat line of a node that lets other nodes be allocated without a connection to the tree (Entwined Realities). */
export const LOOSE_ALLOCATION_STAT = /can be allocated without being connected/i;

/**
 * Turns the raw export into the form the rest of the app uses. The export lists most
 * connections in `out` and `in` and a few arcs in `edges`; both are merged into one set of
 * undirected pairs, with arc data taken from `edges`.
 */
export function normalizeTree(data: TreeExport): NormalizedTree {
  const nodes: NormalizedNode[] = [];
  for (const [key, n] of Object.entries(data.nodes)) {
    if (key === "root") continue;
    const name = n.name ?? "";
    nodes.push({
      id: Number(key),
      name,
      placeholder: name === "",
      stats: n.stats ?? [],
      kind: kindOf(n),
      attribute: n.isGenericAttribute === true,
      ascendancyStart: n.isAscendancyStart === true,
      multipleChoiceParent: n.isMultipleChoice === true,
      multipleChoiceOption: n.isMultipleChoiceOption === true,
      optionParentId: n.isMultipleChoiceOption === true ? (n.multipleChoiceParent ?? null) : null,
      free: n.isFree === true,
      grantedPassivePoints: n.grantedPassivePoints ?? 0,
      unlockIds: n.unlockConstraint?.nodes ?? [],
      ascendancyId: n.ascendancyId ?? null,
      group: n.group,
      orbit: n.orbit,
      orbitIndex: n.orbitIndex,
      x: n.x ?? 0,
      y: n.y ?? 0,
      icon: n.icon ?? "",
    });
  }
  nodes.sort((a, b) => a.id - b.id);

  const edgeMap = new Map<string, NormalizedEdge>();
  const addEdge = (from: number, to: number, extra?: TreeEdge) => {
    if (from === to) return;
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    const key = `${a}:${b}`;
    const existing = edgeMap.get(key);
    if (existing && existing.orbit !== undefined) return;
    const edge: NormalizedEdge = { from, to };
    if (extra?.orbit !== undefined) edge.orbit = extra.orbit;
    if (extra?.orbitX !== undefined) edge.orbitX = extra.orbitX;
    if (extra?.orbitY !== undefined) edge.orbitY = extra.orbitY;
    edgeMap.set(key, edge);
  };
  for (const e of data.edges) {
    if (e.from !== "root") addEdge(e.from, e.to, e);
  }
  for (const [key, n] of Object.entries(data.nodes)) {
    if (key === "root") continue;
    for (const other of n.out) if (other !== "root") addEdge(Number(key), Number(other));
    for (const other of n.in) if (other !== "root") addEdge(Number(other), Number(key));
  }

  const classStart = new Map<number, number>();
  const ascendancyStart = new Map<string, number>();
  for (const [key, n] of Object.entries(data.nodes)) {
    if (key === "root") continue;
    for (const c of n.classStartIndex ?? []) classStart.set(c, Number(key));
    if (n.isAscendancyStart && n.ascendancyId !== undefined) ascendancyStart.set(n.ascendancyId, Number(key));
  }
  const classes: NormalizedClass[] = data.classes.map((c, i) => ({
    name: c.name,
    baseAttributes:
      c.base_str !== undefined && c.base_dex !== undefined && c.base_int !== undefined
        ? { strength: c.base_str, dexterity: c.base_dex, intelligence: c.base_int }
        : null,
    startId: classStart.get(i) ?? null,
    ascendancies: c.ascendancies.map((a) => ({
      id: a.id,
      name: a.name,
      startId: ascendancyStart.get(a.id) ?? null,
    })),
  }));

  return {
    nodes,
    edges: [...edgeMap.values()],
    classes,
    bounds: { minX: data.min_x, minY: data.min_y, maxX: data.max_x, maxY: data.max_y },
  };
}
