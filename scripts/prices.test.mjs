import assert from "node:assert/strict";
import { test } from "node:test";
import { BASE, currencyOf, fetchPrices, MIN_LISTINGS, pickItems, probe, TYPES, USER_AGENT } from "./prices.mjs";

// every league, item and currency here is invented
const line = (name, base, price, listingCount, corrupted = false) => ({
  name,
  baseType: base,
  primaryValue: price,
  listingCount,
  corrupted,
});
const core = (name = "Test Orb") => ({ primary: "test-orb", items: [{ id: "test-orb", name }, { id: "other", name: "Other" }] });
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
  assert.equal(answer.file.currency.name, "Test Orb");
  assert.equal(answer.file.dataTime, "2026-12-11T12:00:00Z");
  assert.equal(calls.length, 4);
  assert.ok(calls.every((c) => c.headers["user-agent"] === USER_AGENT));
  assert.ok(calls[0].url.startsWith(BASE));
  assert.deepEqual(answer.file.items.map((i) => i[0]), ["Testblade", "Testcrown", "Testring"]);
  assert.deepEqual(Object.keys(answer.file.sources), TYPES);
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
  const plan = { ...plain, UniqueWeapons: ok({ core: { primary: "gone", items: [] }, lines: [] }) };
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
