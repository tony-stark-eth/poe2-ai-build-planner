import { describe, expect, it } from "vitest";
import { guideBlocks, stepOfLevel, whereYouAre } from "./blocks";
import { withSpanSteps } from "./checkpoints";
import { answer, checkpoints, exactAnswers, input, points } from "./fixtures";
import { assembleGuide, guideRequests } from "./guide";
import { guideText } from "./text";

// Invented: Spark is played from level 1 to 3, Drain from 4 to 8, the main skill from 9. The fixture's act ends are 5 and 12.
const spans = [
  { from: 1, to: 3, id: "skill.spark", name: "Spark" },
  { from: 4, to: 8, id: "skill.drain", name: "Drain" },
];
const steps = withSpanSteps(checkpoints, spans);
// one entry per level 1 to 20, passive points grow by one a level
const pointsByLevel = Array.from({ length: 20 }, (_, i) => ({ passive: i, ascendancy: 0 }));
// a point list of the same length as the steps: the fixture's own at its steps, the level's points at the new ones
const stepPoints = steps.map(
  (c) =>
    points[checkpoints.findIndex((x) => x.level === c.level)] ?? {
      passive: c.level - 1,
      ascendancy: 0,
      assumed: [],
    },
);
const answers = steps.map((c, i) =>
  answer({
    level: c.level,
    supports: [{ id: `sup.${i}`, name: `Support ${i}`, tier: 1 }],
    counted: { used: 0, ascendancyUsed: 0, weaponSet1: 0, weaponSet2: 0, extra: 0, max: 99 },
  }),
);
const made = () =>
  assembleGuide(input({ checkpoints: steps, points: stepPoints, answers, standIn: spans, pointsByLevel }));

describe("a step for every skill switch", () => {
  it("lists the steps in level order, the span steps among the act steps", () => {
    const g = made();
    expect(g.sections.map((s) => `${s.level} ${s.label}`)).toEqual([
      "3 Levels 1 to 3: Spark",
      "5 End of Act 1",
      "8 Levels 6 to 8: Drain",
      "12 End of Act 2",
      "20 Level 20",
    ]);
  });

  it("calculates each step with the skill of its span, the span steps included", () => {
    const requests = guideRequests({ ...input({ checkpoints: steps, points: stepPoints }), standIn: spans });
    expect(requests.map((r) => r.skill)).toEqual([
      "skill.spark",
      "skill.drain",
      "skill.drain",
      undefined,
      undefined,
    ]);
    // the Upgrade first line is asked for the span steps, which lie in the campaign
    expect(requests.slice(0, 3).every((r) => r.slotUpgrades)).toBe(true);
  });

  it("agrees with the block Skills while leveling: every span ends at a step of its skill, and no step lies in another skill's span", () => {
    const g = made();
    for (const span of g.skillsWhileLeveling ?? []) {
      const inside = g.sections.filter((s) => span.from <= s.level && s.level <= span.to);
      expect(inside.length).toBeGreaterThan(0);
      expect(inside.at(-1)?.level).toBe(span.to);
      expect(inside.every((s) => (s.standIn?.id ?? "skill.z") === span.id)).toBe(true);
    }
    expect((g.skillsWhileLeveling ?? []).map((x) => `${x.from}-${x.to} ${x.name}`)).toEqual([
      "1-3 Spark",
      "4-8 Drain",
      "9-20 Skill Z",
    ]);
  });

  it("takes the level of the player to the step that holds it, and says its skill", () => {
    const g = made();
    expect(stepOfLevel(g, 2)).toBe(0);
    expect(stepOfLevel(g, 8)).toBe(2);
    const where = whereYouAre(g, 7);
    expect(where?.towards.skill).toBe("Drain");
    expect(where?.from).toBe(6);
    expect(where?.to).toBe(8);
    const text = guideText(g, { playerLevel: 7 });
    expect(text).toContain("## Levels 6 to 8: Drain, you are here");
    expect(guideBlocks(g, { playerLevel: 7 }).some((b) => b.text === "Skill: Drain")).toBe(true);
  });

  it("changes nothing for a build whose main skill is usable from level 1", () => {
    const plain = JSON.stringify(assembleGuide(input({ answers: exactAnswers() })));
    const same = JSON.stringify(
      assembleGuide(input({ checkpoints: withSpanSteps(checkpoints, []), answers: exactAnswers() })),
    );
    expect(same).toBe(plain);
  });
});
