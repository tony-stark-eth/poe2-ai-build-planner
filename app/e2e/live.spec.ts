import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { allocatedIds, nodePoint, ready } from "./support";

// Needs the network (GitHub). Run as its own step: playwright test --grep @live --retries=2
// Screenshots and the tour result go to $E2E_OUT when it is set (build.sh e2e mounts it).
const out = process.env.E2E_OUT;

test("loads the real export 0.5.5 and shows its node count", { tag: "@live" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("node-count")).toHaveText("5,153", { timeout: 60_000 });
  await expect(page.getByTestId("edge-count")).toHaveText("6,076");
  await expect(page.getByTestId("class-count")).toHaveText("12");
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
