// Entry points of the Lua engine, called from JavaScript (Web Worker or Node).
// One Lua state per module instance. Strings cross the boundary as NUL-terminated UTF-8.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#include <emscripten/heap.h>
#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"

int luaopen_bit(lua_State *L);
int luaopen_utf8(lua_State *L);

static lua_State *L = NULL;
static int last_status = 0;
static char *buf = NULL;
static size_t buf_cap = 0;

static const char *keep(const char *s, size_t len) {
  if (len + 1 > buf_cap) {
    buf_cap = len + 1 + 4096;
    buf = (char *)realloc(buf, buf_cap);
  }
  memcpy(buf, s, len);
  buf[len] = 0;
  return buf;
}

static int l_now(lua_State *S) { lua_pushnumber(S, emscripten_get_now()); return 1; }
static int l_heap(lua_State *S) { lua_pushnumber(S, (lua_Number)emscripten_get_heap_size()); return 1; }
static int l_setenv(lua_State *S) { setenv(luaL_checkstring(S, 1), luaL_checkstring(S, 2), 1); return 0; }

static int traceback(lua_State *S) {
  const char *msg = lua_tostring(S, 1);
  luaL_traceback(S, S, msg ? msg : "(error object is not a string)", 1);
  return 1;
}

// Calls the function on top of the stack with `nargs` arguments below it; stores the first result (or the error).
static const char *finish(int nargs) {
  int base = lua_gettop(L) - nargs;
  lua_pushcfunction(L, traceback);
  lua_insert(L, base);
  int rc = lua_pcall(L, nargs, 1, base);
  lua_remove(L, base);
  last_status = rc ? 1 : 0;
  size_t len = 0;
  const char *s = lua_tolstring(L, -1, &len);
  const char *res = s ? keep(s, len) : keep("", 0);
  lua_pop(L, 1);
  return res;
}

EMSCRIPTEN_KEEPALIVE int engine_open(void) {
  if (L) return 1;
  L = luaL_newstate();
  luaL_openlibs(L);
  lua_getglobal(L, "package");
  lua_getfield(L, -1, "preload");
  lua_pushcfunction(L, luaopen_bit);  lua_setfield(L, -2, "bit");
  lua_pushcfunction(L, luaopen_utf8); lua_setfield(L, -2, "lua-utf8");
  lua_pop(L, 2);
  lua_pushcfunction(L, l_now);    lua_setglobal(L, "wasm_now");
  lua_pushcfunction(L, l_heap);   lua_setglobal(L, "wasm_heap");
  lua_pushcfunction(L, l_setenv); lua_setglobal(L, "wasm_setenv");
  return 0;
}

// Runs a chunk of Lua source. Returns its first result as a string, or the error message; see engine_status().
EMSCRIPTEN_KEEPALIVE const char *engine_run(const char *code, const char *name) {
  if (luaL_loadbuffer(L, code, strlen(code), name)) {
    last_status = 1;
    const char *msg = lua_tostring(L, -1);
    const char *res = keep(msg ? msg : "", msg ? strlen(msg) : 0);
    lua_pop(L, 1);
    return res;
  }
  return finish(0);
}

// Calls engine_api[fn](arg) and returns its string result, or the error message; see engine_status().
EMSCRIPTEN_KEEPALIVE const char *engine_call(const char *fn, const char *arg) {
  lua_getglobal(L, "engine_api");
  if (!lua_istable(L, -1)) { lua_pop(L, 1); last_status = 1; return keep("engine_api is not defined", 25); }
  lua_getfield(L, -1, fn);
  lua_remove(L, -2);
  if (!lua_isfunction(L, -1)) {
    lua_pop(L, 1);
    last_status = 1;
    char msg[256];
    int n = snprintf(msg, sizeof msg, "engine_api.%s is not a function", fn);
    return keep(msg, (size_t)n);
  }
  lua_pushstring(L, arg);
  return finish(1);
}

EMSCRIPTEN_KEEPALIVE int engine_status(void) { return last_status; }
EMSCRIPTEN_KEEPALIVE double engine_memory(void) { return (double)emscripten_get_heap_size(); }
EMSCRIPTEN_KEEPALIVE double engine_lua_kb(void) { return L ? (double)lua_gc(L, LUA_GCCOUNT, 0) + (double)lua_gc(L, LUA_GCCOUNTB, 0) / 1024.0 : 0; }
