import { describe, expect, it } from "vitest";
import { allocateNodes, createBuild } from "../tree/build";
import { makeArms } from "./fake";
import { PriorCache, treeKeyOf } from "./prior-cache";

const power = (...pairs: [number, number][]) => new Map(pairs);

describe("PriorCache", () => {
  it("answers a value as fresh for the tree it was calculated for and as stale for another", () => {
    const cache = new PriorCache();
    cache.useBuild("b");
    cache.put("t1", "CombinedDPS", 200, power([5, 20], [6, 0]));
    expect(cache.lookup("CombinedDPS", 5, "t1")).toEqual({ relative: 0.1, fresh: true });
    expect(cache.lookup("CombinedDPS", 5, "t2")).toEqual({ relative: 0.1, fresh: false });
    expect(cache.lookup("CombinedDPS", 7, "t1")).toBeUndefined();
    expect(cache.lookup("TotalEHP", 5, "t1")).toBeUndefined();
  });

  it("replaces a stale value by a fresh one and keeps a relative value of zero for a missing base", () => {
    const cache = new PriorCache();
    cache.useBuild("b");
    cache.put("t1", "TotalEHP", 100, power([5, 10]));
    cache.put("t2", "TotalEHP", 0, power([5, 30]));
    expect(cache.lookup("TotalEHP", 5, "t2")).toEqual({ relative: 0, fresh: true });
    expect(cache.size).toBe(1);
  });

  it("drops everything for another build and keeps it for the same one", () => {
    const cache = new PriorCache();
    cache.useBuild("b");
    cache.put("t1", "CombinedDPS", 100, power([1, 1]), { strength: 1, dexterity: 2, intelligence: 3 });
    cache.useBuild("b");
    expect(cache.size).toBe(1);
    cache.useBuild("other");
    expect(cache.size).toBe(0);
    expect(cache.attributePower("CombinedDPS")).toBeUndefined();
    expect(cache.base("CombinedDPS", "t1")).toBeUndefined();
  });

  it("counts fresh, stale and missing nodes over the figures asked for", () => {
    const cache = new PriorCache();
    cache.useBuild("b");
    cache.put("t1", "CombinedDPS", 100, power([1, 1], [2, 1], [3, 1]));
    cache.put("t1", "TotalEHP", 100, power([1, 1], [2, 1]));
    cache.put("t2", "TotalEHP", 100, power([1, 1]));
    // node 1: both figures for t2 (damage stale); node 2: stale; node 3 lacks the defence figure; 4 has nothing
    expect(cache.coverage("t2", ["CombinedDPS", "TotalEHP"], [1, 2, 3, 4])).toEqual({
      fresh: 0,
      stale: 2,
      missing: 2,
    });
    expect(cache.coverage("t1", ["CombinedDPS"], [1, 2, 3, 4])).toEqual({ fresh: 3, stale: 0, missing: 1 });
  });

  it("remembers a node the engine gave no power for, for that tree only", () => {
    const cache = new PriorCache();
    cache.useBuild("b");
    cache.put("t1", "CombinedDPS", 100, power([1, 1]), null, [1, 2]);
    expect(cache.noPowerFor("CombinedDPS", 2, "t1")).toBe(true);
    expect(cache.settled("CombinedDPS", 2, "t1")).toBe(true);
    expect(cache.noPowerFor("CombinedDPS", 2, "t2")).toBe(false);
    expect(cache.coverage("t1", ["CombinedDPS"], [1, 2])).toEqual({ fresh: 2, stale: 0, missing: 0 });
    cache.put("t2", "CombinedDPS", 100, power([3, 1]), null, [3]);
    expect(cache.noPowerFor("CombinedDPS", 2, "t1")).toBe(false);
    cache.put("t2", "CombinedDPS", 100, power([2, 1]), null, [2]);
    expect(cache.noPowerFor("CombinedDPS", 2, "t2")).toBe(false);
  });

  it("stays within its limit and drops stale values first", () => {
    const cache = new PriorCache(5);
    cache.useBuild("b");
    cache.put("old", "CombinedDPS", 1, power([1, 1], [2, 1], [3, 1]));
    cache.put("new", "CombinedDPS", 1, power([4, 1], [5, 1], [6, 1]));
    expect(cache.size).toBe(5);
    expect(cache.lookup("CombinedDPS", 1, "new")).toBeUndefined();
    expect(cache.lookup("CombinedDPS", 6, "new")?.fresh).toBe(true);
    cache.put("new", "CombinedDPS", 1, power([7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1]));
    expect(cache.size).toBe(5);
  });

  it("survives a snapshot, and ignores something that is not one", () => {
    const cache = new PriorCache();
    cache.useBuild("b");
    cache.put("t1", "CombinedDPS", 100, power([1, 5]), { strength: 1, dexterity: null, intelligence: 3 });
    const copy = new PriorCache();
    copy.restore(JSON.parse(JSON.stringify(cache.snapshot())));
    expect(copy.buildId).toBe("b");
    expect(copy.lookup("CombinedDPS", 1, "t1")).toEqual({ relative: 0.05, fresh: true });
    expect(copy.attributePower("CombinedDPS")?.powers.dexterity).toBeNull();
    copy.restore({ nonsense: true });
    copy.restore(null);
    expect(copy.size).toBe(1);
  });
});

describe("treeKeyOf", () => {
  const graph = makeArms();
  const base = createBuild(0, 10);
  it("changes with the nodes, the choices, the class and the context, not with the order", () => {
    const a = allocateNodes(
      graph,
      base,
      [1, 2].map((i) => graph.indexById.get(i * 100 + 1) as number),
    );
    expect(treeKeyOf(a, "x")).toBe(treeKeyOf({ ...a, allocated: new Set([...a.allocated].reverse()) }, "x"));
    expect(treeKeyOf(a, "x")).not.toBe(treeKeyOf(base, "x"));
    expect(treeKeyOf(a, "x")).not.toBe(treeKeyOf(a, "y"));
    expect(treeKeyOf(a, "x")).not.toBe(treeKeyOf({ ...a, classIndex: 1 }, "x"));
    const [first] = a.allocated;
    expect(treeKeyOf(a, "x")).not.toBe(
      treeKeyOf({ ...a, attributes: new Map([[first as number, "dexterity" as const]]) }, "x"),
    );
  });
});
