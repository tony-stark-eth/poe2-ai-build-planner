import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { bestFileName, type PublishedFile, readPublished } from "../src/best/published";
import { BEST_RULE_VERSION } from "../src/best/rule";
import { type BestResult, finalKey, type Snapshot } from "../src/best/run";
import { isUniquesVersion, uniquesRowKey } from "../src/best/uniques";
import { formatNumber } from "../src/ui/stat-pairs";
import { action, damageFalls, guideSteps, openMore, openSheet, PUBLISHED_URL, ready } from "./support";

// The export of the best builds calculated in advance (plan docs/plan/M6-vorab.md), run by the workflow
// `.github/workflows/best-builds.yml` and by hand. Live, on the real engine, and only when asked for by name:
//   E2E_ONLY=e2e/bestexport.spec.ts BEST_EXPORT=keys E2E_OUT=<dir>                       -> <dir>/best/keys.json
//   E2E_ONLY=e2e/bestexport.spec.ts BEST_EXPORT=run BEST_CLASS=Witch E2E_OUT=<dir>       -> <dir>/best/<file>
//   E2E_ONLY=e2e/bestexport.spec.ts BEST_EXPORT=takeover BEST_CLASS=Witch E2E_OUT=<dir>  -> <dir>/best/takeover.json
//   E2E_ONLY=e2e/bestexport.spec.ts BEST_EXPORT=real [BEST_CLASS=Witch] E2E_OUT=<dir>    -> <dir>/best/real.json
//   E2E_ONLY=e2e/bestexport.spec.ts BEST_EXPORT=guide [BEST_CLASS=Witch] E2E_OUT=<dir>   -> <dir>/best/guides.json, guide-<Class>.txt
// `keys` lists every class with the key and file name the rule uses (tier typical) without calculating. `run` plays the rule
// through the interface like a player (the same steps as bestbuild.spec.ts, without the cancel) and writes the result and the
// winner's build as a `PublishedFile`. `takeover` opens a fresh profile, answers the Pages address with that file and checks
// that the panel shows the winner without a run (seconds are written to takeover.json). Nothing from a run is committed: the files go to E2E_OUT only.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const mode = process.env.BEST_EXPORT ?? "";
const out = process.env.E2E_OUT;
const TIER = "typical" as const;

const ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--host-resolver-rules=MAP api.github.com 127.0.0.1:9",
];

function outDir(): string {
  if (!out) throw new Error("E2E_OUT must name a directory");
  const dir = join(out, "best");
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The key the rule would use for the class, asked from the running app (the identity the rule uses). */
const keyOf = (page: Page, className: string): Promise<string> =>
  page.evaluate(
    ([c, t]) => {
      const hook = window.__plannerBestKey;
      if (!hook) throw new Error("The app has no key hook.");
      return hook(c as string, t as "typical");
    },
    [className, TIER],
  );

/** What the engine file store keeps under a key (the app's `best:` keys); undefined when nothing is there. */
const stored = (page: Page, key: string): Promise<unknown> =>
  page.evaluate(
    (k) =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open("poe2planner-engine", 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction("kv", "readonly").objectStore("kv").get(k);
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );

/** Everything the engine file store keeps under keys that start with `prefix` (the guide's stand-in measurements, for instance). */
const storedWith = (page: Page, prefix: string): Promise<Record<string, unknown>> =>
  page.evaluate(
    (p) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const open = indexedDB.open("poe2planner-engine", 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction("kv", "readonly").objectStore("kv");
          const keys = store.getAllKeys();
          keys.onsuccess = () => {
            const names = (keys.result as string[]).filter((k) => typeof k === "string" && k.startsWith(p));
            const out: Record<string, unknown> = {};
            let left = names.length;
            if (left === 0) resolve(out);
            for (const name of names) {
              const get = store.get(name);
              get.onsuccess = () => {
                out[name] = get.result;
                if (--left === 0) resolve(out);
              };
              get.onerror = () => reject(get.error);
            }
          };
          keys.onerror = () => reject(keys.error);
        };
      }),
    prefix,
  );

async function openDialog(page: Page): Promise<string[]> {
  await page.goto("/");
  await ready(page);
  await (await action(page, "newbuild-open")).click();
  await expect(page.getByTestId("newbuild-best")).toBeEnabled({ timeout: 300_000 });
  return page
    .getByTestId("newbuild-class")
    .locator("option")
    .evaluateAll((os) => os.map((o) => (o.textContent ?? "").trim()).filter((n) => n !== ""));
}

/** A context that answers the Pages address with 404 (or with a file), so that a run never takes a published result. */
async function appContext(
  playwright: Parameters<Parameters<typeof test>[2]>[0]["playwright"],
  baseURL: string | undefined,
  profile: string,
  published: PublishedFile | null | "real",
) {
  const context = await playwright.chromium.launchPersistentContext(profile, {
    ...(baseURL && { baseURL }),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    args: ARGS,
  });
  // "real": nothing is answered here, the app asks GitHub Pages itself
  if (published === "real") return context;
  await context.route(PUBLISHED_URL, (route) =>
    published
      ? route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(published),
        })
      : route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" }),
  );
  return context;
}

test("the keys of the best builds, per class @live", async ({ playwright, baseURL }) => {
  test.skip(mode !== "keys" || !(process.env.E2E_ONLY ?? "").includes("bestexport"), "BEST_EXPORT=keys");
  test.setTimeout(15 * 60_000);
  const dir = outDir();
  const context = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-keys-")), null);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const classes = await openDialog(page);
    expect(classes.length).toBeGreaterThan(0);
    const list = [];
    for (const className of classes) {
      const key = await keyOf(page, className);
      list.push({ className, key, file: bestFileName(key) });
    }
    writeFileSync(join(dir, "keys.json"), `${JSON.stringify(list, null, 2)}\n`);
  } finally {
    await context.close();
  }
});

test("the best build for one class, exported @live", async ({ playwright, baseURL }) => {
  const className = process.env.BEST_CLASS ?? "";
  test.skip(
    mode !== "run" || className === "" || !(process.env.E2E_ONLY ?? "").includes("bestexport"),
    "BEST_EXPORT=run BEST_CLASS=<class>",
  );
  // the stage with unique items adds about 14 minutes on a fast machine; on a runner one of its searches takes up to half an
  // hour and it tries at most six items, and no clock ends a search early
  test.setTimeout(300 * 60_000);
  const dir = outDir();
  // the profile is kept in E2E_OUT, so that a second start after a stop goes on from what the run kept
  const profile = join(dir, `profile-${className.replace(/\W/g, "_")}`);
  const context = await appContext(playwright, baseURL, profile, null);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const classes = await openDialog(page);
    expect(classes, `class ${className}`).toContain(className);
    await page.getByTestId("newbuild-class").selectOption({ label: className });
    const key = await keyOf(page, className);
    const best = page.getByTestId("newbuild-best");
    await expect(best).toBeEnabled();
    const tapped = Date.now();
    await best.tap();
    await expect(page.getByTestId("best-panel")).toBeVisible();
    const deadline = Date.now() + 295 * 60_000;
    while (Date.now() < deadline) {
      if ((await page.getByTestId("best-table").count()) > 0) break;
      if ((await page.getByTestId("best-failed").count()) > 0) break;
      await page.waitForTimeout(2000);
    }
    await expect(page.getByTestId("best-failed")).toHaveCount(0);
    await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 60_000 });
    // the plain result shows first; the file is written when the stage with unique items has ended (its row is there)
    const tableSeconds = Math.round((Date.now() - tapped) / 100) / 10;
    const rowShown = page.getByTestId("best-uniques").or(page.getByTestId("best-uniques-none"));
    while (Date.now() < deadline) {
      if ((await rowShown.count()) > 0) break;
      expect(await page.getByTestId("best-uniques-failed").count(), "the stage failed").toBe(0);
      expect(await page.getByTestId("best-uniques-try").count(), "the stage did not run").toBe(0);
      await page.waitForTimeout(2000);
    }
    await expect(rowShown).toBeVisible();
    const rowSeconds = Math.round((Date.now() - tapped) / 100) / 10;

    const result = (await stored(page, `${key}:result`)) as BestResult | undefined;
    expect(result, `result under ${key}`).toBeTruthy();
    const winner = result?.winner;
    expect(winner).toBeTruthy();
    if (!result || !winner) return;
    const snapshot = (await stored(page, `${key}:snap:${finalKey(winner.id, winner.ascendancy)}`)) as
      | Snapshot
      | undefined;
    expect(snapshot, "the winner's build").toBeTruthy();
    if (!snapshot) return;
    // the second version (the winner wearing unique items): its row on the screen, its build in the store
    const second = result.withUniques;
    expect(second, "the result names a version with unique items or why there is none").toBeTruthy();
    const uniquesRow = page.getByTestId("best-uniques").or(page.getByTestId("best-uniques-none"));
    await expect(uniquesRow).toBeVisible();
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways, "nothing scrolls sideways at 390 px").toBe(0);
    const shownUniques = ((await uniquesRow.textContent()) ?? "").trim();
    await page.screenshot({ path: join(dir, `best-uniques-${className.replace(/\W/g, "_")}.png`) });
    const uniquesSnapshot = isUniquesVersion(second)
      ? ((await stored(page, `${key}:snap:${uniquesRowKey(finalKey(winner.id, winner.ascendancy))}`)) as
          | Snapshot
          | undefined)
      : undefined;
    if (isUniquesVersion(second)) expect(uniquesSnapshot, "the build with unique items").toBeTruthy();
    // not this machine's entry, and not marked as published: the file says what it is
    const { source: _source, ...rest } = result;
    const file: PublishedFile = {
      format: 1,
      key,
      result: { ...rest, entryId: null },
      snapshot,
      ...(uniquesSnapshot && { uniquesSnapshot }),
      publishedAt: new Date().toISOString(),
    };
    const expectation = { className, gearTier: TIER, ruleVersion: BEST_RULE_VERSION };
    const read = readPublished(JSON.parse(JSON.stringify(file)), key, expectation);
    expect(read, "the file reads well").not.toBeNull();
    // the file keeps the second version whole
    expect(read?.result.withUniques).toEqual(second);
    writeFileSync(join(dir, bestFileName(key)), JSON.stringify(file));
    writeFileSync(
      join(dir, `summary.${bestFileName(key)}`),
      JSON.stringify(
        {
          className,
          key,
          winner: {
            name: winner.name,
            ascendancy: winner.ascendancy,
            figure: winner.figure,
            ehp: winner.ehp,
          },
          buildName: result.buildName,
          seconds: result.seconds,
          withUniques: second,
          shownUniques,
          tableSeconds,
          rowSeconds,
        },
        null,
        2,
      ),
    );
  } finally {
    await context.close();
  }
});

test("the exported file is taken over by a fresh profile at once @live", async ({ playwright, baseURL }) => {
  const className = process.env.BEST_CLASS ?? "";
  test.skip(
    mode !== "takeover" || className === "" || !(process.env.E2E_ONLY ?? "").includes("bestexport"),
    "BEST_EXPORT=takeover BEST_CLASS=<class>",
  );
  test.setTimeout(15 * 60_000);
  const dir = outDir();
  // the file the export wrote, found by its key (the fresh app computes the same key)
  const probe = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-probe-")), null);
  let file: PublishedFile;
  try {
    const page = probe.pages()[0] ?? (await probe.newPage());
    await openDialog(page);
    const path = join(dir, bestFileName(await keyOf(page, className)));
    expect(existsSync(path), `exported file ${path}`).toBe(true);
    file = JSON.parse(readFileSync(path, "utf8")) as PublishedFile;
  } finally {
    await probe.close();
  }
  const context = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-fresh-")), file);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await openDialog(page);
    await page.getByTestId("newbuild-class").selectOption({ label: className });
    const t0 = Date.now();
    await page.getByTestId("newbuild-best").tap();
    await expect(page.getByTestId("best-header")).toBeVisible({ timeout: 60_000 });
    const seconds = Math.round((Date.now() - t0) / 100) / 10;
    const header = ((await page.getByTestId("best-header").textContent()) ?? "").trim();
    const published = ((await page.getByTestId("best-published").textContent()) ?? "").trim();
    const winner = file.result.winner;
    writeFileSync(
      join(dir, "takeover.json"),
      JSON.stringify(
        { className, seconds, header, published, winner, expectedName: file.result.buildName },
        null,
        2,
      ),
    );
    expect(header).toContain(file.result.buildName ?? "");
    // the build is also made, loaded and fitted before the panel shows it (about 20 s on the first try, like asking again after a run)
    expect(seconds).toBeLessThan(40);
  } finally {
    await context.close();
  }
});

test("the version with unique items is taken over by a fresh profile @live", async ({
  playwright,
  baseURL,
}) => {
  const className = process.env.BEST_CLASS ?? "";
  test.skip(
    mode !== "takeover" || className === "" || !(process.env.E2E_ONLY ?? "").includes("bestexport"),
    "BEST_EXPORT=takeover BEST_CLASS=<class>",
  );
  test.setTimeout(20 * 60_000);
  const dir = outDir();
  const probe = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-probe-")), null);
  let file: PublishedFile;
  try {
    const page = probe.pages()[0] ?? (await probe.newPage());
    await openDialog(page);
    const path = join(dir, bestFileName(await keyOf(page, className)));
    expect(existsSync(path), `exported file ${path}`).toBe(true);
    file = JSON.parse(readFileSync(path, "utf8")) as PublishedFile;
  } finally {
    await probe.close();
  }
  const second = file.result.withUniques;
  test.skip(!isUniquesVersion(second), `${className} has no version with unique items`);
  if (!isUniquesVersion(second)) return;
  const context = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-fresh-")), file);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await openDialog(page);
    await page.getByTestId("newbuild-class").selectOption({ label: className });
    await page.getByTestId("newbuild-best").tap();
    await expect(page.getByTestId("best-header")).toBeVisible({ timeout: 60_000 });
    // the row names the items and the gain, and the plain version stays what it was
    await expect(page.getByTestId("best-uniques-items").locator("li")).toHaveCount(second.items.length);
    const itemsShown = await page
      .getByTestId("best-uniques-items")
      .locator("li")
      .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    expect(itemsShown).toEqual(second.items.map((i) => `${i.slot}: ${i.name}`));
    const gainShown = ((await page.getByTestId("best-uniques-gain").textContent()) ?? "").trim();
    const plainHeader = ((await page.getByTestId("best-header-damage").textContent()) ?? "").trim();
    expect(plainHeader).toContain(formatNumber(file.result.winner?.figure ?? 0));
    const t0 = Date.now();
    await page.getByTestId("best-uniques-take").tap();
    // the panel closes when the build is open and fitted
    await expect(page.getByTestId("best-panel")).toHaveCount(0, { timeout: 300_000 });
    const seconds = Math.round((Date.now() - t0) / 100) / 10;
    const bar = page.getByTestId("stats-bar");
    await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    await page.waitForTimeout(1500);
    const digits = (v: string) => v.replace(/[^\d.,kKmM]/g, "");
    const shown = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid^="stat-"][data-testid$="-value"]')].map((e) =>
        (e.textContent ?? "").trim(),
      ),
    );
    const published = formatNumber(second.totalDps ?? second.figure);
    // the items: the assumed-gear dialog lists every worn unique item
    if ((await page.getByTestId("gear-view-open").count()) === 0) await openMore(page);
    await openSheet(page);
    await page.getByTestId("gear-view-open").click();
    await expect(page.getByTestId("gear-view")).toBeVisible();
    const worn = await page.getByTestId("unique-worn").count();
    const gearText = (await page.getByTestId("gear-view").textContent()) ?? "";
    await page.screenshot({ path: join(dir, `best-uniques-takeover-${className.replace(/\W/g, "_")}.png`) });
    writeFileSync(
      join(dir, "takeover-uniques.json"),
      JSON.stringify(
        { className, seconds, published, header: shown, items: second.items, worn, gainShown },
        null,
        2,
      ),
    );
    expect(
      shown.some((v) => digits(v) === digits(published)),
      `${published} in ${JSON.stringify(shown)}`,
    ).toBe(true);
    expect(worn).toBe(second.items.length);
    // the dialog shows the item's own name; the list's name carries its base after a comma
    for (const item of second.items)
      expect(gearText, item.name).toContain(item.name.split(",")[0] ?? item.name);
  } finally {
    await context.close();
  }
});

// Stop and "Try unique items" on the real engine. `BEST_STAGE_FILE` names a file the run mode wrote (read from there, never part of
// the repository); the test serves it without its second version to a fresh profile, so the best build stands and offers the stage.
test("stop and try unique items on the real engine @live", async ({ playwright, baseURL }) => {
  const className = process.env.BEST_CLASS ?? "Witch";
  const filePath = process.env.BEST_STAGE_FILE ?? "";
  test.skip(
    mode !== "stage" || filePath === "" || !(process.env.E2E_ONLY ?? "").includes("bestexport"),
    "BEST_EXPORT=stage BEST_STAGE_FILE=<file>",
  );
  test.setTimeout(75 * 60_000);
  const dir = out ? outDir() : null;
  const raw = JSON.parse(readFileSync(filePath, "utf8")) as PublishedFile;
  const second = raw.result.withUniques;
  if (!isUniquesVersion(second)) throw new Error("the file has no version with unique items to compare with");
  const { uniquesSnapshot: _snapshot, ...others } = raw;
  const { withUniques: _version, ...plainResult } = raw.result;
  const file = { ...others, result: plainResult } as PublishedFile;
  const record: Record<string, unknown> = { className, expected: second.items };
  const write = () => {
    if (dir) writeFileSync(join(dir, "stage.json"), `${JSON.stringify(record, null, 2)}\n`);
  };
  const seconds = (t0: number) => Math.round((Date.now() - t0) / 100) / 10;
  const digits = (v: string) => v.replace(/[^\d.,kKmM]/g, "");
  const context = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-stage-")), file);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const screen = (name: string) => (dir ? page.screenshot({ path: join(dir, name) }) : Promise.resolve());
    const state = () =>
      page.evaluate(() => ({
        header: [...document.querySelectorAll('[data-testid^="stat-"][data-testid$="-value"]')].map((e) =>
          (e.textContent ?? "").trim(),
        ),
        passive: document.querySelector('[data-testid="points-passive"]')?.textContent?.trim() ?? null,
        ascendancy: document.querySelector('[data-testid="points-ascendancy"]')?.textContent?.trim() ?? null,
      }));
    const bestOpen = async () => {
      await page.getByTestId("newbuild-class").selectOption({ label: className });
      await page.getByTestId("newbuild-best").tap();
    };
    /** The build list as the player sees it: names, and which one is open. */
    const buildList = async () => {
      if ((page.viewportSize()?.width ?? 1280) > 640) await page.getByTestId("builds-open").click();
      else {
        await openMore(page);
        await page.getByTestId("builds-more").click();
      }
      await expect(page.getByTestId("builds-dialog")).toBeVisible();
      const rows = await page.getByTestId("build-row").evaluateAll((els) =>
        els.map((e) => ({
          name: (e.querySelector('[data-testid="build-name"]')?.textContent ?? "").trim(),
          meta: (e.querySelector('[data-testid="build-meta"]')?.textContent ?? "").trim(),
          open: e.getAttribute("data-open") === "true",
        })),
      );
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("builds-dialog")).toBeHidden();
      return rows;
    };

    // a. the best build stands and offers the stage
    await openDialog(page);
    await bestOpen();
    await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 120_000 });
    await expect(page.getByTestId("best-uniques-try")).toBeVisible();
    await expect(page.getByTestId("best-uniques")).toHaveCount(0);
    await expect(page.getByTestId("best-header")).toContainText(file.result.buildName ?? "");
    await screen("stage-offer.png");
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    const first = await state();
    record.a = first;
    write();

    // b. Try, then Stop after a step beyond the first
    const tTry = Date.now();
    await page.getByTestId("best-uniques-try").tap();
    await expect(page.getByTestId("best-uniques-stop")).toBeVisible({ timeout: 30_000 });
    const step = page.getByTestId("best-uniques-step");
    const firstText = ((await step.textContent()) ?? "").trim();
    const steps: string[] = [firstText];
    while (seconds(tTry) < 90) {
      const text = ((await step.textContent()) ?? "").trim();
      if (steps[steps.length - 1] !== text) steps.push(text);
      if (text !== firstText && !/starting|opening the winner/i.test(text)) break;
      await page.waitForTimeout(1000);
    }
    record.stepsBeforeStop = steps;
    record.secondsToStop = seconds(tTry);
    await screen("stage-running.png");
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways, "nothing scrolls sideways at 390 px").toBe(0);
    const tStop = Date.now();
    await page.getByTestId("best-uniques-stop").tap();
    await expect(page.getByTestId("best-uniques-try")).toBeVisible({ timeout: 300_000 });
    record.stopToOfferSeconds = seconds(tStop);
    await expect(page.getByTestId("best-uniques")).toHaveCount(0);
    await expect(page.getByTestId("best-uniques-running")).toHaveCount(0);
    await expect(page.getByTestId("best-table")).toBeVisible();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    let again = await state();
    const tBack = Date.now();
    while (JSON.stringify(again) !== JSON.stringify(first) && seconds(tBack) < 120) {
      await page.waitForTimeout(1000);
      again = await state();
    }
    record.b = again;
    record.stopToWinnerBackSeconds = seconds(tStop);
    write();
    expect(again, "the winner is back with the same figure and points").toEqual(first);
    // the panel closed: the list holds the winner only, open, and no working entry; Optimise is free
    await page.getByTestId("best-close").tap();
    await expect(page.getByTestId("best-panel")).toHaveCount(0);
    const list = await buildList();
    record.buildList = list;
    write();
    expect(list.filter((r) => r.open).map((r) => r.name)).toEqual([file.result.buildName]);
    expect(list.filter((r) => /working/i.test(r.name))).toEqual([]);
    // the only other entry is the untouched build every fresh profile starts with
    expect(list.filter((r) => r.name !== "My build").map((r) => r.name)).toEqual([file.result.buildName]);
    if ((await page.getByTestId("optimise-open").count()) === 0) await openMore(page);
    await page.getByTestId("optimise-open").click();
    await page.getByTestId("optimise-start").click();
    await expect(page.getByTestId("optimise-notice")).toHaveCount(0);
    await expect(page.getByTestId("optimise-cancel")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("optimise-notice")).toHaveCount(0);
    await page.getByTestId("optimise-cancel").click();
    await expect(page.getByTestId("optimise-cancel")).toHaveCount(0, { timeout: 120_000 });
    if ((await page.getByTestId("optimise-close").count()) > 0)
      await page.getByTestId("optimise-close").click();
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    record.optimiseFree = true;
    write();

    // c. Try again and wait for the row
    await (await action(page, "newbuild-open")).tap();
    await expect(page.getByTestId("newbuild-best")).toBeEnabled({ timeout: 120_000 });
    await bestOpen();
    await expect(page.getByTestId("best-uniques-try")).toBeVisible({ timeout: 120_000 });
    const tRow = Date.now();
    await page.getByTestId("best-uniques-try").tap();
    const row = page.getByTestId("best-uniques").or(page.getByTestId("best-uniques-none"));
    await expect(row).toBeVisible({ timeout: 25 * 60_000 });
    record.stageSeconds = seconds(tRow);
    record.rowText = ((await row.first().textContent()) ?? "").trim();
    // what the store kept, with the trail of the stage (names may stand in the result file, never in the repository)
    const kept = (await stored(page, `${await keyOf(page, className)}:result`)) as BestResult | undefined;
    record.storedWithUniques = kept?.withUniques ?? null;
    await screen("stage-row.png");
    write();
    await expect(page.getByTestId("best-uniques"), String(record.rowText)).toBeVisible();
    const items = await page
      .getByTestId("best-uniques-items")
      .locator("li")
      .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    const gain = ((await page.getByTestId("best-uniques-gain").textContent()) ?? "").trim();
    record.c = { items, gain };
    write();
    expect(items).toEqual(second.items.map((i) => `${i.slot}: ${i.name}`));
    expect(gain).toContain(formatNumber(second.figure));
    expect(gain).toContain(formatNumber(second.ehp ?? 0));
    await page.getByTestId("best-uniques-take").tap();
    await expect(page.getByTestId("best-panel")).toHaveCount(0, { timeout: 300_000 });
    await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
    await page.waitForTimeout(1500);
    const taken = await state();
    record.taken = taken;
    write();
    const published = formatNumber(second.totalDps ?? second.figure);
    expect(
      taken.header.some((v) => digits(v) === digits(published)),
      `${published} in ${JSON.stringify(taken.header)}`,
    ).toBe(true);

    // d. a reload: the row is still there and the stage does not start again
    await page.reload();
    await ready(page);
    await (await action(page, "newbuild-open")).click();
    await expect(page.getByTestId("newbuild-best")).toBeEnabled({ timeout: 300_000 });
    await bestOpen();
    await expect(page.getByTestId("best-uniques")).toBeVisible({ timeout: 120_000 });
    await page.waitForTimeout(15_000);
    await expect(page.getByTestId("best-uniques-running")).toHaveCount(0);
    await expect(page.getByTestId("best-uniques-try")).toHaveCount(0);
    const itemsAfter = await page
      .getByTestId("best-uniques-items")
      .locator("li")
      .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    record.d = { items: itemsAfter };
    write();
    expect(itemsAfter).toEqual(items);
  } finally {
    write();
    await context.close();
  }
});

// The check after a publish: a fresh profile asks the real Pages address and must get the result of every class without a
// run. A file the app refuses (`readPublished`) would otherwise go unnoticed: every player would calculate for 20 minutes.
test("the files on GitHub Pages are taken over by a fresh profile @live", async ({ playwright, baseURL }) => {
  test.skip(mode !== "real" || !(process.env.E2E_ONLY ?? "").includes("bestexport"), "BEST_EXPORT=real");
  test.setTimeout(30 * 60_000);
  const dir = outDir();
  const only = process.env.BEST_CLASS ?? "";
  const context = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-real-")), "real");
  const taken = [];
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const classes = (await openDialog(page)).filter((c) => only === "" || c === only);
    expect(classes.length).toBeGreaterThan(0);
    for (const className of classes) {
      if (taken.length > 0) await openDialog(page);
      await page.getByTestId("newbuild-class").selectOption({ label: className });
      const t0 = Date.now();
      await page.getByTestId("newbuild-best").tap();
      // a run would take 20 minutes; the header within a minute means the published result was taken
      await expect(page.getByTestId("best-header"), `the published result for ${className}`).toBeVisible({
        timeout: 60_000,
      });
      const seconds = Math.round((Date.now() - t0) / 100) / 10;
      await expect(page.getByTestId("best-published")).toBeVisible();
      const header = ((await page.getByTestId("best-header").textContent()) ?? "").trim();
      taken.push({ className, seconds, header });
      writeFileSync(join(dir, "real.json"), `${JSON.stringify(taken, null, 2)}\n`);
    }
  } finally {
    await context.close();
  }
});

// What a player does on launch day, per class, on a phone-size screen: a fresh profile, "Best build for my class" (the app takes the
// result published on GitHub Pages), then the leveling guide. Everything is recorded, nothing is fixed: a class that fails is a finding.
test("the best build, then the leveling guide, for every class @live", async ({ playwright, baseURL }) => {
  test.skip(mode !== "guide" || !(process.env.E2E_ONLY ?? "").includes("bestexport"), "BEST_EXPORT=guide");
  test.setTimeout(150 * 60_000);
  const dir = outDir();
  const only = process.env.BEST_CLASS ?? "";
  const since = (t0: number) => Math.round((Date.now() - t0) / 100) / 10;
  const number = (t: string) => {
    const m = /[\d,]+(?:\.\d+)?/.exec(t);
    return m ? Number(m[0].replace(/,/g, "")) : null;
  };
  // the class list comes from a first, throwaway profile
  const probe = await appContext(
    playwright,
    baseURL,
    mkdtempSync(join(tmpdir(), "best-guide-probe-")),
    "real",
  );
  let classes: string[];
  try {
    classes = (await openDialog(probe.pages()[0] ?? (await probe.newPage()))).filter(
      (c) => only === "" || c === only,
    );
  } finally {
    await probe.close();
  }
  expect(classes.length).toBeGreaterThan(0);
  const results: Record<string, unknown>[] = [];
  for (const className of classes) {
    const entry: Record<string, unknown> = { className, errors: [] as string[] };
    const errors = entry.errors as string[];
    results.push(entry);
    // BEST_FILE_DIR: answer the Pages address with the file of the class from that directory (a result with stand-in
    // measurements added by hand) instead of asking GitHub Pages
    let given: PublishedFile | "real" = "real";
    if (process.env.BEST_FILE_DIR) {
      const probeKey = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-key-")), null);
      try {
        const page = probeKey.pages()[0] ?? (await probeKey.newPage());
        await openDialog(page);
        const path = join(process.env.BEST_FILE_DIR, bestFileName(await keyOf(page, className)));
        given = JSON.parse(readFileSync(path, "utf8")) as PublishedFile;
      } finally {
        await probeKey.close();
      }
    }
    const context = await appContext(playwright, baseURL, mkdtempSync(join(tmpdir(), "best-guide-")), given);
    try {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const page = context.pages()[0] ?? (await context.newPage());
      page.on("console", (m) => {
        // GitHub Pages answers 404 while no price file is published: the app then shows no prices
        const url = m.location().url;
        if (
          m.type() === "error" &&
          !url.includes("api.github.com") &&
          !url.includes("github.io/poe2-ai-build-planner/prices/")
        )
          errors.push(`console.error: ${m.text()}`);
      });
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      await openDialog(page);
      await page.getByTestId("newbuild-class").selectOption({ label: className });
      const t0 = Date.now();
      await page.getByTestId("newbuild-best").tap();
      const done = page
        .getByTestId("best-header")
        .or(page.getByTestId("best-failed"))
        .or(page.getByTestId("best-none"));
      await expect(done.first()).toBeVisible({ timeout: 25 * 60_000 });
      entry.openSeconds = since(t0);
      entry.source = (await page.getByTestId("best-published").count()) > 0 ? "taken over" : "calculated";
      await expect(page.getByTestId("best-header"), "best-header").toBeVisible();
      const buildName = (
        (await page.getByTestId("best-header").locator("strong").textContent()) ?? ""
      ).trim();
      const damageText = ((await page.getByTestId("best-header-damage").textContent()) ?? "").trim();
      const headerText = ((await page.getByTestId("best-header").textContent()) ?? "").trim();
      entry.header = { buildName, damage: damageText, text: headerText };
      // the build is open once the panel is closed
      await page.getByTestId("best-close").click();
      await expect(page.getByTestId("best-panel")).toHaveCount(0);
      await expect(page.getByTestId("stats-bar")).toHaveAttribute("data-state", "ready", {
        timeout: 300_000,
      });
      entry.statsBar = await page.evaluate(() => {
        const rows: Record<string, string> = {};
        for (const el of document.querySelectorAll('[data-testid^="stat-"][data-testid$="-label"]')) {
          const key = (el.getAttribute("data-testid") ?? "").replace(/-label$/, "");
          rows[(el.textContent ?? "").trim()] = (
            document.querySelector(`[data-testid="${key}-value"]`)?.textContent ?? ""
          ).trim();
        }
        return rows;
      });
      // the guide
      await page.evaluate(() => {
        const seen: string[] = [];
        const times: number[] = [];
        const w = window as unknown as { __guideTexts: string[]; __guideTimes: number[] };
        w.__guideTexts = seen;
        w.__guideTimes = times;
        const start = performance.now();
        new MutationObserver(() => {
          const t = (document.querySelector('[data-testid="guide-progress-text"]')?.textContent ?? "").trim();
          if (t !== "" && seen[seen.length - 1] !== t) {
            seen.push(t);
            times.push(Math.round(performance.now() - start));
          }
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      const t1 = Date.now();
      await openMore(page);
      await page.getByTestId("guide-more").click();
      await expect(page.getByTestId("guide-dialog")).toBeVisible();
      await page.getByTestId("guide-make").click();
      const guideDone = page.getByTestId("guide-title").or(page.getByTestId("guide-failed"));
      try {
        await expect(guideDone.first()).toBeVisible({ timeout: 8 * 60_000 });
      } finally {
        entry.progressTexts = await page.evaluate(
          () => (window as unknown as { __guideTexts: string[] }).__guideTexts,
        );
        // milliseconds after the guide was asked for, one per progress text: where the time of the guide goes
        entry.progressMs = await page.evaluate(
          () => (window as unknown as { __guideTimes: number[] }).__guideTimes,
        );
      }
      entry.guideSeconds = since(t1);
      // a result that carries the stand-in measurements: the guide measures nothing for the stand-in, the phase is over at once
      const standInMs = await page.evaluate(() => {
        const w = window as unknown as { __guideTexts: string[]; __guideTimes: number[] };
        const first = w.__guideTexts.findIndex((x) => x.includes("skills tried"));
        const last = w.__guideTexts.map((x) => x.includes("skills tried")).lastIndexOf(true);
        return first < 0 ? null : (w.__guideTimes[last] ?? 0) - (w.__guideTimes[first] ?? 0);
      });
      entry.standInMs = standInMs;
      if (given !== "real" && given.result.standIn) {
        expect(standInMs, "the stand-in phase of a taken-over best build").not.toBeNull();
        expect(standInMs ?? 0, "the stand-in phase of a taken-over best build, ms").toBeLessThan(15_000);
      }
      entry.standInKept = await storedWith(page, "standin:");
      for (const el of await page.locator('[role="alert"], .import-error').all()) {
        const t = ((await el.textContent()) ?? "").trim();
        if (t !== "") errors.push(`on screen: ${t}`);
      }
      await expect(page.getByTestId("guide-title"), "guide-title").toBeVisible();
      await page.getByTestId("guide-copy").click();
      await page.waitForTimeout(300);
      const text = await page.evaluate(() => navigator.clipboard.readText());
      writeFileSync(join(dir, `guide-${className.replace(/\W/g, "_")}.txt`), text);
      entry.textLines = text.split("\n").length;
      const steps = await guideSteps(page);
      entry.steps = steps.map((s) => ({ heading: s.heading, skill: s.skill, dps: s.dps }));
      entry.stepCount = steps.length;
      const falls = damageFalls(steps);
      entry.damageFalls = falls;
      const lastDps = [...steps].reverse().find((s) => s.dps !== null)?.dps ?? null;
      entry.lastStepDps = lastDps;
      entry.headerFigure = number(damageText);
      entry.lastEqualsHeader = lastDps !== null && lastDps === entry.headerFigure;
    } catch (e) {
      errors.push(
        `failed: ${e instanceof Error ? e.message.split("\n").slice(0, 6).join(" | ") : String(e)}`,
      );
    } finally {
      writeFileSync(join(dir, "guides.json"), `${JSON.stringify(results, null, 2)}\n`);
      await context.close().catch(() => undefined);
    }
  }
  expect(
    results.filter((r) => (r.errors as string[]).length > 0).map((r) => r.className),
    "classes with errors",
  ).toEqual([]);
});
