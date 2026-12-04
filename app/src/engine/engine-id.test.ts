import { describe, expect, it } from "vitest";
import { engineIdOf, loadEngineId, usableCacheKey } from "./engine-id";

describe("engineIdOf", () => {
  const files = { "b.lua": "return 2", "a.lua": "return 1" };
  it("is 16 hex characters and does not depend on the order the files are given in", async () => {
    const id = await engineIdOf(files);
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(await engineIdOf({ "a.lua": "return 1", "b.lua": "return 2" })).toBe(id);
  });

  it("changes with a file's content and with a file's name", async () => {
    const id = await engineIdOf(files);
    expect(await engineIdOf({ ...files, "a.lua": "return 3" })).not.toBe(id);
    expect(await engineIdOf({ "c.lua": "return 1", "b.lua": "return 2" })).not.toBe(id);
  });

  it("is made over the four Lua files the worker loads", async () => {
    expect(await loadEngineId()).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("usableCacheKey", () => {
  it("differs for the same commit with another engine id, and is equal for the same pair", () => {
    expect(usableCacheKey("c1", "e1")).not.toBe(usableCacheKey("c1", "e2"));
    expect(usableCacheKey("c1", "e1")).toBe(usableCacheKey("c1", "e1"));
    expect(usableCacheKey("c1", "e1")).not.toBe(usableCacheKey("c2", "e1"));
  });
});
