import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../../tests/helpers/world";
import { allocate, createBuild, deallocationPreview } from "../build";
import type { GraphNode } from "../model";
import { computeReach, pathTo } from "../path";
import { frameKey, iconKeys, shapeOf } from "./looks";
import { computeLooks, DIM, EdgeLook, edgeColor, HIT, lookOf, NO_PREVIEW, NodeLook } from "./states";

const graph = makeWorld();
const edgeIndex = (a: number, b: number) =>
  graph.edges.findIndex(
    (e) =>
      (e.from === ix(graph, a) && e.to === ix(graph, b)) ||
      (e.from === ix(graph, b) && e.to === ix(graph, a)),
  );

describe("looks", () => {
  it("dims what the search does not match and keeps the look underneath", () => {
    const b = allocate(graph, createBuild(0), ix(graph, IDS.b));
    const hits = new Uint8Array(graph.count);
    hits[ix(graph, IDS.keystone)] = 1;
    const looks = computeLooks(graph, b, NO_PREVIEW, undefined, hits);
    expect(looks.nodes[ix(graph, IDS.keystone)]).toBe(NodeLook.normal | HIT);
    expect(looks.nodes[ix(graph, IDS.a)]).toBe(NodeLook.allocated | DIM);
    expect(lookOf(looks.nodes[ix(graph, IDS.a)] as number)).toBe(NodeLook.allocated);
    // A connection stays bright when one of its ends matches.
    expect(looks.edges[edgeIndex(IDS.b, IDS.keystone)]).toBe(EdgeLook.normal);
    expect(looks.edges[edgeIndex(IDS.a, IDS.b)]).toBe(EdgeLook.allocated | DIM);
    const bright = edgeColor(EdgeLook.allocated);
    const dim = edgeColor(EdgeLook.allocated | DIM);
    expect(dim[3]).toBeLessThan(bright[3] / 2);
    expect(dim[3]).toBeGreaterThan(0);
  });

  it("leaves the looks untouched when no search is active", () => {
    const looks = computeLooks(graph, createBuild(0), NO_PREVIEW, undefined, null);
    expect(looks.nodes.every((v) => (v & (DIM | HIT)) === 0)).toBe(true);
    expect(looks.edges.every((v) => (v & DIM) === 0)).toBe(true);
  });

  it("draws detached nodes as allocated, and the connection between two of them", () => {
    const b = createBuild(0);
    const detached = new Set([ix(graph, 20), ix(graph, 21)]);
    const looks = computeLooks(graph, b, NO_PREVIEW, undefined, null, detached);
    expect(looks.nodes[ix(graph, 20)]).toBe(NodeLook.allocated);
    expect(looks.nodes[ix(graph, 21)]).toBe(NodeLook.allocated);
    expect(looks.edges[edgeIndex(20, 21)]).toBe(EdgeLook.allocated);
    expect(looks.nodes[ix(graph, IDS.a)]).toBe(NodeLook.normal);
    expect(computeLooks(graph, b, NO_PREVIEW).nodes[ix(graph, 20)]).toBe(NodeLook.normal);
  });

  it("marks the start, allocated nodes and the connections between them", () => {
    const b = allocate(graph, createBuild(0), ix(graph, IDS.b));
    const looks = computeLooks(graph, b, NO_PREVIEW);
    expect(looks.nodes[ix(graph, IDS.startAlpha)]).toBe(NodeLook.allocated);
    expect(looks.nodes[ix(graph, IDS.a)]).toBe(NodeLook.allocated);
    expect(looks.nodes[ix(graph, IDS.keystone)]).toBe(NodeLook.normal);
    expect(looks.edges[edgeIndex(IDS.startAlpha, IDS.a)]).toBe(EdgeLook.allocated);
    expect(looks.edges[edgeIndex(IDS.a, IDS.b)]).toBe(EdgeLook.allocated);
    expect(looks.edges[edgeIndex(IDS.b, IDS.keystone)]).toBe(EdgeLook.normal);
  });

  it("never colours a border connection between main tree and ascendancy as allocated", () => {
    const b = createBuild(0);
    const looks = computeLooks(graph, { ...b, ascendancyIndex: 0 }, NO_PREVIEW);
    expect(looks.edges[edgeIndex(IDS.ascStart, IDS.startAlpha)]).toBe(EdgeLook.normal);
  });

  it("shows the path preview on nodes and on the connections that join it to the build", () => {
    const b = createBuild(0);
    const reach = computeReach(graph, b);
    const path = pathTo(reach, ix(graph, IDS.keystone)) ?? [];
    const looks = computeLooks(graph, b, { add: path, remove: [] }, reach.cost);
    for (const i of path) expect(looks.nodes[i]).toBe(NodeLook.add);
    expect(looks.edges[edgeIndex(IDS.startAlpha, IDS.a)]).toBe(EdgeLook.add);
    expect(looks.edges[edgeIndex(IDS.b, IDS.keystone)]).toBe(EdgeLook.add);
    expect(looks.edges[edgeIndex(IDS.keystone, IDS.betaMid)]).toBe(EdgeLook.normal);
  });

  it("shows what a removal takes with it", () => {
    let b = allocate(graph, createBuild(0), ix(graph, IDS.keystone));
    b = allocate(graph, b, ix(graph, IDS.notable));
    const removed = [...deallocationPreview(graph, b, ix(graph, IDS.b))];
    const looks = computeLooks(graph, b, { add: [], remove: removed });
    expect(looks.nodes[ix(graph, IDS.b)]).toBe(NodeLook.remove);
    expect(looks.nodes[ix(graph, IDS.keystone)]).toBe(NodeLook.remove);
    expect(looks.nodes[ix(graph, IDS.a)]).toBe(NodeLook.allocated);
    expect(looks.edges[edgeIndex(IDS.a, IDS.b)]).toBe(EdgeLook.remove);
    expect(looks.edges[edgeIndex(IDS.startAlpha, IDS.a)]).toBe(EdgeLook.allocated);
  });

  it("highlights nodes one point away", () => {
    const b = createBuild(0);
    const reach = computeReach(graph, b);
    const looks = computeLooks(graph, b, NO_PREVIEW, reach.cost);
    expect(looks.nodes[ix(graph, IDS.a)]).toBe(NodeLook.canAllocate);
    expect(looks.nodes[ix(graph, IDS.b)]).toBe(NodeLook.normal);
  });
});

describe("atlas keys", () => {
  it("chooses shapes, frames and icons by kind", () => {
    const node = (id: number) => graph.nodes[ix(graph, id)] as GraphNode;
    expect(shapeOf(node(IDS.a))).toBe("small");
    expect(shapeOf(node(IDS.keystone))).toBe("keystone");
    expect(shapeOf(node(IDS.mastery))).toBeNull();
    expect(shapeOf(node(IDS.placeholder))).toBeNull();
    expect(shapeOf(node(IDS.ascStart))).toBe("ascStart");
    expect(shapeOf(node(IDS.ascFree))).toBe("ascNotable");
    expect(shapeOf(node(IDS.startAlpha))).toBe("classStart");
    expect(frameKey("small", NodeLook.normal)).toBe("frame:PSSkillFrame");
    expect(frameKey("small", NodeLook.add)).toBe("frame:PSSkillFrameHighlighted");
    expect(frameKey("notable", NodeLook.allocated)).toBe("frame:NotableFrameAllocated");
    expect(frameKey("ascSmall", NodeLook.canAllocate)).toBe("frame:AscendancyFrameNormalCanAllocate");
    expect(frameKey("classStart", NodeLook.allocated)).toBeNull();
    expect(iconKeys("notable", "Art/x.png")).toEqual(["notableActive:Art/x.png", "normalActive:Art/x.png"]);
    expect(iconKeys("jewel", "Art/x.png")).toEqual([]);
    expect(iconKeys("small", "")).toEqual([]);
  });
});
