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
 *
 * Export 1.0.0 has no top-level `edges` and no `edges[]` per node. Each node's `out` lists its connections
 * and `connections[]` ({ to, orbit, orbitX, orbitY }) the geometry of some of them; the reader builds
 * `edges` from both (`edgesFromNodes`). On export 0.5.5 the same rule gives exactly its 6,076 edges.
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
  /** Absent from export 1.0.0. */
  edges?: number[];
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
  /** What the reader ignored or replaced, one line each naming the path (at most 20). Absent in data stored before. */
  warnings?: string[];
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

/** Most notes kept in a loaded tree. */
export const MAX_FORMAT_NOTES = 20;

/**
 * Collects what the reader ignored or replaced. Notes of the same kind (same scope and wording) become one
 * line: the first path and how many more there were.
 */
class Notes {
  private readonly groups = new Map<string, { first: string; text: string; more: number }>();

  add(path: string, text: string, scope = path.replace(/\d+/g, "*")): void {
    const key = `${scope}|${text}`;
    const g = this.groups.get(key);
    if (g) g.more++;
    else this.groups.set(key, { first: path, text, more: 0 });
  }

  list(): string[] {
    const lines = [...this.groups.values()].map((g) =>
      g.more > 0 ? `${g.first}: ${g.text} (and ${g.more} more like it)` : `${g.first}: ${g.text}`,
    );
    if (lines.length <= MAX_FORMAT_NOTES) return lines;
    return [
      ...lines.slice(0, MAX_FORMAT_NOTES - 1),
      `${lines.length - MAX_FORMAT_NOTES + 1} more notes not listed`,
    ];
  }
}

// Fields the reader knows. Those without a type above are in the export and not used by the app; any other
// field is ignored and noted, so a new field on the day of a new export is visible.
const KNOWN_ROOT = [
  "tree",
  "classes",
  "groups",
  "nodes",
  "edges",
  "jewelSlots",
  "min_x",
  "min_y",
  "max_x",
  "max_y",
];
const IGNORED_ROOT = ["skillOverrides"];
const KNOWN_CLASS = [
  "name",
  "base_str",
  "base_dex",
  "base_int",
  "ascendancies",
  "image",
  "image_offset_x",
  "image_offset_y",
  "overridePairs",
];
const KNOWN_ASCENDANCY = [
  "id",
  "name",
  "image",
  "offsetX",
  "offsetY",
  "flavourText",
  "flavourTextColour",
  "flavourTextSize",
  "flavourTextRect",
  "overridePairs",
];
const KNOWN_GROUP = ["x", "y", "orbits", "nodes"];
const KNOWN_EDGE = ["from", "to", "orbit", "orbitX", "orbitY"];
const FLAGS = [
  "isNotable",
  "isKeystone",
  "isJewelSocket",
  "isMastery",
  "isAscendancyStart",
  "isMultipleChoice",
  "isMultipleChoiceOption",
  "isGenericAttribute",
  "isFree",
  "hideConnection",
];
const KNOWN_NODE = [
  ...FLAGS,
  "id",
  "skill",
  "name",
  "icon",
  "stats",
  "group",
  "orbit",
  "orbitIndex",
  "x",
  "y",
  "out",
  "in",
  "edges",
  "connections",
  "grantedPassivePoints",
  "multipleChoiceParent",
  "unlockConstraint",
  "ascendancyId",
  "classStartIndex",
  // in the export, not used by the app
  "keystonesInRadius",
  "isMultipleChoiceVariant",
  "variantEffects",
  "flavourText",
  "recipe",
  "activeEffectImage",
  "grantedStrength",
  "grantedDexterity",
  "grantedIntelligence",
  "grantedSkill",
  "isBlighted",
  "weaponPassivePointsGranted",
  "passivePointsGranted",
];

function unknownFields(
  o: Record<string, unknown>,
  known: string[],
  path: string,
  notes: Notes,
  scope: string,
): void {
  for (const key of Object.keys(o)) {
    if (!known.includes(key))
      notes.add(
        path === "" ? key : `${path}.${key}`,
        "unknown field, ignored",
        scope === "" ? key : `${scope}.${key}`,
      );
  }
}

/** An id: a number, or a string of digits (noted). Anything else is an error. */
function idNumber(v: unknown, path: string, notes: Notes): number {
  if (typeof v === "string" && /^-?\d+$/.test(v)) {
    notes.add(path, "is a string of digits where a number is expected, read as a number");
    return Number(v);
  }
  return num(v, path);
}

/**
 * The edges of an export without top-level `edges` (1.0.0): one per entry of a node's `out`, in the order of
 * `nodes`, with orbit and centre from the node's `connections` entry for the same target.
 */
function edgesFromNodes(nodes: Record<string, unknown>): Record<string, unknown>[] {
  const asId = (v: unknown): unknown => (typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : v);
  const edges: Record<string, unknown>[] = [];
  for (const [id, n] of Object.entries(nodes)) {
    if (!isObject(n) || !Array.isArray(n.out)) continue;
    const arcs = new Map<string, Record<string, unknown>>();
    if (Array.isArray(n.connections)) {
      for (const c of n.connections) if (isObject(c) && c.to !== undefined) arcs.set(String(c.to), c);
    }
    for (const to of n.out) {
      const edge: Record<string, unknown> = { from: id === "root" ? "root" : asId(id), to: asId(to) };
      const arc = arcs.get(String(to));
      for (const key of ["orbit", "orbitX", "orbitY"]) if (arc?.[key] !== undefined) edge[key] = arc[key];
      edges.push(edge);
    }
  }
  return edges;
}

/** Checks that `raw` has the shape of the export and returns it typed. Throws TreeFormatError. */
export function parseTreeExport(raw: unknown): TreeExport {
  const notes = new Notes();
  const root = object(raw, "(root)");
  str(root.tree, "tree");
  for (const key of ["min_x", "min_y", "max_x", "max_y"]) num(root[key], key);
  unknownFields(root, [...KNOWN_ROOT, ...IGNORED_ROOT], "", notes, "");

  const classes = array(root.classes, "classes");
  if (classes.length === 0) throw new TreeFormatError("classes", "has no classes");
  classes.forEach((c, i) => {
    const p = `classes[${i}]`;
    const cls = object(c, p);
    str(cls.name, `${p}.name`);
    for (const key of ["base_str", "base_dex", "base_int"]) {
      if (cls[key] !== undefined) num(cls[key], `${p}.${key}`);
    }
    unknownFields(cls, KNOWN_CLASS, p, notes, "classes[*]");
    if (cls.ascendancies === undefined) {
      notes.add(`${p}.ascendancies`, "is missing, read as none");
      cls.ascendancies = [];
    }
    array(cls.ascendancies, `${p}.ascendancies`).forEach((a, j) => {
      const ap = `${p}.ascendancies[${j}]`;
      const asc = object(a, ap);
      str(asc.id, `${ap}.id`);
      if (asc.name === undefined || (asc.name !== null && typeof asc.name !== "string")) {
        notes.add(`${ap}.name`, "is missing or not a string, read as an unreleased ascendancy");
        asc.name = null;
      }
      unknownFields(asc, KNOWN_ASCENDANCY, ap, notes, "classes[*].ascendancies[*]");
    });
  });

  const groups = object(root.groups, "groups");
  for (const [id, g] of Object.entries(groups)) {
    // Nothing in the app reads groups; only their unknown fields (a new kind of group) are worth a note.
    unknownFields(object(g, `groups.${id}`), KNOWN_GROUP, `groups.${id}`, notes, "groups.*");
  }

  const nodes = object(root.nodes, "nodes");
  const derived = root.edges === undefined;
  if (derived) root.edges = edgesFromNodes(nodes);
  const edges = array(root.edges, "edges");
  if (Object.keys(nodes).every((k) => k === "root")) throw new TreeFormatError("nodes", "has no nodes");
  edges.forEach((e, i) => {
    const p = `edges[${i}]`;
    const edge = object(e, p);
    if (edge.from !== "root") edge.from = idNumber(edge.from, `${p}.from`, notes);
    edge.to = idNumber(edge.to, `${p}.to`, notes);
    for (const end of [edge.from, edge.to]) {
      if (!(String(end) in nodes)) {
        throw new TreeFormatError(p, `refers to node ${String(end)}, which is not in "nodes"`);
      }
    }
    for (const key of ["orbit", "orbitX", "orbitY"]) {
      if (edge[key] !== undefined && !isNumber(edge[key])) {
        notes.add(`${p}.${key}`, "is not a number, ignored", `edges.${key}`);
        delete edge[key];
      }
    }
    unknownFields(edge, KNOWN_EDGE, p, notes, "edges[*]");
  });

  for (const [id, n] of Object.entries(nodes)) {
    const p = `nodes.${id}`;
    const isRoot = id === "root";
    const node = object(n, p);
    num(node.group, `${p}.group`);
    num(node.orbit, `${p}.orbit`);
    if (node.orbitIndex === undefined) {
      notes.add(`${p}.orbitIndex`, "is missing, read as 0");
      node.orbitIndex = 0;
    } else {
      num(node.orbitIndex, `${p}.orbitIndex`);
    }
    if (!isRoot) {
      num(node.x, `${p}.x`);
      num(node.y, `${p}.y`);
      if (typeof node.name !== "string") {
        notes.add(`${p}.name`, "is missing or not a string, the node counts as unnamed");
        node.name = "";
      }
      if (!Array.isArray(node.stats)) {
        notes.add(`${p}.stats`, "is missing or not a list, read as no stats");
        node.stats = [];
      } else if (node.stats.some((x) => typeof x !== "string")) {
        notes.add(`${p}.stats`, "has entries that are not text, those are dropped");
        node.stats = node.stats.filter((x) => typeof x === "string");
      }
      if (typeof node.icon !== "string") {
        notes.add(`${p}.icon`, "is missing or not a string, the node has no icon");
        node.icon = "";
      }
    }
    unknownFields(node, KNOWN_NODE, p, notes, "nodes.*");
    for (const flag of FLAGS) {
      if (node[flag] !== undefined && typeof node[flag] !== "boolean") {
        notes.add(`${p}.${flag}`, "is not true or false, read as false (a plain node)", `nodes.*.${flag}`);
        node[flag] = false;
      }
    }
    for (const key of ["out", "in"] as const) {
      if (node[key] === undefined) {
        notes.add(`${p}.${key}`, "is missing, read as no connections");
        node[key] = [];
      }
      const list = array(node[key], `${p}.${key}`);
      list.forEach((target, i) => {
        if (typeof target === "number") {
          notes.add(
            `${p}.${key}[${i}]`,
            "is a number where a string is expected, read as a string",
            `nodes.*.${key}.number`,
          );
          list[i] = String(target);
        }
      });
      for (const target of strings(list, `${p}.${key}`)) {
        if (!(target in nodes)) {
          throw new TreeFormatError(`${p}.${key}`, `refers to node ${target}, which is not in "nodes"`);
        }
      }
    }
    if (node.grantedPassivePoints !== undefined && !isNumber(node.grantedPassivePoints)) {
      notes.add(`${p}.grantedPassivePoints`, "is not a number, ignored", "nodes.*.grantedPassivePoints");
      delete node.grantedPassivePoints;
    }
    if (node.ascendancyId !== undefined && typeof node.ascendancyId !== "string") {
      notes.add(`${p}.ascendancyId`, "is not a string, ignored", "nodes.*.ascendancyId");
      delete node.ascendancyId;
    }
    if (node.classStartIndex !== undefined) {
      const list = node.classStartIndex;
      if (!Array.isArray(list) || !list.every((x) => Number.isInteger(x))) {
        notes.add(`${p}.classStartIndex`, "is not a list of numbers, ignored", "nodes.*.classStartIndex");
        delete node.classStartIndex;
      }
    }
    if (node.multipleChoiceParent !== undefined) {
      try {
        node.multipleChoiceParent = idNumber(node.multipleChoiceParent, `${p}.multipleChoiceParent`, notes);
      } catch {
        notes.add(`${p}.multipleChoiceParent`, "is not a number, ignored", "nodes.*.multipleChoiceParent");
        delete node.multipleChoiceParent;
      }
      if (node.multipleChoiceParent !== undefined && !(String(node.multipleChoiceParent) in nodes)) {
        notes.add(
          `${p}.multipleChoiceParent`,
          `refers to node ${String(node.multipleChoiceParent)}, which is not in "nodes", ignored`,
          "nodes.*.multipleChoiceParent.missing",
        );
        delete node.multipleChoiceParent;
      }
    }
    if (node.unlockConstraint !== undefined) {
      const c = node.unlockConstraint;
      if (!isObject(c) || !Array.isArray(c.nodes)) {
        notes.add(
          `${p}.unlockConstraint`,
          "is not in the expected form, ignored",
          "nodes.*.unlockConstraint",
        );
        delete node.unlockConstraint;
      } else {
        c.nodes = c.nodes.flatMap((x, i) => {
          let id2: number;
          try {
            id2 = idNumber(x, `${p}.unlockConstraint.nodes[${i}]`, notes);
          } catch {
            notes.add(
              `${p}.unlockConstraint.nodes[${i}]`,
              "is not a number, ignored",
              "nodes.*.unlockConstraint.nodes",
            );
            return [];
          }
          if (!(String(id2) in nodes)) {
            notes.add(
              `${p}.unlockConstraint.nodes[${i}]`,
              `refers to node ${id2}, which is not in "nodes", ignored`,
              "nodes.*.unlockConstraint.missing",
            );
            return [];
          }
          return [id2];
        });
      }
    }
    if (node.edges === undefined && !derived) notes.add(`${p}.edges`, "is missing, read as no entries");
    for (const index of numbers(node.edges ?? [], `${p}.edges`)) {
      if (!Number.isInteger(index) || index < 0 || index >= edges.length) {
        throw new TreeFormatError(`${p}.edges`, `contains ${index}, which is not an index into "edges"`);
      }
    }
  }

  // In export 0.5.5, 12 of the 31 entries are not keys of "nodes" (sockets that are not in the tree), and the
  // app takes its sockets from the nodes, so the list is only checked for type.
  if (!Array.isArray(root.jewelSlots)) {
    notes.add("jewelSlots", "is missing or not a list, read as empty");
    root.jewelSlots = [];
  } else {
    root.jewelSlots = root.jewelSlots.map((x, i) => idNumber(x, `jewelSlots[${i}]`, notes));
  }

  root.warnings = notes.list();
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
