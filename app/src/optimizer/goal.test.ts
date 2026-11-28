import { describe, expect, it } from "vitest";
import { statsOf } from "./fake";
import { createGoal } from "./goal";

const base = statsOf({ TotalDPS: 100, TotalEHP: 200, Spirit: 5, FireResist: 75, ColdResist: 40, Str: 60 });

describe("goal", () => {
  it("scores damage and defence relative to the base build", () => {
    const damage = createGoal({ kind: "damage" }, base);
    const defence = createGoal({ kind: "defence" }, base);
    expect(damage.score(base)).toBe(1);
    expect(damage.score({ ...base, TotalDPS: 150 })).toBe(1.5);
    expect(defence.score({ ...base, TotalEHP: 100 })).toBe(0.5);
  });

  it("balanced is the product of both ratios", () => {
    const g = createGoal({ kind: "balanced" }, base);
    expect(g.score({ ...base, TotalDPS: 200, TotalEHP: 300 })).toBeCloseTo(3);
  });

  it("uses CombinedDPS when asked", () => {
    const g = createGoal({ kind: "damage", damageKey: "CombinedDPS" }, { ...base, CombinedDPS: 10 });
    expect(g.score({ ...base, CombinedDPS: 30 })).toBe(3);
  });

  it("is null when the figure is missing", () => {
    expect(createGoal({ kind: "damage" }, base).score({ ...base, TotalDPS: null })).toBeNull();
    expect(createGoal({ kind: "balanced" }, base).score({ ...base, TotalEHP: null })).toBeNull();
  });

  it("rejects a candidate that breaks a hard constraint", () => {
    const g = createGoal({ kind: "damage", requirements: { Str: 55, Dex: 0, Int: 0 } }, base);
    expect(g.score({ ...base, TotalDPS: 500, Str: 50 })).toBeNull();
    expect(g.violations({ ...base, Str: 50 })).toEqual(["Str below requirement"]);
    expect(g.violations({ ...base, Spirit: -1 })).toEqual(["Spirit overdrawn"]);
    // Capped resistance may not fall; a resistance below the cap may.
    expect(g.violations({ ...base, FireResist: 70 })).toEqual(["FireResist falls below its maximum"]);
    expect(g.violations({ ...base, ColdResist: 10 })).toEqual([]);
    expect(g.violations(base)).toEqual([]);
  });
});
