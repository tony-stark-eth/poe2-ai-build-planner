import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { ready } from "./support";

// The fixed rule "best build for a class" through the interface only, on the real engine, on a phone-size touch screen, for the
// Witch: tap the button, cancel in the pre-selection and tap again (the run goes on from what it kept), wait for the result,
// check the chosen row, the header's damage figure and the set-aside list, then tap again and check that the answer comes at
// once with the same winner and figures. Needs the network, like the other @live specs.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const out = process.env.E2E_OUT;

interface Row {
  skill: string;
  ascendancy: string;
  damage: string;
  ehp: string;
  chosen: boolean;
}

async function table(page: Page): Promise<Row[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="best-row"]')].map((tr) => {
      const cells = [...tr.querySelectorAll("td")].map((td) => (td.textContent ?? "").trim());
      return {
        skill: (cells[0] ?? "").replace(" (chosen)", ""),
        ascendancy: cells[1] ?? "",
        damage: cells[2] ?? "",
        ehp: cells[3] ?? "",
        chosen: tr.getAttribute("data-chosen") === "true",
      };
    }),
  );
}

const text = async (page: Page, id: string): Promise<string> =>
  ((await page.getByTestId(id).textContent()) ?? "").trim();

test("the best build for the Witch, cancelled and continued, then asked again @live", async ({ page }) => {
  test.setTimeout(30 * 60_000);
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !m.location().url.includes("api.github.com")) consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  const known: Record<string, unknown> = { consoleErrors };
  const dump = () => {
    if (out) writeFileSync(join(out, "bestbuild.json"), JSON.stringify(known, null, 2));
  };

  await page.goto("/");
  await ready(page);
  await page.getByTestId("newbuild-open").click();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible({ timeout: 300_000 });
  await page.getByTestId("newbuild-class").selectOption({ label: "Witch" });
  const best = page.getByTestId("newbuild-best");
  await expect(best).toBeEnabled();

  // 1. start, cancel in the pre-selection, start again: the run goes on from what it kept
  const t0 = Date.now();
  const since = () => Math.round((Date.now() - t0) / 100) / 10;
  await best.tap();
  await expect(page.getByTestId("best-panel")).toBeVisible();
  const trying = /^Trying .+ \((\d+) of (\d+)\)$/;
  const timeline: { at: number; text: string }[] = [];
  let reachedAt = 0;
  const deadline = Date.now() + 25 * 60_000;
  while (Date.now() < deadline) {
    const step =
      (await page
        .getByTestId("best-step")
        .textContent({ timeout: 5_000 })
        .catch(() => null)) ?? "";
    if (step !== "" && timeline[timeline.length - 1]?.text !== step)
      timeline.push({ at: since(), text: step });
    const m = trying.exec(step);
    if (m && Number(m[1]) >= 3) {
      reachedAt = since();
      break;
    }
    await page.waitForTimeout(1500);
  }
  expect(reachedAt, JSON.stringify(timeline)).toBeGreaterThan(0);
  await page.getByTestId("best-cancel").tap();
  // the panel goes and the form is back; the build that was open is open again
  await expect(page.getByTestId("best-panel")).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId("newbuild-best")).toBeVisible();
  known.cancelledAtSeconds = since();
  known.timelineBeforeCancel = timeline.slice();
  dump();

  await best.tap();
  await expect(page.getByTestId("best-panel")).toBeVisible();
  const resumed: string[] = [];
  const firstTrying = { index: 0 };
  while (Date.now() < deadline) {
    const step =
      (await page
        .getByTestId("best-step")
        .textContent({ timeout: 5_000 })
        .catch(() => null)) ?? "";
    if (step !== "" && resumed[resumed.length - 1] !== step) {
      resumed.push(step);
      const m = trying.exec(step);
      if (m && firstTrying.index === 0) firstTrying.index = Number(m[1]);
      timeline.push({ at: since(), text: step });
    }
    if ((await page.getByTestId("best-table").count()) > 0) break;
    if ((await page.getByTestId("best-failed").count()) > 0) break;
    await page.waitForTimeout(2000);
  }
  known.timeline = timeline;
  known.resumedSteps = resumed.slice(0, 6);
  known.firstTryingAfterContinue = firstTrying.index;
  dump();
  await expect(page.getByTestId("best-failed")).toHaveCount(0);
  await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 60_000 });
  // continued: the first pre-selection step after the second tap was not the first candidate
  expect(firstTrying.index === 0 || firstTrying.index >= 3, JSON.stringify(resumed.slice(0, 6))).toBe(true);
  known.totalSeconds = since();

  // 2. the result: one chosen row, the header's damage figure, the set-aside list with Hexblast and a reason
  const rows = await table(page);
  known.table = rows;
  expect(rows.length).toBeGreaterThanOrEqual(3);
  const chosen = rows.filter((r) => r.chosen);
  expect(chosen).toHaveLength(1);
  const headerDamage = await text(page, "best-header-damage");
  known.headerDamage = headerDamage;
  expect(headerDamage).toMatch(/^[\d.,]+\s?[kKmM]?\s+damage/);
  known.buildName = await text(page, "best-header");
  await page.getByTestId("best-set-aside").locator("summary").tap();
  const aside = await page
    .getByTestId("best-aside-item")
    .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
  known.setAside = aside;
  const hexblast = aside.find((a) => a.startsWith("Hexblast"));
  expect(hexblast, JSON.stringify(aside)).toBeTruthy();
  expect(hexblast).toMatch(/preparation/);
  await expect(page.getByTestId("best-cannot-know")).toContainText("one target");
  if (out) await page.screenshot({ path: join(out, "bestbuild-result.png") });
  dump();

  // 3. close: the winner is the open build and the header shows its damage figure
  const figure = (headerDamage.split(" damage")[0] ?? "").trim();
  await page.getByTestId("best-close").tap();
  await expect(page.getByTestId("newbuild-dialog")).not.toBeVisible();
  const bar = page.getByTestId("stats-bar");
  await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
  await page.waitForTimeout(1500);
  const shown = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="stat-"][data-testid$="-value"]')].map((e) =>
      (e.textContent ?? "").trim(),
    ),
  );
  known.header = shown;
  expect(
    shown.some((v) => v.replace(/[^\d.,kKmM]/g, "") === figure.replace(/[^\d.,kKmM]/g, "")),
    `${figure} in ${JSON.stringify(shown)}`,
  ).toBe(true);
  dump();

  // 4. asking again answers at once, with the same winner and figures, and opens the saved build
  await page.getByTestId("newbuild-open").tap();
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible({ timeout: 120_000 });
  await page.getByTestId("newbuild-class").selectOption({ label: "Witch" });
  const t1 = Date.now();
  await page.getByTestId("newbuild-best").tap();
  await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 60_000 });
  known.secondAskSeconds = Math.round((Date.now() - t1) / 100) / 10;
  const again = await table(page);
  expect(again).toEqual(rows);
  expect(await text(page, "best-header-damage")).toBe(headerDamage);
  expect(known.secondAskSeconds as number).toBeLessThan(30);
  await page.getByTestId("best-close").tap();
  await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
  dump();
  expect(consoleErrors).toEqual([]);
});
