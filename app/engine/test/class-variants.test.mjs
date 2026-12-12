// Test of the command classVariants on the WebAssembly engine under Node: the shape of the answer only. The nodes, names and
// lines come from PoB2's own tree at run time; nothing of the game's data is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;
const manifest = () => JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));

describe("classVariants", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  const call = (request) =>
    pob.engine.call("classVariants", request === undefined ? undefined : JSON.stringify(request));

  before(async () => {
    ({ pob } = await pobEngine({ clone, manifest: manifest() }));
  });

  it("answers nodes with options that all have a key, a name and stat lines", () => {
    const answer = JSON.parse(call({}));
    console.log(`classVariants: ${answer.nodes.length} nodes`);
    assert.equal(typeof answer.version, "string");
    assert.ok(answer.nodes.length > 0, "some node changes with the class");
    for (let i = 0; i < answer.nodes.length; i++) {
      const node = answer.nodes[i];
      assert.ok(Number.isInteger(node.id));
      if (i > 0) assert.ok(answer.nodes[i - 1].id < node.id, "sorted by id");
      assert.ok(node.options.length > 0);
      for (const option of node.options) {
        assert.ok(typeof option.key === "string" && option.key !== "");
        assert.ok(typeof option.name === "string" && option.name !== "");
        assert.ok(Array.isArray(option.stats) && option.stats.length > 0);
        assert.ok(option.stats.every((s) => typeof s === "string" && s !== ""));
      }
    }
  });

  it("answers the same for the newest tree named or not, and again the same", () => {
    const first = call({});
    const { version } = JSON.parse(first);
    assert.equal(call({ version }), first);
    assert.equal(call(), first);
  });

  it("refuses a tree version PoB2 does not know", () => {
    assert.throws(() => call({ version: "no_such_tree" }), /does not know tree version/);
  });
});
