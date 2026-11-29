import { expect, type Page, test } from "@playwright/test";
import { fixtureTree, importAny, plainEngine, ready, serveFixture, storedValue } from "./support";

const API = "https://api.github.com/repos/tony-stark-eth/poe2-ai-build-planner/releases/latest";
const PROJECT = "https://github.com/tony-stark-eth/poe2-ai-build-planner";

async function open(page: Page) {
  await plainEngine(page);
  await serveFixture(page, { tree: fixtureTree() });
  await page.goto("/");
  await ready(page);
}

async function release(page: Page, tag: string, status = 200) {
  await page.route(API, (route) =>
    route.fulfill({
      status,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(
        status === 200
          ? { tag_name: tag, html_url: `${PROJECT}/releases/tag/${tag}` }
          : { message: "Not Found" },
      ),
    }),
  );
}

test.describe("About on a desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("opens from the footer, shows the versions and the disclaimer, closes three ways", async ({
    page,
  }, info) => {
    await open(page);
    await page.getByTestId("about-open").click();
    const about = page.getByTestId("about");
    await expect(about).toBeVisible();
    await expect(page.getByTestId("about-version")).toHaveText(/^\d+\.\d+\.\d+/);
    await expect(page.getByTestId("about-pob-commit")).toHaveText(/^[0-9a-f]{8}$/);
    await expect(page.getByTestId("about-pob-upstream")).toHaveText(/^[0-9a-f]{8}$/);
    await expect(page.getByTestId("about-pob-commit")).toHaveAttribute(
      "href",
      /github\.com\/.+\/commit\/[0-9a-f]{40}$/,
    );
    await expect(page.getByTestId("about-tree-commit")).toHaveText(/^[0-9a-f]{8}$/);
    await expect(page.getByTestId("about-tree-version")).not.toBeEmpty();
    await expect(page.getByTestId("about-disclaimer")).toHaveText(
      "Not affiliated with or endorsed by Grinding Gear Games.",
    );
    await expect(about).toContainText("Once a day the app asks GitHub whether a newer version exists.");
    await expect(about.getByRole("link", { name: "Project page" })).toHaveAttribute("href", PROJECT);
    await expect(about.getByRole("link", { name: "Licence" })).toHaveAttribute(
      "href",
      `${PROJECT}/blob/main/LICENSE`,
    );
    expect((await page.getByTestId("about-close").boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    if (process.env.E2E_OUT)
      await page.screenshot({ path: `${process.env.E2E_OUT}/about-desktop-${info.project.name}.png` });

    await page.keyboard.press("Escape");
    await expect(about).toBeHidden();
    await page.getByTestId("about-open").click();
    await page.getByTestId("about-close").click();
    await expect(about).toBeHidden();
    await page.getByTestId("about-open").click();
    // the dialog opens a moment after the click; a pointer click does not wait for it
    await expect(about).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(about).toBeHidden();
  });
});

test.describe("About on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test("opens from the More sheet and fits without sideways scrolling", async ({ page }) => {
    await open(page);
    await importAny(page);
    await expect(page.getByTestId("about-open")).toHaveCount(0);
    await page.getByTestId("more-toggle").tap();
    await page.getByTestId("about-open").tap();
    await expect(page.getByTestId("more-sheet")).toHaveCount(0);
    const about = page.getByTestId("about");
    await expect(about).toBeVisible();
    await expect(page.getByTestId("about-disclaimer")).toBeVisible();
    await expect(page.getByTestId("about-version")).toBeVisible();
    expect(await about.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const box = await about.boundingBox();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 999) <= 360).toBe(true);
    if (process.env.E2E_OUT) await page.screenshot({ path: `${process.env.E2E_OUT}/about-phone.png` });
    await page.getByTestId("about-close").tap();
    await expect(about).toBeHidden();
  });
});

test.describe("the update notice", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a newer release shows a link, dismissing keeps it away after a reload", async ({ page }) => {
    await release(page, "v99.0.0");
    await open(page);
    const notice = page.getByTestId("update-notice");
    await expect(notice).toContainText("Version 99.0.0 is available");
    await expect(page.getByTestId("update-link")).toHaveAttribute("href", `${PROJECT}/releases/tag/v99.0.0`);
    await page.getByTestId("update-dismiss").click();
    await expect(notice).toHaveCount(0);
    // the notice goes at once, the choice is stored a moment later
    await expect.poll(() => storedValue(page, "update:dismissed")).toBeTruthy();
    await page.reload();
    await ready(page);
    await page.waitForTimeout(500);
    await expect(notice).toHaveCount(0);
  });

  test("no release yet: nothing shows", async ({ page }) => {
    await release(page, "", 404);
    await open(page);
    await page.waitForTimeout(500);
    await expect(page.getByTestId("update-notice")).toHaveCount(0);
  });

  test("the same version and an unreachable GitHub show nothing", async ({ page }) => {
    await open(page);
    await page.waitForTimeout(500);
    await expect(page.getByTestId("update-notice")).toHaveCount(0);
  });
});
