/**
 * Geometry of the connections as one triangle mesh, free of PixiJS.
 *
 * Export 0.5.5 has three kinds of connection:
 * - straight lines (no `orbit`),
 * - arcs with `orbit`, `orbitX`, `orbitY`: (orbitX, orbitY) is the centre, both ends lie on the
 *   circle (measured: distance to the centre equals the orbit radius for all 1,735), and the arc
 *   is always the shorter one (all sweeps are below 180 degrees),
 * - 143 connections with `orbit` but no centre. All of them have `orbit` 0, and most join nodes
 *   of different groups or different orbits, so no circle passes through both ends; they are
 *   drawn as straight lines.
 *
 * Each vertex carries its point on the centre line, a signed unit normal and a colour. The
 * vertex shader pushes it out along the normal by half the line width, with a minimum width
 * in screen pixels, so the mesh never has to be rebuilt when the camera changes.
 */
import type { GraphEdge, TreeGraph } from "../model";

/** Maximum angle per straight piece of an arc. */
export const ARC_STEP = Math.PI / 36;

/** Flat [x0, y0, x1, y1, ...] of the centre line of one connection. */
export function edgePolyline(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  center?: { x: number; y: number },
): number[] {
  if (!center) return [ax, ay, bx, by];
  const ra = Math.hypot(ax - center.x, ay - center.y);
  const rb = Math.hypot(bx - center.x, by - center.y);
  if (ra < 1e-6 || rb < 1e-6) return [ax, ay, bx, by];
  const r = (ra + rb) / 2;
  const a0 = Math.atan2(ay - center.y, ax - center.x);
  const a1 = Math.atan2(by - center.y, bx - center.x);
  let sweep = a1 - a0;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  while (sweep < -Math.PI) sweep += 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / ARC_STEP));
  const out = [ax, ay];
  for (let i = 1; i < steps; i++) {
    const a = a0 + (sweep * i) / steps;
    out.push(center.x + Math.cos(a) * r, center.y + Math.sin(a) * r);
  }
  out.push(bx, by);
  return out;
}

export function centerOf(edge: GraphEdge): { x: number; y: number } | undefined {
  return edge.orbitX !== undefined && edge.orbitY !== undefined
    ? { x: edge.orbitX, y: edge.orbitY }
    : undefined;
}

export interface EdgeMesh {
  /** Centre-line point per vertex. */
  readonly positions: Float32Array;
  /** Signed unit normal per vertex. */
  readonly normals: Float32Array;
  /** RGBA bytes per vertex (premultiplied). */
  readonly colors: Uint8Array;
  readonly indices: Uint32Array;
  /** Per graph edge: first vertex, or -1 when the edge is not drawn. */
  readonly vertexStart: Int32Array;
  readonly vertexCount: Uint32Array;
}

/** Builds the mesh of all drawn edges. `drawn(i)` decides per graph edge. */
export function buildEdgeMesh(graph: TreeGraph, drawn: (edge: GraphEdge) => boolean): EdgeMesh {
  const lines: (number[] | null)[] = graph.edges.map((e) => {
    if (!drawn(e)) return null;
    const a = graph.nodes[e.from];
    const b = graph.nodes[e.to];
    if (!a || !b) return null;
    return edgePolyline(a.x, a.y, b.x, b.y, centerOf(e));
  });
  let vertices = 0;
  let triangles = 0;
  for (const l of lines) {
    if (!l) continue;
    const points = l.length / 2;
    vertices += points * 2;
    triangles += (points - 1) * 2;
  }
  const positions = new Float32Array(vertices * 2);
  const normals = new Float32Array(vertices * 2);
  const colors = new Uint8Array(vertices * 4);
  const indices = new Uint32Array(triangles * 3);
  const vertexStart = new Int32Array(graph.edges.length).fill(-1);
  const vertexCount = new Uint32Array(graph.edges.length);
  let v = 0;
  let t = 0;
  lines.forEach((l, e) => {
    if (!l) return;
    const points = l.length / 2;
    vertexStart[e] = v;
    vertexCount[e] = points * 2;
    for (let p = 0; p < points; p++) {
      const x = l[p * 2] as number;
      const y = l[p * 2 + 1] as number;
      // Normal: average of the neighbouring segment directions, turned by 90 degrees.
      const px = l[Math.max(0, p - 1) * 2] as number;
      const py = l[Math.max(0, p - 1) * 2 + 1] as number;
      const nx = l[Math.min(points - 1, p + 1) * 2] as number;
      const ny = l[Math.min(points - 1, p + 1) * 2 + 1] as number;
      let dx = nx - px;
      let dy = ny - py;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      for (const side of [1, -1]) {
        positions[v * 2] = x;
        positions[v * 2 + 1] = y;
        normals[v * 2] = -dy * side;
        normals[v * 2 + 1] = dx * side;
        v++;
      }
    }
    const base = vertexStart[e] as number;
    for (let p = 0; p < points - 1; p++) {
      const i = base + p * 2;
      indices.set([i, i + 1, i + 2, i + 1, i + 3, i + 2], t);
      t += 6;
    }
  });
  return { positions, normals, colors, indices, vertexStart, vertexCount };
}

/** Writes one RGBA colour into all vertices of edge `e`. Returns false when the edge is not drawn. */
export function paintEdge(
  mesh: EdgeMesh,
  e: number,
  rgba: readonly [number, number, number, number],
): boolean {
  const start = mesh.vertexStart[e] ?? -1;
  if (start < 0) return false;
  const end = start + (mesh.vertexCount[e] as number);
  for (let v = start; v < end; v++) mesh.colors.set(rgba, v * 4);
  return true;
}
