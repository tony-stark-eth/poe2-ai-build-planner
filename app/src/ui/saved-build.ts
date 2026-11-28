/**
 * The build as it is stored between sessions. Nodes are kept by skill id, not by graph index,
 * so a stored build survives a new export as far as its nodes still exist.
 */
import {
  type Attribute,
  allocateNodes,
  type BuildState,
  createBuild,
  setAscendancy,
  setAttribute,
} from "../tree/build";
import type { TreeGraph } from "../tree/model";

export interface SavedBuild {
  readonly version: 1;
  readonly className: string;
  /** Ascendancy id from the export (for example "Witch1"), or null. */
  readonly ascendancy: string | null;
  readonly level: number;
  readonly nodes: readonly number[];
  readonly attributes: readonly (readonly [number, Attribute])[];
}

export function saveBuild(graph: TreeGraph, state: BuildState): SavedBuild {
  const id = (i: number) => graph.nodes[i]?.id ?? -1;
  return {
    version: 1,
    className: graph.classes[state.classIndex]?.name ?? "",
    ascendancy: graph.ascendancies[state.ascendancyIndex]?.id ?? null,
    level: state.level,
    nodes: [...state.allocated].map(id).sort((a, b) => a - b),
    attributes: [...state.attributes].map(([i, a]) => [id(i), a] as const),
  };
}

const ATTRIBUTES: readonly string[] = ["strength", "dexterity", "intelligence"];

function isSavedBuild(v: unknown): v is SavedBuild {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    s.version === 1 &&
    typeof s.className === "string" &&
    (s.ascendancy === null || typeof s.ascendancy === "string") &&
    typeof s.level === "number" &&
    Array.isArray(s.nodes) &&
    s.nodes.every((n) => typeof n === "number") &&
    Array.isArray(s.attributes) &&
    s.attributes.every(
      (a) => Array.isArray(a) && typeof a[0] === "number" && ATTRIBUTES.includes(String(a[1])),
    )
  );
}

/** Rebuilds a valid state from stored data, or returns null when it does not fit this tree. */
export function restoreBuild(graph: TreeGraph, raw: unknown): BuildState | null {
  if (!isSavedBuild(raw)) return null;
  const classIndex = graph.classes.findIndex((c) => c.name === raw.className);
  if (classIndex < 0) return null;
  let state = createBuild(classIndex, raw.level);
  if (raw.ascendancy !== null) {
    const asc = graph.ascendancies.findIndex((a) => a.id === raw.ascendancy);
    if (asc >= 0) state = setAscendancy(graph, state, asc);
  }
  const nodes = raw.nodes.flatMap((id) => {
    const i = graph.indexById.get(id);
    return i === undefined ? [] : [i];
  });
  state = allocateNodes(graph, state, nodes);
  for (const [id, attribute] of raw.attributes) {
    const i = graph.indexById.get(id);
    if (i !== undefined) state = setAttribute(graph, state, i, attribute);
  }
  return state;
}
