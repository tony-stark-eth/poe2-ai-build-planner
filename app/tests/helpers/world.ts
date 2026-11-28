import { buildGraph, type TreeGraph } from "../../src/tree/model";
import { makeTree } from "./make-tree";

/**
 * Invented tree with one example of every rule:
 *
 *   class start Alpha(1) - 10 - 11 - 12(keystone) - 21 - 20 - Beta start(2) - 30
 *   10 - 16(free) - 17          11 - 13(notable) - 14(attribute)
 *   13 - 60(mastery) - 61       10 - 80(placeholder) - 81       10 - 70 (needs 12)
 *   ascendancy Alpha1: start 40 - 41 - 42(free notable); 41 - 43(choice) - 44, 45 (options); 41 - 71 (grants a point)
 *   border edges 40-1 and 41-10 must never be crossed.
 *   ascendancy Alpha2 is not released: start 50 and node 51 have no names.
 */
export const IDS = {
  startAlpha: 1,
  startBeta: 2,
  a: 10,
  b: 11,
  keystone: 12,
  notable: 13,
  attribute: 14,
  free: 16,
  afterFree: 17,
  betaNear: 20,
  betaMid: 21,
  behindBeta: 30,
  ascStart: 40,
  ascA: 41,
  ascFree: 42,
  choice: 43,
  optionOne: 44,
  optionTwo: 45,
  ascGrant: 71,
  mastery: 60,
  behindMastery: 61,
  gated: 70,
  placeholder: 80,
  behindPlaceholder: 81,
  lockedAscStart: 50,
  lockedAsc: 51,
} as const;

export function makeWorld(): TreeGraph {
  return buildGraph(
    makeTree({
      classes: [
        {
          name: "Alpha",
          ascendancies: [
            { id: "Alpha1", name: "Stubber" },
            { id: "Alpha2", name: null },
          ],
        },
        { name: "Beta" },
      ],
      nodes: [
        { id: 1, start: [0], name: "ALPHA" },
        { id: 2, start: [1], name: "BETA" },
        { id: 10, stats: ["+1 to Widgets"] },
        { id: 11, stats: ["+2 to Widgets"] },
        { id: 12, kind: "keystone", name: "Gadget Lord", stats: ["Gadgets are Ünusual"] },
        { id: 13, kind: "notable", name: "Gizmo Mastery", stats: ["+10 to Gizmos", "5% more Gadgets"] },
        { id: 14, attribute: true, name: "Attribute", stats: ["+5 to any Attribute"] },
        { id: 16, free: true },
        { id: 17 },
        { id: 20 },
        { id: 21 },
        { id: 30 },
        { id: 40, asc: "Alpha1", ascStart: true, name: "Stubber" },
        { id: 41, asc: "Alpha1" },
        { id: 42, asc: "Alpha1", kind: "notable", free: true },
        { id: 43, asc: "Alpha1", kind: "notable", choiceParent: true },
        { id: 44, asc: "Alpha1", optionOf: 43 },
        { id: 45, asc: "Alpha1", optionOf: 43 },
        { id: 71, asc: "Alpha1", grants: 1, name: "Passive Point" },
        { id: 60, kind: "mastery" },
        { id: 61 },
        { id: 70, unlock: [12] },
        { id: 80, name: "" },
        { id: 81 },
        { id: 50, asc: "Alpha2", ascStart: true, name: "" },
        { id: 51, asc: "Alpha2", name: "" },
      ],
      edges: [
        [1, 10],
        [10, 11],
        [11, 12],
        [12, 21],
        [21, 20],
        [20, 2],
        [2, 30],
        [10, 16],
        [16, 17],
        [11, 13],
        [13, 14],
        [13, 60],
        [60, 61],
        [10, 80],
        [80, 81],
        [10, 70],
        [40, 41],
        [41, 42],
        [41, 43],
        [43, 44],
        [43, 45],
        [41, 71],
        [40, 1],
        [41, 10],
        [50, 51],
        [50, 1],
      ],
    }),
  );
}

/** Graph index of a node id. */
export function ix(graph: TreeGraph, id: number): number {
  const i = graph.indexById.get(id);
  if (i === undefined) throw new Error(`no node ${id}`);
  return i;
}
