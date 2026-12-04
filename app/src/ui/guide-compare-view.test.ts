import { describe, expect, it } from "vitest";
import { OVER_TIME_WORDS } from "../engine/figure";
import { type BuildInfo, type SkillGroup, STAT_KEYS, type Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import {
  COMPARE_FOOTER,
  type CompareSide,
  compareInputOf,
  compareView,
  damageCell,
  guideSide,
  guideSkillName,
} from "./guide-compare-view";

const stats = (over: Partial<Stats> = {}): Stats =>
  ({
    ...Object.fromEntries(STAT_KEYS.map((k) => [k, 0])),
    TotalDPS: 12345,
    CombinedDPS: 0,
    TotalEHP: 50000,
    Life: 4000,
    EnergyShield: 300,
    FireResist: 75,
    ColdResist: 70,
    LightningResist: 60,
    ChaosResist: -20,
    DamageKind: "hit",
    ...over,
  }) as Stats;

const side = (over: Partial<CompareSide> = {}): CompareSide => ({
  className: "Tester",
  ascendancyName: "",
  level: 70,
  mainSkill: "Test Bolt",
  stats: stats(),
  ...over,
});

const input = (mine: Partial<CompareSide> = {}, guide: Partial<CompareSide> = {}) => ({
  mine: side(mine),
  guide: side(guide),
  assumed: null,
  trees: null,
});

describe("compareView rows", () => {
  it("lists the rows in the order of the plan, without any largest-hit row", () => {
    const view = compareView(input({}, { ascendancyName: "Tester's Path", stats: stats({ Life: 5000 }) }));
    expect(view.rows.map((r) => r.label)).toEqual([
      "Class",
      "Ascendancy",
      "Main skill",
      "Level",
      "Damage",
      "Effective hit points",
      "Life",
      "Energy Shield",
      "Fire resistance",
      "Cold resistance",
      "Lightning resistance",
      "Chaos resistance",
    ]);
    const row = (key: string) => view.rows.find((r) => r.key === key);
    expect(row("ascendancy")).toMatchObject({ mine: "None", guide: "Tester's Path" });
    expect(row("life")).toMatchObject({ mine: "4,000", guide: "5,000" });
    expect(row("ehp")?.mine).toBe("50,000");
    expect(row("fire")?.mine).toBe("75%");
    expect(row("chaos")?.mine).toBe("-20%");
  });

  it("shows a dash where a number is missing", () => {
    const view = compareView(
      input({}, { stats: stats({ Life: null, TotalDPS: null, CombinedDPS: null, FireResist: null }) }),
    );
    const row = (key: string) => view.rows.find((r) => r.key === key);
    expect(row("life")?.guide).toBe("-");
    expect(row("fire")?.guide).toBe("-");
    expect(row("damage")?.guide).toBe("-");
  });

  it("always carries the footer", () => {
    expect(compareView(input()).footer).toBe(COMPARE_FOOTER);
    expect(COMPARE_FOOTER).toContain("Nothing of the guide is kept: close this and it is gone.");
    expect(COMPARE_FOOTER).toContain("its own Path of Building 2 settings");
  });
});

describe("damageCell", () => {
  it("names the kind of the figure", () => {
    expect(damageCell(stats(), false)).toBe("12,345 (hit)");
    expect(damageCell(stats({ CombinedDPS: 8900, TotalDPS: 5000 }), false)).toBe(
      `8,900 (hit, ${OVER_TIME_WORDS})`,
    );
    expect(damageCell(stats({ DamageKind: "damage over time", CombinedDPS: 3200, TotalDPS: 0 }), false)).toBe(
      "3,200 (damage over time)",
    );
    expect(damageCell(stats({ DamageKind: "per minion", MinionLimit: 6, TotalDPS: 4100 }), false)).toBe(
      "4,100 (per minion, up to 6)",
    );
    expect(damageCell(stats({ DamageKind: null }), false)).toBe("12,345");
  });

  it("says that the guide's selected skill deals no damage", () => {
    expect(damageCell(stats({ TotalDPS: 0 }), true)).toBe(
      "0 (the skill the guide's code has selected deals no damage)",
    );
    expect(damageCell(stats({ TotalDPS: 0 }), false)).toBe("0 (hit)");
  });
});

describe("the Not like for like sentence", () => {
  it("is absent for alike builds with their own items", () => {
    expect(compareView(input()).notLikeForLike).toBeNull();
  });

  it("names each part on its own", () => {
    const assumed = { tierLabel: "Typical" };
    expect(compareView({ ...input(), assumed }).notLikeForLike).toBe(
      "These two builds differ in ways that change the numbers: your build wears assumed gear of the Typical tier, the guide's build wears its own items.",
    );
    expect(compareView(input({}, { level: 92 })).notLikeForLike).toBe(
      "These two builds differ in ways that change the numbers: the guide's build is level 92, yours is level 70.",
    );
    expect(compareView(input({}, { stats: stats({ DamageKind: "per minion" }) })).notLikeForLike).toBe(
      "These two builds differ in ways that change the numbers: the two damage figures are of different kinds (hit and per minion).",
    );
    const trees = { count: 4, versions: [], selectedTitle: "Final" };
    expect(compareView({ ...input(), trees }).notLikeForLike).toBe(
      'These two builds differ in ways that change the numbers: the guide\'s code holds 4 passive trees and the planner calculated the one it has selected ("Final").',
    );
    expect(compareView({ ...input(), trees: { ...trees, count: 1 } }).notLikeForLike).toBeNull();
    expect(compareView({ ...input(), trees: { ...trees, selectedTitle: null } }).notLikeForLike).toContain(
      "selected.",
    );
  });

  it("puts all parts together in order", () => {
    const view = compareView({
      mine: side(),
      guide: side({ level: 92, stats: stats({ DamageKind: "per minion" }) }),
      assumed: { tierLabel: "Typical" },
      trees: { count: 2, versions: [], selectedTitle: null },
    });
    expect(view.notLikeForLike).toBe(
      "These two builds differ in ways that change the numbers: your build wears assumed gear of the Typical tier, the guide's build wears its own items; the guide's build is level 92, yours is level 70; the two damage figures are of different kinds (hit and per minion); the guide's code holds 2 passive trees and the planner calculated the one it has selected.",
    );
  });
});

describe("the guide's main skill", () => {
  const group = (over: Partial<SkillGroup>): SkillGroup => ({
    index: 1,
    label: "Main 6L - swap after act 3",
    enabled: true,
    skills: ["Test Bolt", "Other"],
    ...over,
  });

  it("is the active skill, never the author's label, and is shortened", () => {
    expect(guideSkillName([group({ skills: ["Test Bolt"] })], 1)).toBe("Test Bolt");
    expect(guideSkillName([group({ skills: ["Meta", "Spell"] })], 1)).toBe("Meta, Spell");
    expect(guideSkillName([group({ skills: [] })], 1)).toBeNull();
    expect(guideSkillName([group({})], 2)).toBeNull();
    expect(guideSkillName([group({ skills: ["x".repeat(200)] })], 1)).toHaveLength(80);
  });

  it("makes the side of the table from the engine's answer", () => {
    const s = guideSide({
      className: "Tester",
      ascendancyName: "",
      level: 92,
      nodes: [],
      weaponSetNodes: {},
      attributeChoices: {},
      skillGroups: [group({})],
      mainSkillGroup: 1,
      stats: stats(),
      points: { extra: 0, freeNodes: [] },
    });
    expect(s).toMatchObject({ level: 92, mainSkill: "Test Bolt, Other" });
  });
});

describe("compareInputOf", () => {
  const graph = {
    classes: [{ name: "Tester" }],
    ascendancies: [{ name: "Tester's Path" }],
  } as unknown as TreeGraph;
  const state = { classIndex: 0, ascendancyIndex: 0, level: 80 } as unknown as BuildState;
  const g = (over: Partial<SkillGroup>): SkillGroup => ({
    index: 1,
    label: "Author label",
    enabled: true,
    skills: ["Guide Bolt"],
    ...over,
  });
  const answer = {
    build: {
      className: "Tester",
      ascendancyName: "",
      level: 92,
      nodes: [],
      weaponSetNodes: {},
      attributeChoices: {},
      skillGroups: [g({})],
      mainSkillGroup: 1,
      stats: stats({ Life: 9000 }),
    } as unknown as BuildInfo,
    trees: null,
  };

  it("names the guide's skill, not the author's label, and takes the left side from the screen", () => {
    const screenGroups = [g({ label: "My label", skills: ["Screen Bolt"] })];
    const out = compareInputOf(answer, stats({ Life: 4000 }), state, graph, screenGroups, 1, null);
    expect(out.guide.mainSkill).toBe("Guide Bolt");
    expect(out.guide.stats.Life).toBe(9000);
    expect(out.mine.stats.Life).toBe(4000);
    expect(out.mine.mainSkill).toBe("Screen Bolt");
    expect(out.mine.level).toBe(80);
    expect(out.mine.ascendancyName).toBe("Tester's Path");
    expect(out.assumed).toBeNull();
    expect(out.trees).toBeNull();
  });

  it("gives the tier label for assumed gear", () => {
    const out = compareInputOf(answer, stats(), state, graph, [], 1, { tier: "typical" });
    expect(out.assumed).toEqual({ tierLabel: "Typical" });
  });
});
