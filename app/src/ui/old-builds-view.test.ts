import { describe, expect, it } from "vitest";
import type { LibraryEntry } from "../library/library";
import {
  oldBuildsText,
  olderVersionsWithBuilds,
  otherVersionText,
  versionsWithBuilds,
} from "./old-builds-view";

const entry = (id: string, gameVersion: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id,
  name: "Some build",
  gameVersion,
  className: "Witch",
  ascendancy: "",
  level: 50,
  skillName: null,
  origin: "user",
  changedAt: 0,
  ...extra,
});
const offered = ["2.0.0", "1.0.0", "0.5.5", "0.4.0"];

describe("versions with builds", () => {
  it("names the other offered versions with builds in the order of the list, with their counts", () => {
    const entries = [entry("b1", "0.5.5"), entry("b2", "0.4.0"), entry("b3", "0.5.5"), entry("b4", "2.0.0")];
    expect(versionsWithBuilds(entries, offered, "1.0.0")).toEqual([
      { version: "2.0.0", count: 1 },
      { version: "0.5.5", count: 2 },
      { version: "0.4.0", count: 1 },
    ]);
  });

  it("leaves out the version on screen, deleted and untouched entries and versions the app does not offer", () => {
    const entries = [
      entry("b1", "1.0.0"),
      entry("b2", "0.5.5", { deleted: true }),
      entry("b3", "0.4.0"),
      entry("b4", "0.3.0"),
    ];
    expect(versionsWithBuilds(entries, offered, "1.0.0", new Set(["b3"]))).toEqual([]);
  });

  it("the hint looks only at older versions and names the newest of them first", () => {
    const entries = [entry("b1", "2.0.0"), entry("b2", "0.4.0"), entry("b3", "0.5.5")];
    expect(olderVersionsWithBuilds(entries, offered, "1.0.0")[0]).toEqual({ version: "0.5.5", count: 1 });
    expect(olderVersionsWithBuilds(entries, offered, "0.4.0")).toEqual([]);
    expect(olderVersionsWithBuilds(entries, offered, "9.9.9")).toEqual([]);
  });

  it("words: one build or several, and no promise of numbers", () => {
    expect(oldBuildsText({ version: "0.5.5", count: 1 })).toBe("Your build for game version 0.5.5 is kept.");
    expect(oldBuildsText({ version: "0.5.5", count: 3 })).toBe(
      "Your builds for game version 0.5.5 are kept.",
    );
    expect(otherVersionText({ version: "0.5.5", count: 1 })).toBe("1 build for game version 0.5.5");
    expect(otherVersionText({ version: "0.5.5", count: 2 })).toBe("2 builds for game version 0.5.5");
  });
});
