import { describe, expect, it } from "vitest";
import { guideProgressText } from "./guide-progress";

const running = (phase: "order" | "checkpoints", done: number, total: number) =>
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

  it("never says more than the total", () => {
    expect(guideProgressText(running("checkpoints", 8, 8))).toBe("Calculating step 8 of 8");
    expect(guideProgressText(running("checkpoints", 12, 8))).toBe("Calculating step 8 of 8");
  });
});
