// Tests of the trigger skill createBuild and checkpoint choose for a main skill that needs another skill (`needs`) on the
// WebAssembly engine under Node. Skills are found by name only to make a request; every number comes from the engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;
const NEEDS = { types: ["Fire", "Spell"], verb: "cast" };
const GATE = ["corpse", "usage condition", "requires charges", "combo", "consumes rage"];

describe("the trigger skill", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const idOf = (name) => skills.find((s) => s.name === name)?.id;
  const figure = (b) => Math.max(b.stats.TotalDPS ?? 0, b.stats.CombinedDPS ?? 0);
  const spirits = (level, extra = {}) => ({
    className: "Witch",
    ascendancyName: "Infernalist",
    level,
    skill: idOf("Raging Spirits"),
    supports: 0,
    ...extra,
  });

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    skills = JSON.parse(call("listSkills"));
  });

  for (const level of [20, 60]) {
    it(`chooses a Fire Spell for Raging Spirits at level ${level} and leaves the main figure as it is`, () => {
      const plain = JSON.parse(call("createBuild", spirits(level)));
      assert.equal(plain.trigger, null);
      assert.equal(plain.triggerTried, 0);
      const t0 = Date.now();
      const b = JSON.parse(call("createBuild", spirits(level, { needs: NEEDS })));
      console.log(
        `level ${level}: trigger ${b.trigger?.name} (gem ${b.trigger?.gemLevel}, figure ${b.trigger?.figure}), tried ${b.triggerTried}, ${Date.now() - t0} ms`,
      );
      assert.ok(b.trigger, "a trigger was chosen");
      assert.ok(b.trigger.figure > 0);
      assert.ok(b.triggerTried >= 1);
      assert.equal(figure(b), figure(plain), "the main skill's figure is the same with and without the step");
      assert.equal(b.mainSkillGroup, plain.mainSkillGroup);
      const groups = b.skillGroups;
      assert.equal(groups.at(-1).skills[0], b.trigger.name, "the trigger is the last group");
      assert.equal(groups.at(-1).enabled, true);
      assert.equal(groups.at(-1).companion, null, "it is no helper skill");
      assert.deepEqual(groups.at(-1).supports, []);
      const info = skills.find((s) => s.id === b.trigger.id);
      assert.ok(info, "a skill the engine lists");
      assert.notEqual(b.trigger.id, spirits(level).skill);
    });
  }

  it("answers the same twice", () => {
    const a = call("createBuild", spirits(40, { needs: NEEDS, companions: true }));
    assert.equal(call("createBuild", spirits(40, { needs: NEEDS, companions: true })), a);
  });

  it("gives a skill without needs trigger null and the same text as before", () => {
    const arc = { className: "Witch", level: 40, skill: idOf("Arc"), supports: 0 };
    const a = JSON.parse(call("createBuild", arc));
    assert.equal(a.trigger, null);
    assert.equal(a.triggerTried, 0);
    const again = JSON.parse(call("createBuild", { ...arc, needs: undefined, needsExcluded: [] }));
    assert.deepEqual(again, a);
  });

  it("leaves out the skills named in needsExcluded and says so when none is usable", () => {
    const b = JSON.parse(call("createBuild", spirits(60, { needs: NEEDS })));
    const without = JSON.parse(
      call("createBuild", spirits(60, { needs: NEEDS, needsExcluded: [b.trigger.id] })),
    );
    assert.notEqual(without.trigger?.id, b.trigger.id);
    const none = JSON.parse(
      call(
        "createBuild",
        spirits(60, { needs: { types: ["Fire", "Spell"] }, needsExcluded: skills.map((s) => s.id) }),
      ),
    );
    assert.equal(none.trigger, null);
    assert.equal(none.triggerTried, 0);
  });

  it("refuses a malformed request before anything changes", () => {
    assert.throws(() => call("createBuild", spirits(20, { needs: "Fire" })), /needs/);
    assert.throws(() => call("createBuild", spirits(20, { needs: { types: ["NoSuchType"] } })), /skill type/);
    assert.throws(() => call("createBuild", spirits(20, { needs: { types: [] } })), /needs/);
  });

  it("the checkpoint chooses it too, equal to createBuild, and takes the old one out", () => {
    const made = JSON.parse(call("createBuild", spirits(60, { needs: NEEDS })));
    const cls = JSON.parse(call("rules")).classes.entries.find((c) => c.name === "Witch");
    const request = (level, extra = {}) => ({
      level,
      tree: { className: "Witch", ascendancyName: "Infernalist", level, nodes: [], attributeChoices: {} },
      tier: "typical",
      exclude: [],
      ...extra,
    });
    assert.ok(cls);
    const plain = JSON.parse(call("checkpoint", request(60)));
    const a = JSON.parse(call("checkpoint", request(60, { needs: NEEDS })));
    const b = JSON.parse(call("checkpoint", request(60, { needs: NEEDS })));
    assert.deepEqual(b, a, "same request, same answer");
    assert.ok(a.trigger);
    assert.equal(figure(a), figure(plain));
    const low = JSON.parse(call("checkpoint", request(10, { needs: NEEDS })));
    console.log(
      `checkpoint 10: ${low.trigger?.name ?? "none"} (${low.triggerTried} tried); 60: ${a.trigger.name} (${a.triggerTried} tried); made: ${made.trigger.name}`,
    );
    const back = JSON.parse(call("checkpoint", request(60)));
    assert.equal(back.trigger, null, "a request without needs has none");
    assert.equal(back.skillGroups.length, plain.skillGroups.length);
  });

  it("never chooses a skill that needs a corpse, charges, a combo or the like, and answers the same twice", () => {
    for (const level of [31, 60, 90]) {
      const request = spirits(level, { needs: NEEDS, needsGate: GATE });
      const a = call("createBuild", request);
      assert.equal(call("createBuild", request), a, `level ${level}: same answer`);
      const b = JSON.parse(a);
      assert.ok(b.trigger, `level ${level}: a trigger`);
      // the skill alone as main skill: its own needs hold no gate code
      const alone = JSON.parse(
        call("createBuild", { className: "Witch", level, skill: b.trigger.id, supports: 0 }),
      );
      const needs = alone.skillUse?.needs ?? [];
      console.log(
        `level ${level}: ${b.trigger.name} (gem ${b.trigger.gemLevel}, figure ${Math.round(b.trigger.figure)}), needs [${needs}], tried ${b.triggerTried}`,
      );
      for (const code of needs) assert.ok(!GATE.includes(code), `${b.trigger.name} needs ${code}`);
    }
  });

  it("keeps the mark through a save and a load: the group is the trigger and no helper skill", () => {
    const made = JSON.parse(
      call("createBuild", spirits(60, { needs: NEEDS, needsGate: GATE, companions: true })),
    );
    assert.ok(made.trigger);
    const xml = pob.engine.call("exportBuild");
    pob.engine.call("loadBuild", xml);
    const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
    const group = loaded.skillGroups.at(-1);
    assert.equal(group.label, "Trigger skill");
    assert.equal(group.skills[0], made.trigger.name);
    assert.equal(group.companion, null, "not a helper skill");
    assert.equal(loaded.skillGroups.filter((g) => g.companion).length, made.companions.length);
    // an answer that lists the helper skills names it as the trigger, without its figure
    const again = JSON.parse(call("setCompanions", { exclude: [] }));
    assert.equal(again.trigger.id, made.trigger.id);
    assert.equal(again.trigger.name, made.trigger.name);
    assert.equal(again.trigger.gemLevel, made.trigger.gemLevel);
    assert.equal(again.trigger.figure, null);
    assert.ok(!again.companions.some((c) => c.id === made.trigger.id));
    assert.equal(again.skillGroups.at(-1).label, "Trigger skill", "still the last group");
  });
});
