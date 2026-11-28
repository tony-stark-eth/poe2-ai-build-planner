import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { missingAttributes, requirementText } from "./requirements";

const stats = (o: Record<string, number | null>) =>
  statsOf({ Str: 0, Dex: 0, Int: 0, ReqStr: null, ReqDex: null, ReqInt: null, ...o });

describe("requirement warning", () => {
  it("finds what is missing, in the order Strength, Dexterity, Intelligence", () => {
    const s = stats({ Str: 50, ReqStr: 75, Dex: 40, ReqDex: 40, Int: 10, ReqInt: 18 });
    expect(missingAttributes(s)).toEqual([
      { name: "Strength", missing: 25 },
      { name: "Intelligence", missing: 8 },
    ]);
  });

  it("is empty when everything is met, a figure is missing, or there are no stats", () => {
    expect(missingAttributes(stats({ Str: 80, ReqStr: 75 }))).toEqual([]);
    expect(missingAttributes(stats({ Str: 50, ReqStr: null }))).toEqual([]);
    expect(missingAttributes(stats({ Str: null as unknown as number, ReqStr: 20 }))).toEqual([]);
    expect(missingAttributes(null)).toEqual([]);
  });

  it("rounds a fraction up", () => {
    expect(missingAttributes(stats({ Int: 10, ReqInt: 10.2 }))).toEqual([
      { name: "Intelligence", missing: 1 },
    ]);
  });

  it("writes one, two and three attributes", () => {
    expect(requirementText([])).toBeNull();
    expect(requirementText([{ name: "Strength", missing: 25 }])).toBe(
      "Your skill and gear need 25 more Strength. In the game you cannot use them until then.",
    );
    expect(
      requirementText([
        { name: "Strength", missing: 25 },
        { name: "Intelligence", missing: 15 },
      ]),
    ).toBe(
      "Your skill and gear need 25 more Strength and 15 more Intelligence. In the game you cannot use them until then.",
    );
    expect(
      requirementText([
        { name: "Strength", missing: 25 },
        { name: "Dexterity", missing: 15 },
        { name: "Intelligence", missing: 8 },
      ]),
    ).toBe(
      "Your skill and gear need 25 more Strength, 15 more Dexterity and 8 more Intelligence. In the game you cannot use them until then.",
    );
  });
});
