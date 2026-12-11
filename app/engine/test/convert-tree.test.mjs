// A build saved on an older passive tree is converted to the newest one the way PoB2's Tree tab does it (api.lua
// `convertBuildXml`); nothing else about loading changes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const reference = join(app, "engine", "reference");
const clone = process.env.POB2_CLONE;

describe("a build saved on an older tree", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let latest;
  before(async () => {
    // with the manifest, as the app loads PoB2: only the files it lists exist, each checked against its sum
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    latest = JSON.parse(pob.engine.call("rules")).gameVersion.latestTreeVersion;
  });
  const call = (name, arg) => JSON.parse(pob.engine.call(name, arg));

  it("is converted to the newest tree and calculates there", () => {
    const xml = readFileSync(join(reference, "druid-oracle.xml"), "utf8");
    const from = xml.match(/<Spec[^>]*?treeVersion="([^"]*)"/)[1];
    assert.notEqual(from, latest, "the reference build must be on an older tree for this test");
    const before = call("loadBuild", xml);
    const answer = call("convertBuildXml", JSON.stringify({ xml }));
    assert.equal(answer.converted, true);
    assert.equal(answer.from, from);
    assert.equal(answer.to, latest);
    // the count leaves out the start nodes of the class and the ascendancy
    assert.ok(answer.held <= before.nodes.length && answer.held >= answer.dropped.length);
    assert.ok(answer.names.length <= 12 && answer.names.length <= answer.dropped.length);
    assert.match(answer.xml, new RegExp(`treeVersion="${latest}"`));
    const after = call("loadBuild", answer.xml);
    assert.ok(after.nodes.length > 0);
    // what was dropped is exactly what the new tree does not hold of the old build
    assert.equal(after.nodes.length, before.nodes.length - answer.dropped.length);
    for (const id of answer.dropped) assert.ok(!after.nodes.includes(id));
    // the tree commands know every node the converted build holds (the old tree refused the newest tree's nodes)
    const again = call(
      "setTree",
      JSON.stringify({
        className: after.className,
        ascendancyName: after.ascendancyName,
        nodes: after.nodes,
      }),
    );
    assert.deepEqual(again.unknownNodes, []);
  });

  it("answers the text unchanged when the tree is the wanted one, has no version or is unknown", () => {
    const names = readdirSync(reference).filter((f) => f.endsWith(".xml"));
    const xml = readFileSync(join(reference, names[0]), "utf8");
    const current = xml.replace(/treeVersion="[^"]*"/, `treeVersion="${latest}"`);
    for (const text of [current, xml.replace(/treeVersion="[^"]*"/, 'treeVersion="9_9"')]) {
      const answer = call("convertBuildXml", JSON.stringify({ xml: text }));
      assert.equal(answer.converted, false);
      assert.equal(answer.xml, text);
      assert.deepEqual(answer.dropped, []);
    }
  });

  it("converts only to the tree asked for: the build's own tree, or one PoB2 does not know, changes nothing", () => {
    const xml = readFileSync(join(reference, "druid-oracle.xml"), "utf8");
    for (const to of ["0_5", "9_9"]) {
      const answer = call("convertBuildXml", JSON.stringify({ xml, to }));
      assert.equal(answer.converted, false, to);
      assert.equal(answer.xml, xml);
    }
    // a tree older than the build's is a conversion too (the Tree tab converts in both directions)
    const down = call(
      "convertBuildXml",
      JSON.stringify({ xml: call("convertBuildXml", JSON.stringify({ xml })).xml, to: "0_5" }),
    );
    assert.equal(down.converted, true);
    assert.equal(down.to, "0_5");
  });

  it("leaves loadBuild as it was: an old build still loads on its own tree", () => {
    const names = readdirSync(reference).filter((f) => f.endsWith(".xml"));
    for (const f of names) {
      const xml = readFileSync(join(reference, f), "utf8");
      const info = call("loadBuild", xml);
      assert.ok(info.stats);
    }
  });
});
