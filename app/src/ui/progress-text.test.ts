import { describe, expect, it } from "vitest";
import { startText, startTextWidth } from "./progress-text";

const loading = (done: number, total: number) =>
  ({ kind: "starting", done, total, stage: "download" }) as const;
const starting = (total: number) => ({ kind: "starting", done: total, total, stage: "start" }) as const;

describe("start text of the stats bar", () => {
  it("names the phase and counts the files while they load", () => {
    expect(startText(loading(120, 197))).toBe("Loading Path of Building 2: 120 of 197 files");
    expect(startText(loading(0, 197))).toBe("Loading Path of Building 2: 0 of 197 files");
  });

  it("does not count before the number of files is known", () => {
    expect(startText(loading(0, 0))).toBe("Loading Path of Building 2…");
  });

  it("says that PoB2 is starting once the files are there, with or without a known count", () => {
    expect(startText(starting(197))).toBe("Starting Path of Building 2…");
    expect(startText(starting(0))).toBe("Starting Path of Building 2…");
  });

  it("gives the same width for every count of the loading phase", () => {
    const widths = [0, 1, 9, 10, 99, 196, 197].map((done) => startTextWidth(loading(done, 197)));
    expect(new Set(widths)).toEqual(new Set([startText(loading(197, 197)).length]));
    expect(startTextWidth(starting(197))).toBe(widths[0]);
    expect(startTextWidth(loading(0, 0))).toBe(0);
  });
});
