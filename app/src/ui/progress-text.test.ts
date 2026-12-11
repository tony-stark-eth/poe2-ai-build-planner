import { describe, expect, it } from "vitest";
import { statsOf } from "../optimizer/fake";
import {
  bestText,
  checkingText,
  createProgress,
  preparingText,
  rechooseText,
  roundText,
  startText,
  startTextWidth,
  stepFraction,
  stepText,
} from "./progress-text";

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

describe("best so far while the search runs", () => {
  const base = statsOf({ CombinedDPS: 100, TotalDPS: 100, TotalEHP: 200 });
  const best = statsOf({ CombinedDPS: 112, TotalDPS: 112, TotalEHP: 210 });

  it("names damage and defence apart for the goal Both", () => {
    expect(bestText("balanced", 1.176, { best, base })).toBe("Best so far: Damage +12.0%, defence +5.0%");
  });

  it("gives one figure for the other goals and when the figures are missing", () => {
    expect(bestText("damage", 1.12, { best, base })).toBe("Best so far: Damage +12.0%");
    expect(bestText("defence", 1.05, { best, base })).toBe("Best so far: Defence +5.0%");
    expect(bestText("balanced", 1.176)).toBe("Best so far: Damage and defence +17.6%");
    expect(bestText("damage", null)).toBeNull();
  });
});

describe("step texts", () => {
  it("counts gear pieces and gem rounds, and names the other steps", () => {
    expect(stepText({ key: "gear", done: 3, total: 9 })).toBe("Choosing gear (4 of 9)");
    expect(stepText({ key: "gear", done: 9, total: 9 })).toBe("Choosing gear (9 of 9)");
    expect(stepText({ key: "supports", done: 0, total: 5 })).toBe("Choosing Support Gems (1 of 5)");
    expect(stepText({ key: "helpers", done: 4, total: 30 })).toBe("Choosing helper skills");
    expect(stepText({ key: "quests", done: 2, total: 8 })).toBe("Choosing quest rewards");
    expect(stepText({ key: "numbers", done: 0, total: 1 })).toBe("Calculating the numbers");
  });

  it("counts the steps behind a command and, inside one, done of total", () => {
    expect(stepFraction({ key: "gear", done: 0, total: 8 })).toBe(0);
    expect(stepFraction({ key: "gear", done: 4, total: 8 })).toBe(0.1);
    expect(stepFraction({ key: "supports", done: 0, total: 5 })).toBe(0.2);
    expect(stepFraction({ key: "quests", done: 0, total: 8 })).toBe(0.6);
    expect(stepFraction({ key: "numbers", done: 1, total: 1 })).toBe(1);
  });
});

describe("what the New build dialog says", () => {
  const ready = { kind: "ready" } as const;
  it("starts with the calculator, then follows the engine's steps, then loads the build", () => {
    expect(createProgress({ engine: loading(10, 100), step: null, seen: false }).text).toBe(
      "Starting the calculator",
    );
    expect(createProgress({ engine: ready, step: null, seen: false })).toEqual({
      text: "Starting the calculator",
      fraction: 0,
    });
    expect(createProgress({ engine: ready, step: { key: "gear", done: 0, total: 9 }, seen: true }).text).toBe(
      "Choosing gear (1 of 9)",
    );
    expect(createProgress({ engine: ready, step: null, seen: true })).toEqual({
      text: "Loading the build",
      fraction: 1,
    });
  });
});

describe("what the Optimise panel says", () => {
  it("counts the valued nodes while it prepares, and names the part before the count is known", () => {
    expect(preparingText({ done: 120, total: 900 })).toBe("Preparing: valuing nodes (120 of 900)");
    expect(preparingText({})).toBe("Preparing: valuing nodes");
  });

  it("says it checks the result, with the proposal's number when several wait", () => {
    expect(checkingText(null)).toBe("Checking the result");
    expect(checkingText({ at: 2, of: 3 })).toBe("Checking the result (2 of 3)");
  });
});

describe("the round in front of a line of the panel", () => {
  it("names the round and how many there may be", () => {
    expect(roundText({ at: 2, of: 3 }, "Tried 1,240 trees")).toBe("Round 2 of up to 3: Tried 1,240 trees");
    expect(roundText({ at: 2, of: 3 }, checkingText(null))).toBe("Round 2 of up to 3: Checking the result");
    expect(roundText({ at: 1, of: 3 }, preparingText({}))).toBe(
      "Round 1 of up to 3: Preparing: valuing nodes",
    );
  });

  it("names the last pass as a pass of its own, not as a round", () => {
    expect(roundText({ at: 2, of: 3, last: true }, preparingText({}))).toBe(
      "Last pass: Preparing: valuing nodes",
    );
  });

  it("leaves the line alone for a run that cannot go in rounds", () => {
    expect(roundText(null, "Tried 1 tree")).toBe("Tried 1 tree");
  });
});

describe("the attribute pass line", () => {
  it("names the pass and the calculation under way, with no total and no time", () => {
    expect(rechooseText(0)).toBe("Moving attribute points so you can wear the item, step 1");
    expect(rechooseText(3)).toBe("Moving attribute points so you can wear the item, step 4");
    expect(roundText({ at: 2, of: 3 }, rechooseText(3))).toBe(
      "Round 2 of up to 3: Moving attribute points so you can wear the item, step 4",
    );
  });
});
