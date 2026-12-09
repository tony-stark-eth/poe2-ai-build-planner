import { describe, expect, it } from "vitest";
import type { CampaignFact } from "../rules/campaign";
import { AT_A_GLANCE_HEADING, FREE_ASCENDANCY_HEADING, guideBlocks, treeText } from "./blocks";
import { answer, campaign, exactAnswers, gearCheck, gearFacts, gearPlan, input, pack } from "./fixtures";
import { assembleGuide, type GuideInput } from "./guide";
import { guideText } from "./text";

const textOf = (over: Partial<GuideInput> = {}) => guideText(assembleGuide(input(over)));
const step = (text: string, heading: string) =>
  text.split(/(?=^## )/m).find((p) => p.startsWith(`## ${heading}`)) as string;
const glance = (text: string) => step(text, AT_A_GLANCE_HEADING);

const fact = (id: string, statement: string): CampaignFact => ({
  id,
  topic: "ascendancy",
  statement,
  values: {},
  source: "invented",
  sourcePatch: "not stated",
  sourceDate: "not shown",
});
const FIRST = "Invented first sentence about the first trial.";
const ENTRANCE = "Invented sentence about where the entrance is.";
const withFacts = (...facts: CampaignFact[]): Partial<GuideInput> => ({
  pack: pack({ campaign: { ...campaign, facts } }),
});

describe("the ascendancy line at a step", () => {
  it("names the first trial from the facts' own sentences and the ascendancy to choose, at the first rise", () => {
    const text = textOf(
      withFacts(fact("ascendancy.first", FIRST), fact("ascendancy.sekhemasentrance", ENTRANCE)),
    );
    expect(step(text, "End of Act 2")).toContain(`${FIRST} ${ENTRANCE} Choose Ascendancy Y there.\n`);
    expect(count(text, "Choose Ascendancy Y there.")).toBe(1);
  });

  it("shows only the sentence of the first fact when the entrance is not in the facts", () => {
    const text = textOf(withFacts(fact("ascendancy.first", FIRST)));
    expect(step(text, "End of Act 2")).toContain(`${FIRST} Choose Ascendancy Y there.\n`);
  });

  it("says that later points are assumed at the step where they rise", () => {
    const text = textOf(withFacts(fact("ascendancy.first", FIRST)));
    expect(step(text, "Level 20")).toContain(
      "\nAscendancy point 3: when you get it is this guide's assumption, not confirmed for this game version. The guide counts it from this step on; spend it as soon as you have it.\n",
    );
    expect(step(text, "Level 20")).not.toContain("Assumption Q.");
    expect(step(text, "End of Act 2")).not.toContain("The guide counts");
    expect(text).toContain("Assumption Q.");
  });

  it("writes no line when the facts hold no ascendancy entry", () => {
    const text = textOf();
    expect(text).not.toContain("Choose Ascendancy Y there.");
  });

  it("writes no line for a build without an ascendancy", () => {
    const base = input();
    const text = textOf({
      ...withFacts(fact("ascendancy.first", FIRST)),
      build: { ...base.build, ascendancyName: "" },
    });
    expect(text).not.toContain(FIRST);
    expect(text).not.toContain("Choose");
  });
});

const count = (text: string, part: string) => text.split(part).length - 1;

describe("the block At a glance", () => {
  const checkpoints = [
    { level: 5, label: "End of Act 1", act: 1 },
    {
      level: 12,
      label: "Start of maps",
      maps: { firstTier: 1, firstAreaLevel: 12, lastTier: 16, lastAreaLevel: 80 },
    },
    { level: 20, label: "Level 20" },
  ];
  const withGear = (): Partial<GuideInput> => {
    const plan = gearPlan();
    (plan[0] as { slot: string; base: string }).slot = "Weapon 1";
    (plan[1] as { slot: string; base: string }).slot = "Weapon 2";
    const [a, b] = exactAnswers() as [ReturnType<typeof answer>, ReturnType<typeof answer>];
    return {
      answers: [
        a,
        b,
        answer({
          gearTier: "typical",
          gearPlan: plan,
          gearCheck: gearCheck(),
          gearFacts: gearFacts(),
          companions: [
            { id: "h1", name: "Helper One", role: "curse", gemLevel: 1, spirit: 0, gain: null },
            { id: "h2", name: "Helper Two", role: "buff", gemLevel: 1, spirit: 30, gain: null },
          ],
        }),
      ],
      build: { ...input().build, companions: { exclude: [] } },
    };
  };

  it("comes first after the title, before Skills while leveling", () => {
    const blocks = guideBlocks(
      assembleGuide(input({ standIn: [{ from: 1, to: 11, id: "stand.in", name: "Stand In" }] })),
    );
    expect(blocks[1]).toEqual({ kind: "h2", text: AT_A_GLANCE_HEADING });
    const texts = blocks.map((b) => b.text);
    expect(texts.indexOf(AT_A_GLANCE_HEADING)).toBeLessThan(texts.indexOf("Skills while leveling"));
  });

  it("names the skill, the class and the ascendancy; from when and until then when the skill starts later", () => {
    const later = glance(textOf({ standIn: [{ from: 1, to: 11, id: "stand.in", name: "Stand In" }] }));
    expect(later).toContain(
      "- You play: Skill Z as Class X / Ascendancy Y, from level 12 (until then: Stand In)\n",
    );
    const now = glance(textOf());
    expect(now).toContain("- You play: Skill Z as Class X / Ascendancy Y\n");
    expect(now).not.toContain("from level");
  });

  it("names the weapons, the first three priorities, the end numbers, maps and helper skills", () => {
    const text = textOf({ ...withGear(), checkpoints });
    const g = glance(text);
    expect(g).toContain("- Weapon: Invented Base One and Invented Base Two\n");
    expect(g).toMatch(
      /- Look first for: Invented damage stat 30 .*; Invented speed stat 8 .*; Invented life stat 30 /,
    );
    expect(g).toContain("- Maps start at level 12\n");
    expect(g).toContain("- Helper skills: Helper One, Helper Two\n");
  });

  it("repeats exactly the numbers of the last step", () => {
    const text = textOf({ ...withGear(), checkpoints });
    const last = step(text, "Level 20");
    const dps = /- DPS: ([\d,.]+)\n/.exec(last)?.[1];
    const ehp = /- EHP: ([\d,.]+)\n/.exec(last)?.[1];
    expect(dps).toBeDefined();
    expect(glance(text)).toContain(`- At level 20: ${dps} damage, ${ehp} survival (effective hit points)\n`);
  });

  it("leaves out what the guide does not have: no weapon, no maps step, no helper skills", () => {
    const g = glance(textOf());
    expect(g).not.toContain("Weapon:");
    expect(g).not.toContain("Look first");
    expect(g).not.toContain("Maps start");
    expect(g).not.toContain("Helper skills");
    expect(g).not.toContain("free");
  });

  it("has no numbers line for a build with its own items", () => {
    const base = input();
    const g = glance(textOf({ answers: null, build: { ...base.build, gearTier: null } }));
    expect(g).toContain("You play:");
    expect(g).not.toContain("At level");
  });
});

describe("free ascendancy points", () => {
  const left = [
    { name: "Node Alpha", kind: "notable" as const, stats: ["Invented text one", "Invented text two"] },
    { name: "Node Beta", kind: "keystone" as const, stats: ["Invented text three"] },
  ];
  /** The fixture guide whose rules give 5 ascendancy points at the last step, where the build spends 3. */
  const freeInput = (extra: Partial<GuideInput> = {}): Partial<GuideInput> => ({
    points: [
      { passive: 2, ascendancy: 0, assumed: [] },
      { passive: 4, ascendancy: 2, assumed: ["Assumption P."] },
      { passive: 20, ascendancy: 5, assumed: ["Assumption P.", "Assumption Q."] },
    ],
    ascendancyLeft: left,
    ...extra,
  });

  it("replaces the note by its own part in the last step, with the nodes left and their texts", () => {
    const text = textOf(freeInput());
    const last = step(text, "Level 20");
    expect(last).toContain("### Free ascendancy points\n\n2 ascendancy points are free.");
    expect(last).toContain("- Node Alpha: Invented text one; Invented text two\n");
    expect(last).toContain("- Node Beta: Invented text three\n");
    expect(text).not.toContain("of the 5 ascendancy points");
    expect(glance(text)).toContain("- 2 ascendancy points are free: see the last step.\n");
    expect(FREE_ASCENDANCY_HEADING).toBe("Free ascendancy points");
  });

  it("says one point is free in the singular", () => {
    const text = textOf(
      freeInput({
        points: [
          { passive: 2, ascendancy: 0, assumed: [] },
          { passive: 4, ascendancy: 2, assumed: ["Assumption P."] },
          { passive: 20, ascendancy: 4, assumed: ["Assumption P.", "Assumption Q."] },
        ],
      }),
    );
    expect(step(text, "Level 20")).toContain("1 ascendancy point is free.");
  });

  it("says so when the ascendancy has no other bigger node", () => {
    const text = textOf(freeInput({ ascendancyLeft: [] }));
    expect(step(text, "Level 20")).toContain("The ascendancy has no other bigger node left to choose.");
  });

  it("shows nothing of it, and keeps the text, when the build spends every point", () => {
    const plain = textOf();
    expect(textOf({ ascendancyLeft: left })).toBe(plain);
    expect(plain).not.toContain("Free ascendancy points");
  });

  it("keeps the old note for a guide that was made without the tree's nodes", () => {
    const text = textOf({ ...freeInput(), ascendancyLeft: undefined });
    expect(text).toContain("and 3 of the 5 ascendancy points");
    expect(text).not.toContain("Free ascendancy points");
  });
});

describe("the text of a tree node", () => {
  it("shows keywords by their words and names without the tags", () => {
    expect(treeText("Gain [Tailwind] on Skill use; Lose all [Tailwind] when [Hit]")).toBe(
      "Gain Tailwind on Skill use; Lose all Tailwind when Hit",
    );
    expect(treeText("Benefits from [Charges|Frenzy Charges] for your Skills")).toBe(
      "Benefits from Frenzy Charges for your Skills",
    );
    expect(treeText("Grants Skill: <underline>{Invented Name}")).toBe("Grants Skill: Invented Name");
    expect(treeText("one\n  two")).toBe("one two");
  });
});
