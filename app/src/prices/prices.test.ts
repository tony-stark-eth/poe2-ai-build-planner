import { describe, expect, it } from "vitest";
import {
  ageText,
  type PricesFile,
  priceLine,
  priceOf,
  pricesNote,
  priceText,
  readPrices,
  tradeUrl,
} from "./prices";

// every name here is invented
const good = {
  format: 2,
  source: "poe.ninja",
  league: { id: "test-league", name: "Test league" },
  currencies: [
    { id: "test-orb", name: "Test Orb" },
    { id: "small-coin", name: "Small Coin" },
  ],
  dataTime: "2026-12-11T12:00:00Z",
  items: [
    ["Testblade", "Invented Sword", 12.5, 0],
    ["Twin Name", "Invented Crown", 1, 0],
    ["Twin Name", "Invented Boots", 2, 1],
    ["Lone Name", "Invented Ring", 0.35, 1],
  ],
};
const file = readPrices(good) as PricesFile;
const noon = Date.parse("2026-12-11T12:00:00Z");
const HOUR = 3_600_000;

describe("readPrices, a league without listings", () => {
  it("accepts no currencies when there are no items", () => {
    const empty = readPrices({ ...good, currencies: [], items: [] });
    expect(empty?.items).toEqual([]);
    expect(empty?.league.id).toBe("test-league");
  });
  it("still refuses no currencies with items", () => {
    expect(readPrices({ ...good, currencies: [] })).toBeNull();
  });
});

describe("readPrices", () => {
  it("reads a sound file", () => {
    expect(file.league.name).toBe("Test league");
    expect(file.items[2]?.[3]).toBe("Small Coin");
    expect(file.items).toHaveLength(4);
  });
  it.each([
    ["format", { ...good, format: 3 }],
    [
      "old shape",
      {
        format: 1,
        league: good.league,
        currency: { id: "x", name: "Test Orb" },
        dataTime: good.dataTime,
        items: [["A", "B", 3]],
      },
    ],
    ["old format with the new rows", { ...good, format: 1 }],
    ["unit index out of range", { ...good, items: [["A", "B", 3, 2]] }],
    ["unit index not a number", { ...good, items: [["A", "B", 3, "0"]] }],
    ["unit index negative", { ...good, items: [["A", "B", 3, -1]] }],
    ["currency without name", { ...good, currencies: [{ id: "x" }] }],
    ["empty currencies", { ...good, currencies: [] }],
    ["no league", { ...good, league: undefined }],
    ["league without name", { ...good, league: { id: "x" } }],
    ["no currencies", { ...good, currencies: undefined }],
    ["bad time", { ...good, dataTime: "yesterday" }],
    ["items not an array", { ...good, items: {} }],
    ["value zero", { ...good, items: [["A", "B", 0, 0]] }],
    ["value negative", { ...good, items: [["A", "B", -1, 0]] }],
    ["value not finite", { ...good, items: [["A", "B", Number.POSITIVE_INFINITY, 0]] }],
    ["value text", { ...good, items: [["A", "B", "3", 0]] }],
    ["row too short", { ...good, items: [["A", 3]] }],
    ["not an object", null],
    ["a list", []],
  ])("refuses %s", (_label, value) => {
    expect(readPrices(value)).toBeNull();
  });
});

describe("priceOf", () => {
  it("finds name and base", () => {
    expect(priceOf(file, "Twin Name", "Invented Boots")).toBe(2);
  });
  it("takes the name alone when exactly one entry has it", () => {
    expect(priceOf(file, "Lone Name", "Another Base")).toBe(0.35);
  });
  it("gives no price when two entries share the name and the base does not match", () => {
    expect(priceOf(file, "Twin Name", "Invented Belt")).toBeNull();
  });
  it("gives no price for an unknown name", () => {
    expect(priceOf(file, "Nothing", "Invented Sword")).toBeNull();
  });
});

describe("priceText", () => {
  it.each([
    [0.004, "under 0.01"],
    [0.35, "0.35"],
    [1, "1"],
    [3.45, "3.5"],
    [3.5, "3.5"],
    [4, "4"],
    [9.96, "10"],
    [10, "10"],
    [12.4, "12"],
    [1250, "1250"],
  ])("%s becomes %s", (value, text) => {
    expect(priceText(value)).toBe(text);
  });
});

describe("ageText", () => {
  it.each([
    [noon + 59 * 60_000, "less than an hour old"],
    [noon + HOUR, "1 hour old"],
    [noon + 23 * HOUR, "23 hours old"],
    [noon + 24 * HOUR, "1 day old"],
    [noon + 72 * HOUR, "3 days old"],
  ])("at %s", (now, text) => {
    expect(ageText(good.dataTime, now)).toBe(text);
  });
  it("counts a time in the future as new", () => {
    expect(ageText(good.dataTime, noon - 9 * HOUR)).toBe("less than an hour old");
  });
});

describe("sentences", () => {
  it("a fresh note", () => {
    expect(pricesNote(file, noon + 3 * HOUR)).toBe(
      "Prices from poe.ninja for the Test league league, 3 hours old. The trade site shows what is offered now.",
    );
  });
  it("an old note", () => {
    expect(pricesNote(file, noon + 48 * HOUR)).toBe(
      "Prices from poe.ninja for the Test league league, 2 days old, so they may be out of date. The trade site shows what is offered now.",
    );
  });
  it("a league without listings", () => {
    const empty = readPrices({ ...good, currencies: [], items: [] }) as PricesFile;
    expect(pricesNote(empty, noon + 500 * HOUR)).toBe(
      "poe.ninja lists no prices for the Test league league yet. The trade site shows what is offered now.",
    );
    expect(priceLine(empty, "Testblade", "Invented Sword")).toBe("No price on poe.ninja");
    expect(priceOf(empty, "Testblade", "Invented Sword")).toBeNull();
  });
  it("no file", () => {
    expect(pricesNote(null, noon)).toBe("No prices: the price list could not be loaded.");
  });
  it("the line of a row", () => {
    expect(priceLine(file, "Testblade", "Invented Sword")).toBe("About 13 Test Orb on poe.ninja");
    expect(priceLine(file, "Twin Name", "Invented Boots")).toBe("About 2 Small Coin on poe.ninja");
    expect(priceLine(file, "Lone Name", "Another Base")).toBe("About 0.35 Small Coin on poe.ninja");
    expect(priceLine(file, "Nothing", "Invented Sword")).toBe("No price on poe.ninja");
  });
  it("the line of a row that rounds to zero", () => {
    const cheap: PricesFile = { ...file, items: [["Testblade", "Invented Sword", 0.004, "Small Coin"]] };
    expect(priceLine(cheap, "Testblade", "Invented Sword")).toBe("Under 0.01 Small Coin on poe.ninja");
  });
});

async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new DecompressionStream("gzip");
  const writer = stream.writable.getWriter();
  writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
  writer.close().catch(() => {});
  return new Response(stream.readable).text();
}

describe("tradeUrl", () => {
  it("packs the query like Path of Building 2", async () => {
    const url = await tradeUrl("Test league", "Testblade", "Invented Sword");
    const prefix = "https://www.pathofexile.com/trade2/search/poe2/Test%20league/";
    expect(url.startsWith(prefix)).toBe(true);
    const packed = url.slice(prefix.length);
    expect(packed).toMatch(/^[A-Za-z0-9_=-]+$/);
    const raw = atob(packed.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    expect(JSON.parse(await gunzip(bytes))).toEqual({
      status: { option: "available" },
      stats: [{ type: "and", filters: [] }],
      name: "Testblade",
      type: "Invented Sword",
    });
  });
});
