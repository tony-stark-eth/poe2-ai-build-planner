import { expect, type Page, test } from "@playwright/test";
import { N, nodePoint, ready, serveFixture } from "./support";

test.use({ viewport: { width: 1200, height: 800 } });

const width = (page: Page, id: number) => page.evaluate((i) => window.__planner?.frameWidth(i) ?? 0, id);

test("far out, notables and keystones stay dots and allocated nodes stay visible at every zoom", async ({
  page,
}) => {
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
  await expect.poll(() => page.evaluate(() => window.__planner?.atlas())).toBe("ready");

  // Closest zoom first: natural sizes (the invented atlas has 64 unit frames).
  await page.evaluate((id) => window.__planner?.focus(id, 0.5), N.T);
  expect(await width(page, N.A1)).toBeCloseTo(32, 0);

  // Overview: a plain passive is about one pixel, notable and keystone have their minimum.
  await page.evaluate((id) => window.__planner?.focus(id, 0.01), N.T);
  expect(await width(page, N.A1)).toBeLessThan(1);
  expect(await width(page, N.T)).toBeGreaterThanOrEqual(7.9);
  expect(await width(page, N.K)).toBeGreaterThanOrEqual(9.9);
  expect(await width(page, N.R)).toBeGreaterThanOrEqual(13.9);

  // Allocate a path (through the search and the details bar), then look from far away again.
  await page.getByTestId("search-input").fill("target notable");
  await page.getByTestId("search-input").press("Enter");
  await page.getByTestId("selection-apply").click();
  await page.getByTestId("search-input").press("Escape");
  await page.getByTestId("selection-close").click();
  for (const scale of [0.5, 0.2, 0.05, 0.02, 0.008]) {
    await page.evaluate(({ id, s }) => window.__planner?.focus(id, s), { id: N.A1, s: scale });
    expect(await width(page, N.A1), `A1 at ${scale}`).toBeGreaterThanOrEqual(
      Math.min(6, 32 * 2 * scale) - 0.1,
    );
    expect(await width(page, N.A2), `A2 at ${scale}`).toBeGreaterThanOrEqual(5.9 * Math.min(1, 1));
  }
  // The node can still be pointed at: the hit area follows the screen size.
  await page.evaluate((id) => window.__planner?.focus(id, 0.01), N.A1);
  const p = await nodePoint(page, N.A1);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId("tooltip")).toBeVisible();

  // Search hits and unallocated small nodes: a hit is enlarged, the rest is not.
  await page.getByTestId("search-input").fill("right one");
  expect(await width(page, N.B1)).toBeGreaterThanOrEqual(5.9);
  expect(await width(page, N.B2)).toBeLessThan(1);
});
