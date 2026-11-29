import { describe, expect, it } from "vitest";
import { GEAR_TIER_CHOICES, gearLabelText } from "./gear-tiers";

describe("gear tiers", () => {
  it("offers starter, typical and strong in that order, each with a line", () => {
    expect(GEAR_TIER_CHOICES.map((c) => c.tier)).toEqual(["starter", "typical", "strong"]);
    for (const c of GEAR_TIER_CHOICES) expect(c.line.length).toBeGreaterThan(10);
  });

  it("labels the row with the level the gear was made for", () => {
    expect(gearLabelText(34)).toBe("Assumed gear, level 34");
    expect(gearLabelText(5)).toBe("Assumed gear, level 5");
  });
});
