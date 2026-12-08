// Unique item prices for the app (plan docs/plan/M6-preise.md). A workflow runs this every three hours; the app never asks the
// price site itself. Four requests per run, one after the other: the league list and three item overviews (weapons, armour,
// accessories), the last three conditional on what the last published file recorded. Nothing is retried and nothing is worked
// around: any answer other than 200 and 304 ends the run without a file.
//
// The published file stays small: per item its name, its base, one price and the index of its unit, plus the league, the list of units
// (chosen per item from the rates of the answers, so that the price is at least 1 where possible) and the time of the data. Items of one overview are kept together and `sources` says how many each one has, so a
// 304 for one overview can take its items from the previous file.
//
//   node scripts/prices.mjs --previous <file> --out <file>   prints changed=true or changed=false
//   node scripts/prices.mjs --probe                          prints only the shape of the answers (no item names)
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const USER_AGENT =
  "poe2-ai-build-planner (+https://github.com/tony-stark-eth/poe2-ai-build-planner)";
export const BASE = "https://poe.ninja/poe2/api/economy";
export const TYPES = ["UniqueWeapons", "UniqueArmours", "UniqueAccessories"];
/** A row with fewer current listings is dropped: its price says little. */
export const MIN_LISTINGS = 5;

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** The rows of one overview as `[name, base, price]`, sorted by name and base (the price is in the primary currency here): corrupted rows dropped, the most listings win per name and base, a tie goes to the smaller price. */
export function pickItems(lines) {
  const best = new Map();
  for (const line of lines) {
    if (!isObject(line) || line.corrupted === true) continue;
    const { name, baseType, primaryValue, listingCount } = line;
    if (typeof name !== "string" || name === "") continue;
    if (typeof primaryValue !== "number" || !Number.isFinite(primaryValue) || primaryValue <= 0) continue;
    if (typeof listingCount !== "number" || listingCount < MIN_LISTINGS) continue;
    const base = typeof baseType === "string" ? baseType : "";
    const key = `${name}\u0000${base}`;
    const have = best.get(key);
    if (
      !have ||
      listingCount > have.listings ||
      (listingCount === have.listings && primaryValue < have.price)
    )
      best.set(key, { name, base, price: primaryValue, listings: listingCount });
  }
  return [...best.values()]
    .sort((a, b) => (a.name + a.base < b.name + b.base ? -1 : a.name + a.base > b.name + b.base ? 1 : 0))
    .map((r) => [r.name, r.base, r.price]);
}

/** The name of the currency prices are quoted in, from the answer's `core`; null when the answer does not say. */
export function currencyOf(body) {
  const core = isObject(body) ? body.core : null;
  if (!isObject(core) || typeof core.primary !== "string" || !Array.isArray(core.items)) return null;
  const hit = core.items.find((c) => isObject(c) && c.id === core.primary);
  if (!hit || typeof hit.name !== "string" || hit.name === "") return null;
  return { id: core.primary, name: hit.name };
}

/** Format of the file written here; a previous file of another format is never reused. */
export const FORMAT = 2;

/** The primary currency and the others the answer gives a rate and a name for, from `core`; null when the answer does not say. */
export function unitsOf(body) {
  const here = currencyOf(body);
  if (!here) return null;
  const { rates, items } = body.core;
  const names = new Map();
  for (const c of items) if (isObject(c) && typeof c.id === "string" && typeof c.name === "string" && c.name !== "") names.set(c.id, c.name);
  const others = [];
  if (isObject(rates))
    for (const [id, rate] of Object.entries(rates))
      if (id !== here.id && names.has(id) && typeof rate === "number" && Number.isFinite(rate) && rate > 0)
        others.push({ id, name: names.get(id), rate });
  others.sort((a, b) => a.rate - b.rate);
  return { primary: here, others };
}

/** The unit of one price and the price in it, rounded to four significant digits. */
export function chooseUnit(primaryValue, units) {
  const round = (x) => Number(x.toPrecision(4));
  if (primaryValue >= 1 || units.others.length === 0) return { unit: units.primary, price: round(primaryValue) };
  const hit = units.others.find((u) => primaryValue * u.rate >= 1) ?? units.others[units.others.length - 1];
  return { unit: { id: hit.id, name: hit.name }, price: round(primaryValue * hit.rate) };
}

/** The rows of a slice of the previous file as `[name, base, price, { id, name }]`; null when the previous file is not of this format. */
function previousSlice(previous, type) {
  const sources = previous?.sources;
  if (!isObject(previous) || previous.format !== FORMAT || !Array.isArray(previous.currencies)) return null;
  if (!isObject(sources) || !Array.isArray(previous.items)) return null;
  let at = 0;
  for (const t of TYPES) {
    const s = sources[t];
    if (!isObject(s) || !Number.isInteger(s.count) || s.count < 0) return null;
    if (t === type) {
      const rows = [];
      for (const row of previous.items.slice(at, at + s.count)) {
        const unit = Array.isArray(row) && row.length === 4 ? previous.currencies[row[3]] : null;
        if (!isObject(unit) || typeof unit.id !== "string" || typeof unit.name !== "string") return null;
        rows.push([row[0], row[1], row[2], { id: unit.id, name: unit.name }]);
      }
      return rows;
    }
    at += s.count;
  }
  return null;
}

/**
 * The league to ask for. `wanted` (env PRICES_LEAGUE) names one by id or name, case ignored; without it the first entry that is
 * no hardcore, solo self-found or ruthless league, else the first entry. Null when the list holds nothing usable, or when
 * `wanted` names no league (a wrong setting must fail, not quietly price another league).
 */
export function chooseLeague(leagues, wanted = null) {
  const list = Array.isArray(leagues)
    ? leagues.filter((l) => isObject(l) && typeof l.id === "string" && typeof l.name === "string")
    : [];
  if (typeof wanted === "string" && wanted.trim() !== "") {
    const w = wanted.trim().toLowerCase();
    const hit = list.find((l) => l.id.toLowerCase() === w) ?? list.find((l) => l.name.toLowerCase() === w);
    return hit ? { id: hit.id, name: hit.name } : null;
  }
  const side = /hardcore|\bhc\b|ssf|solo|ruthless/i;
  const hit = list.find((l) => !side.test(l.id) && !side.test(l.name)) ?? list[0];
  return hit ? { id: hit.id, name: hit.name } : null;
}

/**
 * One run. `fetch` takes (url, { headers }) and answers { status, headers: { get }, json() }. Answers `{ result: "unchanged" }`,
 * `{ result: "changed", file }` or `{ result: "failed", error }`. After a failure no further request is made.
 */
export async function fetchPrices({ fetch, previous = null, leagueWanted = null, userAgent = USER_AGENT, now = () => new Date() }) {
  const headers = { "user-agent": userAgent, accept: "application/json" };
  const failed = (error) => ({ result: "failed", error });

  const leaguesResponse = await fetch(`${BASE}/leagues`, { headers });
  if (leaguesResponse.status !== 200) return failed(`leagues: HTTP ${leaguesResponse.status}`);
  const leagues = await leaguesResponse.json();
  const league = chooseLeague(leagues, leagueWanted);
  if (!league) return failed(leagueWanted ? "leagues: the league asked for is not in the answer" : "leagues: no league in the answer");

  // the recorded validators only hold for the league they were asked for
  const sameLeague = isObject(previous) && isObject(previous.league) && previous.league.id === league.id;
  const sources = {};
  const parts = {};
  let currency = null;
  let stamp = null;
  let anyNew = false;
  let linesSeen = false;
  for (const type of TYPES) {
    const known = sameLeague && isObject(previous.sources) ? previous.sources[type] : null;
    const kept = sameLeague ? previousSlice(previous, type) : null;
    const conditional = {};
    if (kept && isObject(known)) {
      if (typeof known.etag === "string" && known.etag !== "") conditional["if-none-match"] = known.etag;
      if (typeof known.lastModified === "string" && known.lastModified !== "")
        conditional["if-modified-since"] = known.lastModified;
    }
    const url = `${BASE}/stash/current/item/overview?league=${encodeURIComponent(league.id)}&type=${type}`;
    const response = await fetch(url, { headers: { ...headers, ...conditional } });
    if (response.status === 304 && kept && Object.keys(conditional).length > 0) {
      parts[type] = kept;
      sources[type] = { ...known, count: kept.length };
      continue;
    }
    if (response.status !== 200) return failed(`${type}: HTTP ${response.status}`);
    const body = await response.json();
    // a league that has just started (or ended) lists nothing: an empty slice, with or without `core`, gives no rows and no currency
    if (isObject(body) && (body.lines === undefined || (Array.isArray(body.lines) && body.lines.length === 0))) {
      parts[type] = [];
      const lastModified = response.headers.get("last-modified") ?? "";
      sources[type] = { etag: response.headers.get("etag") ?? "", lastModified, count: 0 };
      const modified = Date.parse(lastModified);
      if (Number.isFinite(modified) && (stamp === null || modified > stamp)) stamp = modified;
      anyNew = true;
      continue;
    }
    const units = unitsOf(body);
    const here = units?.primary;
    if (!here) return failed(`${type}: the answer does not name its currency`);
    if (currency && currency.id !== here.id) return failed(`${type}: another currency than the other overviews`);
    currency = here;
    if (!isObject(body) || !Array.isArray(body.lines)) return failed(`${type}: no lines in the answer`);
    linesSeen = true;
    parts[type] = pickItems(body.lines).map(([name, base, value]) => {
      const { unit, price } = chooseUnit(value, units);
      return [name, base, price, unit];
    });
    const etag = response.headers.get("etag") ?? "";
    const lastModified = response.headers.get("last-modified") ?? "";
    sources[type] = { etag, lastModified, count: parts[type].length };
    const modified = Date.parse(lastModified);
    if (Number.isFinite(modified) && (stamp === null || modified > stamp)) stamp = modified;
    anyNew = true;
  }
  if (!anyNew) return { result: "unchanged" };
  // at least one overview was new, so the run knows its primary currency; the units are the ones some item uses, the primary first
  const rows = TYPES.flatMap((t) => parts[t]);
  // lines that all fall away look like a renamed field, so the run goes red; overviews that held no lines at all are a league without listings
  if (rows.length === 0 && linesSeen) return failed("no item passed the filter in any overview: thin listings or a renamed field");
  const used = new Map();
  for (const row of rows) if (!used.has(row[3].id)) used.set(row[3].id, row[3]);
  const currencies = [...used.values()].sort((a, b) => (b.id === currency.id) - (a.id === currency.id));
  const index = new Map(currencies.map((c, i) => [c.id, i]));
  const file = {
    format: FORMAT,
    source: "poe.ninja",
    league,
    currencies,
    dataTime: (stamp === null ? now() : new Date(stamp)).toISOString().replace(/\.\d{3}Z$/, "Z"),
    sources,
    items: rows.map(([name, base, price, unit]) => [name, base, price, index.get(unit.id)]),
  };
  return { result: "changed", file };
}

/** What the answers look like, without any item name: keys of `core`, field names of one line, line counts. */
export async function probe({ fetch, userAgent = USER_AGENT }) {
  const headers = { "user-agent": userAgent, accept: "application/json" };
  const out = [];
  const leagues = await fetch(`${BASE}/leagues`, { headers });
  out.push(`leagues: HTTP ${leagues.status}`);
  if (leagues.status !== 200) return out;
  const list = await leagues.json();
  out.push(`leagues: ${Array.isArray(list) ? list.length : "not a list"} entries`);
  const first = Array.isArray(list) ? list[0] : null;
  if (!isObject(first) || typeof first.id !== "string") return out;
  for (const type of TYPES) {
    const url = `${BASE}/stash/current/item/overview?league=${encodeURIComponent(first.id)}&type=${type}`;
    const response = await fetch(url, { headers });
    out.push(`${type}: HTTP ${response.status}`);
    if (response.status !== 200) return out;
    const body = await response.json();
    const core = isObject(body) ? body.core : null;
    out.push(`${type}: core keys ${isObject(core) ? Object.keys(core).join(",") : "none"}`);
    out.push(`${type}: core.primary ${isObject(core) && typeof core.primary === "string" ? "present" : "missing"}`);
    out.push(`${type}: currency name ${currencyOf(body) ? "found" : "not found"}`);
    const lines = isObject(body) && Array.isArray(body.lines) ? body.lines : [];
    out.push(`${type}: ${lines.length} lines; fields ${isObject(lines[0]) ? Object.keys(lines[0]).join(",") : "none"}`);
  }
  return out;
}

function arg(name) {
  const at = process.argv.indexOf(name);
  return at < 0 ? null : (process.argv[at + 1] ?? null);
}

async function main() {
  if (process.argv.includes("--probe")) {
    for (const line of await probe({ fetch })) console.log(line);
    return;
  }
  const out = arg("--out");
  if (!out) throw new Error("usage: node scripts/prices.mjs --previous <file> --out <file>");
  let previous = null;
  const previousPath = arg("--previous");
  if (previousPath) {
    try {
      previous = JSON.parse(readFileSync(previousPath, "utf8"));
    } catch {
      previous = null;
    }
  }
  const answer = await fetchPrices({ fetch, previous, leagueWanted: process.env.PRICES_LEAGUE ?? null });
  if (answer.result === "failed") {
    console.error(`No prices: ${answer.error}`);
    process.exitCode = 1;
    return;
  }
  if (answer.result === "changed") writeFileSync(out, `${JSON.stringify(answer.file)}\n`);
  console.log(`changed=${answer.result === "changed"}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
