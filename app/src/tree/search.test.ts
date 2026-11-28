import { describe, expect, it } from "vitest";
import { ix, makeWorld } from "../../tests/helpers/world";
import { createSearchIndex, normaliseText, searchNodes } from "./search";

const graph = makeWorld();
const index = createSearchIndex(graph);
const ids = (query: string) =>
  [...searchNodes(index, query).mask.entries()].filter(([, v]) => v === 1).map(([i]) => graph.nodes[i]?.id);

describe("search", () => {
  it("ignores case and finds names and stats", () => {
    expect(ids("GIZMO")).toEqual([13]);
    expect(ids("widgets")).toEqual([10, 11]);
  });

  it("ignores accents in the query and in the text", () => {
    expect(ids("unusual")).toEqual([12]);
    expect(ids("ÜNUSUAL")).toEqual([12]);
    expect(normaliseText("Éclair Ñandú")).toBe("eclair nandu");
  });

  it("needs every word, in any order and in name or stats", () => {
    expect(ids("gizmo gadgets")).toEqual([13]);
    expect(ids("gadgets gizmo")).toEqual([13]);
    expect(ids("gizmo widgets")).toEqual([]);
  });

  it("matches nothing for an empty query, and never a placeholder", () => {
    expect(searchNodes(index, "   ")).toMatchObject({ count: 0 });
    expect(searchNodes(index, "").mask).toHaveLength(graph.count);
    const all = searchNodes(index, "node");
    expect(all.mask[ix(graph, 80)]).toBe(0);
    expect(all.mask[ix(graph, 60)]).toBe(0);
    expect(all.count).toBeGreaterThan(5);
  });

  it("counts the matches", () => {
    expect(searchNodes(index, "widgets").count).toBe(2);
  });
});
