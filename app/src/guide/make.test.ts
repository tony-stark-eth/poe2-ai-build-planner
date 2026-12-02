import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import type { Outcome } from "../engine/pool";
import type { CheckpointInfo, CheckpointRequest, SkillInfo } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import { StandInCache } from "../engine/stand-in-cache";
import { FakeEvaluator, type FakeModel, indexOf } from "../optimizer/fake";
import type { Candidate, Evaluator } from "../optimizer/types";
import { allocateNodes, type BuildState, createBuild, setAscendancy } from "../tree/build";
import { buildGraph } from "../tree/model";
import { guideBlocks } from "./blocks";
import { answer, stats } from "./fixtures";
import {
  type GuideDeps,
  type GuideOptions,
  type GuideOutcome,
  makeGuide,
  passOf,
  type StandInDeps,
} from "./make";
import { guideText } from "./text";

// Invented tree: class start 1, arm X 201-203, arm Y 301 (attribute) and 302, ascendancy 900 with 901 and 902.
const graph = buildGraph(
  makeTree({
    classes: [{ name: "Class", ascendancies: [{ id: "asc", name: "Asc" }] }],
    nodes: [
      { id: 1, start: [0], name: "START" },
      { id: 201 },
      { id: 202 },
      { id: 203, kind: "notable" },
      { id: 301, attribute: true },
      { id: 302 },
      { id: 900, asc: "asc", ascStart: true },
      { id: 901, asc: "asc" },
      { id: 902, asc: "asc" },
    ],
    edges: [
      [1, 201],
      [201, 202],
      [202, 203],
      [1, 301],
      [301, 302],
      [1, 900],
      [900, 901],
      [901, 902],
    ],
  }),
);
const ix = (id: number) => indexOf(graph, id);
const base: BuildState = allocateNodes(
  graph,
  setAscendancy(graph, createBuild(0, 20), 0),
  [201, 202, 203, 301, 302, 901, 902].map(ix),
);
const full: BuildState = { ...base, attributes: new Map([[ix(301), "strength" as const]]) };
const model: FakeModel = { damage: { 203: 30, 302: 9, 301: 1, 902: 50 } };

const rulesText = JSON.stringify({
  gameVersion: { latestTreeVersion: "0_0", liveTargetVersion: "7.7.7" },
  levels: { maxLevel: 20, passivePointsPerLevel: 2 },
  questRewards: { entries: [] },
});
const pin = { commit: "pob0000", upstream: { commit: "up00000" } };

function makeDeps(over: Partial<GuideDeps> = {}) {
  const calls = { checkpoints: 0, skillRules: 0 };
  const deps: GuideDeps = {
    graph,
    state: full,
    build: {
      className: "Class",
      ascendancyName: "Asc",
      level: 20,
      skill: { id: "skill.z", name: "Skill Z" },
      gearTier: "typical",
      exclude: ["sup.q"],
      goal: "Damage",
    },
    goal: { kind: "damage" },
    pin,
    appVersion: "0.0.0-test",
    engineId: "eeee0000ffff1111",
    notOrdered: [],
    evaluator: new FakeEvaluator(graph, full, model),
    verify: async () => null,
    rules: async () => rulesText,
    skillRules: async () => {
      calls.skillRules++;
      return JSON.stringify({ levels: [{ gemLevel: 1, characterLevel: 4 }] });
    },
    checkpoints: async (list): Promise<Outcome<CheckpointInfo[]>> => {
      calls.checkpoints++;
      return {
        status: "ok",
        value: list.map((r: CheckpointRequest) =>
          answer({
            level: r.level,
            resistancePenalty: r.resistancePenalty ?? -60,
            stats: stats(),
            supports: [{ id: "sup.a", name: "Support A", tier: 1 }],
            counted: {
              used: r.tree.nodes.filter((id) => id < 900).length,
              ascendancyUsed: r.tree.nodes.filter((id) => id >= 900).length,
              weaponSet1: 0,
              weaponSet2: 0,
              extra: 0,
              max: 99,
            },
          }),
        ),
      };
    },
    ...over,
  };
  return { deps, calls };
}

const okOf = (r: GuideOutcome) => {
  if (r.status !== "ok") throw new Error(`not ok: ${r.status}`);
  return r;
};

describe("makeGuide", () => {
  it("makes a guide whose sections match the checkpoints and ends at the full tree", async () => {
    const { deps, calls } = makeDeps();
    const r = okOf(await makeGuide(deps));
    expect(r.guide.sections.map((s) => s.level)).toEqual([10, 20]);
    expect(r.guide.header.gameVersion).toBe("7.7.7");
    expect(r.guide.header.pobCommit).toBe("pob0000");
    expect(r.guide.header.upstreamCommit).toBe("up00000");
    const last = r.guide.sections.at(-1);
    // no campaign facts: the rules give no ascendancy points, so the two of the build are named; no count note.
    // Five of 38 passive points: the invented tree is short.
    expect(last?.notes).toEqual([
      "The build spends 5 of the 38 passive points the rules give at level 20.",
      "The build has 2 ascendancy points more than the rules give at level 20.",
    ]);
    const ids = r.guide.sections.flatMap((s) => [...s.passiveNodes, ...s.ascendancyNodes]).map((n) => n.id);
    expect(ids.sort((a, b) => a - b)).toEqual([201, 202, 203, 301, 302, 901, 902]);
    expect(r.guide.sections.flatMap((s) => s.passiveNodes).find((n) => n.id === 301)?.attribute).toBe(
      "strength",
    );
    expect(r.order.evaluations).toBeGreaterThan(0);
    expect(calls.checkpoints).toBe(1);
    expect(r.guide.sections[0]?.answer?.skillUsable).toBe(true);
    // what a character has at every level from 1 to the build's level, from the same rules as the checkpoints
    const table = r.guide.pointsByLevel ?? [];
    expect(table).toHaveLength(20);
    expect(table[0]?.passive).toBe(0);
    expect(table[19]?.passive).toBe(38);
    expect(table.map((p) => p.passive)).toEqual([...table.map((p) => p.passive)].sort((a, b) => a - b));
  });

  it("gives the same text twice", async () => {
    const a = okOf(await makeGuide(makeDeps().deps));
    const b = okOf(await makeGuide(makeDeps().deps));
    expect(guideText(b.guide)).toBe(guideText(a.guide));
    expect(b.guide.header.inputId).toBe(a.guide.header.inputId);
  });

  it("names nodes the order does not place in the last section's tree and in the list", async () => {
    const { deps } = makeDeps({ notOrdered: [777] });
    const r = okOf(await makeGuide(deps));
    expect(r.guide.notOrdered).toEqual([{ id: 777, name: "Unknown node", kind: "small" }]);
  });

  it("makes an order-only guide for a build without gear tier and never asks for checkpoints", async () => {
    const { deps, calls } = makeDeps();
    const r = okOf(await makeGuide({ ...deps, build: { ...deps.build, gearTier: null } }));
    expect(calls.checkpoints).toBe(0);
    expect(r.guide.sections.every((s) => s.answer === null)).toBe(true);
  });

  it("orders the passive points forward for a made build and backward for a build with its own items", async () => {
    const run = async (gearTier: "typical" | null) => {
      const seen: Candidate[] = [];
      const inner = new FakeEvaluator(graph, full, model);
      const evaluator: Evaluator = {
        evaluate: (c, s) => {
          seen.push(...c);
          return inner.evaluate(c, s);
        },
      };
      const { deps } = makeDeps({ evaluator });
      okOf(await makeGuide({ ...deps, build: { ...deps.build, gearTier } }));
      return seen;
    };
    const passive = [...full.allocated].filter((i) => (graph.nodes[i]?.ascendancy ?? -1) < 0).length;
    // forward starts by asking for the class start alone (every passive node removed); backward takes one leaf back
    expect((await run("typical"))[1]?.remove.length).toBe(passive);
    expect((await run(null))[1]?.remove.length).toBe(1);
    expect(passOf({ gearTier: "typical" })).toBe("forward");
    expect(passOf({ gearTier: null })).toBe("backward");
  });

  it("answers aborted when the signal fires during the order", async () => {
    const controller = new AbortController();
    const evaluator = new FakeEvaluator(graph, full, model, (call) => {
      if (call >= 2) controller.abort();
    });
    const { deps, calls } = makeDeps({ evaluator });
    expect(await makeGuide(deps, { signal: controller.signal })).toEqual({ status: "aborted" });
    expect(calls.checkpoints).toBe(0);
  });

  it("answers aborted when the signal fires during the checkpoints", async () => {
    const controller = new AbortController();
    const { deps } = makeDeps({
      checkpoints: async (list) => {
        controller.abort();
        return { status: "ok", value: [answer()].slice(0, Math.min(1, list.length)) };
      },
    });
    expect(await makeGuide(deps, { signal: controller.signal })).toEqual({ status: "aborted" });
  });

  it("passes superseded on", async () => {
    const { deps } = makeDeps({ checkpoints: async () => ({ status: "superseded" }) });
    expect(await makeGuide(deps)).toEqual({ status: "superseded" });
  });

  it("fails with a message when the engine answers too few checkpoints, or the rules are broken", async () => {
    const few = makeDeps({ checkpoints: async () => ({ status: "ok", value: [] }) });
    expect((await makeGuide(few.deps)).status).toBe("failed");
    const broken = makeDeps({ rules: async () => "not json" });
    const r = await makeGuide(broken.deps);
    expect(r.status).toBe("failed");
  });

  it("reports both phases", async () => {
    const seen: Array<{ phase: string; done: number; total: number }> = [];
    const options: GuideOptions = { onProgress: (p) => seen.push(p) };
    okOf(await makeGuide(makeDeps().deps, options));
    expect(seen.some((p) => p.phase === "order")).toBe(true);
    // the fake checkpoints do not report; the pool does. The order's last report is complete.
    const order = seen.filter((p) => p.phase === "order");
    expect(order.at(-1)?.done).toBe(order.at(-1)?.total);
  });

  it("asks every checkpoint with the left-out helper list and reads role and description of the last helpers and the main skill", async () => {
    const seen: CheckpointRequest[] = [];
    const asked: string[] = [];
    const { deps } = makeDeps({
      checkpoints: async (list): Promise<Outcome<CheckpointInfo[]>> => {
        seen.push(...list);
        return {
          status: "ok",
          value: list.map((r: CheckpointRequest) => ({
            ...answer({ level: r.level, resistancePenalty: r.resistancePenalty ?? -60 }),
            companions: [{ id: "h.one", name: "One", role: "buff", gemLevel: 1, spirit: 30, gain: 0.1 }],
          })),
        };
      },
      skillRules: async (id) => {
        asked.push(id);
        return JSON.stringify({
          levels: [{ gemLevel: 1, characterLevel: 4 }],
          role: id === "skill.z" ? "minion" : "buff",
          description: id === "h.one" ? "Invented text." : null,
        });
      },
    });
    deps.build = { ...deps.build, companions: { exclude: ["h.b", "h.a"] } };
    const r = okOf(await makeGuide(deps));
    expect(seen.length).toBeGreaterThan(0);
    for (const q of seen) expect(q.companions).toEqual({ exclude: ["h.a", "h.b"] });
    expect(asked).toContain("h.one");
    expect(r.guide.howToPlay?.map((x) => x.name)).toEqual(["One", "Skill Z"]);
    expect(r.guide.howToPlay?.[0]?.description).toBe("Invented text.");
    expect(r.guide.assumptions).toContain("The damage figure is for one minion.");
    expect(r.guide.header.inputId).not.toBe(okOf(await makeGuide(makeDeps().deps)).guide.header.inputId);
  });

  describe("with a stand-in skill", () => {
    const info = (id: string, over: Partial<SkillInfo> = {}): SkillInfo => ({
      id,
      name: id,
      gemType: "Spell",
      tags: [],
      weaponTypes: [],
      minLevel: 0,
      attribute: "int",
      attributes: ["int"],
      ...over,
    });
    const row = (id: string, figure: number): RankRow => ({
      id,
      name: id,
      gemType: "Spell",
      role: "damage",
      figure,
      damageKind: "hit",
      minionLimit: null,
      castTime: 1,
      reach: ["area"],
      needs: [],
      description: null,
      allMinions: null,
      ehp: null,
      weapon: null,
    });
    // the main skill can be used from level 15; the checkpoints are 10 and 20
    const standIn = (
      mainFrom = 15,
    ): { deps: StandInDeps; measured: Array<{ level: number; ids: string[] }> } => {
      const measured: Array<{ level: number; ids: string[] }> = [];
      return {
        measured,
        deps: {
          skills: async () => [info("skill.z", { minLevel: mainFrom }), info("a"), info("b")],
          measure: async (level, ids) => {
            measured.push({ level, ids: [...ids] });
            return ids.map((id) => row(id, id === "b" ? 20 : 10));
          },
          facts: async () => null,
        },
      };
    };
    const lateRules = async () => JSON.stringify({ levels: [{ gemLevel: 1, characterLevel: 15 }] });

    it("asks the steps before the main skill with the stand-in and the others as before", async () => {
      const seen: CheckpointRequest[] = [];
      const stand = standIn();
      const { deps } = makeDeps({
        skillRules: lateRules,
        standIn: stand.deps,
        checkpoints: async (list) => {
          seen.push(...list);
          return { status: "ok", value: list.map((r) => answer({ level: r.level, resistancePenalty: -60 })) };
        },
      });
      const r = okOf(await makeGuide(deps));
      // the end of the stand-in's span (level 14) is a step of its own
      expect(seen.map((q) => q.skill)).toEqual(["b", "b", undefined]);
      expect(stand.measured).toEqual([{ level: 1, ids: ["a", "b"] }]);
      expect(r.guide.sections.map((s) => s.standIn?.id ?? null)).toEqual(["b", "b", null]);
      expect(r.guide.sections.map((s) => s.label)).toEqual(["Level 10", "Levels 11 to 14: b", "Level 20"]);
      expect(r.guide.sections[2]?.mainFromHere).toBe(true);
      expect(r.guide.skillsWhileLeveling).toEqual([
        { from: 1, to: 14, id: "b", name: "b" },
        { from: 15, to: 20, id: "skill.z", name: "Skill Z" },
      ]);
      // the header still is the last step: its request is the one of a guide without a stand-in
      const plain = makeDeps({ skillRules: lateRules });
      const plainSeen: CheckpointRequest[] = [];
      plain.deps.checkpoints = async (list) => {
        plainSeen.push(...list);
        return { status: "ok", value: list.map((q) => answer({ level: q.level, resistancePenalty: -60 })) };
      };
      okOf(await makeGuide(plain.deps));
      expect(seen.at(-1)).toEqual(plainSeen.at(-1));
    });

    it("reports a phase of its own and gives the same text twice", async () => {
      const seen: Array<{ phase: string; done: number; total: number; level?: number }> = [];
      const make = async () =>
        okOf(
          await makeGuide(makeDeps({ skillRules: lateRules, standIn: standIn().deps }).deps, {
            onProgress: (p) => seen.push(p),
          }),
        );
      const a = await make();
      const b = await make();
      expect(guideText(b.guide)).toBe(guideText(a.guide));
      const phases = seen.filter((p) => p.phase === "stand-in");
      expect(phases[0]).toEqual({ phase: "stand-in", done: 0, total: 2 });
      // every later report names the level whose skills are being tried
      expect(phases.at(-1)).toMatchObject({ phase: "stand-in", done: 2, total: 2 });
      expect(typeof phases.at(-1)?.level).toBe("number");
    });

    it("makes no stand-in when the main skill is usable from the first step, without gear or without the deps", async () => {
      const usable = standIn(0);
      const early = makeDeps({ standIn: usable.deps });
      expect(okOf(await makeGuide(early.deps)).guide.skillsWhileLeveling).toBeUndefined();
      const imported = makeDeps({ skillRules: lateRules, standIn: usable.deps });
      imported.deps.build = { ...imported.deps.build, gearTier: null };
      expect(okOf(await makeGuide(imported.deps)).guide.skillsWhileLeveling).toBeUndefined();
      expect(
        okOf(await makeGuide(makeDeps({ skillRules: lateRules }).deps)).guide.skillsWhileLeveling,
      ).toBeUndefined();
      expect(usable.measured).toEqual([]);
    });

    it("lists the skills while leveling and gives the span before the first step a step of its own", async () => {
      const seen: CheckpointRequest[] = [];
      const stand = standIn(5);
      const { deps } = makeDeps({
        skillRules: lateRules,
        standIn: stand.deps,
        checkpoints: async (list) => {
          seen.push(...list);
          return { status: "ok", value: list.map((r) => answer({ level: r.level, resistancePenalty: -60 })) };
        },
      });
      const r = okOf(await makeGuide(deps));
      expect(stand.measured).toEqual([{ level: 1, ids: ["a", "b"] }]);
      expect(r.guide.skillsWhileLeveling).toEqual([
        { from: 1, to: 4, id: "b", name: "b" },
        { from: 5, to: 20, id: "skill.z", name: "Skill Z" },
      ]);
      expect(seen.map((q) => q.skill)).toEqual(["b", undefined, undefined]);
      expect(r.guide.sections.map((x) => x.label)).toEqual(["Levels 1 to 4: b", "Level 10", "Level 20"]);
      expect(r.guide.sections.map((x) => x.standIn?.id ?? null)).toEqual(["b", null, null]);
      expect(r.guide.sections.map((x) => x.mainFromHere)).toEqual([false, true, false]);
      expect(guideText(r.guide)).toContain("Levels 1 to 4: b");
      expect(guideText(r.guide)).toContain("## Levels 1 to 4: b");
    });

    it("gives the same guide with a cold and a warm stand-in cache, and measures nothing the second time", async () => {
      const cache = new StandInCache(() => null);
      const key = { commit: "c", engineId: "e", rulesId: "r", className: "Class", tier: "typical" };
      const make = async () => {
        const stand = standIn();
        const kept: StandInDeps = {
          ...stand.deps,
          measure: (level, ids, options) =>
            cache.measure(key, level, ids, options, (missing, o) => stand.deps.measure(level, missing, o)),
        };
        const { deps } = makeDeps({ skillRules: lateRules, standIn: kept });
        return { r: okOf(await makeGuide(deps)), measured: stand.measured };
      };
      const cold = await make();
      const warm = await make();
      expect(cold.measured).toEqual([{ level: 1, ids: ["a", "b"] }]);
      expect(warm.measured).toEqual([]);
      expect(warm.r.guide).toEqual(cold.r.guide);
      expect(guideText(warm.r.guide)).toBe(guideText(cold.r.guide));
    });

    it("answers aborted when the signal fires during the measures", async () => {
      const controller = new AbortController();
      const stand = standIn();
      const measure = stand.deps.measure;
      stand.deps.measure = async (level, ids, options) => {
        controller.abort();
        return measure(level, ids, options);
      };
      const { deps, calls } = makeDeps({ skillRules: lateRules, standIn: stand.deps });
      expect(await makeGuide(deps, { signal: controller.signal })).toEqual({ status: "aborted" });
      expect(calls.checkpoints).toBe(0);
    });
  });

  describe("with Support Gems for the first levels", () => {
    const info = (id: string, minLevel: number): SkillInfo => ({
      id,
      name: id.toUpperCase(),
      gemType: "Spell",
      tags: [],
      weaponTypes: [],
      minLevel,
      attribute: "int",
      attributes: ["int"],
    });
    const row = (id: string, figure: number): RankRow => ({
      id,
      name: id.toUpperCase(),
      gemType: "Spell",
      role: "damage",
      figure,
      damageKind: "hit",
      minionLimit: null,
      castTime: 1,
      reach: ["area"],
      needs: [],
      description: null,
      allMinions: null,
      ehp: null,
      weapon: null,
    });
    const lateRules = async () => JSON.stringify({ levels: [{ gemLevel: 1, characterLevel: 15 }] });
    /** A: usable from 1, C: from 8 and three times as strong, the main skill from `mainFrom`. Checkpoints are 10 and 20. */
    const standIn = (mainFrom = 15, only: string[] = ["a", "c"]) => {
      const asked: Array<{ level: number; id: string }> = [];
      const deps: StandInDeps = {
        skills: async () => [info("skill.z", mainFrom), ...only.map((id) => info(id, id === "a" ? 0 : 8))],
        measure: async (_level, ids) => ids.map((id) => row(id, id === "c" ? 30 : 10)),
        facts: async () => null,
        supports: async (level, id) => {
          asked.push({ level, id });
          return [
            { name: `Gem of ${id}`, tier: level },
            { name: "Second Gem", tier: 1 },
          ];
        },
      };
      return { deps, asked };
    };
    /** A guide of a build of level 5: the span C (8 to 14) lies above its last step, so it is the one that is calculated. */
    const short = (stand: ReturnType<typeof standIn>) => {
      const made = makeDeps({ skillRules: lateRules, standIn: stand.deps });
      made.deps.build = { ...made.deps.build, level: 5 };
      return made;
    };
    /** The block "Skills while leveling" without its heading and its first sentence. */
    const lines = (guide: ReturnType<typeof okOf>["guide"]) => {
      const texts = guideBlocks(guide).map((b) => b.text);
      const from = texts.indexOf("Skills while leveling") + 2;
      const to = texts.findIndex((t, i) => i >= from && t.startsWith("From level"));
      const closing = texts[to + 1]?.startsWith("The Support Gems are chosen") ? [texts[to + 1]] : [];
      return [...texts.slice(from, to), ...closing];
    };

    it("takes the Support Gems of every span from its last step and calculates none", async () => {
      const stand = standIn();
      const { guide } = okOf(await makeGuide(makeDeps({ skillRules: lateRules, standIn: stand.deps }).deps));
      // A runs 1 to 7 and C runs 8 to 14: each has a step at its last level (7 and 14), C one at level 10 too
      expect(guide.sections.map((s) => s.label)).toEqual([
        "Levels 1 to 7: A",
        "Level 10",
        "Levels 11 to 14: C",
        "Level 20",
      ]);
      expect(stand.asked).toEqual([]);
      expect(guide.skillsWhileLeveling?.slice(0, 2)).toEqual([
        {
          from: 1,
          to: 7,
          id: "a",
          name: "A",
          supports: [{ name: "Support A", tier: 1 }],
          supportSockets: null,
        },
        {
          from: 8,
          to: 14,
          id: "c",
          name: "C",
          supports: [{ name: "Support A", tier: 1 }],
          supportSockets: null,
        },
      ]);
      expect(guide.skillsWhileLeveling?.[2]).toEqual({ from: 15, to: 20, id: "skill.z", name: "Skill Z" });
    });

    it("writes the Support Gems per span in plain words and one closing sentence", async () => {
      const { guide } = okOf(
        await makeGuide(makeDeps({ skillRules: lateRules, standIn: standIn().deps }).deps),
      );
      expect(lines(guide)).toEqual([
        "Levels 1 to 7: A. Support Gems: Support A",
        "Levels 8 to 14: C. Support Gems: Support A",
        "The Support Gems are chosen by calculation for the last level of each stretch of levels, and a change of skill means new Support Gems.",
      ]);
    });

    it("calculates a span above the build's last step once at its last level", async () => {
      const stand = standIn();
      const { guide } = okOf(await makeGuide(short(stand).deps));
      expect(stand.asked).toEqual([{ level: 14, id: "c" }]);
      expect(guide.skillsWhileLeveling?.[1]?.supports).toEqual([
        { name: "Gem of c", tier: 14 },
        { name: "Second Gem", tier: 1 },
      ]);
    });

    it("calculates nothing when every span holds a step", async () => {
      // A alone, the main skill from 12: A runs 1 to 11 and holds the step at level 10
      const stand = standIn(12, ["a"]);
      const { guide } = okOf(await makeGuide(makeDeps({ skillRules: lateRules, standIn: stand.deps }).deps));
      expect(stand.asked).toEqual([]);
      expect(guide.skillsWhileLeveling?.[0]?.supports).toEqual([{ name: "Support A", tier: 1 }]);
    });

    it("says no Support Gem yet when the engine assumes no socket, and does not calculate", async () => {
      const stand = standIn();
      const deps = short(stand).deps;
      deps.rules = async () =>
        JSON.stringify({
          ...JSON.parse(rulesText),
          assumptions: { supportSockets: [{ fromLevel: 1, toLevel: 20, value: 0 }] },
        });
      const { guide } = okOf(await makeGuide(deps));
      expect(stand.asked).toEqual([]);
      expect(guide.skillsWhileLeveling?.[1]).toMatchObject({ supports: [], supportSockets: 0 });
      expect(lines(guide)[1]).toBe("Levels 8 to 14: C. No Support Gem yet.");
    });

    it("says no Support Gem yet when the engine chooses none", async () => {
      const stand = standIn();
      stand.deps.supports = async () => [];
      const { guide } = okOf(await makeGuide(short(stand).deps));
      expect(lines(guide)[1]).toBe("Levels 8 to 14: C. No Support Gem yet.");
    });

    it("names no Support Gems for a span the engine cannot make a build for", async () => {
      const stand = standIn();
      stand.deps.supports = async () => null;
      const { guide } = okOf(await makeGuide(short(stand).deps));
      expect(guide.skillsWhileLeveling?.[1]).toEqual({ from: 8, to: 14, id: "c", name: "C" });
      expect(lines(guide)[1]).toBe("Levels 8 to 14: C");
    });

    it("reports the calculations after the measures, in the same phase, and gives the same guide twice", async () => {
      const make = async () => {
        const seen: Array<{ phase: string; done: number; total: number }> = [];
        const r = okOf(
          await makeGuide(short(standIn()).deps, {
            onProgress: (p) => seen.push(p),
          }),
        );
        return { r, phases: seen.filter((p) => p.phase === "stand-in") };
      };
      const a = await make();
      const b = await make();
      expect(JSON.stringify(b.r.guide)).toBe(JSON.stringify(a.r.guide));
      // three measured builds (A alone, then C with A), then one calculation, at level 14
      expect(a.phases.at(-2)).toEqual({ phase: "stand-in", done: 3, total: 4 });
      expect(a.phases.at(-1)).toEqual({ phase: "stand-in", done: 4, total: 4, level: 14 });
      expect(a.phases.every((p) => p.done <= p.total)).toBe(true);
    });

    it("answers aborted when the signal fires during a calculation", async () => {
      const controller = new AbortController();
      const stand = standIn();
      const supports = stand.deps.supports as NonNullable<StandInDeps["supports"]>;
      stand.deps.supports = async (level, id, options) => {
        controller.abort();
        return supports(level, id, options);
      };
      const { deps, calls } = short(stand);
      expect(await makeGuide(deps, { signal: controller.signal })).toEqual({ status: "aborted" });
      expect(calls.checkpoints).toBe(0);
    });

    it("leaves a guide whose main skill is usable from level 1, and an imported build, as they were", async () => {
      const plain = JSON.stringify(okOf(await makeGuide(makeDeps().deps)).guide);
      const usable = standIn(0);
      const early = makeDeps({ standIn: usable.deps });
      expect(JSON.stringify(okOf(await makeGuide(early.deps)).guide)).toBe(plain);
      expect(usable.asked).toEqual([]);
      const importedPlain = makeDeps({ skillRules: lateRules });
      importedPlain.deps.build = { ...importedPlain.deps.build, gearTier: null };
      const stand = standIn();
      const imported = makeDeps({ skillRules: lateRules, standIn: stand.deps });
      imported.deps.build = { ...imported.deps.build, gearTier: null };
      expect(JSON.stringify(okOf(await makeGuide(imported.deps)).guide)).toBe(
        JSON.stringify(okOf(await makeGuide(importedPlain.deps)).guide),
      );
      expect(stand.asked).toEqual([]);
    });

    it("leaves the guide of a stand-in without the calculation as it was", async () => {
      const stand = standIn();
      delete stand.deps.supports;
      const { guide } = okOf(await makeGuide(makeDeps({ skillRules: lateRules, standIn: stand.deps }).deps));
      expect(guide.skillsWhileLeveling?.[0]).toEqual({ from: 1, to: 7, id: "a", name: "A" });
      expect(lines(guide)).toEqual(["Levels 1 to 7: A", "Levels 8 to 14: C"]);
    });
  });
});
