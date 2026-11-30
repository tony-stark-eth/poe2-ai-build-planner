import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import type { Outcome } from "../engine/pool";
import type { CheckpointInfo, CheckpointRequest } from "../engine/protocol";
import { FakeEvaluator, type FakeModel, indexOf } from "../optimizer/fake";
import { allocateNodes, type BuildState, createBuild, setAscendancy } from "../tree/build";
import { buildGraph } from "../tree/model";
import { answer, stats } from "./fixtures";
import { type GuideDeps, type GuideOptions, type GuideOutcome, makeGuide } from "./make";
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
});
