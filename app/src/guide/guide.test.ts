import { describe, expect, it } from "vitest";
import type { CheckpointInfo } from "../engine/protocol";
import { answer, checkpoints, counted, exactAnswers, input, order, pack, points, stats } from "./fixtures";
import {
  assembleGuide,
  guideRequests,
  inputIdOf,
  inputRequestOf,
  steadySupports,
  treeAtLevel,
} from "./guide";
import { guideText } from "./text";

const pointAt = (i: number) => points[i] ?? { passive: 0, ascendancy: 0, assumed: [] };

describe("treeAtLevel", () => {
  it("takes prefixes that grow and contain each other", () => {
    const trees = points.map((p, i) => treeAtLevel(order, p, i === points.length - 1));
    expect(trees[0]?.nodes).toEqual([1, 2]);
    expect(trees[1]?.nodes).toEqual([1, 2, 3, 4, 101, 102]);
    for (let i = 1; i < trees.length; i++) {
      const before = new Set(trees[i - 1]?.nodes);
      expect(trees[i]?.nodes.filter((id) => before.has(id)).length).toBe(before.size);
    }
  });

  it("caps at the length of the order when the points are higher", () => {
    const tree = treeAtLevel(order, { passive: 99, ascendancy: 99, assumed: [] }, false);
    expect(tree.passiveCount).toBe(6);
    expect(tree.ascendancyCount).toBe(3);
    expect(tree.nodes).not.toContain(900);
  });

  it("carries the attribute choices of exactly the nodes it holds", () => {
    expect(treeAtLevel(order, pointAt(0), false).attributeChoices).toEqual({ "2": "strength" });
    expect(treeAtLevel(order, pointAt(1), false).attributeChoices).toEqual({
      "2": "strength",
      "4": "dexterity",
      "102": "intelligence",
    });
  });

  it("adds the nodes the order did not place only to the last checkpoint", () => {
    expect(treeAtLevel(order, pointAt(1), false).nodes).not.toContain(900);
    const last = treeAtLevel(order, pointAt(2), true);
    expect(last.nodes).toEqual([1, 2, 3, 4, 5, 6, 101, 102, 103, 900, 901]);
  });
});

describe("the last checkpoint is the full tree", () => {
  const short = { passive: 2, ascendancy: 1, assumed: [] };
  const tight = [short, { passive: 3, ascendancy: 1, assumed: [] }, short];

  it("takes all nodes of both lists even when the points are fewer", () => {
    const last = treeAtLevel(order, short, true);
    expect(last.passiveCount).toBe(6);
    expect(last.ascendancyCount).toBe(3);
    expect(last.nodes).toEqual([1, 2, 3, 4, 5, 6, 101, 102, 103, 900, 901]);
  });

  it("asks for all node ids at the last checkpoint and keeps earlier ones capped", () => {
    const reqs = guideRequests({ ...input(), points: tight });
    expect(reqs[2]?.tree.nodes).toEqual([1, 2, 3, 4, 5, 6, 101, 102, 103, 900, 901]);
    expect(reqs[1]?.tree.nodes).toEqual([1, 2, 3, 101]);
  });

  it("puts the rest in the last section and notes how many points more the build has", () => {
    const guide = assembleGuide(
      input({ points: tight, answers: null, build: { ...input().build, gearTier: null } }),
    );
    expect(guide.sections.map((s) => s.passiveNodes.map((n) => n.id))).toEqual([[1, 2], [3], [4, 5, 6]]);
    expect(guide.sections.map((s) => s.ascendancyNodes.map((n) => n.id))).toEqual([[101], [], [102, 103]]);
    expect(guide.sections[2]?.points).toEqual({ passive: 2, ascendancy: 1 });
    expect(guide.sections[2]?.notes).toEqual([
      "The build has 6 passive points more than the rules give at level 20.",
      "The build has 2 ascendancy points more than the rules give at level 20.",
    ]);
    expect(guide.sections[1]?.notes).toEqual([]);
  });
});

describe("points spent against points given", () => {
  const imported = (p: typeof points) =>
    assembleGuide(input({ points: p, answers: null, build: { ...input().build, gearTier: null } }));

  it("carries what the build spends next to what the level gives, and notes a shortfall in the last section", () => {
    const long = [
      { passive: 3, ascendancy: 1, assumed: [] },
      { passive: 5, ascendancy: 2, assumed: [] },
      { passive: 20, ascendancy: 8, assumed: [] },
    ];
    const guide = imported(long);
    expect(guide.sections.map((s) => s.spent)).toEqual([
      { passive: 3, ascendancy: 1 },
      { passive: 5, ascendancy: 2 },
      // six ordered nodes plus the two the order did not place
      { passive: 8, ascendancy: 3 },
    ]);
    expect(guide.sections[2]?.notes).toEqual([
      "The build spends 8 of the 20 passive points and 3 of the 8 ascendancy points the rules give at level 20.",
    ]);
    expect(guide.sections[1]?.notes).toEqual([]);
  });

  it("names only the part that falls short", () => {
    const guide = imported([
      { passive: 3, ascendancy: 1, assumed: [] },
      { passive: 5, ascendancy: 2, assumed: [] },
      { passive: 20, ascendancy: 3, assumed: [] },
    ]);
    expect(guide.sections[2]?.notes).toEqual([
      "The build spends 8 of the 20 passive points the rules give at level 20.",
    ]);
  });
});

describe("points over the rules' number from the nodes the order did not place", () => {
  it("notes the overspend when only the not-placed nodes push the total over", () => {
    const guide = assembleGuide(
      input({
        points: [
          { passive: 3, ascendancy: 1, assumed: [] },
          { passive: 5, ascendancy: 2, assumed: [] },
          // six ordered nodes fit, the two not placed make eight
          { passive: 7, ascendancy: 3, assumed: [] },
        ],
        answers: null,
        build: { ...input().build, gearTier: null },
      }),
    );
    expect(guide.sections[2]?.notes).toEqual([
      "The build has 1 passive points more than the rules give at level 20.",
    ]);
  });
});

describe("guideRequests", () => {
  const base = input();
  it("gives one request per checkpoint with ascending ids, the tier and sorted excludes", () => {
    const reqs = guideRequests(base);
    expect(reqs.map((r) => r.level)).toEqual([5, 12, 20]);
    expect(reqs[2]?.tree.nodes).toEqual([1, 2, 3, 4, 5, 6, 101, 102, 103, 900, 901]);
    expect(reqs[0]?.tier).toBe("typical");
    expect(reqs[0]?.exclude).toEqual(["sup.p", "sup.q"]);
    expect(reqs[1]?.tree.level).toBe(12);
    expect(reqs[1]?.tree.className).toBe("Class X");
    expect(reqs.map((r) => r.resistancePenalty)).toEqual([0, -10, -60]);
  });

  it("asks for the quest rewards up to each checkpoint's level", () => {
    expect(guideRequests(base).map((r) => r.questsUpTo)).toEqual([5, 12, 20]);
  });

  it("passes the finished build's quest choices to every step but the last, which chooses its own", () => {
    const choices = [{ key: "quest-b", option: "Choice 2", why: "damage" as const }];
    const reqs = guideRequests({ ...base, build: { ...base.build, questChoices: choices } });
    expect(reqs.map((r) => r.questChoices)).toEqual([choices, choices, undefined]);
    expect(guideRequests(base).every((r) => r.questChoices === undefined)).toBe(true);
    expect(
      guideRequests({ ...base, build: { ...base.build, questChoices: [] } }).map((r) => r.questChoices),
    ).toEqual([[], [], undefined]);
  });

  it("gives none for a build without assumed gear", () => {
    expect(guideRequests({ ...base, build: { ...base.build, gearTier: null } })).toEqual([]);
  });
});

describe("inputIdOf", () => {
  const request = () => inputRequestOf(input());
  it("is 16 hex characters and stable", async () => {
    const id = await inputIdOf(request());
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(await inputIdOf(request())).toBe(id);
  });

  it("does not depend on the order of nodes or excludes", async () => {
    const r = request();
    const same = { ...r, nodes: [...r.nodes].reverse(), exclude: [...r.exclude].reverse() };
    expect(await inputIdOf(same)).toBe(await inputIdOf(r));
  });

  it("changes with every field", async () => {
    const r = request();
    const id = await inputIdOf(r);
    const variants = [
      { ...r, className: "Class Z" },
      { ...r, ascendancyName: "" },
      { ...r, level: r.level + 1 },
      { ...r, nodes: [...r.nodes, 7] },
      { ...r, attributeChoices: { ...r.attributeChoices, "2": "dexterity" as const } },
      { ...r, skillId: "skill.other" },
      { ...r, tier: "strong" as const },
      { ...r, exclude: [...r.exclude, "sup.r"] },
      { ...r, goal: "Life" },
      { ...r, questChoices: [] },
      { ...r, questChoices: [{ key: "quest-b", option: "Choice 1", why: "damage" as const }] },
      { ...r, questChoices: [{ key: "quest-b", option: "Choice 2", why: "damage" as const }] },
    ];
    const ids = await Promise.all(variants.map(inputIdOf));
    for (const other of ids) expect(other).not.toBe(id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("assembleGuide", () => {
  it("fills the header and one section per checkpoint with the nodes since the previous one", () => {
    const guide = assembleGuide(input());
    expect(Object.keys(guide.header)).toEqual([
      "format",
      "gameVersion",
      "pobCommit",
      "upstreamCommit",
      "rulesId",
      "campaignId",
      "appVersion",
      "engineId",
      "inputId",
      "className",
      "ascendancyName",
      "skill",
      "level",
      "gearTier",
      "excludedSupports",
      "goal",
      "helpers",
      "excludedHelpers",
    ]);
    expect(guide.header.excludedSupports).toEqual(["sup.p", "sup.q"]);
    expect(guide.sections.map((s) => s.passiveNodes.map((n) => n.id))).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
    expect(guide.sections.map((s) => s.ascendancyNodes.map((n) => n.id))).toEqual([[], [101, 102], [103]]);
    expect(guide.notOrdered).toEqual(order.notOrdered);
  });

  it("gives the Support Gem difference against the previous section, by id", () => {
    const [a, b, c] = assembleGuide(input()).sections.map((s) => s.answer);
    expect(a?.supportsAdded.map((g) => g.id)).toEqual(["sup.a"]);
    expect(a?.supportsRemoved).toEqual([]);
    expect(b?.supportsAdded.map((g) => g.id)).toEqual(["sup.b"]);
    expect(c?.supportsAdded.map((g) => g.id)).toEqual(["sup.c"]);
    expect(c?.supportsRemoved.map((g) => g.id)).toEqual(["sup.a"]);
  });

  it("lists a step's Support Gems in the order of the step before, the new ones after them", () => {
    const g = (id: string) => ({ id, name: id, tier: 1 });
    expect(steadySupports([g("c"), g("a"), g("b")], [g("a"), g("x"), g("b")]).map((s) => s.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(steadySupports([g("b"), g("a")], []).map((s) => s.id)).toEqual(["b", "a"]);
    // the entry is the step's own (its tier may have changed), not the earlier one
    const now = { id: "a", name: "a", tier: 3 };
    expect(steadySupports([now], [g("a")])[0]).toBe(now);
  });

  it("puts quest rewards in the section whose level range holds their area level", () => {
    const rewards = assembleGuide(input()).sections.map((s) => s.questRewards.map((q) => q.areaLevel));
    expect(rewards).toEqual([[5], [12], [20]]);
    expect(assembleGuide(input()).sections[1]?.questRewards[0]).toEqual({
      act: 2,
      areaLevel: 12,
      area: null,
      info: null,
      description: "Quest B",
      reward: null,
      options: ["Choice 1", "Choice 2"],
      weaponSetPoints: 2,
    });
  });

  it("names what the engine chose at a quest with a choice, by the key of the rules' entry", () => {
    const answers = exactAnswers().map((a, i) =>
      i === 1
        ? { ...a, questChoices: [{ key: "quest-b", option: "Choice 2", why: "survival" as const }] }
        : a,
    );
    const guide = assembleGuide(input({ answers }));
    expect(guide.sections[1]?.questRewards[0]?.choice).toEqual({ option: "Choice 2", why: "survival" });
    expect(guide.sections[0]?.questRewards[0]).not.toHaveProperty("choice");
    expect(guide.assumptions.length).toBe(assembleGuide(input()).assumptions.length + 1);
  });

  it("names the resistance penalty of the act, and the list's last one after the campaign", () => {
    const guide = assembleGuide(input());
    expect(guide.sections.map((s) => s.resistancePenalty)).toEqual([
      { label: "Act 1 (0%)", penalty: 0 },
      { label: "Act 2 (-10%)", penalty: -10 },
      { label: "Endgame (-60%)", penalty: -60 },
    ]);
    expect(guide.assumptions).toContain(
      "Levels after the campaign are calculated with the last resistance penalty of the list: Endgame (-60%).",
    );
    const notes = guide.sections.flatMap((s) => s.notes);
    expect(notes.filter((n) => n.includes("resistance penalty"))).toEqual([]);
  });

  it("says when the engine calculated with another resistance penalty", () => {
    const answers = exactAnswers();
    answers[0] = answer({ ...answers[0], resistancePenalty: -60 });
    const { sections } = assembleGuide(input({ answers }));
    expect(sections[0]?.notes).toContain(
      "The engine calculated with a resistance penalty of -60, this guide expects 0.",
    );
  });

  it("names every assumption once, in order of first appearance", () => {
    const { assumptions } = assembleGuide(input());
    expect(assumptions).toHaveLength(5);
    expect(assumptions[0]).toContain("typical-tier gear");
    expect(assumptions[1]).toBe("Quest rewards count from the level of their area.");
    expect(assumptions.slice(2, 4)).toEqual(["Assumption P.", "Assumption Q."]);
    expect(assumptions[4]).toContain("Levels after the campaign");
  });

  it("says so without a campaign file", () => {
    const guide = assembleGuide(input({ pack: pack({ campaign: null, campaignId: null }) }));
    expect(guide.header.campaignId).toBeNull();
    expect(guide.assumptions[0]).toContain("no campaign facts");
  });

  it("gives an imported build the order only, with the reason", () => {
    const guide = assembleGuide(input({ answers: null, build: { ...input().build, gearTier: null } }));
    expect(guide.sections.every((s) => s.answer === null)).toBe(true);
    expect(guide.sections.slice(0, 2).every((s) => s.notes.length === 0)).toBe(true);
    expect(guide.assumptions[0]).toContain("own items");
    expect(guide.sections[1]?.passiveNodes.map((n) => n.id)).toEqual([3, 4]);
  });

  it("notes a passive count that differs, an ascendancy count that differs and unknown nodes", () => {
    const answers = exactAnswers();
    answers[0] = answer({
      ...answers[0],
      counted: counted(3, 1),
      unknownNodes: [9, 7],
    });
    const notes = assembleGuide(input({ answers })).sections[0]?.notes;
    expect(notes).toEqual([
      "Path of Building counts 3 passive points at this level; this guide's order spends 2.",
      "Path of Building counts 1 ascendancy points at this level; this guide's order spends 0.",
      "The engine does not know these nodes: 7, 9.",
    ]);
    expect(assembleGuide(input()).sections.flatMap((s) => s.notes)).toEqual([
      // the fixture's last level gives more passive points than the order holds
      "The build spends 8 of the 20 passive points the rules give at level 20.",
    ]);
  });

  it("expects the nodes the order did not place in the last checkpoint's count", () => {
    const answers = exactAnswers();
    answers[2] = answer({ ...answers[2], counted: counted(6, 3) });
    // only the shortfall note: the engine's count of 6 passive and 3 ascendancy points is not expected
    expect(assembleGuide(input({ answers })).sections[2]?.notes).toHaveLength(2);
  });

  it("says when the skill can be used and leaves the damage out when it is disabled or 0", () => {
    const answers = exactAnswers();
    answers[0] = answer({ ...answers[0], skillDisabled: "No fitting weapon" });
    answers[1] = answer({ ...answers[1], stats: stats({ TotalDPS: 0 }) });
    const sections = assembleGuide(input({ answers })).sections;
    expect(sections[0]?.notes).toEqual(["The skill can be used from level 3."]);
    expect(sections[0]?.answer?.skillUsable).toBe(false);
    expect(sections[1]?.notes).toEqual(["The skill can be used from level 3."]);
    expect(sections[2]?.answer?.skillUsable).toBe(true);
  });

  it("is plain data that survives JSON", () => {
    const guide = assembleGuide(input());
    expect(JSON.parse(JSON.stringify(guide))).toEqual(guide);
    expect(checkpoints).toHaveLength(guide.sections.length);
  });
});

describe("the note about the data", () => {
  const NOTE = "Invented note: the skill gems are from the old game version.";
  it("is the first paragraph, in the data and in the text, and a guide without one is unchanged", () => {
    const plain = assembleGuide(input({ answers: exactAnswers() }));
    const noted = assembleGuide(input({ answers: exactAnswers(), pack: pack({ dataNote: NOTE }) }));
    expect(noted.header.dataNote).toBe(NOTE);
    expect(Object.keys(plain.header)).not.toContain("dataNote");
    const lines = guideText(noted).split("\n\n");
    expect(lines[0]).toMatch(/^# Leveling guide/);
    expect(lines[1]).toBe(NOTE);
    expect(guideText(plain)).not.toContain(NOTE);
    expect(guideText(noted).replace(`${NOTE}\n\n`, "")).toBe(guideText(plain));
  });
});

describe("which app and engine made the guide", () => {
  it("names both in About this guide, and the format is 36", () => {
    const text = guideText(assembleGuide(input({ answers: exactAnswers() })));
    expect(text).toContain("- App version: 0.0.0-test");
    expect(text).toContain("- Engine id: eeee0000ffff1111");
    expect(text).toContain("- Format: 36");
  });
});

describe("a guide with a stand-in skill", () => {
  const spans = [{ from: 1, to: 11, id: "stand.in", name: "Stand In" }];

  it("calculates the steps inside a span with the stand-in skill and no other step", () => {
    const requests = guideRequests({ ...input(), standIn: spans });
    expect(requests.map((r) => r.skill)).toEqual(["stand.in", undefined, undefined]);
    const plain = guideRequests(input());
    expect(plain.every((r) => !("skill" in r))).toBe(true);
    expect(requests.slice(1)).toEqual(plain.slice(1));
  });

  it("names the stand-in per step, marks the step of the change and starts the Support Gems new there", () => {
    const guide = assembleGuide(input({ standIn: spans }));
    expect(guide.sections.map((s) => s.standIn?.name ?? null)).toEqual(["Stand In", null, null]);
    expect(guide.sections.map((s) => s.mainFromHere)).toEqual([false, true, false]);
    // the first step's gems and the main skill's first step: nothing is "gone" at the change
    const change = guide.sections[1]?.answer;
    expect(change?.supportsRemoved).toEqual([]);
    expect(change?.supportsAdded.map((g) => g.id)).toEqual(["sup.a", "sup.b"]);
    // the next step compares with the one before as always
    expect(guide.sections[2]?.answer?.supportsRemoved.map((g) => g.id)).toEqual(["sup.a"]);
    expect(guide.skillsWhileLeveling).toEqual([
      { from: 1, to: 11, id: "stand.in", name: "Stand In" },
      { from: 12, to: 20, id: "skill.z", name: "Skill Z" },
    ]);
  });

  it("changes nothing without a stand-in", () => {
    const guide = assembleGuide(input());
    expect(guide.skillsWhileLeveling).toBeUndefined();
    expect(guide.sections.every((s) => s.standIn === undefined && s.mainFromHere === undefined)).toBe(true);
  });
});

describe("a step whose damage is lower than the step before", () => {
  const withFigures = (figures: number[], weapons: string[]) => {
    const base = input();
    const answers = (base.answers as CheckpointInfo[]).map((a, i) => ({
      ...a,
      stats: { ...a.stats, TotalDPS: figures[i] ?? 0 },
      gear: [
        { slot: "Weapon 1", name: "Invented", base: weapons[i] ?? "W", mods: [] },
      ] as CheckpointInfo["gear"],
    }));
    return assembleGuide({ ...base, answers });
  };

  it("says nothing while the damage does not fall", () => {
    const g = withFigures([100, 100, 200], ["W", "W", "W"]);
    for (const s of g.sections) expect(s.notes.join(" ")).not.toContain("lower than");
  });

  it("names a changed weapon base and the Support Gems that joined or left, in one sentence", () => {
    const g = withFigures([1000, 500, 900], ["Old Base", "New Base", "New Base"]);
    const note = g.sections[1]?.notes.find((n) => n.includes("lower than"));
    expect(note).toBe(
      "The damage is lower than at the step before (1,000 to 500): the weapon base changed from Old Base to New Base; Support B joined the Support Gems.",
    );
    expect(g.sections[2]?.notes.find((n) => n.includes("lower than"))).toBeUndefined();
  });
});
