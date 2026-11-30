import { describe, expect, it } from "vitest";
import { guideProgressText } from "./guide-progress";

const running = (phase: "order" | "stand-in" | "checkpoints", done: number, total: number) =>
  ({ kind: "running", phase, done, total }) as const;

describe("guideProgressText", () => {
  it("names the ordering of the tree", () => {
    expect(guideProgressText(running("order", 0, 0))).toBe("Ordering the passive tree");
    expect(guideProgressText(running("order", 3, 9))).toBe("Ordering the passive tree");
  });

  it("counts the step being calculated, one more than the steps done", () => {
    expect(guideProgressText(running("checkpoints", 0, 8))).toBe("Calculating step 1 of 8");
    expect(guideProgressText(running("checkpoints", 4, 8))).toBe("Calculating step 5 of 8");
  });

  it("counts the skills tried for the levels before the main skill, and names the level being tried", () => {
    const head = "Choosing the skill to play before the main skill can be used";
    expect(guideProgressText(running("stand-in", 0, 0))).toBe(head);
    expect(guideProgressText(running("stand-in", 3, 20))).toBe(`${head}: 3 of 20 skills tried`);
    expect(guideProgressText({ ...running("stand-in", 25, 20), level: 14 })).toBe(
      `${head}: 20 of 20 skills tried, now the skills of level 14`,
    );
  });

  it("never says more than the total", () => {
    expect(guideProgressText(running("checkpoints", 8, 8))).toBe("Calculating step 8 of 8");
    expect(guideProgressText(running("checkpoints", 12, 8))).toBe("Calculating step 8 of 8");
  });
});
