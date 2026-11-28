import { signal } from "@preact/signals";
import { type DataState, loadTree } from "../data/loader";
import { countTree, type TreeCounts } from "../data/tree-format";

export type Status =
  | { kind: "loading" }
  | { kind: "ready"; counts: TreeCounts; data: DataState }
  | { kind: "error"; message: string };

export const status = signal<Status>({ kind: "loading" });

export async function load(): Promise<void> {
  status.value = { kind: "loading" };
  try {
    const { data, state } = await loadTree();
    status.value = { kind: "ready", counts: countTree(data), data: state };
  } catch (e) {
    status.value = { kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
}
