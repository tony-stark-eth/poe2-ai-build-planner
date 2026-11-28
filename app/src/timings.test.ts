import { describe, expect, it } from "vitest";
import { formatTimings, type Timings, type TimingsContext } from "./timings";

const context: TimingsContext = {
  treeData: { version: "1.2.3", commit: "abcdef0123456" },
  device: { userAgent: "TestAgent/1.0", cores: 8, memoryGb: 4, viewport: "448x900", pixelRatio: 2 },
  engine: { seconds: 3.456, fromCache: true, workers: 4 },
};

const run = (over = {}) => ({
  goal: "damage",
  move: 10,
  free: 24,
  seconds: 12.5,
  evaluations: 2500,
  stopReason: "finished",
  gain: 12.34,
  helpers: 3,
  ...over,
});

const full: Timings = {
  importSeconds: 1.234,
  newBuild: { seconds: 0.75, level: 60 },
  search: run(),
  history: [run(), run({ goal: "defence", seconds: 4, evaluations: 400, stopReason: "timeout", gain: -1.5 })],
  heat: { value: "damage", nodes: 900, groups: 300, seconds: 5.5, finished: false },
  applySeconds: 0.18,
};

describe("timings text", () => {
  it("writes one key: value per line from invented numbers", () => {
    const lines = formatTimings(full, context).split("\n");
    expect(lines).toEqual([
      "app: tree data 1.2.3 (abcdef0)",
      "userAgent: TestAgent/1.0",
      "cores: 8",
      "deviceMemory: 4 GB",
      "viewport: 448x900",
      "devicePixelRatio: 2",
      "engine: 3.46 s from start to ready (from cache), 4 workers",
      "import: 1.23 s",
      "new build: 0.75 s, level 60",
      "search: goal damage, 12.50 s, 2500 evaluations (200/s), finished, gain +12.3 %, move 10, free 24, helpers 3",
      "search history 1: goal damage, 12.50 s, 2500 evaluations (200/s), finished, gain +12.3 %",
      "search history 2: goal defence, 4.00 s, 400 evaluations (100/s), timeout, gain -1.5 %",
      "node value: damage, 900 nodes, 300 groups, 5.50 s, cancelled",
      "apply: 0.18 s",
    ]);
    for (const l of lines) expect(l).toMatch(/^[a-zA-Z ]+\d?: /);
  });

  it("reads - where nothing has been measured", () => {
    const empty: Timings = {
      importSeconds: null,
      newBuild: null,
      search: null,
      history: [],
      heat: null,
      applySeconds: null,
    };
    const text = formatTimings(empty, {
      treeData: null,
      device: { userAgent: "A", cores: null, memoryGb: null, viewport: "1x1", pixelRatio: 1 },
      engine: null,
    });
    for (const key of [
      "app: tree data",
      "cores",
      "deviceMemory",
      "engine",
      "import",
      "new build",
      "search",
      "search history",
      "node value",
      "apply",
    ]) {
      expect(text.split("\n")).toContain(key === "app: tree data" ? "app: tree data -" : `${key}: -`);
    }
  });

  it("says first load when the files came from the network, and leaves the gain out when it is not a ratio", () => {
    const text = formatTimings(
      { ...full, search: run({ gain: null }), history: [] },
      { ...context, engine: { seconds: 20, fromCache: false, workers: 2 } },
    );
    expect(text).toContain("engine: 20.00 s from start to ready (first load), 2 workers");
    expect(text).toContain("gain -, move 10");
    expect(text).toContain("search history: -");
  });

  it("holds nothing about the content of a build", () => {
    const text = formatTimings(full, context);
    expect(text).not.toMatch(/Metadata|node id|code/i);
  });
});
