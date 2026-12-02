import { describe, expect, it } from "vitest";
import { nextActionView } from "./next-action";

describe("nextActionView", () => {
  it("makes Optimise the main action while points are free", () => {
    expect(nextActionView(4, 75)).toEqual({
      title: "4 points not spent",
      sentence: "Optimise looks for where they help most.",
      primary: "optimise",
    });
    expect(nextActionView(1, 75).title).toBe("1 point not spent");
  });

  it("makes the guide the main action when no point is free", () => {
    expect(nextActionView(0, 75)).toEqual({
      title: "All 75 points are spent",
      sentence: "The leveling guide shows the order to take them, level by level.",
      primary: "guide",
    });
    expect(nextActionView(0, null).title).toBe("All points are spent");
  });
});
