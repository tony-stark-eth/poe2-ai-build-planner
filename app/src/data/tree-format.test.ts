import { describe, expect, it } from "vitest";
import fixture from "../../tests/fixtures/tree.json";
import { countTree, normalizeTree, parseTreeExport, TreeFormatError } from "./tree-format";

// biome-ignore lint/suspicious/noExplicitAny: test helper that mutates a copy of the fixture
const clone = () => structuredClone(fixture) as Record<string, any>;

describe("parseTreeExport", () => {
  it("accepts the fixture and counts nodes, edges and classes", () => {
    const data = parseTreeExport(clone());
    expect(countTree(data)).toEqual({ nodes: 8, edges: 6, classes: 2 });
  });

  it.each(["classes", "groups", "nodes", "min_x", "max_y"])(
    "names the missing top-level field %s",
    (field) => {
      const raw = clone();
      delete raw[field];
      expect(() => parseTreeExport(raw)).toThrow(new RegExp(`field "${field}" is missing`));
    },
  );

  it("builds the edges from out and connections when the export has none (1.0.0)", () => {
    const raw = clone();
    for (const e of raw.edges) {
      if (e.orbit === undefined) continue;
      const from = raw.nodes[String(e.from)];
      const { to, orbit, orbitX, orbitY } = e;
      from.connections = [...(from.connections ?? []), { to: String(to), orbit, orbitX, orbitY }];
    }
    delete raw.edges;
    for (const n of Object.values(raw.nodes) as Record<string, unknown>[]) delete n.edges;
    const key = (e: object) => JSON.stringify(e);
    const derived = parseTreeExport(raw);
    expect(derived.edges.map(key).sort()).toEqual(parseTreeExport(clone()).edges.map(key).sort());
    expect(derived.warnings).toEqual(parseTreeExport(clone()).warnings);
  });

  it("names a node field with its full path", () => {
    const raw = clone();
    delete raw.nodes["101"].orbit;
    expect(() => parseTreeExport(raw)).toThrow('field "nodes.101.orbit" is missing');
  });

  it("rejects a node position that is not a number", () => {
    const raw = clone();
    raw.nodes["101"].x = "far left";
    expect(() => parseTreeExport(raw)).toThrow('field "nodes.101.x" must be a number');
  });

  it("rejects an edge that points at an unknown node", () => {
    const raw = clone();
    raw.edges.push({ from: 100, to: 999 });
    expect(() => parseTreeExport(raw)).toThrow(/edges\[6\].*999/);
  });

  it("rejects a node edge index outside the edge list", () => {
    const raw = clone();
    raw.nodes["105"].edges = [42];
    expect(() => parseTreeExport(raw)).toThrow(/nodes\.105\.edges.*42/);
  });

  it("tolerates jewel slot ids that are not nodes, as in the real export", () => {
    expect(() => parseTreeExport(clone())).not.toThrow();
    const raw = clone();
    raw.jewelSlots = ["far"];
    expect(() => parseTreeExport(raw)).toThrow('field "jewelSlots[0]" must be a number');
  });

  it("rejects non-objects", () => {
    expect(() => parseTreeExport(null)).toThrow(TreeFormatError);
    expect(() => parseTreeExport([])).toThrow(TreeFormatError);
  });
});

describe("base attributes of a class", () => {
  it("are normalised when the class has all three, otherwise null", () => {
    const raw = clone();
    raw.classes[0].base_str = 7;
    raw.classes[0].base_dex = 11;
    raw.classes[0].base_int = 11;
    delete raw.classes[1].base_str;
    const [first, second] = normalizeTree(parseTreeExport(raw)).classes;
    expect(first?.baseAttributes).toEqual({ strength: 7, dexterity: 11, intelligence: 11 });
    expect(second?.baseAttributes).toBeNull();
  });

  it("must be numbers", () => {
    const raw = clone();
    raw.classes[0].base_dex = "lots";
    expect(() => parseTreeExport(raw)).toThrow('field "classes[0].base_dex" must be a number');
  });
});
