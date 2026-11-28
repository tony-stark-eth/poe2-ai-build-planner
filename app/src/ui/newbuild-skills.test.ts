import { describe, expect, it } from "vitest";
import type { SkillInfo } from "../engine/protocol";
import type { TreeGraph } from "../tree/model";
import {
  capRows,
  filterSkills,
  newBuildClasses,
  offeredSkills,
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
