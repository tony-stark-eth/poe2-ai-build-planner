import { signal } from "@preact/signals";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const library = {
  index: () => ({
    entries: [
      { id: "a", deleted: false },
      { id: "open", deleted: false },
    ],
  }),
  activeId: () => "open",
  restoreVersion: async () => true,
  readTree: async () => null,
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
  showStoredBuild: () => {},
  source: signal({ version: "v" }),
}));

const { restoreVersion } = await import("./builds");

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
