import type { TreeGraph } from "./model";

export interface SearchIndex {
  /** Lower-case, accent-free text per node: name and stats. Empty for nodes that are not walkable. */
  readonly text: readonly string[];
}

export interface SearchResult {
  /** 1 for each matching node. */
  readonly mask: Uint8Array;
  readonly count: number;
}

/** Lower case and without accents. */
export function normaliseText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function createSearchIndex(graph: TreeGraph): SearchIndex {
  return {
    text: graph.nodes.map((node) =>
      node.walkable ? normaliseText([node.name, ...node.stats].join("\n")) : "",
    ),
  };
}

/** Every word of the query must appear in the name or the stats. An empty query matches nothing. */
export function searchNodes(index: SearchIndex, query: string): SearchResult {
  const mask = new Uint8Array(index.text.length);
  const words = normaliseText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { mask, count: 0 };
  let count = 0;
  index.text.forEach((text, i) => {
    if (text !== "" && words.every((w) => text.includes(w))) {
      mask[i] = 1;
      count++;
    }
  });
  return { mask, count };
}
