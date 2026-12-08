-- SimpleGraphic's Texture object for Path of Building 2's exporter, headless.
--
-- Scripts/passivetree.lua (through Scripts/ScriptResources/AssetSheets.lua)
-- loads every sprite of the tree with Texture.new() and tex:Load(file), groups
-- them by tex:Info() (width, height, formatStr), names its sheet files and
-- writes the coordinates in tree.lua from that, then stacks each group with
-- StackTextures and saves it as a DDS texture array compressed with zstd.
-- In the GUI this is SimpleGraphic's Texture_c (engine/core/
-- core_tex_manipulation.cpp), which uses gli (g-truc/gli 3542f88) to read and
-- write DDS files and ZSTD_compress at the default level. Headless, the
-- stand-in in _SimpleGraphic.def.lua does nothing.
--
-- This file does the same in Lua:
--   Load           reads the DDS header like gli::load_dds and keeps where the
--                  pixel data lies (it is read again only when stacked);
--   Info           width, height, layer and mip counts, and formatStr from
--                  SimpleGraphic's table (RGB, RGBA, BC1, BC7, else "<unknown>");
--   StackTextures  refuses what Texture_c refuses (differing size, format or
--                  mip count; a texture with layers or faces);
--   Save           writes the header gli::save_dds writes for a 2D array and
--                  the layers' data in order, then ZSTD_compress through FFI.
-- The zstd library is $PLANNER_ZSTD_LIB (run.sh builds the version
-- SimpleGraphic ships, 1.5.7, whose output matches PoB2's committed sheets
-- byte for byte), else the system's libzstd.so.1 (other bytes, same content).
--
-- Only the formats SimpleGraphic names are recognised. Every other format
-- gets formatStr "<unknown>", as in SimpleGraphic, and a line in the log.

local ffi = require("ffi")
local bit = require("bit")

local texture = { log = {}, loaded = 0, saved = 0, missing = 0, zstdVersion = nil }

local function note(fmt, ...)
	local line = string.format(fmt, ...)
	texture.log[#texture.log + 1] = line
	io.stderr:write("[texture] ", line, "\n")
end

-- gli formats this stand-in knows: SimpleGraphic's four plus the ones that
-- only need their name. block: bytes per block; bw/bh: block size in pixels.
local FORMATS = {
	RGB8_UNORM = { str = "RGB", block = 3, bw = 1, bh = 1, compressed = false, bpp = 24,
		mask = { 0x000000FF, 0x0000FF00, 0x00FF0000, 0 }, dxgi = nil, gliExt = true },
	RGBA8_UNORM = { str = "RGBA", block = 4, bw = 1, bh = 1, compressed = false, bpp = 32,
		mask = { 0x000000FF, 0x0000FF00, 0x00FF0000, 0xFF000000 }, dxgi = 28 },
	RGBA_DXT1_UNORM = { str = "BC1", block = 8, bw = 4, bh = 4, compressed = true, bpp = 4,
		mask = { 0, 0, 0, 0 }, dxgi = 71 },
	RGBA_BP_UNORM = { str = "BC7", block = 16, bw = 4, bh = 4, compressed = true, bpp = 8,
		mask = { 0, 0, 0, 0 }, dxgi = 98 },
}

-- DX10 header: DXGI format -> gli format (gli::dx::find walks its table in
-- order and takes the first format that is not a GLI extension).
local BY_DXGI = {
	[28] = "RGBA8_UNORM",
	[71] = "RGBA_DXT1_UNORM",
	[98] = "RGBA_BP_UNORM",
}

local function fourcc(s)
	local a, b, c, d = s:byte(1, 4)
	return a + b * 256 + c * 65536 + d * 16777216
end
local FOURCC_DX10 = fourcc("DX10")
local FOURCC_GLI1 = fourcc("GLI1")
local FOURCC_DXT1 = fourcc("DXT1")

local DDPF_ALPHAPIXELS, DDPF_ALPHA, DDPF_FOURCC, DDPF_RGB = 0x1, 0x2, 0x4, 0x40
local DDPF_YUV, DDPF_LUMINANCE = 0x200, 0x20000
local DDSD_MIPMAPCOUNT, DDSD_DEPTH = 0x20000, 0x800000
local DDSCAPS2_CUBEMAP, DDSCAPS2_VOLUME = 0x200, 0x200000

local function u32(s, pos)
	local a, b, c, d = s:byte(pos, pos + 3)
	return a + b * 256 + c * 65536 + d * 16777216
end

local function le32(n)
	n = n % 4294967296
	return string.char(n % 256, math.floor(n / 256) % 256, math.floor(n / 65536) % 256, math.floor(n / 16777216) % 256)
end

-- Bytes of one layer: every mip level, as gli lays it out.
local function layerSize(fmt, width, height, levels)
	local size = 0
	for level = 0, levels - 1 do
		local w = math.max(1, math.floor(width / 2 ^ level))
		local h = math.max(1, math.floor(height / 2 ^ level))
		local bx = math.ceil(w / fmt.bw)
		local by = math.ceil(h / fmt.bh)
		size = size + bx * by * fmt.block
	end
	return size
end

local function masksEqual(a, b)
	return a[1] == b[1] and a[2] == b[2] and a[3] == b[3] and a[4] == b[4]
end

-- Which gli format a DDS header names, the way gli::load_dds decides it.
-- Returns the key of FORMATS, or nil and a description of the format.
local function formatOf(header, header10)
	local flags = u32(header, 76 + 4 + 1)
	local four = u32(header, 76 + 8 + 1)
	local bpp = u32(header, 76 + 12 + 1)
	local mask = {
		u32(header, 76 + 16 + 1), u32(header, 76 + 20 + 1),
		u32(header, 76 + 24 + 1), u32(header, 76 + 28 + 1),
	}
	local anyColour = bit.band(flags, DDPF_RGB + DDPF_ALPHAPIXELS + DDPF_ALPHA + DDPF_YUV + DDPF_LUMINANCE) ~= 0
	if anyColour and bpp > 0 and bpp < 64 then
		if bpp == 32 then
			if masksEqual(mask, { 0x00FF0000, 0x0000FF00, 0x000000FF, 0 }) then
				return nil, "BGR8_UNORM_PACK32"
			elseif masksEqual(mask, { 0x00FF0000, 0x0000FF00, 0x000000FF, 0xFF000000 }) then
				return nil, "BGRA8_UNORM_PACK8"
			elseif masksEqual(mask, FORMATS.RGBA8_UNORM.mask) then
				return "RGBA8_UNORM"
			end
		elseif bpp == 24 then
			if masksEqual(mask, FORMATS.RGB8_UNORM.mask) then
				return "RGB8_UNORM"
			end
		end
		return nil, string.format("uncompressed, %d bits, masks %08x %08x %08x %08x", bpp, mask[1], mask[2], mask[3], mask[4])
	elseif bit.band(flags, DDPF_FOURCC) ~= 0 and four ~= FOURCC_DX10 and four ~= FOURCC_GLI1 then
		if four == FOURCC_DXT1 then
			return "RGBA_DXT1_UNORM"
		end
		return nil, "FourCC " .. header:sub(76 + 8 + 1, 76 + 8 + 4)
	elseif four == FOURCC_DX10 and header10 then
		local dxgi = u32(header10, 1)
		if BY_DXGI[dxgi] then
			return BY_DXGI[dxgi]
		end
		return nil, "DXGI format " .. dxgi
	end
	return nil, "unrecognised header"
end

local Tex = {}
Tex.__index = Tex

Texture = {}
function Texture.new()
	return setmetatable({}, Tex)
end

-- Texture_c::Load: the file must start with "DDS " (no zstd here, unlike
-- dds_c in the renderer) and hold one face.
function Tex:Load(fileName)
	for k in pairs(self) do
		self[k] = nil
	end
	local f = io.open(fileName, "rb")
	if not f then
		texture.missing = texture.missing + 1
		note("cannot open %s", fileName)
		return false
	end
	local head = f:read(4 + 124 + 20) or ""
	local fileSize = f:seek("end")
	f:close()
	if #head < 128 or head:sub(1, 4) ~= "DDS " then
		note("not a DDS file (gli gives an empty texture): %s", fileName)
		return false
	end
	local flags = u32(head, 4 + 4 + 1)
	local height = u32(head, 4 + 8 + 1)
	local width = u32(head, 4 + 12 + 1)
	local mips = u32(head, 4 + 24 + 1)
	local caps2 = u32(head, 4 + 108 + 1)
	local four = u32(head, 76 + 8 + 1)
	local pfFlags = u32(head, 76 + 4 + 1)
	local offset = 128
	local header10
	if bit.band(pfFlags, DDPF_FOURCC) ~= 0 and (four == FOURCC_DX10 or four == FOURCC_GLI1) then
		header10 = head:sub(129, 148)
		offset = offset + 20
	end
	if bit.band(caps2, DDSCAPS2_CUBEMAP) ~= 0 or bit.band(caps2, DDSCAPS2_VOLUME) ~= 0
		or bit.band(flags, DDSD_DEPTH) ~= 0 then
		note("cube map or volume texture, refused like Texture_c: %s", fileName)
		return false
	end
	local arraySize = header10 and u32(header10, 13) or 0
	local key, what = formatOf(head, header10)
	self.width, self.height = width, height
	self.levels = bit.band(flags, DDSD_MIPMAPCOUNT) ~= 0 and mips or 1
	self.layers = math.max(arraySize, 1)
	self.file = fileName
	self.offset = offset
	if not key then
		note("format %s is not one SimpleGraphic names (formatStr <unknown>): %s", what, fileName)
		self.formatStr = "<unknown>"
		self.formatKey = what
		return true
	end
	local fmt = FORMATS[key]
	self.format = fmt
	self.formatKey = key
	self.formatStr = fmt.str
	self.size = layerSize(fmt, width, height, self.levels) * self.layers
	if offset + self.size ~= fileSize then
		note("data size %d does not match the file (%d bytes after the header): %s",
			self.size, fileSize - offset, fileName)
	end
	texture.loaded = texture.loaded + 1
	return true
end

function Tex:IsValid()
	return self.width ~= nil
end

function Tex:Info()
	if not self.width then
		note("Info() on an empty texture (SimpleGraphic would fail here)")
		return { formatId = 0, formatStr = "<unknown>", width = 0, height = 0, layerCount = 0, mipCount = 0 }
	end
	return {
		formatId = self.formatKey,
		formatStr = self.formatStr,
		width = self.width,
		height = self.height,
		layerCount = self.layers,
		mipCount = self.levels,
	}
end

function Tex:StackTextures(list)
	if #list == 0 then
		return false
	end
	local first = list[1]
	for i, src in ipairs(list) do
		if not src.format or src.layers ~= 1 or src.width ~= first.width or src.height ~= first.height
			or src.formatKey ~= first.formatKey or src.levels ~= first.levels then
			note("StackTextures refused (like Texture_c): texture %d (%s) differs from the first (%s)",
				i, tostring(src.file), tostring(first.file))
			return false
		end
	end
	for k in pairs(self) do
		self[k] = nil
	end
	self.width, self.height = first.width, first.height
	self.levels = first.levels
	self.layers = #list
	self.format = first.format
	self.formatKey = first.formatKey
	self.formatStr = first.formatStr
	self.size = first.size * #list
	self.parts = {}
	for i, src in ipairs(list) do
		self.parts[i] = { file = src.file, offset = src.offset, size = src.size }
	end
	return true
end

-- gli::save_dds for a 2D array: always the DX10 header.
local function ddsHeader(t)
	local fmt = t.format
	local caps = 0x1 + 0x2 + 0x4 + 0x1000 + DDSD_MIPMAPCOUNT -- CAPS, HEIGHT, WIDTH, PIXELFORMAT, MIPMAPCOUNT
	local pitch
	if fmt.compressed then
		caps = caps + 0x80000 -- LINEARSIZE
		pitch = t.size
	else
		caps = caps + 0x8 -- PITCH
		pitch = math.floor(t.width * fmt.bpp / 8)
	end
	local parts = {
		"DDS ",
		le32(124), le32(caps), le32(t.height), le32(t.width), le32(pitch), le32(0), le32(t.levels),
		string.rep("\0", 44),
		le32(32), le32(DDPF_FOURCC), "DX10", le32(fmt.bpp),
		le32(fmt.mask[1]), le32(fmt.mask[2]), le32(fmt.mask[3]), le32(fmt.mask[4]),
		le32(0x1000 + 0x400000), le32(0), string.rep("\0", 12), -- TEXTURE | MIPMAP
		le32(fmt.dxgi), le32(3), le32(0), le32(t.layers), le32(0), -- DX10: format, TEXTURE2D, misc, array size, alpha mode
	}
	return table.concat(parts)
end

ffi.cdef([[
size_t ZSTD_compressBound(size_t srcSize);
size_t ZSTD_compress(void* dst, size_t dstCapacity, const void* src, size_t srcSize, int compressionLevel);
unsigned ZSTD_isError(size_t code);
int ZSTD_defaultCLevel(void);
unsigned ZSTD_versionNumber(void);
]])
local zstd
local function zstdLib()
	if not zstd then
		local path = os.getenv("PLANNER_ZSTD_LIB")
		zstd = ffi.load(path and path ~= "" and path or "libzstd.so.1")
		local v = zstd.ZSTD_versionNumber()
		texture.zstdVersion = string.format("%d.%d.%d", math.floor(v / 10000), math.floor(v / 100) % 100, v % 100)
		if texture.zstdVersion ~= "1.5.7" then
			note("zstd %s: SimpleGraphic uses 1.5.7, the .zst bytes will differ (the DDS inside will not)", texture.zstdVersion)
		end
	end
	return zstd
end

function Tex:Save(fileName)
	if not self.parts or not self.format then
		return false
	end
	local wantZstd = fileName:match("%.zst$") ~= nil
	local inner = wantZstd and fileName:sub(1, -5) or fileName
	if not inner:match("%.dds$") then
		return false
	end
	local chunks = { ddsHeader(self) }
	for _, part in ipairs(self.parts) do
		local f = io.open(part.file, "rb")
		if not f then
			note("cannot read %s again", part.file)
			return false
		end
		f:seek("set", part.offset)
		local data = f:read(part.size) or ""
		f:close()
		if #data < part.size then
			-- gli copies Texture.size() bytes whatever the file holds; we pad.
			data = data .. string.rep("\0", part.size - #data)
		end
		chunks[#chunks + 1] = data
	end
	local data = table.concat(chunks)
	chunks = nil
	if wantZstd then
		local z = zstdLib()
		local cap = z.ZSTD_compressBound(#data)
		local dst = ffi.new("uint8_t[?]", cap)
		local n = z.ZSTD_compress(dst, cap, data, #data, z.ZSTD_defaultCLevel())
		if z.ZSTD_isError(n) ~= 0 then
			note("ZSTD_compress failed for %s", fileName)
			return false
		end
		data = ffi.string(dst, n)
	end
	local out = io.open(fileName, "wb")
	if not out then
		return false
	end
	out:write(data)
	out:close()
	texture.saved = texture.saved + 1
	return true
end

return texture
