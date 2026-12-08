import assert from "node:assert/strict";
import { test } from "node:test";
import { BASE, chooseLeague, chooseUnit, currencyOf, fetchPrices, MIN_LISTINGS, pickItems, probe, TYPES, unitsOf, USER_AGENT } from "./prices.mjs";

// every league, item and currency here is invented
const line = (name, base, price, listingCount, corrupted = false) => ({
  name,
  baseType: base,
  primaryValue: price,
  listingCount,
  corrupted,
});
const core = (name = "Test Orb", rates = {}) => ({
  primary: "test-orb",
  items: [{ id: "test-orb", name }, { id: "other", name: "Other" }, { id: "small", name: "Small Coin" }, { id: "tiny", name: "Tiny Coin" }],
  rates,
});
const overview = (lines, c = core()) => ({ core: c, lines });

/** A fake fetch: `plan` maps a type (or "leagues") to a response; every call is recorded. */
function fake(plan) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const key = url.endsWith("/leagues") ? "leagues" : new URL(url).searchParams.get("type");
    const r = plan[key];
    return {
      status: r.status,
      headers: { get: (n) => r.headers?.[n] ?? null },
      json: async () => r.body,
    };
  };
  return { fetch, calls };
}
const ok = (body, headers = {}) => ({ status: 200, body, headers });
const leaguesOk = ok([
  { id: "first-id", name: "First league" },
  { id: "second-id", name: "Second league" },
]);
const plain = {
  leagues: leaguesOk,
  UniqueWeapons: ok(overview([line("Testblade", "Invented Sword", 12, 9)]), { etag: "w1" }),
  UniqueArmours: ok(overview([line("Testcrown", "Invented Crown", 3, 7)]), { etag: "a1" }),
  UniqueAccessories: ok(overview([line("Testring", "Invented Ring", 0.5, 6)]), { etag: "c1" }),
};
const fixedNow = () => new Date("2026-12-11T12:00:00.000Z");

test("the league is the first entry, and there are four requests with the user agent", async () => {
  const { fetch, calls } = fake(plain);
  const answer = await fetchPrices({ fetch, now: fixedNow });
  assert.equal(answer.result, "changed");
  assert.equal(answer.file.league.id, "first-id");
  assert.equal(answer.file.league.name, "First league");
  assert.deepEqual(answer.file.currencies, [{ id: "test-orb", name: "Test Orb" }]);
  assert.equal(answer.file.format, 2);
  assert.ok(answer.file.items.every((r) => r.length === 4 && r[3] === 0));
  assert.equal(answer.file.dataTime, "2026-12-11T12:00:00Z");
  assert.equal(calls.length, 4);
  assert.ok(calls.every((c) => c.headers["user-agent"] === USER_AGENT));
  assert.ok(calls[0].url.startsWith(BASE));
  assert.deepEqual(answer.file.items.map((i) => i[0]), ["Testblade", "Testcrown", "Testring"]);
  assert.deepEqual(Object.keys(answer.file.sources), TYPES);
});

test("a run in which every row is filtered out fails and writes no file", async () => {
  const thin = (lines) => ok(overview(lines), { etag: "t" });
  const plan = {
    leagues: leaguesOk,
    UniqueWeapons: thin([line("Testblade", "Invented Sword", 12, MIN_LISTINGS - 1)]),
    UniqueArmours: thin([line("Testcrown", "Invented Crown", 3, 1)]),
    UniqueAccessories: thin([]),
  };
  const { fetch } = fake(plan);
  const answer = await fetchPrices({ fetch, now: fixedNow });
  assert.equal(answer.result, "failed");
  assert.equal(answer.file, undefined);
});

test("the user agent names no email and no person", () => {
  assert.equal(
    USER_AGENT,
    "poe2-ai-build-planner (+https://github.com/tony-stark-eth/poe2-ai-build-planner)",
  );
});

test("the data time is the newest Last-Modified", async () => {
  const plan = {
    ...plain,
    UniqueWeapons: ok(plain.UniqueWeapons.body, { "last-modified": "Fri, 11 Dec 2026 10:00:00 GMT" }),
    UniqueArmours: ok(plain.UniqueArmours.body, { "last-modified": "Fri, 11 Dec 2026 11:00:00 GMT" }),
  };
  const answer = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
  assert.equal(answer.file.dataTime, "2026-12-11T11:00:00Z");
});

test("If-None-Match comes from the previous file, and three 304 mean unchanged", async () => {
  const first = await fetchPrices({ fetch: fake(plain).fetch, now: fixedNow });
  const notModified = { status: 304, headers: {}, body: null };
  const { fetch, calls } = fake({
    leagues: leaguesOk,
    UniqueWeapons: notModified,
    UniqueArmours: notModified,
    UniqueAccessories: notModified,
  });
  const answer = await fetchPrices({ fetch, previous: first.file });
  assert.equal(answer.result, "unchanged");
  assert.deepEqual(calls.slice(1).map((c) => c.headers["if-none-match"]), ["w1", "a1", "c1"]);
});

test("one overview changed: the others come from the previous file", async () => {
  const first = await fetchPrices({ fetch: fake(plain).fetch, now: fixedNow });
  const notModified = { status: 304, headers: {}, body: null };
  const { fetch } = fake({
    ...plain,
    UniqueWeapons: ok(overview([line("Testblade", "Invented Sword", 20, 9), line("Newblade", "Invented Axe", 2, 8)]), {
      etag: "w2",
    }),
    UniqueArmours: notModified,
    UniqueAccessories: notModified,
  });
  const answer = await fetchPrices({ fetch, previous: first.file, now: fixedNow });
  assert.equal(answer.result, "changed");
  assert.deepEqual(answer.file.items.map((i) => i[0]), ["Newblade", "Testblade", "Testcrown", "Testring"]);
  assert.equal(answer.file.sources.UniqueWeapons.etag, "w2");
  assert.equal(answer.file.sources.UniqueArmours.etag, "a1");
});

test("a new league ignores the old validators", async () => {
  const first = await fetchPrices({ fetch: fake(plain).fetch, now: fixedNow });
  const previous = { ...first.file, league: { id: "old-id", name: "Old league" } };
  const { fetch, calls } = fake(plain);
  const answer = await fetchPrices({ fetch, previous, now: fixedNow });
  assert.equal(answer.result, "changed");
  assert.ok(calls.slice(1).every((c) => c.headers["if-none-match"] === undefined));
});

test("corrupted rows drop out", () => {
  assert.deepEqual(pickItems([line("Testblade", "Invented Sword", 5, 50, true)]), []);
});

test("the most listings win, a tie goes to the smaller price", () => {
  assert.deepEqual(
    pickItems([
      line("Testblade", "Invented Sword", 5, 10),
      line("Testblade", "Invented Sword", 99, 30),
      line("Twin", "Invented Ring", 8, 12),
      line("Twin", "Invented Ring", 6, 12),
    ]),
    [
      ["Testblade", "Invented Sword", 99],
      ["Twin", "Invented Ring", 6],
    ],
  );
});

test("fewer than MIN_LISTINGS drops out", () => {
  assert.deepEqual(pickItems([line("Rare", "Invented Sword", 5, MIN_LISTINGS - 1)]), []);
  assert.equal(pickItems([line("Rare", "Invented Sword", 5, MIN_LISTINGS)]).length, 1);
});

test("an answer without a currency gives no result", async () => {
  const plan = { ...plain, UniqueWeapons: ok({ core: { primary: "gone", items: [] }, lines: [line("Testblade", "Invented Sword", 12, 9)] }) };
  const { fetch, calls } = fake(plan);
  const answer = await fetchPrices({ fetch });
  assert.equal(answer.result, "failed");
  assert.equal(calls.length, 2);
  assert.equal(currencyOf({ lines: [] }), null);
  assert.ok((await fetchPrices({ fetch: fake(plan).fetch })).error.includes("currency"));
});

for (const status of [403, 429, 500]) {
  test(`HTTP ${status} on an overview ends the run with no second request`, async () => {
    const { fetch, calls } = fake({ ...plain, UniqueArmours: { status, headers: {}, body: null } });
    const answer = await fetchPrices({ fetch });
    assert.equal(answer.result, "failed");
    assert.equal(calls.length, 3);
  });
  test(`HTTP ${status} on the league list ends the run after one request`, async () => {
    const { fetch, calls } = fake({ ...plain, leagues: { status, headers: {}, body: null } });
    const answer = await fetchPrices({ fetch });
    assert.equal(answer.result, "failed");
    assert.equal(calls.length, 1);
  });
}

test("the probe prints shapes and no item name", async () => {
  const lines = await probe({ fetch: fake(plain).fetch });
  const text = lines.join("\n");
  assert.ok(text.includes("core.primary present"));
  assert.ok(!text.includes("Testblade"));
});

const units = (rates, items) =>
  unitsOf({ core: { primary: "p", items: items ?? [{ id: "p", name: "P" }, { id: "a", name: "Coin A" }, { id: "b", name: "Coin B" }, { id: "c", name: "Coin C" }], rates }, lines: [] });

test("unit choice: exactly 1 stays in the primary", () => {
  assert.deepEqual(chooseUnit(1, units({ a: 13, b: 400 })), { unit: { id: "p", name: "P" }, price: 1 });
  assert.equal(chooseUnit(12.34567, units({ a: 13 })).price, 12.35);
});

test("unit choice: the smallest rate that reaches 1", () => {
  assert.deepEqual(chooseUnit(0.5, units({ a: 13, b: 400 })), { unit: { id: "a", name: "Coin A" }, price: 6.5 });
  assert.deepEqual(chooseUnit(0.05, units({ b: 400, a: 13 })), { unit: { id: "b", name: "Coin B" }, price: 20 });
  assert.equal(chooseUnit(1 / 13, units({ a: 13, b: 400 })).unit.id, "a");
});

test("unit choice: nothing reaches 1, the largest rate", () => {
  assert.deepEqual(chooseUnit(0.001, units({ a: 13, b: 400 })), { unit: { id: "b", name: "Coin B" }, price: 0.4 });
});

test("unit choice: a rate without a name in core.items is skipped, and so is the primary and a bad rate", () => {
  const u = units({ a: 13, ghost: 9000, p: 1, b: -3, c: "x" });
  assert.deepEqual(u.others.map((o) => o.id), ["a"]);
  assert.equal(chooseUnit(0.001, u).unit.id, "a");
  assert.equal(chooseUnit(0.001, units({})).unit.id, "p");
});

test("the price has four significant digits", () => {
  assert.equal(chooseUnit(0.123456, units({ a: 13 })).price, 1.605);
});

test("the file lists only the units in use, the primary first, and every row points at its unit", async () => {
  const rates = { small: 13, tiny: 400 };
  const plan = {
    ...plain,
    UniqueWeapons: ok(overview([line("Testblade", "Invented Sword", 0.5, 9)], core("Test Orb", rates))),
    UniqueArmours: ok(overview([line("Testcrown", "Invented Crown", 0.001, 7)], core("Test Orb", rates))),
    UniqueAccessories: ok(overview([line("Testring", "Invented Ring", 3, 6)], core("Test Orb", rates))),
  };
  const { file } = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
  assert.deepEqual(file.currencies.map((c) => c.name), ["Test Orb", "Small Coin", "Tiny Coin"]);
  assert.deepEqual(file.items, [
    ["Testblade", "Invented Sword", 6.5, 1],
    ["Testcrown", "Invented Crown", 0.4, 2],
    ["Testring", "Invented Ring", 3, 0],
  ]);
});

test("each overview uses its own rates", async () => {
  const plan = {
    ...plain,
    UniqueWeapons: ok(overview([line("Testblade", "Invented Sword", 0.5, 9)], core("Test Orb", { small: 10 }))),
    UniqueArmours: ok(overview([line("Testcrown", "Invented Crown", 0.5, 7)], core("Test Orb", { small: 20 }))),
  };
  const { file } = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
  assert.deepEqual(file.items.filter((r) => r[3] === 1).map((r) => r[2]), [5, 10]);
});

test("a mixed 304 and 200 run keeps the units of the kept rows", async () => {
  const rates = { small: 13, tiny: 400 };
  const first = await fetchPrices({
    fetch: fake({
      ...plain,
      UniqueArmours: ok(overview([line("Testcrown", "Invented Crown", 0.001, 7)], core("Test Orb", rates)), { etag: "a1" }),
    }).fetch,
    now: fixedNow,
  });
  const notModified = { status: 304, headers: {}, body: null };
  const { file } = (
    await fetchPrices({
      fetch: fake({
        leagues: leaguesOk,
        UniqueWeapons: ok(overview([line("Testblade", "Invented Sword", 0.5, 9)], core("Test Orb", { small: 13 })), { etag: "w2" }),
        UniqueArmours: notModified,
        UniqueAccessories: notModified,
      }).fetch,
      previous: first.file,
      now: fixedNow,
    })
  );
  assert.deepEqual(file.currencies.map((c) => c.name), ["Test Orb", "Small Coin", "Tiny Coin"]);
  const named = Object.fromEntries(file.items.map((r) => [r[0], [r[2], file.currencies[r[3]].name]]));
  assert.deepEqual(named, {
    Testblade: [6.5, "Small Coin"],
    Testcrown: [0.4, "Tiny Coin"],
    Testring: [0.5, "Test Orb"],
  });
});

test("a previous file of the old shape cannot serve a 304: no validators are sent, and a 304 fails the run", async () => {
  const first = await fetchPrices({ fetch: fake(plain).fetch, now: fixedNow });
  const old = {
    format: 1,
    league: first.file.league,
    currency: { id: "test-orb", name: "Test Orb" },
    sources: first.file.sources,
    items: first.file.items.map((r) => r.slice(0, 3)),
  };
  const notModified = { status: 304, headers: {}, body: null };
  const { fetch, calls } = fake({ leagues: leaguesOk, UniqueWeapons: notModified, UniqueArmours: notModified, UniqueAccessories: notModified });
  const answer = await fetchPrices({ fetch, previous: old, now: fixedNow });
  assert.equal(answer.result, "failed");
  assert.equal(calls[1].headers["if-none-match"], undefined);
});

test("the league: named one, else the first that is no side league", () => {
  const list = [
    { id: "hc-id", name: "Hardcore Test" },
    { id: "ssf-id", name: "SSF Test" },
    { id: "main-id", name: "Main Test" },
    { id: "other-id", name: "Other" },
  ];
  assert.deepEqual(chooseLeague(list), { id: "main-id", name: "Main Test" });
  assert.deepEqual(chooseLeague(list, "OTHER"), { id: "other-id", name: "Other" });
  assert.deepEqual(chooseLeague(list, "hc-id"), { id: "hc-id", name: "Hardcore Test" });
  assert.equal(chooseLeague(list, "nope"), null);
  assert.deepEqual(chooseLeague([list[0], list[1]]), { id: "hc-id", name: "Hardcore Test" });
  assert.equal(chooseLeague([]), null);
  assert.equal(chooseLeague(null), null);
});

test("a league that is asked for and missing ends the run after one request", async () => {
  const { fetch, calls } = fake(plain);
  const answer = await fetchPrices({ fetch, leagueWanted: "nope" });
  assert.equal(answer.result, "failed");
  assert.equal(calls.length, 1);
  const good = await fetchPrices({ fetch: fake(plain).fetch, leagueWanted: "second-id", now: fixedNow });
  assert.equal(good.file.league.id, "second-id");
});

const emptyOk = (headers = {}) => ok({ lines: [] }, headers);

test("every overview empty, with or without core: a file with the league and no rows", async () => {
  const plan = {
    leagues: leaguesOk,
    UniqueWeapons: ok({ core: { primary: "test-orb", items: [], rates: {} }, lines: [] }, { etag: "w1", "last-modified": "Fri, 11 Dec 2026 10:00:00 GMT" }),
    UniqueArmours: emptyOk({ etag: "a1" }),
    UniqueAccessories: ok({ lines: [] }, { etag: "c1" }),
  };
  const { fetch, calls } = fake(plan);
  const answer = await fetchPrices({ fetch, now: fixedNow });
  assert.equal(answer.result, "changed");
  assert.equal(calls.length, 4);
  assert.equal(answer.file.league.name, "First league");
  assert.deepEqual(answer.file.currencies, []);
  assert.deepEqual(answer.file.items, []);
  assert.equal(answer.file.dataTime, "2026-12-11T10:00:00Z");
  assert.deepEqual(answer.file.sources.UniqueArmours, { etag: "a1", lastModified: "", count: 0 });
});

test("empty and full overviews mixed: the full ones give the rows and the currency", async () => {
  const plan = { ...plain, UniqueArmours: emptyOk({ etag: "a1" }) };
  const answer = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
  assert.equal(answer.result, "changed");
  assert.deepEqual(answer.file.items.map((i) => i[0]), ["Testblade", "Testring"]);
  assert.deepEqual(answer.file.currencies, [{ id: "test-orb", name: "Test Orb" }]);
  assert.equal(answer.file.sources.UniqueArmours.count, 0);
});

test("lines without a currency still fail", async () => {
  const plan = { ...plain, UniqueArmours: ok({ lines: [line("Testcrown", "Invented Crown", 3, 7)] }) };
  const answer = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
  assert.equal(answer.result, "failed");
  assert.match(answer.error, /currency/);
});

test("two different currencies still fail", async () => {
  const other = { ...core(), primary: "other" };
  const plan = { ...plain, UniqueArmours: ok(overview([line("Testcrown", "Invented Crown", 3, 7)], other)) };
  const answer = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
  assert.equal(answer.result, "failed");
});

test("three 304 on empty slices mean unchanged", async () => {
  const plan = { leagues: leaguesOk, UniqueWeapons: emptyOk({ etag: "w1" }), UniqueArmours: emptyOk({ etag: "a1" }), UniqueAccessories: emptyOk({ etag: "c1" }) };
  const first = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
  const notModified = { status: 304, headers: {}, body: null };
  const { fetch, calls } = fake({ leagues: leaguesOk, UniqueWeapons: notModified, UniqueArmours: notModified, UniqueAccessories: notModified });
  const answer = await fetchPrices({ fetch, previous: first.file });
  assert.equal(answer.result, "unchanged");
  assert.deepEqual(calls.slice(1).map((c) => c.headers["if-none-match"]), ["w1", "a1", "c1"]);
});

test("an answer with no lines field fails, with or without core", async () => {
  for (const body of [{}, { core: core() }, { lines: null }, { core: core(), lines: "none" }]) {
    const plan = { ...plain, UniqueArmours: ok(body) };
    const answer = await fetchPrices({ fetch: fake(plan).fetch, now: fixedNow });
    assert.equal(answer.result, "failed");
  }
  const answer = await fetchPrices({ fetch: fake({ ...plain, UniqueArmours: ok({ core: core() }) }).fetch });
  assert.match(answer.error, /no lines in the answer/);
});
