import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { fakeCheckSlot, fakeItemCheck } from "../tools/fakes";
import { cardView, type ItemCheckInput } from "./item-check-view";

const input = (
  over: Partial<ItemCheckInput> = {},
  slots = [fakeCheckSlot()],
  own = false,
): ItemCheckInput => ({
  check: fakeItemCheck({ slots, ownItems: own }),
  playerLevel: null,
  assumed: { level: 90, tierLabel: "Typical" },
  ...over,
});
const block = (slot: Parameters<typeof fakeCheckSlot>[0], over: Partial<ItemCheckInput> = {}) =>
  cardView(input(over, [fakeCheckSlot(slot)])).blocks[0];
const stats = (dps: number, ehp: number) => statsOf({ TotalDPS: dps, TotalEHP: ehp });

describe("the card of a checked item", () => {
  it("names the item and its base and has a block for each place in the engine's order", () => {
    const card = cardView(input({}, [fakeCheckSlot({ slot: "Ring 2" }), fakeCheckSlot({ slot: "Ring 1" })]));
    expect(card.title).toBe("Tester's Find");
    expect(card.base).toBe("Test Ring");
    expect(card.blocks.map((b) => b.key)).toEqual(["Ring 2", "Ring 1"]);
  });

  it("says what is replaced: the assumed piece, an item, a unique the planner wears, or an empty place", () => {
    expect(block({ replaces: { name: "Gear Ring 1", assumed: true } })?.heading).toBe(
      "In Ring 1, instead of the assumed ring",
    );
    expect(block({ slot: "Gloves", replaces: { name: "Tester's Grip", assumed: false } })?.heading).toBe(
      "In Gloves, instead of Tester's Grip",
    );
    expect(block({ slot: "Gloves", replaces: null })?.heading).toBe("In Gloves (empty now)");
  });

  it("gives the five verdicts", () => {
    const better = block({ after: stats(1100, 2000) });
    expect(better?.verdict).toBe("better");
    expect(better?.verdictText).toBe("Better than what this build wears there.");
    const trade = block({ after: stats(1300, 1500) });
    expect(trade?.verdictText).toBe("A trade: more damage, less survival.");
    const attributes = block({
      after: stats(1100, 2000),
      unmetAttributes: [{ attribute: "str", required: 50, have: 30 }],
    });
    expect(attributes?.verdict).toBe("attributes");
    expect(attributes?.verdictText).toBe("Would help, but your character lacks the attributes.");
    const same = block({ after: stats(1010, 1990) });
    expect(same?.verdict).toBe("same");
    expect(same?.verdictText).toBe("About the same as what this build wears there.");
    const no = block({ after: stats(800, 2000) });
    expect(no?.verdict).toBe("no");
    expect(no?.verdictText).toBe("Not better than what this build wears there.");
  });

  it("writes the numbers as the head does, with damage over time where the figure has it", () => {
    expect(block({ before: stats(12345, 2000), after: stats(13210, 2000) })?.numbers).toEqual([
      "Damage: 12,345 → 13,210 (+7.0 %)",
      "EHP: 2,000 → 2,000 (+0.0 %)",
    ]);
    const dot = block({
      before: statsOf({ TotalDPS: 100, CombinedDPS: 500, TotalEHP: 10 }),
      after: statsOf({ TotalDPS: 100, CombinedDPS: 400, TotalEHP: 10 }),
    });
    expect(dot?.numbers[0]).toBe("Damage with damage over time: 500 → 400 (-20.0 %)");
  });

  it("lists only the resistances that change, and says when one falls under its cap", () => {
    const same = block({});
    expect(same?.resistances).toEqual([]);
    expect(same?.resistanceNote).toBeNull();
    const lost = block({
      resistancesBefore: [
        { element: "Fire", total: 75, cap: 75 },
        { element: "Cold", total: 40, cap: 75 },
      ],
      resistancesAfter: [
        { element: "Fire", total: 52, cap: 75 },
        { element: "Cold", total: 40, cap: 75 },
      ],
    });
    expect(lost?.resistances).toEqual(["Fire resistance: 75 % → 52 % (cap 75 %)"]);
    expect(lost?.resistanceNote).toBe(
      "You lose resistance the current piece gave. Other pieces can make up for it.",
    );
  });

  it("says what is missing: level with and without the player's level, attributes, no damage, the off-hand", () => {
    const level = block({ levelRequirement: 52, characterLevel: 40 });
    expect(level?.missing).toEqual(["Needs level 52. The build is level 40."]);
    const withPlayer = block({ levelRequirement: 52, characterLevel: 40 }, { playerLevel: 30 });
    expect(withPlayer?.missing).toEqual([
      "Needs level 52. The build is level 40.",
      "Needs level 52. You are level 30.",
    ]);
    expect(block({ levelRequirement: 20, characterLevel: 40 }, { playerLevel: 30 })?.missing).toEqual([]);
    const lack = block({ unmetAttributes: [{ attribute: "str", required: 50, have: 30 }] });
    expect(lack?.missing).toEqual(["Needs 20 more Strength."]);
    expect(block({ after: stats(0, 100) })?.missing).toContain(
      "Your main skill deals no damage with this item.",
    );
    expect(block({ twoHandedOffhand: true })?.missing).toContain(
      "A two-handed weapon: the off-hand item comes off.",
    );
    expect(block({ quiverOff: true })?.missing).toContain("A quiver needs a bow: the quiver comes off.");
    expect(block({ quiverOff: true })?.missing).not.toContain(
      "A two-handed weapon: the off-hand item comes off.",
    );
  });

  it("is honest about lines Path of Building does not calculate and about a granted skill", () => {
    const b = block({ notCalculated: ["Tester's whimsy", "Tester's oddity"], grantsSkill: "Test Bolt" });
    expect(b?.notCalculated).toEqual({
      intro: "Path of Building does not calculate 2 lines of this item, so the numbers leave them out:",
      lines: ["Tester's whimsy", "Tester's oddity"],
    });
    expect(b?.grants).toBe(
      "It grants the skill Test Bolt. The numbers are for your main skill; what that skill does itself is not in them.",
    );
    expect(block({})?.notCalculated).toBeNull();
    expect(block({})?.grants).toBeNull();
  });

  it("ends with the foot for assumed gear or for the player's own items", () => {
    expect(cardView(input()).footer).toEqual([
      "Compared with the assumed gear of this build: level 90, Typical gear. Your own gear may be weaker or stronger.",
      "This check changes nothing in your build.",
    ]);
    expect(cardView(input({}, [fakeCheckSlot()], true)).footer).toEqual([
      "Compared with the items this build wears.",
      "This check changes nothing in your build.",
    ]);
  });
});
