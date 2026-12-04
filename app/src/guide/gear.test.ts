import { describe, expect, it } from "vitest";
import type { MaxHit } from "../engine/protocol";
import { guideBlocks } from "./blocks";
import { exactAnswers, gearCheck, gearFacts, gearPlan, input } from "./fixtures";
import {
  gearHow,
  gearIntro,
  gearOf,
  gearPriorities,
  maxHitAssumptions,
  maxHitLine,
  requirementLine,
  runeLine,
  STEP_PRIORITY_MAX,
  stepGear,
  tierMeaning,
  tierText,
  upgradeLine,
  weakElementSentence,
} from "./gear";
import { assembleGuide } from "./guide";
import { guideSummary } from "./summary";
import { guideText } from "./text";

const withGear = () => {
  const answers = exactAnswers();
  const last = answers[2];
  if (last) {
    last.gearPlan = gearPlan();
    last.gearCheck = gearCheck();
    last.gearFacts = gearFacts();
  }
  return assembleGuide(input({ answers }));
};

const runeBase = { slot: "Slot One", base: "Invented Base One", mods: [], damage: null, ehp: null };
const rune = (name: string, text: string) => ({ name, text });

describe("the line about the sockets of a piece", () => {
  it("names equal runes together with their mod line", () => {
    const line = runeLine({
      ...runeBase,
      sockets: 2,
      runes: [
        rune("Invented Cold Rune", "+18% to Cold Resistance"),
        rune("Invented Cold Rune", "+18% to Cold Resistance"),
      ],
    });
    expect(line).toBe("Sockets: 2 \u00d7 Invented Cold Rune (+18% to Cold Resistance each)");
  });

  it("names different runes one after the other and a single rune without 'each'", () => {
    const line = runeLine({
      ...runeBase,
      sockets: 2,
      runes: [
        rune("Invented Fire Rune", "+14% to Fire Resistance"),
        rune("Invented Cold Rune", "+14% to Cold Resistance"),
      ],
    });
    expect(line).toBe(
      "Sockets: 1 \u00d7 Invented Fire Rune (+14% to Fire Resistance), 1 \u00d7 Invented Cold Rune (+14% to Cold Resistance)",
    );
  });

  it("counts the empty sockets", () => {
    expect(
      runeLine({ ...runeBase, sockets: 2, runes: [rune("Invented Fire Rune", "+14% to Fire Resistance")] }),
    ).toBe("Sockets: 1 \u00d7 Invented Fire Rune (+14% to Fire Resistance), 1 empty");
    expect(runeLine({ ...runeBase, sockets: 2, runes: [] })).toBe("Sockets: 2 empty");
  });

  it("is empty for a piece without sockets or from a plan that has none", () => {
    expect(runeLine({ ...runeBase, sockets: 0, runes: [] })).toBe("");
    expect(runeLine(runeBase)).toBe("");
  });

  it("appears in the guide's blocks under its piece, and in the summary", () => {
    const answers = exactAnswers();
    const last = answers[2];
    if (last) {
      last.gearPlan = gearPlan().map((p, i) =>
        i === 0 ? { ...p, sockets: 1, runes: [rune("Invented Fire Rune", "+14% to Fire Resistance")] } : p,
      );
      last.gearCheck = gearCheck();
      last.gearFacts = gearFacts();
    }
    const guide = assembleGuide(input({ answers }));
    const texts = guideBlocks(guide).map((b) => ("text" in b ? b.text : ""));
    const at = texts.indexOf("Sockets: 1 \u00d7 Invented Fire Rune (+14% to Fire Resistance)");
    expect(at).toBeGreaterThan(texts.indexOf("Slot One: Invented Base One"));
    expect(at).toBeLessThan(texts.indexOf("Slot Two: Invented Base Two"));
    expect(JSON.stringify(guideSummary(guide))).toContain(
      '"sockets":"Sockets: 1 \u00d7 Invented Fire Rune (+14% to Fire Resistance)"',
    );
  });
});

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
      "Invented speed stat 8 \u2014 about 10 % more damage (not on the assumed gear: an upgrade beyond these numbers)",
      "Invented life stat 30 \u2014 about 30 % more effective hit points",
      "Invented ward stat 5 \u2014 about 20 % more effective hit points (not on the assumed gear: an upgrade beyond these numbers)",
    ]);
  });

  it("filters stats that round to 0 % before choosing, so they take no place and keep their other line", () => {
    const base = withGear().gear as NonNullable<ReturnType<typeof withGear>["gear"]>;
    const r = (n: number, damage: number, ehp: number) => ({
      kind: "prefix" as const,
      id: `inv${n}`,
      text: `Invented stat ${"abcdefgh"[n]}`,
      damage,
      ehp,
    });
    const ranking = [
      r(0, 0.004, 0.05),
      r(1, 0.3, 0),
      r(2, 0.2, 0),
      r(3, 0.15, 0),
      r(5, 0, 0.4),
      r(6, 0, 0.3),
    ];
    const gear = { ...base, pieces: [{ ...base.pieces[0], mods: [], ranking }] } as typeof base;
    const lines = gearPriorities(gear);
    expect(lines).toHaveLength(6);
    expect(lines.some((l) => l.includes("Invented stat a \u2014 about 5 % more effective hit points"))).toBe(
      true,
    );
    expect(lines.some((l) => l.includes("about 0 %"))).toBe(false);
  });

  it("writes the block after the last step and before How to play, in the text", () => {
    const text = guideText(withGear());
    const at = text.indexOf("## Gear");
    expect(at).toBeGreaterThan(text.indexOf("## Level 20"));
    expect(at).toBeLessThan(text.indexOf("## About this guide"));
    expect(text).toContain("This is the gear of the last step, level 20 (tier typical).");
    expect(gearIntro("typical")).toContain("assume gear with these stats (tier typical)");
    expect(text).toContain(
      "- Slot One: Invented Base One\n  - Requires level 58, 121 Intelligence\n  - Look for: +10% to Invented Resistance (resistance), Invented damage stat 25 (damage, tier 1 of 5, item level 81)",
    );
    expect(text).toContain(
      "  - Look for: Invented life stat 30 (hit points, tier 2 of 4, item level 45)\n  - Also assumed: Invented template stat (tier 3 of 4, item level 30)",
    );
    expect(text).not.toMatch(/\(prefix|\(suffix|from the template/);
    expect(text).toContain("- Cold: 63%, under the cap of 75%");
    expect(text).toContain(
      "Cold is 12% under its cap: look for cold resistance on the next piece you replace.",
    );
    expect(text).not.toContain("Fire is");
    expect(text).not.toContain("mod.a");
  });

  it("names at every step what to look for at its level, and points the last step to the full list", () => {
    const answers = exactAnswers();
    for (const a of answers) {
      a.gearPlan = gearPlan();
      a.gearCheck = gearCheck();
      a.gearFacts = gearFacts();
    }
    const first = answers[0];
    const piece = first?.gearPlan?.[0];
    if (piece) piece.slot = "Weapon 1";
    const guide = assembleGuide(input({ answers }));
    const look = guide.sections[0]?.answer?.gearLook;
    expect(look?.lookFor.length).toBeLessThanOrEqual(STEP_PRIORITY_MAX);
    expect(look?.lookFor[0]).toBe("Invented damage stat 30 \u2014 about 40 % more damage");
    expect(look?.weapons).toEqual(["Invented Base One"]);
    const text = guideText(guide);
    expect(text.split("### Gear to look for at this level").length - 1).toBe(guide.sections.length);
    expect(text).toContain("Weapons the numbers assume: Invented Base One.");
    expect(text.split('The full list for this level is in the section "Gear" below.').length - 1).toBe(1);
    // a step without a plan has no such lines
    expect(guideText(withGear()).split("### Gear to look for at this level").length - 1).toBe(1);
    expect(stepGear(null)).toBeNull();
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
        requires: "Requires level 58, 121 Intelligence",
        lookFor: [
          "+10% to Invented Resistance (resistance)",
          "Invented damage stat 25 (damage, tier 1 of 5, item level 81)",
        ],
        alsoAssumed: [],
        stats: [
          { text: "+10% to Invented Resistance", kind: "suffix", tier: null, tiers: null, itemLevel: null },
          { text: "Invented damage stat 25", kind: "prefix", tier: 1, tiers: 5, itemLevel: 81 },
        ],
      },
      {
        slot: "Slot Two",
        base: "Invented Base Two",
        lookFor: ["Invented life stat 30 (hit points, tier 2 of 4, item level 45)"],
        alsoAssumed: ["Invented template stat (tier 3 of 4, item level 30)"],
        stats: [
          { text: "Invented life stat 30", kind: "prefix", tier: 2, tiers: 4, itemLevel: 45 },
          { text: "Invented template stat", kind: "prefix", tier: 3, tiers: 4, itemLevel: 30 },
        ],
      },
    ]);
    expect(gear.priorities).toHaveLength(4);
    expect(gear.resistances).toContain(
      "Cold is 12% under its cap: look for cold resistance on the next piece you replace.",
    );
    expect(guideSummary(assembleGuide(input())).gear).toBeUndefined();
  });

  it("writes the tier of a stat and what a piece requires, and leaves them out where the engine gave none", () => {
    const [one, two] = gearPlan();
    expect(tierText(one?.mods[1] as never)).toBe("tier 1 of 5, item level 81");
    expect(tierText(one?.mods[0] as never)).toBe("");
    expect(requirementLine(one?.requires)).toBe("Requires level 58, 121 Intelligence");
    expect(requirementLine(two?.requires)).toBe("");
    expect(requirementLine({ level: 20, str: 30, dex: 0, int: null })).toBe("Requires level 20, 30 Strength");
  });

  it("says what a tier means from the facts of the gear tier, and without them", () => {
    expect(tierMeaning(gearFacts(), "typical")).toContain(
      "Typical: five stats per piece, the three that help your build most one tier below the best your level allows, the others two tiers below, average rolls.",
    );
    expect(tierMeaning(null)).toContain("Tier 1 is the best");
    expect(tierMeaning(null)).not.toContain("prefixes");
    const strong = { prefixes: 3, suffixes: 3, roll: 0.8, below: 1, belowPicked: 0, resists: 1, picks: 4 };
    expect(gearHow("strong", strong)).toContain(
      "Strong: six stats per piece, the four that help your build most at the best your level allows, the others one tier below, high rolls. This is what characters at the top of the ladder wear.",
    );
    expect(gearIntro("strong", 20)).not.toContain("Strong:");
    expect(gearIntro("strong")).toContain("tier strong");
    const starter = { prefixes: 2, suffixes: 2, roll: 0.25, below: 3, belowPicked: 3, resists: 1, picks: 1 };
    expect(tierMeaning(starter, "starter")).toContain(
      "Starter: four stats per piece, each three tiers below the best your level allows, low rolls.",
    );
    expect(tierMeaning({ prefixes: 3, suffixes: 3, roll: 0.5 })).toContain("up to 3 prefixes and 3 suffixes");
  });
});

describe("the line 'Upgrade first'", () => {
  const up = (slot: string, damage: number, ehp = 0) => ({ slot, damage, ehp });

  it("names the three slots with the largest damage gain, then the slot that only brings hit points", () => {
    const line = upgradeLine([
      up("Helmet", 0.03, 0.2),
      up("Body Armour", 0.12),
      up("Gloves", 0.08),
      up("Boots", 0.05),
      up("Amulet", 0, 0.05),
      up("Belt", 0.001, 0.09),
    ]);
    expect(line).toBe(
      "Upgrade first: Body Armour (about 12 % more damage), Gloves (about 8 %), Boots (about 5 %), Belt (about 9 % more effective hit points)",
    );
  });

  it("leaves out slots with no gain, breaks ties by the fixed slot order and calls the weapon slots by their plain names", () => {
    expect(
      upgradeLine([up("Ring 2", 0.1), up("Weapon 2", 0.1), up("Weapon 1", 0.1), up("Helmet", -0.2, -0.1)]),
    ).toBe("Upgrade first: Weapon (about 10 % more damage), Off-hand (about 10 %), Ring 2 (about 10 %)");
    expect(upgradeLine([up("Helmet", 0.004, 0.004)])).toBeUndefined();
    expect(upgradeLine([])).toBeUndefined();
    expect(upgradeLine(undefined)).toBeUndefined();
  });

  it("does not depend on the order the engine listed the slots in", () => {
    const list = [up("Boots", 0.05), up("Gloves", 0.08), up("Helmet", 0.08), up("Belt", 0, 0.1)];
    expect(upgradeLine([...list].reverse())).toBe(upgradeLine(list));
  });

  it("goes into the step's gear lines, in the text, and into the last step beside the pointer to the full list", () => {
    const answers = exactAnswers();
    for (const a of answers) {
      a.gearPlan = gearPlan();
      a.gearCheck = gearCheck();
      a.gearFacts = gearFacts();
      a.slotUpgrades = [up("Helmet", 0.2), up("Boots", 0.1, 0.3)];
    }
    const guide = assembleGuide(input({ answers }));
    expect(guide.sections[0]?.answer?.gearLook?.upgrade).toBe(
      "Upgrade first: Helmet (about 20 % more damage), Boots (about 10 %)",
    );
    const text = guideText(guide);
    expect(text.split("Upgrade first: Helmet (about 20 % more damage), Boots (about 10 %)").length - 1).toBe(
      guide.sections.length,
    );
    expect(stepGear(null, [up("Helmet", 0.2)])).toBeNull();
  });

  it("leaves a guide without measured upgrades as it was", () => {
    expect(guideText(withGear())).not.toContain("Upgrade first");
  });
});

describe("the largest hit survived", () => {
  const hit = (over: Partial<MaxHit> = {}): MaxHit => ({
    physical: 1234,
    fire: 2345,
    cold: 2345,
    lightning: 2345,
    chaos: 987,
    enemy: "Test Enemy",
    ...over,
  });

  it("says elemental with the lowest value when the elements lie within 1 % of each other, and names them apart above that", () => {
    const base = { physical: 100, chaos: 50, enemy: null };
    expect(maxHitLine({ ...base, fire: 9296, cold: 9295, lightning: 9295 })).toBe(
      "Largest hit you survive at full life: physical 100, elemental 9,295, chaos 50.",
    );
    expect(maxHitLine({ ...base, fire: 1000, cold: 990, lightning: 1000 })).toBe(
      "Largest hit you survive at full life: physical 100, elemental 990, chaos 50.",
    );
    expect(maxHitLine({ ...base, fire: 1000, cold: 989, lightning: 1000 })).toBe(
      "Largest hit you survive at full life: physical 100, fire 1,000, cold 989, lightning 1,000, chaos 50.",
    );
  });

  it("says elemental when the three elements are equal, and ends with a full stop", () => {
    expect(maxHitLine(hit())).toBe(
      "Largest hit you survive at full life: physical 1,234, elemental 2,345, chaos 987.",
    );
  });

  it("names the three elements otherwise, with thousands separated", () => {
    expect(maxHitLine(hit({ cold: 1980, fire: 12345 }))).toBe(
      "Largest hit you survive at full life: physical 1,234, fire 12,345, cold 1,980, lightning 2,345, chaos 987.",
    );
  });

  it("leaves out a missing value, and gives no line when all are missing or there is no field", () => {
    expect(maxHitLine(hit({ physical: null, chaos: null }))).toBe(
      "Largest hit you survive at full life: elemental 2,345.",
    );
    expect(maxHitLine(hit({ fire: null }))).toContain("cold 2,345, lightning 2,345");
    expect(
      maxHitLine({ physical: null, fire: null, cold: null, lightning: null, chaos: null, enemy: null }),
    ).toBeNull();
    expect(maxHitLine(undefined)).toBeNull();
  });

  it("gives no sentence under a gap of 5 %, and one at the gap", () => {
    expect(weakElementSentence(hit())).toBeNull();
    expect(weakElementSentence(hit({ cold: 2300 }))).toBeNull();
    expect(weakElementSentence(hit({ cold: 2000 }))).toBe(
      "Your weakest element is cold: a cold hit above 2,000 is more than you survive at full life.",
    );
    expect(weakElementSentence(undefined)).toBeNull();
  });

  it("names two weak elements in one sentence", () => {
    expect(weakElementSentence(hit({ fire: 2010, cold: 1980, lightning: 3000 }))).toBe(
      "Your weakest elements are fire and cold: a fire hit above 2,010 or a cold hit above 1,980 is more than you survive at full life.",
    );
  });

  it("never names physical or chaos", () => {
    expect(weakElementSentence(hit({ physical: 1, chaos: 1 }))).toBeNull();
  });

  it("takes the enemy from the answer for the assumption", () => {
    expect(maxHitAssumptions("Test Enemy")[0]).toContain(
      'its enemy setting "Test Enemy" with the resistance penalty',
    );
    expect(maxHitAssumptions(null)[0]).toContain("calculated against its enemy setting with");
    expect(maxHitAssumptions("X")[1]).toContain("does not know which damage a given boss deals");
  });
});
