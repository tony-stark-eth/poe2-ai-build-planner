import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import type { SkillInfo } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import { OPTIMISE_BUDGET, type RunBudget } from "../optimizer/budget";
import { PRESELECT_BUDGET } from "./rule";
import {
  type BestDeps,
  type BestProgress,
  type BestResult,
  type BuildNumbers,
  bestKey,
  buildNameOf,
  kvBestStore,
  runBest,
} from "./run";

// Invented skills, numbers and ascendancies; nothing here is game data.
const rankRow = (name: string, figure: number, extra: Partial<RankRow> = {}): RankRow => ({
  id: name,
  name,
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
  ehp: 1000,
  weapon: null,
  ...extra,
});

const info = (name: string): SkillInfo => ({
  id: name,
  name,
  gemType: "Spell",
  tags: [],
  weaponTypes: [],
  minLevel: 1,
  attribute: "int",
  attributes: ["int"],
});

interface Script {
  rows: RankRow[];
  ascendancies: string[];
  /** Figure and EHP of a short fill by skill; of a full build by "skill|ascendancy". */
  pre: Record<string, BuildNumbers>;
  full: Record<string, BuildNumbers>;
  failMake?: Set<string>;
  /** Abort the run when this many builds were made. */
  abortAfterMakes?: number;
}

const n = (figure: number, ehp: number): BuildNumbers => ({
  figure,
  damageKind: "hit",
  ehp,
  totalDps: figure,
});

function fakeDeps(script: Script, controller: AbortController) {
  const log = {
    makes: [] as string[],
    budgets: [] as RunBudget[],
    rounds: [] as boolean[],
    ranks: 0,
    ends: [] as ({ name: string; skill: string } | null)[],
    places: [] as (string | null)[],
    begins: 0,
    aborts: 0,
  };
  let current = "";
  let mode: "pre" | "full" = "pre";
  const deps: BestDeps = {
    mains: () => new Set(["int"]),
    ascendancies: () => script.ascendancies,
    skills: async () => ({ ok: true, value: script.rows.map((r) => info(r.name)) }),
    rank: async (_request, onProgress) => {
      log.ranks++;
      onProgress(1, 2);
      return { ok: true, value: script.rows };
    },
    facts: async () => null,
    identity: async () => ({ rulesId: "r1", commit: "c1", appVersion: "0.0.1", factsId: null }),
    make: async (args) => {
      log.makes.push(`${args.skillId}|${args.ascendancy ?? ""}`);
      current = `${args.skillId}|${args.ascendancy ?? ""}`;
      if (script.failMake?.has(args.skillId)) return { ok: false, error: "cannot make" };
      if (script.abortAfterMakes && log.makes.length >= script.abortAfterMakes) controller.abort();
      return { ok: true, value: null };
    },
    optimise: async (budget, options) => {
      log.budgets.push(budget);
      log.rounds.push(options?.rounds ?? true);
      mode = budget === OPTIMISE_BUDGET ? "full" : "pre";
      const skill = current.split("|")[0] as string;
      const value = mode === "pre" ? script.pre[skill] : script.full[current];
      return value ? { ok: true, value } : { ok: false, error: "no numbers" };
    },
    apply: async () => {
      const value = script.full[current];
      return value ? { ok: true, value } : { ok: false, error: "no numbers" };
    },
    snapshot: async () => ({
      snapshot: { tree: { built: current }, engine: { code: `code-${current}` } },
      code: `code-${current}`,
    }),
    abortWork: () => {
      log.aborts++;
    },
    begin: async () => {
      log.begins++;
    },
    end: async (winner) => {
      log.ends.push(winner && { name: winner.name, skill: winner.skill });
      return winner ? "b7" : null;
    },
    place: async (entryId) => {
      log.places.push(entryId);
      return entryId ?? "b8";
    },
    now: () => 0,
  };
  return { deps, log };
}

const rows = [
  rankRow("S1", 900),
  rankRow("S2", 800),
  rankRow("S3", 700),
  rankRow("S4", 600),
  rankRow("S5", 500),
  rankRow("Hidden", 400, { needs: ["corpse"] }),
];

const baseScript = (): Script => ({
  rows,
  ascendancies: ["AscA", "AscB"],
  pre: { S1: n(1000, 5000), S2: n(2000, 5000), S3: n(1500, 5000), S4: n(900, 5000), S5: n(100, 5000) },
  full: {
    "S2|AscA": n(10000, 5000),
    "S2|AscB": n(12000, 3000), // best figure but under 75 % of the median EHP
    "S3|AscA": n(8000, 4000),
    "S3|AscB": n(9000, 4900),
    "S1|AscA": n(7000, 4800),
    "S1|AscB": n(6000, 4800),
  },
});

const request = { className: "Tester", gearTier: "typical" as const };

async function runOnce(
  script: Script,
  store = kvBestStore(createMemoryStore()),
  controller = new AbortController(),
) {
  const { deps, log } = fakeDeps(script, controller);
  const progress: BestProgress[] = [];
  const end = await runBest(deps, request, store, controller.signal, (p) => progress.push(p));
  return { end, log, progress, store, controller };
}

describe("runBest", () => {
  it("carries what a skill gains from into the rows, the candidates and the winner", async () => {
    const script = baseScript();
    script.rows = [rankRow("S1", 900, { needs: ["channel", "consumes charges"] }), ...rows.slice(1)];
    script.full = { ...script.full, "S1|AscA": n(20000, 5000) };
    const { end } = await runOnce(script);
    const result = (end as { result: BestResult }).result;
    expect(result.candidates[0]).toMatchObject({ name: "S1", gains: ["channel", "consumes charges"] });
    expect(result.candidates[1]?.gains).toEqual([]);
    expect(result.pre.find((p) => p.name === "S1")?.gains).toEqual(["channel", "consumes charges"]);
    expect(result.final.filter((f) => f.name === "S1").every((f) => f.gains?.length === 2)).toBe(true);
    expect(result.winner).toMatchObject({ name: "S1", gains: ["channel", "consumes charges"] });
  });

  it("ranks, tries the candidates with the small budget, compares the best three as every ascendancy and chooses", async () => {
    const { end, log, progress } = await runOnce(baseScript());
    expect(end.kind).toBe("done");
    const result = (end as { result: BestResult }).result;
    // S2 as AscB has the best figure but its EHP is under three quarters of the median (4800): S2 as AscA wins
    expect(result.winner).toMatchObject({ name: "S2", ascendancy: "AscA", figure: 10000, ehp: 5000 });
    expect(result.buildName).toBe("Best Tester: S2 (AscA)");
    expect(result.final).toHaveLength(6);
    expect(result.pre.map((p) => p.name)).toEqual(["S1", "S2", "S3", "S4", "S5"]);
    expect(result.setAside).toMatchObject([{ name: "Hidden", code: "preparation" }]);
    expect(log.ranks).toBe(1);
    // five short builds, then six full ones
    expect(log.makes).toEqual([
      "S1|AscA",
      "S2|AscA",
      "S3|AscA",
      "S4|AscA",
      "S5|AscA",
      "S2|AscA",
      "S2|AscB",
      "S3|AscA",
      "S3|AscB",
      "S1|AscA",
      "S1|AscB",
    ]);
    expect(log.budgets.slice(0, 5).every((b) => b === PRESELECT_BUDGET)).toBe(true);
    expect(log.budgets.slice(5).every((b) => b === OPTIMISE_BUDGET)).toBe(true);
    // only the final round of the rule searches in rounds
    expect(log.rounds.slice(0, 5).every((r) => !r)).toBe(true);
    expect(log.rounds.slice(5).every((r) => r)).toBe(true);
    expect(log.begins).toBe(1);
    expect(log.ends).toEqual([{ name: "Best Tester: S2 (AscA)", skill: "S2" }]);
    expect(result.entryId).toBe("b7");
    expect(result.pob).toEqual({ commit: "c1", rulesId: "r1", factsId: null });
    expect(result.key).toBe(bestKey("c1", "r1", "Tester", "typical"));
    expect(progress.some((p) => p.text === "Ranking skills")).toBe(true);
    expect(progress.some((p) => p.text === "Trying S3 (3 of 5)")).toBe(true);
    expect(progress.some((p) => p.text === "Comparing S3 as AscB (4 of 6)")).toBe(true);
    const last = progress[progress.length - 1] as BestProgress;
    expect(last.leader).not.toBeNull();
    expect(last.done).toBeLessThanOrEqual(last.total);
  });

  it("goes on from what a cancelled run finished and gives the same result", async () => {
    const script = baseScript();
    const store = kvBestStore(createMemoryStore());
    const first = await runOnce({ ...script, abortAfterMakes: 8 }, store);
    expect(first.end.kind).toBe("cancelled");
    expect(first.log.ends).toEqual([null]);
    expect(first.log.aborts).toBeGreaterThan(0);
    const second = await runOnce(script, store);
    expect(second.end.kind).toBe("done");
    // the five short builds are kept, and so are the two final builds finished before the stop; the eighth make was
    // stopped before its row was kept, so it is made again
    expect(second.log.makes).toEqual(["S3|AscA", "S3|AscB", "S1|AscA", "S1|AscB"]);
    const whole = await runOnce(script);
    expect((second.end as { result: BestResult }).result.winner).toEqual(
      (whole.end as { result: BestResult }).result.winner,
    );
    expect((second.end as { result: BestResult }).result.final).toEqual(
      (whole.end as { result: BestResult }).result.final,
    );
  });

  it("answers a finished run from what is kept, placing the saved build again", async () => {
    const script = baseScript();
    const store = kvBestStore(createMemoryStore());
    const first = await runOnce(script, store);
    const second = await runOnce(script, store);
    expect(second.log.makes).toEqual([]);
    expect(second.log.ranks).toBe(0);
    expect(second.log.begins).toBe(0);
    expect(second.log.places).toEqual(["b7"]);
    expect((second.end as { result: BestResult }).result.winner).toEqual(
      (first.end as { result: BestResult }).result.winner,
    );
  });

  it("keeps a failed candidate as a row with its error and does not send it on", async () => {
    const script = { ...baseScript(), failMake: new Set(["S2"]) };
    const { end } = await runOnce(script);
    const result = (end as { result: BestResult }).result;
    expect(result.pre.find((p) => p.name === "S2")?.error).toBe("cannot make");
    expect(result.final.map((f) => f.name)).not.toContain("S2");
    expect(result.final.map((f) => f.name)).toContain("S4");
    expect(result.winner?.name).not.toBe("S2");
  });

  it("fails with a sentence and puts back the open build when nothing could be built", async () => {
    const script = { ...baseScript(), failMake: new Set(["S1", "S2", "S3", "S4", "S5"]) };
    const { end, log } = await runOnce(script);
    expect(end).toMatchObject({ kind: "failed" });
    expect(log.ends).toEqual([null]);
  });

  it("fails before touching any build when no candidate is left", async () => {
    const { end, log } = await runOnce({ ...baseScript(), rows: [rankRow("X", 10, { needs: ["corpse"] })] });
    expect(end).toMatchObject({ kind: "failed" });
    expect(log.begins).toBe(0);
    expect(log.makes).toEqual([]);
  });

  it("builds a class without ascendancies with none", async () => {
    const script = { ...baseScript(), ascendancies: [] as string[] };
    script.full = { "S2|": n(5, 5), "S3|": n(4, 5), "S1|": n(3, 5) };
    const { end, log } = await runOnce(script);
    const result = (end as { result: BestResult }).result;
    expect(result.winner).toMatchObject({ name: "S2", ascendancy: "" });
    expect(result.buildName).toBe("Best Tester: S2");
    expect(log.makes.slice(5)).toEqual(["S2|", "S3|", "S1|"]);
  });

  it("scales the figure of a minion skill by the ratio of all minions to one", async () => {
    const script = baseScript();
    script.rows = [
      rankRow("S1", 100, {
        damageKind: "per minion",
        role: "minion",
        minionLimit: 4,
        allMinions: 400,
        reach: [],
      }),
      rankRow("S2", 300),
    ];
    script.pre = { S1: n(50, 5000), S2: n(100, 5000) };
    script.full = {
      "S1|AscA": n(60, 5000),
      "S1|AscB": n(70, 5000),
      "S2|AscA": n(200, 5000),
      "S2|AscB": n(150, 5000),
    };
    const { end } = await runOnce(script);
    const result = (end as { result: BestResult }).result;
    // S1 as AscB: 70 per minion times the ratio 4 is 280, more than S2's 200
    expect(result.pre[0]).toMatchObject({ name: "S1", figure: 50, compare: 200 });
    expect(result.winner).toMatchObject({ name: "S1", ascendancy: "AscB", figure: 70, compare: 280 });
  });
});

describe("names", () => {
  it("makes the build name from class, skill and ascendancy within 60 characters", () => {
    expect(buildNameOf("Witch", "Hexblast", "Infernalist")).toBe("Best Witch: Hexblast (Infernalist)");
    expect(buildNameOf("Witch", "Hexblast", "")).toBe("Best Witch: Hexblast");
    expect(buildNameOf("Witch", "x".repeat(80), "Infernalist").length).toBeLessThanOrEqual(60);
  });
});
