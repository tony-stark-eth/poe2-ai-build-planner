// "Export for the game" in tree mode, where no engine runs: the file holds the tree alone (class implied by the
// ascendancy and the passives), made from the export on screen. It reports through the same state as the engine path.
import { effect } from "@preact/signals";
import { treeGameFile } from "../data/tree-game-file";
import { session } from "../engine/app-session";
import { browserWays, saveGameFile } from "./game-file";
import { build, engineOn, graph, status } from "./state";

/** The name of the build in the file and of the file: "<Ascendancy or class> build", like the engine path. */
export function treeBuildName(className: string, ascendancyName: string | null): string {
  return `${ascendancyName || className} build`;
}

/** True when the build has a node of its own: the start nodes alone do not count. */
export const treeBuildHasNodes = (): boolean => (build.value?.allocated.size ?? 0) > 0;

/** What was said about the file belongs to the build as it was: the next change clears it (tree mode only). */
effect(() => {
  void build.value;
  if (!engineOn.peek() && session.gameFileState.peek() !== "working") session.gameFileState.value = "idle";
});

export async function exportTreeForGame(): Promise<void> {
  const s = status.peek();
  const g = graph.peek();
  const b = build.peek();
  const state = session.gameFileState;
  if (s.kind !== "ready" || !s.tree || !g || !b || b.allocated.size === 0 || state.peek() === "working")
    return;
  state.value = "working";
  try {
    const asc = b.ascendancyIndex >= 0 ? g.ascendancies[b.ascendancyIndex] : undefined;
    const name = treeBuildName(g.classes[b.classIndex]?.name ?? "Path of Exile 2", asc?.name ?? null);
    const json = treeGameFile(s.tree, {
      name,
      ascendancyId: asc?.id ?? null,
      nodes: [...b.allocated].map((i) => g.nodes[i]?.id ?? -1),
    });
    const outcome = await saveGameFile(
      { json, fileName: `${name} [${s.data.version}].build` },
      browserWays(),
    );
    state.value = outcome === "cancelled" ? "idle" : outcome;
  } catch {
    state.value = "failed";
  }
}
