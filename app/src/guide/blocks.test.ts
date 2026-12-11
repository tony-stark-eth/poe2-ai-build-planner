import { describe, expect, it } from "vitest";
import { guideBlocks, supportAddsNote } from "./blocks";
import { input, node } from "./fixtures";
import { assembleGuide } from "./guide";
import { guideText } from "./text";

// The Markdown of the fixture guide as it was written before `guideText` was rewritten over the blocks.
const PINNED = `# Leveling guide: Class X / Ascendancy Y, Skill Z

## At a glance

- You play: Skill Z as Class X / Ascendancy Y
- At level 20: 1,235 damage, 20,000 survival (effective hit points)

## End of Act 1 (level 5)

Points: 2 passive, 0 ascendancy. Gem level: 1 (how far your skill gem is levelled up by then).

### Take these nodes in this order

Each numbered line is a bigger node to reach; "On the way" names the small nodes between it and what you already have. A line that starts "Towards" lists small nodes that lead to a bigger node you take in a later step (Intelligence ×18 means 18 small Intelligence nodes). Search the tree in the planner for a node's name to see where it is. The points are for the finished build from the first level on: nothing has to be refunded when the skill changes.

1. Towards Node 3 (you reach it in a later step): Node 1, Strength ×1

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

- Act 1, area level 5, Quest A: Reward A

### Resistance penalty

Act 1 (0%). The resistances under "Numbers" already include it.

## End of Act 2 (level 12)

Points: 4 passive, 2 ascendancy. Gem level: 3.

### Take these nodes in this order

1. Node 3
2. Towards Node 6 (you reach it in a later step): Dexterity ×1

Ascendancy:

1. Node 101
2. Then: Intelligence ×1

### Support Gems

- Skill Z (main skill)
  - Support A (tier 1)
  - Support B (tier 2), new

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

- Act 2, area level 12, Quest B: choose one (2 passive points)
  - Choice 1
  - Choice 2

Weapon Set Passive Skill Points count as passive points in this guide: its lists spend them like any other point.

### Resistance penalty

Act 2 (-10%). The resistances under "Numbers" already include it.

## Level 20

Points: 8 of 20 passive, 3 ascendancy. Gem level: 5.

Ascendancy point 3: when you get it is this guide's assumption, not confirmed for this game version. The guide counts it from this step on; spend it as soon as you have it.

### Take these nodes in this order

1. Node 6. On the way: Node 5

Ascendancy:

1. Take: Node 103

### Support Gems

- Skill Z (main skill)
  - Support B (tier 2)
  - Support C (tier 3), new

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

- Act 2, area level 20 (1 passive point)

### Resistance penalty

Endgame (-60%). The resistances under "Numbers" already include it.

### Notes

- The build spends 8 of the 20 passive points the rules give at level 20.

## Not placed in the order

Take these with the last checkpoint, in any order that stays connected.

1. Node 900
2. Then: Node 901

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
- Build level: 20
- Gear tier: typical
- Excluded Support Gems: sup.p, sup.q
- Goal: Damage

## Assumptions

- The gear is assumed, not yours: the planner makes typical-tier gear with elemental resistances for each level, fills the armour sockets with resistance runes up to the cap and chooses the Support Gems by calculation.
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
      text: "Format: 36",
      marker: "-",
      depth: 0,
    });
  });

  it("numbers the nodes of a list from 1", () => {
    const items = guideBlocks(assembleGuide(input())).filter(
      (b) => b.kind === "item" && /^\d+\.$/.test(b.marker),
    );
    expect(items.length).toBeGreaterThan(5);
    expect(items[0]).toMatchObject({
      marker: "1.",
      text: "Towards Node 3 (you reach it in a later step): Node 1, Strength ×1",
    });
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

  it("writes the attribute nodes of an item as one statement per attribute and never merges them with plain nodes", () => {
    expect(
      listFor([
        small("Attribute", "intelligence"),
        small("Intelligence"),
        small("Attribute", "intelligence"),
        small("Attribute", "intelligence"),
        big("Alpha", "jewelSocket"),
      ]),
    ).toEqual(["1. Alpha. On the way: Intelligence, Intelligence ×3"]);
  });

  it("ends with a Then item for small nodes after the last notable", () => {
    expect(listFor([big("Alpha"), small("Life"), small("Life")])).toEqual([
      "1. Alpha",
      "2. Then: Life (2 nodes)",
    ]);
  });

  it("orders the attribute statements Strength, Dexterity, Intelligence", () => {
    expect(
      listFor([
        small("A", "intelligence"),
        small("B", "dexterity"),
        small("C", "strength"),
        small("D", "intelligence"),
        small("Life"),
        big("Alpha"),
      ]),
    ).toEqual(["1. Alpha. On the way: Life, Strength ×1, Dexterity ×1, Intelligence ×2"]);
  });

  it("handles a list of small nodes only and has no ids", () => {
    const lines = listFor([small("Life"), small("Mana", "dexterity")]);
    expect(lines).toEqual(["1. Take: Life, Dexterity ×1"]);
  });
});

describe("a guide with a stand-in skill", () => {
  const spans = [{ from: 1, to: 11, id: "stand.in", name: "Stand In" }];
  const texts = (blocks: ReturnType<typeof guideBlocks>) => blocks.map((b) => b.text);

  it("lists the skills while leveling near the top, the main skill last", () => {
    const blocks = guideBlocks(assembleGuide(input({ standIn: spans })));
    const at = blocks.findIndex((b) => b.text === "Skills while leveling");
    expect(blocks[at - 1]?.kind).toBe("item");
    expect(blocks[at]?.kind).toBe("h2");
    expect(texts(blocks.slice(at + 1, at + 4))).toEqual([
      "Skill Z cannot be used before level 12. Until then the guide uses skills that are like it, chosen by calculation, and its numbers are for them.",
      "Levels 1 to 11: Stand In",
      "From level 12: Skill Z (the main skill)",
    ]);
  });

  it("names the stand-in at each step before the change and the main skill at the change", () => {
    const text = guideText(assembleGuide(input({ standIn: spans })));
    const parts = text.split(/(?=^## )/m);
    expect(
      parts.filter((p) =>
        p.includes(
          "You play Stand In from level 1. The Support Gems below are for it and start new; the numbers are for it.",
        ),
      ),
    ).toHaveLength(1);
    const act2 = parts.find((p) => p.startsWith("## End of Act 2")) as string;
    expect(act2).toContain(
      "You play Skill Z from level 12. The Support Gems below are for it and start new; the numbers are for it.",
    );
    expect(act2).not.toContain("Leaves:");
    const last = parts.find((p) => p.startsWith("## Level 20")) as string;
    expect(last).not.toContain("From here you play");
    expect(last).not.toContain("Skill for this step");
  });

  it("writes exactly the old guide when there is no stand-in, except for the format number", () => {
    const text = guideText(assembleGuide(input()));
    expect(text).not.toContain("Skills while leveling");
    expect(text).not.toContain("Skill for this step");
    expect(text).not.toContain("From here you play");
  });
});

describe("quest reward lines", () => {
  const entry = (over: Record<string, unknown>) => ({
    act: 1,
    areaLevel: 2,
    weaponSetPoints: 0,
    area: "Place A",
    info: "Giver A",
    description: "Act 1",
    ...over,
  });
  /** The lines of the "Quest rewards" list of a one-step guide whose rules hold `entries`. */
  const linesFor = (entries: Record<string, unknown>[]) => {
    const base = input();
    const guide = assembleGuide({
      ...base,
      pack: {
        ...base.pack,
        rules: { ...base.pack.rules, questRewards: { entries: entries as never } },
      },
      checkpoints: [{ level: 30, label: "Level 30" }],
      points: [{ passive: 0, ascendancy: 0, assumed: [] }],
      order: { passive: [], ascendancy: [], notOrdered: [] },
      answers: null,
      build: { ...base.build, level: 30, gearTier: null },
    });
    const blocks = guideBlocks(guide);
    const at = blocks.findIndex((b) => b.kind === "h3" && b.text === "Quest rewards");
    const rest = blocks.slice(at + 1);
    const end = rest.findIndex((b) => b.kind !== "item");
    return rest
      .slice(0, end === -1 ? rest.length : end)
      .filter((b) => b.kind === "item")
      .map((b) => (b.kind === "item" ? `${"  ".repeat(b.depth)}${b.text}` : ""));
  };

  it("names the act, the place with its area level and the giver", () => {
    expect(linesFor([entry({ reward: "+10% to Cold Resistance" })])).toEqual([
      "Act 1, Place A (area level 2), Giver A: +10% to Cold Resistance",
    ]);
  });

  it("writes a choice as one sub-item per option, the further lines of an option as also", () => {
    expect(
      linesFor([
        entry({ options: ["First\n\t+1 Slot", "Second\n\tmore one\n\tmore two"], weaponSetPoints: 2 }),
      ]),
    ).toEqual([
      "Act 1, Place A (area level 2), Giver A: choose one (2 passive points)",
      "  First (also: +1 Slot)",
      "  Second (also: more one, more two)",
    ]);
  });

  it("sorts by area level, entries of one level keep their order, and prints no tab or line break", () => {
    const lines = linesFor([
      entry({ areaLevel: 7, info: "Late", reward: "x\n\ty" }),
      entry({ areaLevel: 3, info: "First", reward: "a" }),
      entry({ areaLevel: 3, info: "Second", reward: "b" }),
    ]);
    expect(lines.map((l) => l.split(": ")[0])).toEqual([
      "Act 1, Place A (area level 3), First",
      "Act 1, Place A (area level 3), Second",
      "Act 1, Place A (area level 7), Late",
    ]);
    for (const l of lines) expect(l).not.toMatch(/[\t\n]/);
  });
});

describe("quest choice line", () => {
  const withChoice = (choice?: { option: string | null; why: "damage" | "survival" | null }) => {
    const guide = assembleGuide(input());
    const quest = guide.sections.flatMap((x) => x.questRewards).find((q) => q.options.length > 0);
    if (quest && choice) quest.choice = choice;
    return guideBlocks(guide).flatMap((b) => (b.kind === "item" ? [`${b.depth}:${b.text}`] : []));
  };
  const lines = (list: string[]) => {
    const at = list.findIndex((l) => l.includes("Quest B"));
    return list.slice(at, at + 4);
  };

  it("names the taken option and why once, and lists the other options in one line", () => {
    expect(lines(withChoice({ option: "Choice 2", why: "damage" })).slice(0, 2)).toEqual([
      "0:Act 2, area level 12, Quest B: take Choice 2 (more damage) (2 passive points)",
      "1:the other options: Choice 1",
    ]);
    expect(lines(withChoice({ option: "Choice 1", why: "survival" })).slice(0, 2)).toEqual([
      "0:Act 2, area level 12, Quest B: take Choice 1 (more survival) (2 passive points)",
      "1:the other options: Choice 2",
    ]);
  });

  it("reads as before for a quest that stayed open or has no answer", () => {
    const plain = lines(withChoice());
    expect(plain[0]).toContain("choose one");
    expect(plain[1]).toBe("1:Choice 1");
    expect(lines(withChoice({ option: null, why: null }))).toEqual(plain);
  });
});

describe("the words after a new Support Gem's name", () => {
  it("words a loss as costing damage and keeps almost nothing for a tiny one", () => {
    expect(supportAddsNote(-0.12)).toBe("about 12% less damage with it now");
    expect(supportAddsNote(-0.004)).toBe("almost nothing now");
    expect(supportAddsNote(0)).toBe("almost nothing now");
    expect(supportAddsNote(0.18)).toBe("about 18% more damage");
  });
});

describe("the number of a new Support Gem", () => {
  const withAdds = () => {
    const answers = (input().answers ?? []).map((a) => ({
      ...a,
      supports: a.supports.map((g) => ({
        ...g,
        adds: g.id === "sup.a" ? 0.18 : g.id === "sup.b" ? 0 : 0.004,
      })),
    }));
    return assembleGuide(input({ answers }));
  };

  it("puts the finished text on a new gem only, and the fixed sentence once under the assumptions", () => {
    const blocks = guideBlocks(withAdds());
    const gems = blocks.flatMap((b) => (b.kind === "group" ? (b.supports ?? []) : []));
    expect(gems.find((g) => g.name === "Support A" && g.isNew)?.note).toBe("about 18% more damage");
    expect(gems.find((g) => g.name === "Support B" && g.isNew)?.note).toBe("almost nothing now");
    expect(gems.find((g) => g.name === "Support C" && g.isNew)?.note).toBe("under 1% more damage");
    expect(gems.filter((g) => !g.isNew).every((g) => g.note === undefined)).toBe(true);
    const text = guideText(withAdds());
    expect(text).toContain("- Support A (tier 1), new, about 18% more damage");
    expect(text.split("A percentage next to a new Support Gem").length).toBe(2);
    expect(text.indexOf("A percentage next to")).toBeGreaterThan(text.indexOf("## Assumptions"));
  });

  it("is byte for byte the guide as before without the field", () => {
    const text = guideText(assembleGuide(input()));
    expect(text).not.toContain("more damage");
    expect(text).not.toContain("A percentage next to");
    expect(
      guideBlocks(assembleGuide(input())).some(
        (b) => b.kind === "group" && b.supports?.some((g) => "note" in g),
      ),
    ).toBe(false);
  });
});

describe("the largest hit line", () => {
  const withHit = (hit: Record<string, unknown>) => {
    const answers = (input().answers ?? []).map((a, i) => (i === 2 ? { ...a, maxHit: hit } : a)) as never;
    return assembleGuide(input({ answers }));
  };
  const hit = { physical: 1234, fire: 2345, cold: 1980, lightning: 2345, chaos: 987, enemy: "Test Enemy" };

  it("is the last line under Numbers, followed by the sentence of the weakest element", () => {
    const text = guideText(withHit(hit));
    const from = text.lastIndexOf("### Numbers");
    const section = text.slice(from, text.indexOf("\n###", from + 1));
    const list = section.split("\n").filter((l) => l.startsWith("- "));
    expect(list.at(-1)).toBe(
      "- Largest hit you survive at full life: physical 1,234, fire 2,345, cold 1,980, lightning 2,345, chaos 987.",
    );
    expect(section).toContain("Your weakest element is cold: a cold hit above 1,980");
  });

  it("is missing in a step without the field", () => {
    const text = guideText(assembleGuide(input()));
    expect(text).not.toContain("Largest hit you survive at full life");
    expect(text).not.toContain("does not know which damage");
  });

  it("puts the two assumptions once, with the enemy of the answer", () => {
    const text = guideText(withHit(hit));
    const assumptions = text.slice(text.indexOf("## Assumptions"));
    expect(assumptions.split("does not know which damage a given boss deals").length).toBe(2);
    expect(assumptions).toContain('its enemy setting "Test Enemy"');
  });

  it("has neither the line nor the two sentences when every value is null", () => {
    const text = guideText(
      withHit({ physical: null, fire: null, cold: null, lightning: null, chaos: null, enemy: "Test Enemy" }),
    );
    expect(text).not.toContain("Largest hit you survive at full life");
    expect(text).not.toContain("does not know which damage a given boss deals");
    expect(text).not.toContain("Test Enemy");
  });
});
