import { describe, expect, it } from "vitest";
import type { SkillInfo } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import {
  chooseStandIn,
  lastStepIn,
  levelGroups,
  measureCount,
  STAND_IN_GAIN,
  spansToCalculate,
  standInAt,
  standInPool,
  supportSocketsAt,
  usableLevel,
} from "./stand-in";

// Invented skills; nothing here is the game's.
const skill = (id: string, over: Partial<SkillInfo> = {}): SkillInfo => ({
  id,
  name: id.toUpperCase(),
  gemType: "Spell",
  tags: [],
  weaponTypes: [],
  minLevel: 1,
  attribute: "int",
  attributes: ["int"],
  ...over,
});

const row = (id: string, figure: number, over: Partial<RankRow> = {}): RankRow => ({
  id,
  name: id.toUpperCase(),
  gemType: "Spell",
  role: "damage",
  figure,
  damageKind: "hit",
  minionLimit: null,
  castTime: 1,
  reach: ["area"],
  needs: [],
  description: null,
  allMinions: null,
  ehp: null,
  weapon: null,
  ...over,
});

const main = skill("main", { minLevel: 20 });

/** A measure over a table of figures by level and id; records what it was asked. */
function fakeMeasure(
  figures: Record<number, Record<string, number>>,
  over: Record<string, Partial<RankRow>> = {},
) {
  const asked: Array<{ level: number; ids: string[] }> = [];
  const measure = async (level: number, ids: readonly string[]): Promise<RankRow[]> => {
    asked.push({ level, ids: [...ids] });
    return ids.map((id) => row(id, figures[level]?.[id] ?? 0, over[id] ?? {}));
  };
  return { measure, asked };
}

describe("standInPool", () => {
  it("keeps skills with the same main attributes, a fitting weapon and a lower first level, in level then name order", () => {
    const all = [
      main,
      skill("late", { minLevel: 25 }),
      skill("b", { minLevel: 5 }),
      skill("a", { minLevel: 5 }),
      skill("c", { minLevel: 1 }),
      skill("dex", { minLevel: 1, attribute: "dex", attributes: ["dex"] }),
      skill("both", { minLevel: 1, attributes: ["dex", "int"] }),
      skill("bow", { minLevel: 1, weaponTypes: ["Bow"] }),
    ];
    expect(standInPool(main, all).map((s) => s.id)).toEqual(["c", "a", "b"]);
  });

  it("matches weapons: a restricted candidate needs a type the main skill takes", () => {
    const sword = skill("sword-main", { minLevel: 20, weaponTypes: ["Sword", "Axe"] });
    const all = [
      sword,
      skill("free"),
      skill("axe", { weaponTypes: ["Axe"] }),
      skill("bow", { weaponTypes: ["Bow"] }),
      skill("mixed", { weaponTypes: ["Bow", "Sword"] }),
    ];
    expect(standInPool(sword, all).map((s) => s.id)).toEqual(["axe", "free", "mixed"].sort());
  });

  it("is empty when the main skill is usable from the first level; a first level of 0 counts as 1", () => {
    const first = skill("first", { minLevel: 0 });
    expect(usableLevel(first)).toBe(1);
    expect(standInPool(first, [first, skill("x", { minLevel: 0 })])).toEqual([]);
    expect(standInPool(skill("m", { minLevel: 1 }), [skill("x", { minLevel: 0 })])).toEqual([]);
    expect(standInPool(skill("m", { minLevel: 5 }), [skill("x", { minLevel: 0 })]).map((s) => s.id)).toEqual([
      "x",
    ]);
  });

  it("counts the builds the choice measures: every candidate once and the held skill with each later group", () => {
    const pool = [
      skill("a", { minLevel: 1 }),
      skill("b", { minLevel: 1 }),
      skill("c", { minLevel: 8 }),
      skill("d", { minLevel: 12 }),
    ];
    expect(levelGroups(pool).map((g) => [g.level, g.skills.length])).toEqual([
      [1, 2],
      [8, 1],
      [12, 1],
    ]);
    expect(measureCount(pool)).toBe(6);
    expect(measureCount([])).toBe(0);
  });
});

describe("chooseStandIn", () => {
  it("takes the best candidate of the first group and ends the span where the main skill becomes usable", async () => {
    const all = [main, skill("a"), skill("b")];
    const { measure, asked } = fakeMeasure({ 1: { a: 10, b: 15 } });
    expect(await chooseStandIn(main, all, measure, null)).toEqual([{ from: 1, to: 19, id: "b", name: "B" }]);
    expect(asked).toEqual([{ level: 1, ids: ["a", "b"] }]);
  });

  it("measures each later group together with the skill held, and changes only for at least the gain", async () => {
    const all = [main, skill("a"), skill("b", { minLevel: 6 }), skill("c", { minLevel: 12 })];
    const { measure, asked } = fakeMeasure({
      1: { a: 100 },
      6: { a: 100, b: 100 * STAND_IN_GAIN - 1 },
      12: { a: 100, c: 100 * STAND_IN_GAIN },
    });
    const spans = await chooseStandIn(main, all, measure, null);
    expect(asked.map((x) => [x.level, x.ids])).toEqual([
      [1, ["a"]],
      [6, ["b", "a"]],
      [12, ["c", "a"]],
    ]);
    // b is just short of the gain, c reaches it exactly
    expect(spans).toEqual([
      { from: 1, to: 11, id: "a", name: "A" },
      { from: 12, to: 19, id: "c", name: "C" },
    ]);
  });

  it("measures the held skill again at each level: it may have grown past a later candidate", async () => {
    const all = [main, skill("a"), skill("b", { minLevel: 6 })];
    const { measure } = fakeMeasure({ 1: { a: 10 }, 6: { a: 500, b: 100 } });
    expect(await chooseStandIn(main, all, measure, null)).toEqual([{ from: 1, to: 19, id: "a", name: "A" }]);
  });

  it("lets the name decide between equal candidates and keeps the earlier skill on a tie", async () => {
    const all = [
      main,
      skill("y", { name: "Beta" }),
      skill("x", { name: "Alpha" }),
      skill("z", { minLevel: 5, name: "Aardvark" }),
    ];
    const { measure } = fakeMeasure({ 1: { x: 10, y: 10 }, 5: { x: 10, z: 10 } });
    const spans = await chooseStandIn(main, all, measure, null);
    expect(spans).toEqual([{ from: 1, to: 19, id: "x", name: "X" }]);
  });

  it("sets aside candidates that need preparation or hit one enemy, with the rule of the best build", async () => {
    const all = [main, skill("prep"), skill("single"), skill("plain"), skill("fact")];
    const { measure } = fakeMeasure(
      { 1: { prep: 900, single: 800, plain: 10, fact: 700 } },
      { prep: { needs: ["corpse"] }, single: { reach: [] }, fact: { description: "Invented text." } },
    );
    const facts = {
      gameVersion: "x",
      treeVersion: "x",
      checked: "2000-01-01",
      facts: [{ skill: "FACT", statement: "s", source: "s" }],
    };
    const spans = await chooseStandIn(main, all, measure, facts);
    expect(spans.map((s) => s.id)).toEqual(["plain"]);
  });

  it("skips a group without a damage figure and starts later", async () => {
    const all = [main, skill("a"), skill("b", { minLevel: 8 })];
    const { measure } = fakeMeasure({ 1: { a: 0 }, 8: { b: 5 } });
    expect(await chooseStandIn(main, all, measure, null)).toEqual([{ from: 8, to: 19, id: "b", name: "B" }]);
  });

  it("is empty when no candidate gives a figure or the pool is empty, and then measures nothing", async () => {
    const none = fakeMeasure({});
    expect(await chooseStandIn(main, [main, skill("a")], none.measure, null)).toEqual([]);
    const empty = fakeMeasure({});
    expect(await chooseStandIn(main, [main], empty.measure, null)).toEqual([]);
    expect(empty.asked).toEqual([]);
  });

  it("counts a per-minion skill by its figure for all minions", async () => {
    const all = [main, skill("a"), skill("minions")];
    const { measure } = fakeMeasure(
      { 1: { a: 50, minions: 5 } },
      { minions: { damageKind: "per minion", minionLimit: 4, allMinions: 80, reach: [] } },
    );
    expect((await chooseStandIn(main, all, measure, null))[0]?.id).toBe("minions");
  });

  it("gives the same spans for the same measures whatever order the skills come in", async () => {
    const all = [main, skill("a"), skill("b"), skill("c", { minLevel: 9 })];
    const figures = { 1: { a: 10, b: 30 }, 9: { b: 30, c: 31 } };
    const one = await chooseStandIn(main, all, fakeMeasure(figures).measure, null);
    const two = await chooseStandIn(main, [...all].reverse(), fakeMeasure(figures).measure, null);
    expect(two).toEqual(one);
  });
});

describe("standInAt", () => {
  const spans = [
    { from: 3, to: 9, id: "a", name: "A" },
    { from: 10, to: 19, id: "b", name: "B" },
  ];
  it("finds the span that holds the level, and nothing before, between or after the spans", () => {
    expect(standInAt(spans, 2)).toBeNull();
    expect(standInAt(spans, 3)?.id).toBe("a");
    expect(standInAt(spans, 9)?.id).toBe("a");
    expect(standInAt(spans, 10)?.id).toBe("b");
    expect(standInAt(spans, 19)?.id).toBe("b");
    expect(standInAt(spans, 20)).toBeNull();
    expect(standInAt([], 5)).toBeNull();
  });
});

describe("the span rule for Support Gems", () => {
  const spans = [
    { from: 1, to: 5, id: "a", name: "A" },
    { from: 6, to: 13, id: "b", name: "B" },
    { from: 14, to: 40, id: "c", name: "C" },
  ];

  it("finds the last step a span holds", () => {
    expect(lastStepIn(spans[2] as (typeof spans)[number], [15, 30, 45])).toBe(30);
    expect(lastStepIn(spans[0] as (typeof spans)[number], [15, 30, 45])).toBeNull();
    // the borders count
    expect(lastStepIn({ from: 6, to: 13 }, [6, 13])).toBe(13);
  });

  it("calculates the spans without a step, each once, and none of the others", () => {
    const sockets = () => 2;
    expect(spansToCalculate(spans, [15, 30, 45], sockets)).toEqual([0, 1]);
    expect(spansToCalculate(spans, [3, 8, 15], sockets)).toEqual([]);
    expect(spansToCalculate(spans, [], sockets)).toEqual([0, 1, 2]);
    expect(spansToCalculate([], [15], sockets)).toEqual([]);
  });

  it("calculates nothing for a span at a level without a socket, and does for one the rules do not name", () => {
    expect(spansToCalculate(spans, [], (l) => (l < 14 ? 0 : 2))).toEqual([2]);
    expect(spansToCalculate(spans, [], () => null)).toEqual([0, 1, 2]);
  });

  it("reads the sockets from the engine's rules", () => {
    const rules = {
      assumptions: {
        supportSockets: [
          { fromLevel: 1, toLevel: 29, value: 2 },
          { fromLevel: 30, toLevel: 100, value: 3 },
        ],
      },
    };
    expect(supportSocketsAt(rules, 1)).toBe(2);
    expect(supportSocketsAt(rules, 29)).toBe(2);
    expect(supportSocketsAt(rules, 30)).toBe(3);
    expect(supportSocketsAt(rules, 101)).toBeNull();
    expect(supportSocketsAt({}, 5)).toBeNull();
    expect(supportSocketsAt(null, 5)).toBeNull();
  });
});
