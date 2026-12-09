// Every name, id and text here is invented.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { baseCandidates, modPool, reworkedUniques } from "./diff.mjs";
import { convertItem, pickBase } from "./entry.mjs";
import {
  buildIndex,
  grantedSkillName,
  guessBaseFromVisual,
  lineTemplate,
  makeRank,
  matchLines,
  normaliseItemLine,
  parseBases,
  parseCopyText,
  parseModFile,
  parseUniqueBlock,
  requiredLevel,
} from "./lib.mjs";

const modFile = (lines) => {
  const dir = mkdtempSync(join(tmpdir(), "uniques-test-"));
  const path = join(dir, "ModItemExclusive.lua");
  writeFileSync(path, `return {\n${lines.join("\n")}\n}\n`);
  return parseModFile(path);
};
const mod = (id, texts, level = 1, group = id.replace(/\d+$/, "")) =>
  `\t["${id}"] = { affix = "", ${texts.map((t) => `"${t}", `).join("")}statOrder = { 1 }, level = ${level}, group = "${group}", weightKey = { }, weightVal = {  }, modTags = { "test" }, tradeHashes = { }, },`;

test("an Export/Uniques block: variants, pinned ranges and the current mods", () => {
  const u = parseUniqueBlock(
    ["Test Crown", "Test Base", "Variant: Pre 9.0", "Variant: Current", "{variant:1}FakeGlow1[1,2]", "{variant:2}FakeGlow1", "FakeShine3"].join("\n"),
    "helmet",
  );
  assert.equal(u.name, "Test Crown");
  assert.equal(u.base, "Test Base");
  assert.deepEqual(u.variants, ["Pre 9.0", "Current"]);
  assert.deepEqual(u.mods[0].ranges, [[1, 2]]);
  assert.deepEqual(
    u.current.map((m) => m.id),
    ["FakeGlow1", "FakeShine3"],
  );
});

test("the mod file: text lines, level and group; a text with an equals sign stays text", () => {
  const mods = modFile([mod("FakeGlow1", ["+(10-20) to Glow", "Glow = Shine"], 50, "Glow")]);
  const m = mods.get("FakeGlow1");
  assert.deepEqual(m.lines, ["+(10-20) to Glow", "Glow = Shine"]);
  assert.equal(m.level, 50);
  assert.equal(m.group, "Glow");
});

test("a line template reads values and ranges; a sign before the range stays text", () => {
  const t = lineTemplate("-(12-6)% to Fake Thing");
  assert.deepEqual(t.ranges, [[12, 6]]);
  assert.ok(t.re.test("-9% to Fake Thing"));
  assert.ok(!t.re.test("+9% to Fake Thing"));
});

test("advanced copy: value(range), value(base) and the unscalable mark", () => {
  assert.deepEqual(normaliseItemLine("+15(10-20) to Glow"), { text: "+15 to Glow", given: [[10, 20]] });
  assert.deepEqual(normaliseItemLine("50(50)% more Shine — Unscalable Value"), { text: "50% more Shine", given: [] });
  assert.deepEqual(normaliseItemLine("+5 to Glow (implicit)"), { text: "+5 to Glow", given: [] });
});

test("matching: the shown range picks the mod, without it the rank decides", () => {
  const mods = modFile([mod("FakeGlow1", ["+(10-20) to Glow"]), mod("FakeGlow2", ["+(15-30) to Glow"]), mod("FakeTwin1", ["First half (1-2)", "second half"])]);
  const index = buildIndex(mods);
  const exact = matchLines([normaliseItemLine("+16(15-30) to Glow")], index);
  assert.equal(exact.picks[0].id, "FakeGlow2");
  assert.deepEqual(exact.picks[0].otherText, []);
  const plain = matchLines([normaliseItemLine("+16 to Glow")], index, (m) => (m.id === "FakeGlow2" ? 0 : 1));
  assert.equal(plain.picks[0].id, "FakeGlow2");
  assert.deepEqual(plain.picks[0].otherText, ["FakeGlow1"]);
  const two = matchLines(["First half 2", "second half", "Fake flavour"].map(normaliseItemLine), index);
  assert.deepEqual(two.picks[0].lines, [0, 1]);
  assert.deepEqual(two.unmatched, [2]);
});

test("rank: own ids, new ids, other items' names and the level requirement", () => {
  const rank = makeRank({
    ownIds: new Set(["FakeOwn1"]),
    newIds: new Set(["FakeNew1", "FakeOtherNameNew1"]),
    freeIds: new Set(["FakeFree1"]),
    ownName: "Test Crown",
    otherNames: ["Other Name"],
    reqLevel: 40,
  });
  const r = (id, level = 1) => rank({ id, level });
  assert.ok(r("FakeOwn1") < r("FakeNew1"));
  assert.ok(r("FakeNew1") < r("FakeFree1"));
  assert.ok(r("FakeFree1") < r("FakeUsed1"));
  assert.ok(r("FakeOtherNameNew1") > r("FakeNew1"));
  assert.ok(r("FakeTestCrown1") < r("FakeNew1"));
  assert.ok(r("FakeNew1", 60) > r("FakeUsed1"), "level 60 asks for 48, more than 40");
  assert.equal(requiredLevel(["FakeA"], new Map([["FakeA", { level: 60 }]]), 10), 48);
});

test("copy text: name, base, implicits, granted skills; headers and properties dropped", () => {
  const item = parseCopyText(
    [
      "Item Class: Helmets",
      "Rarity: Unique",
      "Test Crown",
      "Test Base",
      "--------",
      "Armour: 100",
      "--------",
      "Requires: Level 40",
      "--------",
      "+5 to Glow (implicit)",
      "--------",
      "{ Unique Modifier }",
      "+16(15-30) to Glow",
      "Grants Skill: Level 20 Fake Skill",
      "--------",
      "Fake flavour",
    ].join("\n"),
  );
  assert.equal(item.name, "Test Crown");
  assert.equal(item.base, "Test Base");
  assert.deepEqual(item.implicits, ["+5 to Glow (implicit)"]);
  assert.deepEqual(item.lines, ["+16(15-30) to Glow", "Fake flavour"]);
  assert.equal(grantedSkillName(item.granted[0]), "Fake Skill");
});

test("base guess from the visual id; none for jewellery", () => {
  const types = [
    { Id: "Metadata/Items/Armours/Helmets/FourHelmetStr97", Name: "Test Base" },
    { Id: "Metadata/Items/Rings/FourRing97", Name: "Test Ring" },
  ];
  assert.deepEqual(guessBaseFromVisual("FourUniqueHelmetStr97_", types), ["Test Base"]);
  assert.deepEqual(guessBaseFromVisual("FourUniqueRing97", types), []);
});

test("diff: new ids, clusters of special mods, reworks by numbers or wording", () => {
  const oldMods = modFile([mod("FakeGlow1", ["+(10-20) to Glow"], 1, "Glow"), mod("FakeWord1", ["Old words"], 1, "Word")]);
  const newMods = modFile([
    mod("FakeGlow1", ["+(10-30) to Glow"], 1, "Glow"),
    mod("FakeWord1", ["New words"], 1, "Word"),
    mod("FakeGlow2", ["+(1-2) to Glow"], 1, "Glow"),
    mod("FakeOdd1", ["Odd A"], 1, "OddA"),
    mod("FakeOdd2", ["Odd B"], 1, "OddB"),
    mod("FakeFar1", ["Far"], 1, "Far"),
  ]);
  const oldUniques = [parseUniqueBlock("Test Crown\nTest Base\nFakeGlow1\nFakeWord1", "helmet")];
  const rowOf = new Map([
    ["FakeOdd1", 100],
    ["FakeOdd2", 101],
    ["FakeFar1", 500],
    ["FakeGlow2", 10],
  ]);
  const pool = modPool({ oldUniques, oldMods, newMods, rowOf });
  assert.deepEqual([...pool.newIds].sort(), ["FakeFar1", "FakeGlow2", "FakeOdd1", "FakeOdd2"]);
  assert.deepEqual(
    pool.clusters.map((c) => c.ids),
    [["FakeOdd1", "FakeOdd2"], ["FakeFar1"]],
  );
  const [r] = reworkedUniques({ oldUniques, oldMods, newMods });
  assert.equal(r.balance, true);
  assert.deepEqual(
    r.changed.map((c) => [c.id, c.what]),
    [
      ["FakeGlow1", "numbers"],
      ["FakeWord1", "wording"],
    ],
  );
});

const fakeClone = (basesLua) => {
  const dir = mkdtempSync(join(tmpdir(), "uniques-clone-"));
  mkdirSync(join(dir, "src/Data/Bases"), { recursive: true });
  writeFileSync(join(dir, "src/Data/Bases/fake.lua"), basesLua);
  return dir;
};

test("bases: a Lua line break in the implicit splits its lines", () => {
  const clone = fakeClone('itemBases["Test Base"] = {\n\ttype = "Helmet",\n\timplicit = "+(5-8) to Glow\\nGrants Skill: Level (1-20) Fake Skill",\n\treq = { level = 10, },\n}\n');
  const b = parseBases(clone).get("Test Base");
  assert.deepEqual(b.implicit.split("\n"), ["+(5-8) to Glow", "Grants Skill: Level (1-20) Fake Skill"]);
  assert.equal(b.reqLevel, 10);
});

// A base in PoB2's newer layout (upstream #2652): keyed by an id, the name a field.
const idBase = (id, name, extra = "") => `itemBases["${id}"] = {\n\tname = "${name}",\n\ttype = "Helmet",\n${extra}\treq = { },\n}\n`;

test("bases: the old layout (keyed by name) gives the base as before, without variants", () => {
  const clone = fakeClone(
    'itemBases["Test Base"] = {\n\ttype = "Helmet",\n\tsubType = "Armour",\n\ttags = { fake_armour = true, default = true, },\n\treq = { level = 4, },\n}\n' +
      'itemBases["Other Base"] = {\n\ttype = "Helmet",\n\treq = { },\n}\n',
  );
  const bases = parseBases(clone);
  assert.deepEqual([...bases.keys()], ["Test Base", "Other Base"]);
  assert.deepEqual(bases.get("Test Base"), {
    name: "Test Base",
    file: "fake",
    type: "Helmet",
    subType: "Armour",
    implicit: null,
    reqLevel: 4,
    tags: ["fake_armour", "default"],
    id: null,
    hidden: false,
  });
});

test("bases: the id layout is keyed by the name field, the id kept", () => {
  const clone = fakeClone(idBase("Fake/Items/Helmet1", "Test Base", '\timplicit = "+(5-8) to Glow",\n'));
  const bases = parseBases(clone);
  assert.deepEqual([...bases.keys()], ["Test Base"]);
  const b = bases.get("Test Base");
  assert.equal(b.name, "Test Base");
  assert.equal(b.id, "Fake/Items/Helmet1");
  assert.equal(b.implicit, "+(5-8) to Glow");
  assert.equal(b.variants, undefined);
});

test("bases: a shared name resolves as PoB2's getItemBase does (visible, level, id)", () => {
  const level = (n) => `\treq = { level = ${n}, },\n`;
  const body = (id, extra) => idBase(id, "Test Base", extra).replace("\treq = { },\n", "");
  // Hidden loses against any visible base, even one with a higher level.
  let bases = parseBases(fakeClone(body("Fake/A", `\thidden = true,\n${level(1)}`) + body("Fake/B", level(30))));
  assert.equal(bases.get("Test Base").id, "Fake/B");
  // Among visible bases the lower level wins; an absent level counts as 1.
  bases = parseBases(fakeClone(body("Fake/A", level(12)) + body("Fake/C", "\treq = { },\n") + body("Fake/B", level(5))));
  assert.equal(bases.get("Test Base").id, "Fake/C");
  assert.deepEqual(
    bases.get("Test Base").variants.map((v) => v.id),
    ["Fake/C", "Fake/B", "Fake/A"],
  );
  // Same level: the smaller id.
  bases = parseBases(fakeClone(body("Fake/D", level(5)) + body("Fake/B", level(5))));
  assert.equal(bases.get("Test Base").id, "Fake/B");
  assert.equal(bases.size, 1);
});

test("bases: candidates name a shared base once", () => {
  const clone = fakeClone(idBase("Fake/A", "Test Base") + idBase("Fake/B", "Test Base") + idBase("Fake/C", "Other Base"));
  assert.deepEqual(baseCandidates("Helmet", parseBases(clone)), ["Test Base", "Other Base"]);
});

test("entry: of bases that share a name, the one whose implicit and level the item shows", () => {
  const clone = fakeClone(
    idBase("Fake/Plain", "Test Base") +
      idBase("Fake/Glow", "Test Base", '\timplicit = "+(5-8) to Glow",\n') +
      idBase("Fake/Skill", "Test Base", '\timplicit = "Grants Skill: Level (1-20) Fake Skill",\n'),
  );
  const base = parseBases(clone).get("Test Base");
  assert.equal(base.id, "Fake/Glow"); // equal levels: the smallest id is PoB2's default
  const glow = pickBase(base, { implicits: ["+7(5-8) to Glow"], granted: [] });
  assert.equal(glow.base.id, "Fake/Glow");
  assert.match(glow.note, /shared by 3 bases in PoB2; the item fits Fake\/Glow; uModsToText/);
  assert.equal(pickBase(base, { implicits: [], granted: ["Grants Skill: Level 20 Fake Skill"] }).base.id, "Fake/Skill");
  // An item without implicits: every base with an implicit loses a point.
  assert.equal(pickBase(base, { implicits: [], granted: [] }).base.id, "Fake/Plain");
  // A single base passes through without a note.
  const one = parseBases(fakeClone(idBase("Fake/One", "Test Base"))).get("Test Base");
  assert.deepEqual(pickBase(one, { implicits: [], granted: [] }), { base: one, note: null });
});

test("entry: shared bases with the same implicit go by level, and a tie says so", () => {
  const at = (id, lvl) => idBase(id, "Test Base", `\timplicit = "+(5-8) to Glow",\n`).replace("\treq = { },", `\treq = { level = ${lvl}, },`);
  const base = parseBases(fakeClone(at("Fake/Low", 20) + at("Fake/High", 40))).get("Test Base");
  const item = (reqLevel) => ({ implicits: ["+6(5-8) to Glow"], granted: [], reqLevel });
  assert.equal(pickBase(base, item(40)).base.id, "Fake/High");
  assert.equal(pickBase(base, item(20)).base.id, "Fake/Low");
  // Level 30: the higher base cannot be it; level 50 or none: both fit, the default is kept.
  assert.equal(pickBase(base, item(30)).base.id, "Fake/Low");
  const tie = pickBase(base, item(null));
  assert.equal(tie.base.id, "Fake/Low");
  assert.match(tie.note, /2 fit equally \(Fake\/Low, Fake\/High\), took Fake\/Low/);
});

test("entry: the base's implicit and skill drop out, a unique implicit with other ranges stays, a triggered skill counts once", () => {
  const clone = fakeClone('itemBases["Test Base"] = {\n\ttype = "Helmet",\n\timplicit = "+(5-8) to Glow\\nGrants Skill: Level (1-20) Fake Skill",\n}\n');
  const newMods = modFile([
    mod("FakeGlowImplicit1", ["+(10-12) to Glow"]),
    mod("FakeShine1", ["(15-30)% more Shine"]),
    mod("FakeTrigger1", ["Trigger Other Skill on Hit"]),
  ]);
  const ctx = {
    newMods,
    pool: { newIds: new Set(), ids: new Set() },
    index: buildIndex(newMods),
    bases: parseBases(clone),
    known: new Map(),
    otherNames: [],
    granted: new Map([
      ["Fake Skill", ["FakeBaseSkill1"]],
      ["Other Skill", ["FakeTrigger1"]],
    ]),
    hasDump: true,
  };
  const item = (implicits) => ({
    name: "Test Crown",
    base: "Test Base",
    reqLevel: 20,
    implicits,
    lines: ["20(15-30)% more Shine", "Trigger Other Skill on Hit"],
    granted: ["Grants Skill: Level 20 Fake Skill", "Grants Skill: Level 20 Other Skill"],
  });
  const plain = convertItem(item(["+6(5-8) to Glow"]), ctx);
  assert.deepEqual(
    plain.picks.map((p) => p.id),
    ["FakeShine1", "FakeTrigger1"],
  );
  const own = convertItem(item(["+11(10-12) to Glow"]), ctx);
  assert.deepEqual(
    own.picks.map((p) => p.id),
    ["FakeGlowImplicit1", "FakeShine1", "FakeTrigger1"],
  );
  assert.match(own.text, /^Implicits: 1$/m);
});
