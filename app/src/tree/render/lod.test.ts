import { describe, expect, it } from "vitest";
import { fitBounds, MAX_SCALE, MIN_SCALE } from "./camera";
import { detailFor, ICON_MIN_SCALE, LABEL_MIN_SCALE } from "./lod";

describe("level of detail", () => {
  it("draws only frames far out", () => {
    expect(detailFor(MIN_SCALE)).toEqual({ frames: true, icons: false, labels: false });
  });

  it("adds icons from medium zoom and labels close up", () => {
    expect(detailFor(ICON_MIN_SCALE).icons).toBe(true);
    expect(detailFor(ICON_MIN_SCALE * 0.99).icons).toBe(false);
    expect(detailFor(LABEL_MIN_SCALE).labels).toBe(true);
    expect(detailFor(MAX_SCALE)).toEqual({ frames: true, icons: true, labels: true });
  });

  it("the whole real-sized tree on a desktop or a phone shows no icons", () => {
    // Bounds of export 0.5.5, rounded.
    const bounds = { minX: -22600, minY: -18700, maxX: 21800, maxY: 20100 };
    expect(detailFor(fitBounds({ width: 1280, height: 720 }, bounds).scale).icons).toBe(false);
    expect(detailFor(fitBounds({ width: 390, height: 700 }, bounds).scale).icons).toBe(false);
  });

  it("an icon is at least 4 CSS pixels wide when it appears", () => {
    // Smallest icon: 34 sheet pixels at sheet scale 0.5.
    expect(68 * ICON_MIN_SCALE).toBeGreaterThanOrEqual(4);
  });
});
