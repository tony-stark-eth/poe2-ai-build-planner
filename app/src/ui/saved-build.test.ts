import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { allocate, createBuild, setAscendancy, setAttribute } from "../tree/build";
import { restoreBuild, saveBuild } from "./saved-build";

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
