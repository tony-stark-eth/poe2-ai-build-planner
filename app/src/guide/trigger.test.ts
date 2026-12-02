import { describe, expect, it } from "vitest";
import { GATE_NEEDS } from "../best/rule";
import { needsOf } from "../engine/needs";
import type { CheckpointInfo } from "../engine/protocol";
import type { SkillFactsFile } from "../rules/skill-facts";
import { guideBlocks } from "./blocks";
import { exactAnswers, input } from "./fixtures";
import { assembleGuide, guideRequests, inputIdOf, inputRequestOf } from "./guide";
import { guideSummary } from "./summary";
import { guideText } from "./text";

// invented skills; no real names
const FACTS: SkillFactsFile = {
  gameVersion: "0.0.1",
  treeVersion: "0_0",
  checked: "2026-01-01",
  facts: [
    {
      skill: "Skill Z",
      statement:
        "It works only while you cast a Fire Spell yourself; how many are out depends on how often you cast.",
      source: "Invented source for a test.",
      needs: { types: ["Fire", "Spell"], verb: "cast" },
    },
    { skill: "Skill Q", statement: "It needs a corpse.", source: "Invented source for a test." },
  ],
};
const SKILLS = [
  { id: "skill.z", name: "Skill Z" },
  { id: "skill.q", name: "Skill Q" },
  { id: "skill.r", name: "Skill R" },
];
const held = () => {
  const needs = needsOf(FACTS, "Skill Z", SKILLS);
  if (needs === null) throw new Error("the fixture has needs");
  return needs;
};
const fire = { id: "t.fire", name: "Fire Bolt", gemLevel: 4, figure: 100 };
const flame = { id: "t.flame", name: "Flame Wave", gemLevel: 9, figure: 300 };

const withTriggers = (triggers: Array<CheckpointInfo["trigger"]>): CheckpointInfo[] =>
  exactAnswers().map((a, i) => ({ ...a, trigger: triggers[i] ?? null, triggerTried: 2 }));

const needsInput = (triggers: Array<CheckpointInfo["trigger"]>) => {
  const base = input();
  return input({
    build: { ...base.build, needs: held() },
    answers: withTriggers(triggers),
    skillTexts: {
      "t.fire": { role: "damage", description: "Invented fire text." },
      "t.flame": { role: "damage", description: null },
      "skill.z": { role: "minion", description: "Invented main text." },
    },
  });
};

describe("the needs of a skill fact", () => {
  it("are read for the skill, with every skill that has a fact of its own left out of the choice", () => {
    expect(held()).toEqual({
      skill: "Skill Z",
      request: { types: ["Fire", "Spell"], verb: "cast" },
      excluded: ["skill.q", "skill.z"],
      supportsExcluded: [],
      gate: [...GATE_NEEDS],
      statement: FACTS.facts[0]?.statement,
    });
  });

  it("name the Support Gems that have a fact, sorted, when the file lists any", () => {
    const withGems: SkillFactsFile = {
      ...FACTS,
      supports: [
        { support: "Gem B", statement: "Invented.", source: "Invented source for a test." },
        { support: "Gem A", statement: "Invented.", source: "Invented source for a test." },
      ],
    };
    expect(needsOf(withGems, "Skill Z", SKILLS)?.supportsExcluded).toEqual(["Gem A", "Gem B"]);
  });

  it("are none for a skill without a fact, with a fact without needs, and without facts", () => {
    expect(needsOf(FACTS, "Skill R", SKILLS)).toBeNull();
    expect(needsOf(FACTS, "Skill Q", SKILLS)).toBeNull();
    expect(needsOf(null, "Skill Z", SKILLS)).toBeNull();
    expect(needsOf(FACTS, null, SKILLS)).toBeNull();
  });
});

describe("the requests of a guide whose main skill needs another skill", () => {
  const requests = (standIn?: Parameters<typeof guideRequests>[0]["standIn"]) => {
    const i = needsInput([]);
    return guideRequests({ ...i, ...(standIn && { standIn }) });
  };

  it("carry the types, the verb and the excluded ids at every step", () => {
    for (const r of requests()) {
      expect(r.needs).toEqual({ types: ["Fire", "Spell"], verb: "cast" });
      expect(r.needsExcluded).toEqual(["skill.q", "skill.z"]);
      expect(r).not.toHaveProperty("needsSupportsExcluded");
      expect(r.needsGate).toEqual([...GATE_NEEDS].sort());
    }
  });

  it("carry nothing at a step that is calculated with a stand-in skill", () => {
    const list = requests([{ from: 1, to: 5, id: "skill.r", name: "Skill R" }]);
    expect(list[0]?.needs).toBeUndefined();
    expect(list[0]?.needsExcluded).toBeUndefined();
    expect(list.at(-1)?.needs).toBeDefined();
  });

  it("carry nothing for a main skill without needs", () => {
    for (const r of guideRequests(input())) {
      expect(r).not.toHaveProperty("needs");
      expect(r).not.toHaveProperty("needsExcluded");
    }
  });
});

describe("the Support Gems of the trigger skill in the guide", () => {
  const gems = [
    { id: "s.a", name: "Gem A", tier: 1 },
    { id: "s.b", name: "Gem B", tier: 2 },
  ];
  const withGems = { ...fire, supports: gems };

  it("carries them into the step, and into the short summary next to the trigger skill", () => {
    const g = assembleGuide(needsInput([withGems, withGems, { ...flame, supports: [] }]));
    expect(g.sections[0]?.answer?.trigger?.supports).toEqual(gems);
    expect(g.sections[2]?.answer?.trigger?.supports).toEqual([]);
  });

  it("names them in the short summary next to the trigger skill, and not without them", () => {
    const summary = guideSummary(assembleGuide(needsInput([withGems, withGems, { ...flame, supports: [] }])));
    const cps = summary.checkpoints as Array<Record<string, unknown>>;
    expect(cps[0]).toMatchObject({ triggerSkill: "Fire Bolt", triggerSupportGems: ["Gem A", "Gem B"] });
    expect(cps[2]).toMatchObject({ triggerSkill: "Flame Wave", triggerSupportGems: [] });
    const plain = guideSummary(assembleGuide(needsInput([fire, fire, flame])));
    for (const c of plain.checkpoints as Array<Record<string, unknown>>)
      expect(c).not.toHaveProperty("triggerSupportGems");
  });

  it("writes one line under the step's trigger line, and says none yet for an empty list", () => {
    const text = guideText(assembleGuide(needsInput([withGems, withGems, { ...flame, supports: [] }])));
    expect(text).toContain("- Fire Bolt (trigger skill)\n  - Gem A (tier 1)\n  - Gem B (tier 2)");
    expect(text).toContain("- Flame Wave (trigger skill), new\n  - No Support Gem yet");
    expect(
      text.split(
        "Its Support Gems are chosen for its own damage, among those the main skill does not use and never one that leaves an attribute missing.",
      ).length - 1,
      "said once",
    ).toBe(1);
    expect(text).not.toMatch(/supports/i);
  });

  it("carries the Support Gems that have a fact into the requests, and says once that they are left out", () => {
    const base = needsInput([withGems, withGems, { ...flame, supports: [] }]);
    const build = { ...base.build, needs: { ...held(), supportsExcluded: ["Gem Z", "Gem Y"] } };
    const i = { ...base, build };
    for (const r of guideRequests(i)) expect(r.needsSupportsExcluded).toEqual(["Gem Y", "Gem Z"]);
    const text = guideText(assembleGuide(i));
    const sentence =
      "Its Support Gems are chosen for its own damage, among those the main skill does not use and never one that leaves an attribute missing, and a Support Gem the planner holds a note about is left out.";
    expect(text.split(sentence).length - 1, "said once").toBe(1);
    expect(guideText(assembleGuide(needsInput([withGems, withGems, flame])))).not.toContain("is left out");
  });

  it("writes nothing about them for an engine that names none", () => {
    const text = guideText(assembleGuide(needsInput([fire, fire, flame])));
    expect(text).not.toContain("Support Gems for");
    expect(text).not.toContain("Its Support Gems are chosen");
  });
});

describe("the guide of a main skill that needs another skill", () => {
  it("names the trigger skill per step, and a change as new", () => {
    const g = assembleGuide(needsInput([fire, fire, flame]));
    const a = g.sections.map((s) => s.answer);
    expect(a[0]?.trigger).toEqual({ id: "t.fire", name: "Fire Bolt", gemLevel: 4 });
    expect(a[0]?.triggerNew).toBeUndefined();
    expect(a[1]?.triggerNew).toBeUndefined();
    expect(a[2]?.trigger?.name).toBe("Flame Wave");
    expect(a[2]?.triggerNew).toBe(true);
    expect(g.needs).toEqual({
      skill: "Skill Z",
      verb: "cast",
      types: ["Fire", "Spell"],
      statement: FACTS.facts[0]?.statement,
    });
  });

  it("puts the trigger skill into How to play just before the main skill", () => {
    const g = assembleGuide(needsInput([fire, fire, flame]));
    expect(g.howToPlay?.map((s) => s.name)).toEqual(["Flame Wave", "Skill Z"]);
    expect(g.howToPlay?.[0]).toMatchObject({ role: "trigger", description: null });
    expect(g.howToPlay?.[0]?.sentence).toContain("Cast it to trigger Skill Z.");
  });

  it("writes the line at every step, how it was chosen once, and the change under New here", () => {
    const text = guideText(assembleGuide(needsInput([fire, fire, flame])));
    const statement = FACTS.facts[0]?.statement ?? "";
    expect(text).toContain(`Cast Fire Bolt to trigger Skill Z: ${statement}`);
    expect(text).toContain(`Cast Flame Wave to trigger Skill Z: ${statement}`);
    expect(
      text.split("Chosen as the usable Fire Spell skill with the highest damage of its own.").length - 1,
    ).toBe(1);
    expect(text).toContain("- Flame Wave (trigger skill), new");
    expect(text).not.toContain("Fire Bolt (trigger skill), new");
  });

  it("says when no skill with the types is usable yet, and names the one that comes in later", () => {
    const text = guideText(assembleGuide(needsInput([null, fire, fire])));
    expect(text).toContain("No Fire Spell skill is usable at this level yet.");
    expect(text).toContain("Cast Fire Bolt to trigger Skill Z");
    expect(text).toContain("- Fire Bolt (trigger skill), new");
  });

  it("writes the same blocks twice", () => {
    const g = assembleGuide(needsInput([fire, fire, flame]));
    expect(guideBlocks(g)).toEqual(guideBlocks(g));
  });

  it("says nothing of a trigger skill without needs, and the data has no such fields", () => {
    const g = assembleGuide(input());
    expect(g.needs).toBeUndefined();
    expect(g.howToPlay).toBeNull();
    for (const s of g.sections) expect(s.answer).not.toHaveProperty("trigger");
    expect(guideText(g)).not.toMatch(/trigger/i);
  });
});

describe("the input id of a guide", () => {
  it("is the same text as before without needs, and changes with needs, its gate and its excluded skills", async () => {
    const plain = input();
    const id = await inputIdOf(inputRequestOf(plain));
    expect(inputRequestOf(plain).needs).toBeNull();
    const withNeeds = needsInput([]);
    const idWith = await inputIdOf(inputRequestOf(withNeeds));
    expect(idWith).not.toBe(id);
    expect(await inputIdOf(inputRequestOf(needsInput([])))).toBe(idWith);
    const r = inputRequestOf(withNeeds);
    expect(await inputIdOf({ ...r, needs: r.needs && { ...r.needs, gate: [] } })).not.toBe(idWith);
    expect(await inputIdOf({ ...r, needs: r.needs && { ...r.needs, excluded: [] } })).not.toBe(idWith);
  });
});
