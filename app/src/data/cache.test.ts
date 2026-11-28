import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import fixture from "../../tests/fixtures/tree.json";
import { type CacheEntry, createCache, createMemoryCache } from "./cache";
import type { TreeExport } from "./tree-format";

const entry = (commit: string, loadedAt: string): CacheEntry => ({
  commit,
  version: "test",
  loadedAt,
  data: fixture as unknown as TreeExport,
});

describe("cache", () => {
  it("stores and returns entries in IndexedDB", async () => {
    const cache = createCache(new IDBFactory());
    await cache.put(entry("a", "2026-01-01T00:00:00Z"));
    await cache.put(entry("b", "2026-02-01T00:00:00Z"));
    expect((await cache.get("a"))?.commit).toBe("a");
    expect((await cache.latest())?.commit).toBe("b");
    expect(await cache.get("zzz")).toBeUndefined();
  });

  it("survives a reopened database", async () => {
    const factory = new IDBFactory();
    await createCache(factory).put(entry("a", "2026-01-01T00:00:00Z"));
    expect((await createCache(factory).get("a"))?.commit).toBe("a");
  });

  it("falls back to memory without IndexedDB", async () => {
    const cache = createCache(undefined as unknown as IDBFactory);
    // globalThis.indexedDB does not exist in node, so the default argument yields the memory cache
    expect(cache.kind).toBe("memory");
    await cache.put(entry("a", "2026-01-01T00:00:00Z"));
    expect((await cache.get("a"))?.commit).toBe("a");
  });

  it("keeps working in memory when IndexedDB fails to open", async () => {
    const broken = {
      open() {
        throw new Error("no storage");
      },
    } as unknown as IDBFactory;
    const cache = createCache(broken);
    await cache.put(entry("a", "2026-01-01T00:00:00Z"));
    expect((await cache.latest())?.commit).toBe("a");
  });

  it("memory cache orders by load time", async () => {
    const cache = createMemoryCache();
    await cache.put(entry("old", "2026-01-01T00:00:00Z"));
    await cache.put(entry("new", "2026-03-01T00:00:00Z"));
    expect((await cache.latest())?.commit).toBe("new");
  });
});
