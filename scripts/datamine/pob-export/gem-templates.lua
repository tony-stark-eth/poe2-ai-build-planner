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
--   POBX_GEMS_OFF    comma-separated parts to leave out, to measure each on its
--                    own: statmap, flagtrees, fromitem, file
--
-- Output lines on stdout, one per gem effect:
--   ##NEW <file> <gemEffectId> <grantedId,...> <flags per set> <hint for a person or ->
--   ##SKIP <reason> <gemEffectId> <grantedId,...>
--   ##HAS <file> <gemEffectId> <grantedId> <main|extra> <released|unreleased> <unused|->   (gems the templates hold)
--
-- What the generated entry holds follows from the tables and from the entries
-- the templates already hold (never from the entry being written):
-- #skill, one #set per stat set whose label is not "Hidden" (the convention of
-- every hand-written entry), #flags from the skill types (see `inferFlags`),
-- corrected for some flags by what the held entries show (`buildTree`),
-- statMap blocks a stat has in the
-- held entries in one consistent form (`reuseStatMap`), #from item where the
-- held entries of the same kind nearly all carry it, #mods and #skillEnd.
-- Other hand-written parts (#baseMod, #minionList, addFlags, preDamageFunc and
-- the like) stay a task for a person; PoB2's global stat map still reads the
-- stats that it knows.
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
local OFF = {}
for part in (os.getenv("POBX_GEMS_OFF") or ""):gmatch("[^,%s]+") do
	OFF[part] = true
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
	if OFF.file then
		if skillGem.Str >= 50 and skillGem.Dex < 50 and skillGem.Int < 50 then
			return "act_str"
		elseif skillGem.Dex >= 50 and skillGem.Str < 50 and skillGem.Int < 50 then
			return "act_dex"
		elseif skillGem.Int >= 50 and skillGem.Str < 50 and skillGem.Dex < 50 then
			return "act_int"
		end
		return "other"
	end
	-- The order of skills.lua's gem colour (Strength, then Intelligence, then
	-- Dexterity): a gem split between two attributes stands in the file of the
	-- first. Agrees with the file of 520 of the 537 held active gems (0.5);
	-- the others are gems without attributes that a person put in a colour file.
	if skillGem.Str >= 50 then
		return "act_str"
	elseif skillGem.Int >= 50 then
		return "act_int"
	elseif skillGem.Dex >= 50 then
		return "act_dex"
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

-- The stats of a stat set (its own, at the first level), in table order.
local statListCache = {}
local function setStatList(statSet)
	if statListCache[statSet.Id] then
		return statListCache[statSet.Id]
	end
	local list, seenStat = {}, {}
	local function add(rows)
		for _, s in ipairs(rows or {}) do
			if not seenStat[s.Id] then
				seenStat[s.Id] = true
				list[#list + 1] = s.Id
			end
		end
	end
	add(statSet.ImplicitStats)
	add(statSet.ConstantStats)
	local levels = dat("GrantedEffectStatSetsPerLevel"):GetRowList("GrantedEffectStatSets", statSet) or {}
	if levels[1] then
		add(levels[1].FloatStats)
		add(levels[1].AdditionalStats)
		add(levels[1].AdditionalBooleanStats)
	end
	statListCache[statSet.Id] = list
	return list
end

local function setStats(statSet)
	local stats = {}
	for _, id in ipairs(setStatList(statSet)) do
		stats[id] = true
	end
	return stats
end

-- #flags of an active skill's stat set by fixed rules, as a set. The rules
-- follow what the maintainers wrote for the skills PoB2 holds (measured on
-- its templates: the whole set of flags agrees for about half of the sets,
-- the flags attack, spell, melee, projectile, minion and totem for about four
-- in five). The hand-written flags are not consistent among themselves, so no
-- rule reaches all of them; `inferFlags` corrects some flags from the held
-- entries.
local function ruleFlags(granted, statSet)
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
		return { spell = true, area = true, aura = true }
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
	return f
end

-- Skills a passive node grants: PoB2 marks them "#from tree" (all but one of
-- the entries it holds follow this). "#from item" is learned below.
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

-- Per granted effect: its gem, its gem effect and its place in that gem
-- effect's list of granted effects (1 = the main one).
local function grantedList(gemEffect)
	local list = { gemEffect.GrantedEffect }
	for _, extra in ipairs(gemEffect.AdditionalGrantedEffects or {}) do
		list[#list + 1] = extra
	end
	return list
end
local gemOf, gemEffectOf, placeOf = {}, {}, {}
for skillGem in dat("SkillGems"):Rows() do
	for _, gemEffect in ipairs(skillGem.GemEffects) do
		for i, g in ipairs(grantedList(gemEffect)) do
			if g and not gemOf[g.Id] then
				gemOf[g.Id], gemEffectOf[g.Id], placeOf[g.Id] = skillGem, gemEffect, i
			end
		end
	end
end

---------------------------------------------------------------------------
-- What the held entries show
---------------------------------------------------------------------------

-- Lua code with strings and comments taken out, for counting braces.
local function braceDepth(line)
	local code = line:gsub("%-%-.*$", ""):gsub('"[^"]*"', ""):gsub("'[^']*'", "")
	local _, open = code:gsub("{", "")
	local _, close = code:gsub("}", "")
	return open - close
end

-- From line i (which opens a table), the lines up to where it closes.
local function tableLines(lines, i, last)
	local depth, out = 0, {}
	for j = i, last do
		out[#out + 1] = lines[j]
		depth = depth + braceDepth(lines[j])
		if depth <= 0 then
			return out, j
		end
	end
	return out, last
end

-- A held entry: id, file, #from, and per set its id, #flags and statMap
-- blocks ({ stat, text }) as written.
local held = {}
for _, file in ipairs(FILES) do
	local tpl = templates[file]
	for _, e in ipairs(tpl.entries) do
		local entry = { id = e.id, file = file, sets = {} }
		local current
		local i = e.head
		while i <= e.last do
			local line = tpl.lines[i]
			local spec, args = line:match("^#(%a+) ?(.*)")
			if spec == "from" then
				entry.from = args:lower()
			elseif spec == "set" then
				current = { id = args, statMap = {} }
				entry.sets[#entry.sets + 1] = current
			elseif spec == "flags" and current then
				current.flags = {}
				for flag in args:gmatch("%a+") do
					current.flags[#current.flags + 1] = flag
				end
			elseif not spec and line:match("^statMap = {") then
				local block, j = tableLines(tpl.lines, i, e.last)
				local k = 2
				while k < #block do
					local stat = block[k]:match('^\t%["([^"]+)"%] = {')
					if stat then
						local statLines, m = tableLines(block, k, #block - 1)
						if current then
							table.insert(current.statMap, { stat = stat, text = table.concat(statLines, "\n") })
						end
						k = m + 1
					else
						k = k + 1
					end
				end
				i = j
			end
			i = i + 1
		end
		held[#held + 1] = entry
	end
end

-- Text of a statMap block with the names and ids of its own skill made into
-- placeholders, so that the same block of two tiers of one gem compares
-- equal, and back. Names: the gem's, the gem effect's, the active skill's;
-- ids: the granted effects of the gem effect, by place.
local function namesOf(id)
	local granted = dat("GrantedEffects"):GetRow("Id", id)
	local skillGem, gemEffect = gemOf[id], gemEffectOf[id]
	local names = {
		{ "gem", skillGem and skillGem.BaseItemType.Name or "" },
		{ "effect", gemEffect and gemEffect.Name or "" },
		{ "active", granted and granted.ActiveSkill and granted.ActiveSkill.DisplayName or "" },
	}
	local ids = {}
	if gemEffect then
		for place, g in ipairs(grantedList(gemEffect)) do
			if g then
				ids[#ids + 1] = { place, g.Id }
			end
		end
	end
	table.sort(ids, function(a, b) return #a[2] > #b[2] or (#a[2] == #b[2] and a[2] < b[2]) end)
	return names, ids
end
local function plain(text)
	return (text:gsub("[%^%$%(%)%%%.%[%]%*%+%-%?]", "%%%0"))
end
local function normalise(text, id)
	local names, ids = namesOf(id)
	for _, n in ipairs(names) do
		if n[2] ~= "" then
			text = text:gsub('"' .. plain(n[2]) .. '"', '"\1' .. n[1] .. '\1"')
		end
	end
	for _, p in ipairs(ids) do
		text = text:gsub("%f[%w_]" .. plain(p[2]) .. "%f[^%w_]", "\1id" .. p[1] .. "\1")
	end
	return text
end
local function denormalise(text, id)
	local names, ids = namesOf(id)
	local value = {}
	for _, n in ipairs(names) do
		value[n[1]] = n[2] ~= "" and n[2] or nil
	end
	for _, p in ipairs(ids) do
		value["id" .. p[1]] = p[2]
	end
	local missing = false
	text = text:gsub("\1(%w+)\1", function(key)
		if not value[key] then
			missing = true
			return ""
		end
		return value[key]
	end)
	return not missing and text or nil
end

-- statMap reuse: per stat, the normalised blocks the held entries write for
-- it, and how many held entries carry the stat at all. A new set gets a
-- stat's block when every held entry that maps the stat writes the same
-- block and at least half of the held entries carrying the stat map it.
-- Measured with gem-rehearse.mjs --folds=5 on 0.5 (every entry written from
-- the others): 150 blocks as written by hand, 7 with another text (a value
-- that differs between two skills of one family), 12 where the hand-written
-- entry has no block for the stat; 431 hand-written blocks have no
-- counterpart in another entry and stay hand work. Supports with identical
-- data 304 -> 380 of 582.
local STATMAP_MIN_SHARE = 0.5
local statMapIndex = {} -- stat -> { texts = { [text] = true }, count, mappers = { [id] = true } }
local carriers = {} -- stat -> { [entry id] = true }
for _, entry in ipairs(held) do
	for _, s in ipairs(entry.sets) do
		local statSet = dat("GrantedEffectStatSets"):GetRow("Id", s.id)
		if statSet then
			for _, stat in ipairs(setStatList(statSet)) do
				carriers[stat] = carriers[stat] or {}
				carriers[stat][entry.id] = true
			end
		end
		for _, block in ipairs(s.statMap) do
			local index = statMapIndex[block.stat] or { texts = {}, count = 0, mappers = {} }
			statMapIndex[block.stat] = index
			local text = normalise(block.text, entry.id)
			if not index.texts[text] then
				index.texts[text] = true
				index.count = index.count + 1
			end
			index.mappers[entry.id] = true
			carriers[block.stat] = carriers[block.stat] or {}
			carriers[block.stat][entry.id] = true
		end
	end
end
local function reuseStatMap(granted, statSet)
	if OFF.statmap then
		return {}
	end
	local out = {}
	for _, stat in ipairs(setStatList(statSet)) do
		local index = statMapIndex[stat]
		if index and index.count == 1 then
			local mappers, carrying = 0, 0
			for _ in pairs(index.mappers) do mappers = mappers + 1 end
			for _ in pairs(carriers[stat]) do carrying = carrying + 1 end
			if mappers >= STATMAP_MIN_SHARE * carrying then
				local text = denormalise(next(index.texts), granted.Id)
				-- A buff block written for an aura or a curse fits only a skill of that kind.
				local T = granted.ActiveSkill and set(granted.ActiveSkill.SkillTypes)
				if text and T and ((text:find('effectType = "Curse"', 1, true) and not T.AppliesCurse)
					or (text:find('effectType = "Aura"', 1, true) and not T.Aura)) then
					text = nil
				end
				if text then
					for line in (text .. "\n"):gmatch("(.-)\n") do
						out[#out + 1] = line
					end
				end
			end
		end
	end
	return out
end

-- Features of a stat set for learning flags: skill types, stat context
-- flags, label, first set or not, the stats that at least four held sets
-- carry, and the flags of the fixed rules.
local trainingSets = {} -- { granted, statSet, first, flags }
local statCount = {}
for _, entry in ipairs(held) do
	local granted = dat("GrantedEffects"):GetRow("Id", entry.id)
	if granted and not granted.IsSupport and granted.ActiveSkill then
		for n, s in ipairs(entry.sets) do
			local statSet = dat("GrantedEffectStatSets"):GetRow("Id", s.id)
			if statSet and s.flags then
				trainingSets[#trainingSets + 1] = { granted = granted, statSet = statSet, first = n == 1, flags = s.flags }
				for _, stat in ipairs(setStatList(statSet)) do
					statCount[stat] = (statCount[stat] or 0) + 1
				end
			end
		end
	end
end
local function features(granted, statSet, first, rule)
	local f = {}
	local active = granted.ActiveSkill
	for _, t in ipairs(active.SkillTypes or {}) do f["T:" .. t.Id] = true end
	for _, c in ipairs(active.StatContextFlags or {}) do f["C:" .. c.Id] = true end
	f["L:" .. (statSet.LabelType and statSet.LabelType.Id or "")] = true
	f["first:" .. tostring(first)] = true
	for _, stat in ipairs(setStatList(statSet)) do
		if (statCount[stat] or 0) >= 4 then
			f["S:" .. stat] = true
		end
	end
	for flag in pairs(rule) do f["R:" .. flag] = true end
	return f
end

-- A small decision tree per flag (entropy, depth 3, at least 3 sets per
-- leaf), learned from the held sets with the fixed rules' flag as one of the
-- features; a tie in a leaf keeps the rule. Used for the flags where it beat
-- the rules when every set was predicted from the others (0.5, five folds by
-- gem family: area and projectile; trees for all flags lost against the
-- rules). With gem-rehearse.mjs --folds=5: sets with the whole set of flags
-- as written by hand 55 -> 58 %, main flags 81 -> 83 %.
local TREE_FLAGS = { "area", "projectile" }
local TREE_DEPTH, TREE_MIN_LEAF, TREE_MIN_GAIN = 3, 3, 0.01
local function entropy(p, n)
	local t = p + n
	if p == 0 or n == 0 then return 0 end
	return -(p / t) * math.log(p / t, 2) - (n / t) * math.log(n / t, 2)
end
local function buildTree(rows, flag, depth)
	local p = 0
	for _, r in ipairs(rows) do if r.has[flag] then p = p + 1 end end
	local n = #rows - p
	if depth == 0 or p == 0 or n == 0 or #rows < 2 * TREE_MIN_LEAF then
		return { p = p, n = n }
	end
	local total, positive = {}, {}
	for _, r in ipairs(rows) do
		for feat in pairs(r.feats) do
			total[feat] = (total[feat] or 0) + 1
			if r.has[flag] then positive[feat] = (positive[feat] or 0) + 1 end
		end
	end
	local base, bestGain, bestFeat = entropy(p, n), nil, nil
	local names = {}
	for feat in pairs(total) do names[#names + 1] = feat end
	table.sort(names)
	for _, feat in ipairs(names) do
		local c = total[feat]
		if c >= TREE_MIN_LEAF and #rows - c >= TREE_MIN_LEAF then
			local yp = positive[feat] or 0
			local np = p - yp
			local gain = base - (c / #rows) * entropy(yp, c - yp) - ((#rows - c) / #rows) * entropy(np, #rows - c - np)
			if not bestGain or gain > bestGain + 1e-12 then
				bestGain, bestFeat = gain, feat
			end
		end
	end
	if not bestGain or bestGain < TREE_MIN_GAIN then
		return { p = p, n = n }
	end
	local yes, no = {}, {}
	for _, r in ipairs(rows) do
		if r.feats[bestFeat] then yes[#yes + 1] = r else no[#no + 1] = r end
	end
	return { feat = bestFeat, yes = buildTree(yes, flag, depth - 1), no = buildTree(no, flag, depth - 1) }
end
local trees = {}
if not OFF.flagtrees then
	local rows = {}
	for _, t in ipairs(trainingSets) do
		local has = {}
		for _, flag in ipairs(t.flags) do has[flag] = true end
		rows[#rows + 1] = { feats = features(t.granted, t.statSet, t.first, ruleFlags(t.granted, t.statSet)), has = has }
	end
	for _, flag in ipairs(TREE_FLAGS) do
		trees[flag] = buildTree(rows, flag, TREE_DEPTH)
	end
end

-- The order of a #flags line: the one that agrees with most hand-written
-- lines (89 %). Taking instead the order the held lines with the same flags
-- use most often was measured too (0.5, five folds): it lost more identical
-- entries than it won, because the hand-written orders of the same flags
-- disagree among themselves.
local FLAG_ORDER = { "attack", "spell", "warcry", "nonWeaponAttack", "aura", "minion", "projectile", "area", "melee",
	"shieldAttack", "channelRelease", "totem", "chaining", "duration", "curse" }
local function orderFlags(f)
	local out = {}
	for _, name in ipairs(FLAG_ORDER) do
		if f[name] then out[#out + 1] = name end
	end
	return out
end

local function inferFlags(granted, statSet, first)
	local f = ruleFlags(granted, statSet)
	if granted.ActiveSkill and next(trees) then
		local feats = features(granted, statSet, first, f)
		for flag, tree in pairs(trees) do
			while tree.feat do
				tree = feats[tree.feat] and tree.yes or tree.no
			end
			if tree.p ~= tree.n then
				f[flag] = (tree.p > tree.n) or nil
			end
		end
	end
	return orderFlags(f)
end

-- "#from item": the held entries not granted by the tree, grouped by file,
-- gem tier 0 or not, description or not, released or not and main or extra
-- effect. A new entry gets "#from item" when at least 10 held entries share
-- its group and at least 85 % of them carry it (0.5: a tier 0 effect without
-- description in a colour file; in "other" the held entries are split).
-- gem-rehearse.mjs --folds=5: 34 written as by hand, 4 where the hand-written
-- entry has none, 59 still left to a person (reported as a hint).
local FROM_ITEM_MIN, FROM_ITEM_SHARE = 10, 0.85
local function fromGroup(file, id)
	local skillGem, gemEffect = gemOf[id], gemEffectOf[id]
	if not skillGem then
		return nil
	end
	return table.concat({ file, tostring(skillGem.Tier == 0), tostring((gemEffect.Description or "") ~= ""),
		tostring(released(skillGem)), tostring(placeOf[id] == 1) }, ":")
end
local fromItemGroups = {}
for _, entry in ipairs(held) do
	local group = not grantedByTree[entry.id] and fromGroup(entry.file, entry.id)
	if group then
		local g = fromItemGroups[group] or { n = 0, item = 0 }
		fromItemGroups[group] = g
		g.n = g.n + 1
		if entry.from == "item" then g.item = g.item + 1 end
	end
end
local function fromItem(file, id)
	if OFF.fromitem or grantedByTree[id] then
		return false
	end
	local g = fromItemGroups[fromGroup(file, id) or ""]
	return g ~= nil and g.n >= FROM_ITEM_MIN and g.item >= FROM_ITEM_SHARE * g.n
end

local function entryText(granted, file)
	local lines = { "#skill " .. granted.Id }
	if grantedByTree[granted.Id] then
		table.insert(lines, 1, "#from tree")
	elseif fromItem(file, granted.Id) then
		table.insert(lines, 1, "#from item")
	end
	local flagsText = {}
	for n, statSet in ipairs(statSetsOf(granted)) do
		lines[#lines + 1] = "#set " .. statSet.Id
		if not granted.IsSupport then
			local flags = inferFlags(granted, statSet, n == 1)
			lines[#lines + 1] = (#flags > 0) and ("#flags " .. table.concat(flags, " ")) or "#flags"
			flagsText[#flagsText + 1] = table.concat(flags, " ")
		end
		local statMap = reuseStatMap(granted, statSet)
		if #statMap > 0 then
			lines[#lines + 1] = "statMap = {"
			for _, l in ipairs(statMap) do lines[#lines + 1] = l end
			lines[#lines + 1] = "},"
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
						local lines, flags = entryText(g, file)
						for _, l in ipairs(lines) do block[#block + 1] = l end
						block[#block + 1] = ""
						flagsAll[#flagsAll + 1] = flags
						present[g.Id] = file
					end
					-- A gem whose main effect stands already: its new parts go right after it.
					local after = (missing[1] ~= granted) and granted.Id or nil
					plans[file] = plans[file] or {}
					table.insert(plans[file], { key = key, lines = block, after = after, gem = gemEffect.Id })
					local hint = (not skillGem.IsSupport and skillGem.Tier == 0 and not grantedByTree[granted.Id]
						and not fromItem(file, granted.Id)) and "tier 0: maybe #from item" or "-"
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
