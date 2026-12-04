import { describe, expect, it } from "vitest";
import { IDS, makeWorld } from "../../tests/helpers/world";
import { createBuild } from "../tree/build";
import { DIM, EdgeLook, HIT, NodeLook } from "../tree/render/states";
import {
  computeStepLooks,
  hasNodes,
  neighbourStep,
  type StepNodes,
  splitSteps,
  stepPoints,
} from "./guide-step-view";
import { type GuideLayout, stepSectionIndexes } from "./guide-view";

// invented node ids
const step = (passive: number[], ascendancy: number[] = []): StepNodes => ({
  passiveNodes: passive.map((id) => ({ id })),
  ascendancyNodes: ascendancy.map((id) => ({ id })),
});

const sections = [step([1, 2]), step([3], [30, 31]), step([]), step([4, 5])];

describe("splitSteps", () => {
  it("the first step has nothing before it", () => {
    expect(splitSteps(sections, 0)).toEqual({ before: [], now: [1, 2], later: [3, 30, 31, 4, 5] });
  });

  it("the last step has nothing after it", () => {
    expect(splitSteps(sections, 3)).toEqual({ before: [1, 2, 3, 30, 31], now: [4, 5], later: [] });
  });

  it("a step without nodes shows none and keeps the others apart", () => {
    const s = splitSteps(sections, 2);
    expect(s.now).toEqual([]);
    expect(s.before).toEqual([1, 2, 3, 30, 31]);
    expect(s.later).toEqual([4, 5]);
    expect(hasNodes(sections[2] as StepNodes)).toBe(false);
    expect(hasNodes(sections[0] as StepNodes)).toBe(true);
  });

  it("counts ascendancy nodes with the passive ones", () => {
    expect(splitSteps(sections, 1).now).toEqual([3, 30, 31]);
    expect(splitSteps(sections, 2).before).toContain(30);
  });

  it("every node is in exactly one set", () => {
    for (let i = 0; i < sections.length; i++) {
      const s = splitSteps(sections, i);
      expect([...s.before, ...s.now, ...s.later].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 30, 31]);
    }
  });
});

describe("stepSectionIndexes", () => {
  const layout = (headings: string[]): GuideLayout => ({
    title: "t",
    sections: headings.map((heading) => ({ heading, parts: [] })),
    about: [],
  });
  const steps = [{ label: "End of Act 1" }, { label: "Level 60" }];

  it("finds the steps among the sections, with or without the player's mark", () => {
    const marked = layout(["At a glance", "End of Act 1 (level 12), behind you", "Level 60", "Gear"]);
    expect(stepSectionIndexes(steps, marked)).toEqual([1, 2]);
    const here = layout(["End of Act 1 (level 12)", "Level 60, you are here"]);
    expect(stepSectionIndexes(steps, here)).toEqual([0, 1]);
  });

  it("says null when the steps do not stand one after the other", () => {
    expect(stepSectionIndexes(steps, layout(["End of Act 1 (level 12)", "Gear", "Level 60"]))).toBeNull();
    expect(stepSectionIndexes(steps, layout(["Gear"]))).toBeNull();
    expect(stepSectionIndexes([], layout(["Gear"]))).toBeNull();
  });
});

describe("neighbourStep", () => {
  it("skips steps without nodes and says null at the ends", () => {
    // steps: 0 has nodes, 1 has, 2 has none, 3 has
    expect(neighbourStep(sections, 1, 1)).toBe(3);
    expect(neighbourStep(sections, 3, -1)).toBe(1);
    expect(neighbourStep(sections, 3, 1)).toBeNull();
    expect(neighbourStep(sections, 0, -1)).toBeNull();
    expect(neighbourStep([step([1]), step([]), step([])], 0, 1)).toBeNull();
  });
});

describe("computeStepLooks", () => {
  const g = makeWorld();
  const at = (id: number) => g.indexById.get(id) as number;
  const edgeOf = (a: number, b: number) =>
    g.edges.findIndex((e) => (e.from === at(a) && e.to === at(b)) || (e.from === at(b) && e.to === at(a)));
  const looks = computeStepLooks(g, createBuild(0, 10), {
    before: [IDS.a],
    now: [IDS.b],
    later: [IDS.keystone, IDS.notable],
  });

  it("draws the step's nodes bright, earlier ones and the start taken but muted, the rest dimmed", () => {
    expect(looks.nodes[at(IDS.b)]).toBe(NodeLook.allocated | HIT);
    expect(looks.nodes[at(IDS.a)]).toBe(NodeLook.allocated | DIM);
    expect(looks.nodes[at(IDS.startAlpha)]).toBe(NodeLook.allocated | DIM);
    expect(looks.nodes[at(IDS.keystone)]).toBe(NodeLook.normal | DIM);
    expect(looks.nodes[at(IDS.notable)]).toBe(NodeLook.normal | DIM);
    expect(looks.nodes[at(IDS.betaNear)]).toBe(NodeLook.normal | DIM);
  });

  it("makes a connection bright only when one end is a node of the step", () => {
    expect(looks.edges[edgeOf(IDS.startAlpha, IDS.a)]).toBe(EdgeLook.allocated | DIM);
    expect(looks.edges[edgeOf(IDS.a, IDS.b)]).toBe(EdgeLook.allocated);
    expect(looks.edges[edgeOf(IDS.b, IDS.keystone)]).toBe(EdgeLook.normal);
    expect(looks.edges[edgeOf(IDS.keystone, IDS.betaMid)]).toBe(EdgeLook.normal | DIM);
  });
});

describe("stepPoints", () => {
  it("does not count a node that costs no point", () => {
    const section: StepNodes = {
      passiveNodes: [{ id: 1 }, { id: 2, free: true }, { id: 3 }],
      ascendancyNodes: [{ id: 30 }, { id: 31, free: true }],
    };
    expect(splitSteps([section], 0).now).toHaveLength(5);
    expect(stepPoints(section)).toBe(3);
  });
});
