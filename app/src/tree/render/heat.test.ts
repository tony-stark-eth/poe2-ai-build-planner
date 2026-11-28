import { describe, expect, it } from "vitest";
import {
  HEAT_MIN_PX,
  HEAT_TOP_MIN_PX,
  heatAlpha,
  heatDiameter,
  heatNodes,
  heatSize,
  heatStrength,
  heatTint,
  topHeatNodes,
} from "./heat";

describe("heat colour and size", () => {
  it("runs from brown to pale gold, linear in RGB", () => {
    expect(heatTint(0)).toBe(0xb5651d);
    expect(heatTint(1)).toBe(0xffe08a);
    expect(heatTint(0.5)).toBe(0xdaa354);
    expect(heatTint(7)).toBe(0xffe08a);
  });

  it("gets more opaque and larger with strength", () => {
    expect(heatAlpha(0)).toBeCloseTo(0.3);
    expect(heatAlpha(1)).toBeCloseTo(0.9);
    expect(heatDiameter(100, 0)).toBeCloseTo(180);
    expect(heatDiameter(100, 1)).toBeCloseTo(320);
  });

  it("takes the square root of the share of the largest value", () => {
    expect(heatStrength(25, 100)).toBeCloseTo(0.5);
    expect(heatStrength(100, 100)).toBe(1);
    expect(heatStrength(0, 100)).toBe(0);
    expect(heatStrength(5, 0)).toBe(0);
    expect(heatStrength(500, 100)).toBe(1);
  });

  it("keeps a minimum size on screen when zoomed out, and the natural size when zoomed in", () => {
    const natural = heatDiameter(100, 0.5);
    // zoomed out: 14 px for the strongest, 6 px for the others
    expect(heatSize(100, 0.5, 0.01, true) * 0.01).toBeCloseTo(HEAT_TOP_MIN_PX);
    expect(heatSize(100, 0.5, 0.01, false) * 0.01).toBeCloseTo(HEAT_MIN_PX);
    // zoomed in: never larger than natural
    expect(heatSize(100, 0.5, 1, true)).toBe(natural);
    expect(heatSize(100, 0.5, 5, false)).toBe(natural);
  });
});

describe("which nodes glow", () => {
  const values = Float32Array.from([Number.NaN, 0, 100, 2, 3.2, 50, 10, 3.5]);

  it("takes nodes above 3 % of the largest value that are eligible", () => {
    expect(heatNodes(values, 100, () => true)).toEqual([2, 4, 5, 6, 7]);
    expect(heatNodes(values, 100, (i) => i !== 5)).toEqual([2, 4, 6, 7]);
  });

  it("takes none when nothing is positive", () => {
    expect(heatNodes(values, 0, () => true)).toEqual([]);
  });

  it("finds the strongest nodes, ties by index", () => {
    const top = topHeatNodes(values, [2, 4, 5, 6, 7], 3);
    expect([...top].sort()).toEqual([2, 5, 6]);
    const tie = topHeatNodes(Float32Array.from([1, 1, 1]), [0, 1, 2], 2);
    expect([...tie].sort()).toEqual([0, 1]);
  });
});
