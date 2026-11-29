import { describe, expect, it } from "vitest";
import { formatTimings, type Timings, type TimingsContext } from "./timings";

const context: TimingsContext = {
  treeData: { version: "1.2.3", commit: "abcdef0123456" },
  device: { userAgent: "TestAgent/1.0", cores: 8, memoryGb: 4, viewport: "448x900", pixelRatio: 2 },
  engine: {
    seconds: 3.456,
    fromCache: true,
    workers: 4,
    memory: { limitBytes: 1024 * 1048576, peakBytes: 859 * 1048576, restarts: { count: 2, memory: 1 } },
  },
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
  verify: { seconds: 0.4, differed: [] },
  ...over,
});

const full: Timings = {
  importSeconds: 1.234,
  openSeconds: 0.5,
  newBuild: { seconds: 0.75, level: 60 },
  search: run(),
  history: [run(), run({ goal: "defence", seconds: 4, evaluations: 400, stopReason: "timeout", gain: -1.5 })],
  heat: { value: "damage", nodes: 900, groups: 300, seconds: 5.5, finished: false },
  applySeconds: 0.18,
  usable: { seconds: 13.2, count: 120, total: 150, fromCache: false },
  problem: { what: "skills", text: "bad\nstack traceback:\n\t[C]: in ?" },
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
      "worker memory: limit 1024 MB, peak 859 MB, restarts 2 by count and 1 by memory",
      "usable skills: 13.20 s, 120 of 150, calculated",
      "last problem: skills: bad | stack traceback: | [C]: in ?",
      "import: 1.23 s",
      "open build: 0.50 s",
      "new build: 0.75 s, level 60",
      "search: goal damage, 12.50 s, 2500 evaluations (200/s), finished, gain +12.3 %, move 10, free 24, helpers 3",
      "verify: equal (0.40 s)",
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
      openSeconds: null,
      newBuild: null,
      search: null,
      history: [],
      heat: null,
      applySeconds: null,
      usable: null,
      problem: null,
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
      "worker memory",
      "usable skills",
      "import",
      "new build",
      "search",
      "verify",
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

  it("says whether the proposal's numbers were equal to setTree's, and which stats differed", () => {
    expect(formatTimings(full, context)).toContain("verify: equal (0.40 s)");
    const differed = formatTimings(
      { ...full, search: run({ verify: { seconds: 1.5, differed: ["TotalDPS", "TotalEHP"] } }) },
      context,
    );
    expect(differed).toContain("verify: differed (1.50 s): TotalDPS, TotalEHP");
    expect(formatTimings({ ...full, search: run({ verify: null }) }, context)).toContain("verify: -");
  });

  it("says from cache for an answer that came back at once", () => {
    const text = formatTimings(
      { ...full, usable: { seconds: 0.01, count: 3, total: 3, fromCache: true } },
      context,
    );
    expect(text).toContain("usable skills: 0.01 s, 3 of 3, from cache");
  });

  it("holds nothing about the content of a build", () => {
    const text = formatTimings(full, context);
    expect(text).not.toMatch(/Metadata|node id|code/i);
  });
});
