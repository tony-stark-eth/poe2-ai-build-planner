-- Loads each named skill gem into a new build in headless PoB2 and calculates
-- it, to show that data made from generated templates loads and calculates.
-- Run from <clone>/src with luajit (gem-calc-check.sh does that in Docker).
--
-- env: GEMS  comma-separated granted effect ids (the skills["..."] keys)
--      BASE  optional build XML to add the gem to (else an empty level-1 build,
--            with a plain weapon of a type the skill names)
-- Output, one line per id:
--   ##CALC <id> <ok|error|nogem> <main skill id> <support used: yes|no|-> <TotalDPS> <CombinedDPS> <error>
-- An active gem is the only gem of its group; a support gem is tried under
-- the active gems in name order until one takes it (at most 60 tries).
-- Nothing here names a skill; the ids come from the caller.
package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
dofile("HeadlessWrapper.lua")

local function gemOf(id)
	for _, gem in pairs(build.data.gems) do
		if gem.grantedEffectId == id then
			return gem
		end
	end
end

local function levelOf(skill)
	local best
	for level in pairs(skill.levels or {}) do
		if level <= 20 and (not best or level > best) then
			best = level
		end
	end
	return best or 1
end

-- The base line of an item text. Up to PoB2's "same name base types" change
-- (upstream #2652) data.itemBases is keyed by the base's name; since then by
-- GGG's base type id, with the name in base.name, and where several bases
-- share the name PoB2 tells them apart by a "Base Type Id: <id>" line.
local function baseText(key, base)
	local name = base.name or key
	local same = build.data.itemBasesByName and build.data.itemBasesByName[name]
	if same and #same > 1 then
		return name .. "\nBase Type Id: " .. key
	end
	return name
end

-- A plain weapon of the first type the skill names (lowest level, then name,
-- then key), so that attack skills get a figure. Returns the base line(s).
local function weaponFor(skill)
	for _, wanted in ipairs({ "Bow", "Crossbow", "Spear", "One Hand Mace", "Two Hand Mace", "Staff", "Quarterstaff",
		"Talisman", "One Hand Sword", "Dagger", "Claw", "Flail", "One Hand Axe", "Two Hand Axe", "Two Hand Sword" }) do
		if skill.weaponTypes and skill.weaponTypes[wanted] then
			local best
			for key, base in pairs(build.data.itemBases) do
				if base.type == wanted and not base.hidden then
					local level = base.req and base.req.level or 0
					local name = base.name or key
					if not best or level < best.level or (level == best.level and (name < best.name
						or (name == best.name and key < best.key))) then
						best = { key = key, base = base, name = name, level = level }
					end
				end
			end
			return best and baseText(best.key, best.base)
		end
	end
end

local baseXml
if os.getenv("BASE") then
	local f = assert(io.open(os.getenv("BASE"), "rb"))
	baseXml = f:read("*a")
	f:close()
end

local function calc(text, weapon)
	if baseXml then
		-- A whole build (tree, items, its own groups); the gem comes as a new main group.
		loadBuildFromXML(baseXml, "base")
		weapon = nil
	else
		newBuild()
	end
	if weapon then
		build.itemsTab:CreateDisplayItemFromRaw("Rarity: NORMAL\n" .. weapon .. "\nQuality: 0")
		build.itemsTab:AddDisplayItem()
		runCallback("OnFrame")
	end
	build.skillsTab:PasteSocketGroup(text)
	build.mainSocketGroup = #build.skillsTab.socketGroupList
	build.buildFlag = true
	runCallback("OnFrame")
	local env = build.calcsTab.mainEnv
	local main = env and env.player.mainSkill
	local out = build.calcsTab.mainOutput or {}
	return main, out
end

-- Active gems to carry a support, by name.
local actives = {}
for _, gem in pairs(build.data.gems) do
	local skill = build.data.skills[gem.grantedEffectId]
	if skill and not skill.support and gem.name:match("^[ %a':]+$") then
		actives[#actives + 1] = gem
	end
end
table.sort(actives, function(a, b) return a.name < b.name end)

for id in (os.getenv("GEMS") or ""):gmatch("[^,%s]+") do
	local skill = build.data.skills[id]
	local gem = gemOf(id)
	if not skill or not gem then
		print(string.format("##CALC\t%s\tnogem\t-\t-\t-\t-\t%s", id, skill and "no gem (part of another gem)" or "no skill data"))
	else
		local ok, err = pcall(function()
			if not skill.support then
				local main, out = calc(string.format("skillId:%s %s %d/0  1", id, gem.name, levelOf(skill)), weaponFor(skill))
				print(string.format("##CALC\t%s\tok\t%s\t-\t%s\t%s\t", id,
					main and main.activeEffect.grantedEffect.id or "-", tostring(out.TotalDPS), tostring(out.CombinedDPS)))
			else
				local used, main, out = false
				for i = 1, math.min(#actives, 60) do
					local carrier = actives[i]
					local carrierSkill = build.data.skills[carrier.grantedEffectId]
					main, out = calc(string.format("skillId:%s %s %d/0  1\n%s 1/0  1",
						carrier.grantedEffectId, carrier.name, levelOf(carrierSkill), gem.name))
					for _, effect in ipairs(main and main.effectList or {}) do
						if effect.grantedEffect.id == id then
							used = true
						end
					end
					if used then
						break
					end
				end
				print(string.format("##CALC\t%s\tok\t%s\t%s\t%s\t%s\t", id,
					main and main.activeEffect.grantedEffect.id or "-", used and "yes" or "no",
					tostring(out and out.TotalDPS), tostring(out and out.CombinedDPS)))
			end
		end)
		if not ok then
			print(string.format("##CALC\t%s\terror\t-\t-\t-\t-\t%s", id, (tostring(err):gsub("[\t\n]", " "))))
		end
	end
end
