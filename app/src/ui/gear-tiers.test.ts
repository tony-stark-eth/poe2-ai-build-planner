import { describe, expect, it } from "vitest";
import { GEAR_BUSY_TEXT, GEAR_LABEL, GEAR_TIER_CHOICES, gearLevelText, NOT_FITTED_TEXT } from "./gear-tiers";

describe("gear tiers", () => {
  it("offers starter, typical and strong in that order, each with a line", () => {
    expect(GEAR_TIER_CHOICES.map((c) => c.tier)).toEqual(["starter", "typical", "strong"]);
    for (const c of GEAR_TIER_CHOICES) expect(c.line.length).toBeGreaterThan(10);
  });

  it("labels the row and names the level the gear was made for", () => {
    expect(GEAR_LABEL).toBe("Assumed gear");
    expect(gearLevelText(34)).toBe("for level 34");
    expect(gearLevelText(5)).toBe("for level 5");
  });

  it("says in plain words that the gear is being chosen", () => {
    expect(GEAR_BUSY_TEXT).toBe("Choosing gear and gems…");
  });

  it("says in plain words that gear and gems belong to an earlier tree", () => {
    expect(NOT_FITTED_TEXT.trim()).toBe("Gear and gems were chosen for an earlier tree.");
  });
});
