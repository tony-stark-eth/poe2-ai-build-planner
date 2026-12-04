import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { allocate, createBuild } from "../tree/build";
import { createHistory } from "../tree/history";
import {
  changeLevel,
  chooseClass,
  commitLevelText,
  DETACHED_REASON,
  detachedIndices,
  forgetDetachedClear,
  history,
  importedDetached,
  nodeInfo,
  redoBuild,
  resetBuild,
  status,
  toggleNode,
  undoBuild,
} from "./state";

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

describe("detached nodes follow the build they belong to", () => {
  const start = () => {
    status.value = { kind: "ready", counts: {} as never, data: {} as never, graph, hiddenIds: new Set() };
    history.value = createHistory(allocate(graph, createBuild(0, 50), ix(graph, IDS.a)));
    importedDetached.value = new Set([ix(graph, 20)]);
    forgetDetachedClear();
  };
  const shown = () => [...detachedIndices.value];

  it("are dropped by a class change, back with Undo, dropped again with Redo", () => {
    start();
    expect(shown()).toEqual([ix(graph, 20)]);
    chooseClass(1);
    expect(shown()).toEqual([]);
    undoBuild();
    expect(shown()).toEqual([ix(graph, 20)]);
    redoBuild();
    expect(shown()).toEqual([]);
    // an edit on top of the new class does not bring them back
    toggleNode(ix(graph, 30));
    expect(shown()).toEqual([]);
  });

  it("are dropped by Reset and stay with other edits", () => {
    start();
    toggleNode(ix(graph, IDS.b));
    expect(shown()).toEqual([ix(graph, 20)]);
    resetBuild();
    expect(shown()).toEqual([]);
    undoBuild();
    expect(shown()).toEqual([ix(graph, 20)]);
  });

  it("stay when an edit follows an Undo of the class change", () => {
    start();
    chooseClass(1);
    undoBuild();
    toggleNode(ix(graph, IDS.b));
    expect(shown()).toEqual([ix(graph, 20)]);
  });

  it("do not come back after more edits than the history keeps", () => {
    start();
    chooseClass(1);
    for (let i = 0; i < 201; i++) changeLevel(i % 2 === 0 ? 51 : 52);
    expect(shown()).toEqual([]);
    for (let i = 0; i < 5; i++) undoBuild();
    expect(shown()).toEqual([]);
  });

  it("a new import forgets an earlier clear", () => {
    start();
    chooseClass(1);
    history.value = createHistory(allocate(graph, createBuild(0, 50), ix(graph, IDS.a)));
    forgetDetachedClear();
    expect(shown()).toEqual([ix(graph, 20)]);
  });
});

describe("the level field", () => {
  const start = () => {
    status.value = { kind: "ready", counts: {} as never, data: {} as never, graph, hiddenIds: new Set() };
    history.value = createHistory(createBuild(0, 50));
  };
  const level = () => history.value?.present.level;

  it("keeps the level when the field is cleared or unreadable", () => {
    start();
    expect(commitLevelText("")).toBe(50);
    expect(commitLevelText("  ")).toBe(50);
    expect(commitLevelText("abc")).toBe(50);
    expect(commitLevelText("0")).toBe(50);
    expect(level()).toBe(50);
  });

  it("answers the level the build holds, so the field shows the clamped value", () => {
    start();
    expect(commitLevelText("150")).toBe(100);
    expect(commitLevelText("60.4")).toBe(60);
    expect(level()).toBe(60);
  });
});
