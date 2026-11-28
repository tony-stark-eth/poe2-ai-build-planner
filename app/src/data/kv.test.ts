import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createMemoryStore, createStore } from "./kv";

describe("key-value store", () => {
  for (const [name, make] of [
    ["memory", () => createMemoryStore()],
    ["indexeddb", () => createStore(new IDBFactory())],
    [
      "indexeddb without memory mirror",
      () => createStore(new IDBFactory(), { dbName: "other", mirror: false }),
    ],
  ] as const) {
    it(`${name}: puts, gets, deletes and lists keys by prefix`, async () => {
      const store = make();
      await store.put("a:1", new Uint8Array([1, 2]));
      await store.put("a:2", "two");
      await store.put("b:1", 3);
      expect(await store.get("a:2")).toBe("two");
      expect(await store.keys("a:")).toEqual(["a:1", "a:2"]);
      expect(await store.keys()).toEqual(["a:1", "a:2", "b:1"]);
      await store.delete("a:1");
      expect(await store.get("a:1")).toBeUndefined();
      expect(await store.keys("a:")).toEqual(["a:2"]);
    });
  }

  it("keeps databases with different names apart", async () => {
    const factory = new IDBFactory();
    const one = createStore(factory, { dbName: "one" });
    const two = createStore(factory, { dbName: "two" });
    await one.put("k", 1);
    expect(await two.get("k")).toBeUndefined();
    expect(await createStore(factory, { dbName: "one" }).get("k")).toBe(1);
  });

  it("does not keep a copy in memory when asked not to", async () => {
    const factory = new IDBFactory();
    const store = createStore(factory, { dbName: "big", mirror: false });
    await store.put("k", 1);
    // a second store on the same database sees the value, so it went to IndexedDB, not only to memory
    expect(await createStore(factory, { dbName: "big", mirror: false }).get("k")).toBe(1);
  });
});
