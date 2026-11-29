// The passive tree alone as a .build file for the game's build planner (https://www.pathofexile.com/developer/docs/game,
// "Build Planner (PoE2 only)", version 1). The shape is the one Path of Building 2's exporter writes for the tree: an
// `ascendancy` (the ascendancy's id in GGG's export) and `passives` of { id (the text id of the node), weapon_set }.
// The format has no field for the class; the ascendancy and the passives imply it. No skills, no items.
import type { TreeExport } from "./tree-format";

export interface TreeGameFileInput {
  name: string;
  /** The `id` of the ascendancy in the export's `classes[].ascendancies`, null for none. */
  ascendancyId: string | null;
  /** Allocated nodes by their key in the export's `nodes` (the skill id). */
  nodes: readonly number[];
  /** Weapon set (1 or 2) of a node that belongs to one; other nodes are written with set 0. */
  weaponSets?: ReadonlyMap<number, 1 | 2>;
  author?: string;
  description?: string;
}

export interface BuildFilePassive {
  id: string;
  weapon_set: number;
}

export interface TreeGameFile {
  name: string;
  ascendancy?: string;
  author?: string;
  description?: string;
  passives: BuildFilePassive[];
}

/** The file as JSON text. Nodes without a text id (the special "root", unknown keys) are left out, like PoB2 leaves them out. */
export function treeGameFile(tree: TreeExport, input: TreeGameFileInput): string {
  const passives: BuildFilePassive[] = [];
  const seen = new Set<string>();
  for (const key of [...new Set(input.nodes)].sort((a, b) => a - b)) {
    const text = tree.nodes[String(key)]?.id;
    if (typeof text !== "string" || text === "" || seen.has(text)) continue;
    seen.add(text);
    passives.push({ id: text, weapon_set: input.weaponSets?.get(key) ?? 0 });
  }
  const file: TreeGameFile = {
    name: input.name === "" ? "Unnamed" : input.name,
    ...(input.ascendancyId && { ascendancy: input.ascendancyId }),
    ...(input.author && { author: input.author }),
    ...(input.description && { description: input.description }),
    passives,
  };
  return JSON.stringify(file, null, 2);
}
