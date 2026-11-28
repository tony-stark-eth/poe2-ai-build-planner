import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { gainText, gainTone, pointsLabel, stepGain, takebackRow } from "./order-rows";

const step = (pointsSpent: number) => ({ nodes: [1], stats: statsOf({}), pointsSpent });

describe("order rows", () => {
  it("labels one point and several points", () => {
    expect(pointsLabel(step(1), 1, false)).toBe("Point 1");
    expect(pointsLabel(step(4), 3, false)).toBe("Points 2 to 4");
    expect(pointsLabel(step(2), 2, true)).toBe("Ascendancy points 1 to 2");
    expect(pointsLabel(step(3), 1, true)).toBe("Ascendancy point 3");
    expect(pointsLabel(step(3), 0, false)).toBe("No point");
  });

  it("measures the gain in the goal's figure", () => {
    const a = statsOf({ TotalDPS: 100, CombinedDPS: 1000, TotalEHP: 200 });
    const b = statsOf({ TotalDPS: 110, CombinedDPS: 1100, TotalEHP: 190 });
    expect(stepGain("damage", a, b, "TotalDPS")).toBeCloseTo(10);
    expect(stepGain("damage", a, b, "CombinedDPS")).toBeCloseTo(10);
    expect(stepGain("defence", a, b, "TotalDPS")).toBeCloseTo(-5);
    expect(stepGain("balanced", a, b, "TotalDPS")).toBeCloseTo((1.1 * 0.95 - 1) * 100);
    expect(stepGain("damage", statsOf({ TotalDPS: 0 }), b, "TotalDPS")).toBeNull();
  });

  it("writes the gain with a sign", () => {
    expect(gainText(3.24)).toBe("+3.2 %");
    expect(gainText(-0.44)).toBe("-0.4 %");
    expect(gainText(null)).toBe("");
  });

  it("draws a gain that rounds to 0.0 % plainly, gains green, losses in the warning colour", () => {
    expect(gainTone(0)).toBe("same");
    expect(gainTone(0.04)).toBe("same");
    expect(gainTone(-0.04)).toBe("same");
    expect(gainTone(0.06)).toBe("gain");
    expect(gainTone(-0.06)).toBe("loss");
    expect(gainTone(null)).toBe("same");
  });

  it("has a takeback row only when points are taken back, with the change they cause", () => {
    const base = statsOf({ TotalDPS: 100 });
    const lower = statsOf({ TotalDPS: 95 });
    expect(takebackRow(0, "damage", base, lower, "TotalDPS")).toBeNull();
    expect(takebackRow(3, "damage", base, lower, "TotalDPS")).toEqual({
      text: "First take back 3 points",
      gain: "-5.0 %",
      tone: "loss",
    });
    expect(takebackRow(1, "damage", base, base, "TotalDPS")).toEqual({
      text: "First take back 1 point",
      gain: "+0.0 %",
      tone: "same",
    });
    expect(takebackRow(2, "damage", base, null, "TotalDPS")?.gain).toBe("");
  });
});
