import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { importAny, N, plainEngine, ready, serveFixture } from "./support";

// Tree against tree: when the engine has started the app compares the passive nodes of the export on screen with the tree
// Path of Building 2 calculates with. Everything here is invented: the fake engine answers the ids it is told to.

const out = process.env.E2E_OUT;
const BASE = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export";
const KNOWN = { version: "0.5.5", commit: "bd87e6512c92b868542eddfb1ba4ea8b6dc2da36", baseUrl: BASE };
/** The nodes of the invented export that carry stat lines. */
const WITH_STATS = [N.A1, N.A2, N.T, N.K];

async function setup(page: Page, pobIds?: number[], variants?: string): Promise<void> {
  await page.addInitScript(
    (list) => {
      (window as unknown as Record<string, unknown>).__plannerSources = list;
    },
    [KNOWN],
  );
  await plainEngine(page, undefined, pobIds, variants);
  await serveFixture(page);
}

async function check(page: Page): Promise<unknown> {
  return page.evaluate(() => (window as unknown as { __plannerTreeCheck?: unknown }).__plannerTreeCheck);
}

test.describe("tree against tree", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("equal trees: the check ran and nothing new shows", async ({ page }) => {
    await setup(page, WITH_STATS);
    await page.goto("/");
    await ready(page);
    await importAny(page);
    await expect.poll(() => check(page)).toMatchObject({ differs: false, exportCount: 4, pobCount: 4 });
    // the manifest may carry a data note of its own; only the difference sentence must be absent
    await expect(page.getByTestId("data-note").filter({ hasText: "differ in" })).toHaveCount(0);
  });

  test("an engine that cannot say shows nothing", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await ready(page);
    await importAny(page);
    await page.waitForTimeout(300);
    expect(await check(page)).toBeUndefined();
    // the manifest may carry a data note of its own; only the difference sentence must be absent
    await expect(page.getByTestId("data-note").filter({ hasText: "differ in" })).toHaveCount(0);
  });

  test("a node that differs: the header says so, About names the nodes, and the phone header fits", async ({
    page,
  }) => {
    // the engine lacks the keystone and has a node the export does not know
    await setup(page, [N.A1, N.A2, N.T, 999]);
    await page.goto("/");
    await ready(page);
    await importAny(page);
    const sentence =
      "The game's passive tree and the tree Path of Building calculates with differ in 2 nodes; numbers that involve them can be wrong.";
    await expect(page.getByTestId("data-note")).toContainText(sentence);
    expect(await check(page)).toMatchObject({
      differs: true,
      exportOnly: { count: 1, first: [N.K] },
      pobOnly: { count: 1, first: [999] },
    });

    await page.getByTestId("about-open").click();
    await expect(page.getByTestId("about-tree-check")).toContainText(sentence);
    await expect(page.getByTestId("about-tree-check")).toContainText(`Odd Keystone (${N.K})`);
    await expect(page.getByTestId("about-tree-check")).toContainText("999");
    await page.getByTestId("about-close").click();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("data-note")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: join(out, "tree-check-390.png") });
    }
  });

  test("a node that changes with the class shows the class's variant in the panel and the search", async ({
    page,
  }) => {
    // invented: node A1 has options for the class on screen ("Tester") and for another class
    const variants = JSON.stringify({
      version: "0_5",
      nodes: [
        {
          id: N.A1,
          options: [
            { key: "Mocker", name: "Other Variant", stats: ["+9 to Frobs"] },
            { key: "Tester", name: "Tester Variant", stats: ["+7 to Zorps", "+1 to Widgets"] },
          ],
        },
      ],
    });
    await setup(page, WITH_STATS, variants);
    await page.goto("/");
    await ready(page);
    await importAny(page);
    const input = page.getByTestId("search-input");
    await input.fill("zorps");
    await expect(page.getByTestId("search-count")).toHaveText("1 hit");
    await input.press("Enter");
    await expect(page.getByTestId("selection-bar")).toContainText("Tester Variant");
    await expect(page.getByTestId("selection-bar")).toContainText("+7 to Zorps");
    await expect(page.getByTestId("selection-bar")).not.toContainText("Left One");
    await input.fill("frobs");
    await expect(page.getByTestId("search-count")).toHaveText("No hits");
  });
});
