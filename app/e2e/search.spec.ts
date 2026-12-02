import { expect, type Page, test } from "@playwright/test";
import { allocatedIds, fixtureTree, N, nodePoint, ready, serveFixture } from "./support";

async function open(page: Page, tree?: string) {
  await serveFixture(page, tree === undefined ? {} : { tree });
  await page.goto("/");
  await ready(page);
}

const camera = (page: Page) => page.evaluate(() => window.__planner?.camera());
const dimmed = (page: Page) => page.evaluate(() => window.__planner?.dimmedNodes() ?? -1);

test.describe("search with keyboard and mouse", () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  test("typing counts hits and dims the rest; Enter and Shift+Enter jump; Escape clears", async ({
    page,
  }) => {
    await open(page);
    const input = page.getByTestId("search-input");
    await expect(page.getByTestId("search-count")).toHaveText("");
    expect(await dimmed(page)).toBe(0);

    await input.fill("widgets");
    await expect(page.getByTestId("search-count")).toHaveText("2 hits");
    // 10 nodes are drawn; two match.
    expect(await dimmed(page)).toBe(8);

    const before = await camera(page);
    await input.press("Enter");
    await expect(page.getByTestId("search-count")).toHaveText("1 / 2");
    await expect(page.getByTestId("selection-bar")).toContainText("Left One");
    const afterFirst = await camera(page);
    expect(afterFirst?.scale).toBeGreaterThanOrEqual(before?.scale ?? 0);
    // The hit is in the middle of the canvas.
    const p = await nodePoint(page, N.A1);
    expect(p.x).toBeGreaterThan(400);
    expect(p.x).toBeLessThan(800);

    await input.press("Enter");
    await expect(page.getByTestId("search-count")).toHaveText("2 / 2");
    await expect(page.getByTestId("selection-bar")).toContainText("Left Two");
    await input.press("Enter");
    await expect(page.getByTestId("search-count")).toHaveText("1 / 2");
    await input.press("Shift+Enter");
    await expect(page.getByTestId("search-count")).toHaveText("2 / 2");

    await input.press("Escape");
    await expect(input).toHaveValue("");
    await expect(page.getByTestId("search-count")).toHaveText("");
    expect(await dimmed(page)).toBe(0);
  });

  test("buttons step through the hits, a miss dims everything", async ({ page }) => {
    await open(page);
    await page.getByTestId("search-input").fill("more gizmo");
    await expect(page.getByTestId("search-count")).toHaveText("1 hit");
    await page.getByTestId("search-next").click();
    await expect(page.getByTestId("selection-bar")).toContainText("Target Notable");
    await page.getByTestId("search-prev").click();
    await expect(page.getByTestId("search-count")).toHaveText("1 / 1");

    await page.getByTestId("search-input").fill("nothing like this");
    await expect(page.getByTestId("search-count")).toHaveText("No hits");
    await expect(page.getByTestId("search-next")).toBeDisabled();
    expect(await dimmed(page)).toBe(10);
    await page.getByTestId("search-clear").click();
    expect(await dimmed(page)).toBe(0);
  });

  test("the text is matched as shown, without the markup of the export", async ({ page }) => {
    const tree = JSON.parse(fixtureTree()) as { nodes: Record<string, { stats?: string[] }> };
    const notable = tree.nodes[String(N.T)];
    if (notable) notable.stats = ["+10% to [EnergyShield|Energy Shield] regeneration"];
    await open(page, JSON.stringify(tree));
    await page.getByTestId("search-input").fill("energy shield");
    await expect(page.getByTestId("search-count")).toHaveText("1 hit");
    await page.getByTestId("search-input").press("Enter");
    await expect(page.getByTestId("selection-bar")).toContainText("+10% to Energy Shield regeneration");
  });

  test("the slash key focuses the field and a hit can be allocated from the bar", async ({ page }) => {
    await open(page);
    await page.keyboard.press("/");
    await expect(page.getByTestId("search-input")).toBeFocused();
    await page.keyboard.type("target notable");
    await page.keyboard.press("Enter");
    await page.getByTestId("selection-apply").click();
    expect(await allocatedIds(page)).toEqual([N.A1, N.A2, N.T]);
  });
});

test.describe("search on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("the field opens from a button and has touch-sized controls", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("search-input")).toBeHidden();
    await page.getByTestId("search-toggle").tap();
    await expect(page.getByTestId("search-input")).toBeVisible();
    // Prev, Next and Clear show while the field has text
    await expect(page.getByTestId("search-next")).toHaveCount(0);
    await page.getByTestId("search-input").fill("widgets");
    for (const id of ["search-next", "search-prev", "search-clear", "search-toggle"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box?.height, id).toBeGreaterThanOrEqual(43.5);
      expect(box?.width, id).toBeGreaterThanOrEqual(43.5);
    }
    // One row for the field and its buttons, and the toggle shares a row with Undo.
    const middle = async (id: string) => {
      const box = await page.getByTestId(id).boundingBox();
      return box ? box.y + box.height / 2 : Number.NaN;
    };
    expect(Math.abs((await middle("search-clear")) - (await middle("search-input")))).toBeLessThan(10);
    expect(Math.abs((await middle("search-toggle")) - (await middle("undo")))).toBeLessThan(10);
    await page.getByTestId("search-next").tap();
    await expect(page.getByTestId("selection-bar")).toContainText("Left One");
    const out = process.env.E2E_OUT;
    if (out) await page.screenshot({ path: `${out}/phone-header.png` });
  });
});
