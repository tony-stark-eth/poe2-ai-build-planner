import { describe, expect, it } from "vitest";
import { type SkillFactsFile, skillFactsFileTexts, skillFactsPack } from "./skill-facts";

describe("the skill facts", () => {
  it("have the form: one sentence per skill, named once, with a source", () => {
    expect(skillFactsFileTexts().length).toBeGreaterThan(0);
    for (const text of skillFactsFileTexts()) {
      const file = JSON.parse(text) as SkillFactsFile;
      expect(file.gameVersion).toMatch(/^\d+\.\d+\.\d+$/);
      expect(file.treeVersion).toMatch(/^\d+_\d+$/);
      expect(file.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const names = file.facts.map((f) => f.skill);
      expect(new Set(names).size).toBe(names.length);
      for (const f of file.facts) {
        expect(f.skill.length).toBeGreaterThan(0);
        expect(f.statement.trim().endsWith(".")).toBe(true);
        expect(f.statement.split(/[.!?]\s/).length).toBe(1);
        expect(f.source.length).toBeGreaterThan(10);
      }
    }
  });

  it("start with the three skills of the rule", async () => {
    const names = skillFactsFileTexts().flatMap((t) =>
      (JSON.parse(t) as SkillFactsFile).facts.map((f) => f.skill),
    );
    expect(names).toEqual(expect.arrayContaining(["Living Bomb", "Bone Cage", "Rapid Shot"]));
  });

  it("name the four rain skills, whose figure counts every bolt as a hit on one enemy", async () => {
    const names = skillFactsFileTexts().flatMap((t) =>
      (JSON.parse(t) as SkillFactsFile).facts.map((f) => f.skill),
    );
    expect(names).toEqual(
      expect.arrayContaining(["Firestorm", "Icestorm", "Rain of Arrows", "Thunderstorm"]),
    );
  });

  it("name the five skills whose figure assumes a preparation by other skills", async () => {
    const names = skillFactsFileTexts().flatMap((t) =>
      (JSON.parse(t) as SkillFactsFile).facts.map((f) => f.skill),
    );
    expect(names).toEqual(
      expect.arrayContaining([
        "Incinerate",
        "Bloodhound's Mark",
        "Magnetic Salvo",
        "Walking Calamity",
        "Hexblast",
      ]),
    );
  });

  it("pick the newest file of a tree version and never another version's", async () => {
    const older = JSON.stringify({
      gameVersion: "0.5.9",
      treeVersion: "0_5",
      checked: "2026-01-01",
      facts: [],
    });
    const newer = JSON.stringify({
      gameVersion: "0.5.10",
      treeVersion: "0_5",
      checked: "2026-01-02",
      facts: [],
    });
    const other = JSON.stringify({
      gameVersion: "0.6.0",
      treeVersion: "0_6",
      checked: "2026-01-03",
      facts: [],
    });
    const pack = await skillFactsPack("0_5", [older, newer, other]);
    expect(pack?.file.gameVersion).toBe("0.5.10");
    expect(pack?.factsId).toMatch(/^[0-9a-f]{16}$/);
    expect(await skillFactsPack("0_7", [older, newer, other])).toBeNull();
    expect(await skillFactsPack(null)).toBeNull();
  });
});

describe("the needs of a skill fact", () => {
  const facts = skillFactsFileTexts().flatMap((t) => (JSON.parse(t) as SkillFactsFile).facts);

  it("are optional: PoB2 skill type names and a verb, on a fact whose sentence says what is needed", () => {
    const withNeeds = facts.filter((f) => f.needs !== undefined);
    expect(withNeeds.length).toBeGreaterThan(0);
    for (const f of withNeeds) {
      expect(f.needs?.types.length).toBeGreaterThan(0);
      for (const type of f.needs?.types ?? []) expect(type).toMatch(/^[A-Z][A-Za-z]+$/);
      expect(["cast", "use"]).toContain(f.needs?.verb);
    }
  });

  it("name a Fire Spell for Raging Spirits, in the planner's own words", () => {
    const fact = facts.find((f) => f.skill === "Raging Spirits");
    expect(fact?.needs).toEqual({ types: ["Fire", "Spell"], verb: "cast" });
    expect(fact?.statement).toBe(
      "The spirits appear only when you cast a Fire Spell yourself; how many are out depends on how often you cast.",
    );
  });
});

describe("the Support Gem facts", () => {
  const files = skillFactsFileTexts().map((t) => JSON.parse(t) as SkillFactsFile);

  it("are an optional list: a name, one sentence and a source, each gem named once", () => {
    for (const file of files) {
      const names = (file.supports ?? []).map((s) => s.support);
      expect(new Set(names).size).toBe(names.length);
      for (const s of file.supports ?? []) {
        expect(s.support.length).toBeGreaterThan(0);
        expect(s.statement.trim().endsWith(".")).toBe(true);
        expect(s.statement.split(/[.!?]\s/).length).toBe(1);
        expect(s.source.length).toBeGreaterThan(10);
      }
    }
  });

  it("hold the two Minion Pact gems of the file for game version 0.5.5", () => {
    const file = files.find((f) => f.gameVersion === "0.5.5");
    expect((file?.supports ?? []).map((s) => s.support)).toEqual(["Minion Pact I", "Minion Pact II"]);
  });

  it("leave the pack readable when the list is absent", async () => {
    const text = JSON.stringify({
      gameVersion: "9.9.9",
      treeVersion: "9_9",
      checked: "2026-01-01",
      facts: [],
    });
    const pack = await skillFactsPack("9_9", [text]);
    expect(pack?.file.supports).toBeUndefined();
  });
});
