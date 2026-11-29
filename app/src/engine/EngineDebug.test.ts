import { describe, expect, it } from "vitest";
import type { AppEngineStart } from "./app-session";
import { appStartLines } from "./EngineDebug";
import type { ResultMap } from "./protocol";

const info: ResultMap["init"] = {
  instantiateMs: 100,
  writeMs: 200,
  translateMs: 1000,
  compileMs: 500,
  luaStartMs: 2000,
  luaFiles: 10,
  luaTranslated: 4,
  luaTranslatedBytes: 1048576,
} as ResultMap["init"];

const start = (workers: number, withInfo: boolean): AppEngineStart => ({
  readMs: 1500,
  files: { total: 3, cached: 2, bytes: 2097152 },
  totalMs: 4321,
  workers,
  status: () => [
    {
      index: 0,
      alive: true,
      version: 0,
      calcs: 0,
      memoryBytes: 0,
      peakMemoryBytes: 0,
      ...(withInfo ? { startInfo: info } : {}),
    },
  ],
  memory: () => ({ limitBytes: 0, peakBytes: 0, restarts: { count: 0, memory: 0 } }),
});

describe("appStartLines", () => {
  it("starts with the summary and then lists the phases", () => {
    const lines = appStartLines(start(2, true), "0123456789abcdef");
    expect(lines[0]).toBe("App engine: start-up 4.32 s, 2 workers, commit 01234567");
    expect(lines[1]).toContain("read 3 files (2.0 MB, 2 from the cache)");
    expect(lines).toHaveLength(7);
  });

  it("uses the singular and shows only the summary without start info", () => {
    expect(appStartLines(start(1, false), "0123456789")).toEqual([
      "App engine: start-up 4.32 s, 1 worker, commit 01234567",
    ]);
  });
});
