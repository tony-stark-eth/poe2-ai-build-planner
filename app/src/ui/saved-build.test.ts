import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { allocate, createBuild, setAscendancy, setAttribute } from "../tree/build";
import { restoreBuild, restoreLosesNodes, restorePins, saveBuild } from "./saved-build";

const graph = makeWorld();

describe("saved build", () => {
  it("round-trips class, ascendancy, level, nodes and attributes by skill id", () => {
    let b = createBuild(0, 30);
    b = setAscendancy(graph, b, 0);
    b = allocate(graph, b, ix(graph, IDS.attribute));
    b = allocate(graph, b, ix(graph, IDS.ascFree));
    b = setAttribute(graph, b, ix(graph, IDS.attribute), "intelligence");
    const saved = saveBuild(graph, b);
    expect(saved.className).toBe("Alpha");
    expect(saved.ascendancy).toBe("Alpha1");
    expect(saved.nodes).toContain(IDS.attribute);
    const back = restoreBuild(graph, JSON.parse(JSON.stringify(saved)));
    expect(back).not.toBeNull();
    expect(back?.level).toBe(30);
    expect(back?.ascendancyIndex).toBe(0);
    expect([...(back?.allocated ?? [])].sort()).toEqual([...b.allocated].sort());
    expect(back?.attributes.get(ix(graph, IDS.attribute))).toBe("intelligence");
  });

  it("drops nodes that no longer exist or are not connected", () => {
    const back = restoreBuild(graph, {
      version: 1,
      className: "Alpha",
      ascendancy: null,
      level: 1,
      nodes: [IDS.a, 99999, IDS.behindBeta],
      attributes: [],
    });
    expect([...(back?.allocated ?? [])]).toEqual([ix(graph, IDS.a)]);
  });

  it("refuses data of another shape or class", () => {
    expect(restoreBuild(graph, undefined)).toBeNull();
    expect(restoreBuild(graph, { version: 2 })).toBeNull();
    expect(
      restoreBuild(graph, {
        version: 1,
        className: "Nobody",
        ascendancy: null,
        level: 1,
        nodes: [],
        attributes: [],
      }),
    ).toBeNull();
  });
});

describe("marks stored with the build", () => {
  it("are saved by skill id only when there are some, and restored for nodes the tree has", () => {
    const state = createBuild(0, 30);
    const ids = [IDS.attribute, IDS.ascFree];
    expect(saveBuild(graph, state)).not.toHaveProperty("kept");
    const saved = saveBuild(graph, state, {
      kept: new Set([ids[0] as number]),
      avoided: new Set([ids[1] as number, 999999]),
    });
    expect(saved.kept).toEqual([ids[0]]);
    const back = restorePins(graph, JSON.parse(JSON.stringify(saved)));
    expect([...back.kept]).toEqual([ids[0]]);
    expect([...back.avoided]).toEqual([ids[1]]);
    expect(restorePins(graph, { version: 1 }).kept.size).toBe(0);
    expect(restorePins(graph, null).avoided.size).toBe(0);
  });
});

describe("restoreLosesNodes", () => {
  const base = { version: 1, className: "Alpha", ascendancy: null, level: 1, attributes: [] };
  it("is true for a missing class, a dropped id and an unconnected node", () => {
    expect(restoreLosesNodes(graph, { ...base, className: "Gone", nodes: [IDS.a] })).toBe(true);
    expect(restoreLosesNodes(graph, { ...base, nodes: [IDS.a, 99999] })).toBe(true);
    expect(restoreLosesNodes(graph, { ...base, nodes: [IDS.a, IDS.behindBeta] })).toBe(true);
  });
  it("is false for a build that restores fully and for data that is no build", () => {
    let b = createBuild(0, 30);
    b = allocate(graph, b, ix(graph, IDS.attribute));
    expect(restoreLosesNodes(graph, JSON.parse(JSON.stringify(saveBuild(graph, b))))).toBe(false);
    expect(restoreLosesNodes(graph, undefined)).toBe(false);
    expect(restoreLosesNodes(graph, { nope: 1 })).toBe(false);
  });
});
