import { describe, expect, it } from "vitest";
import { SUPPORT_REASONS_TEXT, supportReason } from "./support-reasons";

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
    expect(supportReason({ name: "Invented Support", adds: -0.02 })).toBe(
      "Invented Support: almost nothing now.",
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
