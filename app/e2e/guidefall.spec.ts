import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { action, damageFalls, guideSteps, helpersDropped, openMore, ready } from "./support";

// The guide of the owner's example (Witch, Infernalist, Fireball) on the real engine, at level 70 so that it crosses the levels
// 56 to 64 and stays fast enough for CI: from one step to the next the damage never falls while the skill stays the same, and
// the helper skills of a step are still there at the next. Needs the network, like the other @live specs.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const out = process.env.E2E_OUT;

test("the example guide: the damage never falls and the helper skills stay @live", async ({ page }) => {
  test.setTimeout(15 * 60_000);
  await page.goto("/");
  await ready(page);
  await (await action(page, "newbuild-open")).click();
  await page.getByTestId("newbuild-path-skill").click();
  for (let attempt = 0; attempt < 6; attempt++) {
    const list = page.getByTestId("newbuild-skill-list");
    const retry = page.getByTestId("newbuild-retry");
    await expect(list.or(retry)).toBeVisible({ timeout: 300_000 });
    if (await list.isVisible()) break;
    await retry.click();
  }
  await expect(page.getByTestId("newbuild-skill-list")).toBeVisible({ timeout: 300_000 });
  await page.getByTestId("newbuild-class").selectOption({ label: "Witch" });
  await page.getByTestId("newbuild-ascendancy").selectOption({ label: "Infernalist" });
  await page.getByTestId("newbuild-level").fill("70");
  await page.getByTestId("newbuild-skill-filter").fill("Fireball");
  const choice = page.getByTestId("newbuild-skill").filter({ hasText: "Fireball" }).first();
  await expect(choice).toBeEnabled({ timeout: 300_000 });
  await choice.click();
  await page.getByTestId("newbuild-create").click();
  await expect(page.getByTestId("optimise-panel")).toBeVisible({ timeout: 540_000 });
  const bar = page.getByTestId("stats-bar");
  await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 540_000 });
  await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0, { timeout: 540_000 });
  await page.getByTestId("optimise-start").click();
  await expect(page.getByTestId("optimise-headline")).toBeVisible({ timeout: 540_000 });
  await page.getByTestId("optimise-apply").click();
  await expect(page.getByTestId("optimise-panel")).toHaveCount(0, { timeout: 540_000 });
  await expect(page.getByTestId("gear-tier-busy")).toHaveCount(0, { timeout: 540_000 });
  await expect(page.getByTestId("gear-not-fitted")).toHaveCount(0, { timeout: 540_000 });
  await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 540_000 });

  await openMore(page);
  await page.getByTestId("guide-more").click();
  await expect(page.getByTestId("guide-dialog")).toBeVisible();
  await page.getByTestId("guide-make").click();
  await expect(page.getByTestId("guide-title")).toBeVisible({ timeout: 540_000 });

  // only the steps with numbers: the sections "Skills while leveling", "Gear" and "How to play" are no steps
  const steps = (await guideSteps(page)).filter((s) => s.dps !== null);
  if (out) writeFileSync(join(out, "guidefall-steps.json"), JSON.stringify(steps, null, 2));
  expect(steps.length).toBeGreaterThan(2);
  const shown = JSON.stringify(steps.map((s) => [s.heading, s.skill, s.dps, s.helpers]));
  expect(damageFalls(steps), shown).toEqual([]);
  expect(helpersDropped(steps), shown).toEqual([]);
});
