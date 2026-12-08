-- Windows file system behaviour for Path of Building 2's exporter on Linux.
--
-- The exporter ("Dat View", src/Export) was written for Windows: paths use
-- backslashes and mixed case ("Data\\Balance\\Stats.datc64"), while the files
-- extracted from the game are lowercase and the checkout's own folders have
-- their own case. This module wraps io.open, io.lines, loadfile, dofile,
-- os.remove and os.rename so that every path is resolved like Windows would:
-- separators are normalised, ".." is applied lexically and each component is
-- matched case-insensitively against what is on disk. It also provides the
-- SimpleGraphic file functions (NewFileSearch, MakeDir, RemoveDir) and
-- answers the one shell command the exporter reads (`dir "X" /b [/ad]`).
-- Other shell commands are refused and logged, never run.
--
-- Nothing here changes Path of Building 2's files; it is loaded before them.

local ffi = require("ffi")

ffi.cdef([[
typedef struct DIR DIR;
struct planner_dirent {
	uint64_t d_ino;
	int64_t d_off;
	unsigned short d_reclen;
	unsigned char d_type;
	char d_name[256];
};
DIR *opendir(const char *name);
struct planner_dirent *readdir(DIR *dirp);
int closedir(DIR *dirp);
int mkdir(const char *path, unsigned int mode);
int rmdir(const char *path);
struct planner_timespec { int64_t tv_sec; long tv_nsec; };
int clock_gettime(int clk, struct planner_timespec *tp);
]])

local C = ffi.C
local DT_DIR, DT_UNKNOWN = 4, 0

local vfs = { log = {} }

local orig = {
	open = io.open,
	lines = io.lines,
	loadfile = loadfile,
	dofile = dofile,
	remove = os.remove,
	rename = os.rename,
	popen = io.popen,
	execute = os.execute,
}
vfs.orig = orig

local function note(fmt, ...)
	local line = string.format(fmt, ...)
	vfs.log[#vfs.log + 1] = line
	io.stderr:write("[vfs] ", line, "\n")
end

-- Directory listings, cached per absolute path. A write drops the parent's entry.
local listings = {}

local function isDirPath(path)
	local d = C.opendir(path)
	if d == nil then
		return false
	end
	C.closedir(d)
	return true
end

local function list(dir)
	local cached = listings[dir]
	if cached then
		return cached
	end
	local d = C.opendir(dir == "" and "/" or dir)
	if d == nil then
		return nil
	end
	local entries = { byLower = {}, byName = {} }
	while true do
		local e = C.readdir(d)
		if e == nil then
			break
		end
		local name = ffi.string(e.d_name)
		if name ~= "." and name ~= ".." then
			local isDir
			if e.d_type == DT_UNKNOWN then
				isDir = isDirPath(dir .. "/" .. name)
			else
				isDir = e.d_type == DT_DIR
			end
			local entry = { name = name, dir = isDir }
			entries[#entries + 1] = entry
			entries.byName[name] = entry
			local lower = name:lower()
			-- Two names that differ only in case cannot both exist on Windows;
			-- keep the first and say so.
			if entries.byLower[lower] and entries.byLower[lower] ~= entry then
				note("case clash in %s: %s and %s", dir, entries.byLower[lower].name, name)
			else
				entries.byLower[lower] = entry
			end
		end
	end
	C.closedir(d)
	listings[dir] = entries
	return entries
end

local function parentOf(path)
	return path:match("^(.*)/[^/]*$") or ""
end

local function forget(path)
	listings[parentOf(path)] = nil
	listings[path] = nil
end

vfs.cwd = nil -- set by the runner: the absolute working directory

-- Resolve a Windows-style path to the path on disk.
function vfs.resolve(path)
	if type(path) ~= "string" then
		return path
	end
	local p = path:gsub("\\", "/")
	if p:sub(1, 1) ~= "/" then
		p = vfs.cwd .. "/" .. p
	end
	local parts = {}
	for comp in p:gmatch("[^/]+") do
		if comp == ".." then
			parts[#parts] = nil
		elseif comp ~= "." then
			parts[#parts + 1] = comp
		end
	end
	local cur = ""
	local exists = true
	for _, comp in ipairs(parts) do
		local name = comp
		if exists then
			local entries = list(cur)
			local hit = entries and (entries.byName[comp] or entries.byLower[comp:lower()])
			if hit then
				name = hit.name
			else
				exists = false
			end
		end
		cur = cur .. "/" .. name
	end
	if cur == "" then
		cur = "/"
	end
	return cur
end

local resolve = vfs.resolve

local function isWrite(mode)
	return mode and mode:match("[wa+]") ~= nil
end

function io.open(path, mode)
	local real = resolve(path)
	if isWrite(mode) then
		forget(real)
	end
	return orig.open(real, mode)
end

function io.lines(path, ...)
	if path == nil then
		return orig.lines()
	end
	return orig.lines(resolve(path), ...)
end

function loadfile(path, ...)
	if path == nil then
		return orig.loadfile()
	end
	return orig.loadfile(resolve(path), ...)
end

function dofile(path)
	if path == nil then
		return orig.dofile()
	end
	return orig.dofile(resolve(path))
end

function os.remove(path)
	local real = resolve(path)
	forget(real)
	return orig.remove(real)
end

function os.rename(a, b)
	local ra, rb = resolve(a), resolve(b)
	forget(ra)
	forget(rb)
	return orig.rename(ra, rb)
end

-- NTFS lists a folder in the order of the upper-cased names.
local function ntfsLess(a, b)
	local ua, ub = a:upper(), b:upper()
	if ua == ub then
		return a < b
	end
	return ua < ub
end

local function sortedNames(dir, wantDirs)
	local entries = list(dir)
	if not entries then
		return nil
	end
	local names = {}
	for _, e in ipairs(entries) do
		if e.dir == wantDirs then
			names[#names + 1] = e.name
		end
	end
	table.sort(names, ntfsLess)
	return names
end

-- `dir "X" /b` (files and folders) and `dir "X" /b /ad` (folders only).
function io.popen(cmd, mode)
	local dir, flags = cmd:match('^dir%s+"([^"]+)"%s*(.*)$')
	if dir and flags:match("/b") then
		local real = resolve(dir)
		local names
		if flags:match("/ad") then
			names = sortedNames(real, true) or {}
		else
			local entries = list(real) or {}
			names = {}
			for _, e in ipairs(entries) do
				names[#names + 1] = e.name
			end
			table.sort(names, ntfsLess)
		end
		local i = 0
		return {
			lines = function()
				return function()
					i = i + 1
					return names[i]
				end
			end,
			read = function(_, what)
				if what == "*a" or what == "a" or what == "*all" then
					return table.concat(names, "\n") .. (#names > 0 and "\n" or "")
				end
				i = i + 1
				return names[i]
			end,
			close = function()
				return true
			end,
		}
	end
	note("refused shell command (io.popen): %s", cmd)
	return nil, "refused by the headless exporter"
end

-- Files a script asked bun_extract_file for; they are not extracted here.
vfs.wanted = {}

function os.execute(cmd)
	if cmd == nil then
		return 0
	end
	note("refused shell command (os.execute): %s", cmd)
	local manifest = cmd:match('bun_extract_file%.exe extract%-files.-<%s*"([^"]+)"')
	if manifest then
		local regex = cmd:match("extract%-files %-%-regex") ~= nil
		local f = orig.open(resolve(manifest), "rb")
		if f then
			for line in f:read("*a"):gmatch("[^\r\n]+") do
				vfs.wanted[#vfs.wanted + 1] = (regex and "regex " or "file ") .. line
			end
			f:close()
		end
	end
	return 1
end

-- SimpleGraphic: NewFileSearch("dir/pattern", findDirectories)
local function globToPattern(glob)
	local out = glob:lower():gsub("[%^%$%(%)%%%.%[%]%+%-]", "%%%0")
	out = out:gsub("%*", ".*"):gsub("%?", ".")
	return "^" .. out .. "$"
end

function NewFileSearch(spec, findDirectories)
	local s = spec:gsub("\\", "/")
	local dirPart, pattern = s:match("^(.*)/([^/]*)$")
	if not dirPart then
		dirPart, pattern = ".", s
	end
	local real = resolve(dirPart)
	local names = sortedNames(real, findDirectories and true or false)
	if not names then
		return nil
	end
	local pat = globToPattern(pattern)
	local hits = {}
	for _, name in ipairs(names) do
		if name:lower():match(pat) then
			hits[#hits + 1] = name
		end
	end
	if #hits == 0 then
		return nil
	end
	local handle = { i = 1 }
	function handle:GetFileName()
		return hits[self.i]
	end
	function handle:GetFileSize()
		local f = orig.open(real .. "/" .. hits[self.i], "rb")
		if not f then
			return 0
		end
		local size = f:seek("end")
		f:close()
		return size
	end
	function handle:GetFileModifiedTime()
		return 0
	end
	function handle:NextFile()
		self.i = self.i + 1
		return hits[self.i] ~= nil
	end
	return handle
end

function MakeDir(path)
	local real = resolve(path)
	local cur = ""
	for comp in real:gmatch("[^/]+") do
		cur = cur .. "/" .. comp
		if not isDirPath(cur) then
			if C.mkdir(cur, tonumber("755", 8)) ~= 0 and not isDirPath(cur) then
				return nil, "could not create " .. cur
			end
			forget(cur)
		end
	end
	return true
end

function RemoveDir(path, recurse)
	local real = resolve(path)
	if recurse then
		local entries = list(real) or {}
		for _, e in ipairs(entries) do
			if e.dir then
				RemoveDir(real .. "/" .. e.name, true)
			else
				orig.remove(real .. "/" .. e.name)
			end
		end
	end
	forget(real)
	if C.rmdir(real) ~= 0 then
		return nil, "could not remove " .. real
	end
	return true
end

local ts = ffi.new("struct planner_timespec")
function GetTime()
	C.clock_gettime(1, ts) -- CLOCK_MONOTONIC
	return tonumber(ts.tv_sec) * 1000 + math.floor(tonumber(ts.tv_nsec) / 1e6)
end

return vfs
