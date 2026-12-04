import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import { allocateNodes, createBuild } from "../tree/build";
import { fakeDeps, fakeUniques, idx, toolGraph } from "./fakes";
import { createTools } from "./index";
import { expectValidSchema } from "./schema-expect";

const call = (deps = fakeDeps()) => createTools(deps).callTool("get_build", {});

describe("get_build", () => {
  it("has a valid schema", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_build");
    expect(info).toBeDefined();
    expectValidSchema(info?.inputSchema ?? {});
  });

  it("carries the use of the main skill and leaves out what is empty", async () => {
    const use = { castTime: 0.5298, cooldown: null, reach: [], needs: ["corpse"], description: "Invented." };
    const answer = await call(fakeDeps({ skillUse: () => use }));
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect((answer.result as { skillUse: unknown }).skillUse).toEqual({
      castTime: 0.53,
      needs: ["corpse"],
      description: "Invented.",
    });
    const none = await call(fakeDeps());
    if (none.ok) expect((none.result as { skillUse: unknown }).skillUse).toBeNull();
  });

  it("says per attribute what the build has, what is required and how much is missing", async () => {
    const stats = statsOf({ Str: 50, ReqStr: 55.2, Dex: 80, ReqDex: 40, Int: 10, ReqInt: null });
    const answer = await call(fakeDeps({ stats }));
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect((answer.result as { attributes: unknown }).attributes).toEqual({
      strength: { have: 50, required: 55.2, missing: 6 },
      dexterity: { have: 80, required: 40, missing: 0 },
      intelligence: { have: 10, required: null, missing: 0 },
    });
    const none = await call(fakeDeps({ stats: null }));
    if (none.ok) expect(none.result).not.toHaveProperty("attributes");
  });

  it("describes the build and gives the numbers of the stats bar", async () => {
    const answer = await call();
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.result).toMatchObject({
      class: "Tester",
      ascendancy: null,
      level: 40,
      mainSkill: "Test Skill",
      keystones: [],
      notables: ["Alpha"],
      smallPassives: 1,
      treeVersion: "9.9.9",
      pobCommit: "0123456789abcdef0123456789abcdef01234567",
      numbersMissing: null,
      source: "Path of Building 2, commit 0123456",
    });
    const result = answer.result as { numbers: Record<string, number | null>; points: unknown };
    expect(result.numbers).toMatchObject({ TotalDPS: 1000, Life: 500, TotalEHP: 2000, FireResist: 75 });
    expect(Object.keys(result.numbers)).toContain("Spirit");
    expect(result.points).toMatchObject({ passive: { used: 2 }, ascendancy: { used: 0 } });
  });

  it("names the keystones the build holds", async () => {
    const graph = toolGraph();
    const build = allocateNodes(
      graph,
      createBuild(0, 90),
      [101, 102, 103, 104].map((id) => idx(graph, id)),
    );
    const answer = await call(fakeDeps({ graph, build }));
    expect(answer.ok && answer.result).toMatchObject({
      keystones: ["Omega"],
      notables: ["Alpha"],
      smallPassives: 2,
    });
  });

  it("passes null values on as null", async () => {
    const answer = await call(fakeDeps({ stats: statsOf({ TotalDPS: null, Life: 1 }) }));
    const numbers = answer.ok ? (answer.result as { numbers: Record<string, number | null> }).numbers : {};
    expect(numbers.TotalDPS).toBeNull();
    expect(numbers.Life).toBe(1);
  });

  it("says why there are no numbers", async () => {
    const off = await call(fakeDeps({ stats: null, engineOn: false }));
    expect(off.ok && off.result).toMatchObject({
      numbers: null,
      numbersMissing: expect.stringContaining("engine is off"),
      class: "Tester",
    });
    const none = await call(fakeDeps({ stats: null, engineKind: "idle" }));
    expect(none.ok && none.result).toMatchObject({
      numbers: null,
      numbersMissing: expect.stringContaining("No build with numbers"),
    });
    const starting = await call(fakeDeps({ stats: null, engineKind: "starting" }));
    expect(starting.ok && starting.result).toMatchObject({
      numbersMissing: expect.stringContaining("starting"),
    });
  });

  it("refuses input it does not know", async () => {
    const answer = await createTools(fakeDeps()).callTool("get_build", { verbose: true });
    expect(answer).toEqual({ ok: false, error: 'The field "verbose" is not known to this tool.' });
  });

  it("says so when the tree is not loaded", async () => {
    const deps = { ...fakeDeps(), graph: () => null };
    expect(await call(deps)).toEqual({ ok: false, error: "The passive tree is not loaded yet." });
  });

  it("answers with a sentence when a dependency throws", async () => {
    const deps = {
      ...fakeDeps(),
      stats: () => {
        throw new Error("src/Classes/Calc.lua:9: boom");
      },
    };
    const answer = await call(deps);
    expect(answer.ok).toBe(false);
  });

  it("says nothing of a made build for a build that was not made by New build", async () => {
    const answer = await call();
    expect(answer.ok && answer.result).toMatchObject({
      gearTier: null,
      mainSkillGemLevel: null,
      mainSkillSupports: null,
      helperSkills: null,
      helperSkillsRejected: [],
      helperSkillsLeftOut: [],
    });
  });

  it("passes the number of each support gem on (`adds`), and the description says what it is", async () => {
    const made = {
      gearTier: "typical",
      gemLevel: 12,
      supports: [
        { name: "Alpha Support", tier: 1, adds: 0.18 },
        { name: "Beta Support", tier: 2 },
      ],
      companions: [],
      companionsRejected: [],
      companionsExcluded: [],
    };
    const answer = await call(fakeDeps({ made }));
    expect(answer.ok && answer.result).toMatchObject({
      mainSkillSupports: [
        { name: "Alpha Support", tier: 1, adds: 0.18 },
        { name: "Beta Support", tier: 2 },
      ],
    });
    expect(
      createTools(fakeDeps({ made }))
        .listTools()
        .find((t) => t.name === "get_build")?.description,
    ).toContain("`adds` is the fraction");
  });

  it("gives the gems, the gear tier and the helper skills of a made build", async () => {
    const made = {
      gearTier: "typical",
      gemLevel: 12,
      supports: [{ name: "Alpha Support", tier: 1 }],
      companions: [
        { name: "Vulnerability", role: "curse", gemLevel: 5, spirit: 0, gain: 0.18 },
        { name: "Herald", role: "buff", gemLevel: 5, spirit: 60, gain: null },
      ],
      companionsRejected: [{ name: "Mark", role: "mark", gain: 0.1, reason: "limit" }],
      companionsExcluded: [{ name: "Enfeeble" }],
    };
    const answer = await call(fakeDeps({ made }));
    expect(answer.ok && answer.result).toMatchObject({
      gearTier: "typical",
      mainSkillGemLevel: 12,
      mainSkillSupports: [{ name: "Alpha Support", tier: 1 }],
      helperSkills: made.companions,
      helperSkillsRejected: made.companionsRejected,
      helperSkillsLeftOut: ["Enfeeble"],
    });
  });

  it("names the skill that triggers the main skill, only when there is one", async () => {
    const base = {
      gearTier: "typical",
      gemLevel: 12,
      supports: null,
      companions: [],
      companionsRejected: [],
      companionsExcluded: [],
    };
    const trigger = { name: "Fire Bolt", gemLevel: 4, figure: 123 };
    const named = await call(fakeDeps({ made: { ...base, trigger } }));
    expect(named.ok && named.result).toMatchObject({
      triggerSkill: { name: "Fire Bolt", gemLevel: 4, damageOfItsOwn: 123 },
    });
    const gems = [
      { id: "s.a", name: "Gem A", tier: 1 },
      { id: "s.b", name: "Gem B", tier: 3 },
    ];
    const withGems = await call(fakeDeps({ made: { ...base, trigger: { ...trigger, supports: gems } } }));
    expect(withGems.ok && withGems.result).toMatchObject({
      triggerSkill: {
        name: "Fire Bolt",
        supportGems: [
          { name: "Gem A", tier: 1 },
          { name: "Gem B", tier: 3 },
        ],
      },
    });
    expect(named.ok && named.result).not.toHaveProperty("triggerSkill.supportGems");
    for (const made of [{ ...base, trigger: null }, base]) {
      const none = await call(fakeDeps({ made }));
      expect(none.ok && none.result).not.toHaveProperty("triggerSkill");
    }
  });

  it("answers an empty list for a build made with helper skills where none was chosen", async () => {
    const made = {
      gearTier: "strong",
      gemLevel: null,
      supports: null,
      companions: [],
      companionsRejected: [],
      companionsExcluded: [],
    };
    const answer = await call(fakeDeps({ made }));
    expect(answer.ok && answer.result).toMatchObject({ helperSkills: [], mainSkillGemLevel: null });
  });

  it("mentions the helper skills in its description", () => {
    const info = createTools(fakeDeps())
      .listTools()
      .find((t) => t.name === "get_build");
    expect(info?.description).toContain("helper skills");
  });
});

describe("get_build and the note about the data", () => {
  const NOTE = "Invented note: the skill gems are from the old game version.";
  it("answers the note when the app carries one, and nothing when it does not", async () => {
    const withNote = await call(fakeDeps({ dataNote: NOTE }));
    expect(withNote.ok && (withNote.result as { dataNote?: string }).dataNote).toBe(NOTE);
    const without = await call(fakeDeps());
    expect(without.ok && "dataNote" in (without.result as object)).toBe(false);
  });
});

describe("get_build and which engine calculated it", () => {
  it("answers the app version and the engine id when known, and leaves them out otherwise", async () => {
    const known = await call(fakeDeps({ appVersion: "1.2.3", engineId: () => "0123456789abcdef" }));
    expect(known.ok && known.result).toMatchObject({ appVersion: "1.2.3", engineId: "0123456789abcdef" });
    const early = await call(fakeDeps({ appVersion: "1.2.3", engineId: () => null }));
    expect(early.ok && (early.result as object)).not.toHaveProperty("engineId");
  });
});

describe("get_build and the unique items it wears", () => {
  it("has no `wears` for a build that wears none, and names the items as get_uniques does for one that does", async () => {
    const none = await call(fakeDeps());
    expect(none.ok && (none.result as object)).not.toHaveProperty("wears");
    const uniques = fakeUniques();
    uniques.worn.push({
      slot: "Helmet",
      name: "Item A, Test Base",
      base: "Test Base",
      levelRequirement: 20,
      worn: true,
      notCalculated: ["An invented line."],
      grantsSkill: null,
    });
    const wearing = await call(fakeDeps({ uniques: uniques.handle }));
    expect(wearing.ok && (wearing.result as { wears: unknown }).wears).toEqual([
      {
        slot: "Helmet",
        name: "Item A, Test Base",
        base: "Test Base",
        levelRequirement: 20,
        worn: true,
        notCalculated: ["An invented line."],
        grantsSkill: null,
      },
    ]);
  });
});

describe("get_build while the engine calculates again", () => {
  it("does not hand out the old numbers next to the new tree", async () => {
    const answer = await call(fakeDeps({ buildSettled: async () => false }));
    expect(answer.ok).toBe(false);
    expect(!answer.ok && answer.error).toContain("calculated again");
    expect((await call(fakeDeps({ buildSettled: async () => true }))).ok).toBe(true);
  });
});
