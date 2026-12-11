import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { TREE_SOURCE } from "../src/data/sources";

// Invented data in the shape of the export; real game data never enters the repository.
const fixture = readFileSync(new URL("../tests/fixtures/tree.json", import.meta.url), "utf8");
const DATA_URL = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/**/data.json";
const cors = { "access-control-allow-origin": "*" };

async function serve(page: Page, body: string) {
  await page.route(DATA_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body }),
  );
}

test("shows the counts from the intercepted export", async ({ page }) => {
  await serve(page, fixture);
  await page.goto("/");
  await expect(page.getByTestId("node-count")).toHaveText("8");
  await expect(page.getByTestId("edge-count")).toHaveText("6");
  await expect(page.getByTestId("class-count")).toHaveText("2");
  await expect(page.getByTestId("data-version")).toHaveText(TREE_SOURCE.version);
  await expect(page.getByTestId("data-origin")).toHaveText("network");
  await expect(page.getByTestId("disclaimer")).toHaveText(
    "Not affiliated with or endorsed by Grinding Gear Games.",
  );
});

test("PixiJS canvas starts", async ({ page }) => {
  await serve(page, fixture);
  await page.goto("/");
  await expect(page.getByTestId("canvas-host")).toHaveAttribute("data-state", "ready");
  await expect(page.locator("canvas")).toBeVisible();
});

test("download failure shows the error state, Retry recovers", async ({ page }) => {
  await page.route(DATA_URL, (route) => route.abort("failed"));
  await page.goto("/");
  await expect(page.getByTestId("error-message")).toContainText("Could not download");
  await expect(page.getByTestId("disclaimer")).toBeVisible();

  await page.unroute(DATA_URL);
  await serve(page, fixture);
  await page.getByTestId("retry").click();
  await expect(page.getByTestId("node-count")).toHaveText("8");
});

test("malformed data names the missing field", async ({ page }) => {
  const broken = JSON.parse(fixture) as Record<string, unknown>;
  delete broken.groups;
  await serve(page, JSON.stringify(broken));
  await page.goto("/");
  await expect(page.getByTestId("error-message")).toContainText('field "groups" is missing');
  await expect(page.getByTestId("retry")).toBeVisible();
});

test("second visit without network uses the stored copy", async ({ page }) => {
  await serve(page, fixture);
  await page.goto("/");
  await expect(page.getByTestId("data-origin")).toHaveText("network");

  await page.unroute(DATA_URL);
  await page.route(DATA_URL, (route) => route.abort("failed"));
  await page.reload();
  await expect(page.getByTestId("node-count")).toHaveText("8");
  await expect(page.getByTestId("data-origin")).toHaveText("stored copy");
});
