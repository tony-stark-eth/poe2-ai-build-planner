import { describe, expect, it } from "vitest";
import type { CheckpointInfo } from "../engine/protocol";
import {
  answer,
  counted,
  exactAnswers,
  gearCheck,
  gearFacts,
  gearPlan,
  input,
  node,
  stats,
} from "./fixtures";
import { gearPriorities, NOT_ON_GEAR } from "./gear";
import { assembleGuide, type GuideInput, type OrderNode, treeAtLevel } from "./guide";
import { guideText } from "./text";

const textOf = (over: Partial<GuideInput> = {}) => guideText(assembleGuide(input(over)));
/** The text of one step by its heading. */
const step = (text: string, heading: string) =>
  text.split(/(?=^## )/m).find((p) => p.startsWith(`## ${heading}`)) as string;
const count = (text: string, part: string) => text.split(part).length - 1;

describe("a path without a destination", () => {
  const orderOf = (
    passive: ReturnType<typeof node>[],
    ascendancy: ReturnType<typeof node>[],
    first: { passive: number; ascendancy: number },
  ) => ({
    order: { passive, ascendancy, notOrdered: [] },
    checkpoints: [
      { level: 5, label: "Level 5" },
      { level: 10, label: "Level 10" },
    ],
    points: [
      { ...first, assumed: [] },
      { passive: passive.length, ascendancy: ascendancy.length, assumed: [] },
    ],
    answers: null,
    build: { ...input().build, level: 10, gearTier: null },
  });

  it("names the next big node of a later step, in the passive and the ascendancy list", () => {
    const text = textOf(
      orderOf(
        [node(1), node(2, undefined, "notable", "Alpha"), node(3), node(4, undefined, "notable", "Beta")],
        [node(101), node(102, undefined, "notable", "Gamma")],
        { passive: 3, ascendancy: 1 },
      ),
    );
    const first = step(text, "Level 5");
    expect(first).toContain(
      "1. Alpha. On the way: Node 1\n2. Towards Beta (you reach it in a later step): Node 3",
    );
    expect(first).toContain("Ascendancy:\n\n1. Towards Gamma (you reach it in a later step): Node 101");
    // the last step has no later one: its text stays
    expect(step(text, "Level 10")).toContain("1. Beta");
    expect(step(text, "Level 10")).toContain("1. Gamma");
  });

  it("keeps Take and Then where no later step holds a big node", () => {
    const text = textOf(
      orderOf([node(1), node(2, undefined, "notable", "Alpha"), node(3), node(4)], [], {
        passive: 3,
        ascendancy: 0,
      }),
    );
    expect(text).not.toContain("(you reach it in a later step)");
    expect(step(text, "Level 5")).toContain("1. Alpha. On the way: Node 1\n2. Then: Node 3");
    expect(step(text, "Level 10")).toContain("1. Take: Node 4");
  });
});

describe("the legend of the node lists", () => {
  it("stands once, before the first list of nodes", () => {
    const text = textOf();
    expect(count(text, "Each numbered line is a bigger node to reach;")).toBe(1);
    const first = step(text, "End of Act 1");
    expect(first.indexOf("Each numbered line")).toBeLessThan(first.indexOf("1. Towards"));
    expect(first.indexOf("### Take these nodes in this order")).toBeLessThan(
      first.indexOf("Each numbered line"),
    );
  });
});

describe("the switch of the skill", () => {
  const checkpoints = [
    { level: 5, label: "End of Act 1", act: 1 },
    { level: 12, label: "End of Act 2", act: 2 },
    { level: 20, label: "Level 20" },
  ];
  it("says from which level the skill is played at the first step with it, for a stand-in and for the main skill", () => {
    const text = textOf({
      standIn: [{ from: 1, to: 14, id: "stand.in", name: "Stand In" }],
      checkpoints,
    });
    expect(step(text, "End of Act 1")).toContain(
      "You play Stand In from level 1. The Support Gems below are for it and start new; the numbers are for it.",
    );
    expect(step(text, "End of Act 2")).toContain(
      "Skill for this step: Stand In. The numbers below are for it.",
    );
    expect(step(text, "End of Act 2")).not.toContain("You play");
    expect(step(text, "Level 20")).toContain(
      "You play Skill Z from level 15. The Support Gems below are for it and start new; the numbers are for it.",
    );
  });

  it("says it for a change between two stand-in skills", () => {
    const text = textOf({
      standIn: [
        { from: 1, to: 8, id: "stand.a", name: "Stand A" },
        { from: 9, to: 14, id: "stand.b", name: "Stand B" },
      ],
      checkpoints,
    });
    expect(step(text, "End of Act 1")).toContain("You play Stand A from level 1.");
    expect(step(text, "End of Act 2")).toContain("You play Stand B from level 9.");
    expect(step(text, "End of Act 2")).not.toContain("Skill for this step");
  });
});

describe("a quest choice the engine left open", () => {
  const OPEN = "choose one (none of them changes this build's damage or survival)";
  const line = (text: string) => text.split("\n").find((l) => l.includes("Quest B")) as string;
  const withAnswers = (choices: { key: string; option: string | null; why: null }[]) => {
    const answers = exactAnswers();
    for (const a of answers) a.questChoices = choices;
    return answers;
  };

  it("says so when the engine chose and found none better", () => {
    const text = textOf({ answers: withAnswers([{ key: "quest-b", option: null, why: null }]) });
    expect(line(text)).toContain(OPEN);
  });

  it("says so when the finished build's choices name the quest as open", () => {
    const base = input();
    const text = textOf({
      answers: withAnswers([{ key: "quest-b", option: null, why: null }]),
      build: { ...base.build, questChoices: [{ key: "quest-b", option: null, why: null }] },
    });
    expect(line(text)).toContain(OPEN);
  });

  it("keeps 'choose one' when the given choices do not name the quest, or the engine gave no answer", () => {
    const base = input();
    const unnamed = textOf({
      answers: withAnswers([{ key: "quest-b", option: null, why: null }]),
      build: { ...base.build, questChoices: [] },
    });
    expect(line(unnamed)).toContain("choose one (2 passive points)");
    expect(line(textOf())).toContain("choose one (2 passive points)");
  });
});

describe("Weapon Set Passive Skill Points", () => {
  it("are explained once, under the quest rewards of the first step that has them", () => {
    const text = textOf();
    expect(count(text, "Weapon Set Passive Skill Points count as passive points in this guide")).toBe(1);
    const second = step(text, "End of Act 2");
    expect(second.indexOf("Quest B")).toBeLessThan(second.indexOf("Weapon Set Passive Skill Points count"));
    expect(second.indexOf("Weapon Set Passive Skill Points count")).toBeLessThan(
      second.indexOf("### Resistance penalty"),
    );
  });
});

describe("words a casual player does not know", () => {
  it("explains the Gem level and the Support Gem tier once, at their first appearance, and the Towards lines in the legend", () => {
    const text = textOf();
    expect(count(text, "(how far your skill gem is levelled up by then)")).toBe(1);
    expect(text.indexOf("Gem level: 1 (how far")).toBeGreaterThan(-1);
    expect(count(text, "The tier is the version of the Support Gem")).toBe(1);
    expect(text.indexOf("(tier 1)")).toBeLessThan(text.indexOf("The tier is the version"));
    expect(count(text, 'A line that starts "Towards"')).toBe(1);
    expect(text).toContain("Intelligence ×18 means 18 small Intelligence nodes");
  });
});

describe("the resistance penalty", () => {
  it("says the numbers include it, in every step that has numbers and the block", () => {
    const text = textOf();
    expect(count(text, 'The resistances under "Numbers" already include it.')).toBe(3);
  });

  it("says nothing of numbers in a guide without any", () => {
    const text = textOf({ answers: null, build: { ...input().build, gearTier: null } });
    expect(text).toContain("### Resistance penalty");
    expect(text).not.toContain("already include it");
  });
});

describe("numbers that fall or vanish", () => {
  const answersWith = (...over: Partial<ReturnType<typeof stats>>[]) =>
    exactAnswers().map((a, i) => ({ ...a, stats: stats(over[i] ?? {}) }));

  it("prints a line that some step prints in every step, with 0 where the engine has none", () => {
    const text = textOf({ answers: answersWith({}, { EnergyShield: 300 }, {}) });
    expect(count(text, "- Energy Shield: ")).toBe(3);
    expect(step(text, "End of Act 1")).toContain("- Energy Shield: 0\n");
    expect(step(text, "End of Act 2")).toContain("- Energy Shield: 300\n");
    expect(step(text, "Level 20")).toContain("- Energy Shield: 0\n");
  });

  it("prints no such line in a guide where no step has it", () => {
    expect(textOf()).not.toContain("Energy Shield");
  });

  it("names the figures that are lower than at the step before with the same skill", () => {
    const text = textOf({
      answers: answersWith(
        {},
        { Life: 2000, ChaosResist: 20 },
        { Life: 1500, ChaosResist: 20, ColdResist: -50 },
      ),
    });
    expect(step(text, "End of Act 2")).not.toContain("Lower than");
    expect(step(text, "Level 20")).toContain(
      "Lower than in the step before: Life, Cold resistance. Each step is calculated on its own: its gear is made new for the level, and its helper skills can differ.",
    );
  });

  it("says nothing across a change of the skill", () => {
    const text = textOf({
      answers: answersWith({ Life: 3000 }, { Life: 2000 }, { Life: 1500 }),
      standIn: [{ from: 1, to: 14, id: "stand.in", name: "Stand In" }],
      checkpoints: [
        { level: 5, label: "End of Act 1", act: 1 },
        { level: 12, label: "End of Act 2", act: 2 },
        { level: 20, label: "Level 20" },
      ],
    });
    // the second step has the skill of the first; the last one is the main skill
    expect(step(text, "End of Act 2")).toContain("Lower than in the step before: Life.");
    expect(step(text, "Level 20")).not.toContain("Lower than");
  });
});

describe("a gear priority no piece carries", () => {
  const gear = () => {
    const a = answer({
      gearTier: "typical",
      gearPlan: gearPlan(),
      gearCheck: gearCheck(),
      gearFacts: gearFacts(),
    });
    return assembleGuide(input({ answers: [exactAnswers()[0] as never, exactAnswers()[1] as never, a] }))
      .gear;
  };

  it("ends with the marker; a stat a piece carries does not", () => {
    const lines = gearPriorities(gear() as never);
    expect(lines.find((l) => l.startsWith("Invented damage stat 30"))).not.toContain(NOT_ON_GEAR);
    expect(lines.find((l) => l.startsWith("Invented speed stat 8"))?.endsWith(NOT_ON_GEAR)).toBe(true);
    expect(lines.find((l) => l.startsWith("Invented ward stat 5"))?.endsWith(NOT_ON_GEAR)).toBe(true);
  });

  it("counts the plan's own id of the mod as carried, whatever the text says", () => {
    const g = gear() as NonNullable<ReturnType<typeof gear>>;
    const ranked = g.pieces.flatMap((p) => p.ranking ?? []).find((r) => r.text.startsWith("Invented speed"));
    (g.pieces[1] as { mods: { id: string; text: string }[] }).mods.push({
      id: ranked?.id ?? "",
      text: "Another text",
    } as never);
    expect(gearPriorities(g).find((l) => l.startsWith("Invented speed stat 8"))).not.toContain(NOT_ON_GEAR);
  });

  it("marks nothing when a unique piece is worn: its stats are not listed", () => {
    const g = gear() as NonNullable<ReturnType<typeof gear>>;
    (g.pieces[1] as { unique?: boolean }).unique = true;
    expect(gearPriorities(g).join("\n")).not.toContain(NOT_ON_GEAR);
  });
});

describe("a step without a change of Support Gems", () => {
  const same = () => {
    const [a, b, c] = exactAnswers() as [CheckpointInfo, CheckpointInfo, CheckpointInfo];
    return [a, { ...b, supports: a.supports }, { ...c, supports: a.supports }];
  };

  it("says so, except at the first step and where the Support Gems changed", () => {
    const text = textOf({ answers: same() });
    expect(step(text, "End of Act 1")).not.toContain("No change since the step before.");
    expect(step(text, "End of Act 2")).toContain("No change since the step before.");
    expect(step(text, "Level 20")).toContain("No change since the step before.");
    const changed = textOf();
    expect(changed).not.toContain("No change since the step before.");
  });

  it("starts the Support Gems new at a change of the skill: all are new, none is called unchanged", () => {
    const text = textOf({
      answers: same(),
      standIn: [{ from: 1, to: 14, id: "stand.in", name: "Stand In" }],
      checkpoints: [
        { level: 5, label: "End of Act 1", act: 1 },
        { level: 12, label: "End of Act 2", act: 2 },
        { level: 20, label: "Level 20" },
      ],
    });
    expect(step(text, "End of Act 2")).toContain("No change since the step before.");
    const last = step(text, "Level 20");
    expect(last).toContain("Support A (tier 1), new");
    expect(last).not.toContain("No change since the step before.");
    expect(last).not.toContain("Leaves:");
  });
});

describe("a node that costs no point", () => {
  // a notable with a free option behind it, then a small node: the option is not a point, as Path of Building counts
  const free: OrderNode = { id: 102, name: "Option", kind: "notable", free: true };
  const order = {
    passive: [],
    ascendancy: [node(101, undefined, "notable", "Parent"), free, node(103)],
    notOrdered: [],
  };

  it("comes with the node before it and is not counted as a point", () => {
    const one = treeAtLevel(order, { passive: 0, ascendancy: 1, assumed: [] }, false);
    expect(one).toMatchObject({ ascendancyCount: 2, ascendancyPoints: 1, nodes: [101, 102] });
    const two = treeAtLevel(order, { passive: 0, ascendancy: 2, assumed: [] }, false);
    expect(two).toMatchObject({ ascendancyCount: 3, ascendancyPoints: 2 });
    expect(treeAtLevel(order, { passive: 0, ascendancy: 0, assumed: [] }, false).ascendancyCount).toBe(0);
  });

  it("makes the guide's points and the engine's agree: no note, and the header counts the points", () => {
    const text = textOf({
      order,
      checkpoints: [
        { level: 5, label: "Level 5" },
        { level: 10, label: "Level 10" },
      ],
      points: [
        { passive: 0, ascendancy: 1, assumed: [] },
        { passive: 0, ascendancy: 2, assumed: [] },
      ],
      answers: [answer({ counted: counted(0, 1) }), answer({ counted: counted(0, 2) })],
      build: { ...input().build, level: 10 },
    });
    expect(text).toContain("Points: 0 passive, 1 ascendancy.");
    expect(text).toContain("Points: 0 passive, 2 ascendancy.");
    expect(text).not.toContain("Path of Building counts");
    expect(step(text, "Level 5")).toContain("1. Parent\n2. Option");
  });
});
