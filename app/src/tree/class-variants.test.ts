import { describe, expect, it } from "vitest";
import { ix, makeWorld } from "../../tests/helpers/world";
import { parseClassVariants, variantOf, withClassVariants } from "./class-variants";
import { createSearchIndex, searchNodes } from "./search";

// All names and lines here are invented.
const answer = JSON.stringify({
  version: "x",
  nodes: [
    {
      id: 10,
      options: [
        { key: "Alpha", name: "Alpha Variant", stats: ["+1 to zorp", "+2 to blorp"] },
        { key: "Beta Sub", name: "Beta Sub Variant", stats: ["+3 to zorp"] },
      ],
    },
    { id: 13, options: [{ key: "Alpha", name: "Gizmo", stats: ["same"] }] },
  ],
});

describe("class variants", () => {
  const graph = makeWorld();
  const variants = parseClassVariants(answer);

  it("reads the engine's answer and ignores what has no shape", () => {
    expect(variants.get(10)?.get("Alpha")).toEqual({
      name: "Alpha Variant",
      stats: ["+1 to zorp", "+2 to blorp"],
    });
    expect(parseClassVariants("not json").size).toBe(0);
    expect(parseClassVariants(JSON.stringify({ nodes: [{ id: "x", options: [] }, { id: 1 }] })).size).toBe(0);
  });

  it("takes the class's option first, then the ascendancy's, else nothing", () => {
    expect(variantOf(variants, 10, "Alpha", "")?.name).toBe("Alpha Variant");
    expect(variantOf(variants, 10, "Alpha", "Beta Sub")?.name).toBe("Alpha Variant");
    expect(variantOf(variants, 10, "Other", "Beta Sub")?.name).toBe("Beta Sub Variant");
    expect(variantOf(variants, 10, "Other", "")).toBeNull();
    expect(variantOf(variants, 11, "Alpha", "")).toBeNull();
  });

  it("shows the variant's name and lines on the node and nothing else changes", () => {
    const shown = withClassVariants(graph, variants, "Alpha", "");
    const i = ix(graph, 10);
    expect(shown.nodes[i]?.name).toBe("Alpha Variant");
    expect(shown.nodes[i]?.stats).toEqual(["+1 to zorp", "+2 to blorp"]);
    expect(shown.nodes[i]?.id).toBe(10);
    expect(shown.nodes[ix(graph, 11)]).toBe(graph.nodes[ix(graph, 11)]);
    expect(shown.edges).toBe(graph.edges);
    expect(graph.nodes[i]?.name).not.toBe("Alpha Variant");
  });

  it("returns the graph itself when no node changes", () => {
    expect(withClassVariants(graph, variants, "Other", "")).toBe(graph);
    expect(withClassVariants(graph, new Map(), "Alpha", "")).toBe(graph);
    const same = parseClassVariants(
      JSON.stringify({
        nodes: [
          {
            id: 13,
            options: [
              {
                key: "Alpha",
                name: graph.nodes[ix(graph, 13)]?.name,
                stats: graph.nodes[ix(graph, 13)]?.stats,
              },
            ],
          },
        ],
      }),
    );
    expect(withClassVariants(graph, same, "Alpha", "")).toBe(graph);
  });

  it("is what the search finds", () => {
    const shown = withClassVariants(graph, variants, "Alpha", "");
    const index = createSearchIndex(shown);
    expect(searchNodes(index, "blorp").hits).toEqual([ix(graph, 10)]);
    expect(searchNodes(createSearchIndex(graph), "blorp").hits).toEqual([]);
  });
});
