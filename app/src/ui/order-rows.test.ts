import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import {
  branchFigureText,
  candidateFigureText,
  gainText,
  gainTone,
  pointsLabel,
  pointsLineText,
  pointsWord,
  stepGain,
  takebackRow,
} from "./order-rows";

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

  it("writes a branch figure with the goal's word and the other side only when it moves", () => {
    expect(branchFigureText("damage", { goal: 4.24, other: 0.2 })).toBe("+4.2 % damage");
    expect(branchFigureText("damage", { goal: 4.24, other: -1.26 })).toBe("+4.2 % damage, defence -1.3 %");
    expect(branchFigureText("defence", { goal: 2, other: 0.5 })).toBe("+2.0 % defence, damage +0.5 %");
    expect(branchFigureText("balanced", { goal: 3, other: 9 })).toBe("+3.0 % damage and defence");
    expect(branchFigureText("damage", null)).toBe("…");
    expect(branchFigureText("damage", { goal: null, other: null })).toBe("…");
  });

  it("writes the points line and its warning", () => {
    expect(pointsWord(1)).toBe("1 point");
    expect(pointsLineText({ used: 12, limit: 24, over: 0 })).toBe("12 of 24 points used");
    expect(pointsLineText({ used: 26, limit: 24, over: 2 })).toBe(
      "2 points too many. Switch off an added branch or let one more old branch go.",
    );
  });

  it("writes the two figures of a proposal, the goal's first, in whole per cent", () => {
    expect(candidateFigureText("damage", { goal: 10.4, other: 1.2 })).toBe("+10 % damage, +1 % defence");
    expect(candidateFigureText("damage", { goal: 63.6, other: -14.6 })).toBe("+64 % damage, -15 % defence");
    expect(candidateFigureText("defence", { goal: 8, other: -2 })).toBe("+8 % defence, -2 % damage");
    expect(candidateFigureText("damage", { goal: null, other: 1 })).toBe("…");
  });
});
