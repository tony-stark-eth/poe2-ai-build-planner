import { describe, expect, it } from "vitest";
import { hasNodes, type StepNodes, splitSteps } from "./guide-step-view";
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
