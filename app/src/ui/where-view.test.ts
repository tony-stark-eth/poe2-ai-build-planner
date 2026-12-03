import { describe, expect, it } from "vitest";
import { laterLines } from "./where-view";

const none = { unreachable: 0 };

describe("laterLines", () => {
  it("writes one big node with and without small nodes before it", () => {
    expect(
      laterLines({ ...none, groups: [{ level: 33, names: ["Target Notable"], small: 2 }] }, "passive", 40),
    ).toEqual(["Level 33: Target Notable, after 2 small nodes"]);
    expect(
      laterLines({ ...none, groups: [{ level: 33, names: ["Target Notable"], small: 1 }] }, "passive", 40),
    ).toEqual(["Level 33: Target Notable, after 1 small node"]);
    expect(
      laterLines({ ...none, groups: [{ level: 33, names: ["Target Notable"], small: 0 }] }, "passive", 40),
    ).toEqual(["Level 33: Target Notable"]);
  });

  it("joins names of one level", () => {
    const g = (names: string[]) =>
      laterLines({ ...none, groups: [{ level: 35, names, small: 0 }] }, "passive", 40);
    expect(g(["Right One", "Left Two"])).toEqual(["Level 35: Right One and Left Two"]);
    expect(g(["A", "B", "C"])).toEqual(["Level 35: A, B and C"]);
  });

  it("writes trailing small nodes, the rest line and the nodes no level reaches", () => {
    expect(laterLines({ ...none, groups: [{ level: 38, names: [], small: 2 }] }, "passive", 40)).toEqual([
      "Level 38: 2 small nodes",
    ]);
    expect(laterLines({ ...none, groups: [{ level: 38, names: [], small: 1 }] }, "passive", 40)).toEqual([
      "Level 38: 1 small node",
    ]);
    expect(
      laterLines(
        { ...none, groups: [{ level: 37, toLevel: 40, names: [], small: 0, more: 6 }] },
        "passive",
        40,
      ),
    ).toEqual(["Level 37 to 40: 6 more nodes"]);
    expect(
      laterLines({ ...none, groups: [{ level: 40, names: [], small: 0, more: 6 }] }, "passive", 40),
    ).toEqual(["Level 40: 6 more nodes"]);
    expect(laterLines({ groups: [], unreachable: 2 }, "passive", 40)).toEqual([
      "2 nodes need more points than level 40 gives.",
    ]);
    expect(laterLines({ groups: [], unreachable: 1 }, "passive", 40)).toEqual([
      "1 node needs more points than level 40 gives.",
    ]);
  });

  it("marks ascendancy lines", () => {
    expect(
      laterLines({ ...none, groups: [{ level: 36, names: ["Node 101"], small: 0 }] }, "ascendancy", 40),
    ).toEqual(["Level 36: Node 101 (ascendancy)"]);
    expect(
      laterLines(
        { ...none, groups: [{ level: 36, toLevel: 40, names: [], small: 0, more: 6 }] },
        "ascendancy",
        40,
      ),
    ).toEqual(["Level 36 to 40: 6 more ascendancy nodes"]);
  });
});
