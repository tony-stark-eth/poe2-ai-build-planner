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

  it("lists priorities from every piece's ranking: damage first, then hit points, one line per stat", () => {
    const gear = withGear().gear;
    expect(gear && gearPriorities(gear)).toEqual([
      "Invented damage stat 30 \u2014 about 40 % more damage",
      "Invented speed stat 8 \u2014 about 10 % more damage",
      "Invented life stat 30 \u2014 about 30 % more effective hit points",
      "Invented ward stat 5 \u2014 about 20 % more effective hit points",
    ]);
  });

  it("writes the block after the last step and before How to play, in the text", () => {
    const text = guideText(withGear());
    const at = text.indexOf("## Gear");
    expect(at).toBeGreaterThan(text.indexOf("## Level 20"));
    expect(at).toBeLessThan(text.indexOf("## About this guide"));
    expect(text).toContain("assume gear with these stats (tier typical)");
    expect(text).toContain(
      "- Slot One: Invented Base One\n- Look for: +10% to Invented Resistance (resistance), Invented damage stat 25 (damage)",
    );
    expect(text).toContain(
      "- Look for: Invented life stat 30 (hit points)\n- Also assumed: Invented template stat",
    );
    expect(text).not.toMatch(/\(prefix|\(suffix|from the template/);
    expect(text).toContain("- Cold: 63%, under the cap of 75%");
    expect(text).toContain(
      "Cold is 12% under its cap: look for cold resistance on the next piece you replace.",
    );
    expect(text).not.toContain("Fire is");
    expect(text).not.toContain("mod.a");
  });

  it("puts the slots' mods one level deeper", () => {
    const items = guideBlocks(withGear()).filter((b) => b.kind === "item" && b.text.startsWith("Look for"));
    expect(items.some((b) => b.kind === "item" && b.depth === 1)).toBe(true);
  });

  it("gives the tool answer a short form: priorities, resistances, base and mod texts", () => {
    const gear = guideSummary(withGear()).gear as Record<string, unknown>;
    expect(gear.slots).toEqual([
      {
        slot: "Slot One",
        base: "Invented Base One",
        lookFor: ["+10% to Invented Resistance (resistance)", "Invented damage stat 25 (damage)"],
        alsoAssumed: [],
      },
      {
        slot: "Slot Two",
        base: "Invented Base Two",
        lookFor: ["Invented life stat 30 (hit points)"],
        alsoAssumed: ["Invented template stat"],
      },
    ]);
    expect(gear.priorities).toHaveLength(4);
    expect(gear.resistances).toContain(
      "Cold is 12% under its cap: look for cold resistance on the next piece you replace.",
    );
    expect(guideSummary(assembleGuide(input())).gear).toBeUndefined();
  });
});
