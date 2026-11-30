// Test of the command treeNodeIds on the WebAssembly engine under Node: the shape of the answer only. The ids come from PoB2's
// own tree at run time; nothing of the game's data is written down here.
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

describe("treeNodeIds", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  const call = (request) =>
    pob.engine.call("treeNodeIds", request === undefined ? undefined : JSON.stringify(request));

  before(async () => {
    ({ pob } = await pobEngine({ clone, manifest: manifest() }));
  });

  it("answers the version and the ids, sorted numerically, without repeats", () => {
    const t0 = performance.now();
    const answer = JSON.parse(call({}));
    console.log(
      `treeNodeIds: ${answer.ids.length} ids, ${(performance.now() - t0).toFixed(0)} ms (first call)`,
    );
    assert.equal(typeof answer.version, "string");
    assert.ok(answer.ids.length > 100);
    assert.ok(answer.ids.every((id) => Number.isInteger(id)));
    for (let i = 1; i < answer.ids.length; i++) assert.ok(answer.ids[i - 1] < answer.ids[i]);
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
