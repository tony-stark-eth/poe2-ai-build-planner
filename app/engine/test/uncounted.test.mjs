// Tests of `uncounted` on the WebAssembly engine under Node: the lines PoB2's parser did not understand fully, on the
// reference builds and on a build with an invented node line and an invented item line that PoB2 cannot know.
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

const INVENTED_NODE = "Frobnicates the quux by 7%";
const INVENTED_ITEM = "Zorbles the flimflam";
// 20% increased maximum life is a line PoB2 knows; the invented text after it is what is left over
const PARTLY = "+5% to maximum life while the frobnicator hums";

const INVENTED_SOCKET = "Frobnicator Socket of the quux";
const INVENTED_FLASK = "Used when you are afflicted by quuxes";

const HELPERS = `
-- the second lowest allocated plain node becomes a jewel socket (PoB2's own type for isJewelSocket) with an invented line
function inventSocketLine()
  local first, second
  for id, node in pairs(build.spec.allocNodes) do
    if node.type == "Normal" and node.sd and node.sd[1] then
      if not first or id < first.id then first, second = node, first
      elseif not second or id < second.id then second = node end
    end
  end
  second.type = "Socket"
  second.sd = { "${INVENTED_SOCKET}" }
  build.spec.tree:ProcessStats(second)
  return second.dn or second.name
end
-- every equipped flask and charm gets an invented explicit line
function inventFlaskLine()
  local count = 0
  for _, slot in pairs(build.itemsTab.slots) do
    local old = build.itemsTab.items[slot.selItemId]
    if old and old.base and (old.base.flask or old.base.charm) then
      local item = new("Item"):Item(old.raw .. "\\n${INVENTED_FLASK}")
      build.itemsTab:AddItem(item, true)
      slot:SetSelItemId(item.id)
      count = count + 1
    end
  end
  return tostring(count)
end
-- an allocated node with text, its lines replaced by invented ones and parsed by PoB2's own tree code
function inventNodeLines()
  local best
  for id, node in pairs(build.spec.allocNodes) do
    if node.type == "Normal" and node.sd and node.sd[1] and (not best or id < best.id) then best = node end
  end
  best.sd = { "${INVENTED_NODE}", "${PARTLY}" }
  build.spec.tree:ProcessStats(best)
  return best.dn or best.name
end
-- the first equipped item gets an invented explicit line
function inventItemLine()
  for _, slotName in ipairs({ "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Weapon 1" }) do
    local slot = build.itemsTab.slots[slotName]
    local old = slot and build.itemsTab.items[slot.selItemId]
    if old then
      local item = new("Item"):Item(old.raw .. "\\n${INVENTED_ITEM}")
      build.itemsTab:AddItem(item, true)
      slot:SetSelItemId(item.id)
      return item.title or item.name
    end
  end
  error("no item")
end
`;

describe("uncounted", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  const uncounted = () => JSON.parse(pob.engine.call("uncounted")).lines;
  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
  });

  for (const name of names) {
    it(`${name}: well-formed lines, no duplicates, no recalculation`, () => {
      pob.loadBuild(readFileSync(join(reference, `${name}.xml`), "utf8"));
      const before = pob.engine.call("exportBuild");
      const lines = uncounted();
      console.log(
        `${name}: ${lines.length} uncounted (${lines.filter((l) => l.source === "node").length} node, ${lines.filter((l) => l.source === "item").length} item)`,
      );
      for (const l of lines) {
        assert.ok(["node", "item", "gem"].includes(l.source));
        assert.ok(l.name && l.line);
        assert.ok(l.part === undefined || (typeof l.part === "string" && l.line.includes(l.part)));
      }
      const keys = lines.map((l) => [l.source, l.name, l.line, l.part].join("\0"));
      assert.equal(new Set(keys).size, keys.length);
      assert.deepEqual(uncounted(), lines);
      assert.equal(pob.engine.call("exportBuild"), before);
    });
  }

  it("lists an invented node line and an invented item line, and the part PoB2 left over", () => {
    pob.loadBuild(readFileSync(join(reference, `${names[0]}.xml`), "utf8"));
    const node = pob.engine.run("return inventNodeLines()", "=node");
    const item = pob.engine.run("return inventItemLine()", "=item");
    const lines = uncounted();
    const mine = lines.filter((l) => l.line === INVENTED_NODE);
    assert.deepEqual(mine, [{ source: "node", name: node, line: INVENTED_NODE }]);
    const partly = lines.find((l) => l.line === PARTLY);
    assert.ok(partly, "the partly understood line is listed");
    assert.equal(partly.source, "node");
    assert.ok(partly.part && partly.part !== PARTLY, `part is a piece of the line: ${partly.part}`);
    const itemLine = lines.find((l) => l.line === INVENTED_ITEM);
    assert.ok(itemLine, "the item line is listed");
    assert.equal(itemLine.source, "item");
    assert.equal(itemLine.name, item);
  });

  it("leaves out flasks and charms", () => {
    pob.loadBuild(readFileSync(join(reference, `${names[0]}.xml`), "utf8"));
    assert.ok(
      Number(pob.engine.run("return inventFlaskLine()", "=flask")) > 0,
      "the build has flasks or charms",
    );
    const lines = uncounted();
    assert.equal(lines.filter((l) => l.line === INVENTED_FLASK).length, 0);
    // what PoB2 marks on flasks and charms of the build is not listed either
    assert.equal(lines.filter((l) => /^Used when|when Used$/.test(l.line)).length, 0);
  });

  it("leaves out the lines of a jewel socket node", () => {
    pob.loadBuild(readFileSync(join(reference, `${names[0]}.xml`), "utf8"));
    pob.engine.run("return inventSocketLine()", "=socket");
    assert.equal(uncounted().filter((l) => l.line === INVENTED_SOCKET).length, 0);
  });

  it("sends part only when it is a piece of the line itself", () => {
    for (const name of names) {
      pob.loadBuild(readFileSync(join(reference, `${name}.xml`), "utf8"));
      for (const l of uncounted())
        if (l.part !== undefined) assert.ok(l.line.includes(l.part), `${l.line} / ${l.part}`);
    }
  });
});
