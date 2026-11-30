import { describe, expect, it } from "vitest";
import { guideBlocks } from "./blocks";
import { exactAnswers, gearCheck, gearPlan, input } from "./fixtures";
import { gearOf, gearPriorities } from "./gear";
import { assembleGuide } from "./guide";
import { guideSummary } from "./summary";
import { guideText } from "./text";

const withGear = () => {
  const answers = exactAnswers();
  const last = answers[2];
  if (last) {
    last.gearPlan = gearPlan();
    last.gearCheck = gearCheck();
  }
  return assembleGuide(input({ answers }));
};

describe("the gear part of the guide", () => {
  it("is taken from the last step's answer and absent without a plan", () => {
    expect(withGear().gear?.tier).toBe("typical");
    expect(withGear().gear?.pieces).toHaveLength(2);
    expect(assembleGuide(input()).gear).toBeUndefined();
    expect(assembleGuide(input({ answers: null })).gear).toBeUndefined();
    expect(gearOf({ gearTier: null, gearPlan: gearPlan() })).toBeNull();
  });

  it("shows no block for a guide without gear", () => {
    expect(guideText(assembleGuide(input()))).not.toContain("## Gear");
  });

  it("lists priorities: damage first, then hit points, from the engine's ranking only", () => {
    const gear = withGear().gear;
    expect(gear && gearPriorities(gear)).toEqual([
      "Invented damage stat A: 25% damage",
      "Invented damage stat B: 10% damage, 2% hit points",
      "Invented life stat C: 30% hit points",
      "Invented life stat D: 20% hit points",
    ]);
  });

  it("writes the block after the last step and before How to play, in the text", () => {
    const text = guideText(withGear());
    const at = text.indexOf("## Gear");
    expect(at).toBeGreaterThan(text.indexOf("## Level 20"));
    expect(at).toBeLessThan(text.indexOf("## About this guide"));
    expect(text).toContain("assume gear with these stats (tier typical)");
    expect(text).toContain(
      "- Slot One: Invented Base One\n- +10% to Invented Resistance (suffix, resistance)",
    );
    expect(text).toContain("(prefix, hit points)");
    expect(text).toContain("(prefix, from the template)");
    expect(text).toContain("- Cold: 63% (cap 75%), under the cap");
    expect(text).toContain("Cold is 12% under its cap: put a cold resistance on the next free suffix.");
    expect(text).not.toContain("Fire is");
    expect(text).not.toContain("mod.a");
  });

  it("puts the slots' mods one level deeper", () => {
    const items = guideBlocks(withGear()).filter((b) => b.kind === "item" && b.text.includes("Invented"));
    expect(items.some((b) => b.kind === "item" && b.depth === 1)).toBe(true);
  });

  it("gives the tool answer a short form: priorities, resistances, base and mod texts", () => {
    const gear = guideSummary(withGear()).gear as Record<string, unknown>;
    expect(gear.slots).toEqual([
      {
        slot: "Slot One",
        base: "Invented Base One",
        mods: ["+10% to Invented Resistance", "Invented damage stat A"],
      },
      {
        slot: "Slot Two",
        base: "Invented Base Two",
        mods: ["Invented life stat C", "Invented template stat"],
      },
    ]);
    expect(gear.priorities).toHaveLength(4);
    expect(gear.resistances).toContain(
      "Cold is 12% under its cap: put a cold resistance on the next free suffix.",
    );
    expect(guideSummary(assembleGuide(input())).gear).toBeUndefined();
  });
});
