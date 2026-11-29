// Tests of createBuild (a build from nothing): the same request, support gems, minion skills, leaving out support gems and the cost.
// Split from one long file so that node runs the parts in parallel; the helpers are in newbuild-helpers.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  app,
  call,
  classes,
  create,
  damage,
  pick,
  pob,
  SKIP,
  skills,
  usableIds,
} from "./newbuild-helpers.mjs";

describe("a build from nothing: support gems, minion skills, the same request, cost", { skip: SKIP }, () => {
  describe("skills that need a shield", () => {
    const cls = () => classes[0];
    const make = (skill, level, gear = true) =>
      create({ className: cls().name, level, skill: skill.id, gear });

    it("keep to the same request, the same gear and the round trip", () => {
      const skill = skills.find((s) => /shield/i.test(make(s, 60, false).skillDisabled ?? ""));
      const first = make(skill, 60);
      const second = make(skill, 60);
      assert.deepEqual(second.gear, first.gear);
      assert.deepEqual(second.stats, first.stats);
      const loaded = JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild")));
      assert.deepEqual(loaded.stats, second.stats);
    });
  });

  describe("support gems", () => {
    const sockets = (level) => (level < 30 ? 2 : level < 65 ? 3 : level < 85 ? 4 : 5);
    const tierCap = (level) => (level < 14 ? 1 : level < 30 ? 2 : level < 45 ? 3 : level < 65 ? 4 : 5);
    const withFigure = (cls, level, gemType) => pick(cls, level, gemType);

    it("are chosen by calculation, within the sockets and tiers of the level, and raise the figure", () => {
      const cls = classes[0];
      for (const gemType of ["Attack", "Spell"]) {
        for (const level of [10, 20, 60, 90]) {
          const skill = withFigure(cls, level, gemType);
          const plain = create({ className: cls.name, level, skill: skill.id });
          const b = create({ className: cls.name, level, skill: skill.id, supports: undefined });
          const where = `${skill.name} at ${level}`;
          assert.ok(
            b.supports.length > 0 && b.supports.length <= sockets(level),
            `${where}: ${b.supports.length} supports`,
          );
          for (const support of b.supports) {
            assert.ok(support.name, where);
            assert.ok(support.tier >= 1 && support.tier <= tierCap(level), `${where}: tier ${support.tier}`);
          }
          assert.equal(new Set(b.supports.map((x) => x.name)).size, b.supports.length);
          assert.ok(damage(b) > damage(plain), `${where}: ${damage(b)} is not above ${damage(plain)}`);
          assert.equal(b.skillDisabled, null, where);
        }
      }
    });

    it("give the same numbers on PoB2's cheap path and on the full calculation", () => {
      const cls = classes[0];
      for (const gemType of ["Attack", "Spell"]) {
        const b = create({
          className: cls.name,
          level: 60,
          skill: pick(cls, 60, gemType).id,
          supports: undefined,
        });
        assert.ok(b.supports.length > 0);
        const [cheap, full] = pob.engine.run("return cheapFigure()", "=cheap").split("|").map(Number);
        assert.equal(cheap, full);
        assert.equal(full, damage(b));
      }
    });

    it("are the same for the same request", () => {
      const r = {
        className: classes[1].name,
        level: 60,
        skill: pick(classes[1], 60, "Spell").id,
        supports: undefined,
      };
      const first = create(r);
      const second = create(r);
      assert.deepEqual(second.supports, first.supports);
      assert.deepEqual(second.stats, first.stats);
    });

    it("stay through exportBuild and loadBuild", () => {
      const cls = classes[0];
      const b = create({
        className: cls.name,
        level: 60,
        skill: pick(cls, 60, "Spell").id,
        supports: undefined,
        gear: false,
      });
      assert.ok(b.supports.length > 0);
      const xml = pob.engine.call("exportBuild");
      assert.equal((xml.match(/<Gem /g) ?? []).length, 1 + b.supports.length);
      const loaded = JSON.parse(pob.engine.call("loadBuild", xml));
      assert.deepEqual(loaded.stats, b.stats);
    });

    it("are as many as asked, none for 0, and none for a skill without a figure", () => {
      const cls = classes[0];
      const skill = pick(cls, 60, "Spell");
      assert.deepEqual(create({ className: cls.name, level: 60, skill: skill.id, supports: 0 }).supports, []);
      const one = create({ className: cls.name, level: 60, skill: skill.id, supports: 1 });
      assert.equal(one.supports.length, 1);
      const nothing = skills.find((s) => !usableIds.has(s.id));
      assert.ok(nothing);
      assert.deepEqual(
        create({ className: cls.name, level: 60, skill: nothing.id, supports: undefined }).supports,
        [],
      );
      assert.throws(
        () => create({ className: cls.name, level: 60, skill: skill.id, supports: -1 }),
        /supports must be/,
      );
      assert.throws(
        () => create({ className: cls.name, level: 60, skill: skill.id, supports: 1.5 }),
        /supports must be/,
      );
    });
  });

  describe("minion and totem skills", () => {
    it("lists more skills as usable than attacks and spells with a figure alone would", () => {
      const usable = skills.filter((s) => usableIds.has(s.id));
      assert.ok(usable.length > 100);
      assert.ok(
        usable.some((s) => s.gemType !== "Attack" && s.gemType !== "Spell"),
        "no skill of another kind",
      );
      assert.ok(
        usable.some((s) => s.tags.includes("minion")),
        "no minion skill",
      );
      assert.ok(usable.some((s) => s.tags.includes("totem") || s.gemType === "Totem"));
    });

    it("points the main active skill at the part with the figure, also after setMainSkill", () => {
      const cls = classes[0];
      let found = null;
      for (const skill of skills.filter(
        (x) => usableIds.has(x.id) && x.gemType !== "Attack" && x.gemType !== "Spell",
      )) {
        const b = create({ className: cls.name, level: 60, skill: skill.id });
        pob.engine.run("return firstPart()", "=first");
        if (+pob.engine.run("return figureNow()", "=figure") === 0 && damage(b) > 0) {
          found = skill;
          break;
        }
      }
      assert.ok(found, "no skill has its figure on a later part");
      const after = JSON.parse(pob.engine.call("setMainSkill", "1"));
      assert.ok(damage({ stats: after.stats }) > 0);
      assert.ok(+pob.engine.run("return figureNow()", "=figure") > 0);
    });
  });

  describe("leaving out support gems", () => {
    const request = () => {
      const cls = classes[0];
      return { className: cls.name, level: 60, skill: pick(cls, 60, "Attack").id, supports: undefined };
    };
    // setSupports lists the items in the order of PoB2's slot table, createBuild in the order it put them on
    const bySlot = (gear) => [...gear].sort((a, b) => a.slot.localeCompare(b.slot));

    it("gives the same supports and numbers as createBuild when nothing is left out", () => {
      const made = create(request());
      assert.ok(made.supports.length > 1);
      assert.ok(made.supports.every((x) => x.id && x.name));
      const again = call("setSupports", { exclude: [] });
      assert.deepEqual(again.supports, made.supports);
      assert.deepEqual(again.stats, made.stats);
      assert.deepEqual(bySlot(again.gear), bySlot(made.gear));
      assert.equal(again.level, made.level);
    });

    it("chooses again without the gem left out, keeps tree, gear and level, and costs", () => {
      const made = create(request());
      const path = pob.engine.run("return pathFromStart(4)", "=path").split(",").map(Number);
      call("setTree", {
        className: made.className,
        ascendancyName: made.ascendancyName,
        level: made.level,
        nodes: [...made.nodes, ...path],
        attributeChoices: {},
      });
      pob.engine.call("loadBuild", pob.engine.call("exportBuild"));
      const left = made.supports[0].id;
      const t0 = performance.now();
      const again = call("setSupports", { exclude: [left] });
      console.log(`setSupports: ${(performance.now() - t0).toFixed(0)} ms`);
      assert.ok(!again.supports.some((x) => x.id === left));
      assert.ok(again.supports.length > 0);
      assert.deepEqual([...again.nodes].sort(), [...made.nodes, ...path].sort());
      assert.deepEqual(bySlot(again.gear), bySlot(made.gear));
      assert.equal(again.level, made.level);
      assert.equal(again.skillGroups[0].skills.length, 1);
      // the choice is the same as the one of a build made with the same supports excluded would be: leaving out nothing
      // brings the first choice back
      const back = call("setSupports", { exclude: [] });
      assert.deepEqual(back.supports, made.supports);
      // the gear tier switch keeps the supports
      assert.deepEqual(
        call("setGearTier", { tier: "strong" }).supports.map((x) => x.id),
        back.supports.map((x) => x.id),
      );
    });

    it("with onlyIfBetter keeps a build as it is when nothing is better, and never lowers the figure", () => {
      // a fresh build, tree empty: the choice is the one createBuild made
      const made = create(request());
      const same = call("setSupports", { exclude: [], onlyIfBetter: true });
      assert.equal(same.changed, false);
      assert.deepEqual(same.supports, made.supports);
      assert.deepEqual(same.stats, made.stats);
      // the exported build holds the same gems
      const reloaded = JSON.parse(pob.engine.call("loadBuild", pob.engine.call("exportBuild")));
      assert.deepEqual(reloaded.stats, made.stats);

      // trees of several sizes, for an attack and a spell: the figure after is never lower; when the gems changed it is higher
      const rows = [];
      for (const gemType of ["Attack", "Spell"]) {
        for (const length of [6, 30]) {
          const cls = classes[0];
          const r = { className: cls.name, level: 60, skill: pick(cls, 60, gemType).id, supports: undefined };
          const first = create(r);
          const path = pob.engine.run(`return pathFromStart(${length})`, "=path").split(",").map(Number);
          const set = call("setTree", {
            className: first.className,
            ascendancyName: first.ascendancyName,
            level: first.level,
            nodes: [...first.nodes, ...path],
            attributeChoices: {},
          });
          pob.engine.call("loadBuild", pob.engine.call("exportBuild"));
          const t0 = performance.now();
          const after = call("setSupports", { exclude: [], onlyIfBetter: true });
          const ms = performance.now() - t0;
          const figureBefore = Math.max(set.stats.TotalDPS ?? 0, set.stats.CombinedDPS ?? 0);
          const figureAfter = damage(after);
          const where = `${gemType} with ${length} nodes`;
          assert.ok(figureAfter >= figureBefore, `${where}: ${figureAfter} is lower than ${figureBefore}`);
          if (after.changed) {
            assert.ok(figureAfter > figureBefore, `${where}: changed without a gain`);
            assert.notDeepEqual(
              after.supports.map((x) => x.id),
              first.supports.map((x) => x.id),
              where,
            );
          } else {
            assert.deepEqual(after.supports, first.supports, where);
            assert.deepEqual(after.stats, set.stats, where);
          }
          rows.push(
            `${where}: ${after.changed ? "changed" : "kept"}, ${figureBefore.toFixed(1)} -> ${figureAfter.toFixed(1)}, ${ms.toFixed(0)} ms`,
          );
        }
      }
      console.log(`setSupports onlyIfBetter\n${rows.join("\n")}`);
    });

    it("with onlyIfBetter takes the new choice when it is better, and says so", () => {
      // a build whose gems are poor (one that supports nothing here), so the greedy choice is the better one
      const support = pob.engine.run("return firstSupport()", "=support");
      const poor = create({ ...request(), supports: [support] });
      const better = call("setSupports", { exclude: [], onlyIfBetter: true });
      assert.equal(better.changed, true);
      assert.ok(damage(better) > damage(poor), `${damage(better)} is not above ${damage(poor)}`);
      assert.ok(better.supports.length > 0);
      // asking again changes nothing
      const again = call("setSupports", { exclude: [], onlyIfBetter: true });
      assert.equal(again.changed, false);
      assert.deepEqual(again.supports, better.supports);
      assert.deepEqual(again.stats, better.stats);
    });

    it("with onlyIfBetter never puts back a gem that is left out, whatever the figures say", () => {
      const r = request();
      const made = create(r);
      // leave out every gem the choice made: the best of the rest cannot beat it, and still none of them may come back
      const exclude = made.supports.map((x) => x.id);
      const forced = call("setSupports", { exclude, onlyIfBetter: true });
      assert.equal(forced.changed, true);
      assert.ok(!forced.supports.some((x) => exclude.includes(x.id)));
      // without the option the choice is the same
      const other = call("setSupports", { exclude });
      assert.deepEqual(other.supports, forced.supports);
      assert.ok(!("changed" in other));
    });

    it("refuses a build with real items and an unknown id, and changes nothing", () => {
      const xml = readFileSync(join(app, "engine", "reference", "mercenary-gemling-1.xml"), "utf8");
      pob.engine.call("loadBuild", xml);
      const real = pob.engine.call("exportBuild");
      assert.throws(() => call("setSupports", { exclude: [] }), /own items/);
      assert.equal(pob.engine.call("exportBuild"), real);
      const made = create(request());
      const before = pob.engine.call("exportBuild");
      assert.throws(() => call("setSupports", { exclude: ["no such gem"] }), /unknown support gem/);
      assert.throws(() => call("setSupports", { exclude: [request().skill] }), /not a support gem/);
      assert.equal(pob.engine.call("exportBuild"), before);
      assert.ok(made.supports.length > 0);
      create({ ...request(), gear: false });
      assert.throws(() => call("setSupports", { exclude: [] }), /no assumed gear/);
    });
  });

  describe("cost", () => {
    it("measures createBuild and the memory over ten calls", () => {
      const cls = classes[0];
      const r = { className: cls.name, level: 60, skill: pick(cls, 60, "Attack").id };
      for (let i = 0; i < 3; i++) create(r);
      pob.engine.run("collectgarbage() collectgarbage()", "=gc");
      const before = { wasm: pob.engine.memoryBytes(), lua: pob.engine.luaKb() };
      const times = [];
      for (let i = 0; i < 10; i++) {
        const t0 = performance.now();
        create(r);
        times.push(performance.now() - t0);
      }
      pob.engine.run("collectgarbage() collectgarbage()", "=gc");
      const after = { wasm: pob.engine.memoryBytes(), lua: pob.engine.luaKb() };
      const mb = (n) => (n / 1048576).toFixed(0);
      console.log(
        `createBuild with gear: ${(times.reduce((a, b) => a + b) / times.length).toFixed(0)} ms mean, ${Math.min(...times).toFixed(0)} to ${Math.max(...times).toFixed(0)} ms; wasm memory ${mb(before.wasm)} MB before, ${mb(after.wasm)} MB after ten calls; lua heap after a full collection ${(before.lua / 1024).toFixed(0)} MB before, ${(after.lua / 1024).toFixed(0)} MB after`,
      );
    });
  });
});
