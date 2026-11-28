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
  ascendancyId?: string;
  classStartIndex?: number[];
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
