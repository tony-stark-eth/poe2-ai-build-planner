// node --test scripts/pin-report.test.mjs  (invented numbers, paths and commits; no game data)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inputFromDirs, MAX_REPORT_CHARS, NEW_TREE_SENTENCE, pinReport, treeFolders } from "./pin-report.mjs";

const manifest = (commit, folders, extra = {}) => ({
  commit,
  upstream: { commit: `${commit}-base` },
  files: [
    { path: "src/Main.lua", sha256: "a" },
    ...folders.map((f) => ({ path: `src/TreeData/${f}/tree.lua`, sha256: f })),
  ],
  ...extra,
});
const builds = [
  {
    name: "alpha.xml",
    oldNumbers: { TotalDPS: 100, Life: 50 },
    newNumbers: { TotalDPS: 120, Life: 50 },
    oldNodes: [1, 2, 3],
    newNodes: [2, 3, 4],
  },
];
const base = () => ({
  oldManifest: manifest("old1", ["1_1"], { dataNote: "Old note." }),
  newManifest: manifest("new1", ["1_1"], { dataNote: "Old note." }),
  builds,
  ownCommits: ["abc1234 Invented patch"],
});

test("the table puts old against new and counts the nodes that differ", () => {
  const text = pinReport(base());
  assert.match(text, /\| TotalDPS \| 100 \| 120 \(changed\) \|/);
  assert.match(text, /\| Life \| 50 \| 50 \|/);
  assert.match(text, /Nodes that differ between the old and the new list: 2\./);
  assert.match(text, /abc1234 Invented patch/);
  assert.match(text, /compare\/old1\.\.\.new1/);
});

test("a new tree folder is named, in bold, and puts the sentence on top", () => {
  const input = base();
  input.newManifest = manifest("new1", ["1_1", "9_9"]);
  const text = pinReport(input);
  assert.ok(text.startsWith(`**${NEW_TREE_SENTENCE}**`));
  assert.match(text, /After: 1_1, \*\*9_9\*\*\./);
  assert.match(text, /sources\.ts/);
  assert.deepEqual(treeFolders(input.newManifest), ["1_1", "9_9"]);
  assert.ok(!pinReport(base()).includes(NEW_TREE_SENTENCE));
});

test("the data note is kept, set or removed", () => {
  assert.match(pinReport(base()), /Kept: "Old note\."/);
  const set = base();
  set.newManifest = manifest("new1", ["1_1"], { dataNote: "New note." });
  assert.match(pinReport(set), /Set \(changed\): "New note\."/);
  const removed = base();
  removed.newManifest = manifest("new1", ["1_1"]);
  assert.match(pinReport(removed), /Removed\. It was: "Old note\."/);
});

test("files that changed, are new or are gone are counted", () => {
  const input = base();
  input.newManifest = {
    ...manifest("new1", ["1_1"]),
    files: [
      { path: "src/Main.lua", sha256: "changed" },
      { path: "src/TreeData/1_1/tree.lua", sha256: "1_1" },
      { path: "src/New.lua", sha256: "n" },
    ],
  };
  assert.match(pinReport(input), /1 changed, 1 new, 0 gone/);
});

test("the text stays under the limit and the same input gives the same bytes", () => {
  const input = base();
  input.ownCommits = Array.from({ length: 5000 }, (_, i) => `c${i} ${"x".repeat(40)}`);
  const text = pinReport(input);
  assert.ok(text.length <= MAX_REPORT_CHARS);
  assert.equal(pinReport(input), text);
  assert.equal(pinReport(base()), pinReport(base()));
});

test("the directories are read into the same input", () => {
  const dir = mkdtempSync(join(tmpdir(), "pin-report-"));
  const side = (name, commit, dps) => {
    const d = join(dir, name);
    mkdirSync(d);
    writeFileSync(join(d, "pob-manifest.json"), JSON.stringify(manifest(commit, ["1_1"])));
    writeFileSync(join(d, "alpha.expected.json"), JSON.stringify({ commit, numbers: { TotalDPS: dps } }));
    writeFileSync(join(d, "alpha.nodes.json"), JSON.stringify({ nodes: [1, 2] }));
    writeFileSync(join(d, "expected.json"), JSON.stringify({ note: "n", "sample.xml": { Life: dps } }));
    return d;
  };
  const input = inputFromDirs(side("old", "c1", 1), side("new", "c2", 2));
  assert.deepEqual(input.builds.map((b) => b.name), ["alpha.xml", "sample.xml"]);
  assert.deepEqual(input.builds[1].newNumbers, { Life: 2 });
  assert.match(pinReport(input), /\| TotalDPS \| 1 \| 2 \(changed\) \|/);
});
