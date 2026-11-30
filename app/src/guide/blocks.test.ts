import { describe, expect, it } from "vitest";
import { guideBlocks } from "./blocks";
import { input, node } from "./fixtures";
import { assembleGuide } from "./guide";
import { guideText } from "./text";

// The Markdown of the fixture guide as it was written before `guideText` was rewritten over the blocks.
const PINNED = `# Leveling guide: Class X / Ascendancy Y, Skill Z

## End of Act 1 (level 5)

Points: 2 passive, 0 ascendancy. Gem level: 1.

### Take these nodes in this order

1. Then: Node 1, Strength (attribute node)

### Support Gems

- Support A (tier 1)

New: Support A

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

- Act 1, area level 5: Quest A. Reward: Reward A

### Resistance penalty

Act 1 (0%)

## End of Act 2 (level 12)

Points: 4 passive, 2 ascendancy. Gem level: 3.

### Take these nodes in this order

1. Node 3
2. Then: Dexterity (attribute node)

Ascendancy:

1. Node 101
2. Then: Intelligence (attribute node)

### Support Gems

- Support A (tier 1)
- Support B (tier 2)

New: Support B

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

- Act 2, area level 12: Quest B. Choose one: Choice 1; Choice 2 (2 passive points)

### Resistance penalty

Act 2 (-10%)

## Level 20

Points: 8 of 20 passive, 3 ascendancy. Gem level: 5.

### Take these nodes in this order

1. Node 6. On the way: Node 5

Ascendancy:

1. Then: Node 103

### Support Gems

- Support B (tier 2)
- Support C (tier 3)

New: Support C

Leaves: Support A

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

- Act 2, area level 20: Quest (1 passive point)

### Resistance penalty

Endgame (-60%)

### Notes

- The build spends 8 of the 20 passive points the rules give at level 20.

## Not placed in the order

Take these with the last checkpoint, in any order that stays connected.

1. Node 900
2. Then: Node 901

## About this guide

- Format: 5
- Game version: 9.9.9
- App version: 0.0.0-test
- Path of Building 2 commit: pob0000
- Upstream commit: up00000
- Engine id: eeee0000ffff1111
- Rules id: aaaabbbbccccdddd
- Campaign facts id: 1111222233334444
- Input id: 0123456789abcdef
- Build level: 20
- Gear tier: typical
- Excluded Support Gems: sup.p, sup.q
- Goal: Damage

## Assumptions

- The gear is assumed, not yours: the planner makes typical-tier gear with elemental resistances for each level and chooses the Support Gems by calculation.
- Quest rewards count from the level of their area.
- Assumption P.
- Assumption Q.
- Levels after the campaign are calculated with the last resistance penalty of the list: Endgame (-60%).
`;

describe("guideBlocks", () => {
  it("keeps the Markdown of the fixture guide byte for byte", () => {
    expect(guideText(assembleGuide(input()))).toBe(PINNED);
  });

  it("gives the same blocks twice and starts with the title", () => {
    const guide = assembleGuide(input());
    const blocks = guideBlocks(guide);
    expect(guideBlocks(guide)).toEqual(blocks);
    expect(blocks[0]).toEqual({ kind: "title", text: "Leveling guide: Class X / Ascendancy Y, Skill Z" });
    expect(blocks.find((b) => b.kind === "item" && b.text.startsWith("Format:"))).toEqual({
      kind: "item",
      text: "Format: 5",
      marker: "-",
      depth: 0,
    });
  });

  it("numbers the nodes of a list from 1", () => {
    const items = guideBlocks(assembleGuide(input())).filter(
      (b) => b.kind === "item" && /^\d+\.$/.test(b.marker),
    );
    expect(items.length).toBeGreaterThan(5);
    expect(items[0]).toMatchObject({ marker: "1.", text: "Then: Node 1, Strength (attribute node)" });
  });
});

describe("node lists", () => {
  type Attr = "strength" | "dexterity" | "intelligence";
  const small = (name: string, attribute?: Attr) => node(1, attribute, "small", name);
  const big = (name: string, kind: "notable" | "keystone" | "jewelSocket" = "notable") =>
    node(2, undefined, kind, name);
  const listFor = (passive: ReturnType<typeof node>[]) => {
    const guide = assembleGuide(
      input({
        order: { passive, ascendancy: [], notOrdered: [] },
        checkpoints: [{ level: 5, label: "Level 5" }],
        points: [{ passive: passive.length, ascendancy: 0, assumed: [] }],
        answers: null,
        build: { ...input().build, level: 5, gearTier: null },
      }),
    );
    return guideBlocks(guide)
      .filter((b) => b.kind === "item" && /^\d+\.$/.test(b.marker))
      .map((b) => (b.kind === "item" ? `${b.marker} ${b.text}` : ""));
  };

  it("writes a notable alone and with the small nodes before it", () => {
    expect(listFor([big("Alpha"), small("Life"), big("Beta", "keystone")])).toEqual([
      "1. Alpha",
      "2. Beta. On the way: Life",
    ]);
  });

  it("merges neighbours with the same name and not the ones apart", () => {
    expect(
      listFor([
        small("Spell Damage"),
        small("Spell Damage"),
        small("Spell Damage"),
        small("Life"),
        small("Spell Damage"),
        big("Alpha"),
      ]),
    ).toEqual(["1. Alpha. On the way: Spell Damage (3 nodes), Life, Spell Damage"]);
  });

  it("writes attribute nodes single and merged and never merges them with plain nodes", () => {
    expect(
      listFor([
        small("Attribute", "intelligence"),
        small("Intelligence"),
        small("Attribute", "intelligence"),
        small("Attribute", "intelligence"),
        big("Alpha", "jewelSocket"),
      ]),
    ).toEqual([
      "1. Alpha. On the way: Intelligence (attribute node), Intelligence, Intelligence (2 attribute nodes)",
    ]);
  });

  it("ends with a Then item for small nodes after the last notable", () => {
    expect(listFor([big("Alpha"), small("Life"), small("Life")])).toEqual([
      "1. Alpha",
      "2. Then: Life (2 nodes)",
    ]);
  });

  it("handles a list of small nodes only and has no ids", () => {
    const lines = listFor([small("Life"), small("Mana", "dexterity")]);
    expect(lines).toEqual(["1. Then: Life, Dexterity (attribute node)"]);
  });
});
