import { describe, expect, it } from "vitest";
import type { TreeSource } from "./sources";
import { buildKey, engineKnowsTree, pickSource, pobTreeFolder } from "./tree-version";

const source = (version: string): TreeSource => ({ version, commit: "abc", baseUrl: "https://example.test" });
const manifest = {
  files: [{ path: "src/TreeData/0_5/tree.lua" }, { path: "src/TreeData/0_4/tree.lua" }, { path: "x.lua" }],
};

describe("engineKnowsTree", () => {
  it("maps the export version to PoB2's folder", () => {
    expect(pobTreeFolder("0.5.5")).toBe("0_5");
    expect(pobTreeFolder("1.0.0")).toBe("1_0");
    expect(pobTreeFolder("1.0")).toBe("1_0");
    expect(pobTreeFolder("beta")).toBeNull();
  });
  it("takes the first two numbers of the version, and no other shape", () => {
    expect(pobTreeFolder("1.0.0")).toBe("1_0");
    expect(pobTreeFolder("1.0")).toBe("1_0");
    expect(pobTreeFolder("10.2.1")).toBe("10_2");
    // A suffix is not part of the rule: the tree is not matched to a folder, so it opens in tree mode.
    expect(pobTreeFolder("1.0.0b")).toBeNull();
  });
  it("knows a tree the manifest lists", () => {
    expect(engineKnowsTree(source("0.5.5"), manifest)).toBe(true);
    expect(engineKnowsTree(source("0.4.0"), manifest)).toBe(true);
  });
  it("does not know a tree the manifest lacks", () => {
    expect(engineKnowsTree(source("1.0.0"), manifest)).toBe(false);
    expect(engineKnowsTree(source("0.6.1"), manifest)).toBe(false);
  });
  it("does not know a version of an unknown shape", () => {
    expect(engineKnowsTree(source("launch"), manifest)).toBe(false);
  });
  it("does not take another file for the tree", () => {
    expect(engineKnowsTree(source("0.5.5"), { files: [{ path: "src/TreeData/0_5/other.lua" }] })).toBe(false);
  });
});

describe("stored builds per version", () => {
  it("keeps a key for each version", () => {
    expect(buildKey("1.0.0")).not.toBe(buildKey("0.5.5"));
  });
});

describe("pickSource", () => {
  const list = [source("1.0.0"), source("0.5.5")];
  it("takes the chosen version", () => expect(pickSource(list, "0.5.5").version).toBe("0.5.5"));
  it("takes the newest without a choice or with an unknown one", () => {
    expect(pickSource(list, undefined).version).toBe("1.0.0");
    expect(pickSource(list, "0.1.0").version).toBe("1.0.0");
  });
});
