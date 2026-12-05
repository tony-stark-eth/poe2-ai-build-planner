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
import { NO_PINS, type Pins } from "./pins";

export interface SavedBuild {
  readonly version: 1;
  readonly className: string;
  /** Ascendancy id from the export (for example "Witch1"), or null. */
  readonly ascendancy: string | null;
  readonly level: number;
  readonly nodes: readonly number[];
  readonly attributes: readonly (readonly [number, Attribute])[];
  /** Skill ids of the nodes the search must keep and must not take (absent when there are none). */
  readonly kept?: readonly number[];
  readonly avoided?: readonly number[];
}

export function saveBuild(graph: TreeGraph, state: BuildState, pins: Pins = NO_PINS): SavedBuild {
  const id = (i: number) => graph.nodes[i]?.id ?? -1;
  return {
    version: 1,
    className: graph.classes[state.classIndex]?.name ?? "",
    ascendancy: graph.ascendancies[state.ascendancyIndex]?.id ?? null,
    level: state.level,
    nodes: [...state.allocated].map(id).sort((a, b) => a - b),
    attributes: [...state.attributes].map(([i, a]) => [id(i), a] as const),
    ...(pins.kept.size > 0 && { kept: [...pins.kept].sort((a, b) => a - b) }),
    ...(pins.avoided.size > 0 && { avoided: [...pins.avoided].sort((a, b) => a - b) }),
  };
}

/** The marks stored with a build; only ids this tree has count. */
export function restorePins(graph: TreeGraph, raw: unknown): Pins {
  if (typeof raw !== "object" || raw === null) return NO_PINS;
  const s = raw as { kept?: unknown; avoided?: unknown };
  const ids = (v: unknown): Set<number> =>
    new Set(
      Array.isArray(v) ? v.filter((n): n is number => typeof n === "number" && graph.indexById.has(n)) : [],
    );
  const kept = ids(s.kept);
  const avoided = new Set([...ids(s.avoided)].filter((id) => !kept.has(id)));
  return kept.size === 0 && avoided.size === 0 ? NO_PINS : { kept, avoided };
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

/**
 * True when a stored build is valid but this tree cannot hold all of it: its class is missing, or some of its node ids
 * are gone or no longer connected. Data of another shape is not "lost", it is not a build.
 */
export function restoreLosesNodes(graph: TreeGraph, raw: unknown): boolean {
  if (!isSavedBuild(raw)) return false;
  const state = restoreBuild(graph, raw);
  if (state === null) return true;
  const kept = new Set(saveBuild(graph, state).nodes);
  return raw.nodes.some((id) => !kept.has(id));
}
