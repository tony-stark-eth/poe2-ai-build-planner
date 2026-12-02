import { expect, type Page, test } from "@playwright/test";
import { fixtureTree, importAny, N, nodePoint, plainEngine, ready, serveFixture } from "./support";

// The phone layout (max-width 640 px): one header row, the More sheet, the floating buttons, the one-row footer.
// Names as long as the longest of the real export.
const CLASS = "Mercenary";
const ASCENDANCY = "Gemling Legionnaire";

function tree(): string {
  const data = JSON.parse(fixtureTree());
  data.classes[0].name = CLASS;
  data.classes[0].ascendancies = [{ id: "Mercenary1", name: ASCENDANCY }];
  // a released ascendancy has a named start node
  data.nodes["300"] = {
    ...data.nodes[String(N.A1)],
    skill: 300,
    id: "fixture_300",
    name: "ASC START",
    stats: [],
    x: -900,
    y: 300,
    out: [],
    in: [],
    isAscendancyStart: true,
    ascendancyId: "Mercenary1",
  };
  data.groups["1"].nodes.push("300");
  return JSON.stringify(data);
}

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

async function open(page: Page) {
  await plainEngine(page, { className: CLASS, ascendancyName: "" });
  await serveFixture(page, { tree: tree() });
  await page.goto("/");
  await ready(page);
  await importAny(page);
}

const height = async (page: Page, testId: string) =>
  (await page.getByTestId(testId).boundingBox())?.height ?? 0;

test("the header is one row, at most 56 px high, with the longest names", async ({ page }) => {
  await open(page);
  await page.getByTestId("ascendancy-select").selectOption({ label: ASCENDANCY });
  const header = page.locator("header.toolbar");
  expect((await header.boundingBox())?.height ?? 99).toBeLessThanOrEqual(56);
  // every control sits on the same row: none starts below the middle of the header
  const tops = await header.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.children].map((c) => c.getBoundingClientRect().top - box.top);
  });
  for (const top of tops) expect(top).toBeLessThan(28);
  expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // the counters are still named for a screen reader
  await expect(page.getByTestId("points-passive")).toBeVisible();
  await expect(page.getByTestId("points-ascendancy")).toBeVisible();
  expect(await height(page, "more-toggle")).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId("level-input")).toHaveCount(0);
  await expect(page.getByTestId("reset")).toHaveCount(0);
});

test("the More sheet changes the level and resets the build", async ({ page }) => {
  await open(page);
  await page.getByTestId("more-toggle").tap();
  await expect(page.getByTestId("more-sheet")).toBeVisible();
  await expect(page.getByTestId("quest-note")).toHaveText(/points from quests/);
  const level = page.getByTestId("level-input");
  expect((await level.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await level.fill("80");
  await level.blur();
  await page.getByTestId("more-backdrop").tap({ position: { x: 10, y: 120 } });
  await expect(page.getByTestId("more-sheet")).toHaveCount(0);
  expect(await page.evaluate(() => window.__planner?.build()?.level)).toBe(80);

  await page.mouse.click(...(await point(page, N.A1)));
  await expect(page.getByTestId("points-passive-used")).toHaveText("1");
  await page.getByTestId("more-toggle").tap();
  await page.getByTestId("reset").tap();
  await expect(page.getByTestId("more-sheet")).toHaveCount(0);
  await expect(page.getByTestId("points-passive-used")).toHaveText("0");
});

async function point(page: Page, id: number): Promise<[number, number]> {
  const p = await nodePoint(page, id);
  return [p.x, p.y];
}

test("Search, Undo and Redo float over the tree as 44 px round buttons", async ({ page }) => {
  await open(page);
  for (const id of ["search-toggle", "undo", "redo"]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    // over the lower left corner of the tree, above the footer
    expect(box?.x ?? 999).toBeLessThan(180);
    // and above the build sheet that peeks over the lower edge of the tree
    const sheet = await page.getByTestId("build-sheet").boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual((sheet?.y ?? 0) + 1);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan((sheet?.y ?? 0) - 80);
  }
  await expect(page.getByTestId("undo")).toBeDisabled();
  await expect(page.getByTestId("redo")).toBeDisabled();

  await page.mouse.click(...(await point(page, N.A1)));
  await expect(page.getByTestId("points-passive-used")).toHaveText("1");
  await expect(page.getByTestId("undo")).toBeEnabled();
  await page.getByTestId("undo").tap();
  await expect(page.getByTestId("points-passive-used")).toHaveText("0");
  await expect(page.getByTestId("redo")).toBeEnabled();
  await page.getByTestId("redo").tap();
  await expect(page.getByTestId("points-passive-used")).toHaveText("1");
});

test("the search field is a row under the header", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("search-input")).toHaveCount(0);
  await page.getByTestId("search-toggle").tap();
  const input = page.getByTestId("search-input");
  await expect(input).toBeVisible();
  const header = await page.locator("header.toolbar").boundingBox();
  const row = await input.boundingBox();
  expect(row?.y ?? 0).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
  await input.fill("widgets");
  await expect(page.getByTestId("search-count")).toHaveText(/hit/);
  await page.getByTestId("search-clear").tap();
  await page.getByTestId("search-toggle").tap();
  await expect(input).toHaveCount(0);
});

test("the footer holds the disclaimer, data version and Debug, all on the screen", async ({ page }) => {
  await open(page);
  const footer = await page.locator("footer").boundingBox();
  // the disclaimer wraps to two lines of 12 px text (about 41 px), no higher than one tap target
  expect(footer?.height ?? 99).toBeLessThanOrEqual(44);
  for (const id of ["disclaimer", "data-version", "debug-toggle"]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 999) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  }
  const disclaimer = page.getByTestId("disclaimer");
  await expect(disclaimer).toBeVisible();
  expect(await disclaimer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(page.getByTestId("data-version")).toBeVisible();
  await expect(page.getByTestId("debug-toggle")).toBeVisible();
  // the long line of counts is in the Debug panel
  await expect(page.getByTestId("node-count")).toHaveCount(0);
  await page.getByTestId("debug-toggle").tap();
  await expect(page.getByTestId("node-count")).toBeVisible();
  await expect(page.getByTestId("data-version")).toHaveCount(1);
});

test("an open Debug panel leaves the tree its place, and the round buttons stay inside the tree", async ({
  page,
}) => {
  await open(page);
  await page.getByTestId("debug-toggle").tap();
  const panel = await page.getByTestId("debug-panel").boundingBox();
  expect(panel?.height ?? 999).toBeLessThanOrEqual(740 * 0.4 + 0.5);
  const area = await page.locator(".tree-area").boundingBox();
  expect(area?.height ?? 0).toBeGreaterThanOrEqual(120);
  const buttons = await page.locator(".float-actions").boundingBox();
  expect(buttons?.y ?? -1).toBeGreaterThanOrEqual(area?.y ?? 0);
  // the last control of the panel is reachable by scrolling
  await page.getByTestId("tour-result").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("tour-result")).toBeInViewport();
});

test("the tree gets at least 60 percent of the height", async ({ page }) => {
  await open(page);
  const area = await page.locator(".tree-area").boundingBox();
  expect((area?.height ?? 0) / 740).toBeGreaterThanOrEqual(0.6);
});

test("the numbers sit in a sheet over the tree: the handle pulls it up, the page does not scroll sideways", async ({
  page,
}) => {
  await open(page);
  const handle = page.getByTestId("sheet-handle");
  await expect(handle).toBeVisible();
  expect((await handle.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await handle.tap();
  await expect(page.getByTestId("build-sheet")).toHaveAttribute("data-open", "true");
});

test("a wider screen keeps the toolbar with its buttons", async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const id of ["level-input", "undo", "redo", "reset", "search-input"]) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await expect(page.getByTestId("more-toggle")).toHaveCount(0);
  await expect(page.getByTestId("search-toggle")).toHaveCount(0);
});
