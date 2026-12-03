import { existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { action, PUBLISHED_URL, ready } from "./support";

// The fixed rule "best build for a class" through the interface only, on the real engine, on a phone-size touch screen, for the
// Witch: tap the button, cancel in the pre-selection and tap again once (the run goes on from what it kept), wait for the
// result, check the chosen row, the header's damage figure and the set-aside list, then tap again and check that the answer
// comes at once with the same winner and figures. The run takes longer than ten minutes the first time: with E2E_OUT the
// browser profile lives in it, so that a second start of this spec after a stop finds what the first one kept (the ranking,
// the pre-selection rows, the final rows). Needs the network, like the other @live specs.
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
      const cells = [...tr.querySelectorAll("td")].map((td) => {
        const copy = td.cloneNode(true) as HTMLElement;
        for (const hint of copy.querySelectorAll('[data-testid="best-gains"]')) hint.remove();
        return (copy.textContent ?? "").trim();
      });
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

test("the best build for the Witch, cancelled and continued, then asked again @live", async ({
  playwright,
  baseURL,
}) => {
  // About 18 minutes the first time: too long for every pull request, so it runs only when it is asked for by name.
  test.skip(
    !(process.env.E2E_ONLY ?? "").includes("bestbuild"),
    "runs only with E2E_ONLY=e2e/bestbuild.spec.ts",
  );
  test.setTimeout(30 * 60_000);
  const profile = out ? join(out, "profile") : mkdtempSync(join(tmpdir(), "best-profile-"));
  const context = await playwright.chromium.launchPersistentContext(profile, {
    ...(baseURL && { baseURL }),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--host-resolver-rules=MAP api.github.com 127.0.0.1:9",
    ],
  });
  // a result calculated in advance would end this run before it starts: the spec tests the rule, so the address answers 404
  await context.route(PUBLISHED_URL, (route) =>
    route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" }),
  );
  const page = context.pages()[0] ?? (await context.newPage());
  const cancelMark = out ? join(out, "cancel-done") : null;
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    // GitHub Pages answers 404 for a result not published yet (a new rule version): the app then calculates, as it should
    const url = m.location().url;
    if (
      m.type() === "error" &&
      !url.includes("api.github.com") &&
      !url.includes("github.io/poe2-ai-build-planner/best/") &&
      !url.includes("github.io/poe2-ai-build-planner/prices/")
    )
      consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  const logs: string[] = [];
  page.on("console", (m) => {
    if (m.text().startsWith("best:")) logs.push(m.text());
  });
  const known: Record<string, unknown> = { startedAt: new Date().toISOString(), consoleErrors, logs };
  const runsFile = out ? join(out, "bestbuild.json") : null;
  const earlier: unknown[] =
    runsFile && existsSync(runsFile)
      ? (JSON.parse(readFileSync(runsFile, "utf8")) as { runs: unknown[] }).runs
      : [];
  const dump = () => {
    if (runsFile) writeFileSync(runsFile, JSON.stringify({ runs: [...earlier, known] }, null, 2));
  };

  await page.goto("/");
  await ready(page);
  const forgetMark = out ? join(out, "forget-result") : null;
  if (forgetMark && existsSync(forgetMark)) {
    // test hook for a rerun (a file `forget-result` in E2E_OUT): drop the kept result (not the steps), so that the winner is made again from what the steps kept
    const dropped = await page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const open = indexedDB.open("poe2planner-engine", 1);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction("kv", "readwrite");
            const store = tx.objectStore("kv");
            const keys = store.getAllKeys();
            keys.onsuccess = () => {
              const hit = (keys.result as string[]).filter((k) => /^best:.*:result$/.test(String(k)));
              for (const k of hit) store.delete(k);
              tx.oncomplete = () => resolve(hit.map(String));
            };
          };
        }),
    );
    known.forgotResult = dropped;
    renameSync(forgetMark, `${forgetMark}.done`);
  }
  await (await action(page, "newbuild-open")).click();
  await expect(page.getByTestId("newbuild-best")).toBeEnabled({ timeout: 300_000 });
  await page.getByTestId("newbuild-class").selectOption({ label: "Witch" });
  const best = page.getByTestId("newbuild-best");
  await expect(best).toBeEnabled();

  const t0 = Date.now();
  const since = () => Math.round((Date.now() - t0) / 100) / 10;
  const timeline: { at: number; text: string }[] = [];
  known.timeline = timeline;
  const step = async (): Promise<string> =>
    (await page
      .getByTestId("best-step")
      .textContent({ timeout: 5_000 })
      .catch(() => null)) ?? "";
  const note = (s: string) => {
    if (s !== "" && timeline[timeline.length - 1]?.text !== s) timeline.push({ at: since(), text: s });
  };
  const trying = /^Trying .+ \((\d+) of (\d+)\)$/;
  const deadline = Date.now() + 25 * 60_000;

  await best.tap();
  await expect(page.getByTestId("best-panel")).toBeVisible();

  // 1. once in all runs: cancel in the pre-selection and tap again; the run goes on from what it kept
  if (cancelMark && !existsSync(cancelMark)) {
    let reached = 0;
    while (Date.now() < deadline) {
      const s = await step();
      note(s);
      const m = trying.exec(s);
      if (m && Number(m[1]) >= 3) {
        reached = Number(m[1]);
        break;
      }
      if ((await page.getByTestId("best-table").count()) > 0) break;
      await page.waitForTimeout(1500);
    }
    if (reached > 0) {
      await page.getByTestId("best-cancel").tap();
      // the panel goes and the form is back; the build that was open is open again
      await expect(page.getByTestId("best-panel")).toHaveCount(0, { timeout: 120_000 });
      await expect(best).toBeVisible();
      known.cancelledAtSeconds = since();
      known.cancelledAt = timeline[timeline.length - 1]?.text;
      writeFileSync(cancelMark, `${new Date().toISOString()}\n`);
      dump();
      await best.tap();
      await expect(page.getByTestId("best-panel")).toBeVisible();
      let first = "";
      while (Date.now() < deadline && !first) {
        const s = await step();
        note(s);
        if (trying.test(s)) first = s;
        else if (!/^(Starting|Ranking skills)$/.test(s) && s !== "") break;
        await page.waitForTimeout(500);
      }
      known.firstStepAfterContinue = first;
      const k = trying.exec(first);
      // continued: the first pre-selection step is not the first candidate
      expect(k === null || Number(k[1]) >= reached, first).toBe(true);
    }
  }

  // 2. wait for the result
  while (Date.now() < deadline) {
    note(await step());
    if ((await page.getByTestId("best-table").count()) > 0) break;
    if ((await page.getByTestId("best-failed").count()) > 0) break;
    await page.waitForTimeout(2000);
    dump();
  }
  dump();
  await expect(page.getByTestId("best-failed")).toHaveCount(0);
  await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 60_000 });
  known.secondsThisRun = since();

  // 3. the result: one chosen row, the header's damage figure, the set-aside list with Hexblast and a reason
  const rows = await table(page);
  known.table = rows;
  expect(rows.length).toBeGreaterThanOrEqual(3);
  expect(rows.filter((r) => r.chosen)).toHaveLength(1);
  const headerDamage = await text(page, "best-header-damage");
  known.headerDamage = headerDamage;
  // the header of the app shows TotalDPS; the figure of the rule is the larger of TotalDPS and CombinedDPS
  const headerDps = (await page.getByTestId("best-header-damage").getAttribute("data-header-dps")) ?? "";
  known.headerDps = headerDps;
  expect(headerDamage).toMatch(/^[\d.,]+\s?[kKmM]?\s+damage/);
  known.buildName = await text(page, "best-header");
  await page.getByTestId("best-set-aside").locator("summary").tap();
  const aside = await page
    .getByTestId("best-aside-group")
    .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
  known.setAside = aside;
  const hexblast = aside.find((a) => a.includes("Hexblast"));
  expect(hexblast, JSON.stringify(aside)).toBeTruthy();
  expect(hexblast).toMatch(/preparation/);
  await expect(page.getByTestId("best-cannot-know")).toContainText("one target");
  if (out) await page.screenshot({ path: join(out, "bestbuild-result.png") });
  dump();

  // 4. close: the winner is the open build and the header shows its damage figure
  const figure = headerDps !== "" ? headerDps : (headerDamage.split(" damage")[0] ?? "").trim();
  await page.getByTestId("best-close").tap();
  await expect(page.getByTestId("newbuild-dialog")).not.toBeVisible();
  const bar = page.getByTestId("stats-bar");
  const digits = (v: string) => v.replace(/[^\d.,kKmM]/g, "");
  const readHeader = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-testid^="stat-"][data-testid$="-value"]')].map((e) =>
        (e.textContent ?? "").trim(),
      ),
    );
  // the winner loads into the engine after the dialog closes: wait for its figure
  await expect
    .poll(async () => (await readHeader()).some((v) => digits(v) === digits(figure)), {
      timeout: 90_000,
      intervals: [1000],
    })
    .toBe(true);
  await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
  await page.waitForTimeout(1500);
  const shown = await readHeader();
  known.header = shown;
  known.headerBuild = await page.evaluate(() => ({
    ascendancy:
      (document.querySelector('[data-testid="ascendancy-select"]') as HTMLSelectElement | null)
        ?.selectedOptions[0]?.textContent ?? null,
  }));
  expect(
    shown.some((v) => digits(v) === digits(figure)),
    `${figure} in ${JSON.stringify(shown)}`,
  ).toBe(true);
  dump();

  // 5. asking again answers at once, with the same winner and figures, and opens the saved build
  await (await action(page, "newbuild-open")).tap();
  await expect(page.getByTestId("newbuild-best")).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId("newbuild-class").selectOption({ label: "Witch" });
  const t1 = Date.now();
  await page.getByTestId("newbuild-best").tap();
  await expect(page.getByTestId("best-table")).toBeVisible({ timeout: 60_000 });
  const askSeconds = Math.round((Date.now() - t1) / 100) / 10;
  known.secondAskSeconds = askSeconds;
  expect(await table(page)).toEqual(rows);
  expect(await text(page, "best-header-damage")).toBe(headerDamage);
  expect(askSeconds).toBeLessThan(30);
  await page.getByTestId("best-close").tap();
  await expect(bar).toHaveAttribute("data-state", "ready", { timeout: 300_000 });
  dump();
  expect(consoleErrors).toEqual([]);
  await context.close();
});
