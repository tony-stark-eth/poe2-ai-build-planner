-- Dumps .datc64 tables as JSON lines, one file per table, into /out, read
-- through PoB2's own spec (src/Export/spec.lua). Run by run.sh as an own
-- script: EXTRA=<this folder> OUT=<folder> run.sh <clone> <raw> /extra/dump.lua
--
-- Tables: the environment variable DUMP_TABLES (comma separated, lower case
-- names as in spec.lua), or the default list below.
--
-- A column that refers to another table is written as the referenced row's
-- index (1-based) in a field "<name>#", and its first spec column's text in
-- "<name>"; lists the same way. Unnamed columns get "_<index>".
-- The output is game data: keep it outside the repository.

local defaultTables = {
	"words", "uniquestashlayout", "uniquestashtypes", "uniqueorigins", "itemvisualidentity",
	"mods", "modtype", "modfamily", "stats", "baseitemtypes", "itemclasses", "flavourtext",
	"skillgemsforuniquestat", "passivejeweluniqueart", "tags", "modgrantedskills",
}

local function jsonString(s)
	return '"' .. s:gsub('[%c"\\]', function(c)
		if c == '"' then return '\\"' end
		if c == "\\" then return "\\\\" end
		if c == "\n" then return "\\n" end
		if c == "\r" then return "\\r" end
		if c == "\t" then return "\\t" end
		return string.format("\\u%04x", c:byte())
	end) .. '"'
end

local function jsonValue(v)
	local t = type(v)
	if t == "nil" then
		return "null"
	elseif t == "boolean" then
		return tostring(v)
	elseif t == "number" then
		if v ~= v or v == math.huge or v == -math.huge then
			return "null"
		end
		return (v == math.floor(v) and math.abs(v) < 2 ^ 53) and string.format("%d", v) or string.format("%.17g", v)
	elseif t == "string" then
		return jsonString(v)
	elseif t == "table" then
		local parts = {}
		for i, x in ipairs(v) do
			parts[i] = jsonValue(x)
		end
		return "[" .. table.concat(parts, ",") .. "]"
	end
	return jsonString(tostring(v))
end

local wanted = {}
local env = os.getenv("DUMP_TABLES")
if env and env ~= "" then
	for name in env:gmatch("[^,]+") do
		wanted[#wanted + 1] = name
	end
else
	wanted = defaultTables
end

for _, name in ipairs(wanted) do
	local file = main.datFileByName[name]
	if not file then
		print("dump: no table " .. name)
	else
		local out = assert(io.open("/out/" .. name .. ".jsonl", "w"))
		for rowIndex = 1, file.rowCount do
			local fields = { '"#":' .. rowIndex }
			for colIndex, spec in ipairs(file.spec) do
				local key = spec.name ~= "" and spec.name or ("_" .. colIndex)
				local ok, value = pcall(file.ReadCell, file, rowIndex, colIndex)
				if not ok then
					fields[#fields + 1] = jsonString(key) .. ':' .. jsonString("<error>")
				elseif type(value) == "table" and value._rowIndex then
					fields[#fields + 1] = jsonString(key .. "#") .. ':' .. value._rowIndex
					fields[#fields + 1] = jsonString(key) .. ':' .. jsonValue(file:ReadCellText(rowIndex, colIndex))
				elseif type(value) == "table" and spec.list and dataTypesRef and false then
					-- unreachable; kept simple
				elseif type(value) == "table" and value[1] and type(value[1]) == "table" and value[1]._rowIndex then
					local idx = {}
					for i, r in ipairs(value) do
						idx[i] = r._rowIndex
					end
					fields[#fields + 1] = jsonString(key .. "#") .. ':' .. jsonValue(idx)
					fields[#fields + 1] = jsonString(key) .. ':' .. jsonValue(file:ReadCellText(rowIndex, colIndex))
				else
					fields[#fields + 1] = jsonString(key) .. ':' .. jsonValue(value)
				end
			end
			out:write("{", table.concat(fields, ","), "}\n")
		end
		out:close()
		print(string.format("dump: %s %d rows", name, file.rowCount))
	end
end
