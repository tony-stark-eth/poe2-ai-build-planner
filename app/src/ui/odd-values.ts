import type { Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { listNames } from "./list-names";

/** The names of the keystones the build holds, from the loaded tree. */
export function keystoneNames(graph: TreeGraph, build: BuildState): string[] {
  const names: string[] = [];
  for (const i of build.allocated) {
    const node = graph.nodes[i];
    if (node?.kind === "keystone" && node.name !== "") names.push(node.name);
  }
  return names.sort();
}

/**
 * One sentence for each value that looks wrong but may be right: Life of 1 and Mana of 0. When the build holds a
 * keystone the sentence names it (them); a build without a keystone gets no sentence.
 */
export function oddValueNotes(stats: Stats | null, keystones: readonly string[]): string[] {
  if (!stats || keystones.length === 0) return [];
  const odd: string[] = [];
  if (stats.Life === 1) odd.push("Life is 1");
  if (stats.Mana === 0) odd.push("Mana is 0");
  const names = listNames(keystones);
  return odd.map((what) =>
    keystones.length === 1
      ? `${what} because of ${names}.`
      : `${what}. The keystones of this build are ${names}.`,
  );
}
