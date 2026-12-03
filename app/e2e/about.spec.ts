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
    await expect(page.getByTestId("about-engine-id")).toHaveText(/^[0-9a-f]{16}$/);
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
    await expect(page.getByTestId("about-prices")).toContainText("Prices are approximate.");
    await expect(page.getByTestId("about-prices-link")).toHaveAttribute(
      "href",
      "https://poe.ninja/poe2/economy",
    );
    await expect(about).toContainText("Every six hours the app asks GitHub whether a newer version exists.");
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

test.describe("AI assistants in About", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  /** A fake of the desktop shell: the server switches on and off, requests can be fired, replies are kept. */
  async function fakeShell(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      const off = {
        available: true,
        enabled: false,
        running: false,
        port: 0,
        token: "",
        binary: "/opt/poe2-planner",
      };
      let status = { ...off };
      const replies: [number, string | null][] = [];
      let fire: (r: { id: number; body: string }) => void = () => undefined;
      w.__mcpReplies = replies;
      w.__mcpFire = (r: { id: number; body: string }) => fire(r);
      w.__plannerMcp = {
        status: async () => ({ ...status }),
        setEnabled: async (on: boolean) => {
          status = on
            ? { ...off, enabled: true, running: true, port: 47821, token: "secret-token" }
            : { ...off };
          return { ...status };
        },
        reply: async (id: number, body: string | null) => {
          replies.push([id, body]);
        },
        onRequest: async (h: typeof fire) => {
          fire = h;
          return () => undefined;
        },
      };
    });
  }

  test("a plain browser has no such section", async ({ page }) => {
    await open(page);
    await page.getByTestId("about-open").click();
    await expect(page.getByTestId("about")).toBeVisible();
    await expect(page.getByTestId("mcp-settings")).toHaveCount(0);
  });

  test("the checkbox switches the server, shows the address and copies both texts", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await fakeShell(page);
    await open(page);
    await page.getByTestId("about-open").click();
    const section = page.getByTestId("mcp-settings");
    await expect(section).toContainText("AI assistants");
    await expect(section).toContainText("make and change builds");
    await expect(section).toContainText("never deletes a build");
    const box = page.getByTestId("mcp-enabled");
    await expect(box).not.toBeChecked();
    await expect(page.getByTestId("mcp-address")).toHaveCount(0);

    await box.check();
    await expect(box).toBeChecked();
    await expect(page.getByTestId("mcp-address")).toHaveText("http://127.0.0.1:47821/mcp");
    await page.getByTestId("mcp-copy-code").click();
    await expect(page.getByTestId("mcp-copy-code")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      'claude mcp add --transport http poe2-planner http://127.0.0.1:47821/mcp --header "Authorization: Bearer secret-token"',
    );
    await page.getByTestId("mcp-copy-desktop").click();
    await expect(page.getByTestId("mcp-copy-desktop")).toHaveText("Copied");
    expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual({
      mcpServers: { "poe2-planner": { command: "/opt/poe2-planner", args: ["--mcp-stdio"] } },
    });
    expect(await page.getByTestId("about").textContent()).not.toContain("secret-token");

    // a request from the shell is answered through reply
    await page.evaluate(() =>
      (window as unknown as { __mcpFire: (r: unknown) => void }).__mcpFire({
        id: 7,
        body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
      }),
    );
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __mcpReplies: unknown[][] }).__mcpReplies[0]?.[0]),
      )
      .toBe(7);

    await box.uncheck();
    await expect(box).not.toBeChecked();
    await expect(page.getByTestId("mcp-address")).toHaveCount(0);
  });
});
