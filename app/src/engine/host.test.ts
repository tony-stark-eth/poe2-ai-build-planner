import { describe, expect, it } from "vitest";
import { createLuaEngine, type LuaModule, parseStepLine } from "./host";

describe("parseStepLine", () => {
  it("reads the line the engine prints for a step", () => {
    expect(parseStepLine("@@step@@ gear 3 9")).toEqual({ key: "gear", done: 3, total: 9 });
    expect(parseStepLine("@@step@@ numbers 1 1")).toEqual({ key: "numbers", done: 1, total: 1 });
  });

  it("refuses every other text, an unknown key and numbers that make no sense", () => {
    for (const line of [
      "gear 3 9",
      "@@alive@@",
      "@@step@@ nothing 1 2",
      "@@step@@ gear 3",
      "@@step@@ gear x 9",
      "@@step@@ gear 10 9",
      "@@step@@ gear -1 9",
      "@@step@@ gear 0 0",
      "@@step@@ gear 1.5 9",
      "@@step@@ toString 1 2",
    ])
      expect(parseStepLine(line), line).toBeNull();
  });
});

describe("the printed lines of the engine", () => {
  it("turns a progress line into a callback and keeps it out of the log", async () => {
    let progress = 0;
    const engine = await createLuaEngine(
      async (options) => {
        const print = options.print as (line: string) => void;
        print("@@progress@@");
        print("@@progress@@");
        print("an ordinary line");
        return { _engine_open: () => 0 } as unknown as LuaModule;
      },
      undefined,
      undefined,
      undefined,
      () => progress++,
    );
    expect(progress).toBe(2);
    expect(engine.log).toEqual(["an ordinary line"]);
  });

  it("turns a step line into a callback and keeps it out of the log, like the alive line", async () => {
    const steps: unknown[] = [];
    let alive = 0;
    const lines: string[] = [];
    const engine = await createLuaEngine(
      async (options) => {
        const print = options.print as (line: string) => void;
        print("@@step@@ supports 1 5");
        print("@@alive@@");
        print("@@step@@ bogus 1 5");
        print("an ordinary line");
        return { _engine_open: () => 0 } as unknown as LuaModule;
      },
      (line) => lines.push(line),
      () => alive++,
      (step) => steps.push(step),
    );
    expect(steps).toEqual([{ key: "supports", done: 1, total: 5 }]);
    expect(alive).toBe(1);
    expect(engine.log).toEqual(["an ordinary line"]);
    expect(lines).toEqual(["an ordinary line"]);
  });
});
