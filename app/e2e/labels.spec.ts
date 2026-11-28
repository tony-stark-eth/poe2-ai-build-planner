import { expect, type Page, test } from "@playwright/test";
import { N, ready, serveFixture } from "./support";

// 900 high: the stats bar takes room from the canvas, and the labels need the notable 650 units below on screen.
test.use({ viewport: { width: 1200, height: 900 } });

const labels = (page: Page) => page.evaluate(() => window.__planner?.labels() ?? []);

test("names appear at close zoom, important nodes first, only for nodes on screen", async ({ page }) => {
  await serveFixture(page);
  await page.goto("/");
  await ready(page);

  // The whole tree: no names.
  expect(await labels(page)).toEqual([]);

  await page.evaluate((id) => window.__planner?.focus(id, 0.3), N.T);
  expect(await labels(page)).toEqual([]);

  await page.evaluate((id) => window.__planner?.focus(id, 0.6), N.B2);
  const near = await labels(page);
  expect(near.slice(0, 2)).toEqual(["Odd Keystone", "Target Notable"]);
  expect(near).toContain("Left One");
  // The other class start is 3,000 units away, far off screen.
  expect(near).not.toContain("MOCKER");

  // Moving the camera away changes the names with it.
  await page.evaluate((id) => window.__planner?.focus(id, 0.6), N.R1);
  const far = await labels(page);
  expect(far).toContain("Mock Node");
  expect(far).not.toContain("Target Notable");
});

test("names stay while a search dims the nodes", async ({ page }) => {
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
  await page.evaluate((id) => window.__planner?.focus(id, 0.6), N.B2);
  await page.getByTestId("search-input").fill("widgets");
  const labelsWhileSearching = await labels(page);
  expect(labelsWhileSearching).toContain("Left One");
  expect(labelsWhileSearching).toContain("Target Notable");
});
