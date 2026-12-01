// The same input must give the same bytes: Lua 5.2 seeds its string hash from the clock (`luai_makeseed`), so the order of `pairs`
// over string keys changed from one start of the engine to the next. Two bare engine starts with a different clock must iterate alike.
// Keys are invented.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLuaEngine } from "../../src/engine/host.ts";
import { loadFactory } from "../node/load.mjs";

const ORDER = `
local keys = {}
for i = 1, 60 do keys[#keys + 1] = "key" .. i .. "_" .. (i * 7919 % 101) end
local t = {}
for _, k in ipairs(keys) do t[k] = true end
local out = {}
for k in pairs(t) do out[#out + 1] = k end
return table.concat(out, ",")
`;

// `junk` bytes taken from the heap before the Lua state exists: the state's own address (part of the seed's mix) moves.
async function orderAt(now, junk = 0) {
  const realNow = Date.now;
  Date.now = () => now;
  try {
    const factory = await loadFactory();
    const wrapped = (options) => factory({ ...options, preRun: [(m) => junk && m._malloc(junk)] });
    const engine = await createLuaEngine(wrapped);
    return engine.run(ORDER, "=order");
  } finally {
    Date.now = realNow;
  }
}

describe("Lua hash seed", () => {
  it("iterates string keys in the same order at different clocks", async () => {
    const a = await orderAt(1_700_000_000_000);
    const b = await orderAt(1_700_000_123_000);
    const c = await orderAt(1_900_000_000_000);
    assert.equal(a.split(",").length, 60);
    assert.equal(b, a, "clock +123 s changed the order");
    assert.equal(c, a, "another clock changed the order");
  });
  it("iterates alike when the heap looks different at the start", async () => {
    assert.equal(await orderAt(1_700_000_000_000, 12345), await orderAt(1_700_000_000_000));
  });
  it("iterates alike at the same clock (control)", async () => {
    assert.equal(await orderAt(1_700_000_000_000), await orderAt(1_700_000_000_000));
  });
});
