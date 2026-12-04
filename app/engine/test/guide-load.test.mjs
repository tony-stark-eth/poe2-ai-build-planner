// The way back of "Compare with a guide" (EnginePool.compareGuide): a helper loads the build on screen, then a guide's build
// with `loadBuild`, then the build on screen again. The guide's answer is the one it gives alone, and the build on screen
// gives the same bytes after the guide as before it. Two of the three reference builds stand for the two.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const reference = join(app, "engine", "reference");
const clone = process.env.POB2_CLONE;

const read = (name) => readFileSync(join(reference, `${name}.xml`), "utf8");
const expected = (name) => JSON.parse(readFileSync(join(reference, `${name}.expected.json`), "utf8")).numbers;

describe("a guide's build loaded between two loads of the build on screen", {
  skip: !clone && "POB2_CLONE is not set",
}, () => {
  let pob;
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
  });

  it("gives the guide its own numbers and the build on screen the same bytes as before", () => {
    const first = pob.loadBuild(read("mercenary-gemling-1"));
    const guide = pob.loadBuild(read("druid-oracle"));
    const again = pob.loadBuild(read("mercenary-gemling-1"));
    for (const [key, value] of Object.entries(expected("druid-oracle")))
      assert.equal(guide.stats[key], value, key);
    assert.notEqual(guide.className, first.className);
    assert.equal(JSON.stringify(again), JSON.stringify(first));
  });

  it("gives the guide the same answer as when it is the only build loaded", () => {
    const alone = JSON.stringify(pob.loadBuild(read("druid-oracle")));
    pob.loadBuild(read("mercenary-gemling-2"));
    const after = JSON.stringify(pob.loadBuild(read("druid-oracle")));
    assert.equal(after, alone);
  });
});
