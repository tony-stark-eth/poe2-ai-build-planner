import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { allocateNodes, createBuild } from "../tree/build";
import { buildGraph } from "../tree/model";
import { rootNodes } from "../tree/path";
import { anchorsOf, looseAllocators } from "./anchors";
import { indexOf } from "./fake";

// Class start 1. Chain 11 - 12 - 13 - 14. Branch 21 - 22. A second way round: 31 - 32 joins 12 and 14 (a loop).
// 91 hangs on nothing. 41 - 42 is a separate chain with an outside node 43 behind it.
const graph = buildGraph(
  makeTree({
    nodes: [
      { id: 1, start: [0], name: "START" },
      ...[11, 12, 13, 14, 21, 22, 31, 32, 41, 42, 43, 91].map((id) => ({ id })),
      {
        id: 51,
        stats: [
          "Non-Keystone Passive Skills in Medium Radius of allocated Keystone Passive Skills can be allocated without being connected to your tree",
        ],
      },
    ],
    edges: [
      [1, 11],
      [11, 12],
      [12, 13],
      [13, 14],
      [1, 21],
      [21, 22],
      [12, 31],
      [31, 32],
      [32, 14],
      [1, 41],
      [41, 42],
      [42, 43],
      [1, 51],
    ],
  }),
);
const ix = (id: number) => indexOf(graph, id);
const set = (...ids: number[]) => new Set(ids.map(ix));
const ids = (nodes: readonly number[]) => nodes.map((i) => graph.nodes[i]?.id);
const start = rootNodes(graph, 0, -1);
const build = (...nodes: number[]) => allocateNodes(graph, createBuild(0, 50), nodes.map(ix)).allocated;

describe("anchorsOf", () => {
  it("names the nodes an outside node hangs on, and only those", () => {
    const allocated = build(41, 42, 21, 22);
    expect(ids(anchorsOf(graph, allocated, set(43), start))).toEqual([41, 42]);
  });

  it("skips nodes that have a second way round", () => {
    // 14 is reached over 13 and over 32 - 31, so neither 13 nor the loop alone cuts it off, but 11 and 12 do
    const allocated = build(11, 12, 13, 31, 32);
    expect(ids(anchorsOf(graph, allocated, set(14), start))).toEqual([11, 12]);
  });

  it("ignores outside nodes the start does not reach", () => {
    expect(anchorsOf(graph, build(11, 12), set(91), start)).toEqual([]);
    expect(anchorsOf(graph, build(11, 12), new Set(), start)).toEqual([]);
  });

  it("walks through other outside nodes", () => {
    // 13 and 14 are outside: 14 hangs on 13 hangs on 12 hangs on 11
    expect(ids(anchorsOf(graph, build(11, 12), set(13, 14), start))).toEqual([11, 12]);
  });

  it("leaves a node that is outside and allocated alone", () => {
    const allocated = build(41, 42);
    expect(ids(anchorsOf(graph, allocated, set(42, 43), start))).toEqual([41]);
  });
});

describe("looseAllocators", () => {
  it("finds allocated nodes that let others be allocated without a connection", () => {
    expect(ids(looseAllocators(graph, build(51, 11)))).toEqual([51]);
    expect(looseAllocators(graph, build(11))).toEqual([]);
  });
});
