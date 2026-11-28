import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { ready, serveFixture } from "./support";

// Needs the network: downloads Path of Building 2 (24 MB) from GitHub, starts it in a Web Worker and calculates a
// reference build. Run as its own step: playwright test --grep @live --retries=2
const here = dirname(fileURLToPath(import.meta.url));
const buildFile =
  process.env.REFERENCE_BUILD ?? resolve(here, "../../spikes/pob2-headless/sample-build-realistic.xml");
const expected = JSON.parse(
  readFileSync(resolve(here, "../engine/reference/expected.json"), "utf8"),
) as Record<string, Record<string, number>>;
const csp = (
  JSON.parse(readFileSync(resolve(here, "../src-tauri/tauri.conf.json"), "utf8")) as {
    app: { security: { csp: string } };
  }
).app.security.csp;

test("PoB2 is downloaded, starts in the worker and reproduces the LuaJIT numbers of the reference build", {
  tag: "@live",
}, async ({ page }) => {
  test.setTimeout(5 * 60_000);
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
  expect(status, status).toMatch(/Engine ready: start-up [\d.]+ s/);
  console.log(status);

  await page.getByTestId("engine-build").setInputFiles(buildFile);
  await expect(page.getByTestId("engine-result")).toBeVisible({ timeout: 60_000 });
  const result = await page.getByTestId("engine-result").inputValue();
  console.log(result);
  const numbers = JSON.parse(result.split("\n")[0] ?? "") as Record<string, number | null>;
  expect(numbers).toEqual(expected["sample-build-realistic.xml"]);
  expect(violations).toEqual([]);
});
