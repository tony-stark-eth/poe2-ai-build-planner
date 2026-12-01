#!/usr/bin/env bash
# Runs inside the emscripten container (see build.sh). Inputs: /engine (read-only), output: /out.
set -euo pipefail
W=/tmp/w; mkdir -p "$W"; cd "$W"

fetch() { # fetch <url> <sha256> <dir>
  curl -fsSL -o "$3.tgz" "$1"
  echo "$2  $3.tgz" | sha256sum -c - >/dev/null
  mkdir "$3" && tar xzf "$3.tgz" -C "$3" --strip-components=1
}
fetch https://www.lua.org/ftp/lua-5.2.4.tar.gz b9e2e4aad6789b3b63a056d442f7b39f0ecfca3ae0f1fc0ae4e9614401b69f4b lua
fetch https://github.com/LuaDist/luabitop/archive/81bb23b0e737805442033535de8e6d204d0e5381.tar.gz d483d0241f907d26eb596ddb7ad5860686eb01974b32bcc8b566b4ec25811ce2 bitop
fetch https://github.com/starwing/luautf8/archive/a845c5b7f89995b7e1f10e34608fd2fa37ea9d87.tar.gz 16f2ccc142c44d569d8bef6f2b22f745e9cbc3f3cd3a4d6a0460e459530462ff utf8

# Lua seeds its string hash from the clock and from addresses (makeseed in lstate.c), so the order of `pairs` over string keys
# changed from one start to the next. A fixed seed makes the same input give the same bytes.
grep -q 'return luaS_hash(buff, p, h);' "$W/lua/src/lstate.c"
sed -i 's|return luaS_hash(buff, p, h);|return 0x504f4532u; /* fixed seed */|' "$W/lua/src/lstate.c"
grep -q 'fixed seed' "$W/lua/src/lstate.c"

SRCS=$(ls "$W"/lua/src/*.c | grep -v -E '/(lua|luac)\.c$' | sort)
emcc -O3 -DLUA_COMPAT_ALL -DLUA_USE_POSIX -I"$W/lua/src" -I"$W/bitop" -I"$W/utf8" \
  $SRCS "$W/bitop/bit.c" "$W/utf8/lutf8lib.c" /engine/main.c \
  -o /out/lua.js \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createLua -sENVIRONMENT=web,worker,node \
  -sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,UTF8ToString,stringToUTF8,lengthBytesUTF8,NODEFS --no-entry -lnodefs.js \
  -sEXPORTED_FUNCTIONS=_engine_open,_engine_run,_engine_call,_engine_status,_engine_memory,_engine_lua_kb,_malloc,_free \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB -sINITIAL_MEMORY=64MB -sSTACK_SIZE=5MB

cat > /out/SOURCES.txt <<EOT
Lua engine for the PoE2 build planner. Written by app/engine/build.sh; do not edit.

Sources (downloaded and checked against these SHA-256 sums at build time):
  Lua 5.2.4 (MIT)      https://www.lua.org/ftp/lua-5.2.4.tar.gz
                       b9e2e4aad6789b3b63a056d442f7b39f0ecfca3ae0f1fc0ae4e9614401b69f4b
  LuaBitOp 1.0.2 (MIT) https://github.com/LuaDist/luabitop commit 81bb23b0e737805442033535de8e6d204d0e5381
                       d483d0241f907d26eb596ddb7ad5860686eb01974b32bcc8b566b4ec25811ce2
  luautf8 0.3.0 (MIT)  https://github.com/starwing/luautf8 commit a845c5b7f89995b7e1f10e34608fd2fa37ea9d87
                       16f2ccc142c44d569d8bef6f2b22f745e9cbc3f3cd3a4d6a0460e459530462ff
Toolchain: $(emcc --version | head -1)
  image emscripten/emsdk:7.0.1@sha256:73aece2e0ab748487945ad117b79fc4d277e9f656e54fc800a9b1a0a6562715b
Own code: app/engine/main.c  $(sha256sum /engine/main.c | cut -d' ' -f1)
Build:    app/engine/build-in-container.sh  $(sha256sum /engine/build-in-container.sh | cut -d' ' -f1) (this file, as built)

Output SHA-256:
  lua.js    $(sha256sum /out/lua.js | cut -d' ' -f1)
  lua.wasm  $(sha256sum /out/lua.wasm | cut -d' ' -f1)
EOT
ls -l /out
