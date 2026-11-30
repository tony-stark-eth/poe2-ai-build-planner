import { describe, expect, it } from "vitest";
import { damageFigure, damageKeyOf, damageLabel, figureNumber, OVER_TIME_WORDS, shownStat } from "./figure";
import type { Stats } from "./protocol";
import { STAT_KEYS } from "./protocol";

const stats = (over: Partial<Stats>): Stats => {
  const s = Object.fromEntries(STAT_KEYS.map((k) => [k, null])) as unknown as Stats;
  return { ...s, ...over };
};

describe("damageFigure", () => {
  it("takes TotalDPS when it is larger", () => {
    expect(damageFigure({ TotalDPS: 500, CombinedDPS: 300 })).toEqual({
      value: 500,
      key: "TotalDPS",
      overTime: false,
    });
  });
  it("takes CombinedDPS when it is larger and says it includes damage over time", () => {
    expect(damageFigure({ TotalDPS: 300, CombinedDPS: 500 })).toEqual({
      value: 500,
      key: "CombinedDPS",
      overTime: true,
    });
  });
  it("names TotalDPS on a tie", () => {
    expect(damageFigure({ TotalDPS: 400, CombinedDPS: 400 })).toEqual({
      value: 400,
      key: "TotalDPS",
      overTime: false,
    });
  });
  it("uses the one that is there", () => {
    expect(damageFigure({ TotalDPS: null, CombinedDPS: 7 })).toEqual({
      value: 7,
      key: "CombinedDPS",
      overTime: true,
    });
    expect(damageFigure({ TotalDPS: 7, CombinedDPS: null })).toEqual({
      value: 7,
      key: "TotalDPS",
      overTime: false,
    });
  });
  it("gives null when both are missing, and for no stats", () => {
    const none = { value: null, key: "TotalDPS", overTime: false };
    expect(damageFigure({ TotalDPS: null, CombinedDPS: null })).toEqual(none);
    expect(damageFigure({})).toEqual(none);
    expect(damageFigure(null)).toEqual(none);
    expect(damageFigure({ TotalDPS: Number.NaN, CombinedDPS: undefined })).toEqual(none);
  });
  it("keeps zero as a value and lets a larger CombinedDPS win over it", () => {
    expect(damageFigure({ TotalDPS: 0, CombinedDPS: 0 })).toEqual({
      value: 0,
      key: "TotalDPS",
      overTime: false,
    });
    expect(damageFigure({ TotalDPS: 0, CombinedDPS: 3 }).key).toBe("CombinedDPS");
  });
  it("gives the number, the key and the shown stat from the same rule", () => {
    const s = stats({ TotalDPS: 100, CombinedDPS: 250, Life: 9 });
    expect(figureNumber(s)).toBe(250);
    expect(figureNumber(null)).toBe(0);
    expect(damageKeyOf(s)).toBe("CombinedDPS");
    expect(shownStat(s, "TotalDPS")).toBe(250);
    expect(shownStat(s, "CombinedDPS")).toBe(250);
    expect(shownStat(s, "Life")).toBe(9);
    expect(shownStat(stats({}), "TotalDPS")).toBeNull();
  });
  it("keeps CombinedDPS as the search key on a tie, and TotalDPS when it is larger or the only one", () => {
    expect(damageKeyOf({ TotalDPS: 400, CombinedDPS: 400 })).toBe("CombinedDPS");
    expect(damageKeyOf({ TotalDPS: 500, CombinedDPS: 300 })).toBe("TotalDPS");
    expect(damageKeyOf({ TotalDPS: 500, CombinedDPS: 0 })).toBe("TotalDPS");
    expect(damageKeyOf({ TotalDPS: 0, CombinedDPS: 0 })).toBe("TotalDPS");
    expect(damageKeyOf({ TotalDPS: null, CombinedDPS: 7 })).toBe("CombinedDPS");
    expect(damageKeyOf(null)).toBe("TotalDPS");
  });
  it("labels the row with the damage-over-time words only when the figure has it", () => {
    expect(damageLabel("DPS", stats({ TotalDPS: 5, CombinedDPS: 1 }))).toBe("DPS");
    expect(damageLabel("DPS", stats({ TotalDPS: 1, CombinedDPS: 5 }))).toBe(`DPS ${OVER_TIME_WORDS}`);
    expect(damageLabel("DPS", stats({ TotalDPS: 5, DamageKind: "per minion" }))).toBe("DPS per minion");
  });
});
