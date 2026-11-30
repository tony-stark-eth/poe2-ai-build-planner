/**
 * Tree against tree: the passive nodes of the export on screen against the tree Path of Building 2 (PoB2) calculates with.
 * Only nodes with stat lines count: the export lists unnamed placeholders for ascendancies that are not released yet, and
 * they carry no stats, so counting every node would always differ. A PoB2 node that the export lists as such a placeholder
 * is not counted either: the screen does not draw it and no walk reaches it. Pure: the same input gives the same output.
 */

/** How many ids one side has alone, and the first of them (sorted numerically). */
export interface OneSide {
  count: number;
  first: number[];
}

export interface TreeComparison {
  /** Nodes with stats in the export. */
  exportCount: number;
  /** Nodes with stats in PoB2's tree. */
  pobCount: number;
  /** Ids only the export has. */
  exportOnly: OneSide;
  /** Ids only PoB2 has. */
  pobOnly: OneSide;
  /** True when the two sets differ. */
  differs: boolean;
}

/** How many ids of each side the comparison and About name. */
export const TREE_CHECK_LISTED = 10;

const byNumber = (a: number, b: number) => a - b;

function alone(ids: readonly number[], other: ReadonlySet<number>, skip?: ReadonlySet<number>): OneSide {
  const found = [...new Set(ids)].filter((id) => !other.has(id) && !skip?.has(id)).sort(byNumber);
  return { count: found.length, first: found.slice(0, TREE_CHECK_LISTED) };
}

/**
 * @param exportIds ids of the export's nodes that have stat lines
 * @param pobIds ids of PoB2's nodes that have stat lines
 * @param exportPlaceholders ids the export lists without a name (not drawn, not walkable)
 */
export function compareTreeIds(
  exportIds: readonly number[],
  pobIds: readonly number[],
  exportPlaceholders: ReadonlySet<number> = new Set(),
): TreeComparison {
  const exportSet = new Set(exportIds);
  const pobSet = new Set(pobIds);
  const exportOnly = alone(exportIds, pobSet);
  const pobOnly = alone(pobIds, exportSet, exportPlaceholders);
  return {
    exportCount: exportSet.size,
    pobCount: pobSet.size,
    exportOnly,
    pobOnly,
    differs: exportOnly.count + pobOnly.count > 0,
  };
}

/** The sentence a player reads when the trees differ; undefined when they do not. */
export function treeDifferenceSentence(c: TreeComparison): string | undefined {
  if (!c.differs) return undefined;
  const n = c.exportOnly.count + c.pobOnly.count;
  return `The game's passive tree and the tree Path of Building calculates with differ in ${n} ${n === 1 ? "node" : "nodes"}; numbers that involve ${n === 1 ? "it" : "them"} can be wrong.`;
}

/** The warning on every output: the manifest's data note and the tree difference, each as its own sentence, in that order. */
export function joinNotes(...notes: ReadonlyArray<string | undefined>): string | undefined {
  const present = notes.filter((n): n is string => n !== undefined && n !== "");
  return present.length > 0 ? present.join(" ") : undefined;
}
