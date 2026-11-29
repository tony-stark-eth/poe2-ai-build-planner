import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import { buildGraph, type TreeGraph } from "../tree/model";
import { pointsOf } from "../tree/rules";
import { type BuildInfo, STAT_KEYS, type Stats } from "./protocol";
import { mapBuildInfo } from "./session";

/**
 * Imports the node lists of the reference builds into the app's tree (the real export): every node is either
 * allocated or listed as extra. Runs only with TREE_EXPORT=/path/to/data.json; prints the counts per build.
 */
const file = process.env.TREE_EXPORT;
const dir = join(__dirname, "../../engine/reference");

interface PobPoints {
  passiveUsed: number;
  passiveMax: number;
  ascendancyUsed: number;
  extra: number;
  freeNodes: number[];
}

const attr = (xml: string, name: string) =>
  new RegExp(`<Build [^>]*\\b${name}="([^"]*)"`).exec(xml)?.[1] ?? "";
const weaponSets = (xml: string): Record<string, number[]> => {
  const out: Record<string, number[]> = {};
  for (const set of ["1", "2"]) {
    const m = new RegExp(`<WeaponSet${set} nodes="([^"]*)"`).exec(xml);
    if (m?.[1]) out[set] = m[1].split(",").map(Number);
  }
  return out;
};

describe.skipIf(!file)("importing the reference builds into the real tree", () => {
  let graph: TreeGraph;
  beforeAll(() => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(file as string, "utf8"))));
  });
  const names = readdirSync(dir)
    .filter((f) => f.endsWith(".nodes.json"))
    .map((f) => f.replace(".nodes.json", ""));

  it("has the three reference builds", () => expect(names).toHaveLength(3));

  for (const name of names) {
    it(`${name}: every node is connected, detached (drawn) or hidden`, () => {
      const xml = readFileSync(join(dir, `${name}.xml`), "utf8");
      const ids = (JSON.parse(readFileSync(join(dir, `${name}.nodes.json`), "utf8")) as { nodes: number[] })
        .nodes;
      const info: BuildInfo = {
        className: attr(xml, "className"),
        ascendancyName: attr(xml, "ascendClassName"),
        level: Number(attr(xml, "level")),
        nodes: ids,
        weaponSetNodes: weaponSets(xml),
        attributeChoices: {},
        skillGroups: [],
        mainSkillGroup: 1,
        points: { extra: 0, freeNodes: [] },
        stats: Object.fromEntries(STAT_KEYS.map((k) => [k, 0])) as unknown as Stats,
      };
      const m = mapBuildInfo(graph, info);
      if ("error" in m) throw new Error(m.error);
      const shown = m.state.allocated.size;
      // PoB2's own count of the build (engine-ids writes it with CountAllocNodes and EstimatePlayerProgress)
      const pob = (JSON.parse(readFileSync(join(dir, `${name}.nodes.json`), "utf8")) as { points: PobPoints })
        .points;
      const engine = {
        extra: pob.extra,
        free: new Set(pob.freeNodes.flatMap((id) => graph.indexById.get(id) ?? [])),
      };
      const points = pointsOf(graph, m.state, m.weaponSets, new Set(m.detached), engine);
      const own = pointsOf(graph, m.state, m.weaponSets, new Set(m.detached));
      console.log(
        `${name}: ${ids.length} listed, ${shown} connected, ${m.detached.length} detached (drawn allocated), ${m.hidden.length} hidden, ${m.implied} implied starts, warnings ${JSON.stringify(m.warnings)}; passive ${points.passive.used}/${points.passive.max} (PoB2: ${pob.passiveUsed}/${pob.passiveMax}; without the engine's points ${own.passive.used}/${own.passive.max}), ascendancy ${points.ascendancy.used}/${points.ascendancy.max} (PoB2: ${pob.ascendancyUsed})`,
      );
      expect(shown + m.implied + m.detached.length + m.hidden.length).toBe(new Set(ids).size);
      expect(m.hidden).toEqual([]);
      expect(points.passive).toMatchObject({ used: pob.passiveUsed, max: pob.passiveMax });
      expect(points.ascendancy.used).toBe(pob.ascendancyUsed);
      expect(m.warnings).toEqual([]);
    });
  }
});
