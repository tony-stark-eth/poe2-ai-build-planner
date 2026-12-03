// Tests of the commands in lua/api.lua on the WebAssembly engine under Node (see engine/test.sh), on the three
// reference builds: loadBuild, setTree, setMainSkill and exportBuild against the numbers PoB2 gives under LuaJIT.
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

const read = (name) => readFileSync(join(reference, `${name}.xml`), "utf8");
const expected = (name) => JSON.parse(readFileSync(join(reference, `${name}.expected.json`), "utf8")).numbers;
const ten = (stats) => Object.fromEntries(Object.keys(expected(names[0])).map((k) => [k, stats[k]]));
const treeOf = (b) => ({
  className: b.className,
  ascendancyName: b.ascendancyName,
  level: b.level,
  nodes: b.nodes,
  attributeChoices: b.attributeChoices,
});

// Lowest id of an allocated node of the main tree that hangs on exactly one other allocated node and sits in no
// weapon set: taking it away leaves a connected tree.
const LEAF = `
function leaf()
  local best
  for id, node in pairs(build.spec.allocNodes) do
    local plain = node.type ~= "ClassStart" and node.type ~= "AscendClassStart" and node.type ~= "Mastery"
      and node.type ~= "Socket" and not node.ascendancyName and not node.isGrantedPassive
    if plain and node.allocMode == 0 and (not best or id < best) then
      local n = 0
      for _, l in ipairs(node.linked) do if l.alloc then n = n + 1 end end
      if n == 1 then best = id end
    end
  end
  return tostring(best)
end`;

describe("engine commands", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(LEAF, "=leaf");
  });

  for (const name of names) {
    describe(name, () => {
      let loaded;
      before(() => {
        loaded = pob.loadBuild(read(name));
      });

      it("loadBuild gives the numbers of PoB2 under LuaJIT", () => {
        assert.deepEqual(ten(loaded.stats), expected(name));
        // the 22 numbers, then DamageKind and MinionLimit, then the highest value of the four resistances
        assert.deepEqual(Object.keys(loaded.stats).length, 28);
      });

      it("loadBuild describes the build", () => {
        assert.ok(loaded.className.length > 0);
        assert.equal(loaded.level, 100);
        assert.ok(loaded.nodes.length > 50);
        assert.deepEqual(
          loaded.nodes,
          [...loaded.nodes].sort((a, b) => a - b),
        );
        assert.ok(loaded.skillGroups.length >= 1);
        assert.ok(loaded.mainSkillGroup >= 1 && loaded.mainSkillGroup <= loaded.skillGroups.length);
        for (const [i, g] of loaded.skillGroups.entries()) assert.equal(g.index, i + 1);
        for (const set of Object.values(loaded.weaponSetNodes))
          for (const id of set) assert.ok(loaded.nodes.includes(id), `weapon set node ${id} is allocated`);
      });

      it("loadBuild and setTree tell what PoB2's own point count needs", () => {
        const { extra, freeNodes } = loaded.points;
        assert.ok(Number.isFinite(extra) && extra >= 0);
        assert.deepEqual(
          freeNodes,
          [...freeNodes].sort((a, b) => a - b),
        );
        // PoB2's own numbers: maximum = 99 + quest points + ExtraPoints, and the same extra as the answer says
        const [used, , w1, w2, pobExtra, max] = pob.engine.call("countPoints").split(",").map(Number);
        assert.equal(pobExtra, extra);
        assert.equal(max, 99 + 24 + extra);
        assert.ok(used - Math.min(w1, w2) > 0);
        const r = pob.setTree(treeOf(loaded));
        assert.deepEqual(r.points, loaded.points);
      });

      it("setTree with the nodes just loaded changes nothing", () => {
        const r = pob.setTree(treeOf(loaded));
        assert.deepEqual(r.stats, loaded.stats);
        assert.deepEqual(r.unknownNodes, []);
        const again = pob.loadBuild(read(name));
        assert.deepEqual(again.weaponSetNodes, loaded.weaponSetNodes);
        assert.deepEqual(again.attributeChoices, loaded.attributeChoices);
      });

      it("setTree keeps the weapon sets and attribute choices", () => {
        pob.setTree(treeOf(loaded));
        // the state setTree left, not a fresh load: export it, read it back, compare the passive part
        const exported = pob.exportBuild();
        const reloaded = pob.loadBuild(exported);
        assert.deepEqual(reloaded.weaponSetNodes, loaded.weaponSetNodes);
        assert.deepEqual(reloaded.attributeChoices, loaded.attributeChoices);
        assert.deepEqual(reloaded.nodes, loaded.nodes);
      });

      it("taking a leaf node away and putting it back restores the numbers exactly", () => {
        pob.loadBuild(read(name));
        const leaf = Number(pob.engine.run("return leaf()", "=leaf"));
        assert.ok(Number.isInteger(leaf), `a leaf node was found (${leaf})`);
        const without = pob.setTree({ ...treeOf(loaded), nodes: loaded.nodes.filter((n) => n !== leaf) });
        assert.notDeepEqual(without.stats, loaded.stats, "the leaf matters to some number");
        const back = pob.setTree(treeOf(loaded));
        assert.deepEqual(back.stats, loaded.stats);
      });

      it("exportBuild then loadBuild gives the same build and numbers", () => {
        pob.loadBuild(read(name));
        const xml = pob.exportBuild();
        assert.match(xml, /^<\?xml|^<PathOfBuilding2/);
        const again = pob.loadBuild(xml);
        assert.deepEqual(again, loaded);
      });
    });
  }

  it("setMainSkill changes the damage on a build with several skill groups, and back", () => {
    let tried = 0;
    for (const name of names) {
      const loaded = pob.loadBuild(read(name));
      if (loaded.skillGroups.length < 2) continue;
      tried++;
      const other = loaded.skillGroups.find(
        (g) => g.index !== loaded.mainSkillGroup && g.enabled && g.skills.length > 0,
      );
      if (!other) continue;
      const changed = pob.setMainSkill(other.index);
      assert.notEqual(changed.TotalDPS, loaded.stats.TotalDPS, `${name}: group ${other.index}`);
      const restored = pob.setMainSkill(loaded.mainSkillGroup);
      assert.deepEqual(restored, loaded.stats);
      return;
    }
    assert.fail(`no build with a second usable skill group (${tried} builds had several groups)`);
  });

  it("setMainSkill refuses a group that does not exist", () => {
    pob.loadBuild(read(names[0]));
    assert.throws(() => pob.setMainSkill(0), /no skill group/);
    assert.throws(() => pob.setMainSkill(999), /no skill group/);
  });

  it("setTree refuses an unknown class", () => {
    const b = pob.loadBuild(read(names[0]));
    assert.throws(() => pob.setTree({ ...treeOf(b), className: "Nobody" }), /unknown class/);
  });

  // PoB2's copyTableSafe wrote into the original when it copied an attribute node (see api.lua); the memory in use
  // then grew about fourfold with every load, in about half of the engine starts.
  // PoB2 defines copyTableSafe itself while it starts; a correction that is loaded before that is silently replaced.
  it("the corrected copyTableSafe is the one in use, and no tree node was written into", () => {
    assert.match(pob.engine.run('return debug.getinfo(copyTableSafe, "S").source', "=which"), /api\.lua$/);
    pob.loadBuild(read(names[0]));
    const written = pob.engine.run(
      `local n = 0
       for _, node in pairs(build.spec.tree.nodes) do
         for _, option in pairs(type(node.options) == "table" and node.options or {}) do
           local list = type(option) == "table" and rawget(option, "modList")
           if type(list) == "table" and rawget(list, "_object") ~= nil then n = n + 1 end
         end
       end
       return tostring(n)`,
      "=written",
    );
    assert.equal(written, "0");
  });

  it("loading and changing a build again and again does not grow the memory", () => {
    const live = () => {
      pob.engine.run("collectgarbage()", "=gc");
      return pob.engine.luaKb() / 1024;
    };
    const b = pob.loadBuild(read(names[0]));
    const before = live();
    for (let i = 0; i < 6; i++) {
      pob.setTree(treeOf(b));
      pob.loadBuild(pob.exportBuild());
    }
    const after = live();
    assert.ok(
      after < before + 20,
      `live Lua memory went from ${before.toFixed(0)} to ${after.toFixed(0)} MB`,
    );
  });

  // PoB2 catches the errors of its frames and shows them as a prompt. A command must not go on and return the state of
  // an earlier call then; seen once under memory pressure ("not enough memory" inside a frame).
  it("a failure inside a PoB2 frame fails the command, and every command after it", async () => {
    const { pob: other } = await pobEngine({
      clone,
      manifest: JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8")),
    });
    const loaded = other.loadBuild(read(names[0]));
    other.engine.run('build.OnFrame = function() error("simulated failure in a frame", 0) end', "=break");
    assert.throws(() => other.setMainSkill(loaded.mainSkillGroup), /simulated failure in a frame/);
    assert.throws(() => other.loadBuild(read(names[0])), /state cannot be trusted/);
    assert.throws(() => other.setTree(treeOf(loaded)), /state cannot be trusted/);
    assert.throws(() => other.exportBuild(), /state cannot be trusted/);
  });
});
