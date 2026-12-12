import type { GraphNode, TreeGraph } from "./model";

/** What one option of a node that changes with the class shows. */
export interface VariantText {
  readonly name: string;
  readonly stats: readonly string[];
}

/** Per node id: the options PoB2's tree holds, by class or ascendancy name. */
export type ClassVariants = ReadonlyMap<number, ReadonlyMap<string, VariantText>>;

/**
 * Reads the engine's answer (`classVariants` in api.lua). Anything that does not have the shape gives an empty map, so
 * that the export's own text is shown (the check is advisory, like the tree comparison).
 */
export function parseClassVariants(text: string): ClassVariants {
  const out = new Map<number, Map<string, VariantText>>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return out;
  }
  const nodes = (parsed as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nodes)) return out;
  for (const node of nodes) {
    const { id, options } = (node ?? {}) as { id?: unknown; options?: unknown };
    if (typeof id !== "number" || !Array.isArray(options)) continue;
    const byKey = new Map<string, VariantText>();
    for (const option of options) {
      const { key, name, stats } = (option ?? {}) as { key?: unknown; name?: unknown; stats?: unknown };
      if (typeof key !== "string" || typeof name !== "string" || !Array.isArray(stats)) continue;
      byKey.set(key, { name, stats: stats.filter((s): s is string => typeof s === "string") });
    }
    if (byKey.size > 0) out.set(id, byKey);
  }
  return out;
}

/**
 * The text of a node for a class, as PoB2's PassiveSpec chooses it: the option of the class, else the option of the
 * ascendancy, else null (the export's text stays).
 */
export function variantOf(
  variants: ClassVariants,
  nodeId: number,
  className: string,
  ascendancyName: string,
): VariantText | null {
  const options = variants.get(nodeId);
  if (!options) return null;
  return options.get(className) ?? (ascendancyName === "" ? null : (options.get(ascendancyName) ?? null));
}

/**
 * The same graph with the nodes that change with the class showing the class's option (name and stat lines). Everything
 * else, indices included, is shared with `graph`; when no node changes the graph itself comes back. For text only: the
 * tree on screen, the calculations and the saved builds keep using `graph`.
 */
export function withClassVariants(
  graph: TreeGraph,
  variants: ClassVariants,
  className: string,
  ascendancyName: string,
): TreeGraph {
  if (variants.size === 0) return graph;
  let changed = false;
  const nodes = graph.nodes.map((node): GraphNode => {
    const v = variantOf(variants, node.id, className, ascendancyName);
    if (
      !v ||
      (v.name === node.name &&
        v.stats.length === node.stats.length &&
        v.stats.every((s, i) => s === node.stats[i]))
    )
      return node;
    changed = true;
    return { ...node, name: v.name, stats: v.stats };
  });
  return changed ? { ...graph, nodes } : graph;
}
