import { describe, expect, it } from "vitest";
import fixture from "../../tests/fixtures/tree.json";
import { makeTree } from "../../tests/helpers/make-tree";
import { ix, makeWorld } from "../../tests/helpers/world";
import type { TreeExport } from "../data/tree-format";
import { buildGraph, canStep, forEachNeighbour } from "./model";

describe("buildGraph", () => {
  const graph = makeWorld();

  it("gives dense indices in the order of the ids, without the root", () => {
    expect(graph.count).toBe(graph.nodes.length);
    graph.nodes.forEach((n, i) => {
      expect(n.index).toBe(i);
      expect(graph.indexById.get(n.id)).toBe(i);
    });
    const ids = graph.nodes.map((n) => n.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(graph.indexById.has(Number.NaN)).toBe(false);
  });

  it("stores adjacency symmetrically in compressed form", () => {
    expect(graph.adjStart.length).toBe(graph.count + 1);
    expect(graph.adjTo.length).toBe(graph.edges.length * 2);
    for (let i = 0; i < graph.count; i++) {
      forEachNeighbour(graph, i, (j) => {
        const back: number[] = [];
        forEachNeighbour(graph, j, (k) => back.push(k));
        expect(back).toContain(i);
      });
    }
    const neighbours: number[] = [];
    forEachNeighbour(graph, ix(graph, 13), (j) => neighbours.push(graph.nodes[j]?.id ?? -1));
    expect(neighbours.sort((a, b) => a - b)).toEqual([11, 14, 60]);
  });

  it("maps node kinds and flags", () => {
    const node = (id: number) => graph.nodes[ix(graph, id)];
    expect(node(1)?.kind).toBe("classStart");
    expect(node(12)?.kind).toBe("keystone");
    expect(node(13)?.kind).toBe("notable");
    expect(node(60)?.kind).toBe("mastery");
    expect(node(10)?.kind).toBe("small");
    expect(node(14)?.attribute).toBe(true);
    expect(node(16)?.free).toBe(true);
    expect(node(40)?.ascendancyStart).toBe(true);
    expect(node(43)?.multipleChoiceParent).toBe(true);
    expect(node(44)?.multipleChoiceOption).toBe(true);
    expect(node(44)?.optionParent).toBe(ix(graph, 43));
    expect(node(71)?.grantedPassivePoints).toBe(1);
    expect(node(70)?.unlock).toEqual([ix(graph, 12)]);
  });

  it("marks placeholders and masteries as not walkable", () => {
    for (const id of [80, 81, 50, 51, 60]) {
      const expected = id === 81;
      expect(graph.nodes[ix(graph, id)]?.walkable).toBe(expected);
    }
    expect(graph.enterable[ix(graph, 80)]).toBe(0);
    expect(graph.enterable[ix(graph, 1)]).toBe(0);
    expect(graph.enterable[ix(graph, 40)]).toBe(0);
    expect(graph.enterable[ix(graph, 10)]).toBe(1);
  });

  it("lists classes with start nodes and ascendancies", () => {
    expect(graph.classes.map((c) => c.name)).toEqual(["Alpha", "Beta"]);
    expect(graph.classes[0]?.startNode).toBe(ix(graph, 1));
    const [stubber, locked] = (graph.classes[0]?.ascendancies ?? []).map((i) => graph.ascendancies[i]);
    expect(stubber).toMatchObject({ id: "Alpha1", startNode: ix(graph, 40), released: true, classIndex: 0 });
    expect(locked?.released).toBe(false);
    expect(graph.nodes[ix(graph, 41)]?.ascendancy).toBe(stubber?.index);
    expect(graph.nodes[ix(graph, 10)]?.ascendancy).toBe(-1);
  });

  it("never lets a step cross the border between the main tree and an ascendancy", () => {
    expect(canStep(graph, ix(graph, 10), ix(graph, 41))).toBe(false);
    expect(canStep(graph, ix(graph, 41), ix(graph, 10))).toBe(false);
    expect(canStep(graph, ix(graph, 40), ix(graph, 41))).toBe(true);
    expect(canStep(graph, ix(graph, 10), ix(graph, 1))).toBe(false);
  });

  it("keeps arc data and merges duplicate connections", () => {
    const raw = makeTree({
      nodes: [{ id: 1, start: [0] }, { id: 2 }],
      edges: [[1, 2]],
    });
    (raw.edges[0] as { orbit?: number; orbitX?: number }).orbit = 3;
    (raw.edges[0] as { orbitX?: number }).orbitX = 12;
    raw.edges.push({ from: 2, to: 1 });
    const g = buildGraph(raw);
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0]).toMatchObject({ orbit: 3, orbitX: 12 });
    expect(g.bounds).toEqual({ minX: 0, minY: 0, maxX: 1000, maxY: 0 });
  });

  it("builds the shared fixture and ignores the root", () => {
    const g = buildGraph(fixture as unknown as TreeExport);
    expect(g.count).toBe(7);
    expect(g.classes).toHaveLength(2);
    expect(g.classes[0]?.startNode).toBeGreaterThanOrEqual(0);
  });
});
