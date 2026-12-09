import { describe, expect, it } from "vitest";
import { createMemoryStore, type KeyValueStore } from "../data/kv";
import {
  compareVersions,
  engineKey,
  INDEX_KEY,
  isUntouched,
  isUntouchedOpen,
  type LibraryEntry,
  type LibraryIndex,
  openLibrary,
  proposeName,
  storedNodeCount,
  treeKey,
} from "./library";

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

  it("gives the engine part to the stored tree when the first start is on a new game version", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps("1.0.0"));
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(await lib.readTree("b1")).toEqual(tree(80));
    expect(await lib.readEngine("b1")).toEqual(engine);
    expect(lib.activeId("1.0.0")).toBeNull();
    const index = await indexOf(s);
    expect(index.entries.map((e) => e.id)).toEqual(["b1"]);
    expect(index.nextId).toBe(2);
    expect(await s.keys("library:engine:")).toEqual([engineKey("b1")]);
  });

  it("gives the engine part to the legacy tree when the first start is on a new game version", async () => {
    const s = createMemoryStore();
    await s.put("build:current", tree(70));
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps("1.0.0"));
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(await lib.readEngine("b1")).toEqual(engine);
    expect(lib.activeId("1.0.0")).toBeNull();
  });

  it("gives the engine part to the newest stored version by number when the version on screen has no tree", async () => {
    const s = createMemoryStore();
    await s.put("build:current:0.5.5", tree(80));
    await s.put("build:current:0.10.0", tree(30, "Monk"));
    await s.put("engine:last-import", engine);
    const lib = await openLibrary(s, deps("1.0.0"));
    const newest = lib.activeId("0.10.0") as string;
    expect(await lib.readTree(newest)).toEqual(tree(30, "Monk"));
    expect(await lib.readEngine(newest)).toEqual(engine);
    expect(await lib.readEngine(lib.activeId("0.5.5") as string)).toBeUndefined();
    expect(lib.activeId("1.0.0")).toBeNull();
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

  it("runs again after a stop on a new game version, and the engine part stays with its tree", async () => {
    const { store: failing, inner } = spyStore(true);
    await inner.put("build:current:0.5.5", tree(80));
    await inner.put("engine:last-import", engine);
    await expect(openLibrary(failing, deps("1.0.0"))).rejects.toThrow("disk full");
    const keysAfterStop = await inner.keys("library:");
    expect(keysAfterStop).toEqual([engineKey("b1"), treeKey("b1")].sort());
    const lib = await openLibrary(inner, deps("1.0.0"));
    expect(await inner.keys("library:")).toEqual([...keysAfterStop, INDEX_KEY].sort());
    expect((await indexOf(inner)).entries.map((e) => e.id)).toEqual(["b1"]);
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

describe("the list of builds", () => {
  const opened = async () => {
    const s = createMemoryStore();
    const lib = await openLibrary(s, deps());
    await lib.writeTree("0.5.5", tree(10));
    return { s, lib };
  };

  it("creates an entry that becomes the open build, with tree and engine part", async () => {
    const { s, lib } = await opened();
    const id = await lib.create("0.5.5", {
      name: "  Fire Witch ",
      origin: "import",
      tree: tree(60, "Mercenary"),
      engine: { ...engine, mainSkill: 2 },
    });
    expect(id).toBe("b2");
    expect(lib.activeId("0.5.5")).toBe("b2");
    expect(await lib.readTree("b2")).toEqual(tree(60, "Mercenary"));
    expect(await lib.readEngine("b2")).toEqual({ ...engine, mainSkill: 2 });
    const entry = (await indexOf(s)).entries.find((e) => e.id === "b2");
    expect(entry).toMatchObject({ name: "Fire Witch", origin: "import", className: "Mercenary", level: 60 });
    expect((await indexOf(s)).nextId).toBe(3);
    // the next write of the open build goes to the new entry
    await lib.writeTree("0.5.5", tree(61, "Mercenary"));
    expect(await lib.readTree("b2")).toEqual(tree(61, "Mercenary"));
    expect(await lib.readTree("b1")).toEqual(tree(10));
  });

  it("renames within 1 to 60 characters after trimming", async () => {
    const { s, lib } = await opened();
    expect(await lib.rename("b1", "  Lightning  ")).toBe(true);
    expect((await indexOf(s)).entries[0]?.name).toBe("Lightning");
    expect(await lib.rename("b1", "   ")).toBe(false);
    expect(await lib.rename("b1", "x".repeat(61))).toBe(false);
    expect(await lib.rename("b1", "x".repeat(60))).toBe(true);
    expect(await lib.rename("nope", "x")).toBe(false);
    expect((await indexOf(s)).entries[0]?.name).toBe("x".repeat(60));
  });

  it("keeps the player's level with the entry, over a reopen, apart from tree and engine part", async () => {
    const { s, lib } = await opened();
    const treeBefore = JSON.stringify(await lib.readTree("b1"));
    await lib.setPlayerLevel("b1", 37);
    expect((await indexOf(s)).entries[0]?.playerLevel).toBe(37);
    expect(JSON.stringify(await lib.readTree("b1"))).toBe(treeBefore);
    const again = await openLibrary(s, deps());
    expect(again.index().entries[0]?.playerLevel).toBe(37);
    // a copy keeps it; values that are no level remove it
    expect((await lib.copy("b1", "Copy")) && lib.index().entries.at(-1)?.playerLevel).toBe(37);
    for (const bad of [null, 1, 101, 2.5]) {
      await lib.setPlayerLevel("b1", 40);
      await lib.setPlayerLevel("b1", bad);
      expect((await indexOf(s)).entries[0]).not.toHaveProperty("playerLevel");
    }
    await lib.setPlayerLevel("nope", 40);
  });

  it("copies tree and engine part without opening the copy", async () => {
    const { s, lib } = await opened();
    await lib.writeEngine("0.5.5", { ...engine, mainSkill: 3 });
    await lib.setSkillName("b1", "Fireball");
    const id = await lib.copy("b1", "My build (copy)");
    expect(id).toBe("b2");
    expect(lib.activeId("0.5.5")).toBe("b1");
    expect(await lib.readTree("b2")).toEqual(tree(10));
    expect(await lib.readEngine("b2")).toEqual({ ...engine, mainSkill: 3 });
    const copy = (await indexOf(s)).entries.find((e) => e.id === "b2");
    expect(copy).toMatchObject({ name: "My build (copy)", skillName: "Fireball", origin: "user", level: 10 });
    // later changes of the original do not reach the copy
    await lib.writeTree("0.5.5", tree(11));
    expect(await lib.readTree("b2")).toEqual(tree(10));
    expect(await lib.copy("b1", "")).toBeNull();
  });

  it("opens another build of the version and refuses other versions and unknown ids", async () => {
    const { s, lib } = await opened();
    const other = await lib.copy("b1", "Other");
    expect(await lib.setOpen("0.5.5", other ?? "")).toBe(true);
    expect(lib.activeId("0.5.5")).toBe(other);
    expect((await indexOf(s)).active["0.5.5"]).toBe(other);
    expect(await lib.setOpen("1.0.0", "b1")).toBe(false);
    expect(await lib.setOpen("0.5.5", "b99")).toBe(false);
    expect(lib.activeId("0.5.5")).toBe(other);
  });

  it("deletes in two steps: marked now, gone at the next start; the open build cannot be deleted", async () => {
    const { s, lib } = await opened();
    await lib.writeEngine("0.5.5", engine);
    const second = (await lib.copy("b1", "Second")) ?? "";
    expect(await lib.markDeleted("b1")).toBe(false); // the open one, and the only one of its kind otherwise
    expect(await lib.markDeleted(second)).toBe(true);
    expect((await indexOf(s)).entries.find((e) => e.id === second)?.deleted).toBe(true);
    // still stored, and it can come back
    expect(await lib.readTree(second)).toEqual(tree(10));
    expect(await lib.restore(second)).toBe(true);
    expect((await indexOf(s)).entries.find((e) => e.id === second)?.deleted).toBeUndefined();
    expect(await lib.restore(second)).toBe(false);
    expect(await lib.markDeleted(second)).toBe(true);
    expect(await lib.rename(second, "Nope")).toBe(false);
    expect(await lib.setOpen("0.5.5", second)).toBe(false);

    const next = await openLibrary(s, deps());
    expect(next.index().entries.map((e) => e.id)).toEqual(["b1"]);
    expect(await s.get(treeKey(second))).toBeUndefined();
    expect(await s.get(engineKey(second))).toBeUndefined();
    expect(await s.get(treeKey("b1"))).toEqual(tree(10));
    expect(next.activeId("0.5.5")).toBe("b1");
    // ids are not used again
    expect(await next.copy("b1", "Third")).toBe("b3");
  });

  it("cannot mark the last build of a game version, whichever way it is reached", async () => {
    const s = createMemoryStore();
    const lib = await openLibrary(s, deps());
    await lib.writeTree("0.5.5", tree(10));
    await lib.writeTree("1.0.0", tree(20));
    expect(await lib.markDeleted("b1")).toBe(false);
    expect(await lib.markDeleted("b2")).toBe(false);
  });

  it("keeps the main skill in the engine part and the skill name in the entry", async () => {
    const { s, lib } = await opened();
    await lib.writeEngine("0.5.5", { ...engine, mainSkill: 2 });
    expect(await lib.readEngine("b1")).toMatchObject({ mainSkill: 2 });
    await lib.setSkillName("b1", "Spark");
    expect((await indexOf(s)).entries[0]?.skillName).toBe("Spark");
    await lib.setSkillName("b1", null);
    expect((await indexOf(s)).entries[0]?.skillName).toBeNull();
  });

  it("takes over an empty entry under a new name and origin", async () => {
    const { s, lib } = await opened();
    await lib.retake("b1", { name: "Witch, Fireball", origin: "new-build" });
    expect((await indexOf(s)).entries).toHaveLength(1);
    expect((await indexOf(s)).entries[0]).toMatchObject({ name: "Witch, Fireball", origin: "new-build" });
  });
});

describe("the name proposal", () => {
  const entry = (name: string, gameVersion = "0.5.5", deleted = false): LibraryEntry => ({
    id: name,
    name,
    gameVersion,
    className: "",
    ascendancy: "",
    level: 1,
    skillName: null,
    origin: "user",
    changedAt: 0,
    ...(deleted && { deleted: true as const }),
  });

  it("joins class, ascendancy and skill and leaves out what is empty", () => {
    expect(proposeName([], "0.5.5", "Witch", "Infernalist", "Raging Spirits")).toBe(
      "Witch / Infernalist, Raging Spirits",
    );
    expect(proposeName([], "0.5.5", "Witch", null, "Fireball")).toBe("Witch, Fireball");
    expect(proposeName([], "0.5.5", "Witch", "", null)).toBe("Witch");
    expect(proposeName([], "0.5.5", "", null, null)).toBe("My build");
  });

  it("counts up when the game version has the name already", () => {
    const list = [entry("Witch"), entry("Witch (2)"), entry("Witch", "1.0.0")];
    expect(proposeName(list, "0.5.5", "Witch", null, null)).toBe("Witch (3)");
    expect(proposeName(list, "1.0.0", "Witch", null, null)).toBe("Witch (2)");
    expect(proposeName(list, "2.0.0", "Witch", null, null)).toBe("Witch");
    // a deleted build does not hold its name
    expect(proposeName([entry("Witch", "0.5.5", true)], "0.5.5", "Witch", null, null)).toBe("Witch");
  });

  it("stays within 60 characters", () => {
    const name = proposeName([entry("x".repeat(60))], "0.5.5", "x".repeat(70), null, null);
    expect(name).toHaveLength(60);
    expect(name.endsWith(" (2)")).toBe(true);
  });
});

describe("saved versions", () => {
  async function withBuild() {
    const s = createMemoryStore();
    const lib = await openLibrary(s, deps());
    const id = await lib.create("0.5.5", { name: "Mine", origin: "user", tree: tree(60), engine });
    return { s, lib, id };
  }

  it("saves tree, name and engine part, and restores them", async () => {
    const { s, lib, id } = await withBuild();
    const n = await lib.saveVersion(id);
    expect(n).toBe(1);
    expect(await s.get(`library:rev:${id}:1`)).toMatchObject({ name: "Mine", tree: tree(60), engine });
    await lib.writeTree("0.5.5", tree(70, "Witch", { nodes: [9] }));
    await lib.writeEngine("0.5.5", { ...engine, code: "other" });
    await lib.rename(id, "Changed");
    await lib.markAssistant(id, 1);
    expect(await lib.restoreVersion(id, 1)).toBe(true);
    expect(await lib.readTree(id)).toEqual(tree(60));
    expect(await lib.readEngine(id)).toEqual(engine);
    const entry = (await indexOf(s)).entries.find((e) => e.id === id) as LibraryEntry;
    expect(entry).toMatchObject({ name: "Mine", level: 60 });
    expect(entry.assistant).toBeUndefined();
    expect(entry.revs).toEqual([]);
    // the version is used up
    expect(await s.get(`library:rev:${id}:1`)).toBeUndefined();
    expect(await lib.restoreVersion(id, 1)).toBe(false);
  });

  it("keeps the last 10 versions of a build and drops the oldest keys", async () => {
    const { s, lib, id } = await withBuild();
    for (let i = 0; i < 12; i++) await lib.saveVersion(id);
    const entry = (await indexOf(s)).entries.find((e) => e.id === id) as LibraryEntry;
    expect(entry.revs).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(await s.get(`library:rev:${id}:1`)).toBeUndefined();
    expect(await s.get(`library:rev:${id}:2`)).toBeUndefined();
    expect(await s.get(`library:rev:${id}:3`)).toBeDefined();
    expect(await lib.saveVersion(id)).toBe(13);
  });

  it("restores a build without an engine part by removing the engine part", async () => {
    const s = createMemoryStore();
    const lib = await openLibrary(s, deps());
    const id = await lib.create("0.5.5", { name: "Empty", origin: "user", tree: tree(1) });
    await lib.saveVersion(id);
    await lib.writeEngine("0.5.5", engine);
    expect(await lib.restoreVersion(id, 1)).toBe(true);
    expect(await lib.readEngine(id)).toBeUndefined();
  });

  it("refuses an unknown build or version and marks and unmarks the build", async () => {
    const { lib, s, id } = await withBuild();
    expect(await lib.saveVersion("nope")).toBeNull();
    expect(await lib.restoreVersion(id, 5)).toBe(false);
    await lib.saveVersion(id);
    await lib.markAssistant(id, 1);
    expect((await indexOf(s)).entries.find((e) => e.id === id)?.assistant).toBe(1);
    await lib.markAssistant(id, null);
    expect((await indexOf(s)).entries.find((e) => e.id === id)?.assistant).toBeUndefined();
  });

  it("stores the reason of a mark, clears it with the next mark and leaves it off a copy", async () => {
    const { lib, s, id } = await withBuild();
    await lib.saveVersion(id);
    const entryOf = async (i: string) => (await indexOf(s)).entries.find((e) => e.id === i);
    await lib.markAssistant(id, 1, "tree");
    expect(await entryOf(id)).toMatchObject({ assistant: 1, assistantWhy: "tree" });
    const copyId = (await lib.copy(id, "Copy")) as string;
    expect((await entryOf(copyId))?.assistantWhy).toBeUndefined();
    await lib.markAssistant(id, 1);
    expect((await entryOf(id))?.assistantWhy).toBeUndefined();
    await lib.markAssistant(id, 1, "tree");
    await lib.markAssistant(id, null);
    expect((await entryOf(id))?.assistantWhy).toBeUndefined();
  });

  it("a copy starts without versions or mark, and an entry that is removed takes its versions along", async () => {
    const { s, lib, id } = await withBuild();
    await lib.saveVersion(id);
    await lib.markAssistant(id, 1);
    const copyId = (await lib.copy(id, "Copy")) as string;
    const copy = (await indexOf(s)).entries.find((e) => e.id === copyId) as LibraryEntry;
    expect(copy.revs).toBeUndefined();
    expect(copy.assistant).toBeUndefined();
    await lib.setOpen("0.5.5", copyId);
    await lib.markDeleted(id);
    await openLibrary(s, deps());
    expect(await s.get(`library:rev:${id}:1`)).toBeUndefined();
  });

  it("writes an engine part by the id of the entry, whatever is open", async () => {
    const { s, lib, id } = await withBuild();
    const other = await lib.create("0.5.5", { name: "Second", origin: "user", tree: tree(2), engine });
    expect(lib.activeId("0.5.5")).toBe(other);
    await lib.writeEngineOf(id, { ...engine, code: "late" });
    expect(await s.get(engineKey(id))).toMatchObject({ code: "late" });
    expect(await s.get(engineKey(other))).toEqual(engine);
    await lib.writeEngineOf("nope", engine);
    expect(await s.get(engineKey("nope"))).toBeUndefined();
  });
});

describe("compareVersions", () => {
  it("orders game versions by their numbers", () => {
    expect(["1.0.0", "0.10.0", "0.5.5", "0.5"].sort(compareVersions)).toEqual([
      "0.5",
      "0.5.5",
      "0.10.0",
      "1.0.0",
    ]);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("1.0.0b", "1.0.0a")).toBeGreaterThan(0);
  });
});

describe("an untouched build", () => {
  it("has the default name, no node and no engine part", () => {
    expect(isUntouched("My build", 0, undefined)).toBe(true);
    expect(isUntouched("Witch, Spark", 0, undefined)).toBe(false);
    expect(isUntouched("My build", 1, undefined)).toBe(false);
    expect(isUntouched("My build", 0, engine)).toBe(false);
  });

  it("is judged as the open build on its stored tree and on the screen together", () => {
    // the window of the desktop test: the library names an entry with a tree while the screen shows an empty one
    expect(isUntouchedOpen("My build", tree(10), 0, undefined)).toBe(false);
    // the screen ahead of the last save
    const empty = tree(1, "Witch", { nodes: [] });
    expect(isUntouchedOpen("My build", empty, 2, undefined)).toBe(false);
    expect(isUntouchedOpen("My build", empty, 0, undefined)).toBe(true);
    expect(isUntouchedOpen("My build", undefined, 0, undefined)).toBe(true);
    expect(isUntouchedOpen("My build", undefined, 0, engine)).toBe(false);
  });

  it("counts the nodes of a stored tree, and nothing for what is not one", () => {
    expect(storedNodeCount(tree(10))).toBe(3);
    expect(storedNodeCount(undefined)).toBe(0);
    expect(storedNodeCount({ nodes: "x" })).toBe(0);
  });
});
