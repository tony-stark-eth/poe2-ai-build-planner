import { expect, test } from "@playwright/test";

// Needs the network (GitHub). Run as its own step: playwright test --grep @live --retries=2
test("loads the real export 0.5.5 and shows its node count", { tag: "@live" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("node-count")).toHaveText("5,153", { timeout: 60_000 });
  await expect(page.getByTestId("edge-count")).toHaveText("6,076");
  await expect(page.getByTestId("class-count")).toHaveText("12");
  await expect(page.getByTestId("data-origin")).toHaveText("network");
});
