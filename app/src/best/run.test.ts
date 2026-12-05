import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import type { SkillInfo } from "../engine/protocol";
import type { RankRow } from "../engine/rank-session";
import { OPTIMISE_BUDGET, type RunBudget } from "../optimizer/budget";
import { CLOCK_STOP_SENTENCE, NO_UNIQUE_BETTER, PRESELECT_BUDGET, RULE_BUDGET, RULE_SAFETY_MS } from "./rule";
import {
  type BestDeps,
  type BestProgress,
  type BestResult,
  type BuildNumbers,
  bestKey,
  buildNameOf,
  kvBestStore,
  runBest,
  runUniquesStage,
} from "./run";
import { createBestSession } from "./session";
import type { UniqueDeps, UniqueItem, UniqueRowInfo } from "./uniques";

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
  /** The search of this kind ends by its safety clock (`stoppedEarly`). */
  clock?: "pre" | "full";
  /** No skill facts are stored for the game version. */
  noFacts?: boolean;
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
    facts: async () =>
      script.noFacts ? null : { gameVersion: "0.0.1", treeVersion: "0_0", checked: "2026-01-01", facts: [] },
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
      mode = budget === RULE_BUDGET ? "full" : "pre";
      const skill = current.split("|")[0] as string;
      const value = mode === "pre" ? script.pre[skill] : script.full[current];
      return value
        ? { ok: true, value: { ...value, ...(script.clock === mode && { stoppedEarly: true }) } }
        : { ok: false, error: "no numbers" };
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
    "S2|AscB": n(12000, 3000), // best figure but under 75% of the median EHP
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

describe("runBest and the stand-in measurements", () => {
  /** S2 wins; it is usable from level 10, S1 and S4 from level 3 and 6, the others later or never before. */
  const withLevels = (levels: Record<string, number>) => {
    const script = baseScript();
    const asked: { level: number; ids: string[] }[] = [];
    const supportAsks: string[] = [];
    const run = async (store = kvBestStore(createMemoryStore())) => {
      const controller = new AbortController();
      const { deps } = fakeDeps(script, controller);
      const kept: BestResult[] = [];
      const withStandIn: BestDeps = {
        ...deps,
        skills: async () => ({
          ok: true,
          value: script.rows.map((r) => ({ ...info(r.name), minLevel: levels[r.name] ?? 20 })),
        }),
        rank: async (request, onProgress) => {
          if (request.skillIds === null) return deps.rank(request, onProgress);
          asked.push({ level: request.level, ids: [...request.skillIds] });
          return {
            ok: true,
            value: request.skillIds.map((id) => rankRow(id, 100 + request.level)),
          };
        },
        standInSupports: async (ask) => {
          supportAsks.push(`${ask.level}:${ask.skillId}`);
          return [{ name: `G${ask.level}`, tier: 1 }];
        },
        keepStandIn: async (result) => {
          kept.push(result);
        },
      };
      const end = await runBest(withStandIn, request, store, controller.signal, () => {});
      return { end, kept };
    };
    return { run, asked, supportAsks };
  };

  it("records the rows the choice measured, per level and sorted, in the result", async () => {
    const { run, asked } = withLevels({ S2: 10, S1: 3, S4: 6 });
    const { end, kept } = await run();
    const result = (end as { result: BestResult }).result;
    expect(result.winner?.name).toBe("S2");
    expect(asked.map((a) => a.level)).toEqual([3, 6]);
    expect(Object.keys(result.standIn?.rows ?? {})).toEqual(["3", "6"]);
    expect(Object.keys(result.standIn?.rows["6"] ?? {})).toEqual(["S1", "S4"]);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.standIn).toEqual(result.standIn);
  });

  it("records the Support Gems of every span at its last level", async () => {
    const { run, supportAsks } = withLevels({ S2: 10, S1: 3, S4: 6 });
    const { end } = await run();
    const result = (end as { result: BestResult }).result;
    expect(supportAsks.length).toBeGreaterThan(0);
    for (const [level, byId] of Object.entries(result.standIn?.supports ?? {}))
      for (const list of Object.values(byId)) expect(list).toEqual([{ name: `G${level}`, tier: 1 }]);
    expect(Object.keys(result.standIn?.supports ?? {}).length).toBe(supportAsks.length);
  });

  it("gives the same bytes on a second run", async () => {
    const first = await withLevels({ S2: 10, S1: 3, S4: 6 }).run();
    const second = await withLevels({ S2: 10, S1: 3, S4: 6 }).run();
    expect(JSON.stringify((second.end as { result: BestResult }).result.standIn)).toBe(
      JSON.stringify((first.end as { result: BestResult }).result.standIn),
    );
  });

  it("keeps a result found in the store for the guide too, and measures nothing", async () => {
    const store = kvBestStore(createMemoryStore());
    const first = withLevels({ S2: 10, S1: 3, S4: 6 });
    await first.run(store);
    const again = withLevels({ S2: 10, S1: 3, S4: 6 });
    const { end, kept } = await again.run(store);
    expect(end.kind).toBe("done");
    expect(again.asked).toEqual([]);
    expect(kept).toHaveLength(1);
    expect(Object.keys(kept[0]?.standIn?.rows ?? {})).toEqual(["3", "6"]);
  });

  it("leaves the part out when the ranking fails, and the run still ends well", async () => {
    const script = baseScript();
    const controller = new AbortController();
    const { deps } = fakeDeps(script, controller);
    const failing: BestDeps = {
      ...deps,
      skills: async () => ({
        ok: true,
        value: script.rows.map((r) => ({ ...info(r.name), minLevel: r.name === "S2" ? 10 : 3 })),
      }),
      rank: async (request, onProgress) =>
        request.skillIds === null ? deps.rank(request, onProgress) : { ok: false, error: "no" },
    };
    const end = await runBest(
      failing,
      request,
      kvBestStore(createMemoryStore()),
      controller.signal,
      () => {},
    );
    expect(end.kind).toBe("done");
    expect((end as { result: BestResult }).result.standIn).toBeUndefined();
  });
});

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
    expect(log.budgets.slice(5).every((b) => b === RULE_BUDGET)).toBe(true);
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

  it("fails before touching any build when no skill facts are stored", async () => {
    const { end, log } = await runOnce({ ...baseScript(), noFacts: true });
    expect(end).toEqual({ kind: "failed", message: "No skill facts are stored for tree version unknown." });
    expect(log.begins).toBe(0);
    expect(log.makes).toEqual([]);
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

describe("the clock of the rule", () => {
  it("never decides: every search of the rule has the counts of Optimise and a clock of hours", () => {
    expect(RULE_BUDGET).toEqual({ ...OPTIMISE_BUDGET, safetyMs: RULE_SAFETY_MS });
    expect(RULE_SAFETY_MS).toBeGreaterThanOrEqual(3_600_000);
    expect(PRESELECT_BUDGET.safetyMs).toBe(RULE_SAFETY_MS);
  });

  it("fails the run with its own sentence when a search of the pre-selection or the final round ends by it", async () => {
    for (const clock of ["pre", "full"] as const) {
      const { end, log } = await runOnce({ ...baseScript(), clock });
      expect(end).toEqual({ kind: "failed", message: CLOCK_STOP_SENTENCE });
      // the open build is put back, and no result is stored
      expect(log.ends).toEqual([null]);
    }
    const store = kvBestStore(createMemoryStore());
    await runOnce({ ...baseScript(), clock: "full" }, store);
    expect(await store.result(bestKey("c1", "r1", "Tester", "typical"))).toBeNull();
    // the finished steps stay: the next run, on a device that does not stop, goes on from them
    const next = await runOnce(baseScript(), store);
    expect(next.end.kind).toBe("done");
    expect(next.log.makes.length).toBeLessThan(11);
  });
});

describe("names", () => {
  it("makes the build name from class, skill and ascendancy within 60 characters", () => {
    expect(buildNameOf("Witch", "Hexblast", "Infernalist")).toBe("Best Witch: Hexblast (Infernalist)");
    expect(buildNameOf("Witch", "Hexblast", "")).toBe("Best Witch: Hexblast");
    expect(buildNameOf("Witch", "x".repeat(80), "Infernalist").length).toBeLessThanOrEqual(60);
  });
});

// The second version: invented item names and numbers.
const urow = (slot: string, name: string, verdict: string, damageChange: number | null): UniqueRowInfo => ({
  slot,
  name,
  verdict,
  damageChange,
});

interface UniquesScript {
  /** The rows the job answers for the build wearing these items. */
  rowsFor: (worn: UniqueItem[]) => UniqueRowInfo[];
  /** What the build lacks in attributes after a search, by the items worn. */
  missingFor?: (worn: UniqueItem[]) => number;
  /** The numbers of every search and Apply inside the stage. */
  stage: BuildNumbers;
  /** Fails `open` on its first call. */
  failOpen?: boolean;
  /** Aborts the signal when the job has measured this many times. */
  abortAfterMeasures?: number;
  /** The numbers every search of the stage gives (default: `stage`, the numbers after wearing). */
  search?: BuildNumbers;
  /** Every search of the stage fails with this message. */
  searchError?: string;
  /** Every search of the stage ends by its safety clock. */
  clock?: boolean;
  /** The job's measurement never ends until the work is aborted (a stage that does not finish). */
  hang?: boolean;
}

function withUniquesDeps(script: Script, u: UniquesScript, controller: AbortController) {
  const { deps, log } = fakeDeps(script, controller);
  const worn: UniqueItem[] = [];
  let inStage = false;
  const stage = {
    opens: 0,
    measures: 0,
    closes: 0,
    wears: [] as string[],
    searches: 0,
    rounds: [] as boolean[],
  };
  let release: () => void = () => {};
  const aborted = deps.abortWork;
  deps.abortWork = () => {
    aborted();
    release();
  };
  const searched = deps.optimise;
  const applied = deps.apply;
  const snapshotted = deps.snapshot;
  deps.optimise = async (budget, options) => {
    if (!inStage) return searched(budget, options);
    expect(budget).toBe(RULE_BUDGET);
    stage.searches++;
    stage.rounds.push(options?.rounds ?? true);
    if (u.searchError) return { ok: false, error: u.searchError };
    return { ok: true, value: { ...(u.search ?? u.stage), ...(u.clock && { stoppedEarly: true }) } };
  };
  deps.apply = async () => (inStage ? { ok: true, value: u.search ?? u.stage } : applied());
  deps.snapshot = async () =>
    inStage
      ? { snapshot: { tree: { inStage: true }, engine: { worn: [...worn] } }, code: "code-uniques" }
      : snapshotted();
  deps.uniques = {
    open: async (snapshot) => {
      stage.opens++;
      if (u.failOpen && stage.opens === 1) return { ok: false, error: "cannot open" };
      inStage = true;
      worn.length = 0;
      worn.push(...(((snapshot.engine as { worn?: UniqueItem[] }).worn ?? []) as UniqueItem[]));
      return { ok: true, value: n(1, 1) };
    },
    measure: async () => {
      stage.measures++;
      if (u.hang) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { ok: false, error: "The measurement was stopped." };
      }
      if (u.abortAfterMeasures && stage.measures >= u.abortAfterMeasures) controller.abort();
      return { ok: true, value: u.rowsFor(worn) };
    },
    wear: async (slot, name) => {
      stage.wears.push(`${slot}:${name}`);
      worn.push({ slot, name });
      return { ok: true, value: u.stage };
    },
    close: async () => {
      stage.closes++;
    },
    state: () => ({ worn: [...worn], missing: u.missingFor?.(worn) ?? 0 }),
  };
  return { deps, log, stage };
}

/** The plain run, then the stage on its result: the two parts of one best-build run, as the session drives them. */
async function runWithUniques(script: Script, u: UniquesScript) {
  const controller = new AbortController();
  const { deps, log, stage } = withUniquesDeps(script, u, controller);
  const progress: BestProgress[] = [];
  const store = kvBestStore(createMemoryStore());
  const plain = await runBest(deps, request, store, controller.signal, (p) => progress.push(p));
  const plainResult = (plain as { result: BestResult }).result;
  const second = await runUniquesStage(deps, plainResult, store, controller.signal, (p) => progress.push(p));
  const end = second.kind === "done" ? { kind: "done" as const, result: second.result } : second;
  return { end, plain, plainResult, log, stage, progress, store, deps };
}

const has = (worn: UniqueItem[], name: string): boolean => worn.some((i) => i.name === name);

// the winner of baseScript is S2 as AscA: 10000 damage, 5000 hit points
const better: UniquesScript = {
  rowsFor: (worn) => [
    urow("Helmet", "Helm Invented", "better", has(worn, "Helm Invented") ? null : 0.1),
    urow("Gloves", "Gloves Invented", "better", has(worn, "Gloves Invented") ? null : 0.3),
    urow("Boots", "Boots Invented", "better", has(worn, "Boots Invented") ? null : 0.2),
    urow("Belt", "Belt Invented", "better", has(worn, "Belt Invented") ? null : 0.05),
    urow("Amulet", "Amulet Invented", "trade", 0.9),
  ],
  stage: n(14000, 4800),
};

describe("runBest with unique items", () => {
  it("wears the largest gain first, at most three items, and searches once at the end", async () => {
    const { end, stage, log, store } = await runWithUniques(baseScript(), better);
    const result = (end as { result: BestResult }).result;
    expect(stage.wears).toEqual(["Gloves:Gloves Invented", "Boots:Boots Invented", "Helmet:Helm Invented"]);
    expect(stage.opens).toBe(1);
    expect(stage.measures).toBe(3);
    // one search and Apply, in rounds, after the last item
    expect(stage.searches).toBe(1);
    expect(stage.rounds).toEqual([true]);
    expect(result.withUniques).toMatchObject({
      buildName: "Best Tester: S2 (AscA) with unique items",
      items: [
        { slot: "Gloves", name: "Gloves Invented" },
        { slot: "Boots", name: "Boots Invented" },
        { slot: "Helmet", name: "Helm Invented" },
      ],
      figure: 14000,
      ehp: 4800,
      compare: 14000,
      code: "code-uniques",
    });
    // the plain version is put back through `end` as it always was
    expect(log.ends).toEqual([{ name: "Best Tester: S2 (AscA)", skill: "S2" }]);
    // the build of the version is kept next to the winner's, for taking it over
    const kept = await store.snapshot(result.key, "S2|AscA|uniques");
    expect(kept?.engine).toEqual({
      worn: [
        { slot: "Gloves", name: "Gloves Invented" },
        { slot: "Boots", name: "Boots Invented" },
        { slot: "Helmet", name: "Helm Invented" },
      ],
    });
  });

  it("leaves the plain part of the result exactly as a run without the stage gives it", async () => {
    const plain = await runOnce(baseScript());
    const withStage = await runWithUniques(baseScript(), better);
    const { withUniques, ...rest } = (withStage.end as { result: BestResult }).result;
    expect(withUniques).toBeDefined();
    expect(JSON.stringify(rest)).toBe(JSON.stringify((plain.end as { result: BestResult }).result));
    expect(JSON.stringify(withStage.plainResult)).toBe(
      JSON.stringify((plain.end as { result: BestResult }).result),
    );
  });

  it("scales the figure of a per-minion winner by its ratio", async () => {
    const script = baseScript();
    script.rows = [
      rankRow("S1", 100, {
        damageKind: "per minion",
        role: "minion",
        minionLimit: 4,
        allMinions: 400,
        reach: [],
      }),
    ];
    script.pre = { S1: n(50, 5000) };
    script.full = { "S1|AscA": n(60, 5000), "S1|AscB": n(70, 5000) };
    const { end } = await runWithUniques(script, { ...better, stage: n(100, 5000) });
    const v = (end as { result: BestResult }).result.withUniques;
    // 70 per minion times 4 is 280 on paper; with the items 100 times 4 is 400
    expect(v).toMatchObject({ figure: 100, compare: 400 });
  });

  it("keeps an item that needs attributes only when the search leaves nothing missing", async () => {
    const script: UniquesScript = {
      rowsFor: (worn) => [
        urow("Helmet", "Helm Invented", "attributes", has(worn, "Helm Invented") ? null : 0.4),
        urow("Gloves", "Gloves Invented", "attributes", has(worn, "Gloves Invented") ? null : 0.2),
      ],
      // the helmet needs Strength the search cannot find; the gloves are fine
      missingFor: (worn) => (has(worn, "Helm Invented") ? 4 : 0),
      stage: n(12000, 4900),
    };
    const { end, stage } = await runWithUniques(baseScript(), script);
    const result = (end as { result: BestResult }).result;
    expect(stage.wears).toEqual(["Helmet:Helm Invented", "Gloves:Gloves Invented"]);
    // the helmet was taken off by putting the build back (a second `open`), and is not tried again
    expect(stage.opens).toBe(2);
    expect(result.withUniques).toMatchObject({ items: [{ slot: "Gloves", name: "Gloves Invented" }] });
    // a search for the helmet, one for the gloves, one at the end
    expect(stage.searches).toBe(3);
  });

  it("prefers a better row over an attributes row with the larger gain", async () => {
    const script: UniquesScript = {
      rowsFor: (worn) => [
        urow("Helmet", "Helm Invented", "attributes", has(worn, "Helm Invented") ? null : 0.9),
        urow("Gloves", "Gloves Invented", "better", has(worn, "Gloves Invented") ? null : 0.1),
      ],
      stage: n(12000, 4900),
    };
    const { stage } = await runWithUniques(baseScript(), script);
    expect(stage.wears[0]).toBe("Gloves:Gloves Invented");
  });

  it("says why when no item helps, and keeps the plain version", async () => {
    const { end, stage, log } = await runWithUniques(baseScript(), {
      rowsFor: () => [
        urow("Helmet", "Helm Invented", "no", -0.1),
        urow("Boots", "Boots Invented", "trade", 0.5),
      ],
      stage: n(1, 1),
    });
    const result = (end as { result: BestResult }).result;
    expect(result.withUniques).toMatchObject({ none: NO_UNIQUE_BETTER, seconds: 0 });
    expect(stage.wears).toEqual([]);
    expect(result.winner).toMatchObject({ name: "S2", ascendancy: "AscA" });
    expect(log.ends).toEqual([{ name: "Best Tester: S2 (AscA)", skill: "S2" }]);
  });

  it("asks again when a measurement ends without a stop, and gives up with the sentence after the retries", async () => {
    const controller = new AbortController();
    const made = withUniquesDeps(baseScript(), better, controller);
    const real = made.deps.uniques as UniqueDeps;
    let calls = 0;
    made.deps.uniques = {
      ...real,
      measure: async (onProgress) => {
        calls++;
        return calls <= 2 ? { ok: false, error: "The measurement was stopped." } : real.measure(onProgress);
      },
    };
    const store = kvBestStore(createMemoryStore());
    const plain = await runBest(made.deps, request, store, controller.signal, () => {});
    const done = await runUniquesStage(
      made.deps,
      (plain as { result: BestResult }).result,
      store,
      controller.signal,
      () => {},
    );
    expect((done as { result: BestResult }).result.withUniques).toMatchObject({ figure: 14000 });
    // three failures in a row: the sentence, and the plain result is as it was
    const failing = withUniquesDeps(baseScript(), better, new AbortController());
    failing.deps.uniques = {
      ...(failing.deps.uniques as UniqueDeps),
      measure: async () => ({ ok: false, error: "gone" }),
    };
    const store2 = kvBestStore(createMemoryStore());
    const plain2 = await runBest(failing.deps, request, store2, new AbortController().signal, () => {});
    const none = await runUniquesStage(
      failing.deps,
      (plain2 as { result: BestResult }).result,
      store2,
      new AbortController().signal,
      () => {},
    );
    expect((none as { result: BestResult }).result.withUniques).toMatchObject({
      none: "The unique items could not be measured: gone",
    });
  });

  it("names the seconds of each round of a search in the trail", async () => {
    // the safety clock counts per round, so the rounds are what says how close a device came to it
    const run = await runWithUniques(baseScript(), {
      ...better,
      stage: { ...n(14000, 4800), roundSeconds: [4, 2] },
    });
    expect((run.end as { result: BestResult }).result.withUniques).toMatchObject({
      trail: { roundSeconds: [[4, 2]], clockStops: 0 },
    });
  });

  it("leaves a trail of what was measured and tried, in the version and in none", async () => {
    const withTrail = await runWithUniques(baseScript(), better);
    const version = (withTrail.end as { result: BestResult }).result.withUniques;
    expect(version).toMatchObject({
      trail: {
        clockStops: 0,
        final: expect.stringMatching(/held: 3 items/),
        attempts: [
          { slot: "Gloves", name: "Gloves Invented", verdict: "better", outcome: "worn" },
          { slot: "Boots", name: "Boots Invented", verdict: "better", outcome: "worn" },
          { slot: "Helmet", name: "Helm Invented", verdict: "better", outcome: "worn" },
        ],
      },
    });
    const trail = (version as { trail: { measurements: { rows: number; better: number; tries: number }[] } })
      .trail;
    expect(trail.measurements).toHaveLength(3);
    expect(trail.measurements[0]).toMatchObject({ worn: 0, tries: 1, ok: true, rows: 5, better: 4 });
    // an attributes row that does not hold: the attempt says how many were missing
    const lacking = await runWithUniques(baseScript(), {
      rowsFor: (w) => [urow("Helmet", "Helm Invented", "attributes", has(w, "Helm Invented") ? null : 0.4)],
      missingFor: (w) => (has(w, "Helm Invented") ? 4 : 0),
      stage: n(12000, 4900),
    });
    expect((lacking.end as { result: BestResult }).result.withUniques).toMatchObject({
      none: NO_UNIQUE_BETTER,
      trail: {
        attempts: [
          {
            slot: "Helmet",
            verdict: "attributes",
            outcome: "attributes missing",
            detail: "4 missing after the search",
          },
        ],
        final: "No item was worn.",
      },
    });
    // a search that fails with a message: the message is in the attempt
    const broken = await runWithUniques(baseScript(), {
      rowsFor: (w) => [urow("Helmet", "Helm Invented", "attributes", has(w, "Helm Invented") ? null : 0.4)],
      stage: n(12000, 4900),
      searchError: "the engine gave up",
    });
    expect((broken.end as { result: BestResult }).result.withUniques).toMatchObject({
      trail: { attempts: [{ outcome: "search failed", detail: "the engine gave up" }] },
    });
  });

  it("records how many rows failed to fit and the first error", async () => {
    const { end } = await runWithUniques(baseScript(), {
      rowsFor: () => [
        { ...urow("Helmet", "Helm Invented", "no", null), error: "The engine did not answer." },
        { ...urow("Boots", "Boots Invented", "no", null), error: "Other." },
      ],
      stage: n(1, 1),
    });
    expect((end as { result: BestResult }).result.withUniques).toMatchObject({
      none: NO_UNIQUE_BETTER,
      trail: { measurements: [{ rows: 2, failedRows: 2, firstError: "The engine did not answer." }] },
    });
  });

  it("falls back to the last valid state when the final search does not hold", async () => {
    // the items wear well (14,000 damage) and the final search comes back worse than the plain build
    const worse = await runWithUniques(baseScript(), { ...better, search: n(9000, 4800) });
    const v = (worse.end as { result: BestResult }).result.withUniques;
    expect(v).toMatchObject({
      figure: 14000,
      items: [{ slot: "Gloves" }, { slot: "Boots" }, { slot: "Helmet" }],
      trail: { final: expect.stringMatching(/did not hold.*3 items before it/) },
    });
    expect(
      await worse.store.snapshot((worse.end as { result: BestResult }).result.key, "S2|AscA|uniques"),
    ).not.toBeNull();
    // the final search fails with a message: the same
    const failed = await runWithUniques(baseScript(), { ...better, searchError: "boom" });
    expect((failed.end as { result: BestResult }).result.withUniques).toMatchObject({ figure: 14000 });
    // a final search that leaves attributes missing, items worn without a search before: the state before it
    const missing = await runWithUniques(baseScript(), {
      ...better,
      missingFor: () => 0,
    });
    expect((missing.end as { result: BestResult }).result.withUniques).toMatchObject({ figure: 14000 });
  });

  it("is a failed stage, nothing stored, when a search ends by its safety clock", async () => {
    const clock = await runWithUniques(baseScript(), { ...better, clock: true });
    expect(clock.end.kind).toBe("failed");
    expect((clock.end as { message: string }).message).toMatch(/safety clock/);
    expect((await clock.store.result(clock.plainResult.key))?.withUniques).toBeUndefined();
    expect(await clock.store.snapshot(clock.plainResult.key, "S2|AscA|uniques")).toBeNull();
    expect(clock.stage.closes).toBe(1);
    // also for a search in the middle (an attributes row)
    const middle = await runWithUniques(baseScript(), {
      rowsFor: (w) => [urow("Helmet", "Helm Invented", "attributes", has(w, "Helm Invented") ? null : 0.4)],
      stage: n(12000, 4900),
      clock: true,
    });
    expect(middle.end.kind).toBe("failed");
  });

  it("is not valid when the figure is not above the plain version, a requirement is open or survival is too low", async () => {
    const rowsFor = (worn: UniqueItem[]) => [
      urow("Helmet", "Helm Invented", "better", has(worn, "Helm Invented") ? null : 0.1),
    ];
    // plain: 10000 damage; the floor is 0.75 times 4800 (the median of the final round) = 3600
    const equal = await runWithUniques(baseScript(), { rowsFor, stage: n(10000, 5000) });
    expect((equal.end as { result: BestResult }).result.withUniques).toMatchObject({
      none: NO_UNIQUE_BETTER,
    });
    const sturdy = await runWithUniques(baseScript(), { rowsFor, stage: n(20000, 3000) });
    expect((sturdy.end as { result: BestResult }).result.withUniques).toMatchObject({
      none: "The build with unique items has too little survival.",
    });
    const lacking = await runWithUniques(baseScript(), {
      rowsFor,
      stage: n(20000, 5000),
      missingFor: () => 2,
    });
    expect((lacking.end as { result: BestResult }).result.withUniques).toMatchObject({
      none: "The build with unique items still lacks attributes for its items.",
    });
  });

  it("records a failure of the stage and leaves the plain result as it is", async () => {
    const { end } = await runWithUniques(baseScript(), { ...better, failOpen: true });
    const result = (end as { result: BestResult }).result;
    expect(result.withUniques).toMatchObject({ none: "The unique items could not be tried: cannot open" });
    expect(result.winner).toMatchObject({ name: "S2", ascendancy: "AscA", figure: 10000 });
  });

  it("stores and places the plain result before the stage, and a stopped stage stores nothing about itself", async () => {
    const script = baseScript();
    const controller = new AbortController();
    const first = withUniquesDeps(script, { ...better, abortAfterMeasures: 2 }, controller);
    const store = kvBestStore(createMemoryStore());
    const plain = await runBest(first.deps, request, store, controller.signal, () => {});
    // the stage has not started: the plain result stands, stored without the field, the winner placed
    expect(plain.kind).toBe("done");
    expect(first.stage.measures).toBe(0);
    const plainResult = (plain as { result: BestResult }).result;
    expect(plainResult.withUniques).toBeUndefined();
    expect(plainResult.entryId).toBe("b7");
    expect((await store.result(plainResult.key))?.withUniques).toBeUndefined();
    // the stage is stopped after its second measurement: no field, no build of the version, the working build put away
    const stopped = await runUniquesStage(first.deps, plainResult, store, controller.signal, () => {});
    expect(stopped.kind).toBe("cancelled");
    expect(first.stage.closes).toBe(1);
    expect(first.log.aborts).toBeGreaterThan(0);
    expect((await store.result(plainResult.key))?.withUniques).toBeUndefined();
    expect(await store.snapshot(plainResult.key, "S2|AscA|uniques")).toBeNull();
    // the winner's own entry is never written by the stage: only the rule's `end` placed it, once
    expect(first.log.ends).toEqual([{ name: "Best Tester: S2 (AscA)", skill: "S2" }]);
    // asking for the stage again (the button) runs only the stage on the stored result
    const again = withUniquesDeps(script, better, new AbortController());
    const done = await runUniquesStage(
      again.deps,
      plainResult,
      store,
      new AbortController().signal,
      () => {},
    );
    expect(done.kind).toBe("done");
    expect((done as { result: BestResult }).result.withUniques).toMatchObject({ figure: 14000 });
    expect((await store.result(plainResult.key))?.withUniques).toMatchObject({ figure: 14000 });
    expect(again.log.makes).toEqual([]);
    expect(again.log.ranks).toBe(0);
    expect(again.stage.closes).toBe(1);
  });

  it("gives the same result when the stage is made twice", async () => {
    const a = await runWithUniques(baseScript(), better);
    const b = await runWithUniques(baseScript(), better);
    expect(JSON.stringify((a.end as { result: BestResult }).result)).toBe(
      JSON.stringify((b.end as { result: BestResult }).result),
    );
  });

  it("reports the stage like the others, without time estimates", async () => {
    const { progress } = await runWithUniques(baseScript(), better);
    const texts = progress.filter((p) => p.phase === "uniques").map((p) => p.text);
    expect(texts).toContain("Unique items: measuring");
    expect(texts).toContain("Unique items: wearing 1 of at most 3");
    expect(texts).toContain("Unique items: wearing 3 of at most 3");
    expect(texts.join(" ")).not.toMatch(/minute|second|\d+ ?s\b/);
    const last = progress[progress.length - 1] as BestProgress;
    expect(last.done).toBeLessThanOrEqual(last.total);
  });
});

describe("the session: the plain result first, the stage after it", () => {
  const KEY = bestKey("c1", "r1", "Tester", "typical");
  const until = async (done: () => boolean): Promise<void> => {
    for (let i = 0; i < 2000 && !done(); i++) await new Promise((r) => setTimeout(r, 0));
    expect(done()).toBe(true);
  };
  const sessionFor = (u: UniquesScript, store = kvBestStore(createMemoryStore())) => {
    const made = withUniquesDeps(baseScript(), u, new AbortController());
    const session = createBestSession({ deps: () => made.deps, store: () => store, blocked: () => null });
    return { session, store, ...made };
  };
  const stageRuns = (s: ReturnType<typeof createBestSession>): boolean => {
    const st = s.state.peek();
    return st.kind === "ready" && st.uniques !== undefined;
  };
  const resultOf = (s: ReturnType<typeof createBestSession>): BestResult => {
    const st = s.state.peek();
    if (st.kind !== "ready") throw new Error("not ready");
    return st.result;
  };

  it("shows and stores the plain winner while the stage runs, and stopping keeps it", async () => {
    const { session, store, stage, log } = sessionFor({ ...better, hang: true });
    expect(session.start(request)).toBe("started");
    await until(() => stageRuns(session) && stage.measures > 0);
    // the plain result: shown, stored without the field, the winner placed, and the session still holds the engine
    expect(resultOf(session)).toMatchObject({ winner: { name: "S2", ascendancy: "AscA" }, entryId: "b7" });
    expect(resultOf(session).withUniques).toBeUndefined();
    expect((await store.result(KEY))?.withUniques).toBeUndefined();
    expect(session.running.peek()).toBe(true);
    expect(session.start(request)).toBe("started");
    expect(session.start({ className: "Other", gearTier: "typical" })).toBe("busy");
    expect(session.tryUniques()).toBe("busy");
    // stop: the plain result stays, nothing about the stage is stored, the engine is free
    await session.stopUniques();
    expect(session.state.peek()).toMatchObject({ kind: "ready" });
    expect(stageRuns(session)).toBe(false);
    expect(session.running.peek()).toBe(false);
    expect(resultOf(session).winner?.name).toBe("S2");
    expect((await store.result(KEY))?.withUniques).toBeUndefined();
    expect(await store.snapshot(KEY, "S2|AscA|uniques")).toBeNull();
    expect(stage.closes).toBe(1);
    expect(log.ends).toHaveLength(1);
  });

  it("does not start the stage for a stored result without the field, and the button runs only the stage", async () => {
    const first = sessionFor({ ...better, hang: true });
    first.session.start(request);
    await until(() => stageRuns(first.session) && first.stage.measures > 0);
    await first.session.stopUniques();
    // a restart of the app: a new session on the same store
    const { session, stage, log } = sessionFor(better, first.store);
    session.start(request);
    await until(() => session.state.peek().kind === "ready");
    await new Promise((r) => setTimeout(r, 20));
    expect(stageRuns(session)).toBe(false);
    expect(resultOf(session).withUniques).toBeUndefined();
    expect(stage.measures).toBe(0);
    expect(log.ranks).toBe(0);
    expect(session.tryUniques()).toBe("started");
    await until(() => !session.running.peek());
    expect(resultOf(session).withUniques).toMatchObject({ figure: 14000 });
    expect((await first.store.result(KEY))?.withUniques).toMatchObject({ figure: 14000 });
    expect(log.makes).toEqual([]);
    expect(log.ranks).toBe(0);
    // a result with the field never runs the stage again
    expect(session.tryUniques()).toBe("busy");
    const later = sessionFor(better, first.store);
    later.session.start(request);
    await until(() => later.session.state.peek().kind === "ready");
    await new Promise((r) => setTimeout(r, 20));
    expect(later.stage.measures).toBe(0);
    expect(stageRuns(later.session)).toBe(false);
    expect(later.session.tryUniques()).toBe("busy");
  });

  it("runs the stage by itself after a fresh run and gives the same result every time", async () => {
    const results: string[] = [];
    for (let i = 0; i < 2; i++) {
      const { session } = sessionFor(better);
      session.start(request);
      await until(() => session.state.peek().kind === "ready" && resultOf(session).withUniques !== undefined);
      await until(() => !session.running.peek());
      results.push(JSON.stringify(resultOf(session)));
    }
    expect(results[0]).toBe(results[1]);
    expect(JSON.parse(results[0] as string).withUniques.figure).toBe(14000);
  });

  it("says why when the stage failed and offers it again", async () => {
    const { session, deps } = sessionFor(better);
    session.start(request);
    await until(() => !session.running.peek() && session.state.peek().kind === "ready");
    expect(resultOf(session).withUniques).toBeDefined();
    // a result of the same key whose build is gone from the store: the button answers with a sentence
    const lonely = sessionFor(better);
    lonely.session.state.value = {
      kind: "ready",
      request,
      result: { ...resultOf(session), withUniques: undefined, key: "k-none" },
    };
    expect(lonely.session.tryUniques()).toBe("started");
    await until(() => !lonely.session.running.peek());
    const st = lonely.session.state.peek();
    expect(st.kind === "ready" && st.uniquesError).toMatch(/not kept/);
    expect(deps).toBeDefined();
  });
});

describe("failures that may pass", () => {
  const key = bestKey("c1", "r1", "Tester", "typical");

  it("tries a search stopped from outside once more at once, so the row is measured", async () => {
    const store = kvBestStore(createMemoryStore());
    const controller = new AbortController();
    const { deps } = fakeDeps(baseScript(), controller);
    const searched = deps.optimise;
    let stopped = false;
    deps.optimise = async (budget, options) => {
      if (!stopped) {
        stopped = true;
        return { ok: false, error: "The search was stopped.", transient: true };
      }
      return searched(budget, options);
    };
    const first = await runBest(deps, request, store, controller.signal, () => {});
    expect(first.kind).toBe("done");
    const rows = Object.values((await store.kept(key))?.pre ?? {});
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => !r.error)).toBe(true);
  });

  it("keeps a failure that repeats as the row's error, so a later start does not search it again", async () => {
    const store = kvBestStore(createMemoryStore());
    const controller = new AbortController();
    const { deps } = fakeDeps(baseScript(), controller);
    let searches = 0;
    deps.optimise = async () => {
      searches++;
      return { ok: false, error: "The search failed: engine trouble", transient: true };
    };
    const first = await runBest(deps, request, store, controller.signal, () => {});
    expect(first.kind).toBe("failed");
    const rows = Object.values((await store.kept(key))?.pre ?? {});
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.error === "The search failed: engine trouble")).toBe(true);
    const before = searches;
    await runBest(deps, request, store, controller.signal, () => {});
    expect(searches).toBe(before);
  });

  it("tries an engine error of the final round once more at once", async () => {
    const store = kvBestStore(createMemoryStore());
    const controller = new AbortController();
    const { deps } = fakeDeps(baseScript(), controller);
    const applied = deps.apply;
    let failed = false;
    deps.apply = async () => {
      if (!failed) {
        failed = true;
        return { ok: false, error: "The engine did not settle after the change.", transient: true };
      }
      return applied();
    };
    const first = await runBest(deps, request, store, controller.signal, () => {});
    expect(first.kind).toBe("done");
    expect(Object.values((await store.kept(key))?.final ?? {}).every((r) => !r.error)).toBe(true);
  });

  it("does not report a winner without a stored build as done, and rebuilds that row next time", async () => {
    const mem = createMemoryStore();
    const real = kvBestStore(mem);
    let lose = true;
    const store = {
      ...real,
      keepSnapshot: async (...a: Parameters<typeof real.keepSnapshot>) =>
        lose ? undefined : real.keepSnapshot(...a),
    };
    const controller = new AbortController();
    const { deps, log } = fakeDeps(baseScript(), controller);
    const first = await runBest(deps, request, store, controller.signal, () => {});
    expect(first.kind).toBe("failed");
    expect(await real.result(key)).toBeNull();
    expect(Object.keys((await real.kept(key))?.final ?? {})).toEqual([]);
    lose = false;
    const makes = log.makes.length;
    const second = await runBest(deps, request, store, controller.signal, () => {});
    expect(second.kind).toBe("done");
    expect(log.makes.length).toBeGreaterThan(makes);
  });

  it("fails without a stored result when the unique-items stage throws, so the stage can be offered again", async () => {
    const controller = new AbortController();
    const { deps } = withUniquesDeps(baseScript(), { rowsFor: () => [], stage: n(1, 1) }, controller);
    const store = kvBestStore(createMemoryStore());
    const plain = await runBest(deps, request, store, controller.signal, () => {});
    const plainResult = (plain as { result: BestResult }).result;
    (deps.uniques as NonNullable<BestDeps["uniques"]>).measure = async () => {
      throw new Error("boom");
    };
    const end = await runUniquesStage(deps, plainResult, store, controller.signal, () => {});
    expect(end).toEqual({ kind: "failed", message: "The unique items could not be tried: boom" });
    expect((await store.result(key))?.withUniques).toBeUndefined();
  });
});
