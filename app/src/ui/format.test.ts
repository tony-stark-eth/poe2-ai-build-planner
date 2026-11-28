import { describe, expect, it } from "vitest";
import { formatStat } from "./format";

describe("stat text", () => {
  it("keeps the shown text of game terms", () => {
    expect(formatStat("30% increased maximum [EnergyShield|Energy Shield]")).toBe(
      "30% increased maximum Energy Shield",
    );
    expect(formatStat("+10 to [Intelligence]")).toBe("+10 to Intelligence");
    expect(formatStat("[Slow|Slowing] and [Freeze]")).toBe("Slowing and Freeze");
  });

  it("drops style tags", () => {
    expect(formatStat("Grants Skill: <underline>{Widget Storm}")).toBe("Grants Skill: Widget Storm");
  });

  it("leaves plain text alone", () => {
    expect(formatStat("+5 to Widgets")).toBe("+5 to Widgets");
  });
});
