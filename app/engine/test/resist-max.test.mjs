// The highest value of each resistance (report.lua, beside the numbers): the capped value plus what PoB2 says is missing to
// the maximum, both from the main output of the same calculation. On the reference builds, through loadBuild, setTree and evaluate.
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
const names = readdirSync(reference)
  .filter((f) => f.endsWith(".xml"))
  .map((f) => f.slice(0, -4));
const ELEMENTS = ["Fire", "Cold", "Lightning", "Chaos"];

// the two PoB2 outputs per element of the build's main output, as the build holds them
const HELPERS = `
function resistOutputs()
  local o = build.calcsTab.mainOutput
  local out = {}
  for _, e in ipairs({ "Fire", "Cold", "Lightning", "Chaos" }) do
    out[#out + 1] = string.format('"%s":[%.17g,%.17g]', e, o[e .. "Resist"] or 0/0, o["Missing" .. e .. "Resist"] or 0/0)
  end
  return "{" .. table.concat(out, ",") .. "}"
end
`;

describe("the highest value of each resistance", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  const outputs = () => JSON.parse(pob.engine.run("return resistOutputs()", "=r"));
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
  });

  const check = (stats, label) => {
    const o = outputs();
    for (const e of ELEMENTS) {
      const [value, missing] = o[e];
      assert.equal(typeof stats[`${e}ResistMax`], "number", `${label}: ${e}ResistMax`);
      assert.equal(
        stats[`${e}ResistMax`],
        value + missing,
        `${label}: ${e}ResistMax is the value plus what is missing`,
      );
      assert.ok(stats[`${e}ResistMax`] >= stats[`${e}Resist`], `${label}: ${e} over its maximum`);
    }
  };

  for (const name of names) {
    it(`${name}: loadBuild, setTree and evaluate say the maximum of PoB2's own outputs`, () => {
      const loaded = pob.loadBuild(readFileSync(join(reference, `${name}.xml`), "utf8"));
      check(loaded.stats, "loadBuild");
      const again = pob.setTree({
        className: loaded.className,
        ascendancyName: loaded.ascendancyName,
        level: loaded.level,
        nodes: loaded.nodes,
        attributeChoices: loaded.attributeChoices,
        weaponSetNodes: loaded.weaponSetNodes,
      });
      check(again.stats ?? again, "setTree");
      check(pob.evaluate({ add: [], remove: [] }), "evaluate");
    });
  }
});
