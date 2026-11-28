import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { gainText, pointsLabel, stepGain } from "./order-rows";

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
});
