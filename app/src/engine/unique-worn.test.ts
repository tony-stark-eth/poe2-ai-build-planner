import { describe, expect, it } from "vitest";
import type { UniqueCandidate, UniqueSlot } from "./protocol";
import { WORN_MAX, WORN_MIN_CHANGE, WORN_PER_SLOT, wornPreselection } from "./unique-worn";

let counter = 0;
function candidate(slot: UniqueSlot, damage: number, survival: number, extra: Partial<UniqueCandidate> = {}) {
  counter += 1;
  return {
    name: `n${String(counter).padStart(3, "0")}`,
    base: "Base",
    slot,
    levelRequirement: 1,
    damageChange: damage,
    survivalChange: survival,
    unmetAttributes: [],
    notCalculated: [],
    grantsSkill: null,
    costsSurvival: survival < 0,
    league: null,
    variant: null,
    ...extra,
  } satisfies UniqueCandidate;
}

describe("the pre-selection for the worn numbers", () => {
  it("takes per place the best three by damage and the best three by survival, each with at least two percent", () => {
    const list = [
      candidate("Helmet", 0.5, -0.1),
      candidate("Helmet", 0.4, -0.1),
      candidate("Helmet", 0.3, -0.1),
      candidate("Helmet", 0.2, -0.1),
      candidate("Helmet", 0.01, -0.1),
      candidate("Helmet", -0.1, 0.3),
      candidate("Helmet", -0.1, 0.019),
      candidate("Belt", 0.02, -0.3),
    ];
    const picked = wornPreselection(list, 90);
    expect(WORN_PER_SLOT).toBe(3);
    expect(WORN_MIN_CHANGE).toBe(0.02);
    expect(picked.map((c) => [c.slot, c.damageChange, c.survivalChange])).toEqual([
      ["Helmet", 0.5, -0.1],
      ["Helmet", 0.4, -0.1],
      ["Helmet", 0.3, -0.1],
      ["Helmet", -0.1, 0.3],
      ["Belt", 0.02, -0.3],
    ]);
  });

  it("leaves out what the character level cannot wear and counts an item that is good at both once", () => {
    const both = candidate("Boots", 0.3, 0.3);
    const high = candidate("Boots", 0.9, 0.9, { levelRequirement: 91 });
    const picked = wornPreselection([both, high], 90);
    expect(picked).toEqual([both]);
  });

  it("keeps at most 24, those with the largest better change first, ties by name, and answers by place then damage", () => {
    const list: UniqueCandidate[] = [];
    for (const slot of [
      "Helmet",
      "Body Armour",
      "Gloves",
      "Boots",
      "Amulet",
      "Ring 1",
      "Belt",
      "Weapon 1",
    ] as const)
      for (let i = 0; i < 4; i++) list.push(candidate(slot, 0.1 + i / 100, -0.2));
    const picked = wornPreselection(list, 90);
    expect(WORN_MAX).toBe(24);
    expect(picked).toHaveLength(24);
    // 32 items, three per place are taken, so 24 remain and each place has its three best
    for (const slot of ["Helmet", "Weapon 1"] as const)
      expect(picked.filter((c) => c.slot === slot).map((c) => Math.round(c.damageChange * 100))).toEqual([
        13, 12, 11,
      ]);
    // more places than the cut allows: the weakest go, ties by name
    const many: UniqueCandidate[] = [];
    for (const slot of [
      "Helmet",
      "Body Armour",
      "Gloves",
      "Boots",
      "Amulet",
      "Ring 1",
      "Belt",
      "Weapon 1",
      "Weapon 2",
    ] as const) {
      for (let i = 0; i < 3; i++) many.push(candidate(slot, 0.05, 0.05 + i / 100));
    }
    const cut = wornPreselection(many, 90);
    expect(cut).toHaveLength(24);
    expect(cut).toEqual(wornPreselection([...many].reverse(), 90));
  });

  it("is the same for the same ranking whatever the order it comes in", () => {
    const list = [
      candidate("Helmet", 0.5, 0.5),
      candidate("Gloves", 0.4, -0.1),
      candidate("Helmet", 0.3, 0.6),
      candidate("Gloves", 0.4, -0.1),
    ];
    expect(wornPreselection([...list].reverse(), 90)).toEqual(wornPreselection(list, 90));
  });
});
