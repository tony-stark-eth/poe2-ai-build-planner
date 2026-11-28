import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { parseTreeExport, type TreeExport } from "../../data/tree-format";
import { buildGraph, type TreeGraph } from "../model";
import { buildEdgeMesh, centerOf, edgePolyline } from "./edges";
import { createHitGrid, hitTest } from "./hit-grid";
import { RADIUS, shapeOf } from "./looks";

/** Runs only with `TREE_EXPORT=/path/to/data.json`; CI has no game data. */
const file = process.env.TREE_EXPORT;

describe.skipIf(!file)("drawing the real tree export", () => {
  let raw: TreeExport;
  let graph: TreeGraph;
  beforeAll(() => {
    raw = parseTreeExport(JSON.parse(readFileSync(file as string, "utf8")));
    graph = buildGraph(raw);
  });

  it("arcs with a centre: both ends on the circle, sweep below 180 degrees", () => {
    let arcs = 0;
    for (const e of graph.edges) {
      const c = centerOf(e);
      if (!c) continue;
      arcs++;
      const a = graph.nodes[e.from];
      const b = graph.nodes[e.to];
      if (!a || !b) throw new Error("edge without nodes");
      const ra = Math.hypot(a.x - c.x, a.y - c.y);
      const rb = Math.hypot(b.x - c.x, b.y - c.y);
      expect(Math.abs(ra - rb)).toBeLessThan(1);
      const sweep = Math.abs(
        ((Math.atan2(b.y - c.y, b.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x) + 3 * Math.PI) %
          (2 * Math.PI)) -
          Math.PI,
      );
      expect(sweep).toBeLessThan(Math.PI);
      const line = edgePolyline(a.x, a.y, b.x, b.y, c);
      expect(line.length).toBeGreaterThan(4);
    }
    expect(arcs).toBe(1735);
  });

  it("connections with orbit but no centre all have orbit 0 and are drawn straight", () => {
    const orbitOnly = raw.edges.filter((e) => e.orbit !== undefined && e.orbitX === undefined);
    expect(orbitOnly).toHaveLength(143);
    expect(new Set(orbitOnly.map((e) => e.orbit))).toEqual(new Set([0]));
    const straight = graph.edges.filter((e) => e.orbit !== undefined && centerOf(e) === undefined);
    for (const e of straight) {
      const a = graph.nodes[e.from];
      const b = graph.nodes[e.to];
      if (a && b) expect(edgePolyline(a.x, a.y, b.x, b.y, centerOf(e))).toHaveLength(4);
    }
  });

  it("mesh stays small enough to repaint in one go", () => {
    const mesh = buildEdgeMesh(graph, () => true);
    const vertices = mesh.positions.length / 2;
    expect(vertices).toBeLessThan(200_000);
  });

  it("every drawn node is found at its own position", () => {
    const shapes = graph.nodes.map(shapeOf);
    const grid = createHitGrid(
      graph.nodes.map((n, i) => {
        const s = shapes[i];
        return s ? { x: n.x, y: n.y, radius: RADIUS[s] } : null;
      }),
    );
    let drawn = 0;
    let own = 0;
    graph.nodes.forEach((n, i) => {
      if (!shapes[i]) return;
      drawn++;
      const hit = hitTest(grid, n.x, n.y, 0);
      expect(hit).toBeGreaterThanOrEqual(0);
      if (hit === i) own++;
    });
    // Some nodes share a position in the export (for example stacked options); all others are their own hit.
    expect(own / drawn).toBeGreaterThan(0.99);
  });
});
