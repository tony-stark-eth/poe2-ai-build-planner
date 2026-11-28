import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport } from "../data/tree-format";
import { buildGraph, type TreeGraph } from "../tree/model";

/**
 * The passive nodes PoB2 holds for the reference builds (ids written by `build.sh engine-ids`) must all exist in the
 * app's tree, built from the real export. Runs only with TREE_EXPORT=/path/to/data.json.
 */
const file = process.env.TREE_EXPORT;
const dir = join(__dirname, "../../engine/reference");

describe.skipIf(!file)("reference build nodes in the app's tree", () => {
  let graph: TreeGraph;
  beforeAll(() => {
    graph = buildGraph(parseTreeExport(JSON.parse(readFileSync(file as string, "utf8"))));
  });
  const lists = readdirSync(dir)
    .filter((f) => f.endsWith(".nodes.json"))
    .map((f) => ({
      name: f,
      nodes: (JSON.parse(readFileSync(join(dir, f), "utf8")) as { nodes: number[] }).nodes,
    }));

  it("has the id lists of the three reference builds", () => {
    expect(lists).toHaveLength(3);
    for (const l of lists) expect(l.nodes.length, l.name).toBeGreaterThan(100);
  });

  for (const l of lists) {
    it(`${l.name}: every node id exists in the tree graph`, () => {
      const missing = l.nodes.filter((id) => !graph.indexById.has(id));
      expect(missing).toEqual([]);
    });
  }
});
