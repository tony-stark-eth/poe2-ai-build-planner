import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { allocate, createBuild, setAscendancy } from "./build";
import { pointsOf, QUEST_POINTS } from "./rules";

const graph = makeWorld();
const take = (...ids: number[]) =>
  ids.reduce((s, id) => allocate(graph, s, ix(graph, id)), setAscendancy(graph, createBuild(0, 10), 0));
const set = (...ids: number[]) => new Set(ids.map((id) => ix(graph, id)));

describe("passive points with weapon sets", () => {
  it("counts every node once without weapon sets", () => {
    expect(pointsOf(graph, take(IDS.notable)).passive.used).toBe(3);
  });

  it("counts nodes outside the sets plus the larger set", () => {
    const b = take(IDS.keystone, IDS.attribute);
    // nodes 10, 11, 12, 13, 14: set 1 holds 11 and 12, set 2 holds 13
    expect(pointsOf(graph, b).passive.used).toBe(5);
    expect(pointsOf(graph, b, [set(11, 12), set(13)]).passive.used).toBe(2 + 2);
    expect(pointsOf(graph, b, [set(11), set(12, 13, 14)]).passive.used).toBe(1 + 3);
  });

  it("always adds the quest points to the passive maximum", () => {
    const b = take(IDS.keystone);
    expect(pointsOf(graph, b).passive.max).toBe(9 + QUEST_POINTS);
    expect(pointsOf(graph, b, [set(11), set()]).passive.max).toBe(9 + QUEST_POINTS);
  });

  it("counts detached nodes like allocated ones, in their pool, once", () => {
    const b = take(IDS.a);
    // 17 hangs off a free node and is not allocated here; 41 is an ascendancy node
    expect(pointsOf(graph, b, [], set(17)).passive.used).toBe(2);
    expect(pointsOf(graph, b, [], set(17, IDS.ascA)).ascendancy.used).toBe(1);
    expect(pointsOf(graph, b, [], set(IDS.a)).passive.used).toBe(1);
    // a detached node can be in a weapon set
    expect(pointsOf(graph, b, [set(17)], set(17)).passive.used).toBe(2);
  });

  it("leaves the ascendancy pool alone and ignores set members that are not allocated", () => {
    const b = take(IDS.a, IDS.ascA);
    expect(pointsOf(graph, b, [set(IDS.ascA, 11, 12)]).ascendancy.used).toBe(1);
    expect(pointsOf(graph, b, [set(11, 12)]).passive.used).toBe(1);
  });

  it("takes the points from the engine: its extra replaces the tree's grants, its free nodes cost nothing", () => {
    const b = take(IDS.keystone, IDS.ascGrant);
    expect(pointsOf(graph, b).passive.max).toBe(9 + 1 + QUEST_POINTS);
    // the extra of PoB2 replaces the app's own sum (the grant of node 71 is in it, or it is not)
    expect(pointsOf(graph, b, [], new Set(), { extra: 5, free: new Set() }).passive.max).toBe(
      9 + 5 + QUEST_POINTS,
    );
    expect(pointsOf(graph, b, [], new Set(), { extra: 0, free: new Set() }).passive.max).toBe(
      9 + QUEST_POINTS,
    );
    const used = pointsOf(graph, b).passive.used;
    expect(pointsOf(graph, b, [], new Set(), { extra: 0, free: set(11) }).passive.used).toBe(used - 1);
    // a free node of the ascendancy pool costs nothing there
    expect(pointsOf(graph, b, [], new Set(), { extra: 0, free: set(IDS.ascA) }).ascendancy.used).toBe(
      pointsOf(graph, b).ascendancy.used - 1,
    );
  });
});
