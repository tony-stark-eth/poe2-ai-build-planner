import { describe, expect, it } from "vitest";
import { gearCheck, gearFacts, gearPlan } from "../guide/fixtures";
import { gearViewOf } from "./gear-view";

const plan = () => ({ pieces: gearPlan(), check: gearCheck(), facts: gearFacts() });

describe("the view of the assumed gear", () => {
  it("has one plain sentence with the tier, and what a tier means (built from the facts) apart for the fold", () => {
    const view = gearViewOf("typical", plan());
    expect(view.intro).toContain("tier typical");
    expect(view.intro).not.toContain("Typical: five stats per piece");
    expect(view.how).toContain("Typical: five stats per piece");
  });

  it("names the resistance penalty the numbers count, when it is known", () => {
    // in the fold, so the intro stays one sentence
    expect(gearViewOf("typical", plan(), [], "Act 2 (-10%)").how).toContain('the penalty "Act 2 (-10%)"');
    expect(gearViewOf("typical", plan(), [], "Act 2 (-10%)").intro).not.toContain("penalty");
    expect(gearViewOf("typical", plan()).how).not.toContain("penalty");
  });

  it("has a block per slot with its requirements and the stats: look for first, then also assumed, each with tag and tier", () => {
    const view = gearViewOf("typical", plan());
    expect(view.slots.map((s) => s.slot)).toEqual(["Slot One", "Slot Two"]);
    expect(view.slots[0]?.requires).toBe("Requires level 58, 121 Intelligence");
    expect(view.slots[1]?.requires).toBe("");
    expect(view.slots[0]?.stats).toEqual([
      { text: "+10% to Invented Resistance", tag: "resistance", tier: "" },
      { text: "Invented damage stat 25", tag: "about 25 % more damage", tier: "tier 1 of 5, item level 81" },
    ]);
    expect(view.slots[1]?.stats).toEqual([
      {
        text: "Invented life stat 30",
        tag: "about 30 % more hit points",
        tier: "tier 2 of 4, item level 45",
      },
      { text: "Invented template stat", tag: "extra", tier: "tier 3 of 4, item level 30" },
    ]);
  });

  it("shows the sockets of a piece and what sits in them, and nothing for a piece without", () => {
    const pieces = gearPlan().map((p, i) =>
      i === 0
        ? {
            ...p,
            sockets: 2,
            runes: [
              { name: "Invented Cold Rune", text: "+18% to Cold Resistance" },
              { name: "Invented Cold Rune", text: "+18% to Cold Resistance" },
            ],
          }
        : p,
    );
    const view = gearViewOf("typical", { pieces, check: gearCheck(), facts: gearFacts() });
    expect(view.slots[0]?.runes).toBe("Sockets: 2 \u00d7 Invented Cold Rune (+18% to Cold Resistance each)");
    expect(view.slots[1]?.runes).toBe("");
  });

  it("puts a template stat after the measured ones even when the engine listed it first", () => {
    const pieces = gearPlan().slice(1);
    const [piece] = pieces;
    if (piece) piece.mods.reverse();
    const view = gearViewOf("typical", { pieces, check: [], facts: null });
    expect(view.slots[0]?.stats.map((s) => s.tag)).toEqual(["about 30 % more hit points", "extra"]);
  });

  it("shows the number of the reason for damage and defence, the word for resistance, template and a stat without a measure", () => {
    const view = gearViewOf("typical", plan());
    expect(view.how).toContain(
      "A percentage is what the stat adds with the other stats of the piece in place",
    );
    expect(view.slots[0]?.stats.map((s) => s.tag)).toEqual(["resistance", "about 25 % more damage"]);
    expect(view.slots[1]?.stats.map((s) => s.tag)).toEqual(["about 30 % more hit points", "extra"]);
    const small = gearPlan().map((p) => ({
      ...p,
      mods: p.mods.map((m) => (m.why === "damage" ? { ...m, damage: 0.004 } : m)),
    }));
    expect(gearViewOf("typical", { pieces: small, check: [], facts: null }).slots[0]?.stats[1]?.tag).toBe(
      "under 1 % more damage",
    );
    const bare = gearPlan().map((p) => ({
      ...p,
      mods: p.mods.map((m) => ({ ...m, damage: null, ehp: null })),
    }));
    const none = gearViewOf("typical", { pieces: bare, check: [], facts: null });
    expect(none.slots.flatMap((s) => s.stats.map((x) => x.tag))).toEqual([
      "resistance",
      "damage",
      "hit points",
      "extra",
    ]);
    expect(none.how).not.toContain("A percentage");
  });

  it("lists the resistances, and works for a build saved before the facts and tiers were kept", () => {
    expect(gearViewOf("typical", plan()).resistances).toContain("Cold: 63%, under the cap of 75%");
    const old = gearPlan().map((p) => ({
      slot: p.slot,
      base: p.base,
      damage: null,
      ehp: null,
      mods: p.mods.map((m) => ({
        id: m.id,
        text: m.text,
        kind: m.kind,
        why: m.why,
        damage: null,
        ehp: null,
      })),
    }));
    const view = gearViewOf("starter", { pieces: old, check: [], facts: null });
    expect(view.resistances).toEqual([]);
    expect(view.slots.every((s) => s.requires === "" && s.stats.every((x) => x.tier === ""))).toBe(true);
    expect(view.how).toContain("Tier 1 is the best");
  });

  it("shows a worn unique item in its place: no rare stats, the item's own facts, and a way to take it off", () => {
    const pieces = gearPlan().map((p, i) =>
      i === 0 ? { ...p, mods: [], unique: true, sockets: 0, runes: [] } : p,
    );
    const worn = [
      {
        slot: "Slot One" as never,
        name: "Item A, Base One",
        base: "Base One",
        levelRequirement: 40,
        worn: true,
        notCalculated: ["Invented line"],
        grantsSkill: null,
        unmetAttributes: [],
      },
    ];
    const view = gearViewOf("typical", { pieces, check: gearCheck(), facts: gearFacts() }, worn);
    const [first, second] = view.slots;
    expect(first?.stats).toEqual([]);
    expect(first?.requires).toBe("");
    expect(first?.runes).toBe("");
    expect(first?.unique).toMatchObject({
      name: "Item A",
      label: "Unique item",
      level: "Can be worn from level 40",
    });
    expect(second?.unique).toBeNull();
    expect(second?.stats.length).toBeGreaterThan(0);
  });

  it("keeps the rare piece of a place whose unique item the level does not allow yet and says so", () => {
    const worn = [
      {
        slot: "Slot Two" as never,
        name: "Item B",
        base: "Base Two",
        levelRequirement: 80,
        worn: false,
        notCalculated: [],
        grantsSkill: null,
        unmetAttributes: [],
      },
    ];
    const view = gearViewOf("typical", plan(), worn);
    expect(view.slots[1]?.unique).toBeNull();
    expect(view.slots[1]?.pending?.name).toBe("Item B");
    expect(view.slots[1]?.stats.length).toBeGreaterThan(0);
  });
});
