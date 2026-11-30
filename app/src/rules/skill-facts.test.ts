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
