import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { dataUrl, TREE_SOURCE } from "../src/data/sources";
import { countTree, parseTreeExport } from "../src/data/tree-format";
import { allocatedIds, nodePoint, ready } from "./support";

// Needs the network (GitHub). Run as its own step: playwright test --grep @live --retries=2
// Screenshots and the tour result go to $E2E_OUT when it is set (build.sh e2e mounts it).
const out = process.env.E2E_OUT;

test("loads the real export of the newest source and shows its node count", { tag: "@live" }, async ({
  page,
  request,
}) => {
  // The expected counts come from the same pinned export, fetched here and counted with the app's own function, so that a new
  // export (0.5.5, 1.0.0, ...) is a change of `sources.ts` only.
  const raw = await (await request.get(dataUrl(TREE_SOURCE))).json();
  const expected = countTree(parseTreeExport(raw));
  const shown = (n: number) => n.toLocaleString("en-US");
  await page.goto("/");
  await expect(page.getByTestId("node-count")).toHaveText(shown(expected.nodes), { timeout: 60_000 });
  await expect(page.getByTestId("edge-count")).toHaveText(shown(expected.edges));
  await expect(page.getByTestId("class-count")).toHaveText(String(expected.classes));
  await expect(page.getByTestId("data-origin")).toHaveText("network");
});

test.describe("real tree", () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test("draws the real tree with atlases, allocates a notable", { tag: "@live" }, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    await ready(page);
    await expect
      .poll(() => page.evaluate(() => window.__planner?.atlas()), { timeout: 60_000 })
      .toBe("ready");

    await page.getByTestId("class-select").selectOption({ label: "Witch" });
    const notable = await page.evaluate(() => window.__planner?.cheapestNotable() ?? null);
    expect(notable).not.toBeNull();
    const id = notable as number;
    const p = await nodePoint(page, id);
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("tooltip")).toBeVisible();
    await page.mouse.click(p.x, p.y);
    expect(await allocatedIds(page)).toContain(id);
    const used = Number(await page.getByTestId("points-passive-used").textContent());
    expect(used).toBeGreaterThan(0);

    if (out) mkdirSync(out, { recursive: true });
    // Zoomed to the class start, the mouse resting on the allocated notable.
    await page.waitForTimeout(300);
    if (out) await page.screenshot({ path: join(out, "class-start.png") });
    // Close up: icons, frames and arcs at full size.
    await page.mouse.move(5, 5);
    await page.evaluate((nodeId) => window.__planner?.focus(nodeId, 0.6), id);
    await page.waitForTimeout(300);
    if (out) await page.screenshot({ path: join(out, "close-up.png") });
    await page.evaluate(() => window.__planner?.fitAll());
    await page.waitForTimeout(300);
    if (out) await page.screenshot({ path: join(out, "whole-tree.png") });

    const chunks = await page.evaluate(() => window.__planner?.visibleChunks());
    expect(chunks?.frames).toBe(chunks?.total);
    expect(chunks?.icons).toBe(0);

    const report = await page.evaluate(() => window.__planner?.tour(10_000) ?? Promise.resolve(""));
    expect(report).toMatch(/script per frame/);
    if (out) writeFileSync(join(out, "tour.txt"), `${report}\n`);
  });
});

test.describe("real tree: search, targets and names", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("search dims, three targets get a cost, names appear up close", { tag: "@live" }, async ({ page }) => {
    test.setTimeout(180_000);
    if (out) mkdirSync(out, { recursive: true });
    await page.goto("/");
    await ready(page);
    await expect
      .poll(() => page.evaluate(() => window.__planner?.atlas()), { timeout: 60_000 })
      .toBe("ready");
    await page.getByTestId("class-select").selectOption({ label: "Witch" });

    // Search: everything that does not match is dimmed, hits stay visible as dots in the overview.
    const input = page.getByTestId("search-input");
    await input.fill("energy shield");
    await expect(page.getByTestId("search-count")).toHaveText(/^\d+ hits$/);
    const dimmed = await page.evaluate(() => window.__planner?.dimmedNodes() ?? 0);
    expect(dimmed).toBeGreaterThan(3000);
    await page.evaluate(() => window.__planner?.fitAll());
    await page.waitForTimeout(400);
    if (out) await page.screenshot({ path: join(out, "search.png") });

    // Three targets from the hits that can be reached with this class.
    const target = page.getByTestId("selection-target");
    for (let tries = 0; tries < 60; tries++) {
      const summary = page.getByTestId("target-summary");
      const text = (await summary.count()) > 0 ? ((await summary.textContent()) ?? "") : "";
      if (text.startsWith("3 targets")) break;
      await input.press("Enter");
      if ((await target.isVisible()) && (await target.textContent()) === "Mark as target") {
        await target.click();
        // Spread the targets out: skip ahead before marking the next one.
        for (let skip = 0; skip < 25; skip++) await input.press("Enter");
      }
    }
    await expect(page.getByTestId("target-summary")).toHaveText(/^3 targets: \d+ points to connect all$/);
    await expect(page.getByTestId("target-summary")).toHaveAttribute("data-exact", "true", {
      timeout: 30_000,
    });
    await input.press("Escape");
    await page.getByTestId("selection-close").click();
    await page.evaluate(() => window.__planner?.fitAll());
    await page.waitForTimeout(400);
    if (out) await page.screenshot({ path: join(out, "targets.png") });

    // Allocate them all at once, then look at one close up: names.
    await page.getByTestId("targets-allocate").click();
    await expect(page.getByTestId("target-bar")).toBeHidden();
    const allocated = await allocatedIds(page);
    expect(allocated.length).toBeGreaterThan(3);
    const last = allocated[allocated.length - 1] as number;
    await page.evaluate((id) => window.__planner?.focus(id, 0.6), last);
    await page.waitForTimeout(500);
    const names = await page.evaluate(() => window.__planner?.labels() ?? []);
    expect(names.length).toBeGreaterThan(5);
    if (out) await page.screenshot({ path: join(out, "names.png") });
    await page.getByTestId("undo").click();
    expect((await allocatedIds(page)).length).toBeLessThan(allocated.length);
  });
});
