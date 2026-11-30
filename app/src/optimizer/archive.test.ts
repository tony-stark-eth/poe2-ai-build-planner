import { describe, expect, it } from "vitest";
import { makeTree } from "../../tests/helpers/make-tree";
import type { Stats } from "../engine/protocol";
import { allocateNodes, createBuild } from "../tree/build";
import { buildGraph } from "../tree/model";
import { CandidateArchive, stateOfCandidate } from "./archive";
import { statsOf } from "./fake";
import type { Candidate } from "./types";

const none: Candidate = { add: [], remove: [] };
const cand = (add: number): Candidate => ({ add: [add], remove: [] });
const stats = (damage: number, defence: number, over: Partial<Stats> = {}): Stats =>
  statsOf({
    TotalDPS: damage,
    TotalEHP: defence,
    Spirit: 10,
    ReqStr: null,
    ReqDex: null,
    ReqInt: null,
    SpiritUnreserved: null,
    ...over,
  });

function archiveOf(rows: [Candidate, Stats][], goal: "damage" | "defence" = "damage") {
  const a = new CandidateArchive(goal, "TotalDPS");
  a.record([none, ...rows.map((r) => r[0])], [stats(100, 100), ...rows.map((r) => r[1])]);
  return a;
}

describe("candidate archive", () => {
  it("keeps the best tree per floor of the other value, named by the strictest class it wins", () => {
    const a = archiveOf([
      [cand(1), stats(110, 100)],
      [cand(2), stats(130, 92)],
      [cand(3), stats(150, 80)],
      [cand(4), stats(180, 60)],
    ]);
    expect(a.winners().map((w) => [w.kind, w.candidate.add[0]])).toEqual([
      ["safe", 1],
      ["balanced", 2],
      ["bold", 3],
    ]);
  });

  it("measures the floors against the build on screen when given, but never above the start's own figure", () => {
    // the round's start has 90 effective hit points, the build on screen 100
    const a = new CandidateArchive("damage", "TotalDPS", stats(100, 100));
    a.record([none], [stats(100, 90)]);
    a.record([cand(1), cand(2), cand(3)], [stats(130, 95), stats(150, 80), stats(160, 70)]);
    // 95 keeps what the start has (and the build's safe share only by the start's rule); 80 keeps the bold floor; 70 neither
    expect(a.winners().map((w) => [w.kind, w.candidate.add[0]])).toEqual([
      ["safe", 1],
      ["bold", 2],
    ]);
    // a start the fit lowered to 60: nothing is asked beyond it
    const low = new CandidateArchive("damage", "TotalDPS", stats(100, 100));
    low.record([none], [stats(100, 60)]);
    low.record([cand(1)], [stats(130, 60)]);
    expect(low.winners().map((w) => w.candidate.add[0])).toEqual([1]);
  });

  it("drops a class whose winner is the tree of a stricter class", () => {
    const only = archiveOf([[cand(1), stats(110, 100)]]);
    expect(only.winners().map((w) => w.kind)).toEqual(["safe"]);
    const two = archiveOf([
      [cand(1), stats(110, 100)],
      [cand(2), stats(130, 80)],
    ]);
    expect(two.winners().map((w) => [w.kind, w.candidate.add[0]])).toEqual([
      ["safe", 1],
      ["bold", 2],
    ]);
  });

  it("never keeps a tree that is not better than the build on the goal's value", () => {
    const a = archiveOf([
      [cand(1), stats(90, 140)],
      [cand(2), stats(100, 100)],
    ]);
    expect(a.winners()).toEqual([]);
    // the build's own empty candidate is no proposal
    expect(archiveOf([]).winners()).toEqual([]);
  });

  it("leaves out a tree that widens an attribute gap or breaks a constraint", () => {
    const needs = { Str: 10, ReqStr: 20 };
    const a = new CandidateArchive("damage", "TotalDPS");
    a.record(
      [none, cand(1), cand(2), cand(3)],
      [
        stats(100, 100, needs),
        stats(150, 100, { Str: 5, ReqStr: 20 }),
        stats(140, 100, { Str: 12, ReqStr: 20 }),
        stats(160, 100, { ...needs, Spirit: -5, SpiritUnreserved: -5 }),
      ],
    );
    expect(a.winners().map((w) => w.candidate.add[0])).toEqual([2]);
  });

  it("ignores answers before the build's own numbers are known, and failed candidates", () => {
    const a = new CandidateArchive("damage", "TotalDPS");
    a.record([cand(1)], [stats(150, 100)]);
    a.record([none, cand(2)], [stats(100, 100), null]);
    expect(a.winners()).toEqual([]);
  });

  it("takes defence as the goal's value and damage as the other side", () => {
    const a = archiveOf(
      [
        [cand(1), stats(100, 120)],
        [cand(2), stats(80, 160)],
      ],
      "defence",
    );
    expect(a.winners().map((w) => [w.kind, w.candidate.add[0]])).toEqual([
      ["safe", 1],
      ["bold", 2],
    ]);
  });

  it("watches an evaluator without changing its answers", async () => {
    const a = new CandidateArchive("damage", "TotalDPS");
    const answers = [stats(100, 100), stats(120, 100)];
    const watched = a.watch({ evaluate: async () => answers });
    expect(await watched.evaluate([none, cand(1)])).toBe(answers);
    expect(a.winners()).toHaveLength(1);
  });
});

describe("stateOfCandidate", () => {
  const graph = buildGraph(
    makeTree({
      nodes: [{ id: 1, start: [0] }, { id: 10 }, { id: 11 }, { id: 12, attribute: true }],
      edges: [
        [1, 10],
        [10, 11],
        [10, 12],
      ],
    }),
  );
  it("applies the difference and its attribute choices", () => {
    const base = allocateNodes(graph, createBuild(0, 10), [graph.indexById.get(10) as number]);
    const i11 = graph.indexById.get(11) as number;
    const i12 = graph.indexById.get(12) as number;
    const state = stateOfCandidate(base, {
      add: [i11, i12],
      remove: [graph.indexById.get(10) as number],
      attributes: { [i12]: "dexterity" },
    });
    expect([...state.allocated].sort()).toEqual([i11, i12].sort());
    expect(state.attributes.get(i12)).toBe("dexterity");
  });
});
