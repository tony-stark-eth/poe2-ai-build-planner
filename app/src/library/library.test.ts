import { describe, expect, it } from "vitest";
import { createMemoryStore, type KeyValueStore } from "../data/kv";
import { engineKey, INDEX_KEY, type LibraryIndex, openLibrary, treeKey } from "./library";

const tree = (level: number, className = "Witch", extra: object = {}) => ({
  version: 1,
  className,
  ascendancy: null,
  level,
  nodes: [1, 2, 3],
  attributes: [],
  ...extra,
});
const engine = { version: 1, xml: "<x/>", code: "c" };
const now = () => 1000;
const deps = (chosenVersion = "0.5.5") => ({ now, chosenVersion });

/** A store that counts puts per key and can refuse the index. */
function spyStore(failIndex = false) {
  const inner = createMemoryStore();
  const puts: string[] = [];
  const store: KeyValueStore = {
    kind: "memory",
    get: (k) => inner.get(k),
    delete: (k) => inner.delete(k),
    keys: (p) => inner.keys(p),
    async put(k, v) {
      if (failIndex && k === INDEX_KEY) throw new Error("disk full");
      puts.push(k);
      await inner.put(k, v);
    },
  };
  return { store, puts, inner };
}

const indexOf = async (s: KeyValueStore) => (await s.get<LibraryIndex>(INDEX_KEY)) as LibraryIndex;

describe("takeover of the build of today's app", () => {
  it("takes one build and its engine part", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps());
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(await lib.readTree("b1")).toEqual(tree(80));
    expect(await lib.readEngine("b1")).toEqual(engine);
    const index = await indexOf(s);
    expect(index.nextId).toBe(2);
    expect(index.entries).toEqual([
      {
        id: "b1",
        name: "My build",
        gameVersion: "0.5.5",
        className: "Witch",
        ascendancy: "",
        level: 80,
        skillName: null,
        origin: "user",
        changedAt: 1000,
      },
    ]);
    expect(index.active).toEqual({ "0.5.5": "b1" });
  });

  it("takes two game versions in sorted order and gives the engine part to the chosen one", async () => {
    const s = createMemoryStore();
    await s.put("build:current:1.0.0", tree(50, "Monk"));
    await s.put("build:current:0.5.5", tree(80));
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps("1.0.0"));
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(lib.activeId("1.0.0")).toBe("b2");
    expect(await lib.readEngine("b2")).toEqual(engine);
    expect(await lib.readEngine("b1")).toBeUndefined();
    expect(await lib.readTree("b2")).toEqual(tree(50, "Monk"));
  });

  it("takes the legacy key as version 0.5.5", async () => {
    const s = createMemoryStore();
    await s.put("build:current", tree(70));
    const lib = await openLibrary(s, deps());
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(await lib.readTree("b1")).toEqual(tree(70));
  });

  it("lets the versioned key win and makes no entry for the legacy one", async () => {
    const s = createMemoryStore();
    await s.put("build:current", tree(70));
    await s.put("build:current:0.5.5", tree(90));
    const lib = await openLibrary(s, deps());
    expect((await indexOf(s)).entries).toHaveLength(1);
    expect(await lib.readTree("b1")).toEqual(tree(90));
  });

  it("takes a legacy key next to another version's key", async () => {
    const s = createMemoryStore();
    await s.put("build:current", tree(70));
    await s.put("build:current:1.0.0", tree(10, "Monk"));
    const lib = await openLibrary(s, deps());
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(lib.activeId("1.0.0")).toBe("b2");
    expect(await lib.readTree("b1")).toEqual(tree(70));
  });

  it("works without an engine part", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    const lib = await openLibrary(s, deps());
    expect(await lib.readEngine("b1")).toBeUndefined();
    expect(await s.keys("library:engine:")).toEqual([]);
  });

  it("makes an entry with the engine part only for a version without a tree", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps("1.0.0"));
    expect(lib.activeId("1.0.0")).toBe("b2");
    expect(await lib.readEngine("b2")).toEqual(engine);
    expect(await lib.readTree("b2")).toBeUndefined();
    expect(await lib.readEngine("b1")).toBeUndefined();
    const entry = (await indexOf(s)).entries[1];
    expect(entry).toMatchObject({ gameVersion: "1.0.0", className: "", ascendancy: "", level: 0 });
  });

  it("takes only an engine part when no tree is stored", async () => {
    const s = createMemoryStore();
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps());
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(await lib.readEngine("b1")).toEqual(engine);
  });

  it("copies a value that does not look like a build, as it is", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", { strange: true });
    const lib = await openLibrary(s, deps());
    expect(await lib.readTree("b1")).toEqual({ strange: true });
    expect((await indexOf(s)).entries[0]).toMatchObject({ className: "", level: 0 });
  });

  it("makes an index with no entries when nothing is stored", async () => {
    const s = createMemoryStore();
    const lib = await openLibrary(s, deps());
    expect(lib.activeId("0.5.5")).toBeNull();
    expect(await indexOf(s)).toEqual({ version: 1, nextId: 1, active: {}, entries: [] });
  });

  it("leaves the old keys in place", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    await s.put("engine:last-import", engine);
    await openLibrary(s, deps());
    expect(await s.get("build:current:0.5.5")).toEqual(tree(80));
    expect(await s.get("engine:last-import")).toEqual(engine);
  });

  it("runs again after a stop before the index, with the same keys and ids", async () => {
    const { store: failing, inner } = spyStore(true);
    await inner.put("build:current:0.5.5", tree(80));
    await inner.put("build:current:1.0.0", tree(20, "Monk"));
    await inner.put("engine:last-import", engine);
    await expect(openLibrary(failing, deps())).rejects.toThrow("disk full");
    expect(await inner.get(INDEX_KEY)).toBeUndefined();
    const keysAfterStop = await inner.keys("library:");
    expect(keysAfterStop).toEqual([engineKey("b1"), treeKey("b1"), treeKey("b2")].sort());
    const lib = await openLibrary(inner, deps());
    expect(await inner.keys("library:")).toEqual([...keysAfterStop, INDEX_KEY].sort());
    expect((await indexOf(inner)).entries.map((e) => e.id)).toEqual(["b1", "b2"]);
    expect(await lib.readTree("b1")).toEqual(tree(80));
    expect(await lib.readEngine("b1")).toEqual(engine);
  });

  it("does not read the old keys once the index exists", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    await openLibrary(s, deps());
    await s.put("build:current:0.5.5", tree(11));
    await s.put("build:current:2.0.0", tree(12));
    await s.put("engine:last-import", engine);
    const again = await openLibrary(s, deps());
    expect(await again.readTree("b1")).toEqual(tree(80));
    expect(await again.readEngine("b1")).toBeUndefined();
    expect(again.activeId("2.0.0")).toBeNull();
    expect((await indexOf(s)).entries).toHaveLength(1);
  });
});

describe("a takeover never overwrites library data", () => {
  async function lostIndex(replacement?: unknown) {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    const first = await openLibrary(s, deps());
    await first.writeTree("0.5.5", tree(99, "Monk"));
    if (replacement === undefined) await s.delete(INDEX_KEY);
    else await s.put(INDEX_KEY, replacement);
    return s;
  }

  for (const [name, replacement] of [
    ["deleted", undefined],
    ["not an index", { version: 7, junk: true }],
  ] as const) {
    it(`keeps the changed tree when the index is ${name}, and the index names it`, async () => {
      const s = await lostIndex(replacement);
      const lib = await openLibrary(s, deps());
      expect(await lib.readTree("b1")).toEqual(tree(99, "Monk"));
      expect(lib.activeId("0.5.5")).toBe("b1");
      expect((await indexOf(s)).entries[0]).toMatchObject({ id: "b1", className: "Monk", level: 99 });
    });
  }

  it("does not replace an engine part that is already there", async () => {
    const s = await lostIndex();
    await s.put("library:engine:b1", { ...engine, code: "new" });
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps());
    expect(await lib.readEngine("b1")).toEqual({ ...engine, code: "new" });
  });

  it("sets nextId above the ids found, and a new entry does not touch them", async () => {
    const s = createMemoryStore();
    await s.put("library:tree:b5", tree(40));
    await s.put("library:engine:b7", engine);
    const lib = await openLibrary(s, deps());
    expect((await indexOf(s)).nextId).toBe(8);
    await lib.writeTree("1.0.0", tree(1, "Monk"));
    expect(lib.activeId("1.0.0")).toBe("b8");
    expect(await s.get("library:tree:b5")).toEqual(tree(40));
    expect(await s.get("library:engine:b7")).toEqual(engine);
  });

  it("keeps ids low when nothing is in the store, and the same after a stop", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    await s.put("library:tree:b1", tree(80));
    const lib = await openLibrary(s, deps());
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect((await indexOf(s)).nextId).toBe(2);
  });
});

describe("writing", () => {
  it("creates an entry for a version without an open build, and the index names it", async () => {
    const { store, puts } = spyStore();
    const lib = await openLibrary(store, deps());
    puts.length = 0;
    await lib.writeTree("0.5.5", tree(5, "Monk"));
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(await lib.readTree("b1")).toEqual(tree(5, "Monk"));
    const index = await indexOf(store);
    expect(index.nextId).toBe(2);
    expect(index.active).toEqual({ "0.5.5": "b1" });
    expect(index.entries[0]).toMatchObject({ name: "My build", origin: "user", className: "Monk", level: 5 });
    expect(puts).toEqual([treeKey("b1"), INDEX_KEY]);
  });

  it("does not write the index again when the short facts are the same", async () => {
    const { store, puts } = spyStore();
    const lib = await openLibrary(store, deps());
    await lib.writeTree("0.5.5", tree(5));
    puts.length = 0;
    await lib.writeTree("0.5.5", tree(5, "Witch", { nodes: [1, 2, 3, 4] }));
    expect(puts).toEqual([treeKey("b1")]);
  });

  it("writes the index when the level, class or ascendancy changed", async () => {
    const { store, puts } = spyStore();
    const lib = await openLibrary(store, deps());
    await lib.writeTree("0.5.5", tree(5));
    puts.length = 0;
    await lib.writeTree("0.5.5", tree(6));
    expect(puts).toEqual([treeKey("b1"), INDEX_KEY]);
    expect((await indexOf(store)).entries[0]?.level).toBe(6);
    await lib.writeTree("0.5.5", tree(6, "Witch", { ascendancy: "Witch1" }));
    expect((await indexOf(store)).entries[0]?.ascendancy).toBe("Witch1");
    await lib.writeTree("0.5.5", tree(6, "Monk"));
    expect((await indexOf(store)).entries[0]?.className).toBe("Monk");
  });

  it("writes the engine part to the open build, creating an entry when needed", async () => {
    const { store, puts } = spyStore();
    const lib = await openLibrary(store, deps());
    await lib.writeEngine("0.5.5", engine);
    expect(await lib.readEngine("b1")).toEqual(engine);
    expect(puts).toContain(INDEX_KEY);
    puts.length = 0;
    await lib.writeEngine("0.5.5", { ...engine, code: "d" });
    expect(puts).toEqual([engineKey("b1")]);
  });

  it("keeps the engine part and the tree on one entry", async () => {
    const s = createMemoryStore();
    const lib = await openLibrary(s, deps());
    await lib.writeEngine("0.5.5", engine);
    await lib.writeTree("0.5.5", tree(9));
    expect((await indexOf(s)).entries).toHaveLength(1);
    expect(await lib.readTree("b1")).toEqual(tree(9));
  });

  it("keeps quick writes in order: the last value wins and the index is consistent", async () => {
    const s = createMemoryStore();
    const lib = await openLibrary(s, deps());
    const writes = [1, 2, 3, 4, 5].map((n) => lib.writeTree("0.5.5", tree(n)));
    const other = lib.writeTree("1.0.0", tree(50, "Monk"));
    await Promise.all([...writes, other]);
    expect(await lib.readTree("b1")).toEqual(tree(5));
    const index = await indexOf(s);
    expect(index.entries.map((e) => [e.id, e.gameVersion, e.level])).toEqual([
      ["b1", "0.5.5", 5],
      ["b2", "1.0.0", 50],
    ]);
    expect(index.nextId).toBe(3);
  });

  it("goes on after a failed write", async () => {
    const inner = createMemoryStore();
    let fail = true;
    const store: KeyValueStore = {
      ...inner,
      kind: "memory",
      get: (k) => inner.get(k),
      keys: (p) => inner.keys(p),
      delete: (k) => inner.delete(k),
      async put(k, v) {
        if (fail && k.startsWith("library:tree:")) throw new Error("no");
        await inner.put(k, v);
      },
    };
    const lib = await openLibrary(store, deps());
    await expect(lib.writeTree("0.5.5", tree(1))).rejects.toThrow("no");
    fail = false;
    await lib.writeTree("0.5.5", tree(2));
    expect(await lib.readTree(lib.activeId("0.5.5") ?? "")).toEqual(tree(2));
  });
});
