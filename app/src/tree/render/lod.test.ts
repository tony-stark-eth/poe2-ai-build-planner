import { describe, expect, it } from "vitest";
import { fitBounds, MAX_SCALE, MIN_SCALE } from "./camera";
import {
  BOOST_MAX_SCALE,
  detailFor,
  EMPHASIS_MIN_DIAMETER_PX,
  Emphasis,
  ICON_MIN_SCALE,
  LABEL_MIN_SCALE,
  MIN_DIAMETER_PX,
  sizeBoost,
} from "./lod";
import { RADIUS } from "./looks";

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

describe("minimum size on screen", () => {
  const whole = fitBounds(
    { width: 1280, height: 720 },
    { minX: -22600, minY: -18700, maxX: 21800, maxY: 20100 },
  ).scale;

  it("draws notables, keystones, sockets and class starts at their minimum in the overview", () => {
    for (const shape of ["notable", "keystone", "jewel", "classStart", "ascNotable"] as const) {
      const drawn = 2 * RADIUS[shape] * whole * sizeBoost(shape, Emphasis.none, whole);
      expect(drawn, shape).toBeCloseTo(MIN_DIAMETER_PX[shape], 5);
      expect(drawn, shape).toBeGreaterThanOrEqual(7);
    }
  });

  it("leaves plain passives alone unless they are emphasised", () => {
    expect(sizeBoost("small", Emphasis.none, whole)).toBe(1);
    expect(sizeBoost("ascSmall", Emphasis.none, whole)).toBe(1);
    const owned = 2 * RADIUS.small * whole * sizeBoost("small", Emphasis.owned, whole);
    expect(owned).toBeCloseTo(EMPHASIS_MIN_DIAMETER_PX[Emphasis.owned], 5);
    // Search hits and targets are larger still, so that they can be found.
    const marked = 2 * RADIUS.small * whole * sizeBoost("small", Emphasis.marked, whole);
    expect(marked).toBeCloseTo(EMPHASIS_MIN_DIAMETER_PX[Emphasis.marked], 5);
    expect(marked).toBeGreaterThan(owned);
  });

  it("keeps allocated nodes at least as large as the minimum whatever the zoom", () => {
    for (const scale of [0.008, 0.02, 0.04, 0.0588, 0.07]) {
      for (const shape of Object.keys(RADIUS) as (keyof typeof RADIUS)[]) {
        const drawn = 2 * RADIUS[shape] * scale * sizeBoost(shape, Emphasis.owned, scale);
        expect(drawn, `${shape} at ${scale}`).toBeGreaterThanOrEqual(
          EMPHASIS_MIN_DIAMETER_PX[Emphasis.owned] - 1e-9,
        );
      }
    }
  });

  it("never shrinks a node and changes nothing once zoomed in", () => {
    expect(sizeBoost("keystone", Emphasis.marked, 0.5)).toBe(1);
    expect(sizeBoost("notable", Emphasis.none, 1.5)).toBe(1);
    for (const shape of Object.keys(RADIUS) as (keyof typeof RADIUS)[]) {
      expect(sizeBoost(shape, Emphasis.marked, BOOST_MAX_SCALE)).toBeCloseTo(1, 9);
      expect(sizeBoost(shape, Emphasis.marked, BOOST_MAX_SCALE * 1.01)).toBe(1);
    }
  });

  it("is over well before names appear, and barely changes frames once icons show", () => {
    expect(BOOST_MAX_SCALE).toBeLessThan(LABEL_MIN_SCALE);
    for (const shape of Object.keys(RADIUS) as (keyof typeof RADIUS)[]) {
      expect(sizeBoost(shape, Emphasis.marked, ICON_MIN_SCALE), shape).toBeLessThan(1.5);
    }
  });
});
