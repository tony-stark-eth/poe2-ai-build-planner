import { expect, type Page, test } from "@playwright/test";
import { allocatedIds, N, nodePoint, ready, serveFixture } from "./support";

async function open(page: Page, options: { atlas?: boolean } = {}) {
  await serveFixture(page, options);
  await page.goto("/");
  await ready(page);
}

async function clickNode(page: Page, id: number) {
  const p = await nodePoint(page, id);
  await page.mouse.click(p.x, p.y);
}

test.describe("tree with mouse", () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  test("draws the tree on a canvas with the invented atlas", async ({ page }) => {
    await open(page);
    await expect(page.locator("canvas")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__planner?.atlas())).toBe("ready");
    const box = await page.locator("canvas").boundingBox();
    // the tree lies beside the left column
    expect(box?.width).toBeGreaterThan(700);
    expect(box?.height).toBeGreaterThan(500);
    await expect(page.getByTestId("disclaimer")).toBeVisible();
    await expect(page.getByTestId("data-state")).toBeVisible();
  });

  test("hover shows the tooltip with the path cost", async ({ page }) => {
    await open(page);
    const p = await nodePoint(page, N.T);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("tooltip")).toBeVisible();
    await expect(page.getByTestId("node-name")).toHaveText("Target Notable");
    await expect(page.getByTestId("tooltip")).toContainText("10% more Gizmos");
    await expect(page.getByTestId("tooltip-action")).toHaveText("Allocate: 3 nodes, 3 points");
    await page.mouse.move(5, 5);
    await expect(page.getByTestId("tooltip")).toBeHidden();
  });

  test("click allocates along the shortest path; undo and redo", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("points-passive-used")).toHaveText("0");
    await clickNode(page, N.T);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");

    await page.getByTestId("undo").click();
    expect(await allocatedIds(page)).toEqual([]);
    await expect(page.getByTestId("points-passive-used")).toHaveText("0");
    await page.getByTestId("redo").click();
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
  });

  test("removal preview counts what goes with it, click removes", async ({ page }) => {
    await open(page);
    await clickNode(page, N.T);
    const p = await nodePoint(page, N.A1);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("tooltip-action")).toHaveText("Remove: also removes 2 other nodes");
    await page.mouse.click(p.x, p.y);
    expect(await allocatedIds(page)).toEqual([]);
  });

  test("dragging pans and does not allocate; the wheel zooms", async ({ page }) => {
    await open(page);
    const before = await page.evaluate(() => window.__planner?.camera());
    const p = await nodePoint(page, N.T);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 120, p.y + 40, { steps: 5 });
    await page.mouse.up();
    const after = await page.evaluate(() => window.__planner?.camera());
    expect((after?.x ?? 0) - (before?.x ?? 0)).toBeCloseTo(120, 0);
    expect(await allocatedIds(page)).toEqual([]);

    await page.mouse.wheel(0, -400);
    await expect
      .poll(async () => (await page.evaluate(() => window.__planner?.camera()))?.scale ?? 0)
      .toBeGreaterThan(after?.scale ?? 0);
  });

  test("Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo; not while a field has the focus; the tooltips name the keys", async ({
    page,
  }) => {
    await open(page);
    await clickNode(page, N.A1);
    expect(await allocatedIds(page)).toEqual([N.A1]);
    await page.keyboard.press("Control+z");
    expect(await allocatedIds(page)).toEqual([]);
    await page.keyboard.press("Control+y");
    expect(await allocatedIds(page)).toEqual([N.A1]);
    await page.keyboard.press("Control+z");
    expect(await allocatedIds(page)).toEqual([]);
    await page.keyboard.press("Control+Shift+z");
    expect(await allocatedIds(page)).toEqual([N.A1]);
    // in a text field the keys belong to the field
    await page.getByTestId("search-input").focus();
    await page.keyboard.press("Control+z");
    expect(await allocatedIds(page)).toEqual([N.A1]);
    await expect(page.getByTestId("undo")).toHaveAttribute("title", /^Undo \((Ctrl|Cmd)\+Z\)$/);
    await expect(page.getByTestId("redo")).toHaveAttribute("title", /(Ctrl|Cmd)\+Y.*(Ctrl|Cmd)\+Shift\+Z/);
  });

  test("changing the class resets the build and moves the camera to its start", async ({ page }) => {
    await open(page);
    await clickNode(page, N.T);
    await page.getByTestId("class-select").selectOption({ label: "Mocker" });
    expect(await allocatedIds(page)).toEqual([]);
    const canvas = await page.locator("canvas").boundingBox();
    const middle = (canvas?.x ?? 0) + (canvas?.width ?? 0) / 2;
    await expect.poll(async () => (await nodePoint(page, N.R)).x).toBeCloseTo(middle, -1);
    const r = await nodePoint(page, N.R1);
    await page.mouse.click(r.x, r.y);
    expect(await allocatedIds(page)).toEqual([N.R1]);
    await page.getByTestId("undo").click();
    await page.getByTestId("undo").click();
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
  });

  test("level sets the passive maximum; reset clears the build", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("points-passive-max")).toHaveText("123");
    await page.getByTestId("level-input").fill("20");
    await page.getByTestId("level-input").press("Enter");
    await expect(page.getByTestId("points-passive-max")).toHaveText("43");
    await clickNode(page, N.K);
    await expect(page.getByTestId("points-passive-used")).toHaveText("4");
    await page.getByTestId("reset").click();
    await expect(page.getByTestId("points-passive-used")).toHaveText("0");
  });

  test("the build survives a reload", async ({ page }) => {
    await open(page);
    await clickNode(page, N.T);
    // The build is written shortly after each change.
    await page.waitForTimeout(400);
    await page.reload();
    await ready(page);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
  });

  test("without the atlas the tree is drawn with plain shapes and still works", async ({ page }) => {
    await open(page, { atlas: false });
    await expect.poll(() => page.evaluate(() => window.__planner?.atlas())).toBe("fallback");
    await clickNode(page, N.T);
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
  });

  test("camera tour reports numbers in the debug panel", async ({ page }) => {
    await open(page);
    await page.getByTestId("debug-toggle").click();
    await expect(page.getByTestId("debug-panel")).toBeVisible();
    await page.getByTestId("tour-run").click();
    await expect(page.getByTestId("tour-result")).toHaveValue(/avg fps: \d/, { timeout: 20_000 });
    await expect(page.getByTestId("tour-result")).toHaveValue(/script per frame: [\d.]+ ms/);
  });
});

test.describe("tree with touch", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("tap selects and shows the bottom bar; the button allocates", async ({ page }) => {
    await open(page);
    const p = await nodePoint(page, N.T);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.getByTestId("selection-bar")).toBeVisible();
    await expect(page.getByTestId("selection-bar")).toContainText("Target Notable");
    await expect(page.getByTestId("selection-bar")).toContainText("Allocate: 3 nodes, 3 points");
    expect(await allocatedIds(page)).toEqual([]);
    await page.getByTestId("selection-apply").click();
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
    await expect(page.getByTestId("points-passive-used")).toHaveText("3");
    await expect(page.getByTestId("selection-apply")).toHaveText("Remove");
    await page.getByTestId("selection-close").click();
    await expect(page.getByTestId("selection-bar")).toBeHidden();
  });

  test("the page fills the phone screen with a dark background", async ({ page }) => {
    await open(page);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(15, 13, 11)");
    const theme = await page.locator('meta[name="theme-color"]').getAttribute("content");
    expect(theme).toBe("#0f0d0b");
    const footer = await page.locator("footer").boundingBox();
    expect((footer?.y ?? 0) + (footer?.height ?? 0)).toBeCloseTo(780, 0);
  });
});
