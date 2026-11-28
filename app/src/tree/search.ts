import type { TreeGraph } from "./model";
import { formatStat } from "./stat-text";

export interface SearchIndex {
  /** Lower-case, accent-free name per node. Empty for nodes that are not walkable. */
  readonly names: readonly string[];
  /** Lower-case, accent-free name and cleaned stats per node (the text the player sees). */
  readonly text: readonly string[];
}

export interface SearchResult {
  /** 1 for each matching node. */
  readonly mask: Uint8Array;
  readonly count: number;
  /** Matching nodes, those whose name matches first, otherwise in node order. */
  readonly hits: readonly number[];
}

/** Lower case and without accents. */
export function normaliseText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Stat texts carry markup such as `[EnergyShield|Energy Shield]`; the index holds the text as it
 * is shown, so that searching for "energy shield" finds it.
 */
export function createSearchIndex(graph: TreeGraph): SearchIndex {
  const names: string[] = [];
  const text: string[] = [];
  for (const node of graph.nodes) {
    if (!node.walkable) {
      names.push("");
      text.push("");
      continue;
    }
    names.push(normaliseText(node.name));
    text.push(normaliseText([node.name, ...node.stats.map(formatStat)].join("\n")));
  }
  return { names, text };
}

/** Every word of the query must appear in the name or the stats. An empty query matches nothing. */
export function searchNodes(index: SearchIndex, query: string): SearchResult {
  const mask = new Uint8Array(index.text.length);
  const words = normaliseText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { mask, count: 0, hits: [] };
  const byName: number[] = [];
  const byStat: number[] = [];
  index.text.forEach((text, i) => {
    if (text === "" || !words.every((w) => text.includes(w))) return;
    mask[i] = 1;
    const name = index.names[i] ?? "";
    (words.every((w) => name.includes(w)) ? byName : byStat).push(i);
  });
  return { mask, count: byName.length + byStat.length, hits: [...byName, ...byStat] };
}
