import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { allocate, createBuild, setAscendancy } from "./build";
import { extraPointsNote, extraPointsOf, levelPoints, pointsOf, QUEST_POINTS, setLevelPoints } from "./rules";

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

describe("points beyond the maximum of an imported build", () => {
  const counted = (used: number, ascUsed: number) => ({
    passive: { used, max: 100, extra: 0 },
    ascendancy: { used: ascUsed, max: 8, extra: 0 },
  });

  it("is 0 for a build within the maximum", () => {
    expect(extraPointsOf(counted(100, 8))).toEqual({ passive: 0, ascendancy: 0 });
  });

  it("is the excess per pool", () => {
    expect(extraPointsOf(counted(101, 8))).toEqual({ passive: 1, ascendancy: 0 });
    expect(extraPointsOf(counted(103, 10))).toEqual({ passive: 3, ascendancy: 2 });
  });

  it("raises the limit of the pool and keeps it when the level changes", () => {
    const build = take(IDS.a);
    const extra = { passive: 2, ascendancy: 1 };
    const at10 = pointsOf(graph, build, [], new Set(), undefined, extra);
    expect(at10.passive).toMatchObject({ max: 9 + QUEST_POINTS + 2, extra: 2 });
    expect(at10.ascendancy).toMatchObject({ max: 9, extra: 1 });
    const at20 = pointsOf(graph, { ...build, level: 20 }, [], new Set(), undefined, extra);
    expect(at20.passive.max).toBe(19 + QUEST_POINTS + 2);
    expect(pointsOf(graph, build).passive.extra).toBe(0);
  });

  it("is said in a note that names the pool and the count", () => {
    expect(extraPointsNote({ passive: 0, ascendancy: 0 })).toBe("");
    expect(extraPointsNote({ passive: 1, ascendancy: 0 })).toBe(
      "This character has 1 passive point more than Path of Building counts. The planner keeps it.",
    );
    expect(extraPointsNote({ passive: 2, ascendancy: 1 })).toBe(
      "This character has 2 passive points and 1 ascendancy point more than Path of Building counts. The planner keeps them.",
    );
  });
});

describe("points by level", () => {
  // what a character has at a level, as the guide counts it: one passive point per level and the quests reached; ascendancy steps
  const provider = (level: number) => ({
    passive: level - 1 + (level >= 30 ? 6 : 0),
    ascendancy: level >= 30 ? 4 : 0,
    quest: level >= 30 ? 6 : 0,
  });

  it("counts one point per level plus all quest points and 8 ascendancy points until the rules are loaded", () => {
    expect(levelPoints.value).toBeNull();
    const p = pointsOf(graph, { ...createBuild(0, 60) });
    expect(p.passive.max).toBe(59 + QUEST_POINTS);
    expect(p.ascendancy.max).toBe(8);
  });

  it("counts what a character has at the build's level once the rules are loaded, and keeps extra points on top", () => {
    setLevelPoints(provider);
    try {
      const p = pointsOf(graph, { ...createBuild(0, 60) });
      expect(p.passive.max).toBe(59 + 6);
      expect(p.ascendancy.max).toBe(4);
      expect(pointsOf(graph, { ...createBuild(0, 20) }).ascendancy.max).toBe(0);
      const extra = pointsOf(graph, { ...createBuild(0, 60) }, [], new Set(), undefined, {
        passive: 3,
        ascendancy: 1,
      });
      expect(extra.passive).toMatchObject({ max: 59 + 6 + 3, extra: 3 });
      expect(extra.ascendancy.max).toBe(5);
      // the note names the level once the rules are known
      expect(extraPointsNote({ passive: 1, ascendancy: 0 }, 60)).toBe(
        "This character has 1 passive point more than a character has at level 60. The planner keeps it.",
      );
    } finally {
      setLevelPoints(null);
    }
    expect(levelPoints.value).toBeNull();
    expect(extraPointsNote({ passive: 1, ascendancy: 0 }, 60)).toContain("more than Path of Building counts");
  });
});
