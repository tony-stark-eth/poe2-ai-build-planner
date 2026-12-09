import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import {
  missingAttributes,
  requirementsChosenText,
  requirementsRechosenText,
  requirementsShortText,
  requirementText,
  shownMissing,
} from "./requirements";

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

describe("requirement phase lines", () => {
  it("names where the points went, one, two or three attributes", () => {
    expect(requirementsChosenText({ str: 7, dex: 0, int: 3 })).toBe(
      "7 attribute points go into Strength and 3 into Intelligence, so you can use your skill and gear.",
    );
    expect(requirementsChosenText({ str: 1, dex: 0, int: 0 })).toBe(
      "1 attribute point goes into Strength, so you can use your skill and gear.",
    );
    expect(requirementsChosenText({ str: 2, dex: 5, int: 1 })).toBe(
      "2 attribute points go into Strength, 5 into Dexterity and 1 into Intelligence, so you can use your skill and gear.",
    );
    expect(requirementsChosenText({ str: 0, dex: 0, int: 0 })).toBeNull();
  });

  it("warns about what is still short in the list form of the stats bar", () => {
    expect(requirementsShortText({ str: 13, dex: 0, int: 0 })).toBe(
      "Not enough free points for every requirement: still 13 Strength short.",
    );
    expect(requirementsShortText({ str: 13, dex: 4, int: 2 })).toBe(
      "Not enough free points for every requirement: still 13 Strength, 4 Dexterity and 2 Intelligence short.",
    );
    expect(requirementsShortText({ str: 0, dex: 0, int: 0 })).toBeNull();
  });
});

describe("requirementsRechosenText", () => {
  it("says in plain words what changes in the nodes the build already has", () => {
    expect(requirementsRechosenText([{ from: "intelligence", to: "strength", count: 1 }])).toBe(
      "1 attribute node you already have changes from Intelligence to Strength.",
    );
    expect(requirementsRechosenText([{ from: "intelligence", to: "strength", count: 3 }])).toBe(
      "3 attribute nodes you already have change from Intelligence to Strength.",
    );
    expect(
      requirementsRechosenText([
        { from: "intelligence", to: "strength", count: 2 },
        { from: "dexterity", to: "strength", count: 1 },
      ]),
    ).toBe(
      "2 attribute nodes you already have change from Intelligence to Strength. 1 attribute node you already have changes from Dexterity to Strength.",
    );
  });
  it("is null when nothing changes", () => {
    expect(requirementsRechosenText(undefined)).toBeNull();
    expect(requirementsRechosenText([])).toBeNull();
  });
});

describe("shownMissing", () => {
  it("counts from the numbers the proposal shows, not from the search's own count", () => {
    // the search's frame missed 3 Strength and 142 Intelligence; the fit's numbers meet both
    const fitted = stats({ Str: 17, ReqStr: 15, Dex: 20, ReqDex: 0, Int: 220, ReqInt: 157 });
    expect(shownMissing(fitted, { str: 3, dex: 0, int: 142 })).toEqual({ str: 0, dex: 0, int: 0 });
    expect(requirementsShortText(shownMissing(fitted, { str: 3, dex: 0, int: 142 }) as never)).toBeNull();
    const short = stats({ Str: 10, ReqStr: 15, Dex: 20, ReqDex: 0, Int: 100, ReqInt: 157 });
    expect(shownMissing(short, { str: 3, dex: 0, int: 142 })).toEqual({ str: 5, dex: 0, int: 57 });
  });

  it("keeps the search's count where the shown numbers carry no requirement figures", () => {
    const none = stats({ Str: 10, Dex: 20, Int: 100 });
    expect(shownMissing(none, { str: 3, dex: 0, int: 142 })).toEqual({ str: 3, dex: 0, int: 142 });
    expect(shownMissing(none, undefined)).toBeUndefined();
  });
});
