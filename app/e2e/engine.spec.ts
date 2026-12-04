import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { ready, serveFixture } from "./support";

// Needs the network: downloads Path of Building 2 (24 MB) from GitHub, starts it in worker pool in the browser and
// calculates the reference builds. Run as its own step: playwright test --grep @live --retries=2
// The reference builds are in app/engine/reference, which the container sees through the mount of app/.
const here = dirname(fileURLToPath(import.meta.url));
const reference = resolve(here, "../engine/reference");
const buildFile =
  process.env.REFERENCE_BUILD ?? resolve(here, "../../spikes/pob2-headless/sample-build-realistic.xml");
const expectedOld = JSON.parse(readFileSync(resolve(reference, "expected.json"), "utf8")) as Record<
  string,
  Record<string, number>
>;
const csp = (
  JSON.parse(readFileSync(resolve(here, "../src-tauri/tauri.conf.json"), "utf8")) as {
    app: { security: { csp: string } };
  }
).app.security.csp;

/** The first line of the result box: the stats as JSON. Waits until the box shows a new load. */
async function nextNumbers(page: Page, act: () => Promise<void>): Promise<Record<string, number | null>> {
  const box = page.getByTestId("engine-result");
  const before = (await box.count()) > 0 ? await box.inputValue() : "";
  await act();
  await expect
    .poll(async () => ((await box.count()) > 0 ? await box.inputValue() : ""), { timeout: 60_000 })
    .not.toBe(before);
  const text = await box.inputValue();
  console.log(text);
  expect(text, text).not.toMatch(/failed/);
  return JSON.parse(text.split("\n")[0] ?? "") as Record<string, number | null>;
}

/** The numbers a reference build must give: the ten of its .expected.json, out of the 22 the engine returns. */
const pick = (stats: Record<string, number | null>, wanted: Record<string, number>) =>
  Object.fromEntries(Object.keys(wanted).map((k) => [k, stats[k]]));

test("PoB2 is downloaded, starts in the worker pool, and gives the LuaJIT numbers for the reference builds, from files and from PoB codes", {
  tag: "@live",
}, async ({ page }) => {
  test.setTimeout(8 * 60_000);
  // The app's Content Security Policy from tauri.conf.json, on every response of the app, so that a missing
  // directive (for example for WebAssembly) shows up here and not only in the packaged app.
  await page.route("http://127.0.0.1:4173/**", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": csp } });
  });
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  page.on("pageerror", (e) => violations.push(String(e)));

  // The tree comes from the invented fixture; only the engine files are live.
  await serveFixture(page);
  await page.goto("/");
  await ready(page);
  await page.getByTestId("debug-toggle").click();

  await page.getByTestId("engine-start").click();
  await expect(page.getByTestId("engine-debug")).toHaveAttribute("data-state", /^(ready|error)$/, {
    timeout: 240_000,
  });
  const status = (await page.getByTestId("engine-status").textContent()) ?? "";
  expect(status, status).toMatch(/Engine ready: start-up [\d.]+ s, \d+ workers?/);
  console.log(status);

  const loadFile = (path: string) =>
    nextNumbers(page, () => page.getByTestId("engine-build").setInputFiles(path));
  const loadCode = (code: string) =>
    nextNumbers(page, async () => {
      await page.getByTestId("engine-code").fill(code);
      await page.getByTestId("engine-code-go").click();
    });

  // the invented build of the spike: all ten numbers as under LuaJIT
  const sample = await loadFile(buildFile);
  expect(pick(sample, expectedOld["sample-build-realistic.xml"] as Record<string, number>)).toEqual(
    expectedOld["sample-build-realistic.xml"],
  );

  // the three reference builds through the pool, against the numbers PoB2 gives under LuaJIT
  const names = readdirSync(reference)
    .filter((f) => f.endsWith(".xml"))
    .map((f) => f.slice(0, -4));
  expect(names).toHaveLength(3);
  for (const name of names) {
    const wanted = (
      JSON.parse(readFileSync(resolve(reference, `${name}.expected.json`), "utf8")) as {
        numbers: Record<string, number>;
      }
    ).numbers;
    const stats = await loadFile(resolve(reference, `${name}.xml`));
    expect(pick(stats, wanted), name).toEqual(wanted);
    // the 22 numbers, then the kind of the damage figure and the minion limit, then the highest value of the four resistances
    expect(Object.keys(stats), name).toHaveLength(28);
    const text = await page.getByTestId("engine-result").inputValue();
    expect(text, name).toMatch(/level 100, \d+ passive nodes, \d+ skill groups/);
  }

  // a build exported by PoB2, as PoB code, pasted back: the same numbers
  const last = names.at(-1) as string;
  const wantedLast = (
    JSON.parse(readFileSync(resolve(reference, `${last}.expected.json`), "utf8")) as {
      numbers: Record<string, number>;
    }
  ).numbers;
  await page.getByTestId("engine-export").click();
  await expect
    .poll(() => page.getByTestId("engine-code").inputValue(), { timeout: 30_000 })
    .toMatch(/^[A-Za-z0-9_-]{200,}=*$/);
  const exported = await page.getByTestId("engine-code").inputValue();
  expect(pick(await loadCode(exported), wantedLast), "exported code").toEqual(wantedLast);

  // a code made the way PoB makes it (zlib, Base64 with - and _), from the file of another build, with line breaks
  const first = names[0] as string;
  const wantedFirst = (
    JSON.parse(readFileSync(resolve(reference, `${first}.expected.json`), "utf8")) as {
      numbers: Record<string, number>;
    }
  ).numbers;
  const made = deflateSync(readFileSync(resolve(reference, `${first}.xml`)))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  const wrapped = `${made.slice(0, 120)}\n${made.slice(120)}\n`;
  expect(pick(await loadCode(wrapped), wantedFirst), "made code").toEqual(wantedFirst);

  // a damaged code is reported, not calculated
  await page.getByTestId("engine-code").fill("not a code!");
  await page.getByTestId("engine-code-go").click();
  await expect(page.getByTestId("engine-result")).toHaveValue(/Calculation failed: .*Base64/);
  expect(violations).toEqual([]);
});
