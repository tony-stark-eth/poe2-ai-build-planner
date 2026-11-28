import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { allocateNodes, type BuildState, createBuild, setAttribute } from "../tree/build";
import { buildGraph } from "../tree/model";
import { branchKey, composeState, pointsOver, splitBranches } from "./branches";
import { indexOf } from "./fake";

// Arm X: 201, 202 and the notable 203. Arm Y: 301 and the keystone 302. Arm Z: 401 .. 403, a notable at each end.
// A kept node 500 in the base has 501 and 502 on its two sides. Arm P (the player's own): 701, 702 and a second group 801.
// 901 is an attribute node of the build.
const graph = buildGraph(
  makeTree({
    nodes: [
      { id: 1, start: [0], name: "START" },
      { id: 201 },
      { id: 202 },
      { id: 203, kind: "notable", name: "Alpha Mastery" },
      { id: 301 },
      { id: 302, kind: "keystone", name: "Beta Law" },
      { id: 400 },
      { id: 401, kind: "notable", name: "Gamma Strike" },
      { id: 402 },
      { id: 403, kind: "notable", name: "Delta Guard" },
      { id: 404, kind: "notable", name: "Epsilon Ward" },
      { id: 500 },
      { id: 501 },
      { id: 502 },
      { id: 701 },
      { id: 702 },
      { id: 801 },
      { id: 901, attribute: true },
    ],
    edges: [
      [1, 201],
      [201, 202],
      [202, 203],
      [1, 301],
      [301, 302],
      [1, 400],
      [400, 401],
      [401, 402],
      [402, 403],
      [403, 404],
      [1, 500],
      [500, 501],
      [500, 502],
      [1, 701],
      [701, 702],
      [1, 801],
      [1, 901],
    ],
  }),
);
const ix = (id: number) => indexOf(graph, id);
const ids = (nodes: Iterable<number>) =>
  [...nodes].map((i) => graph.nodes[i]?.id).sort((a, b) => (a ?? 0) - (b ?? 0));
const stateOf = (list: number[]): BuildState => allocateNodes(graph, createBuild(0, 50), list.map(ix));

describe("splitBranches", () => {
  it("splits the added nodes into separate groups with names and points", () => {
    const base = stateOf([]);
    const proposed = stateOf([201, 202, 203, 301, 302, 400, 401]);
    const b = splitBranches(graph, base, proposed);
    expect(b.map((x) => [x.kind, ids(x.nodes), x.points, x.name])).toEqual([
      ["added", [201, 202, 203], 3, "Alpha Mastery"],
      ["added", [301, 302], 2, "Beta Law"],
      ["added", [400, 401], 2, "Gamma Strike"],
    ]);
  });

  it("keeps two groups apart that touch each other only through a node the build keeps", () => {
    const base = stateOf([500]);
    const proposed = stateOf([500, 501, 502]);
    const b = splitBranches(graph, base, proposed);
    expect(b.map((x) => ids(x.nodes))).toEqual([[501], [502]]);
    expect(b.map((x) => x.name)).toEqual(["1 small node", "1 small node"]);
  });

  it("names at most two notables and counts the rest", () => {
    const base = stateOf([]);
    const proposed = stateOf([400, 401, 402, 403, 404]);
    const [b] = splitBranches(graph, base, proposed);
    expect(b?.name).toBe("Gamma Strike, Delta Guard + 1 more");
    const two = splitBranches(graph, base, stateOf([400, 401, 402, 403]))[0];
    expect(two?.name).toBe("Gamma Strike and Delta Guard");
  });

  it("splits the removed nodes the same way, after the added ones, and counts the points they free", () => {
    const base = stateOf([701, 702, 801]);
    const proposed = stateOf([201]);
    const b = splitBranches(graph, base, proposed);
    expect(b.map((x) => [x.kind, ids(x.nodes), x.points])).toEqual([
      ["added", [201], 1],
      ["removed", [701, 702], 2],
      ["removed", [801], 1],
    ]);
  });

  it("has no branches for a proposal that changes nothing", () => {
    expect(splitBranches(graph, stateOf([701]), stateOf([701]))).toEqual([]);
  });

  it("has a branch of its own for ascendancy nodes like any other", () => {
    const base = stateOf([]);
    const b = splitBranches(graph, base, stateOf([201]));
    expect(b).toHaveLength(1);
  });
});

describe("composeState", () => {
  const base = setAttribute(graph, stateOf([701, 702, 901]), ix(901), "dexterity");
  const proposedBase = stateOf([201, 202, 203, 301]);
  // the search relabelled nothing here; the proposal drops the old arm and the attribute node
  const proposed = {
    ...proposedBase,
    attributes: new Map<number, "strength" | "dexterity" | "intelligence">(),
  };
  const branches = splitBranches(graph, base, proposed);

  it("is the proposal itself when nothing is rejected", () => {
    expect(composeState(base, proposed, branches, new Set())).toBe(proposed);
  });

  it("leaves out the nodes of a rejected added branch", () => {
    const added = branches.find((b) => b.kind === "added" && b.nodes.includes(ix(301)));
    expect(added).toBeDefined();
    const state = composeState(base, proposed, branches, new Set([branchKey(added as never)]));
    expect(ids(state.allocated)).toEqual([201, 202, 203]);
  });

  it("keeps the nodes of a rejected removed branch, with the attribute choice of the build on screen", () => {
    const attr = branches.find((b) => b.kind === "removed" && b.nodes.includes(ix(901)));
    const arm = branches.find((b) => b.kind === "removed" && b.nodes.includes(ix(701)));
    const state = composeState(
      base,
      proposed,
      branches,
      new Set([branchKey(attr as never), branchKey(arm as never)]),
    );
    expect(ids(state.allocated)).toEqual([201, 202, 203, 301, 701, 702, 901]);
    expect(state.attributes.get(ix(901))).toBe("dexterity");
  });

  it("drops the attribute choice of a rejected added attribute node", () => {
    const b0 = stateOf([]);
    const p0 = setAttribute(graph, stateOf([901]), ix(901), "intelligence");
    const [only] = splitBranches(graph, b0, p0);
    const state = composeState(b0, p0, [only as never], new Set([branchKey(only as never)]));
    expect(state.allocated.size).toBe(0);
    expect(state.attributes.size).toBe(0);
  });
});

describe("points over the limit", () => {
  it("is zero while the points fit", () => {
    expect(pointsOver(20, 24)).toBe(0);
    expect(pointsOver(24, 24)).toBe(0);
    expect(pointsOver(26, 24)).toBe(2);
  });
});
