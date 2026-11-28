// Minimal Lua host for the PoB2 Wasm spike: registers `bit` (LuaBitOp) and
// `lua-utf8` (luautf8) as preloaded modules and exposes two timing/memory helpers.
#include <stdio.h>
#include <stdlib.h>
#include <emscripten.h>
#include <emscripten/heap.h>
#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"

int luaopen_bit(lua_State *L);
int luaopen_utf8(lua_State *L);

static int l_now(lua_State *L) { lua_pushnumber(L, emscripten_get_now()); return 1; }          /* ms, monotonic */
static int l_heap(lua_State *L) { lua_pushnumber(L, (double)emscripten_get_heap_size()); return 1; } /* bytes */

static int l_setenv(lua_State *L) { setenv(luaL_checkstring(L, 1), luaL_checkstring(L, 2), 1); return 0; }

int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: lua.js script.lua [args]\n"); return 2; }
  lua_State *L = luaL_newstate();
  luaL_openlibs(L);
  lua_getglobal(L, "package"); lua_getfield(L, -1, "preload");
  lua_pushcfunction(L, luaopen_bit);  lua_setfield(L, -2, "bit");
  lua_pushcfunction(L, luaopen_utf8); lua_setfield(L, -2, "lua-utf8");
  lua_pop(L, 2);
  lua_pushcfunction(L, l_now);  lua_setglobal(L, "wasm_now");
  lua_pushcfunction(L, l_heap); lua_setglobal(L, "wasm_heap");
  lua_pushcfunction(L, l_setenv); lua_setglobal(L, "wasm_setenv");
  lua_createtable(L, argc, 0);
  for (int i = 1; i < argc; i++) { lua_pushstring(L, argv[i]); lua_rawseti(L, -2, i - 1); }
  lua_setglobal(L, "arg");
  int rc = luaL_dofile(L, argv[1]);
  if (rc) { fprintf(stderr, "%s\n", lua_tostring(L, -1)); }
  lua_close(L);
  return rc ? 1 : 0;
}
