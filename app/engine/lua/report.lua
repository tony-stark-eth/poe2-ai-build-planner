-- The headline numbers of a calculation. Shared by the engine and by check.lua, which runs PoB2 under LuaJIT, so
-- that both sides print the numbers the same way.
local M = {}
-- The ten numbers the LuaJIT comparison and the expected.json files of the reference builds are about.
M.keys = { "TotalDPS", "AverageDamage", "Life", "Mana", "EnergyShield", "Evasion", "Armour", "Str", "Dex", "Int" }
-- The fixed list of numbers every command returns ("stats"). Mirrored in src/engine/protocol.ts (STAT_KEYS).
M.stats = { "TotalDPS", "CombinedDPS", "AverageDamage", "Life", "Mana", "EnergyShield", "Spirit", "TotalEHP", "Armour",
  "Evasion", "FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "Ward", "ReqStr", "ReqDex", "ReqInt", "SpiritUnreserved" }

local function usable(v) return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge end

-- The minion's damage figure when the main skill is a minion skill: PoB2 puts it under output.Minion (its own sidebar shows
-- it in place of the skill's damage when the skill itself deals none), and TotalDPS/CombinedDPS stay 0. nil when there is none.
local function minionFigure(o)
  local m = (o or {}).Minion
  if type(m) ~= "table" then return nil end
  for _, k in ipairs({ "CombinedDPS", "TotalDPS" }) do
    if usable(m[k]) and m[k] > 0 then return m[k] end
  end
end

-- The value reported for a key: TotalDPS and CombinedDPS give the minion's figure when the skill's own figures are both 0.
-- A missing output (PoB2 calculated nothing) reads as an output without values: no function here indexes nil.
local function value(o, k)
  o = o or {}
  if k == "TotalDPS" or k == "CombinedDPS" then
    local own = (usable(o.TotalDPS) and o.TotalDPS > 0) or (usable(o.CombinedDPS) and o.CombinedDPS > 0)
    if not own then return minionFigure(o) or o[k] end
  end
  return o[k]
end

-- The damage figure of an output: the larger of TotalDPS and CombinedDPS (the minion's when the skill's own are 0); 0 if none.
function M.figure(o)
  local a, b = value(o, "TotalDPS"), value(o, "CombinedDPS")
  return math.max(usable(a) and a or 0, usable(b) and b or 0)
end

-- What the damage figure is: "per minion" when it is the minion's (the skill's own figures are both 0), "hit" when the
-- skill's own hit damage (TotalDPS) is above 0, "damage over time" when it has only damage over time (CombinedDPS or
-- TotalDot above 0 without a hit); nil when there is no figure.
function M.kind(o)
  o = o or {}
  local hit = usable(o.TotalDPS) and o.TotalDPS > 0
  local combined = usable(o.CombinedDPS) and o.CombinedDPS > 0
  if not hit and not combined and minionFigure(o) then return "per minion" end
  if hit then return "hit" end
  if combined or (usable(o.TotalDot) and o.TotalDot > 0) then return "damage over time" end
  return nil
end

-- PoB2's limit of active minions (output.ActiveMinionLimit) for a minion skill that has one above nothing; nil otherwise.
function M.minionLimit(o)
  o = o or {}
  local n = o.ActiveMinionLimit
  if M.kind(o) == "per minion" and usable(n) and n > 0 then return n end
  return nil
end

-- "CHECK Key=998.96666666666681" lines; a missing value is "nan".
function M.lines(o)
  local out = {}
  for _, k in ipairs(M.keys) do
    local v = value(o, k)
    out[#out + 1] = usable(v) and string.format("CHECK %s=%.17g", k, v) or ("CHECK " .. k .. "=nan")
  end
  return table.concat(out, "\n")
end

-- {"TotalDPS":998.96666666666681,...}; a missing value is null.
function M.json(o, keys)
  local out = {}
  for _, k in ipairs(keys or M.keys) do
    local v = value(o, k)
    out[#out + 1] = string.format('"%s":%s', k, usable(v) and string.format("%.17g", v) or "null")
  end
  if keys == M.stats then
    -- beside the numbers: what the damage figure is, and the minion limit of a minion skill
    local kind, limit = M.kind(o), M.minionLimit(o)
    out[#out + 1] = string.format('"DamageKind":%s', kind and string.format('"%s"', kind) or "null")
    out[#out + 1] = string.format('"MinionLimit":%s', limit and string.format("%.17g", limit) or "null")
    -- the highest value of each resistance: derived (PoB2 has no output of its own for it) as the capped value plus what is
    -- missing to the maximum, both of the same calculation (CalcDefence.lua: Missing<E>Resist = max(0, maximum - value))
    for _, e in ipairs({ "Fire", "Cold", "Lightning", "Chaos" }) do
      local have, missing = (o or {})[e .. "Resist"], (o or {})["Missing" .. e .. "Resist"]
      out[#out + 1] = string.format('"%sResistMax":%s', e,
        usable(have) and usable(missing) and string.format("%.17g", have + missing) or "null")
    end
  end
  return "{" .. table.concat(out, ",") .. "}"
end

-- ---- what the main skill needs and how it reaches enemies ----

-- Skill types (names of PoB2's SkillType) to the short codes of `needs`, in our own words. A name PoB2 does not know is skipped.
local NEEDS = {
  TargetsDestructibleCorpses = "corpse", TargetsDestructibleRareCorpses = "corpse", CanTargetUnusableCorpse = "corpse",
  SkillConsumesFreeze = "consumes freeze", SkillConsumesIgnite = "consumes ignite", SkillConsumesShock = "consumes shock",
  SkillConsumesBleeding = "consumes bleeding", SkillConsumesPoison = "consumes poison", SkillConsumesParried = "consumes parried",
  SkillConsumesDazed = "consumes dazed", ConsumesFullyBrokenArmour = "consumes broken armour",
  ConsumesCharges = "consumes charges", SkillConsumesPowerChargesOnUse = "consumes charges",
  SkillConsumesFrenzyChargesOnUse = "consumes charges", SkillConsumesEnduranceChargesOnUse = "consumes charges",
  RequiresCharges = "requires charges", ConsumesRage = "consumes rage", ConsumesInstillment = "consumes instillment",
  HasUsageCondition = "usage condition", Channel = "channel", ComboStacking = "combo", GainsStages = "stages",
  DetonatesAfterTime = "detonates after time", Detonator = "detonator", RequiresShield = "shield", RequiresBuckler = "shield", Warcry = "warcry",
}
local REACH = { Area = "area", Chains = "chain", Projectile = "projectile" }

local function sortedSet(set)
  local out = {}
  for k in pairs(set) do out[#out + 1] = k end
  table.sort(out)
  return out
end

-- What a main skill needs and how it reaches enemies, from its granted effect (skill types, cast time, description) and the
-- output of the calculation: { castTime = seconds | nil, cooldown = seconds | nil, reach = {...}, needs = {...},
-- description = text | nil }. `names` maps a skill type's number to its name (SkillTypeName). The cast time is the output's
-- own (1 / Speed) when PoB2 gives a usable speed, else the skill data's castTime.
function M.skillUse(effect, o, names)
  o = o or {}
  local reach, needs = {}, {}
  for t in pairs(effect.skillTypes or {}) do
    local name = names[t]
    if name and REACH[name] then reach[REACH[name]] = true end
    if name and NEEDS[name] then needs[NEEDS[name]] = true end
  end
  local castTime
  if usable(o.Speed) and o.Speed > 0 then
    castTime = 1 / o.Speed
  elseif usable(effect.castTime) and effect.castTime > 0 then
    castTime = effect.castTime
  end
  local description = effect.description
  return {
    castTime = castTime,
    cooldown = (usable(o.Cooldown) and o.Cooldown > 0) and o.Cooldown or nil,
    reach = sortedSet(reach), needs = sortedSet(needs),
    description = (type(description) == "string" and description ~= "") and description or nil,
  }
end
return M
