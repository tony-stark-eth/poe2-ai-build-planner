import { describe, expect, it } from "vitest";
import type { RulesData } from "../engine/rules-pack";
import type { CampaignFact, CampaignFile } from "../rules/campaign";
import {
  ASCENDANCY_FIRST_STEP,
  ASCENDANCY_STEP_LEVELS,
  actOfLevel,
  checkpointLevels,
  mapsStart,
  pointsAtLevel,
  withSpanSteps,
} from "./checkpoints";

// Invented numbers throughout; nothing here is the game's data.
const rules: RulesData = {
  levels: { maxLevel: 50, passivePointsPerLevel: 2 },
  questRewards: {
    entries: [
      { act: 1, areaLevel: 5, weaponSetPoints: 0 },
      { act: 1, areaLevel: 8, weaponSetPoints: 3 },
      { act: 2, areaLevel: 20, weaponSetPoints: 3 },
      { act: 2, areaLevel: 20, weaponSetPoints: 1 },
    ],
  },
};

const fact = (id: string, values: Record<string, number>): CampaignFact => ({
  id,
  topic: id.startsWith("acts") ? "acts" : "ascendancy",
  statement: "invented",
  values,
  source: "invented",
  sourcePatch: "not stated",
  sourceDate: "not shown",
});

const campaign = (extra: CampaignFact[] = []): CampaignFile => ({
  gameVersion: "9.9.9",
  treeVersion: "9_9",
  checked: "2000-01-01",
  facts: [
    fact("acts.act1", { firstAreaLevel: 1, lastAreaLevel: 7 }),
    fact("acts.act2", { firstAreaLevel: 8, lastAreaLevel: 18 }),
    fact("acts.act3", { firstAreaLevel: 19, lastAreaLevel: 26 }),
    fact("acts.order", { acts: 3 }),
    fact("ascendancy.sekhemasentrance", { act: 2, areaLevel: 12, keyDropLevel: 13 }),
    fact("ascendancy.structure", { steps: 4, pointsPerStep: 2, total: 8 }),
    ...extra,
  ],
  unconfirmed: [],
});

describe("checkpointLevels", () => {
  it("gives the end of each act, then the full tens above the last one, with the build's level last", () => {
    expect(checkpointLevels(rules, campaign(), 50)).toEqual([
      { level: 7, label: "End of Act 1", act: 1 },
      { level: 18, label: "End of Act 2", act: 2 },
      { level: 26, label: "End of Act 3", act: 3 },
      { level: 30, label: "Level 30" },
      { level: 40, label: "Level 40" },
      { level: 50, label: "Level 50" },
    ]);
  });

  it("adds the level where maps start, with the waystone tiers, and keeps its label on a full ten", () => {
    const maps = { firstTier: 1, firstAreaLevel: 33, lastTier: 9, lastAreaLevel: 41 };
    const withMaps = campaign([fact("endgame.waystonetier", maps)]);
    expect(checkpointLevels(rules, withMaps, 50).map((c) => `${c.level} ${c.label}`)).toEqual([
      "7 End of Act 1",
      "18 End of Act 2",
      "26 End of Act 3",
      "30 Level 30",
      "33 Start of maps",
      "40 Level 40",
      "50 Level 50",
    ]);
    expect(checkpointLevels(rules, withMaps, 50).find((c) => c.level === 33)?.maps).toEqual(maps);
    const onTen = campaign([fact("endgame.waystonetier", { ...maps, firstAreaLevel: 40 })]);
    expect(checkpointLevels(rules, onTen, 50).find((c) => c.level === 40)?.label).toBe("Start of maps");
    // a build that ends where maps start keeps the label; one below it has no such step
    expect(checkpointLevels(rules, withMaps, 33).at(-1)?.label).toBe("Start of maps");
    expect(checkpointLevels(rules, withMaps, 32).some((c) => c.maps)).toBe(false);
    // no step when the facts lack a number or put the start inside the acts
    expect(
      mapsStart(campaign([fact("endgame.waystonetier", { firstTier: 1, firstAreaLevel: 33 })])),
    ).toBeNull();
    const inside = campaign([fact("endgame.waystonetier", { ...maps, firstAreaLevel: 20 })]);
    expect(checkpointLevels(rules, inside, 50).some((c) => c.maps)).toBe(false);
    expect(mapsStart(null)).toBeNull();
  });

  it("drops higher levels and ends at the build's level", () => {
    expect(checkpointLevels(rules, campaign(), 35)).toEqual([
      { level: 7, label: "End of Act 1", act: 1 },
      { level: 18, label: "End of Act 2", act: 2 },
      { level: 26, label: "End of Act 3", act: 3 },
      { level: 30, label: "Level 30" },
      { level: 35, label: "Level 35" },
    ]);
  });

  it("ends at the act end when the build's level is that act end", () => {
    const list = checkpointLevels(rules, campaign(), 18);
    expect(list.at(-1)).toEqual({ level: 18, label: "End of Act 2", act: 2 });
    expect(list.map((c) => c.level)).toEqual([7, 18]);
  });

  it("gives the level itself for a build below the first act end", () => {
    // inside the campaign the build's own level carries the act it lies in, for its resistance penalty
    expect(checkpointLevels(rules, campaign(), 4)).toEqual([{ level: 4, label: "Level 4", act: 1 }]);
  });

  it("gives every full ten without campaign facts", () => {
    expect(checkpointLevels(rules, null, 45)).toEqual([
      { level: 10, label: "Level 10" },
      { level: 20, label: "Level 20" },
      { level: 30, label: "Level 30" },
      { level: 40, label: "Level 40" },
      { level: 45, label: "Level 45" },
    ]);
  });

  it("keeps the label of an act end that is also a full ten", () => {
    const c = campaign();
    c.facts[1] = fact("acts.act2", { firstAreaLevel: 8, lastAreaLevel: 20 });
    expect(checkpointLevels(rules, c, 30).find((x) => x.level === 20)?.label).toBe("End of Act 2");
  });

  it("never goes above the highest level of the rules and has no duplicates", () => {
    const list = checkpointLevels(rules, campaign(), 99);
    expect(list.at(-1)?.level).toBe(50);
    expect(new Set(list.map((c) => c.level)).size).toBe(list.length);
  });
});

describe("pointsAtLevel", () => {
  it("counts a point per level above 1 and the quest points of the areas reached", () => {
    expect(pointsAtLevel(rules, campaign(), 1).passive).toBe(0);
    expect(pointsAtLevel(rules, campaign(), 7).passive).toBe(12);
    expect(pointsAtLevel(rules, campaign(), 8).passive).toBe(14 + 3);
    expect(pointsAtLevel(rules, campaign(), 20).passive).toBe(38 + 3 + 3 + 1);
  });

  it("gives 2 ascendancy points from the first trial, then the assumed steps, each named", () => {
    expect(pointsAtLevel(rules, campaign(), 11)).toMatchObject({ ascendancy: 0, assumed: [] });
    const first = pointsAtLevel(rules, campaign(), 12);
    expect(first).toMatchObject({ ascendancy: 2, assumed: [] });
    const act3 = pointsAtLevel(rules, campaign(), 26);
    expect(act3.ascendancy).toBe(4);
    expect(act3.assumed).toHaveLength(1);
    expect(act3.assumed[0]).toContain("assumed at level 26 (end of Act 3)");
    expect(act3.assumed[0]).toContain("unconfirmed");
    expect(pointsAtLevel(rules, campaign(), 65).ascendancy).toBe(6);
    const top = pointsAtLevel(rules, campaign(), 75);
    expect(top.ascendancy).toBe(8);
    expect(top.assumed).toHaveLength(3);
  });

  it("never gives more than the total the facts name", () => {
    const c = campaign();
    c.facts = c.facts.map((f) =>
      f.id === "ascendancy.structure" ? fact(f.id, { pointsPerStep: 2, total: 5 }) : f,
    );
    expect(pointsAtLevel(rules, c, 100).ascendancy).toBe(5);
  });

  it("keeps the step levels in one constant", () => {
    expect(ASCENDANCY_STEP_LEVELS).toHaveLength(3);
  });

  it("gives no ascendancy points and says why without campaign facts", () => {
    const r = pointsAtLevel(rules, null, 30);
    expect(r.ascendancy).toBe(0);
    expect(r.assumed).toHaveLength(1);
    expect(r.assumed[0]).toContain("no campaign facts");
    expect(r.passive).toBe(58 + 3 + 3 + 1);
  });

  it("assumes the first two points at the end of the named act when the facts lack the first trial, and says so", () => {
    const c = campaign();
    c.facts = c.facts.filter((f) => f.id !== "ascendancy.sekhemasentrance");
    // before the act ends nothing is counted, and nothing is assumed either
    expect(pointsAtLevel(rules, c, 17)).toMatchObject({ ascendancy: 0, assumed: [] });
    const first = pointsAtLevel(rules, c, 18);
    expect(first.ascendancy).toBe(2);
    expect(first.assumed).toHaveLength(1);
    expect(first.assumed[0]).toContain("assumed at level 18 (about the end of Act 2)");
    expect(first.assumed[0]).toContain("do not give the level of the first ascendancy trial");
    // then the steps after it, as with the entrance named
    const later = pointsAtLevel(rules, c, 30);
    expect(later.ascendancy).toBe(4);
    expect(later.assumed).toHaveLength(2);
    expect(later.assumed[1]).toContain("end of Act 3");
    expect(pointsAtLevel(rules, c, 75).ascendancy).toBe(8);
  });

  it("falls back to the assumed levels when the facts give neither the entrance nor the levels of the acts (1.0)", () => {
    const c = campaign();
    c.facts = c.facts.filter((f) => !/^acts\.act\d/.test(f.id) && f.id !== "ascendancy.sekhemasentrance");
    expect(pointsAtLevel(rules, c, 21)).toMatchObject({ ascendancy: 0, assumed: [] });
    const first = pointsAtLevel(rules, c, 22);
    expect(first.ascendancy).toBe(2);
    expect(first.assumed[0]).toContain(
      `assumed at level ${ASCENDANCY_FIRST_STEP.level} (about the end of Act 2)`,
    );
    // at level 60 (the phone flow's build): the first step and Act 3, not the level-65 step
    const at60 = pointsAtLevel(rules, c, 60);
    expect(at60.ascendancy).toBe(4);
    expect(at60.assumed).toHaveLength(2);
    expect(at60.assumed[1]).toContain("assumed at level 45 (end of Act 3)");
    expect(pointsAtLevel(rules, c, 75).ascendancy).toBe(8);
  });

  it("does not count ascendancy points without campaign facts", () => {
    expect(pointsAtLevel(rules, null, 60).ascendancy).toBe(0);
  });

  it("names the act of the fallback in one constant", () => {
    expect(ASCENDANCY_FIRST_STEP).toEqual({ act: 2, level: 22 });
  });

  it("takes the assumed level for an act step the facts cannot place", () => {
    const c = campaign();
    c.facts = c.facts.filter((f) => f.id !== "acts.act3");
    expect(pointsAtLevel(rules, c, 44).ascendancy).toBe(2);
    expect(pointsAtLevel(rules, c, 60).ascendancy).toBe(4);
  });
});

describe("withSpanSteps", () => {
  // Acts end at 7, 18 and 26; the build is level 50. The skills: Spark 1 to 5, Drain 6 to 13, Fusillade 14 to 35.
  const base = checkpointLevels(rules, campaign(), 50);
  const spans = [
    { from: 1, to: 5, name: "Spark" },
    { from: 6, to: 13, name: "Drain" },
    { from: 14, to: 35, name: "Fusillade" },
  ];

  it("gives every span that does not end at a step a step of its own, in level order", () => {
    const steps = withSpanSteps(base, spans);
    expect(steps.map((c) => `${c.level} ${c.label}`)).toEqual([
      "5 Levels 1 to 5: Spark",
      "7 End of Act 1",
      "13 Levels 8 to 13: Drain",
      "18 End of Act 2",
      "26 End of Act 3",
      "30 Level 30",
      "35 Levels 31 to 35: Fusillade",
      "40 Level 40",
      "50 Level 50",
    ]);
  });

  it("names the act a span step lies in and leaves the steps that exist as they are", () => {
    const steps = withSpanSteps(base, spans);
    expect(steps.find((c) => c.level === 5)).toMatchObject({ standInStep: true, inAct: 1 });
    expect(steps.find((c) => c.level === 13)).toMatchObject({ standInStep: true, inAct: 2 });
    expect(steps.find((c) => c.level === 35)?.inAct).toBeUndefined();
    expect(steps.find((c) => c.level === 7)).toEqual(base.find((c) => c.level === 7));
    // a span that ends at an act's end adds nothing
    expect(withSpanSteps(base, [{ from: 1, to: 18, name: "X" }])).toEqual(base);
  });

  it("adds nothing for no span, and none for a span that reaches the last step", () => {
    expect(withSpanSteps(base, [])).toEqual(base);
    expect(withSpanSteps(base, [{ from: 40, to: 60, name: "X" }])).toEqual(base);
  });

  it("writes a single level without 'to'", () => {
    expect(withSpanSteps(base, [{ from: 3, to: 3, name: "X" }])[0]?.label).toBe("Level 3: X");
  });
});

describe("actOfLevel", () => {
  it("is the first act whose last area level is not below the level; null after the last act and without facts", () => {
    // acts end at 7, 18 and 26
    expect([1, 7, 8, 18, 19, 26].map((l) => actOfLevel(campaign(), l))).toEqual([1, 1, 2, 2, 3, 3]);
    expect(actOfLevel(campaign(), 27)).toBeNull();
    expect(actOfLevel(null, 5)).toBeNull();
  });
});
