import { IDBFactory } from "fake-indexeddb";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createStore } from "../data/kv";
import { fileUrl, loadPobFiles, PobFilesError, type PobFilesProgress, sha256Hex } from "./files";
import type { PobManifest } from "./manifest";

const enc = (s: string) => new TextEncoder().encode(s);
const CONTENT: Record<string, string> = {
  "src/a.lua": "return 1",
  "src/dir with space/b.lua": "return 22",
  "runtime/lua/c.lua": "return 333",
};

let manifest: PobManifest;
const manifestFor = async (commit: string, content: Record<string, string>): Promise<PobManifest> => ({
  format: 1,
  repo: "owner/repo",
  commit,
  upstream: { repo: "up/repo", commit: "base" },
  patches: [],
  probes: ["src/TreeData/x.dds.zst"],
  files: await Promise.all(
    Object.entries(content).map(async ([path, text]) => ({
      path,
      size: enc(text).byteLength,
      sha256: await sha256Hex(enc(text)),
    })),
  ),
});

/** A fetch that serves `content` for the URLs of `manifest`. */
const serve = (m: PobManifest, content: Record<string, string>) =>
  vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
    const path = Object.keys(content).find((p) => fileUrl(m, p) === String(url));
    return path ? new Response(enc(content[path] ?? "")) : new Response("", { status: 404 });
  });

const options = (extra: Parameters<typeof loadPobFiles>[0] = {}) => ({
  manifest,
  store: createStore(new IDBFactory(), { dbName: "t", mirror: false }),
  retryDelayMs: 1,
  ...extra,
});

beforeAll(async () => {
  manifest = await manifestFor("c1", CONTENT);
});

describe("fileUrl", () => {
  it("points at the pinned commit and escapes each path segment", () => {
    expect(fileUrl(manifest, "src/dir with space/b.lua")).toBe(
      "https://raw.githubusercontent.com/owner/repo/c1/src/dir%20with%20space/b.lua",
    );
  });
});

describe("loadPobFiles", () => {
  it("downloads every file, checks it and reports progress", async () => {
    const fetch = serve(manifest, CONTENT);
    const seen: PobFilesProgress[] = [];
    const files = await loadPobFiles(options({ fetch, onProgress: (p) => seen.push(p) }));
    expect(files.map(([p]) => p)).toEqual(Object.keys(CONTENT));
    expect(new TextDecoder().decode(files[1]?.[1])).toBe("return 22");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(seen[0]).toMatchObject({ done: 0, total: 3 });
    expect(seen.at(-1)).toMatchObject({ done: 3, total: 3, cached: 0, bytes: 8 + 9 + 10, totalBytes: 27 });
  });

  it("runs at most eight requests at the same time", async () => {
    const many: Record<string, string> = {};
    for (let i = 0; i < 30; i++) many[`f${i}.lua`] = `return ${i}`;
    const m = await manifestFor("c-many", many);
    let running = 0;
    let peak = 0;
    const fetch = vi.fn(async (url: RequestInfo | URL) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      const path = Object.keys(many).find((p) => fileUrl(m, p) === String(url)) ?? "";
      return new Response(enc(many[path] ?? ""));
    });
    await loadPobFiles(options({ manifest: m, fetch }));
    expect(peak).toBe(8);
  });

  it("uses the cache and needs no network on the second run", async () => {
    const store = createStore(new IDBFactory(), { dbName: "t", mirror: false });
    await loadPobFiles(options({ store, fetch: serve(manifest, CONTENT) }));
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const seen: PobFilesProgress[] = [];
    const files = await loadPobFiles(options({ store, fetch: offline, onProgress: (p) => seen.push(p) }));
    expect(files).toHaveLength(3);
    expect(offline).not.toHaveBeenCalled();
    expect(seen.at(-1)?.cached).toBe(3);
  });

  it("downloads only the files that changed with a new commit, and forgets the old ones", async () => {
    const store = createStore(new IDBFactory(), { dbName: "t", mirror: false });
    await loadPobFiles(options({ store, fetch: serve(manifest, CONTENT) }));
    const next: Record<string, string> = { ...CONTENT, "src/a.lua": "return 2", "src/new.lua": "return 4" };
    delete next["runtime/lua/c.lua"];
    const m2 = await manifestFor("c2", next);
    const fetch = serve(m2, next);
    const files = await loadPobFiles(options({ manifest: m2, store, fetch }));
    expect(files).toHaveLength(3);
    expect(fetch).toHaveBeenCalledTimes(2); // a.lua changed, new.lua is new; b.lua came from the cache
    const keys = await store.keys();
    expect(keys.filter((k) => k.startsWith("pob-blob:"))).toHaveLength(3);
    expect(keys.filter((k) => k.startsWith("pob-index:"))).toEqual(["pob-index:c2"]);
  });

  it("retries a file after a network error and after a server error", async () => {
    const good = serve(manifest, CONTENT);
    let calls = 0;
    const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls++;
      if (calls === 1) throw new TypeError("Failed to fetch");
      if (calls === 2) return new Response("", { status: 503 });
      return good(url, init);
    });
    const seen: PobFilesProgress[] = [];
    const files = await loadPobFiles(options({ fetch, concurrency: 1, onProgress: (p) => seen.push(p) }));
    expect(files).toHaveLength(3);
    expect(seen.at(-1)?.retries).toBe(2);
  });

  it("retries when the bytes do not match the checksum", async () => {
    const good = serve(manifest, CONTENT);
    let first = true;
    const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (first) {
        first = false;
        return new Response(enc("tampered"));
      }
      return good(url, init);
    });
    const files = await loadPobFiles(options({ fetch, concurrency: 1 }));
    expect(new TextDecoder().decode(files[0]?.[1])).toBe("return 1");
  });

  it("does not store a file that fails the check", async () => {
    const store = createStore(new IDBFactory(), { dbName: "t", mirror: false });
    const fetch = vi.fn(async () => new Response(enc("tampered")));
    await expect(loadPobFiles(options({ store, fetch, attempts: 2 }))).rejects.toThrow(
      /giving up after 2 attempts/,
    );
    expect(await store.keys("pob-blob:")).toEqual([]);
  });

  it("names the file when it gives up", async () => {
    const fetch = vi.fn(async () => new Response("", { status: 500 }));
    const error = await loadPobFiles(options({ fetch, attempts: 3, concurrency: 1 })).catch((e) => e);
    expect(error).toBeInstanceOf(PobFilesError);
    expect(error.path).toBe("src/a.lua");
    expect(error.message).toContain("HTTP 500");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry a missing file", async () => {
    const fetch = vi.fn(async () => new Response("", { status: 404 }));
    await expect(loadPobFiles(options({ fetch, concurrency: 1 }))).rejects.toThrow("src/a.lua: HTTP 404");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the files that arrived when another one fails, so a retry continues", async () => {
    const store = createStore(new IDBFactory(), { dbName: "t", mirror: false });
    const good = serve(manifest, CONTENT);
    const flaky = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) =>
      String(url).endsWith("c.lua") ? new Response("", { status: 404 }) : good(url, init),
    );
    await expect(loadPobFiles(options({ store, fetch: flaky, concurrency: 1 }))).rejects.toThrow();
    const again = serve(manifest, CONTENT);
    await loadPobFiles(options({ store, fetch: again, concurrency: 1 }));
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("stops when aborted", async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async () => {
      controller.abort(new Error("stopped"));
      throw new TypeError("aborted");
    });
    await expect(loadPobFiles(options({ fetch, signal: controller.signal }))).rejects.toThrow();
  });
});
