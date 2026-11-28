import { describe, expect, it } from "vitest";
import fixture from "../../../tests/fixtures/tree.json";
import type { TreeExport } from "../../data/tree-format";
import { buildGraph } from "../model";
import { ARC_STEP, buildEdgeMesh, centerOf, edgePolyline, paintEdge } from "./edges";

const points = (flat: number[]) => {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push({ x: flat[i] as number, y: flat[i + 1] as number });
  return out;
};

describe("connection geometry", () => {
  it("a connection without centre is a straight line", () => {
    expect(edgePolyline(0, 0, 100, 50)).toEqual([0, 0, 100, 50]);
  });

  it("an arc keeps every point on the circle and starts and ends at the nodes", () => {
    const c = { x: 0, y: 0 };
    const flat = edgePolyline(100, 0, 0, 100, c);
    const pts = points(flat);
    expect(pts[0]).toEqual({ x: 100, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 0, y: 100 });
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 6);
    // Quarter circle: ceil((pi / 2) / step) pieces.
    expect(pts.length - 1).toBe(Math.ceil(Math.PI / 2 / ARC_STEP));
  });

  it("takes the shorter way round, also across the -180/180 degree seam", () => {
    const c = { x: 0, y: 0 };
    // From 170 to -170 degrees: the short arc passes 180 degrees (negative x side).
    const a = (deg: number) => [Math.cos((deg * Math.PI) / 180) * 50, Math.sin((deg * Math.PI) / 180) * 50];
    const [ax, ay] = a(170) as [number, number];
    const [bx, by] = a(-170) as [number, number];
    const pts = points(edgePolyline(ax, ay, bx, by, c));
    for (const p of pts) expect(p.x).toBeLessThan(-49);
    // 20 degrees: a handful of pieces, not the long way round.
    expect(pts.length).toBeLessThanOrEqual(6);
  });

  it("falls back to a straight line when an end sits on the centre", () => {
    expect(edgePolyline(0, 0, 10, 0, { x: 0, y: 0 })).toEqual([0, 0, 10, 0]);
  });

  it("uses orbitX and orbitY as the centre", () => {
    expect(centerOf({ from: 0, to: 1, orbit: 3, orbitX: 5, orbitY: 6 })).toEqual({ x: 5, y: 6 });
    expect(centerOf({ from: 0, to: 1, orbit: 0 })).toBeUndefined();
  });

  it("builds one mesh with two vertices per point and paints edges by range", () => {
    const graph = buildGraph(fixture as unknown as TreeExport);
    const mesh = buildEdgeMesh(graph, () => true);
    const drawn = graph.edges.length;
    let vertices = 0;
    graph.edges.forEach((_, e) => {
      expect(mesh.vertexStart[e]).toBeGreaterThanOrEqual(0);
      vertices += mesh.vertexCount[e] as number;
    });
    expect(mesh.positions.length).toBe(vertices * 2);
    expect(mesh.colors.length).toBe(vertices * 4);
    expect(drawn).toBe(5);
    // Normals are unit length and the two sides point in opposite directions.
    for (let v = 0; v < vertices; v += 2) {
      const nx = mesh.normals[v * 2] as number;
      const ny = mesh.normals[v * 2 + 1] as number;
      expect(Math.hypot(nx, ny)).toBeCloseTo(1);
      expect(mesh.normals[v * 2 + 2]).toBeCloseTo(-nx);
      expect(mesh.normals[v * 2 + 3]).toBeCloseTo(-ny);
    }
    for (const i of mesh.indices) expect(i).toBeLessThan(vertices);
    expect(paintEdge(mesh, 0, [1, 2, 3, 4])).toBe(true);
    const start = mesh.vertexStart[0] as number;
    expect([...mesh.colors.slice(start * 4, start * 4 + 4)]).toEqual([1, 2, 3, 4]);
  });

  it("leaves out edges that are not drawn", () => {
    const graph = buildGraph(fixture as unknown as TreeExport);
    const mesh = buildEdgeMesh(graph, (e) => e.orbit === undefined);
    const skipped = graph.edges.findIndex((e) => e.orbit !== undefined);
    expect(mesh.vertexStart[skipped]).toBe(-1);
    expect(paintEdge(mesh, skipped, [1, 1, 1, 1])).toBe(false);
  });
});
