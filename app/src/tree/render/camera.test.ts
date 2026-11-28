import { describe, expect, it } from "vitest";
import {
  centerOn,
  clampScale,
  fitBounds,
  fitBoundsWithin,
  MAX_SCALE,
  MIN_SCALE,
  pan,
  pinch,
  screenToWorld,
  visibleWorld,
  wheelFactor,
  worldToScreen,
  zoomAt,
} from "./camera";

const view = { width: 800, height: 600 };

describe("camera", () => {
  it("maps world to screen and back", () => {
    const cam = { x: 100, y: -50, scale: 0.5 };
    const s = worldToScreen(cam, 40, 80);
    expect(s).toEqual({ x: 120, y: -10 });
    expect(screenToWorld(cam, s.x, s.y)).toEqual({ x: 40, y: 80 });
  });

  it("fits the bounds into the viewport, centred", () => {
    const cam = fitBounds(view, { minX: -1000, minY: -500, maxX: 1000, maxY: 500 }, 0);
    expect(cam.scale).toBeCloseTo(0.4);
    expect(worldToScreen(cam, 0, 0)).toEqual({ x: 400, y: 300 });
    const r = visibleWorld(cam, view);
    expect(r.minX).toBeCloseTo(-1000);
    expect(r.maxX).toBeCloseTo(1000);
  });

  it("keeps padding when fitting", () => {
    const cam = fitBounds(view, { minX: 0, minY: 0, maxX: 768, maxY: 100 }, 16);
    expect(worldToScreen(cam, 0, 0).x).toBeCloseTo(16);
    expect(worldToScreen(cam, 768, 0).x).toBeCloseTo(784);
  });

  it("zooms around the cursor", () => {
    const cam = { x: 10, y: 20, scale: 0.1 };
    const before = screenToWorld(cam, 300, 200);
    const next = zoomAt(cam, 300, 200, 2);
    expect(next.scale).toBeCloseTo(0.2);
    const after = screenToWorld(next, 300, 200);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("clamps the zoom", () => {
    expect(clampScale(100)).toBe(MAX_SCALE);
    expect(clampScale(0)).toBe(MIN_SCALE);
    const cam = zoomAt({ x: 0, y: 0, scale: MAX_SCALE }, 0, 0, 10);
    expect(cam.scale).toBe(MAX_SCALE);
  });

  it("wheel up zooms in, wheel down zooms out", () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(100) * wheelFactor(-100)).toBeCloseTo(1);
  });

  it("pans by screen pixels", () => {
    expect(pan({ x: 1, y: 2, scale: 0.3 }, 5, -5)).toEqual({ x: 6, y: -3, scale: 0.3 });
  });

  it("pinch: spreading the fingers zooms in around their midpoint", () => {
    const cam = { x: 0, y: 0, scale: 0.1 };
    const before = { ax: 100, ay: 100, bx: 200, by: 100 };
    const after = { ax: 50, ay: 100, bx: 250, by: 100 };
    const next = pinch(cam, before, after);
    expect(next.scale).toBeCloseTo(0.2);
    // The world point under the midpoint stays under the midpoint.
    const w0 = screenToWorld(cam, 150, 100);
    const w1 = screenToWorld(next, 150, 100);
    expect(w1.x).toBeCloseTo(w0.x);
    expect(w1.y).toBeCloseTo(w0.y);
  });

  it("pinch: moving both fingers pans", () => {
    const next = pinch(
      { x: 0, y: 0, scale: 0.1 },
      { ax: 0, ay: 0, bx: 100, by: 0 },
      { ax: 10, ay: 20, bx: 110, by: 20 },
    );
    expect(next).toEqual({ x: 10, y: 20, scale: 0.1 });
  });

  it("centres on a point", () => {
    const cam = centerOn(view, 500, -200, 0.25);
    expect(worldToScreen(cam, 500, -200)).toEqual({ x: 400, y: 300 });
  });

  it("fits a box beside a panel and never closer than the maximum scale", () => {
    const box = { minX: 0, minY: 0, maxX: 4000, maxY: 2000 };
    const cam = fitBoundsWithin(view, box, 0.22, { left: 300, top: 60, bottom: 100 });
    // the box lies inside the free area: x from 300, y from 60 down to 500
    const a = worldToScreen(cam, box.minX, box.minY);
    const b = worldToScreen(cam, box.maxX, box.maxY);
    expect(a.x).toBeGreaterThanOrEqual(300);
    expect(b.x).toBeLessThanOrEqual(800);
    expect(a.y).toBeGreaterThanOrEqual(60);
    expect(b.y).toBeLessThanOrEqual(500);
    const tiny = fitBoundsWithin(view, { minX: 0, minY: 0, maxX: 10, maxY: 10 }, 0.22, {
      left: 0,
      top: 0,
      bottom: 0,
    });
    expect(tiny.scale).toBe(0.22);
    expect(worldToScreen(tiny, 5, 5)).toEqual({ x: 400, y: 300 });
  });
});
