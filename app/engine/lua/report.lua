-- The headline numbers of a calculation. Shared by the engine and by check.lua, which runs PoB2 under LuaJIT, so
-- that both sides print the numbers the same way.
local M = {}
-- The ten numbers the LuaJIT comparison and the expected.json files of the reference builds are about.
M.keys = { "TotalDPS", "AverageDamage", "Life", "Mana", "EnergyShield", "Evasion", "Armour", "Str", "Dex", "Int" }
-- The fixed list of numbers every command returns ("stats"). Mirrored in src/engine/protocol.ts (STAT_KEYS).
M.stats = { "TotalDPS", "CombinedDPS", "AverageDamage", "Life", "Mana", "EnergyShield", "Spirit", "TotalEHP", "Armour",
  "Evasion", "FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "Ward", "ReqStr", "ReqDex", "ReqInt", "SpiritUnreserved" }

local function usable(v) return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge end

-- The damage figure of an output: the larger of TotalDPS and CombinedDPS; 0 if none.
function M.figure(o)
  local a, b = o.TotalDPS, o.CombinedDPS
  return math.max(usable(a) and a or 0, usable(b) and b or 0)
end

-- "CHECK Key=998.96666666666681" lines; a missing value is "nan".
function M.lines(o)
  local out = {}
  for _, k in ipairs(M.keys) do
    local v = o[k]
    out[#out + 1] = usable(v) and string.format("CHECK %s=%.17g", k, v) or ("CHECK " .. k .. "=nan")
  end
  return table.concat(out, "\n")
end

-- {"TotalDPS":998.96666666666681,...}; a missing value is null.
function M.json(o, keys)
  local out = {}
  for _, k in ipairs(keys or M.keys) do
    local v = o[k]
    out[#out + 1] = string.format('"%s":%s', k, usable(v) and string.format("%.17g", v) or "null")
  end
  return "{" .. table.concat(out, ",") .. "}"
end
return M
