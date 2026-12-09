/**
 * Measures what the filling of free points does with `OPTIMISE_BUDGET` on the real PoB2 engine under Node: the three made builds
 * of `budget-measure.test.ts` (empty trees), the Infernalist Witch with Raging Spirits at level 100 with helper skills, and the
 * three reference builds of `budget-filled-measure.test.ts` (ten points movable). Goal damage, several proposals, one search
 * each (no rounds). One JSON line per run to `MEASURE_OUT`: figures, points spent of the most, the filling's report and trees.
 * Not part of the normal test run.
 *
 *   MEASURE_FILL=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> [FILL_LABEL=<name>] \
 *     node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks src/optimizer/fill-measure.test.ts
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { Stats } from "../engine/protocol";
import { mapBuildInfo } from "../engine/session";
import { type BuildState, points, setLevel } from "../tree/build";
import { buildGraph } from "../tree/model";
import { pointsOf } from "../tree/rules";
import { OPTIMISE_BUDGET } from "./budget";
import { createMade, poolOver, startEngine } from "./measure-helpers";
import { createOptimiserRun, type RunOptions } from "./run";

const env = process.env;
const enabled = Boolean(env.MEASURE_FILL && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const dir = join(__dirname, "../../engine/reference");

const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line.slice(0, 1200)}\n`);
};
const damageOf = (s: Stats): number | null => ((s.CombinedDPS ?? 0) > 0 ? s.CombinedDPS : s.TotalDPS);

describe.skipIf(!enabled)("what the filling spends", () => {
  it("measures seven builds", { timeout: 6 * 60 * 60 * 1000 }, async () => {
    const graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(env.TREE_EXPORT as string, "utf8"))));
    const clone = env.POB2_CLONE as string;

    const runOnce = async (
      label: string,
      pob: PobEngine,
      base: BuildState,
      count: (s: BuildState) => { passive: [number, number]; ascendancy: [number, number] },
      options: Omit<RunOptions, "goal" | "budget" | "candidates" | "meetRequirements" | "seed">,
    ) => {
      const { pool } = poolOver(pob);
      const run = createOptimiserRun({ pool, graph });
      const t0 = performance.now();
      await run.start(base, {
        goal: "damage",
        candidates: true,
        meetRequirements: true,
        seed: 1,
        budget: OPTIMISE_BUDGET,
        ...options,
      });
      const end = run.state.value;
      if (end.kind !== "done") throw new Error(`${label} ended as ${end.kind}`);
      const r = end.result;
      out({
        what: "run",
        version: env.FILL_LABEL ?? "",
        label,
        damage: damageOf(r.stats),
        ehp: r.stats.TotalEHP,
        points: count(r.state),
        fill: r.fill ?? null,
        cleanup: r.cleanup ?? null,
        trees: r.evaluations,
        seconds: Math.round((performance.now() - t0) / 100) / 10,
      });
    };

    // made builds, empty trees
    const made = [
      {
        label: "Witch 60 Raging Spirits",
        request: { className: "Witch", level: 60, skill: "Raging Spirits", gear: "typical" },
      },
      {
        label: "Sorceress 100 Arc",
        request: { className: "Sorceress", level: 100, skill: "Arc", gear: "typical" },
      },
      {
        label: "Witch 100 Infernalist Raging Spirits, helpers",
        request: {
          className: "Witch",
          ascendancyName: "Infernalist",
          level: 100,
          skill: "Raging Spirits",
          gear: "typical",
          companions: true,
        },
      },
    ] as const;
    const warrior = await startEngine(clone);
    const maces = warrior
      .listSkills()
      .filter((s) => s.weaponTypes.some((w) => /mace/i.test(w)) && s.minLevel <= 90);
    const usable = new Set(warrior.usableSkills(maces.map((s) => s.id)));
    const mace = maces.find((s) => usable.has(s.id));
    if (!mace) throw new Error("no usable mace skill");
    const all = [
      ...made.map((m) => ({ ...m, pob: null as PobEngine | null })),
      {
        label: `Warrior 90 ${mace.name}`,
        request: { className: "Warrior", level: 90, skill: mace.name, gear: "typical" } as const,
        pob: warrior,
      },
    ];
    const only = env.FILL_ONLY;
    for (const m of all) {
      if (only && !m.label.startsWith(only)) continue;
      const pob = m.pob ?? (await startEngine(clone));
      const build = createMade(graph, pob, { ...m.request });
      const { info, mapped } = build;
      const free = new Set(info.points.freeNodes.flatMap((id) => graph.indexById.get(id) ?? []));
      const pointsFor = (s: BuildState) =>
        pointsOf(graph, s, [], new Set(), { extra: info.points.extra, free });
      const start = pointsFor(mapped.state);
      await runOnce(
        m.label,
        pob,
        mapped.state,
        (s) => {
          const p = pointsFor(s);
          return {
            passive: [p.passive.used, p.passive.max],
            ascendancy: [p.ascendancy.used, p.ascendancy.max],
          };
        },
        {
          redistributable: 0,
          locked: new Set<number>(mapped.detached),
          limits: { passive: start.passive.max, ascendancy: start.ascendancy.max },
        },
      );
    }

    // the reference builds, as `budget-filled-measure.test.ts` loads them
    for (const name of ["mercenary-gemling-1", "mercenary-gemling-2", "druid-oracle"]) {
      if (only && !name.startsWith(only)) continue;
      const pob = await startEngine(clone);
      const info = pob.loadBuild(readFileSync(join(dir, `${name}.xml`), "utf8"));
      const inSets = new Set(Object.values(info.weaponSetNodes).flat());
      const mapped = mapBuildInfo(graph, {
        ...info,
        nodes: info.nodes.filter((id) => !inSets.has(id)),
        weaponSetNodes: {},
      });
      if ("error" in mapped) throw new Error(mapped.error);
      const lockedGroups = Object.values(info.weaponSetNodes).map(
        (ids) =>
          new Set(ids.map((id) => graph.indexById.get(id)).filter((i): i is number => i !== undefined)),
      );
      const locked = new Set<number>(mapped.detached);
      for (const id of [
        ...mapped.hidden.map((i) => (i >= 0 && graph.nodes[i] ? graph.nodes[i].id : i)),
        ...inSets,
      ]) {
        const i = graph.indexById.get(id);
        if (i !== undefined) locked.add(i);
      }
      const [used, , w1, w2, , max] = pob.engine.call("countPoints").split(",").map(Number) as number[];
      const freePts = (max as number) - ((used as number) - Math.min(w1 as number, w2 as number));
      const state = setLevel(
        mapped.state,
        Math.max(1, Math.min(100, freePts + points(graph, mapped.state).passive.used - 23)),
      );
      await runOnce(
        name,
        pob,
        state,
        (s) => {
          const p = points(graph, s);
          return {
            passive: [p.passive.used, p.passive.max],
            ascendancy: [p.ascendancy.used, p.ascendancy.max],
          };
        },
        { redistributable: 10, locked, lockedGroups },
      );
    }
  });
});
