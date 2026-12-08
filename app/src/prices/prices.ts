// Prices of unique items. They come from a small file that a workflow of this project publishes on GitHub Pages (plan
// docs/plan/M6-preise.md); the app never contacts the price site. Everything here is pure: no clock (the caller passes `now`), no
// device locale, no network.

export interface PriceLeague {
  id: string;
  name: string;
}

export interface PricesFile {
  league: PriceLeague;
  /** ISO time of the data. */
  dataTime: string;
  /** Name, base, price and the name of the currency the price is quoted in, as the file names it. */
  items: ReadonlyArray<PriceRow>;
}

export type PriceRow = readonly [name: string, base: string, price: number, currency: string];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

/** The file when it is sound, else null. Every doubt means "no file". Never throws. */
export function readPrices(value: unknown): PricesFile | null {
  try {
    if (!isObject(value) || value.format !== 2) return null;
    const { league, currencies, dataTime, items } = value;
    if (!isObject(league) || !isText(league.id) || !isText(league.name)) return null;
    if (!Array.isArray(currencies)) return null;
    const names: string[] = [];
    for (const c of currencies) {
      if (!isObject(c) || !isText(c.name)) return null;
      names.push(c.name);
    }
    if (!isText(dataTime) || !Number.isFinite(Date.parse(dataTime))) return null;
    if (!Array.isArray(items)) return null;
    // a league without listings has no currencies; a file that has rows needs them
    if (currencies.length === 0 && items.length > 0) return null;
    const rows: PriceRow[] = [];
    for (const row of items) {
      if (!Array.isArray(row) || row.length !== 4) return null;
      const [name, base, price, unit] = row as unknown[];
      if (typeof name !== "string" || name === "" || typeof base !== "string") return null;
      if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return null;
      if (typeof unit !== "number" || !Number.isInteger(unit) || unit < 0 || unit >= names.length)
        return null;
      rows.push([name, base, price, names[unit] as string]);
    }
    return {
      league: { id: league.id, name: league.name },
      dataTime,
      items: rows,
    };
  } catch {
    return null;
  }
}

/** The row of an item: name and base first; else the name alone when exactly one entry carries it; else null. */
export function rowOf(file: PricesFile, name: string, base: string): PriceRow | null {
  const exact = file.items.find((r) => r[0] === name && r[1] === base);
  if (exact) return exact;
  const named = file.items.filter((r) => r[0] === name);
  return named.length === 1 ? (named[0] as PriceRow) : null;
}

/** The price of an item, in the currency of its row (see `rowOf`). */
export function priceOf(file: PricesFile, name: string, base: string): number | null {
  return rowOf(file, name, base)?.[2] ?? null;
}

/** A price as text: round first, then choose the form by the rounded value. */
export function priceText(value: number): string {
  if (value >= 9.95) return String(Math.round(value));
  if (value >= 0.995) {
    const one = Math.round(value * 10) / 10;
    return one >= 10 ? "10" : String(one);
  }
  const two = Math.round(value * 100) / 100;
  if (two === 0) return "under 0.01";
  if (two >= 1) return "1";
  return two.toFixed(2);
}

const HOUR_MS = 3_600_000;

/** "less than an hour old", "1 hour old", "N hours old", "1 day old", "N days old". A time in the future counts as new. */
export function ageText(dataTime: string, now: number): string {
  const then = Date.parse(dataTime);
  const hours = Number.isFinite(then) ? Math.floor((now - then) / HOUR_MS) : 0;
  if (hours < 1) return "less than an hour old";
  if (hours < 24) return hours === 1 ? "1 hour old" : `${hours} hours old`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day old" : `${days} days old`;
}

/** True from 24 hours on. */
export function isOld(dataTime: string, now: number): boolean {
  const then = Date.parse(dataTime);
  return Number.isFinite(then) && now - then >= 24 * HOUR_MS;
}

/** The sentence under the list: file known, or null for "the file could not be loaded". */
export function pricesNote(file: PricesFile | null, now: number): string {
  if (file === null) return "No prices: the price list could not be loaded.";
  if (file.items.length === 0)
    return `poe.ninja lists no prices for the ${file.league.name} league yet. The trade site shows what is offered now.`;
  const age = ageText(file.dataTime, now);
  const tail = "The trade site shows what is offered now.";
  return isOld(file.dataTime, now)
    ? `Prices from poe.ninja for the ${file.league.name} league, ${age}, so they may be out of date. ${tail}`
    : `Prices from poe.ninja for the ${file.league.name} league, ${age}. ${tail}`;
}

/** The line of one row: "About 12 <currency> on poe.ninja", "Under 0.01 <currency> on poe.ninja", or "No price on poe.ninja". */
export function priceLine(file: PricesFile, name: string, base: string): string {
  const row = rowOf(file, name, base);
  if (row === null) return "No price on poe.ninja";
  const text = priceText(row[2]);
  const tail = `${row[3]} on poe.ninja`;
  return text === "under 0.01" ? `Under 0.01 ${tail}` : `About ${text} ${tail}`;
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/**
 * The address of the trade site's search for one unique item, built like Path of Building 2's: the query as JSON, gzip, Base64 with
 * "-" and "_" for "+" and "/" ("=" stays). The link is only opened, never fetched.
 */
export async function tradeUrl(league: string, name: string, base: string): Promise<string> {
  const query = {
    status: { option: "available" },
    stats: [{ type: "and", filters: [] }],
    name,
    ...(base === "" ? {} : { type: base }),
  };
  const zip = new CompressionStream("gzip");
  const writer = zip.writable.getWriter();
  writer.write(new TextEncoder().encode(JSON.stringify(query))).catch(() => {});
  writer.close().catch(() => {});
  const bytes = await collect(zip.readable);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const packed = btoa(text).replace(/\+/g, "-").replace(/\//g, "_");
  return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${packed}`;
}
