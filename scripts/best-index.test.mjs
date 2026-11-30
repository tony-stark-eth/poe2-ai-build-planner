// node --test scripts/best-index.test.mjs  (invented keys and builds; no game data)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { entryOf, mergeDirs, mergeEntries, missingKeys, parseKey, readIndex } from "./best-index.mjs";

const keyOf = (commit, rules, cls = "Witch", v = 4) => `best:${commit}:${rules}:${cls}:typical:v${v}`;
const nameOf = (key) => `best.${key.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`;
const fileOf = (key, publishedAt) => ({
  format: 1,
  key,
  publishedAt,
  result: { key, winner: { id: "x", name: "X", ascendancy: "" }, buildName: "Best" },
  snapshot: { tree: {}, engine: {} },
});
const entry = (commit, rules, cls, publishedAt, release = false, v = 4) => {
  const key = keyOf(commit, rules, cls, v);
  return { ...parseKey(key), key, file: nameOf(key), publishedAt, release };
};

test("parseKey reads the parts and refuses what is not a key", () => {
  assert.deepEqual(parseKey(keyOf("c1", "r1", "Witch", 4)), {
    commit: "c1",
    rulesId: "r1",
    className: "Witch",
    gearTier: "typical",
    ruleVersion: 4,
  });
  assert.equal(parseKey("nonsense"), null);
  assert.equal(parseKey(null), null);
});

test("readIndex: nothing, another format or broken entries give no entries", () => {
  assert.deepEqual(readIndex(null), []);
  assert.deepEqual(readIndex({ format: 2, files: [] }), []);
  assert.deepEqual(readIndex({ format: 1, files: [{ key: "x" }, null] }), []);
  const good = entry("c1", "r1", "Witch", "2026-12-01T00:00:00Z");
  assert.deepEqual(readIndex({ format: 1, files: [good, { key: 3 }] }), [good]);
});

test("missingKeys lists what the index does not hold, in order", () => {
  const keys = ["Witch", "Ranger", "Monk"].map((c) => ({ className: c, key: keyOf("c1", "r1", c), file: "f" }));
  const have = [entry("c1", "r1", "Ranger", "2026-12-01T00:00:00Z")];
  assert.deepEqual(
    missingKeys(keys, have).map((k) => k.className),
    ["Witch", "Monk"],
  );
  assert.deepEqual(missingKeys(keys, []).length, 3);
});

test("entryOf refuses a file that is not a published file", () => {
  const key = keyOf("c1", "r1");
  assert.ok(entryOf(fileOf(key, "2026-12-01T00:00:00Z"), nameOf(key), false));
  assert.equal(entryOf({ ...fileOf(key, "d"), format: 2 }, "n", false), null);
  assert.equal(entryOf({ ...fileOf(key, "d"), result: { key: "other" } }, "n", false), null);
  assert.equal(entryOf({ ...fileOf(key, "d"), snapshot: undefined }, "n", false), null);
});

test("mergeEntries keeps the newest 30 sets and never drops a release set", () => {
  const day = (n) => `2026-11-${String(n).padStart(2, "0")}T00:00:00Z`;
  const entries = [];
  // 33 sets, one day apart; the oldest of them (set 1) is a release set
  for (let n = 1; n <= 33; n++) entries.push(entry(`c${n}`, "r", "Witch", day(n), n === 1));
  const { entries: kept, dropped } = mergeEntries(entries, []);
  const commits = new Set(kept.map((e) => e.commit));
  assert.equal(commits.size, 31, "30 newest plus the release set");
  assert.ok(commits.has("c1"), "the release set stays");
  assert.ok(commits.has("c33") && commits.has("c4"));
  assert.ok(!commits.has("c2") && !commits.has("c3"));
  assert.deepEqual(dropped.map((e) => e.commit).sort(), ["c2", "c3"]);
});

test("mergeEntries: a set is commit, rules and version; an added entry replaces the same key and keeps a release mark", () => {
  const a = entry("c1", "r1", "Witch", "2026-12-01T00:00:00Z", true);
  const b = entry("c1", "r1", "Ranger", "2026-12-02T00:00:00Z");
  const again = { ...a, publishedAt: "2026-12-03T00:00:00Z", release: false };
  const { entries } = mergeEntries([a, b], [again], 1);
  assert.equal(entries.length, 2);
  const witch = entries.find((e) => e.className === "Witch");
  assert.equal(witch.publishedAt, "2026-12-03T00:00:00Z");
  assert.equal(witch.release, true);
  // another rule version is another set
  const other = entry("c1", "r1", "Witch", "2026-12-04T00:00:00Z", false, 5);
  const plain = { ...a, release: false };
  assert.equal(mergeEntries([plain, b], [other], 1).dropped.length, 2);
  // with the release mark the older set stays
  assert.equal(mergeEntries([a, b], [other], 1).dropped.length, 0);
});

function scratch() {
  const root = mkdtempSync(join(tmpdir(), "best-index-"));
  const dirs = { existing: join(root, "existing"), added: join(root, "new"), out: join(root, "out") };
  mkdirSync(dirs.existing);
  mkdirSync(dirs.added);
  return dirs;
}
const put = (dir, key, at) => {
  const name = nameOf(key);
  writeFileSync(join(dir, name), JSON.stringify(fileOf(key, at)));
  return name;
};

test("the first run works when Pages has no index.json", () => {
  const d = scratch();
  put(d.added, keyOf("c1", "r1", "Witch"), "2026-12-01T00:00:00Z");
  put(d.added, keyOf("c1", "r1", "Ranger"), "2026-12-01T00:10:00Z");
  writeFileSync(join(d.added, "notes.txt"), "ignored");
  writeFileSync(join(d.added, "best.broken.json"), "{not json");
  const result = mergeDirs({ existingDir: d.existing, newDir: d.added, outDir: d.out, release: true });
  assert.deepEqual(result, { added: 2, marked: 0, dropped: 0, kept: 2, changed: true });
  const index = JSON.parse(readFileSync(join(d.out, "index.json"), "utf8"));
  assert.equal(index.format, 1);
  assert.equal(index.files.length, 2);
  assert.ok(index.files.every((e) => e.release === true));
  assert.deepEqual(readdirSync(d.out).sort(), [...index.files.map((e) => e.file), "index.json"].sort());
});

test("a later run adds to what Pages has, leaves out entries whose file is gone, and reports no change without new files", () => {
  const d = scratch();
  const first = put(d.existing, keyOf("c1", "r1", "Witch"), "2026-12-01T00:00:00Z");
  const gone = nameOf(keyOf("c1", "r1", "Ranger"));
  writeFileSync(
    join(d.existing, "index.json"),
    JSON.stringify({
      format: 1,
      files: [entry("c1", "r1", "Witch", "2026-12-01T00:00:00Z"), entry("c1", "r1", "Ranger", "2026-12-01T00:00:00Z")],
    }),
  );
  const none = mergeDirs({ existingDir: d.existing, newDir: d.added, outDir: join(d.out, "a") });
  assert.deepEqual(none, { added: 0, marked: 0, dropped: 0, kept: 1, changed: false });
  put(d.added, keyOf("c2", "r2", "Witch"), "2026-12-05T00:00:00Z");
  const result = mergeDirs({ existingDir: d.existing, newDir: d.added, outDir: join(d.out, "b") });
  assert.deepEqual(result, { added: 1, marked: 0, dropped: 0, kept: 2, changed: true });
  const files = readdirSync(join(d.out, "b"));
  assert.ok(files.includes(first));
  assert.ok(!files.includes(gone));
  const index = JSON.parse(readFileSync(join(d.out, "b", "index.json"), "utf8"));
  assert.equal(index.files[0].commit, "c2", "newest first");
});

test("release sets do not count towards the 30", () => {
  const day = (n) => `2026-10-${String(n).padStart(2, "0")}T00:00:00Z`;
  const entries = [];
  for (let n = 1; n <= 5; n++) entries.push(entry(`r${n}`, "r", "Witch", day(n), true));
  for (let n = 10; n <= 14; n++) entries.push(entry(`c${n}`, "r", "Witch", day(n)));
  const { entries: kept, dropped } = mergeEntries(entries, [], 2);
  assert.deepEqual(
    [...new Set(kept.map((e) => e.commit))].sort(),
    ["c13", "c14", "r1", "r2", "r3", "r4", "r5"],
  );
  assert.deepEqual(dropped.map((e) => e.commit).sort(), ["c10", "c11", "c12"]);
});

test("a tag run marks the existing set that holds a plan key, also without a new file", () => {
  const witch = entry("c1", "r1", "Witch", "2026-12-01T00:00:00Z");
  const ranger = entry("c1", "r1", "Ranger", "2026-12-01T00:00:00Z");
  const older = entry("c0", "r0", "Witch", "2026-11-01T00:00:00Z");
  const { entries, newlyMarked, dropped } = mergeEntries([witch, ranger, older], [], 0, [witch.key]);
  assert.equal(newlyMarked, 2, "both entries of the set");
  assert.ok(entries.filter((e) => e.commit === "c1").every((e) => e.release));
  assert.ok(entries.find((e) => e.commit === "c0") === undefined, "the other set (keep 0, no release) goes");
  assert.equal(dropped.length, 1);
  // marking an already marked set changes nothing
  assert.equal(mergeEntries(entries, [], 0, [witch.key]).newlyMarked, 0);
});

test("a run without release keys never unmarks", () => {
  const marked = entry("c1", "r1", "Witch", "2026-12-01T00:00:00Z", true);
  const fresh = { ...marked, release: false, publishedAt: "2026-12-02T00:00:00Z" };
  const { entries } = mergeEntries([marked], [fresh], 0);
  assert.equal(entries[0].release, true);
  assert.equal(mergeEntries([marked], [], 0).entries[0].release, true);
});

test("mergeDirs with release keys: index changes, so changed is true, with no new file", () => {
  const d = scratch();
  const key = keyOf("c1", "r1", "Witch");
  put(d.existing, key, "2026-12-01T00:00:00Z");
  writeFileSync(join(d.existing, "index.json"), JSON.stringify({ format: 1, files: [entry("c1", "r1", "Witch", "2026-12-01T00:00:00Z")] }));
  const result = mergeDirs({ existingDir: d.existing, newDir: d.added, outDir: d.out, releaseKeys: [key] });
  assert.deepEqual(result, { added: 0, marked: 1, dropped: 0, kept: 1, changed: true });
  assert.equal(JSON.parse(readFileSync(join(d.out, "index.json"), "utf8")).files[0].release, true);
});
