import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "../../tests/fixtures/tree.json";
import { MAX_FORMAT_NOTES, normalizeTree, parseTreeExport, TreeFormatError } from "./tree-format";

// What a changed export does to the reader. Every case starts from the invented fixture and changes one thing.
// "reads" means: no exception, and the notes (`warnings`) name what was ignored or replaced.
// "rejects" means: TreeFormatError naming the path. Nothing may end in a TypeError or a silently wrong graph.

// biome-ignore lint/suspicious/noExplicitAny: invented exports are changed freely
type Raw = Record<string, any>;
// The fixture has no icons; a complete export has, so the baseline gets them.
const clone = () => {
  const raw = structuredClone(fixture) as Raw;
  for (const [id, n] of Object.entries<Raw>(raw.nodes)) if (id !== "root") n.icon = "Art/Fixture/icon.png";
  return raw;
};

function reads(raw: Raw) {
  const data = parseTreeExport(raw);
  return { data, notes: data.warnings ?? [], tree: normalizeTree(data) };
}

function rejects(raw: Raw): TreeFormatError {
  try {
    parseTreeExport(raw);
  } catch (e) {
    expect(e).toBeInstanceOf(TreeFormatError);
    return e as TreeFormatError;
  }
  throw new Error("expected a TreeFormatError");
}

const node = (tree: ReturnType<typeof normalizeTree>, id: number) => tree.nodes.find((n) => n.id === id);

describe("the unchanged fixture", () => {
  it("reads without notes", () => {
    expect(reads(clone()).notes).toEqual([]);
  });
});

describe("unknown fields are ignored and noted", () => {
  const places: [string, (raw: Raw) => void, string][] = [
    ["root", (r) => (r.novelty = 1), "novelty"],
    ["group", (r) => (r.groups["1"].novelty = 1), "groups.1.novelty"],
    ["node", (r) => (r.nodes["101"].novelty = { a: 1 }), "nodes.101.novelty"],
    ["class", (r) => (r.classes[0].novelty = [1]), "classes[0].novelty"],
    ["ascendancy", (r) => (r.classes[1].ascendancies[0].novelty = "x"), "classes[1].ascendancies[0].novelty"],
    ["connection", (r) => (r.edges[0].novelty = true), "edges[0].novelty"],
  ];
  it.each(places)("on the %s", (_name, change, path) => {
    const raw = clone();
    change(raw);
    const { notes, tree } = reads(raw);
    expect(notes).toEqual([`${path}: unknown field, ignored`]);
    expect(tree.nodes).toHaveLength(7);
    expect(tree.edges).toHaveLength(normalizeTree(parseTreeExport(clone())).edges.length);
  });

  it("is one line per field, with the count of the others", () => {
    const raw = clone();
    for (const id of ["101", "102", "105"]) raw.nodes[id].novelty = 1;
    expect(reads(raw).notes).toEqual(["nodes.101.novelty: unknown field, ignored (and 2 more like it)"]);
  });
});

describe("new kinds of data", () => {
  it("a group that lists jewel sockets (ids or objects) reads; the field is noted and the graph is unchanged", () => {
    for (const sockets of [["104"], [104], [{ id: 104, x: 1, y: 2 }]]) {
      const raw = clone();
      raw.groups["3"].jewelSockets = sockets;
      const { notes, tree } = reads(raw);
      expect(notes).toEqual(["groups.3.jewelSockets: unknown field, ignored"]);
      expect(node(tree, 104)?.kind).toBe("jewelSocket");
      expect(tree.nodes).toHaveLength(7);
    }
  });

  it("a new boolean flag on a node is ignored and noted; the node stays what it was", () => {
    const raw = clone();
    raw.nodes["101"].isTrinket = true;
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["nodes.101.isTrinket: unknown field, ignored"]);
    expect(node(tree, 101)?.kind).toBe("small");
  });

  it("a flag with a value that is not true or false is read as false: the node is a plain small node", () => {
    const raw = clone();
    raw.nodes["102"].isNotable = "maybe";
    raw.nodes["103"].isKeystone = 2;
    const { notes, tree } = reads(raw);
    expect(notes).toEqual([
      "nodes.102.isNotable: is not true or false, read as false (a plain node)",
      "nodes.103.isKeystone: is not true or false, read as false (a plain node)",
    ]);
    expect(node(tree, 102)?.kind).toBe("small");
    expect(node(tree, 103)?.kind).toBe("small");
  });

  it("a node flag of the same name on many nodes is one note with a count", () => {
    const raw = clone();
    for (const id of ["101", "102", "105"]) raw.nodes[id].isNotable = "maybe";
    expect(reads(raw).notes).toEqual([
      "nodes.101.isNotable: is not true or false, read as false (a plain node) (and 2 more like it)",
    ]);
  });
});

describe("optional fields that are missing", () => {
  it("stats: no stats", () => {
    const raw = clone();
    delete raw.nodes["101"].stats;
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["nodes.101.stats: is missing or not a list, read as no stats"]);
    expect(node(tree, 101)?.stats).toEqual([]);
  });

  it("stats with entries that are not text: those are dropped", () => {
    const raw = clone();
    raw.nodes["101"].stats = ["+1 to Widgets", 7, null];
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["nodes.101.stats: has entries that are not text, those are dropped"]);
    expect(node(tree, 101)?.stats).toEqual(["+1 to Widgets"]);
  });

  it("icon: no icon", () => {
    const raw = clone();
    delete raw.nodes["101"].icon;
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["nodes.101.icon: is missing or not a string, the node has no icon"]);
    expect(node(tree, 101)?.icon).toBe("");
  });

  it("orbit index: 0", () => {
    const raw = clone();
    delete raw.nodes["102"].orbitIndex;
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["nodes.102.orbitIndex: is missing, read as 0"]);
    expect(node(tree, 102)?.orbitIndex).toBe(0);
  });

  it("name: the node is unnamed, which makes it a placeholder (not drawn, not walkable)", () => {
    const raw = clone();
    delete raw.nodes["101"].name;
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["nodes.101.name: is missing or not a string, the node counts as unnamed"]);
    expect(node(tree, 101)?.placeholder).toBe(true);
  });

  it("in and out: no connections from that list (the others still hold)", () => {
    const raw = clone();
    delete raw.nodes["101"].out;
    const { notes } = reads(raw);
    expect(notes).toEqual(["nodes.101.out: is missing, read as no connections"]);
  });

  it("jewelSlots: empty", () => {
    const raw = clone();
    delete raw.jewelSlots;
    expect(reads(raw).notes).toEqual(["jewelSlots: is missing or not a list, read as empty"]);
  });

  it("a class without ascendancies (field missing or empty)", () => {
    const raw = clone();
    delete raw.classes[0].ascendancies;
    raw.classes.push({ name: "Newcomer", ascendancies: [] });
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["classes[0].ascendancies: is missing, read as none"]);
    expect(tree.classes.map((c) => c.ascendancies.length)).toEqual([0, 2, 0]);
  });

  it("an ascendancy without a name counts as unreleased", () => {
    const raw = clone();
    delete raw.classes[1].ascendancies[0].name;
    const { notes, tree } = reads(raw);
    expect(notes).toEqual([
      "classes[1].ascendancies[0].name: is missing or not a string, read as an unreleased ascendancy",
    ]);
    expect(tree.classes[1]?.ascendancies[0]?.name).toBeNull();
  });

  it("an ascendancy name of null is the known form and needs no note", () => {
    expect(reads(clone()).notes).toEqual([]);
  });
});

describe("ids that are not as expected", () => {
  it("a connection end, a socket id and an option parent as a string of digits are read as numbers", () => {
    const raw = clone();
    raw.edges[0] = { ...raw.edges[0], to: String(raw.edges[0].to) };
    raw.jewelSlots = ["104"];
    const { notes, tree } = reads(raw);
    expect(notes).toEqual([
      "edges[0].to: is a string of digits where a number is expected, read as a number",
      "jewelSlots[0]: is a string of digits where a number is expected, read as a number",
    ]);
    expect(tree.edges.length).toBeGreaterThan(0);
  });

  it("node lists with numbers instead of strings are read as strings", () => {
    const raw = clone();
    raw.nodes["101"].out = [102, 103];
    const { notes, tree } = reads(raw);
    expect(notes).toEqual([
      "nodes.101.out[0]: is a number where a string is expected, read as a string (and 1 more like it)",
    ]);
    expect(tree.edges.length).toBe(normalizeTree(parseTreeExport(clone())).edges.length);
  });

  it("a connection end that is text and not digits: error with the path", () => {
    const raw = clone();
    raw.edges[2].to = "ten";
    const e = rejects(raw);
    expect(e.path).toBe("edges[2].to");
  });

  it("a connection end that is no node: error with the path", () => {
    const raw = clone();
    raw.edges[2].to = 999;
    expect(rejects(raw).path).toBe("edges[2]");
  });

  it("an out entry that is no node: error with the path", () => {
    const raw = clone();
    raw.nodes["101"].out = ["999"];
    expect(rejects(raw).path).toBe("nodes.101.out");
  });

  it("an option parent or unlock that is no node is dropped and noted; the graph has no dead reference", () => {
    const raw = clone();
    raw.nodes["105"].isMultipleChoiceOption = true;
    raw.nodes["105"].multipleChoiceParent = 999;
    raw.nodes["102"].unlockConstraint = { nodes: [101, 999, "x"] };
    const { notes, tree } = reads(raw);
    expect(notes).toEqual([
      'nodes.102.unlockConstraint.nodes[1]: refers to node 999, which is not in "nodes", ignored',
      "nodes.102.unlockConstraint.nodes[2]: is not a number, ignored",
      'nodes.105.multipleChoiceParent: refers to node 999, which is not in "nodes", ignored',
    ]);
    expect(node(tree, 105)?.optionParentId).toBeNull();
    expect(node(tree, 102)?.unlockIds).toEqual([101]);
  });

  it("a unlock constraint in another form is dropped and noted", () => {
    const raw = clone();
    raw.nodes["102"].unlockConstraint = "later";
    const { notes, tree } = reads(raw);
    expect(notes).toEqual(["nodes.102.unlockConstraint: is not in the expected form, ignored"]);
    expect(node(tree, 102)?.unlockIds).toEqual([]);
  });
});

describe("what stays strict", () => {
  it.each([
    ["a node position that is a string", (r: Raw) => (r.nodes["101"].x = "400"), "nodes.101.x"],
    ["a node without a group", (r: Raw) => delete r.nodes["101"].group, "nodes.101.group"],
    ["a node without an orbit", (r: Raw) => delete r.nodes["101"].orbit, "nodes.101.orbit"],
    ["a class without a name", (r: Raw) => delete r.classes[0].name, "classes[0].name"],
    [
      "an ascendancy without an id",
      (r: Raw) => delete r.classes[1].ascendancies[0].id,
      "classes[1].ascendancies[0].id",
    ],
    ["a class that is no object", (r: Raw) => (r.classes[0] = 5), "classes[0]"],
    ["nodes that is a list", (r: Raw) => (r.nodes = []), "nodes"],
    ["no classes", (r: Raw) => (r.classes = []), "classes"],
    ["an edge index outside the list", (r: Raw) => (r.nodes["101"].edges = [99]), "nodes.101.edges"],
  ])("%s", (_name, change, path) => {
    const raw = clone();
    change(raw);
    expect(rejects(raw).path).toBe(path);
  });

  it("empty nodes (the root alone counts as empty)", () => {
    const raw = clone();
    raw.nodes = {};
    expect(rejects(raw).path).toBe("nodes");
    raw.nodes = { root: { group: 0, orbit: 0, orbitIndex: 0, out: [], in: [], edges: [] } };
    raw.edges = [];
    expect(rejects(raw).path).toBe("nodes");
  });
});

describe("the notes", () => {
  it("are at most 20, the last one saying how many were left out", () => {
    const raw = clone();
    for (let i = 0; i < 30; i++) raw[`extra${i}`] = i;
    const notes = reads(raw).notes;
    expect(notes).toHaveLength(MAX_FORMAT_NOTES);
    expect(notes.at(-1)).toBe("11 more notes not listed");
    expect(notes[0]).toBe("extra0: unknown field, ignored");
  });
});

describe.skipIf(!process.env.TREE_EXPORT)("the real export", () => {
  it("reads without notes", () => {
    const raw = JSON.parse(readFileSync(process.env.TREE_EXPORT as string, "utf8"));
    expect(parseTreeExport(raw).warnings).toEqual([]);
  });
});
