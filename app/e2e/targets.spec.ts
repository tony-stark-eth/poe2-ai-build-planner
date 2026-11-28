import { expect, type Page, test } from "@playwright/test";
import { allocatedIds, N, nodePoint, ready, serveFixture } from "./support";

async function open(page: Page) {
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
}

/** Selects a node through the search (Enter jumps to the first hit and selects it). */
async function selectBySearch(page: Page, query: string) {
  await page.getByTestId("search-input").fill(query);
  await page.getByTestId("search-input").press("Enter");
}

test.describe("several targets with mouse and keyboard", () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  test("marks two targets from the details, shows the cost, allocates all in one undo step", async ({
    page,
  }) => {
    await open(page);
    await expect(page.getByTestId("target-bar")).toBeHidden();

    await selectBySearch(page, "target notable");
    await page.getByTestId("selection-target").click();
    await expect(page.getByTestId("target-summary")).toHaveText("1 target: 3 points to connect all");
    await expect(page.getByTestId("selection-target")).toHaveText("Unmark target");

    await selectBySearch(page, "odd");
    await page.getByTestId("selection-target").click();
    // Through the left branch to the notable (3), then over the right branch to the keystone: 5 in all.
    await expect(page.getByTestId("target-summary")).toHaveText("2 targets: 5 points to connect all");
    // The exact search runs in the worker and confirms the cost.
    await expect(page.getByTestId("target-summary")).toHaveAttribute("data-exact", "true");
    expect(await allocatedIds(page)).toEqual([]);

    await page.getByTestId("targets-allocate").click();
    const allocated = await allocatedIds(page);
    expect(allocated).toHaveLength(5);
    expect(allocated).toContain(N.T);
    expect(allocated).toContain(N.K);
    await expect(page.getByTestId("points-passive-used")).toHaveText("5");
    await expect(page.getByTestId("target-bar")).toBeHidden();

    await page.getByTestId("undo").click();
    expect(await allocatedIds(page)).toEqual([]);
    await expect(page.getByTestId("points-passive-used")).toHaveText("0");
  });

  test("the T key marks the node under the mouse; clear removes all targets", async ({ page }) => {
    await open(page);
    const t = await nodePoint(page, N.T);
    await page.mouse.move(t.x, t.y);
    await page.keyboard.press("t");
    await expect(page.getByTestId("node-target")).toHaveText("Marked as target");
    await expect(page.getByTestId("target-summary")).toHaveText("1 target: 3 points to connect all");

    const k = await nodePoint(page, N.K);
    await page.mouse.move(k.x, k.y);
    await page.keyboard.press("t");
    await expect(page.getByTestId("target-summary")).toContainText("2 targets");

    await page.keyboard.press("t");
    await expect(page.getByTestId("target-summary")).toContainText("1 target:");

    await page.getByTestId("targets-clear").click();
    await expect(page.getByTestId("target-bar")).toBeHidden();
  });

  test("Shift+click looks at a node without changing the build", async ({ page }) => {
    await open(page);
    const t = await nodePoint(page, N.T);
    await page.keyboard.down("Shift");
    await page.mouse.click(t.x, t.y);
    await page.keyboard.up("Shift");
    await expect(page.getByTestId("selection-bar")).toContainText("Target Notable");
    expect(await allocatedIds(page)).toEqual([]);
    await page.getByTestId("selection-target").click();
    await expect(page.getByTestId("target-bar")).toBeVisible();
  });

  test("a target that gets allocated by hand drops out; a class change clears the targets", async ({
    page,
  }) => {
    await open(page);
    await selectBySearch(page, "target notable");
    await page.getByTestId("selection-target").click();
    await expect(page.getByTestId("target-bar")).toBeVisible();
    await page.getByTestId("selection-apply").click();
    await expect(page.getByTestId("target-bar")).toBeHidden();
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);

    await page.getByTestId("search-input").press("Escape");
    await selectBySearch(page, "odd");
    await page.getByTestId("selection-target").click();
    await expect(page.getByTestId("target-summary")).toHaveText("1 target: 2 points to connect all");
    await page.getByTestId("class-select").selectOption({ label: "Mocker" });
    await expect(page.getByTestId("target-bar")).toBeHidden();
  });
});

test.describe("several targets on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("tap, mark, allocate all with touch-sized buttons", async ({ page }) => {
    await open(page);
    const p = await nodePoint(page, N.K);
    await page.touchscreen.tap(p.x, p.y);
    await page.getByTestId("selection-target").tap();
    await expect(page.getByTestId("target-summary")).toHaveText("1 target: 4 points to connect all");
    for (const id of ["targets-allocate", "targets-clear", "selection-target"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box?.height, id).toBeGreaterThanOrEqual(43.5);
    }
    await page.getByTestId("targets-allocate").tap();
    expect(await allocatedIds(page)).toEqual([N.B1, N.B2, N.B3, N.K]);
  });
});
