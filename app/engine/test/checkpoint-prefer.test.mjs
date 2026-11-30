// Tests of the command checkpoint with `prefer`: Support Gems that the choice tries first. Classes, skills and gems come from the
// engine's own answers; nothing of the game's data is written down here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

describe("checkpoint with preferred Support Gems", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let cls;
  let skill;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const made = () =>
    call("createBuild", {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level: 100,
      skill: skill.id,
    });
  const request = (level, extra = {}) => ({
    level,
    tree: {
      className: cls.name,
      ascendancyName: cls.ascendancies[0].name,
      level,
      nodes: [],
      attributeChoices: {},
    },
    tier: "typical",
    exclude: [],
    ...extra,
  });
  const checkpoint = (level, extra) => {
    made();
    return JSON.parse(call("checkpoint", request(level, extra)));
  };
  const ids = (answer) => answer.supports.map((s) => s.id);

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    cls = JSON.parse(pob.engine.call("rules")).classes.entries[0];
    skill = JSON.parse(pob.engine.call("listSkills")).find((s) => s.gemType === "Spell" && s.minLevel <= 1);
  });

  it("without prefer, or with an empty list, the answer is today's", () => {
    const plain = checkpoint(100);
    assert.ok(plain.supports.length > 1);
    assert.deepEqual(checkpoint(100, { prefer: [] }), plain);
    assert.deepEqual(checkpoint(100), plain, "the same request gives the same answer");
  });

  const figure = (answer) =>
    answer.stats.CombinedDPS > 0 ? answer.stats.CombinedDPS : answer.stats.TotalDPS;

  it("with preferWithin 0 a preferred gem wins only on a tie, so gems that do not tie give today's answer", () => {
    const plain = checkpoint(100);
    const alternative = ids(checkpoint(100, { exclude: [ids(plain)[0]] }));
    assert.deepEqual(checkpoint(100, { prefer: alternative, preferWithin: 0 }), plain);
    assert.deepEqual(checkpoint(100, { prefer: alternative }), plain, "0 is the default");
  });

  it("with a tolerance the answer stays within it of the greedy figure, and is the same twice", () => {
    const plain = checkpoint(100);
    const alternative = ids(checkpoint(100, { exclude: [ids(plain)[0]] }));
    for (const within of [0.05, 0.5]) {
      const request = { prefer: alternative, preferWithin: within };
      const answer = checkpoint(100, request);
      assert.equal(answer.supports.length, plain.supports.length);
      assert.equal(new Set(ids(answer)).size, answer.supports.length);
      const floor = (1 - within) ** plain.supports.length * figure(plain);
      assert.ok(figure(answer) >= floor, `${figure(answer)} below ${floor}`);
      assert.deepEqual(checkpoint(100, request), answer, "the same request gives the same answer");
    }
  });

  it("does not place a gem above the level's tier cap or an excluded gem", () => {
    const plain = checkpoint(100);
    const high = plain.supports.filter((s) => s.tier > 1);
    assert.ok(high.length > 0, "the build holds a gem above the first tier");
    const low = checkpoint(10, { prefer: high.map((s) => s.id) });
    assert.ok(
      low.supports.every((s) => s.tier <= 1),
      "level 10 allows the first tier only",
    );
    assert.ok(!ids(low).some((id) => high.some((h) => h.id === id)));
    const gone = plain.supports[0].id;
    const without = checkpoint(100, { prefer: [gone], exclude: [gone] });
    assert.ok(!ids(without).includes(gone));
  });

  it("refuses an unknown gem or one that is no Support Gem, before anything changes", () => {
    const ok = ids(checkpoint(31)).slice(0, 1);
    made();
    const before = pob.engine.call("exportBuild");
    assert.throws(() => call("checkpoint", request(31, { prefer: ["NoSuchGem"] })), /unknown support gem/);
    assert.throws(() => call("checkpoint", request(31, { prefer: [skill.id] })), /not a support gem/);
    assert.throws(() => call("checkpoint", request(31, { prefer: "x" })), /prefer must be/);
    assert.throws(() => call("checkpoint", request(31, { prefer: "x" })), /prefer must be/);
    for (const bad of [-0.1, 1.5, "x"])
      assert.throws(
        () => call("checkpoint", request(31, { prefer: ok, preferWithin: bad })),
        /preferWithin must be/,
      );
    assert.throws(() => call("checkpoint", request(31, { preferWithin: 0.05 })), /preferWithin needs prefer/);
    assert.equal(pob.engine.call("exportBuild"), before);
  });
});
