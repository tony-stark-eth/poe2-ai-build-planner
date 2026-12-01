// The step view: the passive tree shows one step of the leveling guide. Display only; nothing here writes the build. This file
// holds the pure split of a guide's nodes into "before", "now" and "later", the signal that says which step is shown, and the
// looks the tree gets in that view. What ends the view lives in `guide-step-control.ts`.
import { signal } from "@preact/signals";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { rootNodes } from "../tree/path";
import { DIM, EdgeLook, HIT, type Looks, NodeLook } from "../tree/render/states";

/** What the split needs of a guide step: the ids of its passive and ascendancy nodes. */
export interface StepNodes {
  passiveNodes: readonly { id: number }[];
  ascendancyNodes: readonly { id: number }[];
}

export interface StepSets {
  /** Ids of the nodes of all earlier steps, passive and ascendancy. */
  before: number[];
  /** Ids of this step's nodes. */
  now: number[];
  /** Ids of the nodes of all later steps. */
  later: number[];
}

const idsOf = (s: StepNodes): number[] => [...s.passiveNodes, ...s.ascendancyNodes].map((n) => n.id);

/** The nodes of the steps before step `step`, of that step and of the steps after it (in the guide's order). */
export function splitSteps(sections: readonly StepNodes[], step: number): StepSets {
  return {
    before: sections.slice(0, step).flatMap(idsOf),
    now: sections[step] ? idsOf(sections[step] as StepNodes) : [],
    later: sections.slice(step + 1).flatMap(idsOf),
  };
}

/** Whether a step has nodes to show. */
export const hasNodes = (s: StepNodes): boolean => s.passiveNodes.length + s.ascendancyNodes.length > 0;

export interface StepView extends StepSets {
  /** Index of the step in the guide. */
  step: number;
}

/** The step the tree shows, or null when the view is off. */
export const stepView = signal<StepView | null>(null);

/** Ends the view; the build is untouched. */
export function endStepView(): void {
  stepView.value = null;
}

/**
 * The looks of the tree in the step view. Nodes of earlier steps (and the start nodes) look taken, this step's nodes look taken
 * and carry the search's HIT flag, everything else carries DIM (the later steps' nodes, nodes the build has but this step does
 * not, nodes nobody took). A connection stays bright when both its ends are earlier or in this step.
 */
export function computeStepLooks(
  graph: TreeGraph,
  state: BuildState,
  view: StepSets,
  detached: ReadonlySet<number> = new Set(),
): Looks {
  const n = graph.count;
  const taken = new Uint8Array(n);
  const now = new Uint8Array(n);
  for (const id of view.before) {
    const i = graph.indexById.get(id);
    if (i !== undefined) taken[i] = 1;
  }
  for (const id of view.now) {
    const i = graph.indexById.get(id);
    if (i !== undefined) now[i] = 1;
  }
  for (const i of rootNodes(graph, state.classIndex, state.ascendancyIndex)) taken[i] = 1;
  for (const i of detached) taken[i] = 1;
  const nodes = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (now[i] === 1) nodes[i] = NodeLook.allocated | HIT;
    else if (taken[i] === 1) nodes[i] = NodeLook.allocated;
    else nodes[i] = NodeLook.normal | DIM;
  }
  const lit = (i: number) => taken[i] === 1 || now[i] === 1;
  const edges = new Uint8Array(graph.edges.length);
  graph.edges.forEach((e, k) => {
    const both = lit(e.from) && lit(e.to);
    const same = graph.nodes[e.from]?.ascendancy === graph.nodes[e.to]?.ascendancy;
    edges[k] = both ? (same ? EdgeLook.allocated : EdgeLook.normal) : EdgeLook.normal | DIM;
  });
  return { nodes, edges };
}
