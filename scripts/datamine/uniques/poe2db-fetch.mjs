// A careful reader for poe2db.tw (the project owner decided on 2026-12-08 that
// poe2db may be used, with credit). Every request goes through `fetchPage`:
//
// - robots.txt allows everything except /*/marked and /*/markdown_history;
//   those paths are refused here before any request.
// - The User-Agent names the project and nothing else; no cookies, no
//   personal data.
// - At most one request every 2 seconds, also across separate runs: the time
//   of the last request is kept in the cache folder.
// - Every page is cached in the cache folder and never fetched twice.
// - On 403, 429, any 5xx, a network error or a Cloudflare or bot challenge
//   the reader stops at once: it writes STOPPED into the cache folder, throws,
//   and refuses every later request until a person removes that file. No
//   retry and no way around a block.
//
// The cache holds poe2db's pages: keep it outside the repository.

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";

export const ORIGIN = "https://poe2db.tw";
export const USER_AGENT = "poe2-ai-build-planner (+https://github.com/tony-stark-eth/poe2-ai-build-planner)";
export const MIN_GAP_MS = 2000;
const DISALLOWED = [/^\/[^/]+\/marked(?:[/?#]|$)/, /^\/[^/]+\/markdown_history(?:[/?#]|$)/];

export class Stopped extends Error {}

// The path of a page on poe2db: must start with "/", no host, no scheme.
export function checkPath(path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) throw new Error(`not a path on poe2db: ${path}`);
  if (DISALLOWED.some((re) => re.test(path))) throw new Error(`robots.txt disallows ${path}`);
  return path;
}

// The cache file of a path: readable, one file per path.
export function cacheName(path) {
  return `${path.replace(/^\//, "").replace(/[^A-Za-z0-9._-]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`) || "%2f"}.html`;
}

// What makes the reader stop: a status or a page that is not the content.
export function stopReason(status, headers, body) {
  if (status === 403 || status === 429 || status >= 500) return `HTTP ${status}`;
  if (headers.get?.("cf-mitigated")) return `Cloudflare: cf-mitigated ${headers.get("cf-mitigated")}`;
  if (/challenge-platform|cf-chl-|Just a moment\.\.\.|Attention Required! \| Cloudflare|captcha/i.test(body ?? "")) return "a bot challenge in the page";
  if (status !== 200 && status !== 404 && !(status >= 300 && status < 400)) return `HTTP ${status}`;
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createReader({ cacheDir, fetchImpl = globalThis.fetch, now = () => Date.now(), wait = sleep, log = () => {} }) {
  mkdirSync(cacheDir, { recursive: true });
  const stopFile = join(cacheDir, "STOPPED");
  const lastFile = join(cacheDir, "last-request");
  const logFile = join(cacheDir, "requests.log");
  let requests = 0;

  async function fetchPage(path) {
    checkPath(path);
    const file = join(cacheDir, cacheName(path));
    const other = `${file}.status`;
    // A 404 or a redirect is kept too (status and target), so it is never asked again.
    if (existsSync(other)) {
      const [status, location = null] = readFileSync(other, "utf8").trim().split(" ");
      return { path, body: null, status: Number(status), location, cached: true };
    }
    if (existsSync(file)) return { path, body: readFileSync(file, "utf8"), status: 200, cached: true };
    if (existsSync(stopFile)) throw new Stopped(`stopped earlier: ${readFileSync(stopFile, "utf8").trim()}`);
    const last = existsSync(lastFile) ? Number(readFileSync(lastFile, "utf8")) : 0;
    const gap = last + MIN_GAP_MS - now();
    if (gap > 0) await wait(gap);
    writeFileSync(lastFile, String(now()));
    requests++;
    let res;
    let body = "";
    try {
      res = await fetchImpl(ORIGIN + path, { headers: { "User-Agent": USER_AGENT, Accept: "text/html" }, redirect: "manual" });
      body = await res.text();
    } catch (err) {
      const why = `network error on ${path}: ${err.message}`;
      writeFileSync(stopFile, `${why}\n`);
      appendFileSync(logFile, `${new Date(now()).toISOString()} ${path} ERROR ${err.message}\n`);
      throw new Stopped(why);
    }
    appendFileSync(logFile, `${new Date(now()).toISOString()} ${path} ${res.status} ${body.length}\n`);
    log(`${res.status} ${path} (${body.length} bytes)`);
    const why = stopReason(res.status, res.headers, body);
    if (why) {
      writeFileSync(stopFile, `${why} on ${path}\n`);
      throw new Stopped(`${why} on ${path}`);
    }
    if (res.status !== 200) {
      const location = res.headers.get?.("location") ?? null;
      writeFileSync(other, `${res.status}${location ? ` ${location}` : ""}\n`);
      return { path, body: null, status: res.status, location, cached: false };
    }
    writeFileSync(file, body);
    return { path, body, status: 200, cached: false };
  }

  return { fetchPage, requests: () => requests };
}
