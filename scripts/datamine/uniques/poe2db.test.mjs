// node --test scripts/datamine/uniques/*.test.mjs  (every name, id, page and text here is invented)
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { guessMods, nameKeys } from "./guess.mjs";
import { modLines, parseUniqueOverview } from "./poe2db.mjs";
import { Stopped, USER_AGENT, cacheName, checkPath, createReader, stopReason } from "./poe2db-fetch.mjs";

const fakeFetch = (responses, seen) => async (url, init) => {
  seen.push({ url, ua: init.headers["User-Agent"] });
  const r = responses.shift();
  return { status: r.status, headers: new Map(Object.entries(r.headers ?? {})), text: async () => r.body ?? "" };
};
const clock = () => {
  let t = 1_000_000;
  const waits = [];
  return { now: () => t, wait: async (ms) => {
    waits.push(ms);
    t += ms;
  }, waits, step: (ms) => {
    t += ms;
  } };
};

test("robots.txt: the two disallowed paths are refused before any request", () => {
  assert.throws(() => checkPath("/us/marked"), /robots/);
  assert.throws(() => checkPath("/xx/markdown_history?x=1"), /robots/);
  assert.throws(() => checkPath("https://elsewhere.test/us/Foo"), /not a path/);
  assert.equal(checkPath("/us/Fake_Item"), "/us/Fake_Item");
});

test("reader: project User-Agent, a cache, two seconds between requests", async () => {
  const dir = mkdtempSync(join(tmpdir(), "poe2db-test-"));
  const seen = [];
  const c = clock();
  const r = createReader({
    cacheDir: dir,
    fetchImpl: fakeFetch([{ status: 200, body: "<p>a</p>" }, { status: 200, body: "<p>b</p>" }], seen),
    now: c.now,
    wait: c.wait,
  });
  assert.equal((await r.fetchPage("/us/Fake_A")).body, "<p>a</p>");
  c.step(500);
  assert.equal((await r.fetchPage("/us/Fake_B")).body, "<p>b</p>");
  assert.deepEqual(c.waits, [1500]);
  const again = await r.fetchPage("/us/Fake_A");
  assert.equal(again.cached, true);
  assert.equal(seen.length, 2, "a cached page is never fetched again");
  assert.equal(seen[0].ua, USER_AGENT);
  assert.ok(!/@/.test(USER_AGENT), "no contact data in the User-Agent");
  assert.ok(existsSync(join(dir, cacheName("/us/Fake_A"))));
});

test("reader: a 404 is kept and not asked again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "poe2db-test-"));
  const seen = [];
  const c = clock();
  const r = createReader({ cacheDir: dir, fetchImpl: fakeFetch([{ status: 404 }], seen), now: c.now, wait: c.wait });
  assert.equal((await r.fetchPage("/us/Fake_Gone")).status, 404);
  assert.equal((await r.fetchPage("/us/Fake_Gone")).status, 404);
  assert.equal(seen.length, 1);
});

for (const [label, response] of [
  ["403", { status: 403 }],
  ["429", { status: 429 }],
  ["a server error", { status: 502 }],
  ["a Cloudflare challenge header", { status: 200, headers: { "cf-mitigated": "challenge" }, body: "x" }],
  ["a challenge page", { status: 200, body: "<title>Just a moment...</title>" }],
]) {
  test(`reader: ${label} stops at once and for every later request`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "poe2db-test-"));
    const seen = [];
    const c = clock();
    const r = createReader({ cacheDir: dir, fetchImpl: fakeFetch([response, { status: 200, body: "ok" }], seen), now: c.now, wait: c.wait });
    await assert.rejects(r.fetchPage("/us/Fake_A"), Stopped);
    assert.ok(existsSync(join(dir, "STOPPED")));
    assert.ok(!existsSync(join(dir, cacheName("/us/Fake_A"))), "a blocked page is not cached");
    // A new reader (a later run) refuses too, without a request.
    const later = createReader({ cacheDir: dir, fetchImpl: fakeFetch([{ status: 200, body: "ok" }], seen), now: c.now, wait: c.wait });
    await assert.rejects(later.fetchPage("/us/Fake_B"), Stopped);
    assert.equal(seen.length, 1, "no retry");
  });
}

test("stop reasons: plain pages pass", () => {
  assert.equal(stopReason(200, new Map(), "<p>fine</p>"), null);
  assert.equal(stopReason(301, new Map(), ""), null);
  assert.match(stopReason(503, new Map(), ""), /503/);
});

test("mod lines: ranges as value(range), signs, a range across zero, line breaks, entities", () => {
  const range = (a, b) => `<span class='mod-value'>(${a}<span class="ndash">—</span>${b})</span>`;
  assert.deepEqual(modLines(`+${range(10, 20)} to <span class="KeywordPopups">Glow</span>`), ["+10(10-20) to Glow"]);
  assert.deepEqual(modLines(`${range(-12, -6)}% to Fake Thing`), ["-12(-12--6)% to Fake Thing"]);
  assert.deepEqual(modLines(`${range(-30, 30)}% reduced Fake Rate`), ["30(-30-30)% reduced Fake Rate"]);
  assert.deepEqual(modLines("First part<br/>second &#39;part&#39; &amp; more"), ["First part", "second 'part' & more"]);
});

const overview = [
  '<div id="FakeWeapons" class="tab-pane fade show active"><div class="row">',
  '<div class="col"><div class="d-flex"><div class="flex-grow-1 ms-2"><div><a class="UniqueItem" href="/us/Test_Crown"><span class="uniqueName">Test&#39;s Crown</span> <span class="uniqueTypeLine">Test Base</span></a></div><div>Helmets</div>',
  '<div class="requirements">Requires:  <span class="colourDefault">Level 40</span></div>',
  '<div class="implicitMod">+<span class=\'mod-value\'>(5<span class="ndash">—</span>8)</span> to Glow</div><div class="separator"></div>',
  '<div class="implicitMod"><img class="grantsSkill"/> Grants Skill: Level 20 <a href="/us/Fake_Skill">Fake Skill</a></div>',
  '<div class="explicitMod"><span class=\'mod-value\'>(15<span class="ndash">—</span>30)</span>% more Shine</div>',
  '<div class="explicitMod">fake internal stat [1]</div><div class="corrupted">Corrupted</div></div></div></div>',
  '</div></div><div id="FakeAnnounced" class="tab-pane fade"><div class="row">',
  '<div class="col"><div class="d-flex"><div class="flex-grow-1 ms-2"><div class="UniqueItem"><a class="UniqueItem" href="Fake_Next" data-hover="?t=deferred&n=Fake">Fake Next</a> <span class="uniqueTypeLine">Next Base</span></div><div><div class="property">Belts</div>',
  '<div class="explicitMod">+50 to Glow</div></div></div></div>',
].join("");

test("overview: items, sections, requirements, implicits, granted skills, raw lines and announced items", () => {
  const items = parseUniqueOverview(overview);
  assert.equal(items.length, 2);
  const [a, b] = items;
  assert.equal(a.name, "Test's Crown");
  assert.equal(a.base, "Test Base");
  assert.equal(a.itemClass, "Helmets");
  assert.equal(a.section, "FakeWeapons");
  assert.equal(a.source, "data");
  assert.equal(a.reqLevel, 40);
  assert.deepEqual(a.implicits, ["+5(5-8) to Glow"]);
  assert.deepEqual(a.granted, ["Grants Skill: Level 20 Fake Skill"]);
  assert.deepEqual(a.lines, ["15(15-30)% more Shine", "fake internal stat [1]"]);
  assert.deepEqual(a.raw, ["fake internal stat [1]"]);
  assert.equal(a.corrupted, true);
  assert.equal(b.source, "announcement");
  assert.equal(b.section, "FakeAnnounced");
  assert.equal(b.itemClass, "Belts");
});

test("name keys: the whole name compacted, with and without the possessive", () => {
  assert.deepEqual(nameKeys("Test's Crown").sort(), ["TestCrown", "TestsCrown"]);
  assert.ok(nameKeys("Eyes of the Fakefather").includes("EyesFakefather"));
  assert.deepEqual(nameKeys("Nothing at All").includes("Nothing"), false);
});

test("guess: the whole name places a mod, a single word of the name does not, other forms are left out", () => {
  const fresh = [{ name: "Test's Crown" }, { name: "Against Fakes" }];
  const mods = [
    { id: "UniqueTestCrownGlow1", row: 10, type: "Glow", families: [], special: true },
    { id: "UniqueFakeShine1", row: 11, type: "TestsCrownShine", families: [], special: true },
    { id: "UniqueDamageAgainstFoes1", row: 30, type: "Damage", families: [], special: true },
    { id: "TestCrownVerisiumImplicitGlow1", row: 12, type: "Glow", families: [], special: true },
    { id: "UniqueLonely1", row: 14, type: "Lonely", families: [], special: true },
    { id: "UniqueFar1", row: 99, type: "Far", families: [], special: true },
  ];
  const { byItem, unplaced } = guessMods({ fresh, oldNames: ["Old Thing"], mods });
  const got = byItem.get("Test's Crown").map((m) => [m.id, m.tier]);
  assert.deepEqual(got, [
    ["UniqueTestCrownGlow1", "name"],
    ["UniqueFakeShine1", "name"],
    ["UniqueLonely1", "guessed"],
  ]);
  assert.deepEqual(byItem.get("Against Fakes"), []);
  assert.deepEqual(unplaced.sort(), ["UniqueDamageAgainstFoes1", "UniqueFar1"]);
});

test("guess: a name an older item has already is no hint", () => {
  const { byItem } = guessMods({
    fresh: [{ name: "Test Crown" }],
    oldNames: ["Test Crown"],
    mods: [{ id: "UniqueTestCrown1", row: 1, type: "", families: [], special: false }],
  });
  assert.deepEqual(byItem.get("Test Crown"), []);
});

test("the fetcher's cache names are plain files", () => {
  assert.equal(cacheName("/us/Fake_Item"), "us%2fFake_Item.html");
  assert.ok(!cacheName("/us/a?b=c").includes("/"));
});
