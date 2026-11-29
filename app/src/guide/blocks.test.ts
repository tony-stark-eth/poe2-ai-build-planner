import { describe, expect, it } from "vitest";
import { guideBlocks } from "./blocks";
import { input } from "./fixtures";
import { assembleGuide } from "./guide";
import { guideText } from "./text";

// The Markdown of the fixture guide as it was written before `guideText` was rewritten over the blocks.
const PINNED = `# Leveling guide: Class X / Ascendancy Y, Skill Z

- Format: 1
- Game version: 9.9.9
- Path of Building 2 commit: pob0000
- Upstream commit: up00000
- Rules id: aaaabbbbccccdddd
- Campaign facts id: 1111222233334444
- Input id: 0123456789abcdef
- Build level: 20
- Gear tier: typical
- Excluded Support Gems: sup.p, sup.q
- Goal: Damage

## Assumptions

- The gear is assumed, not yours: the planner makes typical-tier gear for each level and chooses the Support Gems by calculation.
- Assumption P.
- Assumption Q.
- Levels after the campaign are calculated with the last resistance penalty of the list: Endgame (-60%).

## End of Act 1 (level 5)

Points: 2 passive, 0 ascendancy. Gem level: 1.

### Take these nodes in this order

1. Node 1 (1)
2. Node 2 (2): Strength

### Support Gems

- Support A (tier 1)

New: Support A

### Numbers

- DPS: 1,234.6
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

1. Node 3 (3)
2. Node 4 (4): Dexterity

Ascendancy:

1. Node 101 (101)
2. Node 102 (102): Intelligence

### Support Gems

- Support A (tier 1)
- Support B (tier 2)

New: Support B

### Numbers

- DPS: 1,234.6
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

## Level 20 (level 20)

Points: 8 of 20 passive, 3 ascendancy. Gem level: 5.

### Take these nodes in this order

1. Node 5 (5)
2. Node 6 (6)

Ascendancy:

1. Node 103 (103)

### Support Gems

- Support B (tier 2)
- Support C (tier 3)

New: Support C

Leaves: Support A

### Numbers

- DPS: 1,234.6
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

1. Node 900 (900)
2. Node 901 (901)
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
    expect(blocks[1]).toEqual({ kind: "item", text: "Format: 1", marker: "-", depth: 0 });
  });

  it("numbers the nodes of a list from 1", () => {
    const items = guideBlocks(assembleGuide(input())).filter(
      (b) => b.kind === "item" && /^\d+\.$/.test(b.marker),
    );
    expect(items.length).toBeGreaterThan(5);
    expect(items[0]).toMatchObject({ marker: "1.", text: "Node 1 (1)" });
  });
});
