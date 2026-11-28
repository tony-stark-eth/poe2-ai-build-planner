import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { allocate, createBuild } from "../tree/build";
import { DETACHED_REASON, nodeInfo } from "./state";

const graph = makeWorld();

describe("details of a detached node", () => {
  const detached = new Set([ix(graph, 20)]);
  const build = allocate(graph, createBuild(0, 50), ix(graph, IDS.a));

  it("is allocated, read-only, and says why", () => {
    const info = nodeInfo(graph, build, null, ix(graph, 20), new Set(), detached);
    expect(info).toMatchObject({ allocated: true, action: "none", nodes: [], canTarget: false });
    expect(info?.reason).toBe("Allocated without a connection (jewel effect); it cannot be edited yet");
    expect(info?.reason).toBe(DETACHED_REASON);
  });

  it("is a normal node once the build allocates it", () => {
    const joined = allocate(graph, build, ix(graph, 20));
    expect(nodeInfo(graph, joined, null, ix(graph, 20), new Set(), detached)?.action).toBe("remove");
  });
});
