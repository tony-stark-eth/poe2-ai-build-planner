/**
 * Measures whether "which class plays this skill best" gets a stable answer: one Optimise run per class, from the empty tree
 * of a build made by `createBuild` (level 60, typical gear). Not part of the normal test run: it needs the real tree export,
 * a PoB2 clone and many minutes of engine time.
 *
 *   MEASURE_CLASSES=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> CLASSM_SKILL=<skill name> \
 *   [CLASSM_PARTS=A,B,C,D] [CLASSM_LIMITS=10000,20000,40000] [CLASSM_CLASSES=Witch,Ranger] [CLASSM_REPEATS=3] \
 *   [CLASSM_REPEAT_LIMIT=10000] [CLASSM_ASC_LIMIT=20000] [CLASSM_TOP=2] \
 *   node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks --testTimeout=7200000 \
 *     src/optimizer/class-measure.test.ts
 *
 * CLASSM_DISCOVER=1 (instead of CLASSM_SKILL) lists which of the skills named in CLASSM_CANDIDATES (comma separated names)
 * `usableSkills` accepts, with their tags and weapon types.
 *
 * Parts, per skill (parts C and D read the 40 s rows of part A from MEASURE_OUT, so run A first):
 *  A  every class (no ascendancy), one run per time limit.
 *  B  the shortest limit repeated CLASSM_REPEATS times per class (the first repeat is part A's own seed; the others use seeds 2, 3).
 *  C  every ascendancy of the CLASSM_TOP best classes of the longest A runs, at CLASSM_ASC_LIMIT.
 *  D  the time of `createBuild` per class (part A rows carry it); and on the best class's longest tree `setSupports {exclude: []}`.
 *
 * The run is what the Optimise dialog starts (`src/ui/optimise.ts` `start`): goal damage, candidates on, attribute
 * requirements met, nothing movable (the free points are above zero), limits = the points the build may spend, seed 1.
 * The row's figures are those of the run's own proposal (`result.state`, the balanced one), calculated once in full with
 * `setTree`; all three proposals are listed as well.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { NewBuildInfo, NodeChange, Stats } from "../engine/protocol";
import { mapBuildInfo, treeSpecOf } from "../engine/session";
import type { BuildState } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";
import { pointsOf } from "../tree/rules";
import type { EvaluationPool } from "./pool-evaluator";
import { attributeGaps } from "./requirements";
import { createOptimiserRun } from "./run";

const env = process.env;
const enabled = Boolean(
  env.MEASURE_CLASSES &&
    env.TREE_EXPORT &&
    env.POB2_CLONE &&
    env.MEASURE_OUT &&
    (env.CLASSM_SKILL || env.CLASSM_DISCOVER || env.CLASSM_E),
);
const LEVEL = 60;
const list = (value: string | undefined, fallback: string): string[] =>
  (value ?? fallback).split(",").filter(Boolean);
const parts = list(env.CLASSM_PARTS, "A");
const limits = list(env.CLASSM_LIMITS, "10000,20000,40000").map(Number);
const repeats = Number(env.CLASSM_REPEATS ?? 3);
const repeatLimit = Number(env.CLASSM_REPEAT_LIMIT ?? 10000);
const ascLimit = Number(env.CLASSM_ASC_LIMIT ?? 20000);
const top = Number(env.CLASSM_TOP ?? 2);

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 300)}\n`);
};
const damageOf = (stats: Stats): number =>
  ((stats.CombinedDPS ?? 0) > 0 ? stats.CombinedDPS : stats.TotalDPS) ?? 0;
const readRows = (): Record<string, unknown>[] =>
  existsSync(env.MEASURE_OUT as string)
    ? readFileSync(env.MEASURE_OUT as string, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Record<string, unknown>)
    : [];

describe.skipIf(!enabled)("class comparison for one skill", () => {
  let graph: TreeGraph;
  beforeAll(() => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
  });

  async function engine(): Promise<PobEngine> {
    const loader = join(__dirname, "../../engine/node/load.mjs");
    const { pobEngine } = (await import(/* @vite-ignore */ loader)) as {
      pobEngine: (o: { clone: string; manifest: unknown }) => Promise<{ pob: PobEngine }>;
    };
    const manifest = JSON.parse(readFileSync(join(__dirname, "../engine/pob-manifest.json"), "utf8"));
    return (await pobEngine({ clone: env.POB2_CLONE as string, manifest })).pob;
  }

  /** A pool-shaped object over one engine (as search-measure.test.ts builds it); counts the candidates. */
  function poolOver(pob: PobEngine) {
    const counters = { evaluations: 0, refused: 0, reasons: {} as Record<string, number> };
    const pool: EvaluationPool & { size: number } = {
      size: 1,
      async evaluateMany(candidates: readonly NodeChange[]) {
        const answer = pob.evaluateMany(candidates);
        counters.evaluations += candidates.length;
        counters.refused += answer.results.filter((r) => r === null).length;
        for (const e of answer.errors) {
          const reason = e.message.replace(/\d+/g, "N").slice(0, 120);
          counters.reasons[reason] = (counters.reasons[reason] ?? 0) + 1;
        }
        return { status: "ok", value: answer.results };
      },
      async nodePower(stat, nodeIds, options) {
        return { status: "ok", value: pob.nodePower(stat, nodeIds, options?.attributes) };
      },
      async powerGroups() {
        return { status: "ok", value: pob.powerGroups().groups };
      },
    };
    return { pool, counters };
  }

  const classIndexOf = (name: string): number => graph.classes.findIndex((c) => c.name === name);

  /** Makes the build, runs the search once, calculates its tree in full. One row. */
  async function measure(
    pob: PobEngine,
    tag: Record<string, unknown>,
    request: { className: string; ascendancyName?: string; skill: string },
    limitMs: number,
    seed: number,
    keepBuild = false,
  ): Promise<{ row: Record<string, unknown>; state?: BuildState; info?: NewBuildInfo }> {
    const t0 = performance.now();
    let info: NewBuildInfo;
    try {
      info = pob.createBuild({ ...request, level: LEVEL, gear: "typical" });
    } catch (e) {
      const row = { ...tag, what: "run", ok: false, reason: `createBuild: ${String(e).split("\n")[0]}` };
      out(row);
      return { row };
    }
    const createMs = Math.round(performance.now() - t0);
    const base = { ...tag, what: "run", ok: false, createBuildMs: createMs };
    if (info.skillDisabled !== null) {
      const row = { ...base, reason: `skill disabled: ${info.skillDisabled}` };
      out(row);
      return { row };
    }
    const mapped = mapBuildInfo(graph, info);
    if ("error" in mapped) {
      const row = { ...base, reason: mapped.error };
      out(row);
      return { row };
    }
    const extras = [
      ...mapped.detached.map((i) => graph.nodes[i]?.id as number),
      ...mapped.hidden.map((i) => (i >= 0 && graph.nodes[i] ? graph.nodes[i].id : i)),
    ];
    const locked = new Set<number>(mapped.detached);
    const free = new Set(info.points.freeNodes.flatMap((id) => graph.indexById.get(id) ?? []));
    const start = pointsOf(graph, mapped.state, [], new Set(), { extra: info.points.extra, free });
    const startStats = info.stats;
    const { pool, counters } = poolOver(pob);
    const run = createOptimiserRun({ pool, graph });
    const startedAt = performance.now();
    let searchingAt: number | null = null;
    const stop = run.state.subscribe((s) => {
      if (s.kind === "searching" && searchingAt === null) searchingAt = performance.now();
    });
    await run.start(mapped.state, {
      goal: "damage",
      redistributable: 0,
      locked,
      limits: { passive: start.passive.max, ascendancy: start.ascendancy.max },
      timeLimitMs: limitMs,
      candidates: true,
      meetRequirements: true,
      seed,
    });
    stop();
    const wallMs = Math.round(performance.now() - startedAt);
    const end = run.state.value;
    if (end.kind !== "done") {
      const row = {
        ...base,
        reason: `run ended as ${end.kind}${end.kind === "error" ? `: ${end.message}` : ""}`,
        startDamage: damageOf(startStats),
      };
      out(row);
      return { row };
    }
    const result = end.result;
    const full = (state: BuildState): Stats => {
      const spec = treeSpecOf(graph, state, extras);
      const applied = pob.setTree({ ...spec, level: LEVEL, weaponSetNodes: {} });
      return applied.stats;
    };
    const stats = full(result.state);
    const gaps = attributeGaps(stats);
    const spent = (state: BuildState) =>
      pointsOf(graph, state, [], new Set(), { extra: info.points.extra, free });
    const used = spent(result.state);
    const row = {
      ...base,
      ok: true,
      limitMs,
      seed,
      damage: damageOf(stats),
      damageKey: (stats.CombinedDPS ?? 0) > 0 ? "CombinedDPS" : "TotalDPS",
      life: stats.Life ?? null,
      ehp: stats.TotalEHP ?? null,
      passivePoints: used.passive.used,
      passiveMax: used.passive.max,
      ascendancyPoints: used.ascendancy.used,
      ascendancyMax: used.ascendancy.max,
      requirementsMet: gaps.str + gaps.dex + gaps.int === 0,
      gaps,
      evaluations: result.evaluations,
      wallMs,
      preparingMs: Math.round((searchingAt ?? startedAt) - startedAt),
      stopReason: result.stopReason,
      startDamage: damageOf(startStats),
      searchReportedDamage: damageOf(result.stats),
      verified: Object.is(damageOf(stats), damageOf(result.stats)),
      supports: info.supports.map((s) => s.name),
      proposals: (result.candidates ?? []).map((c) => {
        const s = full(c.state);
        return {
          kind: c.kind,
          damage: damageOf(s),
          ehp: s.TotalEHP ?? null,
          points: spent(c.state).passive.used,
        };
      }),
      refused: counters.refused,
      refusedReasons: counters.reasons,
    };
    // the proposals' calculations replaced the engine's tree; put the chosen one back for the caller
    if (keepBuild) full(result.state);
    out(row);
    return { row, state: result.state, info };
  }

  const skillName = env.CLASSM_SKILL as string;
  const classNames = (): string[] => {
    const wanted = env.CLASSM_CLASSES ? list(env.CLASSM_CLASSES, "") : null;
    return graph.classes.map((c) => c.name).filter((n) => !wanted || wanted.includes(n));
  };

  async function skillId(pob: PobEngine): Promise<string> {
    const found = pob.listSkills().find((s) => s.name === skillName);
    if (!found) throw new Error(`no skill named ${skillName}`);
    return found.id;
  }

  it.skipIf(!env.CLASSM_DISCOVER)("discover usable skills", async () => {
    const pob = await engine();
    const names = list(env.CLASSM_CANDIDATES, "");
    const all = pob.listSkills();
    const picked = all.filter((s) => (names.length === 0 ? true : names.includes(s.name)));
    const usable = new Set(pob.usableSkills(picked.map((s) => s.id)));
    for (const s of picked)
      out({
        what: "discover",
        name: s.name,
        id: s.id,
        usable: usable.has(s.id),
        minLevel: s.minLevel,
        tags: s.tags,
        weapons: s.weaponTypes,
        attribute: s.attribute,
      });
    out({ what: "classes", classes: graph.classes.map((c) => c.name) });
  });

  /**
   * Part E (CLASSM_E=1, CLASSM_TAG=<label>): the cases where the search stopped early or differed between seeds, one fresh
   * engine each. Rows carry `part: "E"` and `tag`.
   */
  describe.skipIf(!env.CLASSM_E)("E: early finish cases", () => {
    const cases: {
      skill: string;
      className: string;
      ascendancyName: string;
      limit: number;
      seeds: number[];
    }[] = [
      { skill: "Boneshatter", className: "Monk", ascendancyName: "", limit: 20000, seeds: [1] },
      { skill: "Boneshatter", className: "Monk", ascendancyName: "Martial Artist", limit: 20000, seeds: [1] },
      { skill: "Boneshatter", className: "Monk", ascendancyName: "Invoker", limit: 20000, seeds: [1] },
      {
        skill: "Boneshatter",
        className: "Monk",
        ascendancyName: "Acolyte of Chayula",
        limit: 20000,
        seeds: [1],
      },
      {
        skill: "Lightning Arrow",
        className: "Huntress",
        ascendancyName: "Spirit Walker",
        limit: 20000,
        seeds: [1],
      },
      { skill: "Fireball", className: "Warrior", ascendancyName: "", limit: 10000, seeds: [1, 2, 3] },
      { skill: "Fireball", className: "Mercenary", ascendancyName: "", limit: 10000, seeds: [1, 2, 3] },
    ];
    const only = env.CLASSM_E_ONLY ? list(env.CLASSM_E_ONLY, "") : null;
    it("E: run the cases", async () => {
      for (const c of cases) {
        if (only && !only.includes(`${c.className}${c.ascendancyName ? `:${c.ascendancyName}` : ""}`))
          continue;
        const pob = await engine();
        const found = pob.listSkills().find((x) => x.name === c.skill);
        if (!found) throw new Error(`no skill named ${c.skill}`);
        for (const seed of c.seeds) {
          await measure(
            pob,
            {
              part: "E",
              tag: env.CLASSM_TAG ?? "",
              skill: c.skill,
              className: c.className,
              ascendancyName: c.ascendancyName,
            },
            {
              className: c.className,
              ...(c.ascendancyName ? { ascendancyName: c.ascendancyName } : {}),
              skill: found.id,
            },
            c.limit,
            seed,
          );
        }
      }
    });
  });

  describe.skipIf(!env.CLASSM_SKILL)(skillName, () => {
    if (parts.includes("A")) {
      it("A: every class, every time limit", async () => {
        for (const className of classNames()) {
          const pob = await engine();
          const skill = await skillId(pob);
          for (const limit of limits) {
            await measure(
              pob,
              { part: "A", skill: skillName, className, ascendancyName: "" },
              { className, skill },
              limit,
              1,
            );
          }
        }
      });
    }

    if (parts.includes("B")) {
      it("B: the shortest limit repeated", async () => {
        for (const className of classNames()) {
          const pob = await engine();
          const skill = await skillId(pob);
          // repeat 1 is the same run as part A's (seed 1); the repeats differ by seed (and by the machine's load)
          for (let r = 1; r <= repeats; r++) {
            await measure(
              pob,
              { part: "B", skill: skillName, className, ascendancyName: "", repeat: r },
              { className, skill },
              repeatLimit,
              r,
            );
          }
        }
      });
    }

    if (parts.includes("C")) {
      it("C: the ascendancies of the best classes", async () => {
        const longest = Math.max(...limits);
        const rows = readRows().filter(
          (r) => r.part === "A" && r.skill === skillName && r.ok === true && r.limitMs === longest,
        ) as { className: string; damage: number }[];
        const best = [...rows].sort((a, b) => b.damage - a.damage).slice(0, top);
        expect(best.length).toBeGreaterThan(0);
        for (const { className } of best) {
          const ci = classIndexOf(className);
          const names = graph.ascendancies
            .filter((a) => a.classIndex === ci && a.released)
            .flatMap((a) => a.name ?? []);
          const pob = await engine();
          const skill = await skillId(pob);
          for (const ascendancyName of names) {
            await measure(
              pob,
              { part: "C", skill: skillName, className, ascendancyName },
              { className, ascendancyName, skill },
              ascLimit,
              1,
            );
          }
        }
      });
    }

    if (parts.includes("D")) {
      it("D: the supports re-chosen on the optimised tree of the best class", async () => {
        const longest = Math.max(...limits);
        const rows = readRows().filter(
          (r) => r.part === "A" && r.skill === skillName && r.ok === true && r.limitMs === longest,
        ) as { className: string; damage: number }[];
        const best = [...rows].sort((a, b) => b.damage - a.damage)[0];
        expect(best).toBeDefined();
        const className = (best as { className: string }).className;
        const pob = await engine();
        const skill = await skillId(pob);
        const made = await measure(
          pob,
          { part: "D", skill: skillName, className, ascendancyName: "" },
          { className, skill },
          longest,
          1,
          true,
        );
        if (!made.state || !made.info) return;
        const before = made.row.damage as number;
        const t = performance.now();
        let again: NewBuildInfo;
        try {
          again = pob.setSupports([]);
        } catch (e) {
          out({
            part: "D",
            skill: skillName,
            className,
            what: "supports",
            ok: false,
            reason: String(e).split("\n")[0],
          });
          return;
        }
        out({
          part: "D",
          skill: skillName,
          className,
          what: "supports",
          ok: true,
          setSupportsMs: Math.round(performance.now() - t),
          damageBefore: before,
          damageAfter: damageOf(again.stats),
          ehpBefore: made.row.ehp,
          ehpAfter: again.stats.TotalEHP ?? null,
          supportsBefore: made.info.supports.map((s) => s.name),
          supportsAfter: again.supports.map((s) => s.name),
          nodesAfter: again.nodes.length,
        });
      });
    }
  });
});
