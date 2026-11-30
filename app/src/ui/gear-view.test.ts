import { describe, expect, it } from "vitest";
import { gearCheck, gearFacts, gearPlan } from "../guide/fixtures";
import { gearViewOf } from "./gear-view";

const plan = () => ({ pieces: gearPlan(), check: gearCheck(), facts: gearFacts() });

describe("the view of the assumed gear", () => {
  it("has the intro with the tier and what a tier means, built from the facts", () => {
    const view = gearViewOf("typical", plan());
    expect(view.intro).toContain("tier typical");
    expect(view.intro).toContain("up to 3 prefixes and 3 suffixes");
  });

  it("has a block per slot with its requirements and the stats: look for first, then also assumed, each with tag and tier", () => {
    const view = gearViewOf("typical", plan());
    expect(view.slots.map((s) => s.slot)).toEqual(["Slot One", "Slot Two"]);
    expect(view.slots[0]?.requires).toBe("Requires level 58, 121 Intelligence");
    expect(view.slots[1]?.requires).toBe("");
    expect(view.slots[0]?.stats).toEqual([
      { text: "+10% to Invented Resistance", tag: "resistance", tier: "" },
      { text: "Invented damage stat 25", tag: "damage", tier: "tier 1 of 5, item level 81" },
    ]);
    expect(view.slots[1]?.stats).toEqual([
      { text: "Invented life stat 30", tag: "hit points", tier: "tier 2 of 4, item level 45" },
      { text: "Invented template stat", tag: "also assumed", tier: "tier 3 of 4, item level 30" },
    ]);
  });

  it("puts a template stat after the measured ones even when the engine listed it first", () => {
    const pieces = gearPlan().slice(1);
    const [piece] = pieces;
    if (piece) piece.mods.reverse();
    const view = gearViewOf("typical", { pieces, check: [], facts: null });
    expect(view.slots[0]?.stats.map((s) => s.tag)).toEqual(["hit points", "also assumed"]);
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
    expect(view.intro).toContain("Tier 1 is the best");
  });
});
