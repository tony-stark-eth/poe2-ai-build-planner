import { describe, expect, it } from "vitest";
import type { RulesData } from "../engine/rules-pack";
import type { CampaignFact, CampaignFile } from "../rules/campaign";
import { ASCENDANCY_STEP_LEVELS, checkpointLevels, pointsAtLevel } from "./checkpoints";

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
    expect(checkpointLevels(rules, campaign(), 4)).toEqual([{ level: 4, label: "Level 4" }]);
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

  it("says so when the facts lack the first trial", () => {
    const c = campaign();
    c.facts = c.facts.filter((f) => f.id !== "ascendancy.sekhemasentrance");
    const r = pointsAtLevel(rules, c, 30);
    expect(r.ascendancy).toBe(0);
    expect(r.assumed[0]).toContain("do not give the level");
  });

  it("skips an act step the facts cannot place", () => {
    const c = campaign();
    c.facts = c.facts.filter((f) => f.id !== "acts.act3");
    expect(pointsAtLevel(rules, c, 60).ascendancy).toBe(2);
  });
});
