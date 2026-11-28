// Drives the built web app (app/dist) in headless Chromium: click "Run engine benchmark", wait, print the report.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright";
const DIST = "/dist", TYPES = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".css": "text/css", ".png": "image/png" };
const srv = createServer(async (q, s) => {
  try { const p = join(DIST, q.url === "/" ? "/index.html" : q.url.split("?")[0]); const b = await readFile(p);
    s.writeHead(200, { "content-type": TYPES[extname(p)] ?? "application/octet-stream" }); s.end(b); } catch { s.writeHead(404); s.end(); }
}).listen(4173);
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
page.on("console", (m) => { if (m.type() === "error") console.error("[console.error]", m.text().slice(0, 200)); });
page.on("pageerror", (e) => console.error("[pageerror]", String(e).slice(0, 200)));
await page.goto("http://localhost:4173/");
await page.waitForTimeout(1500);
console.log("userAgent:", await page.evaluate(() => navigator.userAgent));
await page.click("#engine");
const t0 = Date.now();
let last = "";
while (Date.now() - t0 < 600000) {
  const r = await page.evaluate(() => window.__engineResult);
  if (r) break;
  const st = await page.textContent("#engine-status");
  if (st !== last && /downloaded \d+\/\d+ files/.test(st) === false) { console.error(st); last = st; }
  await page.waitForTimeout(1000);
}
console.log("wall (click to result):", ((Date.now() - t0) / 1000).toFixed(1), "s");
await page.waitForTimeout(500);
console.log("--- textarea #result ---\n" + await page.inputValue("#result"));
await browser.close(); srv.close();
