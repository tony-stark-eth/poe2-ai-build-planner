import { describe, expect, it, vi } from "vitest";
import fixture from "../../tests/fixtures/tree.json";
import { createMemoryCache } from "./cache";
import { LoadError, loadTree } from "./loader";
import { dataUrl, TREE_SOURCE } from "./sources";
import { TreeFormatError } from "./tree-format";

const okFetch = () => vi.fn(async () => new Response(JSON.stringify(fixture)));
const now = () => new Date("2026-11-28T12:00:00Z");

describe("loadTree", () => {
  it("downloads from the pinned commit, checks and stores the data", async () => {
    const fetch = okFetch();
    const cache = createMemoryCache();
    const result = await loadTree({ fetch, cache, now });
    expect(fetch).toHaveBeenCalledWith(dataUrl(TREE_SOURCE));
    expect(dataUrl()).toContain(TREE_SOURCE.commit);
    expect(Object.keys(result.data.nodes)).toHaveLength(8);
    expect(result.state).toEqual({
      version: TREE_SOURCE.version,
      commit: TREE_SOURCE.commit,
      loadedAt: "2026-11-28T12:00:00.000Z",
      origin: "network",
    });
    expect(await cache.get(TREE_SOURCE.commit)).toBeDefined();
  });

  it("uses the stored state when the network fails", async () => {
    const cache = createMemoryCache();
    await loadTree({ fetch: okFetch(), cache, now });
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const result = await loadTree({ fetch: offline, cache });
    expect(result.state.origin).toBe("cache");
    expect(result.state.loadedAt).toBe("2026-11-28T12:00:00.000Z");
  });

  it("uses the stored state on an HTTP error", async () => {
    const cache = createMemoryCache();
    await loadTree({ fetch: okFetch(), cache, now });
    const result = await loadTree({ fetch: async () => new Response("", { status: 503 }), cache });
    expect(result.state.origin).toBe("cache");
  });

  it("fails with a clear error when offline and nothing is stored", async () => {
    const offline = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(loadTree({ fetch: offline, cache: createMemoryCache() })).rejects.toThrow(LoadError);
  });

  it("does not mask a malformed download with the cache", async () => {
    const cache = createMemoryCache();
    await loadTree({ fetch: okFetch(), cache, now });
    const broken = { ...fixture } as Record<string, unknown>;
    delete broken.groups;
    await expect(
      loadTree({ fetch: async () => new Response(JSON.stringify(broken)), cache }),
    ).rejects.toThrow('field "groups" is missing');
  });

  it("reports invalid JSON as a format error", async () => {
    await expect(
      loadTree({ fetch: async () => new Response("<html>"), cache: createMemoryCache() }),
    ).rejects.toThrow(TreeFormatError);
  });

  it("does not store data that failed the check", async () => {
    const cache = createMemoryCache();
    await expect(loadTree({ fetch: async () => new Response("{}"), cache })).rejects.toThrow();
    expect(await cache.latest()).toBeUndefined();
  });
});
