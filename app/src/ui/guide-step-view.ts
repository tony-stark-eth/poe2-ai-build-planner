// The step view: the passive tree shows one step of the leveling guide. Display only; nothing here writes the build. This file
// holds the pure split of a guide's nodes into "before", "now" and "later", the signal that says which step is shown, and the
// looks the tree gets in that view. What ends the view lives in `guide-step-control.ts`.
import { signal } from "@preact/signals";
import { pointsOfNodes } from "../guide/order-points";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { rootNodes } from "../tree/path";
import { DIM, EdgeLook, HIT, type Looks, NodeLook } from "../tree/render/states";

/** What the split needs of a guide step: the ids of its passive and ascendancy nodes. */
export interface StepNodes {
  passiveNodes: readonly { id: number; free?: true }[];
  ascendancyNodes: readonly { id: number; free?: true }[];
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

/** The points a step costs, the way the guide counts them: a node that costs nothing (`free`) is not a point. */
export const stepPoints = (s: StepNodes): number =>
  pointsOfNodes(s.passiveNodes, s.passiveNodes.length) +
  pointsOfNodes(s.ascendancyNodes, s.ascendancyNodes.length);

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

/** The nearest step with nodes in a direction (1 after, -1 before) from step `from`; null when there is none. */
export function neighbourStep(
  sections: readonly StepNodes[],
  from: number,
  direction: 1 | -1,
): number | null {
  for (let i = from + direction; i >= 0 && i < sections.length; i += direction)
    if (hasNodes(sections[i] as StepNodes)) return i;
  return null;
}

/**
 * The looks of the tree in the step view, made from the look the search gives: this step's nodes are taken and carry HIT
 * (bright), nodes of earlier steps and the start nodes are taken and carry DIM (muted), everything else is normal and carries
 * DIM (later steps' nodes, nodes the build has but this step does not, nodes nobody took). A connection is bright only when one
 * of its ends is a node of this step; between two earlier nodes it is muted.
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
    else if (taken[i] === 1) nodes[i] = NodeLook.allocated | DIM;
    else nodes[i] = NodeLook.normal | DIM;
  }
  const lit = (i: number) => taken[i] === 1 || now[i] === 1;
  const edges = new Uint8Array(graph.edges.length);
  graph.edges.forEach((e, k) => {
    const both = lit(e.from) && lit(e.to);
    const same = graph.nodes[e.from]?.ascendancy === graph.nodes[e.to]?.ascendancy;
    const look = both && same ? EdgeLook.allocated : EdgeLook.normal;
    edges[k] = now[e.from] === 1 || now[e.to] === 1 ? look : look | DIM;
  });
  return { nodes, edges };
}
