import { describe, expect, it } from "vitest";
import type { Stats } from "../engine/protocol";
import { lowestResist, resistMaxOf, resistNote } from "./resist-view";

// invented numbers
const stats = (over: Partial<Stats> = {}): Stats =>
  ({
    FireResist: 75,
    ColdResist: 60,
    LightningResist: -10,
    ChaosResist: 0,
    FireResistMax: 75,
    ColdResistMax: 75,
    LightningResistMax: 75,
    ChaosResistMax: 75,
    ...over,
  }) as unknown as Stats;

describe("resist-view", () => {
  it("names the lowest resistance as before", () => {
    expect(lowestResist(stats())).toMatchObject({ label: "Lightning", value: -10 });
    expect(lowestResist({} as Stats)).toBeNull();
  });

  it("says how far a resistance is under its maximum, also below zero", () => {
    expect(resistNote(stats(), "ColdResist", { atMax: true })).toBe("15% under its maximum of 75%");
    expect(resistNote(stats(), "LightningResist", { atMax: false })).toBe("85% under its maximum of 75%");
  });

  it("says 'at its maximum' only where asked", () => {
    expect(resistNote(stats(), "FireResist", { atMax: true })).toBe("At its maximum of 75%");
    expect(resistNote(stats(), "FireResist", { atMax: false })).toBeUndefined();
  });

  it("shows a raised maximum", () => {
    const raised = stats({ FireResistMax: 78 } as Partial<Stats>);
    expect(resistNote(raised, "FireResist", { atMax: false })).toBe("3% under its maximum of 78%");
    expect(
      resistNote(stats({ FireResist: 78, FireResistMax: 78 } as Partial<Stats>), "FireResist", {
        atMax: true,
      }),
    ).toBe("At its maximum of 78%");
  });

  it("gives no line, and assumes no maximum, when the answer has none", () => {
    const old = stats();
    for (const k of ["FireResistMax", "ColdResistMax", "LightningResistMax", "ChaosResistMax"])
      delete (old as unknown as Record<string, unknown>)[k];
    expect(resistMaxOf(old, "FireResist")).toBeNull();
    expect(resistNote(old, "FireResist", { atMax: true })).toBeUndefined();
    expect(
      resistNote(stats({ FireResistMax: null } as Partial<Stats>), "FireResist", { atMax: true }),
    ).toBeUndefined();
  });

  it("gives no line when the value is over the maximum", () => {
    expect(resistNote(stats({ FireResist: 80 }), "FireResist", { atMax: true })).toBeUndefined();
  });
});
