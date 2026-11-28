import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import { ix, makeWorld } from "../../tests/helpers/world";
import { buildGraph } from "./model";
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

  it("searches the cleaned stat text, not the markup", () => {
    const marked = buildGraph(
      makeTree({
        nodes: [
          { id: 1, start: [0], name: "START" },
          {
            id: 2,
            name: "Shield Thing",
            stats: ["+10 to maximum [EnergyShield|Energy Shield]", "<bold>{Gains} [Charge] on hit"],
          },
          { id: 3, name: "Other", stats: ["+5 to [Spirit]"] },
        ],
        edges: [[1, 2]],
      }),
    );
    const cleaned = createSearchIndex(marked);
    const found = (q: string) => searchNodes(cleaned, q).hits.map((i) => marked.nodes[i]?.id);
    expect(found("energy shield")).toEqual([2]);
    expect(found("Energy  SHIELD maximum")).toEqual([2]);
    expect(found("energyshield")).toEqual([]);
    expect(found("gains charge")).toEqual([2]);
    expect(found("spirit")).toEqual([3]);
    expect(found("[")).toEqual([]);
  });

  it("lists name matches before stat matches", () => {
    const g = buildGraph(
      makeTree({
        nodes: [
          { id: 1, start: [0], name: "START" },
          { id: 2, name: "Plain", stats: ["more Frost"] },
          { id: 3, name: "Frost Wall" },
          { id: 4, name: "Other", stats: ["Frost again"] },
        ],
        edges: [[1, 2]],
      }),
    );
    const result = searchNodes(createSearchIndex(g), "frost");
    expect(result.hits.map((i) => g.nodes[i]?.id)).toEqual([3, 2, 4]);
    expect(result.count).toBe(3);
  });
});
