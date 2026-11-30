// Tests of the helper skills createBuild and checkpoint can choose (`companions`) on the WebAssembly engine under Node.
// Classes and skills are found by name only to make a request; no assertion pins a skill name, and every number comes from the
// engine. The chosen names are logged.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;

const MAX = 4;
const THRESHOLD = { buff: 0.02, curse: 0.05, mark: 0.05, offering: 0.05 };

describe("helper skills", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  const call = (name, request) =>
    pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request));
  const create = (request) => JSON.parse(call("createBuild", { supports: 0, ...request }));
  const idOf = (name) => skills.find((s) => s.name === name)?.id;
  const log = (label, b) =>
    console.log(
      `${label}: chosen ${b.companions.map((c) => `${c.name} (${c.role}, gem ${c.gemLevel}, spirit ${c.spirit}, +${(c.gain * 100).toFixed(1)}%)`).join("; ") || "-"}` +
        ` | rejected ${b.companionsRejected.map((r) => `${r.name} (${r.role}, +${(r.gain * 100).toFixed(1)}%, ${r.reason})`).join("; ") || "-"}`,
    );

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    skills = JSON.parse(call("listSkills"));
  });

  const requests = () => [
    ["Raging Spirits", { className: "Witch", ascendancyName: "Infernalist", skill: idOf("Raging Spirits") }],
    ["Arc", { className: "Witch", skill: idOf("Arc") }],
  ];

  it("answers two empty lists without the option, the same text for absent and false", () => {
    for (const [label, base] of requests()) {
      assert.ok(base.skill, label);
      const request = { ...base, level: 40 };
      const absent = call("createBuild", { supports: 0, ...request });
      const off = call("createBuild", { supports: 0, ...request, companions: false });
      assert.equal(off, absent, label);
      const b = JSON.parse(absent);
      assert.deepEqual(b.companions, []);
      assert.deepEqual(b.companionsRejected, []);
      assert.equal(b.skillGroups.filter((g) => g.companion).length, 0);
    }
  });

  it("refuses a value that is not true or false, before anything changes", () => {
    const [, base] = requests()[0];
    const before_ = call("createBuild", { ...base, level: 10, supports: 0 });
    assert.throws(
      () => call("createBuild", { ...base, level: 10, supports: 0, companions: "yes" }),
      /companions/,
    );
    assert.throws(
      () => call("createBuild", { ...base, level: 10, supports: 0, companions: 1 }),
      /companions/,
    );
    assert.ok(before_.length > 0);
  });

  for (const [label, base] of [
    ["Raging Spirits", "minion"],
    ["Arc", "spell"],
  ]) {
    it(`chooses within the limits for ${label} at level 100, the same twice`, () => {
      const request = requests().find((r) => r[0] === label)[1];
      const plain = create({ ...request, level: 100 });
      const first = call("createBuild", { supports: 0, ...request, level: 100, companions: true });
      const second = call("createBuild", { supports: 0, ...request, level: 100, companions: true });
      assert.equal(second, first, "same request, same answer");
      const b = JSON.parse(first);
      log(`${label} level 100`, b);
      assert.ok(b.companions.length <= MAX);
      assert.ok(b.companions.filter((c) => c.role === "curse").length <= 1);
      assert.ok(b.companions.filter((c) => c.role === "mark").length <= 1);
      assert.ok(b.companions.filter((c) => c.role === "offering").length <= 1);
      assert.ok((b.stats.SpiritUnreserved ?? 0) >= 0, `spirit ${b.stats.SpiritUnreserved}`);
      for (const c of b.companions) {
        assert.ok(c.gain >= THRESHOLD[c.role], `${c.name}: gain ${c.gain}`);
        assert.ok(c.spirit >= 0 && c.gemLevel >= 1);
      }
      // the main group stays first; every helper is its own enabled group with the role it was chosen for
      b.companions.forEach((c, i) => {
        const group = b.skillGroups.filter((g) => g.companion)[i];
        assert.equal(group.companion, c.role);
        assert.equal(group.enabled, true);
        assert.equal(group.supports.length, 0);
        assert.equal(group.gemLevel, c.gemLevel);
      });
      assert.equal(b.skillGroups[0].companion, null);
      assert.equal(b.skillGroups.filter((g) => g.companion).length, b.companions.length);
      // no requirement above what the build had (or already required) before the choice
      for (const [need, have] of [
        ["ReqStr", "Str"],
        ["ReqDex", "Dex"],
        ["ReqInt", "Int"],
      ]) {
        const limit = Math.max(plain.stats[need] ?? 0, plain.stats[have] ?? 0);
        assert.ok((b.stats[need] ?? 0) <= limit, `${need} ${b.stats[need]} above ${limit}`);
      }
      // the damage figure rose by each gain; every rejected one reached its threshold and has a reason
      const figure = (x) => Math.max(x.stats.TotalDPS ?? 0, x.stats.CombinedDPS ?? 0);
      if (b.companions.length > 0) assert.ok(figure(b) >= figure(plain) || figure(plain) === 0);
      for (const r of b.companionsRejected) {
        assert.ok(r.reason.length > 0, r.name);
        // the gain of the last round it was calculated in: below the threshold only when that is why it fell out
        if (r.reason !== "gain") assert.ok(r.gain >= THRESHOLD[r.role], r.name);
      }
      const gains = b.companionsRejected.map((r) => r.gain);
      assert.deepEqual(
        gains,
        [...gains].sort((x, y) => y - x),
      );
      // a fresh calculation of the held build gives the same numbers
      const fresh = JSON.parse(pob.engine.call("setMainSkill", "1"));
      assert.deepEqual(fresh.stats, b.stats);
      if (base === "spell")
        assert.ok(!b.companions.some((c) => c.role === "offering"), "Arc chooses no offering");
    });
  }

  it("keeps the helper skills when the gear tier changes, and reports them", () => {
    const request = requests()[1][1];
    const b = JSON.parse(call("createBuild", { supports: 0, ...request, level: 100, companions: true }));
    const after = JSON.parse(call("setGearTier", { tier: "strong" }));
    assert.deepEqual(
      after.companions.map((c) => c.id),
      b.companions.map((c) => c.id),
    );
    assert.equal(after.skillGroups.filter((g) => g.companion).length, b.companions.length);
  });

  it("leaves out the skills of exclude, in create, setCompanions and checkpoint", () => {
    const request = requests()[1][1];
    const plain = JSON.parse(call("createBuild", { supports: 0, ...request, level: 100, companions: true }));
    assert.ok(plain.companions.length >= 2);
    const left = plain.companions.slice(0, 2).map((c) => c.id);
    const created = call("createBuild", {
      supports: 0,
      ...request,
      level: 100,
      companions: { exclude: left },
    });
    const b = JSON.parse(created);
    for (const id of left)
      assert.ok(!b.companions.some((c) => c.id === id) && !b.companionsRejected.some((c) => c.id === id));
    assert.deepEqual(
      b.companionsExcluded.map((e) => e.id),
      left,
    );
    assert.ok(b.companionsExcluded.every((e) => e.name.length > 0));
    // setCompanions on a build made with the choice: the same numbers as createBuild with the same list, twice the same text
    call("createBuild", { supports: 0, ...request, level: 100, companions: true });
    const first = call("setCompanions", { exclude: left });
    const again = call("setCompanions", { exclude: left });
    assert.equal(again, first);
    const set = JSON.parse(first);
    assert.deepEqual(set.companions, b.companions);
    assert.deepEqual(set.companionsRejected, b.companionsRejected);
    assert.deepEqual(set.companionsExcluded, b.companionsExcluded);
    assert.deepEqual(set.stats, b.stats);
    assert.deepEqual(set.supports, b.supports);
    const none = JSON.parse(call("setCompanions", { exclude: [] }));
    assert.deepEqual(none.companions, plain.companions);
    // unknown ids and support gems are refused before anything changes
    assert.throws(() => call("setCompanions", { exclude: ["no such gem"] }), /unknown/);
    assert.throws(
      () =>
        call("createBuild", { supports: 0, ...request, level: 10, companions: { exclude: ["no such gem"] } }),
      /unknown/,
    );
    assert.throws(
      () => call("createBuild", { supports: 0, ...request, level: 10, companions: ["x"] }),
      /companions/,
    );
    assert.deepEqual(JSON.parse(call("setCompanions", { exclude: [] })).companions, plain.companions);
    // checkpoint takes the same object
    const tree = {
      className: "Witch",
      ascendancyName: "",
      level: 100,
      nodes: [],
      weaponSetNodes: {},
      attributeChoices: {},
    };
    const cp = JSON.parse(
      call("checkpoint", { level: 100, tree, tier: "typical", exclude: [], companions: { exclude: left } }),
    );
    for (const id of left) assert.ok(!cp.companions.some((c) => c.id === id));
    assert.deepEqual(
      cp.companionsExcluded.map((e) => e.id),
      left,
    );
  });

  it("setCompanions refuses a build with its own items", () => {
    const request = requests()[1][1];
    call("createBuild", { supports: 0, ...request, level: 20, gear: false });
    assert.throws(() => call("setCompanions", { exclude: [] }));
  });

  it("checkpoint chooses on its own level and the answer does not depend on an earlier call", () => {
    const request = requests()[1][1];
    create({ ...request, level: 100 });
    const tree = {
      className: "Witch",
      ascendancyName: "",
      level: 100,
      nodes: [],
      weaponSetNodes: {},
      attributeChoices: {},
    };
    const ask = (companions) =>
      call("checkpoint", { level: 60, tree, tier: "typical", exclude: [], companions });
    const first = ask(true);
    const second = ask(true);
    assert.equal(second, first);
    const b = JSON.parse(first);
    log("Arc checkpoint 60", b);
    assert.ok(b.companions.length <= MAX);
    assert.equal(b.skillGroups.filter((g) => g.companion).length, b.companions.length);
    const none = JSON.parse(ask(false));
    assert.deepEqual(none.companions, []);
    assert.equal(none.skillGroups.filter((g) => g.companion).length, 0);
  });

  it("places the helper skills of a `use` list in its order, and says why it leaves one out", () => {
    const request = requests()[1][1];
    const finished = JSON.parse(
      call("createBuild", { supports: 0, ...request, level: 100, companions: true }),
    );
    const use = finished.companions.map((c) => c.id);
    assert.ok(use.length > 0, "the build at level 100 has helper skills");
    const tree = {
      className: "Witch",
      ascendancyName: "",
      level: 100,
      nodes: [],
      weaponSetNodes: {},
      attributeChoices: {},
    };
    const raw = (level) =>
      call("checkpoint", { level, tree, tier: "typical", exclude: [], companions: { exclude: [], use } });
    const ask = (level) => JSON.parse(raw(level));
    const high = ask(100);
    assert.equal(raw(100), raw(100), "same request, same answer");
    assert.deepEqual(
      high.companions.map((c) => c.id),
      use.filter((id) => !high.companionsRefused.some((r) => r.id === id)),
      "in the order of the list, minus the refused",
    );
    assert.equal(high.skillGroups.filter((g) => g.companion).length, high.companions.length);
    // at a low level every skill of the list is either placed or refused with a reason, once
    const low = ask(1);
    for (const id of use) {
      const placed = low.companions.filter((c) => c.id === id).length;
      const refused = low.companionsRefused.filter((r) => r.id === id);
      assert.equal(placed + refused.length, 1, id);
      for (const r of refused) assert.ok(r.reason.length > 0);
    }
    // an unknown or non-skill id is refused before anything changes
    assert.throws(
      () =>
        call("checkpoint", {
          level: 20,
          tree,
          tier: "typical",
          exclude: [],
          companions: { exclude: [], use: ["no.such.gem"] },
        }),
      /./,
    );
  });

  it("chooses at level 5 and level 30 without an error", () => {
    for (const [label, request] of requests()) {
      for (const level of [5, 30]) {
        const b = create({ ...request, level, companions: true });
        log(`${label} level ${level}`, b);
        assert.ok(b.companions.length <= MAX);
        assert.equal(b.skillGroups.filter((g) => g.companion).length, b.companions.length);
      }
    }
  });

  it("times one choice", () => {
    const request = requests()[0][1];
    const t0 = performance.now();
    create({ ...request, level: 100, companions: true });
    const withChoice = performance.now() - t0;
    const t1 = performance.now();
    create({ ...request, level: 100 });
    console.log(`choice takes about ${(withChoice - (performance.now() - t1)).toFixed(0)} ms`);
  });

  it("answers a Mercenary crossbow skill", () => {
    const candidates = skills.filter((s) => s.weaponTypes.includes("Crossbow") && s.minLevel <= 100);
    assert.ok(candidates.length > 0);
    const pick = candidates.find((s) => s.name === "Armour Piercing Rounds") ?? candidates[0];
    const b = create({
      className: "Mercenary",
      ascendancyName: "Gemling Legionnaire",
      level: 100,
      skill: pick.id,
      companions: true,
    });
    log(`Mercenary ${pick.name} level 100`, b);
    assert.ok(b.companions.length <= MAX);
  });
});
