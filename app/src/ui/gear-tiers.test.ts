import { describe, expect, it } from "vitest";
import { GEAR_TIER_CHOICES, gearNoteText } from "./gear-tiers";

describe("gear tiers", () => {
  it("offers starter, typical and strong in that order, each with a line", () => {
    expect(GEAR_TIER_CHOICES.map((c) => c.tier)).toEqual(["starter", "typical", "strong"]);
    for (const c of GEAR_TIER_CHOICES) expect(c.line.length).toBeGreaterThan(10);
  });

  it("keeps the sentence of the single tier there was before, for typical", () => {
    expect(gearNoteText("typical", 34)).toBe("Numbers assume typical rare gear for level 34.");
    expect(gearNoteText("starter", 5)).toBe("Numbers assume starter gear for level 5.");
    expect(gearNoteText("strong", 90)).toBe("Numbers assume strong, well-rolled rare gear for level 90.");
  });
});
