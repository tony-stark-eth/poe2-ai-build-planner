import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../data/kv";
import { PROJECT_URL } from "../version";
import {
  CHECK_EVERY_MS,
  checkDue,
  checkForUpdate,
  compareVersions,
  dismissUpdate,
  newerRelease,
  parseVersion,
} from "./update";

const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `${PROJECT_URL}/releases/tag/${tag}`,
  ...extra,
});

describe("parseVersion", () => {
  it("reads two, three and four parts, with or without v", () => {
    expect(parseVersion("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("v1.2")).toEqual([1, 2]);
    expect(parseVersion("v1.2.3.4")).toEqual([1, 2, 3, 4]);
  });
  it("refuses everything else", () => {
    for (const text of ["", "v", "latest", "1.2.3-beta", "v1.2.x", "1..2", "1.2.3.4.5", "v-1", null, 3, {}]) {
      expect(parseVersion(text)).toBeNull();
    }
  });
});

describe("compareVersions", () => {
  it("compares by number, not by text", () => {
    expect(compareVersions([1, 10, 0], [1, 9, 0])).toBeGreaterThan(0);
    expect(compareVersions([0, 9, 9], [0, 10, 0])).toBeLessThan(0);
    expect(compareVersions([1, 2, 3], [1, 2, 3])).toBe(0);
  });
  it("counts missing parts as 0", () => {
    expect(compareVersions([1, 2], [1, 2, 0])).toBe(0);
    expect(compareVersions([1, 2, 0, 1], [1, 2])).toBeGreaterThan(0);
  });
});

describe("newerRelease", () => {
  it("reports a newer tag, equal and older give nothing", () => {
    expect(newerRelease(release("v0.2.0"), "0.1.0")).toEqual({
      version: "0.2.0",
      url: `${PROJECT_URL}/releases/tag/v0.2.0`,
    });
    expect(newerRelease(release("v0.10.0"), "0.9.0")?.version).toBe("0.10.0");
    expect(newerRelease(release("v0.1.0"), "0.1.0")).toBeNull();
    expect(newerRelease(release("v0.1"), "0.1.0")).toBeNull();
    expect(newerRelease(release("v0.0.9"), "0.1.0")).toBeNull();
  });
  it("ignores drafts, pre-releases, odd tags and odd answers", () => {
    expect(newerRelease(release("v2.0.0", { draft: true }), "0.1.0")).toBeNull();
    expect(newerRelease(release("v2.0.0", { prerelease: true }), "0.1.0")).toBeNull();
    expect(newerRelease(release("v2.0.0-rc1"), "0.1.0")).toBeNull();
    expect(newerRelease({ message: "Not Found" }, "0.1.0")).toBeNull();
    expect(newerRelease("text", "0.1.0")).toBeNull();
    expect(newerRelease(null, "0.1.0")).toBeNull();
    expect(newerRelease([], "0.1.0")).toBeNull();
    expect(newerRelease({ tag_name: "v2.0.0" }, "0.1.0")).toBeNull();
  });
  it("accepts links to the project only", () => {
    expect(newerRelease({ tag_name: "v2.0.0", html_url: "https://example.com/get" }, "0.1.0")).toBeNull();
  });
});

describe("checkDue", () => {
  const now = 1_000_000_000_000;
  it("is due without a last check or with a broken one", () => {
    expect(checkDue(undefined, now)).toBe(true);
    expect(checkDue("yesterday", now)).toBe(true);
    expect(checkDue(Number.NaN, now)).toBe(true);
  });
  it("is due after six hours, not before", () => {
    expect(checkDue(now - CHECK_EVERY_MS + 1, now)).toBe(false);
    expect(checkDue(now - CHECK_EVERY_MS, now)).toBe(true);
    expect(checkDue(now - 1000, now)).toBe(false);
  });
  it("is due when the last check lies in the future", () => {
    expect(checkDue(now + 5000, now)).toBe(true);
  });
});

describe("checkForUpdate", () => {
  function setup(answer: () => Promise<unknown>) {
    const store = createMemoryStore();
    let time = 1_000_000_000_000;
    let asked = 0;
    const deps = {
      store,
      current: "0.1.0",
      now: () => time,
      fetchLatest: () => {
        asked++;
        return answer();
      },
    };
    return { deps, store, asked: () => asked, advance: (ms: number) => (time += ms) };
  }

  it("shows a newer release and asks GitHub every six hours only", async () => {
    const t = setup(async () => release("v0.2.0"));
    expect((await checkForUpdate(t.deps))?.version).toBe("0.2.0");
    t.advance(60_000);
    expect((await checkForUpdate(t.deps))?.version).toBe("0.2.0");
    expect(t.asked()).toBe(1);
    t.advance(CHECK_EVERY_MS);
    await checkForUpdate(t.deps);
    expect(t.asked()).toBe(2);
  });

  it("shows nothing when there is no release, and still asks only every six hours", async () => {
    const t = setup(async () => null);
    expect(await checkForUpdate(t.deps)).toBeNull();
    expect(await checkForUpdate(t.deps)).toBeNull();
    expect(t.asked()).toBe(1);
  });

  it("shows nothing and keeps quiet when the network fails, and asks again next time", async () => {
    const t = setup(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await checkForUpdate(t.deps)).toBeNull();
    expect(await checkForUpdate(t.deps)).toBeNull();
    expect(t.asked()).toBe(2);
  });

  it("keeps the saved notice and the last-check time when GitHub refuses (403) and asks again next time", async () => {
    let fail = false;
    const t = setup(async () => {
      if (fail) throw new Error("HTTP 403");
      return release("v0.2.0");
    });
    expect((await checkForUpdate(t.deps))?.version).toBe("0.2.0");
    const lastCheck = await t.store.get<number>("update:last-check");
    t.advance(CHECK_EVERY_MS);
    fail = true;
    expect(await checkForUpdate(t.deps)).toBeNull();
    expect(await t.store.get<number>("update:last-check")).toBe(lastCheck);
    expect(await t.store.get<unknown>("update:available")).not.toBeNull();
    fail = false;
    expect((await checkForUpdate(t.deps))?.version).toBe("0.2.0");
    expect(t.asked()).toBe(3);
  });

  it("does not show a version the player dismissed, but a newer one", async () => {
    let tag = "v0.2.0";
    const t = setup(async () => release(tag));
    const first = await checkForUpdate(t.deps);
    expect(first).not.toBeNull();
    await dismissUpdate(t.store, first as NonNullable<typeof first>);
    expect(await checkForUpdate(t.deps)).toBeNull();
    t.advance(CHECK_EVERY_MS);
    expect(await checkForUpdate(t.deps)).toBeNull();
    tag = "v0.3.0";
    t.advance(CHECK_EVERY_MS);
    expect((await checkForUpdate(t.deps))?.version).toBe("0.3.0");
  });

  it("drops a saved answer once the installed version has caught up", async () => {
    const t = setup(async () => release("v0.2.0"));
    await checkForUpdate(t.deps);
    expect(await checkForUpdate({ ...t.deps, current: "0.2.0" })).toBeNull();
  });
});
