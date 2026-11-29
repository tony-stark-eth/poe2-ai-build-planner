/**
 * Measures how the WebAssembly memory of one engine grows with its work, on the reference builds under Node. Not part of
 * the normal test run: it needs the real tree export, a PoB2 clone and minutes of time.
 *
 *   MEASURE_MEMORY=1 TREE_EXPORT=<data.json> POB2_CLONE=<clone> MEASURE_OUT=<file.jsonl> \
 *   node --stack-size=4000 node_modules/vitest/vitest.mjs run --pool=forks --testTimeout=3600000 \
 *     src/optimizer/memory-measure.test.ts
 *
 * Per build (a fresh engine each): memory after the load; then 200 `setTree` calls (MEASURE_SETTREES) with changing trees (the build minus one
 * branch, a different branch each time); then 2,000 candidates through `evaluateMany` in batches of 50 (a branch removed,
 * or added back to a reduced tree); then 5 `nodePower` calls and 20 more `loadBuild` calls. One JSON line per 100 steps
 * with the WebAssembly memory and the memory the Lua state itself uses, MB.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import type { PobEngine } from "../engine/host";
import type { NodeChange, TreeSpec } from "../engine/protocol";
import { mapBuildInfo, treeSpecOf } from "../engine/session";
import { type BuildState, deallocationPreview } from "../tree/build";
import { buildGraph, type TreeGraph } from "../tree/model";

const env = process.env;
const enabled = Boolean(env.MEASURE_MEMORY && env.TREE_EXPORT && env.POB2_CLONE && env.MEASURE_OUT);
const dir = join(__dirname, "../../engine/reference");
const BUILDS = ["mercenary-gemling-1", "mercenary-gemling-2", "druid-oracle"];
const builds = env.MEASURE_BUILD ? env.MEASURE_BUILD.split(",") : BUILDS;
const mb = (bytes: number): number => Math.round(bytes / 1048576);
const out = (row: Record<string, unknown>): void => {
  const line = JSON.stringify(row);
  appendFileSync(env.MEASURE_OUT as string, `${line}\n`);
  process.stdout.write(`${line}\n`);
};

describe.skipIf(!enabled)("memory of one engine under work", () => {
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

  for (const name of builds) {
    it(name, async () => {
      const pob = await engine();
      const row = (step: string, n: number) =>
        out({
          build: name,
          variant: env.MEASURE_VARIANT ?? "A",
          step,
          n,
          wasmMB: mb(pob.engine.memoryBytes()),
          luaMB: mb(pob.engine.luaKb() * 1024),
        });
      row("start", 0);
      // collector variants: A today, B pause 100 from the start, C as B plus a full collection after each setTree and
      // loadBuild, D as B with step multiplier 400
      const variant = env.MEASURE_VARIANT ?? "A";
      const pause = { A: 0, E: 200, F: 150 }[variant] ?? 100;
      if (pause > 0) pob.engine.run(`collectgarbage("setpause", ${pause})`, "variant");
      if (variant === "D") pob.engine.run('collectgarbage("setstepmul", 400)', "variant");
      const fullGc = (): void => {
        if (variant === "C") pob.engine.run("collectgarbage()", "variant");
      };
      const xml = readFileSync(join(dir, `${name}.xml`), "utf8");
      const info = pob.loadBuild(xml);
      fullGc();
      row("load", 1);

      const inSets = new Set(Object.values(info.weaponSetNodes).flat());
      const mapped = mapBuildInfo(graph, {
        ...info,
        nodes: info.nodes.filter((id) => !inSets.has(id)),
        weaponSetNodes: {},
      });
      if ("error" in mapped) throw new Error(mapped.error);
      const extras = [
        ...new Set([
          ...mapped.detached.map((i) => graph.nodes[i]?.id as number),
          ...mapped.hidden.map((i) => (i >= 0 && graph.nodes[i] ? graph.nodes[i].id : i)),
          ...inSets,
        ]),
      ];
      const fixed = new Set<number>(mapped.detached);
      for (const id of extras) {
        const i = graph.indexById.get(id);
        if (i !== undefined) fixed.add(i);
      }
      const base: BuildState = mapped.state;
      const specOf = (state: BuildState): TreeSpec => {
        const spec = treeSpecOf(graph, state, extras);
        const present = new Set(spec.nodes);
        return {
          ...spec,
          level: info.level,
          weaponSetNodes: Object.fromEntries(
            Object.entries(info.weaponSetNodes).map(([set, ids]) => [
              set,
              ids.filter((id) => present.has(id)),
            ]),
          ),
        };
      };
      // the branches that can go: one allocated node of the passive tree with what hangs on it, at most 6 nodes
      const groups: number[][] = [];
      for (const i of base.allocated) {
        if (fixed.has(i) || graph.nodes[i]?.ascendancy !== -1) continue;
        const group = [...deallocationPreview(graph, base, i)];
        if (group.length > 0 && group.length <= 6 && !group.some((g) => fixed.has(g))) groups.push(group);
      }
      expect(groups.length).toBeGreaterThan(20);
      const without = (group: readonly number[]): BuildState => ({
        ...base,
        allocated: new Set([...base.allocated].filter((i) => !group.includes(i))),
        attributes: new Map([...base.attributes].filter(([i]) => !group.includes(i))),
      });
      const idsOf = (group: readonly number[]): number[] => group.map((i) => graph.nodes[i]?.id as number);

      let setTreeMs = 0;
      const setTrees = Number(env.MEASURE_SETTREES ?? 200);
      for (let k = 1; k <= setTrees; k++) {
        const t0 = performance.now();
        const result = pob.setTree(specOf(without(groups[k % groups.length] as number[])));
        fullGc();
        setTreeMs += performance.now() - t0;
        expect(result.unknownNodes).toEqual([]);
        if (k % 100 === 0 || (k < 100 && k % 10 === 0)) row("setTree", k);
      }
      out({ build: name, variant, step: "setTreeMs", mean: Math.round((setTreeMs / setTrees) * 10) / 10 });
      // evaluations against the full build, and against a reduced one (adds)
      pob.setTree(specOf(base));
      row("setTree-base", 201);
      const removeAll = (n: number): NodeChange[] =>
        Array.from({ length: n }, (_, k) => ({
          add: [],
          remove: idsOf(groups[k % groups.length] as number[]),
        }));
      let done = 0;
      const evalStart = performance.now();
      let refused = 0;
      while (done < 1000) {
        const answer = pob.evaluateMany(removeAll(50));
        refused += answer.results.filter((r) => r === null).length;
        done += 50;
        if (done % 100 === 0) row("evaluateMany-remove", done);
      }
      const group = groups[0] as number[];
      pob.setTree(specOf(without(group)));
      while (done < 2000) {
        const answer = pob.evaluateMany(
          Array.from({ length: 50 }, (_, k) => ({
            add: idsOf(group).slice(0, 1 + (k % group.length)),
            remove: [],
          })),
        );
        refused += answer.results.filter((r) => r === null).length;
        done += 50;
        if (done % 100 === 0) row("evaluateMany-add", done);
      }
      out({
        build: name,
        variant,
        step: "candidateMs",
        mean: Math.round(((performance.now() - evalStart) / 2000) * 1000) / 1000,
      });
      out({ build: name, step: "refused", n: refused });
      for (let k = 1; k <= 5; k++) pob.nodePower("TotalDPS");
      row("nodePower", 5);
    });
  }
});
