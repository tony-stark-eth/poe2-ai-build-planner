import { describe, expect, it } from "vitest";
import { loadAtlas, parseAtlas } from "./atlas";
import { createMemoryStore } from "./kv";

const json = {
  frames: { "frame:A": { frame: { x: 1, y: 2, w: 3, h: 4 } }, broken: { frame: { x: "no" } } },
  meta: { image: "sheet.webp", scale: "0.5", size: { w: 8, h: 8 } },
};

describe("atlas", () => {
  it("parses TexturePacker JSON hash frames and the sheet scale", () => {
    const a = parseAtlas(json);
    expect(a.frames.get("frame:A")).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    expect(a.frames.has("broken")).toBe(false);
    expect(a.image).toBe("sheet.webp");
    expect(a.scale).toBe(0.5);
  });

  it("refuses an image name that is a path", () => {
    expect(() => parseAtlas({ ...json, meta: { image: "../x.webp" } })).toThrow(/file name/);
    expect(() => parseAtlas({})).toThrow(/frames or meta/);
  });

  it("downloads json and sheet, stores them, and uses the stored copy offline", async () => {
    const store = createMemoryStore();
    const urls: string[] = [];
    const online = (async (url: string) => {
      urls.push(url);
      return url.endsWith(".json")
        ? new Response(JSON.stringify(json))
        : new Response(new Blob([new Uint8Array([1, 2, 3])]));
    }) as typeof fetch;
    const first = await loadAtlas("frame", { store, fetch: online });
    expect(first.data.frames.size).toBe(1);
    expect(urls[0]).toMatch(/\/assets\/frame\.json$/);
    expect(urls[1]).toMatch(/\/assets\/sheet\.webp$/);

    const offline = (async () => {
      throw new TypeError("offline");
    }) as typeof fetch;
    const second = await loadAtlas("frame", { store, fetch: offline });
    expect(second.image.size).toBe(3);
    await expect(loadAtlas("skills", { store, fetch: offline })).rejects.toThrow("offline");
  });
});
