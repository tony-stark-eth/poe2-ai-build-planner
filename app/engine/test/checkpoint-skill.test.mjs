// Tests of the command checkpoint with a `skill`: the build as it would be with another main skill (a stand-in while the build's
// own skill cannot be used yet). Skills come from the engine's own answers; nothing of the game's data is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

describe("checkpoint with a stand-in skill", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let cls;
  let main;
  let other;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const request = (extra = {}) => ({
    level: 30,
    tree: {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 30,
      nodes: [],
      attributeChoices: {},
    },
    tier: "typical",
    exclude: [],
    ...extra,
  });
  const checkpoint = (extra) => JSON.parse(call("checkpoint", request(extra)));
  const mainName = (build) => build.skillGroups.find((g) => g.index === build.mainSkillGroup).skills[0];

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    cls = JSON.parse(pob.engine.call("rules")).classes.entries[0];
    const skills = JSON.parse(pob.engine.call("listSkills")).filter(
      (s) => s.gemType === "Spell" && s.minLevel <= 1,
    );
    main = skills[0];
    other = skills.find((s) => s.id !== main.id && s.name !== main.name);
    call("createBuild", {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 30,
      skill: main.id,
    });
  });

  it("calculates with the skill of the request and puts the build's own skill back without one", () => {
    const own = checkpoint();
    assert.equal(mainName(own.build ?? own), main.name);
    const swapped = checkpoint({ skill: other.id });
    assert.equal(mainName(swapped.build ?? swapped), other.name);
    const again = checkpoint({ skill: other.id });
    assert.deepEqual(again, swapped, "the same request gives the same answer");
    const back = checkpoint();
    assert.deepEqual(back, own, "a request without a skill calculates with the build's own skill again");
  });

  it("refuses a gem that is not an active skill, before anything changes", () => {
    const own = checkpoint();
    assert.throws(() => call("checkpoint", request({ skill: "NotAGem" })), /unknown skill gem/);
    assert.deepEqual(checkpoint(), own);
  });
});
