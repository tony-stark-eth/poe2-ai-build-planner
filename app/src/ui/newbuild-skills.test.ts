import { describe, expect, it } from "vitest";
import type { SkillInfo } from "../engine/protocol";
import type { SkillFactsFile } from "../rules/skill-facts";
import type { TreeGraph } from "../tree/model";
import {
  capRows,
  factLine,
  filterSkills,
  fits,
  mainAttributes,
  needsText,
  newBuildClasses,
  offeredSkills,
  pickable,
  rowTags,
  sortSkills,
  visibleSkills,
} from "./newbuild-skills";

const skill = (name: string, over: Partial<SkillInfo> = {}): SkillInfo => ({
  id: name,
  name,
  gemType: "Spell",
  tags: [],
  weaponTypes: [],
  minLevel: 1,
  attribute: null,
  ...over,
});

const list = [
  skill("Zeta Bolt", { tags: ["Fire", "Projectile"] }),
  skill("Alpha Slash", { gemType: "Attack", tags: ["Melee"] }),
  skill("Gamma Shot", { gemType: "Attack", tags: ["Bow", "Projectile"], minLevel: 20 }),
  skill("Beta Aura", { gemType: "Buff", tags: ["Aura"] }),
  skill("Null Kind", { gemType: null }),
];

describe("new build skills", () => {
  it("offers attacks and spells only", () => {
    expect(offeredSkills(list).map((s) => s.name)).toEqual(["Zeta Bolt", "Alpha Slash", "Gamma Shot"]);
  });

  it("needs every word in the name or a tag, ignoring case", () => {
    expect(filterSkills(list, "fire").map((s) => s.name)).toEqual(["Zeta Bolt"]);
    expect(filterSkills(list, "BOW projectile").map((s) => s.name)).toEqual(["Gamma Shot"]);
    expect(filterSkills(list, "alpha melee").map((s) => s.name)).toEqual(["Alpha Slash"]);
    expect(filterSkills(list, "fire bow")).toEqual([]);
    expect(filterSkills(list, "  ")).toHaveLength(list.length);
  });

  it("sorts usable skills first, then those from a higher level, each by name", () => {
    const offered = offeredSkills(list);
    expect(sortSkills(offered, 1).map((s) => s.name)).toEqual(["Alpha Slash", "Zeta Bolt", "Gamma Shot"]);
    expect(sortSkills(offered, 20).map((s) => s.name)).toEqual(["Alpha Slash", "Gamma Shot", "Zeta Bolt"]);
  });

  it("caps the rows and counts the rest", () => {
    expect(capRows([1, 2, 3], 2)).toEqual({ shown: [1, 2], more: 1 });
    expect(capRows([1, 2], 2)).toEqual({ shown: [1, 2], more: 0 });
    const many = Array.from({ length: 60 }, (_, k) => skill(`S${String(k).padStart(2, "0")}`));
    const v = visibleSkills(many, "", 1);
    expect(v.shown).toHaveLength(50);
    expect(v.more).toBe(10);
  });

  it("shows up to three tags, without markers, attributes and the kind, readable", () => {
    expect(
      rowTags(
        skill("X", {
          tags: ["spell", "grants_active_skill", "intelligence", "chaining", "area_damage", "fire", "cold"],
        }),
      ),
    ).toEqual(["Chaining", "Area damage", "Fire"]);
    expect(rowTags(skill("Y", { gemType: "Attack", tags: ["attack", "dexterity"] }))).toEqual([]);
  });

  it("the filter finds a word that only occurs in a weapon type or in a tag beyond the three shown", () => {
    const s = skill("Plain", {
      tags: ["area", "fire", "cold", "lightning_bolt"],
      weaponTypes: ["Bow", "Crossbow"],
    });
    expect(rowTags(s)).toEqual(["Area", "Fire", "Cold"]);
    expect(filterSkills([s], "bow")).toHaveLength(1);
    expect(filterSkills([s], "lightning bolt")).toHaveLength(1);
    expect(filterSkills([s], "bow lightning")).toHaveLength(1);
    expect(filterSkills([s], "sword")).toHaveLength(0);
  });

  it("the filter finds the kind and shown tags but not hidden ones", () => {
    const s = skill("Q", { tags: ["spell", "grants_active_skill", "area_damage"] });
    expect(filterSkills([s], "spell")).toHaveLength(1);
    expect(filterSkills([s], "area damage")).toHaveLength(1);
    expect(filterSkills([s], "area")).toHaveLength(1);
    expect(filterSkills([s], "grants")).toHaveLength(0);
  });
});

describe("new build classes", () => {
  const graphOf = (classes: { startNode: number; ascendancies: number[] }[], released: boolean[]) =>
    ({
      classes: classes.map((c, index) => ({ index, name: `C${index}`, ...c })),
      ascendancies: released.map((r) => ({ released: r })),
    }) as unknown as TreeGraph;

  it("offers only classes with a start node and a released ascendancy when the tree has such", () => {
    const g = graphOf(
      [
        { startNode: 1, ascendancies: [] },
        { startNode: 2, ascendancies: [0] },
        { startNode: -1, ascendancies: [1] },
        { startNode: 4, ascendancies: [2] },
      ],
      [true, true, false],
    );
    expect(newBuildClasses(g).map((c) => c.index)).toEqual([1]);
  });

  it("offers every class with a start node when none has an ascendancy", () => {
    const g = graphOf(
      [
        { startNode: 1, ascendancies: [] },
        { startNode: -1, ascendancies: [] },
      ],
      [],
    );
    expect(newBuildClasses(g).map((c) => c.index)).toEqual([0]);
  });
});

describe("skills that fit the class", () => {
  const cls = (strength: number, dexterity: number, intelligence: number) => ({
    baseAttributes: { strength, dexterity, intelligence },
  });
  const str = skill("S", { attribute: "str" });
  const dex = skill("D", { attribute: "dex" });
  const int = skill("I", { attribute: "int" });
  const none = skill("N", { attribute: null });

  it("takes the strongest attribute of a class, or the two that tie", () => {
    expect([...mainAttributes(cls(15, 5, 5))]).toEqual(["str"]);
    expect([...mainAttributes(cls(5, 11, 11))].sort()).toEqual(["dex", "int"]);
    expect(mainAttributes({ baseAttributes: null }).size).toBe(0);
    expect(mainAttributes(undefined).size).toBe(0);
  });

  it("fits when the skill's attribute is a main one, or it has none, or the class has no data", () => {
    const mains = mainAttributes(cls(5, 11, 11));
    expect([str, dex, int, none].map((s) => fits(s, mains))).toEqual([false, true, true, true]);
    expect([str, dex, int, none].every((s) => fits(s, mainAttributes(undefined)))).toBe(true);
  });

  it("says what a skill that does not fit needs", () => {
    const mains = mainAttributes(cls(15, 5, 5));
    expect(needsText(dex, mains)).toBe("needs Dexterity");
    expect(needsText(int, mains)).toBe("needs Intelligence");
    expect(needsText(str, mains)).toBeNull();
    expect(needsText(none, mains)).toBeNull();
    expect(needsText(dex, mainAttributes(undefined))).toBeNull();
  });

  it("lists fitting usable skills by name, then other usable ones, then those above the level", () => {
    const list = [
      skill("A Dex", { attribute: "dex" }),
      skill("B Str", { attribute: "str" }),
      skill("C Str locked", { attribute: "str", minLevel: 30 }),
      skill("D None", { attribute: null }),
      skill("E Int", { attribute: "int" }),
      skill("F Dex locked", { attribute: "dex", minLevel: 30 }),
    ];
    const mains = mainAttributes(cls(15, 5, 5));
    expect(sortSkills(list, 1, mains).map((s) => s.name)).toEqual([
      "B Str",
      "D None",
      "A Dex",
      "E Int",
      "C Str locked",
      "F Dex locked",
    ]);
    // the filter keeps the order
    expect(visibleSkills(list, "dex", 1, mains).shown.map((s) => s.name)).toEqual(["A Dex", "F Dex locked"]);
    // without a class the order is by name as before
    expect(sortSkills(list, 1).map((s) => s.name)).toEqual([
      "A Dex",
      "B Str",
      "D None",
      "E Int",
      "C Str locked",
      "F Dex locked",
    ]);
  });
});

describe("which skills can be picked", () => {
  const attack = skill("Hit", { gemType: "Attack", minLevel: 5 });
  const minion = skill("Raise", { gemType: "Minion" });
  const aura = skill("Glow", { gemType: "Buff" });

  it("lets the level decide until the engine has answered", () => {
    expect(pickable(attack, 5, null)).toBe(true);
    expect(pickable(attack, 4, null)).toBe(false);
  });

  it("needs the skill's id in the set and the level when the engine has answered", () => {
    const ids = new Set([attack.id, minion.id]);
    expect(pickable(attack, 5, ids)).toBe(true);
    expect(pickable(attack, 4, ids)).toBe(false);
    expect(pickable(skill("Other"), 99, ids)).toBe(false);
    expect(pickable(minion, 1, ids)).toBe(true);
  });

  it("offers a minion only once the engine says it gives a figure, and keeps attacks that give none, greyed", () => {
    const all = [attack, minion, aura];
    expect(offeredSkills(all).map((s) => s.name)).toEqual(["Hit"]);
    const ids = new Set([minion.id]);
    expect(offeredSkills(all, ids).map((s) => s.name)).toEqual(["Hit", "Raise"]);
    // the one that gives no figure sorts after the usable ones
    expect(visibleSkills(all, "", 10, new Set(), ids).shown.map((s) => s.name)).toEqual(["Raise", "Hit"]);
  });
});

describe("the fact line of a skill", () => {
  const file: SkillFactsFile = {
    gameVersion: "9.9.9",
    treeVersion: "9_9",
    checked: "2026-01-01",
    facts: [{ skill: "Invented Spell", statement: "Only works on a full moon.", source: "invented" }],
  };

  it("gives the sentence for the skill's name, and null for any other skill or without a file", () => {
    expect(factLine("Invented Spell", file)).toBe("Only works on a full moon.");
    expect(factLine("Other Spell", file)).toBeNull();
    expect(factLine("Invented Spell", null)).toBeNull();
  });
});
