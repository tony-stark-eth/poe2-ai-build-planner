import { signal } from "@preact/signals";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let active = "open";
let releaseSetOpen: (() => void) | null = null;
const library = {
  index: () => ({
    entries: [
      { id: "a", deleted: false, gameVersion: "v" },
      { id: "open", deleted: false, gameVersion: "v" },
    ],
  }),
  activeId: () => active,
  restoreVersion: async () => true,
  readTree: async () => null,
  // like the library: the open entry moves at once, the write to the store finishes later
  setOpen: (_version: string, id: string) => {
    active = id;
    calls.push("setOpen");
    return new Promise<boolean>((resolve) => {
      releaseSetOpen = () => resolve(true);
    });
  },
};

vi.mock("../engine/app-session", () => ({
  optimise: { close: () => calls.push("close") },
  session: { reopen: () => calls.push("reopen") },
}));
vi.mock("../library/app-library", () => ({ appLibrary: async () => library }));
vi.mock("../library/library-state", () => ({
  libraryIndex: signal(null),
  publishIndex: () => {},
}));
vi.mock("./assistant-notice", () => ({ assistantNotice: signal(null), closeAssistantNotice: () => {} }));
vi.mock("./state", () => ({
  classJump: signal(0),
  clearTargets: () => {},
  engineOn: signal(false),
  flushSave: async () => {},
  forgetDetachedClear: () => {},
  graph: signal({}),
  keepIfLost: async () => {},
  showStoredBuild: () => calls.push("show"),
  source: signal({ version: "v" }),
}));

const { openBuild, restoreVersion } = await import("./builds");
const { listSettled } = await import("../library/list-gate");

describe("restoreVersion", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it("leaves the proposal and the search of the open build alone when another build is restored", async () => {
    expect(await restoreVersion("a", 1)).toBe(true);
    expect(calls).not.toContain("close");
  });

  it("closes them when the open build is restored", async () => {
    expect(await restoreVersion("open", 1)).toBe(true);
    expect(calls).toContain("close");
  });
});

describe("opening a build and a new build at the same moment", () => {
  beforeEach(() => {
    calls.length = 0;
    active = "open";
    releaseSetOpen = null;
  });

  it("lets a new build wait until the screen shows the entry the library names", async () => {
    // desktop test of 9 December: between setOpen and showStoredBuild the library names the new entry while the screen
    // still shows the old tree; create_build there judged one entry by another's tree
    const opening = openBuild("a");
    await vi.waitFor(() => expect(calls).toContain("setOpen"));
    expect(active).toBe("a");
    let settled = false;
    const waiting = listSettled().then(() => {
      settled = true;
      calls.push("settled");
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    releaseSetOpen?.();
    await opening;
    await waiting;
    expect(calls.indexOf("show")).toBeGreaterThan(-1);
    expect(calls.indexOf("settled")).toBeGreaterThan(calls.indexOf("show"));
  });
});
