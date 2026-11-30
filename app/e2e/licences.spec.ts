import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { fixtureTree, importAny, plainEngine, ready, serveFixture } from "./support";

// About lists the licence notices of the third-party code the app ships (src/legal/third-party-licenses.txt, written by
// ./build.sh licenses). The view opens inside About, scrolls, and fits a phone.

const out = process.env.E2E_OUT;

async function open(page: Page) {
  await plainEngine(page);
  await serveFixture(page, { tree: fixtureTree() });
  await page.goto("/");
  await ready(page);
}

async function shot(page: Page, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, name) });
}

async function checkView(page: Page) {
  const about = page.getByTestId("about");
  await page.getByTestId("about-licences-open").click();
  const text = page.getByTestId("about-licences");
  await expect(text).toBeVisible();
  // headings of the file: the engine part, the packages and the crates
  await expect(text).toContainText("# Engine and calculation");
  await expect(text).toContainText("Path of Building 2");
  await expect(text).toContainText("Lua 5.2.4");
  await expect(text).toContainText("# Rust crates of the desktop and phone shell");
  // a long text scrolls inside its box, and the dialog stays within the window
  expect(await text.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(await about.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const box = await about.boundingBox();
  const size = page.viewportSize();
  expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 1e6) <= (size?.width ?? 0)).toBe(true);
  expect((box?.y ?? -1) >= 0 && (box?.y ?? 0) + (box?.height ?? 1e6) <= (size?.height ?? 0)).toBe(true);
  await text.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  expect(await text.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.getByTestId("about-licences-back").click();
  await expect(page.getByTestId("about-disclaimer")).toBeVisible();
}

test.describe("third-party licences on a desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("open from About, scroll, and go back", async ({ page }) => {
    await open(page);
    await page.getByTestId("about-open").click();
    await checkView(page);
    await page.getByTestId("about-licences-open").click();
    await shot(page, "licences-desktop.png");
    await page.getByTestId("about-licences-back").click();
    await page.getByTestId("about-close").click();
    await expect(page.getByTestId("about")).toBeHidden();
    // opened again, About starts on its own page
    await page.getByTestId("about-open").click();
    await expect(page.getByTestId("about-disclaimer")).toBeVisible();
  });
});

test.describe("third-party licences on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test("open from About in the More sheet and fit the window", async ({ page }) => {
    await open(page);
    await importAny(page);
    await page.getByTestId("more-toggle").tap();
    await page.getByTestId("about-open").tap();
    await expect(page.getByTestId("about")).toBeVisible();
    await checkView(page);
    await page.getByTestId("about-licences-open").tap();
    await shot(page, "licences-phone.png");
  });
});
