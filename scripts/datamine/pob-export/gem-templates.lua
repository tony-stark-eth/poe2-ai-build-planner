-- Writes skill template entries (src/Export/Skills/*.txt) for every skill gem
-- of the game files that PoB2's templates do not hold yet, so that PoB2's own
-- Scripts/skills.lua then makes data for it. Runs inside the exporter harness:
--
--   POBX_GEMS_MODE=write run.sh <clone> <raw> /harness/gem-templates.lua skills
--
-- Options (environment, passed on by run.sh):
--   POBX_GEMS_MODE   report (default): print what would be written, change nothing
--                    write: insert the entries into the clone's template files
--   POBX_GEMS_ONLY   comma-separated GemEffects ids: only these gems (rehearsal)
--   POBX_GEMS_ALL    1: also gems that look unreleased (see `released` below)
--
-- Output lines on stdout, one per gem effect:
--   ##NEW <file> <gemEffectId> <grantedId,...> <flags per set> <hint for a person or ->
--   ##SKIP <reason> <gemEffectId> <grantedId,...>
--   ##HAS <file> <gemEffectId> <grantedId> <main|extra> <released|unreleased> <unused|->   (gems the templates hold)
--
-- What the generated entry holds is only what follows from the tables:
-- #skill, one #set per stat set whose label is not "Hidden" (the convention of
-- every hand-written entry), #flags from the skill types (see `inferFlags`),
-- #mods and #skillEnd. Hand-written parts (statMap blocks, #baseMod, addFlags,
-- preDamageFunc and the like) stay a task for a person; PoB2's global stat
-- map still reads the stats that it knows.
--
-- The entries are written into a PoB2 clone only. Nothing here names a skill.

local MODE = os.getenv("POBX_GEMS_MODE") or "report"
local ALL = os.getenv("POBX_GEMS_ALL") == "1"
local ONLY
if (os.getenv("POBX_GEMS_ONLY") or "") ~= "" then
	ONLY = {}
	for id in os.getenv("POBX_GEMS_ONLY"):gmatch("[^,%s]+") do
		ONLY[id] = true
	end
end

-- The template files Scripts/skills.lua reads, in its order.
local FILES = { "act_str", "act_dex", "act_int", "other", "minion", "spectre", "sup_str", "sup_dex", "sup_int" }

local function set(list)
	local out = {}
	for _, row in ipairs(list or {}) do
		out[row.Id] = true
	end
	return out
end

---------------------------------------------------------------------------
-- Template files as they stand
---------------------------------------------------------------------------

-- Per file: the lines, and per entry its id, the first line of its head
-- (directives like #from that stand right before #skill) and its #skillEnd.
local templates = {}
local present = {} -- granted effect id -> file

local HEAD_DIRECTIVES = { from = true, noGem = true, minionList = true, addSkillTypes = true, hideFromSideBar = true }

for _, file in ipairs(FILES) do
	local lines = {}
	for line in io.lines("Skills/" .. file .. ".txt") do
		lines[#lines + 1] = line
	end
	local f = io.open("Skills/" .. file .. ".txt", "rb")
	local text = f:read("*a")
	f:close()
	local entries = {}
	local open
	for i, line in ipairs(lines) do
		local spec, args = line:match("^#(%a+) ?(.*)")
		if spec == "skill" then
			local head = i
			while head > 1 do
				local prev = lines[head - 1]:match("^#(%a+)")
				if prev and HEAD_DIRECTIVES[prev] then
					head = head - 1
				else
					break
				end
			end
			open = { id = args:match("^(%S+)"), head = head, first = i }
		elseif spec == "skillEnd" and open then
			open.last = i
			entries[#entries + 1] = open
			present[open.id] = present[open.id] or file
			open = nil
		end
	end
	templates[file] = { lines = lines, entries = entries, finalNewline = text:sub(-1) == "\n" }
end

---------------------------------------------------------------------------
-- Gems in the tables
---------------------------------------------------------------------------

-- Same filter as Scripts/skillGemList.lua: test, placeholder and "DNT" gems.
local function unused(skillGem, gemEffect)
	local granted = gemEffect.GrantedEffect
	if gemEffect.Id:match("Unknown") or gemEffect.Id:match("Unusable") or gemEffect.Id:match("Playtest")
		or skillGem.BaseItemType.Name:match("DNT")
		or (granted and granted.ActiveSkill and granted.ActiveSkill.DisplayName:match("DNT")) then
		return true
	end
	for _, v in ipairs(skillGem.GemEffects) do
		if v.Description and v.Description:lower():match("dnt%-unused") then
			return true
		end
	end
	if granted and granted.ActiveSkill and granted.ActiveSkill.Description
		and granted.ActiveSkill.Description:lower():match("dnt%-unused") then
		return true
	end
	return false
end

-- A gem that can drop has a row of recommended supports (active) or a row in
-- SupportGems (support); skillGemList.lua uses the first test for its
-- "Potentially Disabled" list. Not proof, only the best sign the tables give.
local function released(skillGem)
	if skillGem.IsSupport then
		return dat("SupportGems"):GetRow("SkillGem", skillGem) ~= nil
	end
	return dat("SkillGemSupports"):GetRow("ActiveGem", skillGem) ~= nil
end

local function colourFile(skillGem)
	if skillGem.IsSupport then
		return ({ "sup_str", "sup_dex", "sup_int" })[skillGem.GemColour] or "other"
	end
	if skillGem.Str >= 50 and skillGem.Dex < 50 and skillGem.Int < 50 then
		return "act_str"
	elseif skillGem.Dex >= 50 and skillGem.Str < 50 and skillGem.Int < 50 then
		return "act_dex"
	elseif skillGem.Int >= 50 and skillGem.Str < 50 and skillGem.Dex < 50 then
		return "act_int"
	end
	return "other"
end

local function statSetsOf(granted)
	local list = {}
	local function add(statSet)
		if statSet and not (statSet.LabelType and statSet.LabelType.Id == "Hidden") then
			list[#list + 1] = statSet
		end
	end
	add(granted.GrantedEffectStatSets)
	for _, statSet in ipairs(granted.AdditionalStatSets or {}) do
		add(statSet)
	end
	if #list == 0 and granted.GrantedEffectStatSets then
		-- Every set is hidden: keep the first, PoB2 needs one set.
		list[1] = granted.GrantedEffectStatSets
	end
	return list
end

local function setStats(statSet)
	local stats = {}
	for _, s in ipairs(statSet.ImplicitStats or {}) do stats[s.Id] = true end
	for _, s in ipairs(statSet.ConstantStats or {}) do stats[s.Id] = true end
	local levels = dat("GrantedEffectStatSetsPerLevel"):GetRowList("GrantedEffectStatSets", statSet) or {}
	if levels[1] then
		for _, s in ipairs(levels[1].FloatStats or {}) do stats[s.Id] = true end
		for _, s in ipairs(levels[1].AdditionalStats or {}) do stats[s.Id] = true end
		for _, s in ipairs(levels[1].AdditionalBooleanStats or {}) do stats[s.Id] = true end
	end
	return stats
end

-- #flags of an active skill's stat set. The rules follow what the maintainers
-- wrote for the skills PoB2 holds (measured on its templates: the whole set of
-- flags agrees for about half of the sets, the flags attack, spell, melee,
-- projectile, minion and totem for about four in five). The hand-written
-- flags are not consistent among themselves, so no rule reaches all of them.
local function inferFlags(granted, statSet)
	local active = granted.ActiveSkill
	if not active then
		return {}
	end
	local T, C, S = set(active.SkillTypes), set(active.StatContextFlags), setStats(statSet)
	local label = statSet.LabelType and statSet.LabelType.Id or ""
	local f = {}
	local persistent = T.Persistent and T.HasReservation
	if T.CrossbowAmmoSkill then
		return {}
	end
	if persistent and not (T.CreatesMinion or T.Aura) then
		return {}
	end
	if persistent and T.Aura then
		return { "spell", "area", "aura" }
	end
	if (C.AttackHit or T.Attack) and not T.Buff then
		f.attack = true
	elseif (T.Spell and not T.Buff and T.Damage) or T.AreaSpell
		or (T.CreatesMinion and not T.Companion and not T.Offering and not T.Triggered) then
		f.spell = true
	end
	if T.SummonsAttackTotem then
		f.attack = true
	end
	if f.attack and T.Melee then
		f.melee = true
	end
	if T.Projectile then
		f.projectile = true
	end
	local projectileLabel = { Projectile = true, ProjectileHideDescription = true, Arrow = true, Spear = true, [""] = true }
	if T.Area and not (f.projectile and projectileLabel[label]) then
		f.area = true
	end
	if T.Duration and S.base_skill_effect_duration then
		f.duration = true
	end
	if T.CreatesMinion then
		f.minion = true
	end
	if T.Channel and f.attack then
		f.channelRelease = true
	end
	if T.SummonsTotem or T.UsedByTotem then
		f.totem = true
	end
	if T.Chains and S.number_of_chains then
		f.chaining = true
	end
	if T.Warcry then
		f.warcry = true
	end
	if T.NonWeaponAttack and T.UseGlobalStats then
		f.attack = nil
		f.nonWeaponAttack = true
	end
	if S.replace_off_hand_unarmed_attack_stats_with_shield_type then
		f.shieldAttack = true
	end
	if T.AppliesCurse then
		f.curse = true
	end
	-- The order that agrees with most hand-written #flags lines (89 % of them).
	local order = { "attack", "spell", "warcry", "nonWeaponAttack", "aura", "minion", "projectile", "area", "melee",
		"shieldAttack", "channelRelease", "totem", "chaining", "duration", "curse" }
	local out = {}
	for _, name in ipairs(order) do
		if f[name] then
			out[#out + 1] = name
		end
	end
	return out
end

-- Skills a passive node grants: PoB2 marks them "#from tree" (all but one of
-- the entries it holds follow this). Skills that only items grant carry
-- "#from item" in about 90 of 150 cases where the tables would suggest it
-- (gem tier 0), so that one is left to a person and only reported.
local grantedByTree = {}
for node in dat("PassiveSkills"):Rows() do
	local gem = node.GrantedSkill
	for _, effect in ipairs(gem and gem.GemEffects or {}) do
		if effect.GrantedEffect then
			grantedByTree[effect.GrantedEffect.Id] = true
		end
		for _, extra in ipairs(effect.AdditionalGrantedEffects or {}) do
			grantedByTree[extra.Id] = true
		end
	end
end

local function entryText(granted)
	local lines = { "#skill " .. granted.Id }
	if grantedByTree[granted.Id] then
		table.insert(lines, 1, "#from tree")
	end
	local flagsText = {}
	for _, statSet in ipairs(statSetsOf(granted)) do
		lines[#lines + 1] = "#set " .. statSet.Id
		if not granted.IsSupport then
			local flags = inferFlags(granted, statSet)
			lines[#lines + 1] = (#flags > 0) and ("#flags " .. table.concat(flags, " ")) or "#flags"
			flagsText[#flagsText + 1] = table.concat(flags, " ")
		end
		lines[#lines + 1] = "#mods"
	end
	lines[#lines + 1] = "#skillEnd"
	return lines, table.concat(flagsText, ";")
end

---------------------------------------------------------------------------
-- What is missing, and where it goes
---------------------------------------------------------------------------

local plans = {} -- per file: list of { key, lines, after }
local seen = {}
local counts = { new = 0, skipped = 0, has = 0 }

local function sortKey(file, skillGem, gemEffect)
	if file:match("^sup_") then
		return gemEffect.GrantedEffect.Id:lower()
	end
	local granted = gemEffect.GrantedEffect
	local name = gemEffect.Name ~= "" and gemEffect.Name
		or (granted.ActiveSkill and granted.ActiveSkill.DisplayName) or skillGem.BaseItemType.Name
	return name:lower()
end

-- Sort keys of the entries that stand in the files, from the gems they belong to.
local keyOf = {}

for skillGem in dat("SkillGems"):Rows() do
	for _, gemEffect in ipairs(skillGem.GemEffects) do
		local granted = gemEffect.GrantedEffect
		if granted and not seen[gemEffect.Id] then
			seen[gemEffect.Id] = true
			local list = { granted }
			for _, extra in ipairs(gemEffect.AdditionalGrantedEffects or {}) do
				list[#list + 1] = extra
			end
			local ids, missing, file = {}, {}, nil
			for i, g in ipairs(list) do
				ids[#ids + 1] = g.Id
				if present[g.Id] then
					file = file or present[g.Id]
					print(string.format("##HAS\t%s\t%s\t%s\t%s\t%s\t%s", present[g.Id], gemEffect.Id, g.Id, i == 1 and "main" or "extra",
						released(skillGem) and "released" or "unreleased", unused(skillGem, gemEffect) and "unused" or "-"))
					counts.has = counts.has + 1
				else
					missing[#missing + 1] = g
				end
			end
			local key = sortKey(file or colourFile(skillGem), skillGem, gemEffect)
			for _, g in ipairs(list) do
				if present[g.Id] and not keyOf[g.Id] then
					keyOf[g.Id] = key
				end
			end
			if #missing > 0 and (not ONLY or ONLY[gemEffect.Id]) then
				local reason
				if unused(skillGem, gemEffect) then
					reason = "unused"
				elseif not ALL and not released(skillGem) then
					reason = "unreleased"
				end
				if reason then
					print(string.format("##SKIP\t%s\t%s\t%s", reason, gemEffect.Id, table.concat(ids, ",")))
					counts.skipped = counts.skipped + 1
				else
					file = file or colourFile(skillGem)
					local block, flagsAll = {}, {}
					for _, g in ipairs(missing) do
						local lines, flags = entryText(g)
						for _, l in ipairs(lines) do block[#block + 1] = l end
						block[#block + 1] = ""
						flagsAll[#flagsAll + 1] = flags
						present[g.Id] = file
					end
					-- A gem whose main effect stands already: its new parts go right after it.
					local after = (missing[1] ~= granted) and granted.Id or nil
					plans[file] = plans[file] or {}
					table.insert(plans[file], { key = key, lines = block, after = after, gem = gemEffect.Id })
					local hint = (not skillGem.IsSupport and skillGem.Tier == 0 and not grantedByTree[granted.Id])
						and "tier 0: maybe #from item" or "-"
					print(string.format("##NEW\t%s\t%s\t%s\t%s\t%s", file, gemEffect.Id, table.concat(ids, ","), table.concat(flagsAll, " | "), hint))
					counts.new = counts.new + 1
				end
			end
		end
	end
end

---------------------------------------------------------------------------
-- Writing
---------------------------------------------------------------------------

local function insertionLine(tpl, plan)
	if plan.after then
		for _, e in ipairs(tpl.entries) do
			if e.id == plan.after then
				return e.last + 1, true
			end
		end
	end
	for _, e in ipairs(tpl.entries) do
		local key = keyOf[e.id]
		if key and key > plan.key then
			return e.head, false
		end
	end
	-- After the last entry (the files end with the closing "end").
	local last = tpl.entries[#tpl.entries]
	return last and (last.last + 1) or #tpl.lines, true
end

if MODE == "write" then
	for file, list in pairs(plans) do
		local tpl = templates[file]
		local inserts = {} -- line -> list of blocks to put before it
		for _, plan in ipairs(list) do
			local at, afterEntry = insertionLine(tpl, plan)
			local block = {}
			if afterEntry then
				-- Keep one blank line between entries.
				block[1] = ""
				for i = 1, #plan.lines - 1 do block[#block + 1] = plan.lines[i] end
			else
				block = plan.lines
			end
			inserts[at] = inserts[at] or {}
			table.insert(inserts[at], block)
		end
		local out = io.open("Skills/" .. file .. ".txt", "w")
		for i = 1, #tpl.lines + 1 do
			for _, block in ipairs(inserts[i] or {}) do
				for _, l in ipairs(block) do
					out:write(l, "\n")
				end
			end
			if tpl.lines[i] then
				out:write(tpl.lines[i], (i < #tpl.lines or tpl.finalNewline) and "\n" or "")
			end
		end
		out:close()
	end
end

print(string.format("@@@ gem templates: %d new, %d skipped, %d granted effects held (mode %s)",
	counts.new, counts.skipped, counts.has, MODE))
