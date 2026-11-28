-- The headline numbers of a calculation. Shared by the engine and by check.lua, which runs PoB2 under LuaJIT, so
-- that both sides print the numbers the same way.
local M = {}
M.keys = { "TotalDPS", "AverageDamage", "Life", "Mana", "EnergyShield", "Evasion", "Armour", "Str", "Dex", "Int" }

local function usable(v) return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge end

-- "CHECK Key=998.96666666666681" lines; a missing value is "nan".
function M.lines(o)
  local out = {}
  for _, k in ipairs(M.keys) do
    out[#out + 1] = usable(o[k]) and string.format("CHECK %s=%.17g", k, o[k]) or ("CHECK " .. k .. "=nan")
  end
  return table.concat(out, "\n")
end

-- {"TotalDPS":998.96666666666681,...}; a missing value is null.
function M.json(o)
  local out = {}
  for _, k in ipairs(M.keys) do
    out[#out + 1] = string.format('"%s":%s', k, usable(o[k]) and string.format("%.17g", o[k]) or "null")
  end
  return "{" .. table.concat(out, ",") .. "}"
end
return M
