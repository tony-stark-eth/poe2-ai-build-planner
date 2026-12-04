import { describe, expect, it } from "vitest";
import {
  SUPPORT_LOSS_TEXT,
  SUPPORT_PLAIN_TEXT,
  SUPPORT_REASONS_TEXT,
  supportReason,
  supportsText,
} from "./support-reasons";

describe("the reason line of a Support Gem", () => {
  it("says about N % for a gain that rounds to 1 % or more", () => {
    expect(supportReason({ name: "Invented Support", adds: 0.18 })).toBe(
      "Invented Support: about 18 % more damage with it.",
    );
    expect(supportReason({ name: "Invented Support", adds: 0.0149 })).toBe(
      "Invented Support: about 1 % more damage with it.",
    );
  });

  it("says under 1 % for a small gain above nothing", () => {
    expect(supportReason({ name: "Invented Support", adds: 0.004 })).toBe(
      "Invented Support: under 1 % more damage with it.",
    );
  });

  it("says almost nothing now for 0 or less", () => {
    expect(supportReason({ name: "Invented Support", adds: 0 })).toBe(
      "Invented Support: almost nothing now.",
    );
    expect(supportReason({ name: "Invented Support", adds: -0.004 })).toBe(
      "Invented Support: almost nothing now.",
    );
  });

  it("says the gem costs damage for a loss of 1 % or more", () => {
    expect(supportReason({ name: "Invented Support", adds: -0.12 })).toBe(
      "Invented Support: about 12 % less damage with it now.",
    );
    expect(supportReason({ name: "Invented Support", adds: -0.02 })).toBe(
      "Invented Support: about 2 % less damage with it now.",
    );
  });

  it("gives no line without the field", () => {
    expect(supportReason({ name: "Invented Support" })).toBeUndefined();
  });

  it("has the fixed text with the honest last half sentence", () => {
    expect(SUPPORT_REASONS_TEXT).toContain("so you lose less than the percentage.");
    expect(SUPPORT_REASONS_TEXT).toContain("do not add up to the numbers at the top");
  });
});

describe("the fixed text under the list of Support Gems", () => {
  it("speaks about percentages when one gem shows a number", () => {
    expect(supportsText([{ name: "Invented Support" }, { name: "Other Support", adds: 0.05 }])).toBe(
      SUPPORT_REASONS_TEXT,
    );
  });

  it("keeps the plain text for a build made before the numbers existed", () => {
    expect(supportsText([{ name: "Invented Support" }, { name: "Other Support" }])).toBe(SUPPORT_PLAIN_TEXT);
    // a gem that costs damage gets the sentence that leaving it out raises the damage
    expect(
      supportsText([
        { name: "Invented Support", adds: -0.12 },
        { name: "Other Support", adds: 0.05 },
      ]),
    ).toBe(SUPPORT_REASONS_TEXT + SUPPORT_LOSS_TEXT);
    expect(supportsText([{ name: "Invented Support", adds: -0.004 }])).toBe(SUPPORT_REASONS_TEXT);
    expect(SUPPORT_PLAIN_TEXT).not.toContain("percentage");
  });
});
