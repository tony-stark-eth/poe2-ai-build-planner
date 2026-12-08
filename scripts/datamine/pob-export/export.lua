-- Runs Path of Building 2's data exporter ("Dat View", src/Export) without its
-- window, under LuaJIT, against game files that were already extracted.
--
-- Started by run.sh with the working directory src/Export of a PoB2 clone and
-- the extracted files mounted at src/Export/ggpk, where the GUI expects them.
-- It does what the GUI does on start with a configured source and no Ctrl
-- held (no re-extraction): load Main, open the GGPK data (which runs
-- Scripts/enums.lua first), load every .datc64 file, then run the scripts.
--
-- Arguments: script names to run, in that order, or nothing for the GUI's
-- "Run All" order (statdesc first, then the list from the last to the first).
-- A name that starts with /harness/ (this folder, e.g. /harness/gem-templates.lua)
-- or /extra/ (the folder EXTRA of run.sh) is a script of ours, run by its path.
-- Each script ends with one line on stdout:  @@ <name> ok <seconds>
--                                        or  @@ <name> error <first line>
--
-- Nothing of PoB2 is patched; all shims live here and in vfs.lua.

local harness = arg[0]:match("^(.*)/[^/]*$") or "."
local cwd = os.getenv("PWD")
assert(cwd and cwd ~= "", "PWD is not set")

package.path = "/workdir/runtime/lua/?.lua;/workdir/runtime/lua/?/init.lua;" .. package.path

-- SimpleGraphic's stand-ins for headless use, then our file system on top.
__callbackTable__ = {}
dofile("../_SimpleGraphic.def.lua")
local vfs = dofile(harness .. "/vfs.lua")
vfs.cwd = cwd
-- SimpleGraphic's Texture (DDS load, stack, save) for the tree's sprite sheets.
local texture = dofile(harness .. "/texture.lua")
-- Correctly rounded sin, cos and atan2 (musl's are not always; see mathfix.lua).
-- Before PoB2 loads, so that its local aliases take these.
dofile(harness .. "/mathfix.lua").install()

function GetVirtualScreenSize()
	return 1920, 1080
end
function GetWorkDir()
	return cwd
end
function GetScriptPath()
	return cwd
end
function GetRuntimePath()
	return "/workdir/runtime"
end
function GetUserPath()
	return "/tmp"
end
function IsKeyDown()
	return false
end

-- SimpleGraphic's PLoadModule returns the load error instead of raising it
-- (the stand-in in _SimpleGraphic.def.lua raises). Scripts/skills.lua relies
-- on that: it tries ../Data/StatDescriptions/X.lua and then the
-- Specific_Skill_Stat_Descriptions folder.
function PLoadModule(modName, ...)
	if not modName:match("%.lua") then
		modName = modName .. ".lua"
	end
	local func, err = loadfile(modName)
	if not func then
		return "PLoadModule() error loading '" .. modName .. "':\n" .. tostring(err)
	end
	return PCall(func, ...)
end

-- require() finds modules through package.path with case-insensitive paths,
-- as on Windows (Scripts/passivetree.lua asks for Tree/GimpBatch/gimp_batch,
-- the folder is Tree/gimpbatch).
table.insert(package.loaders, 2, function(name)
	local rel = name:gsub("%.", "/")
	local tried = {}
	for template in package.path:gmatch("[^;]+") do
		local candidate = vfs.resolve((template:gsub("%?", rel)))
		local func = vfs.orig.loadfile(candidate)
		if func then
			return func
		end
		tried[#tried + 1] = "\n\tno file '" .. candidate .. "' (case-insensitive)"
	end
	return table.concat(tried)
end)

local l_require = require
function require(name)
	if name == "lcurl.safe" then
		return
	end
	return l_require(name)
end

local stdoutPrint = function(text)
	io.stdout:write(tostring(text), "\n")
end
print = stdoutPrint

local function fail(msg)
	io.stdout:write("@@ startup error ", (tostring(msg):gsub("\n.*", "")), "\n")
	io.stderr:write(tostring(msg), "\n")
	os.exit(2)
end

-- Launch.lua sets up the `launch` object; we do its OnInit ourselves so that
-- the source can be given without Settings.xml and nothing is saved.
dofile("Launch.lua")
launch.devMode = true
launch.subScripts = {}
function launch:ShowErrMsg(fmt, ...)
	fail(string.format(fmt, ...))
end

local errMsg, main = PLoadModule("Main", launch)
if errMsg then
	fail("loading Main: " .. errMsg)
end
launch.main = main

-- The GUI reads its source from Settings.xml. ggpkPath must be non-empty for
-- the GUI's normal path (files in src/Export/ggpk, enums written first); it
-- is never used because nothing is re-extracted.
function main:LoadSettings()
	self.datSource = {
		ggpkPath = "headless (already extracted)",
		datFilePath = "ggpk",
		label = "headless",
		spec = "spec.lua",
	}
	self.datSources = { self.datSource }
end
function main:SaveSettings() end

local t0 = GetTime()
errMsg = PCall(main.Init, main)
if errMsg then
	fail("main:Init: " .. errMsg)
end

-- main:Init replaced print with one that fills the window; print to stdout.
for _, line in ipairs(main.scriptOutput) do
	stdoutPrint((line[1]:gsub("^%^%d", "")))
end
print = stdoutPrint

stdoutPrint(string.format("@@ loaded %d dat files in %d ms; data from: %s",
	#main.datFileList, GetTime() - t0, tostring(main.leagueLabel)))
if #main.datFileList == 0 then
	fail("no .datc64 files were loaded")
end

local order = {}
if #arg > 0 then
	for i = 1, #arg do
		order[#order + 1] = arg[i]
	end
else
	-- The GUI's Run All: statdesc first, then the others popped from the end
	-- of the script list (NTFS order).
	order[1] = "statdesc"
	for i = #main.scriptList, 1, -1 do
		if main.scriptList[i] ~= "statdesc" then
			order[#order + 1] = main.scriptList[i]
		end
	end
end
stdoutPrint("@@ order " .. table.concat(order, " "))

-- Some scripts print an error and return instead of raising
-- (passivetree_ggg without GGG's data.json); report the first such line.
local firstErrorLine
print = function(text)
	text = tostring(text)
	if not firstErrorLine and text:match("^Error") then
		firstErrorLine = text
	end
	stdoutPrint(text)
end

local failed = 0
for _, script in ipairs(order) do
	stdoutPrint("@@ start " .. script)
	firstErrorLine = nil
	local start = GetTime()
	-- PLoadModule returns the error message or nil; pcall only guards us.
	-- A name that starts with /extra/ or /harness/ is a script of ours, not one of PoB2's.
	local path = (script:match("^/extra/") or script:match("^/harness/")) and script or ("Scripts/" .. script .. ".lua")
	local _, err = pcall(PLoadModule, path)
	if err then
		failed = failed + 1
		stdoutPrint("@@ " .. script .. " error " .. (tostring(err):gsub("\n.*", "")))
		io.stderr:write("[" .. script .. "] " .. tostring(err) .. "\n")
	elseif firstErrorLine then
		failed = failed + 1
		stdoutPrint("@@ " .. script .. " error (printed, script returned) " .. firstErrorLine)
	else
		stdoutPrint(string.format("@@ %s ok %.1f", script, (GetTime() - start) / 1000))
	end
	collectgarbage("collect")
end

for _, wanted in ipairs(vfs.wanted) do
	stdoutPrint("@@ not extracted, asked for: " .. wanted)
end
if #vfs.log > 0 then
	stdoutPrint("@@ refused or noted by the file shim: " .. #vfs.log)
end
if texture.loaded > 0 or #texture.log > 0 then
	stdoutPrint(string.format("@@ textures: %d loaded, %d sheets saved, zstd %s, %d notes (see stderr)",
		texture.loaded, texture.saved, tostring(texture.zstdVersion), #texture.log))
	if texture.missing > 0 then
		failed = failed + 1
		stdoutPrint(string.format("@@ textures error %d image files missing: their sheets and coordinates are wrong."
			.. " Extract the files in <work>/asked.txt from the installed game and run again.", texture.missing))
	end
end
os.exit(failed == 0 and 0 or 1)
