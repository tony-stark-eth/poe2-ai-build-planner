import { describe, expect, it } from "vitest";
import { statsOf } from "./fake";
import { createGoal } from "./goal";

const base = statsOf({
  TotalDPS: 100,
  TotalEHP: 200,
  Spirit: 5,
  FireResist: 75,
  ColdResist: 40,
  Str: 60,
  ReqStr: null,
  ReqDex: null,
  ReqInt: null,
  SpiritUnreserved: null,
});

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

  it("takes the requirement from the stats when PoB2 gives one, and the options otherwise", () => {
    const met = { ...base, Str: 60, ReqStr: 50 };
    const g = createGoal({ kind: "damage", requirements: { Str: 999, Dex: 0, Int: 0 } }, met);
    expect(g.violations(met)).toEqual([]);
    expect(g.violations({ ...met, ReqStr: 60 })).toEqual([]);
    expect(g.violations({ ...met, ReqStr: 61 })).toEqual(["Str below requirement"]);
    expect(g.violations({ ...met, Str: 49 })).toEqual(["Str below requirement"]);
    // a null `have` is no violation
    expect(g.violations({ ...met, Str: null })).toEqual([]);
    // the requirement the candidate does not carry comes from the options
    const mixed = createGoal({ kind: "damage", requirements: { Str: 55, Dex: 0, Int: 0 } }, base);
    expect(mixed.violations({ ...base, Str: 54 })).toEqual(["Str below requirement"]);
    expect(mixed.violations({ ...base, Str: 54, ReqStr: 10 })).toEqual([]);
  });

  it("lets a build that misses a requirement stay as bad as it is, but not get worse", () => {
    const short = { ...base, Str: 40, ReqStr: 50, Dex: 20, ReqDex: 10 };
    const g = createGoal({ kind: "damage" }, short);
    expect(g.violations(short)).toEqual([]);
    expect(g.violations({ ...short, Str: 45 })).toEqual([]);
    expect(g.violations({ ...short, Str: 39 })).toEqual(["Str below requirement"]);
    expect(g.violations({ ...short, ReqStr: 51 })).toEqual(["Str below requirement"]);
    // met requirements must stay met
    expect(g.violations({ ...short, Dex: 9 })).toEqual(["Dex below requirement"]);
  });

  it("uses unreserved spirit when both sides have it, with the same floor rule", () => {
    const g = createGoal({ kind: "damage" }, { ...base, SpiritUnreserved: 3 });
    expect(g.violations({ ...base, SpiritUnreserved: 0 })).toEqual([]);
    expect(g.violations({ ...base, SpiritUnreserved: -1 })).toEqual(["Spirit overdrawn"]);
    // the plain figure is not looked at while unreserved spirit is there
    expect(g.violations({ ...base, Spirit: -9, SpiritUnreserved: 0 })).toEqual([]);
    // a candidate without it falls back to the plain figure
    expect(g.violations({ ...base, Spirit: -1, SpiritUnreserved: null })).toEqual(["Spirit overdrawn"]);
    const over = createGoal({ kind: "damage" }, { ...base, SpiritUnreserved: -2 });
    expect(over.violations({ ...base, SpiritUnreserved: -2 })).toEqual([]);
    expect(over.violations({ ...base, SpiritUnreserved: -3 })).toEqual(["Spirit overdrawn"]);
  });

  describe("keep", () => {
    const sides = { ...base, CombinedDPS: 1000 };
    it("keeps a share of the defence for a damage goal", () => {
      const g = createGoal({ kind: "damage", keep: 0.9 }, base);
      expect(g.violations({ ...base, TotalEHP: 180 })).toEqual([]);
      expect(g.violations({ ...base, TotalEHP: 179 })).toEqual(["Defence falls too far"]);
      expect(g.score({ ...base, TotalDPS: 500, TotalEHP: 100 })).toBeNull();
      // damage may fall for a damage goal's own reasons only through its score
      expect(g.violations({ ...base, TotalDPS: 1 })).toEqual([]);
    });

    it("keeps a share of the damage for a defence goal, with the damage figure of the goal", () => {
      const g = createGoal({ kind: "defence", keep: 0.9 }, base);
      expect(g.violations({ ...base, TotalDPS: 90 })).toEqual([]);
      expect(g.violations({ ...base, TotalDPS: 89 })).toEqual(["Damage falls too far"]);
      const combined = createGoal({ kind: "defence", damageKey: "CombinedDPS", keep: 0.5 }, sides);
      expect(combined.violations({ ...sides, CombinedDPS: 499 })).toEqual(["Damage falls too far"]);
      expect(combined.violations({ ...sides, CombinedDPS: 500, TotalDPS: 1 })).toEqual([]);
    });

    it("measures the floor against the figures of another build when given, but never above the start's own", () => {
      // a tree that starts from another round's tree: the other side stays a share of the build on screen
      const screen = { ...base, TotalEHP: 400 };
      const high = createGoal(
        { kind: "damage", keep: 0.9, keepReference: screen },
        { ...base, TotalEHP: 380 },
      );
      expect(high.violations({ ...base, TotalEHP: 360 })).toEqual([]);
      expect(high.violations({ ...base, TotalEHP: 359 })).toEqual(["Defence falls too far"]);
      // the fit lowered the start below the share: it may not fall further, and the start itself is acceptable
      const low = createGoal(
        { kind: "damage", keep: 0.9, keepReference: screen },
        { ...base, TotalEHP: 300 },
      );
      expect(low.violations({ ...base, TotalEHP: 300 })).toEqual([]);
      expect(low.violations({ ...base, TotalEHP: 299 })).toEqual(["Defence falls too far"]);
      const own = createGoal({ kind: "damage", keep: 0.9 }, { ...base, TotalEHP: 200 });
      expect(own.violations({ ...base, TotalEHP: 180 })).toEqual([]);
    });

    it("has no floor without a base figure, with a base of zero, or for the balanced goal", () => {
      expect(
        createGoal({ kind: "damage", keep: 0.9 }, { ...base, TotalEHP: null }).violations({
          ...base,
          TotalEHP: 0,
        }),
      ).toEqual([]);
      expect(
        createGoal({ kind: "damage", keep: 0.9 }, { ...base, TotalEHP: 0 }).violations({
          ...base,
          TotalEHP: 0,
        }),
      ).toEqual([]);
      expect(
        createGoal({ kind: "balanced", keep: 0.9 }, base).violations({ ...base, TotalEHP: 1, TotalDPS: 1 }),
      ).toEqual([]);
      expect(createGoal({ kind: "damage" }, base).violations({ ...base, TotalEHP: 1 })).toEqual([]);
      // a candidate without the figure is no violation
      expect(createGoal({ kind: "damage", keep: 0.9 }, base).violations({ ...base, TotalEHP: null })).toEqual(
        [],
      );
    });
  });
});
