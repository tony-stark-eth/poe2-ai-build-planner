import { describe, expect, it } from "vitest";
import { statsOf } from "./fake";
import { differingStats } from "./verify";

describe("differingStats", () => {
  it("names the stats that differ by more than rounding", () => {
    const a = statsOf({ TotalDPS: 1000, Life: 1536, Mana: 100 });
    const b = statsOf({ TotalDPS: 800, Life: 1536, Mana: 100 + 1e-12 });
    expect(differingStats(a, b)).toEqual(["TotalDPS"]);
    expect(differingStats(a, a)).toEqual([]);
  });

  it("counts a missing number against a present one as a difference", () => {
    const a = { ...statsOf({}), Ward: null };
    expect(differingStats(a, statsOf({}))).toEqual(["Ward"]);
  });
});
