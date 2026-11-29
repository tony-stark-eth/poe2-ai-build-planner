/**
 * The node values a search starts from (its prior): what each node would add to a figure when taken alone, as PoB2's
 * `nodePower` calculates it. A value belongs to the tree it was calculated for (`treeKeyOf`). When the tree changes the
 * old values stay usable as stale ones, until the same node has a fresh one. A different build drops everything. The
 * cache is bounded and can be kept between sessions (`snapshot`, `restore`).
 */
import type { Attribute, Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";

/** The figures the three goals need. */
export type PriorStat = "CombinedDPS" | "TotalDPS" | "TotalEHP";

export interface PriorValue {
  /** What taking the node alone adds. */
  value: number;
  /** The figure of the tree the value was calculated for. */
  base: number | null;
  tree: string;
}

/** The power of one attribute node, by choice. */
export interface AttributePower {
  powers: Record<Attribute, number | null>;
  base: number | null;
  tree: string;
}

/** A node value and whether it belongs to the tree asked about. */
export interface Lookup {
  /** The value as a share of the figure of its own tree; 0 when that figure is missing or zero. */
  relative: number;
  fresh: boolean;
}

export interface PriorSnapshot {
  build: string;
  values: Partial<Record<PriorStat, [number, number, number | null, string][]>>;
  bases: Partial<Record<PriorStat, { base: number | null; tree: string }>>;
  attributes: Partial<Record<PriorStat, AttributePower>>;
}

/** Most values kept (a value per node and figure; about 1,000 nodes and two figures make 2,000). */
export const DEFAULT_PRIOR_LIMIT = 6000;

const STATS: readonly PriorStat[] = ["CombinedDPS", "TotalDPS", "TotalEHP"];

export class PriorCache {
  private build = "";
  private readonly values = new Map<PriorStat, Map<number, PriorValue>>();
  private readonly bases = new Map<PriorStat, { base: number | null; tree: string }>();
  private readonly attributes = new Map<PriorStat, AttributePower>();
  /** Nodes the engine gave no power for (no mods, granted, unavailable), per figure and for one tree; asking again is pointless. */
  private readonly noPower = new Map<PriorStat, { tree: string; nodes: Set<number> }>();

  constructor(private readonly limit: number = DEFAULT_PRIOR_LIMIT) {}

  /** The build the values are for (class, ascendancy, main skill, data versions). Another build drops every value. */
  useBuild(id: string): void {
    if (id === this.build) return;
    this.build = id;
    this.values.clear();
    this.bases.clear();
    this.attributes.clear();
    this.noPower.clear();
  }

  get buildId(): string {
    return this.build;
  }

  /** Number of values held. */
  get size(): number {
    let n = 0;
    for (const m of this.values.values()) n += m.size;
    return n;
  }

  /** Stores the values `nodePower` gave for `tree`; `attributes` is the power of one attribute node, when it was asked. */
  put(
    tree: string,
    stat: PriorStat,
    base: number | null,
    power: ReadonlyMap<number, number>,
    attributes: Record<Attribute, number | null> | null = null,
    asked: readonly number[] = [],
  ): void {
    const held = this.values.get(stat) ?? new Map<number, PriorValue>();
    this.values.set(stat, held);
    for (const [node, value] of power) {
      held.delete(node);
      held.set(node, { value, base, tree });
    }
    this.bases.set(stat, { base, tree });
    let none = this.noPower.get(stat);
    if (!none || none.tree !== tree) {
      none = { tree, nodes: new Set() };
      this.noPower.set(stat, none);
    }
    for (const node of asked) if (!power.has(node)) none.nodes.add(node);
    for (const node of power.keys()) none.nodes.delete(node);
    if (attributes) this.attributes.set(stat, { powers: attributes, base, tree });
    this.trim(tree);
  }

  /** The value of a node for `stat`: fresh when it is for `tree`, stale when for another; undefined when there is none. */
  lookup(stat: PriorStat, node: number, tree: string): Lookup | undefined {
    const v = this.values.get(stat)?.get(node);
    if (!v) return undefined;
    return { relative: v.base === null || v.base === 0 ? 0 : v.value / v.base, fresh: v.tree === tree };
  }

  /** True when the engine was asked for the node's power for this tree and gave none. */
  noPowerFor(stat: PriorStat, node: number, tree: string): boolean {
    const none = this.noPower.get(stat);
    return none?.tree === tree && none.nodes.has(node);
  }

  /** True when there is nothing more to ask for the node: a fresh value, or the engine's answer that there is none. */
  settled(stat: PriorStat, node: number, tree: string): boolean {
    return this.lookup(stat, node, tree)?.fresh === true || this.noPowerFor(stat, node, tree);
  }

  /** The figure of the tree the values were calculated for, fresh or stale. */
  base(stat: PriorStat, tree: string): { base: number | null; fresh: boolean } | undefined {
    const b = this.bases.get(stat);
    return b && { base: b.base, fresh: b.tree === tree };
  }

  /** The power of an attribute node, fresh or stale. */
  attributePower(stat: PriorStat): AttributePower | undefined {
    return this.attributes.get(stat);
  }

  /** How many of `nodes` have a fresh, a stale or no value for every figure of `stats`. */
  coverage(
    tree: string,
    stats: readonly PriorStat[],
    nodes: readonly number[],
  ): { fresh: number; stale: number; missing: number } {
    const out = { fresh: 0, stale: 0, missing: 0 };
    for (const node of nodes) {
      let all = true;
      let fresh = true;
      for (const stat of stats) {
        if (this.noPowerFor(stat, node, tree)) continue;
        const l = this.lookup(stat, node, tree);
        if (!l) all = false;
        else if (!l.fresh) fresh = false;
      }
      if (!all) out.missing++;
      else if (fresh) out.fresh++;
      else out.stale++;
    }
    return out;
  }

  /** Drops the oldest values (stale ones first) until the cache is within its limit. */
  private trim(tree: string): void {
    let over = this.size - this.limit;
    if (over <= 0) return;
    for (const pass of ["stale", "any"] as const) {
      for (const m of this.values.values()) {
        for (const [node, v] of m) {
          if (over <= 0) return;
          if (pass === "stale" && v.tree === tree) continue;
          m.delete(node);
          over--;
        }
      }
    }
  }

  snapshot(): PriorSnapshot {
    const values: PriorSnapshot["values"] = {};
    const bases: PriorSnapshot["bases"] = {};
    const attributes: PriorSnapshot["attributes"] = {};
    for (const stat of STATS) {
      const m = this.values.get(stat);
      if (m) values[stat] = [...m].map(([node, v]) => [node, v.value, v.base, v.tree]);
      const b = this.bases.get(stat);
      if (b) bases[stat] = b;
      const a = this.attributes.get(stat);
      if (a) attributes[stat] = a;
    }
    return { build: this.build, values, bases, attributes };
  }

  /** Replaces the content with a snapshot made by `snapshot`; ignores anything that is not one. */
  restore(snapshot: unknown): void {
    const s = snapshot as Partial<PriorSnapshot> | null | undefined;
    if (!s || typeof s.build !== "string" || typeof s.values !== "object" || s.values === null) return;
    this.values.clear();
    this.bases.clear();
    this.attributes.clear();
    this.build = s.build;
    for (const stat of STATS) {
      const rows = s.values[stat];
      if (Array.isArray(rows)) {
        const m = new Map<number, PriorValue>();
        for (const row of rows) {
          if (
            Array.isArray(row) &&
            typeof row[0] === "number" &&
            typeof row[1] === "number" &&
            typeof row[3] === "string"
          )
            m.set(row[0], { value: row[1], base: typeof row[2] === "number" ? row[2] : null, tree: row[3] });
        }
        this.values.set(stat, m);
      }
      const b = s.bases?.[stat];
      if (b && typeof b.tree === "string") this.bases.set(stat, b);
      const a = s.attributes?.[stat];
      if (a && typeof a.tree === "string") this.attributes.set(stat, a);
    }
  }
}

/** A short hash of the tree on screen and what the figures depend on besides it (`context`: main skill, data versions). */
export function treeKeyOf(state: BuildState, context: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9747b28c;
  const feed = (n: number): void => {
    h1 = Math.imul(h1 ^ n, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (n + 0x9e3779b9), 0x85ebca6b) >>> 0;
  };
  for (const c of context) feed(c.charCodeAt(0));
  feed(state.classIndex);
  feed(state.ascendancyIndex + 1);
  for (const i of [...state.allocated].sort((a, b) => a - b)) feed(i);
  feed(-1);
  for (const [i, a] of [...state.attributes].sort((x, y) => x[0] - y[0])) {
    feed(i);
    feed(a.charCodeAt(0));
  }
  return `${h1.toString(36)}${h2.toString(36)}`;
}

/** The figure a goal reads for damage: CombinedDPS unless the build has none. */
export const damageStatOf = (stats: Pick<Stats, "CombinedDPS">): "CombinedDPS" | "TotalDPS" =>
  stats.CombinedDPS ? "CombinedDPS" : "TotalDPS";
