import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { buildKey } from "../src/data/tree-version";
import {
  allocatedIds,
  libraryBuild,
  N,
  nodePoint,
  openMore,
  plainEngine,
  ready,
  serveFixture,
} from "./support";

// The first start on a new game version: the player's builds stay with the version they were made for, and the app says so
// where the player lands instead of showing an empty tree without a word. "9.9.0" is an invented new version (PoB2 does not
// know it, so it opens without numbers); 0.5.5 is the older version that holds the build.

const BASE = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export";
const NEW = { version: "9.9.0", commit: "9999999999999999999999999999999999999999", baseUrl: BASE };
const OLD = { version: "0.5.5", commit: "bd87e6512c92b868542eddfb1ba4ea8b6dc2da36", baseUrl: BASE };
const XML = '<PathOfBuilding2><Build className="Tester" level="60"/></PathOfBuilding2>';
const CODE = deflateSync(Buffer.from(XML, "utf8")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const ENGINE_PART = { version: 1, xml: XML, code: CODE };

async function clickNode(page: Page, id: number) {
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  const p = await nodePoint(page, id);
  await page.mouse.click(p.x, p.y);
}

/** Puts values into the app's store through the page, after dropping every key that starts with one of `drop`. */
function seed(page: Page, puts: Record<string, unknown>, drop: string[]): Promise<void> {
  return page.evaluate(
    ({ puts, drop }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("poe2planner-app");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction("kv", "readwrite");
          const store = tx.objectStore("kv");
          const keys = store.getAllKeys();
          keys.onsuccess = () => {
            for (const k of keys.result) if (drop.some((d) => String(k).startsWith(d))) store.delete(k);
            for (const [k, v] of Object.entries(puts)) store.put(v, k);
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    { puts, drop },
  );
}

/**
 * A store as an app from before the library leaves it after a player planned on 0.5.5: the tree under the old key of 0.5.5,
 * the engine part under the old engine key, no library and no choice of version. The next start is on the newest version.
 */
async function startWithOldStore(page: Page): Promise<void> {
  await page.addInitScript(
    (list) => {
      (window as unknown as Record<string, unknown>).__plannerSources = list;
    },
    [NEW, OLD],
  );
  await plainEngine(page);
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
  // a stored tree as the app writes it, made on the fixture tree (both versions serve it)
  await clickNode(page, N.A1);
  await expect
    .poll(async () => (await libraryBuild(page, NEW.version)).tree)
    .toMatchObject({ nodes: [N.A1] });
  const { tree } = await libraryBuild(page, NEW.version);
  await seed(page, { [buildKey(OLD.version)]: tree, "engine:last-import": ENGINE_PART }, [
    "library:",
    "setting:game-version",
  ]);
  await page.reload();
  await ready(page);
}

test.describe("builds of an older game version", () => {
  test("a phone lands on the new version with a hint, and one tap opens the old build with its engine part", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startWithOldStore(page);
    await expect(page.getByTestId("data-version")).toHaveText(NEW.version);
    expect(await allocatedIds(page)).toEqual([]);

    const notice = page.getByTestId("old-builds-notice");
    await expect(notice).toBeVisible();
    await expect(page.getByTestId("old-builds-text")).toHaveText(
      "Your build for game version 0.5.5 is kept.",
    );
    const button = page.getByTestId("old-builds-open");
    await expect(button).toHaveText("Open it");
    expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const sizes = await notice.evaluate((el) =>
      [el, ...el.querySelectorAll("*")].map((e) => Number.parseFloat(getComputedStyle(e).fontSize)),
    );
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await button.click();
    await expect(page.getByTestId("data-version")).toHaveText(OLD.version);
    await ready(page);
    expect(await allocatedIds(page)).toEqual([N.A1]);
    // the engine part went with its tree in the takeover, so the old build has its numbers
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready");
    const old = await libraryBuild(page, OLD.version);
    expect(old.engine).toMatchObject({ code: CODE });
    expect((await libraryBuild(page, NEW.version)).engine).toBeUndefined();
    await expect(notice).toHaveCount(0);
  });

  test("the hint goes once a build is started on the new version, and the Builds list opens the old version", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startWithOldStore(page);
    const notice = page.getByTestId("old-builds-notice");
    await expect(notice).toBeVisible();
    await clickNode(page, N.A1);
    await expect(notice).toHaveCount(0);
    expect(await allocatedIds(page)).toEqual([N.A1]);

    await openMore(page);
    await page.getByTestId("builds-more").click();
    await expect(page.getByTestId("builds-dialog")).toBeVisible();
    await expect(page.getByTestId("builds-other")).toContainText("1 build for game version 0.5.5");
    const open = page.getByTestId("builds-other-open");
    await expect(open).toHaveText("Open 0.5.5");
    expect((await open.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const sizes = await page
      .getByTestId("builds-other")
      .evaluate((el) =>
        [el, ...el.querySelectorAll("*")].map((e) => Number.parseFloat(getComputedStyle(e).fontSize)),
      );
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    await open.click();
    await expect(page.getByTestId("data-version")).toHaveText(OLD.version);
    await ready(page);
    expect(await allocatedIds(page)).toEqual([N.A1]);
    // the new version keeps the build started there, and no hint shows on the older version
    await expect(notice).toHaveCount(0);
    await expect
      .poll(async () => (await libraryBuild(page, NEW.version)).tree)
      .toMatchObject({ nodes: [N.A1] });
  });

  test("an empty build left on the older version is no reason for the hint", async ({ page }) => {
    await page.addInitScript(
      (list) => {
        (window as unknown as Record<string, unknown>).__plannerSources = list;
      },
      [NEW, OLD],
    );
    await plainEngine(page);
    await serveFixture(page);
    await page.goto("/");
    await ready(page);
    // a look at the older version and back, without planning anything there
    await page.getByTestId("tree-mode-switch").click();
    await expect(page.getByTestId("data-version")).toHaveText(OLD.version);
    await ready(page);
    await expect.poll(async () => (await libraryBuild(page, OLD.version)).id).not.toBeNull();
    await openMore(page);
    await page.getByTestId("version-select").selectOption(NEW.version);
    await expect(page.getByTestId("data-version")).toHaveText(NEW.version);
    await ready(page);
    await page.waitForTimeout(500);
    await expect(page.getByTestId("old-builds-notice")).toHaveCount(0);
  });
});
