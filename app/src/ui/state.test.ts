import { describe, expect, it } from "vitest";
import { IDS, makeWorld } from "../../tests/helpers/world";
import { treeNotice } from "./assistant-notice";
import { keepIfLost } from "./state";

const graph = makeWorld();
const base = { version: 1, className: "Alpha", ascendancy: null, level: 1, attributes: [] };

function fakeLibrary(calls: string[]) {
  return {
    saveVersion: async (id: string) => {
      calls.push(`save:${id}`);
      return 3;
    },
    markAssistant: async (id: string, rev: number | null, why?: "tree") => {
      calls.push(`mark:${id}:${rev}:${why}`);
    },
  };
}

describe("keepIfLost", () => {
  it("saves a version and tells the player when the tree cannot hold the stored build", async () => {
    treeNotice.value = null;
    const calls: string[] = [];
    await keepIfLost(fakeLibrary(calls), "b1", graph, { ...base, nodes: [IDS.a, 99999] });
    expect(calls).toEqual(["save:b1", "mark:b1:3:tree"]);
    expect(treeNotice.value).toContain("not in this tree");
  });

  it("does nothing for a build that fits, no stored build or no entry", async () => {
    treeNotice.value = null;
    const calls: string[] = [];
    await keepIfLost(fakeLibrary(calls), "b1", graph, { ...base, nodes: [IDS.a] });
    await keepIfLost(fakeLibrary(calls), "b1", graph, undefined);
    await keepIfLost(fakeLibrary(calls), null, graph, { ...base, nodes: [99999] });
    expect(calls).toEqual([]);
    expect(treeNotice.value).toBeNull();
  });
});
