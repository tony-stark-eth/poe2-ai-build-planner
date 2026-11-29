// Tests of `exportGameFile` on the WebAssembly engine under Node: the .build file for the game's build planner, made by
// PoB2's own exporter, on each reference build. The shape is checked by hand against the documented schema
// (https://www.pathofexile.com/developer/docs/game, "Build Planner (PoE2 only)", version 1).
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

const isUint = (v) => Number.isInteger(v) && v >= 0;
const isInterval = (v) => isUint(v) || (Array.isArray(v) && v.every(isUint));

function checkOptionalText(o, key) {
  assert.ok(o[key] === undefined || typeof o[key] === "string", `${key} is text`);
}

/** The documented schema, by hand: throws on the first thing that does not fit. */
function checkBuildFile(file) {
  assert.equal(typeof file.name, "string");
  assert.ok(file.name.length > 0);
  for (const key of ["author", "link", "description", "ascendancy"]) checkOptionalText(file, key);
  for (const p of file.passives ?? []) {
    if (typeof p === "string") continue;
    assert.equal(typeof p.id, "string");
    assert.ok(p.weapon_set === undefined || (isUint(p.weapon_set) && p.weapon_set <= 2));
    assert.ok(p.level_interval === undefined || isInterval(p.level_interval));
    checkOptionalText(p, "additional_text");
  }
  for (const s of file.skills ?? []) {
    if (typeof s === "string") continue;
    assert.equal(typeof s.id, "string");
    assert.ok(s.level_interval === undefined || isInterval(s.level_interval));
    checkOptionalText(s, "additional_text");
    for (const sup of s.support_skills ?? []) {
      if (typeof sup === "string") continue;
      assert.equal(typeof sup.id, "string");
      checkOptionalText(sup, "additional_text");
    }
  }
  for (const slot of file.inventory_slots ?? []) {
    assert.equal(typeof slot.inventory_id, "string");
    for (const key of ["slot_x", "slot_y"]) assert.ok(slot[key] === undefined || isUint(slot[key]));
    checkOptionalText(slot, "unique_name");
    checkOptionalText(slot, "additional_text");
  }
}

describe("exportGameFile", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  const exportFile = (name) => JSON.parse(pob.engine.call("exportGameFile", name ?? ""));
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
  });

  for (const name of names) {
    it(`${name}: a file of the documented shape with every allocated passive, build unchanged`, () => {
      pob.loadBuild(readFileSync(join(reference, `${name}.xml`), "utf8"));
      const before = pob.engine.call("exportBuild");
      const { json, fileName } = exportFile();
      const file = JSON.parse(json);
      checkBuildFile(file);
      assert.match(fileName, /^[^\\/]+\.build$/);
      assert.ok(file.passives.length > 0);
      assert.ok(file.skills.length > 0);
      assert.equal(typeof file.ascendancy, "string");
      // PoB2 skips only nodes without a text id and synthetic cluster nodes: none of those in these builds
      const allocated = Number(
        pob.engine.run(
          "local n = 0 for _ in pairs(build.spec.allocNodes) do n = n + 1 end return n",
          "=count",
        ),
      );
      const ids = file.passives.map((p) => p.id);
      assert.equal(new Set(ids).size, ids.length, "no passive twice");
      console.log(
        `${name}: ${file.passives.length} passives for ${allocated} allocated nodes, ${file.skills.length} skills, ${file.inventory_slots.length} slots, ${fileName}`,
      );
      assert.equal(file.passives.length, allocated);
      assert.match(file.name, / build$/);
      assert.equal(pob.engine.call("exportBuild"), before);
    });
  }

  it("takes the name of the file from the request", () => {
    pob.loadBuild(readFileSync(join(reference, `${names[0]}.xml`), "utf8"));
    const { json, fileName } = exportFile("My: invented build");
    assert.equal(JSON.parse(json).name, "My: invented build");
    assert.match(fileName, /^My- invented build.*\.build$/);
  });
});
