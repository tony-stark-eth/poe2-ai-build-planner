import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answer, input, node, pack, stats } from "./fixtures";
import { assembleGuide } from "./guide";
import { formatGuideNumber, guideText } from "./text";

describe("formatGuideNumber", () => {
  it("groups with a comma and keeps at most one decimal with a point", () => {
    expect(formatGuideNumber(1234567)).toBe("1,234,567");
    expect(formatGuideNumber(1234.56)).toBe("1,234.6");
    expect(formatGuideNumber(999.96)).toBe("1,000");
    expect(formatGuideNumber(12.04)).toBe("12");
    expect(formatGuideNumber(-60)).toBe("-60");
    expect(formatGuideNumber(-0.01)).toBe("0");
    expect(formatGuideNumber(null)).toBe("-");
    expect(formatGuideNumber(Number.NaN)).toBe("-");
  });
});

const PEN = 'The resistances under "Numbers" already include it.';

describe("guideText", () => {
  const small = () => {
    const base = input();
    return assembleGuide(
      input({
        order: {
          passive: [node(1), node(2, "strength")],
          ascendancy: [],
          notOrdered: [node(900, undefined, "keystone")],
        },
        checkpoints: [{ level: 5, label: "End of Act 1", act: 1 }],
        points: [{ passive: 2, ascendancy: 0, assumed: ["Assumption P."] }],
        answers: [
          answer({
            resistancePenalty: 0,
            gemLevel: 2,
            supports: [{ id: "sup.a", name: "Support A", tier: 1 }],
            counted: { used: 3, ascendancyUsed: 0, weaponSet1: 0, weaponSet2: 0, extra: 0, max: 99 },
          }),
        ],
        build: { ...base.build, level: 5, exclude: ["sup.q"] },
        pack: pack({
          rules: {
            levels: { maxLevel: 50, passivePointsPerLevel: 2 },
            questRewards: {
              entries: [
                { act: 1, areaLevel: 5, weaponSetPoints: 1, description: "Quest A", reward: "Reward A" },
              ],
            },
          },
        }),
      }),
    );
  };

  const expected = `# Leveling guide: Class X / Ascendancy Y, Skill Z

## At a glance

- You play: Skill Z as Class X / Ascendancy Y
- At level 5: 1,235 damage, 20,000 survival (effective hit points)

## End of Act 1 (level 5)

Points: 2 passive, 0 ascendancy. Gem level: 2 (how far your skill gem is levelled up by then).

### Take these nodes in this order

Each numbered line is a bigger node to reach; "On the way" names the small nodes between it and what you already have. A line that starts "Towards" lists small nodes that lead to a bigger node you take in a later step (Intelligence ×18 means 18 small Intelligence nodes). Search the tree in the planner for a node's name to see where it is. The points are for the finished build from the first level on: nothing has to be refunded when the skill changes.

1. Take: Node 1, Strength ×1

### Support Gems

- Skill Z (main skill)
  - Support A (tier 1), new

The tier is the version of the Support Gem: tier 1 is the plain one, a higher tier is a stronger version of the same gem.

### Numbers

- DPS: 1,235
- Life: 1,000
- Mana: 50
- Spirit: 30
- EHP: 20,000
- Armour: 0
- Evasion: 0
- Fire: 75%
- Cold: -10%
- Lightning: 0%
- Chaos: -60%

### Quest rewards

- Act 1, area level 5, Quest A: Reward A (1 passive point)

Weapon Set Passive Skill Points count as passive points in this guide: its lists spend them like any other point.

### Notes

- The build has 1 passive points more than the rules give at level 5.

## Not placed in the order

Take these with the last checkpoint, in any order that stays connected.

1. Node 900

## About this guide

- Format: 36
- Game version: 9.9.9
- App version: 0.0.0-test
- Path of Building 2 commit: pob0000
- Upstream commit: up00000
- Engine id: eeee0000ffff1111
- Rules id: aaaabbbbccccdddd
- Campaign facts id: 1111222233334444
- Input id: 0123456789abcdef
- Build level: 5
- Gear tier: typical
- Excluded Support Gems: sup.q
- Goal: Damage

## Assumptions

- The gear is assumed, not yours: the planner makes typical-tier gear with elemental resistances for each level, fills the armour sockets with resistance runes up to the cap and chooses the Support Gems by calculation.
- Quest rewards count from the level of their area.
- Assumption P.
`;

  it("gives the same string twice and matches the fixed text", () => {
    const first = guideText(small());
    expect(guideText(small())).toBe(first);
    expect(first.endsWith("\n")).toBe(true);
    expect(first.endsWith("\n\n")).toBe(false);
    expect(first).toBe(expected);
  });

  it("puts the technical list after the last section", () => {
    const text = guideText(small());
    expect(text.indexOf("## About this guide")).toBeGreaterThan(text.indexOf("## Not placed in the order"));
    expect(text.indexOf("- Format: 36")).toBeGreaterThan(text.indexOf("## End of Act 1"));
    expect(text.indexOf("## Assumptions")).toBeGreaterThan(text.indexOf("## About this guide"));
  });

  it("indents the options of a choice under their quest", () => {
    const text = guideText(assembleGuide(input()));
    expect(text).toContain(
      "- Act 2, area level 12, Quest B: choose one (2 passive points)\n  - Choice 1\n  - Choice 2\n",
    );
  });

  it("leaves the damage out when the skill cannot be used and says from when", () => {
    const answers = [answer({ skillDisabled: "No fitting weapon", resistancePenalty: 0 })];
    const text = guideText(
      assembleGuide(
        input({
          answers,
          checkpoints: [{ level: 5, label: "Level 5" }],
          points: [{ passive: 0, ascendancy: 0, assumed: [] }],
        }),
      ),
    );
    expect(text).not.toContain("DPS:");
    expect(text).toContain("The skill can be used from level 3.");
  });

  it("labels the damage figure by its kind and shows whole numbers", () => {
    const withKind = (kind: "hit" | "damage over time" | "per minion") =>
      guideText(
        assembleGuide(
          input({
            answers: [
              answer({
                stats: stats({ TotalDPS: 2335.7, DamageKind: kind, FireResist: 74.6 }),
                resistancePenalty: 0,
              }),
            ],
            checkpoints: [{ level: 5, label: "Level 5" }],
            points: [{ passive: 0, ascendancy: 0, assumed: [] }],
          }),
        ),
      );
    const minion = withKind("per minion");
    expect(minion).toContain("- DPS per minion: 2,336\n");
    expect(minion).toContain("- Fire: 75%\n");
    expect(minion).not.toContain("- DPS:");
    expect(withKind("hit")).toContain("- DPS: 2,336\n");
    expect(withKind("damage over time")).toContain("- DPS: 2,336\n");
  });

  it("prints the label of the resistance penalty and nothing else", () => {
    const text = guideText(assembleGuide(input()));
    expect(text).toContain(`### Resistance penalty\n\nAct 2 (-10%). ${PEN}\n`);
    expect(text).not.toContain("Act 2 (-10%):");
  });

  it("names the reason in an imported build and prints no numbers", () => {
    const text = guideText(
      assembleGuide(input({ answers: null, build: { ...input().build, gearTier: null } })),
    );
    expect(text).toContain("own items");
    expect(text).not.toContain("### Numbers");
    expect(text).toContain("- Gear tier: own items");
  });
});

describe("guideText points and attributes", () => {
  const make = (p: { passive: number; ascendancy: number }) =>
    guideText(
      assembleGuide(
        input({
          order: { passive: [node(1), node(2, "intelligence")], ascendancy: [], notOrdered: [] },
          checkpoints: [{ level: 5, label: "Level 5" }],
          points: [{ ...p, assumed: [] }],
          answers: null,
          build: { ...input().build, level: 5, gearTier: null },
        }),
      ),
    );

  it("prints the old form when the build spends what the level gives", () => {
    expect(make({ passive: 2, ascendancy: 0 })).toContain("Points: 2 passive, 0 ascendancy.");
  });

  it("prints spent of given when the build spends less", () => {
    const text = make({ passive: 5, ascendancy: 0 });
    expect(text).toContain("Points: 2 of 5 passive, 0 ascendancy.");
    expect(text).toContain("The build spends 2 of the 5 passive points the rules give at level 5.");
  });

  it("prints the chosen attribute after an attribute node", () => {
    const text = make({ passive: 2, ascendancy: 0 });
    expect(text).toContain("1. Take: Node 1, Intelligence ×1");
    expect(text).not.toContain("(1)");
  });
});

describe("source files of the guide", () => {
  it("use no clock, no randomness and no locale", () => {
    const dir = new URL(".", import.meta.url);
    const sources = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThan(2);
    const banned = /\bDate\b|Math\.random|toLocale|\bIntl\b|\bperformance\b/;
    for (const file of sources) expect(readFileSync(new URL(file, dir), "utf8"), file).not.toMatch(banned);
  });
});
