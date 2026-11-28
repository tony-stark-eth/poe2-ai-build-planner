#!/bin/bash
# Runs inside emscripten/emsdk. Downloads sources to /tmp, builds /engine/build/lua.{js,wasm}.
set -euo pipefail
W=/tmp/w; mkdir -p $W /engine/build; cd $W
curl -fsSL https://www.lua.org/ftp/lua-5.2.4.tar.gz | tar xz
mkdir bitop && curl -fsSL https://github.com/LuaDist/luabitop/archive/refs/heads/master.tar.gz | tar xz -C bitop --strip-components=1
mkdir utf8 && curl -fsSL https://github.com/starwing/luautf8/archive/refs/heads/master.tar.gz | tar xz -C utf8 --strip-components=1
LUA=$W/lua-5.2.4/src
SRCS=$(ls $LUA/*.c | grep -v -E '/(lua|luac)\.c$')
emcc -O3 -DLUA_COMPAT_ALL -DLUA_USE_POSIX -I$LUA -I$W/bitop \
  $SRCS $W/bitop/bit.c $W/utf8/lutf8lib.c -I$W/utf8 /engine/main.c \
  -o /engine/build/lua.js \
  -s NODERAWFS=1 -s ENVIRONMENT=node -s ALLOW_MEMORY_GROWTH=1 -s MAXIMUM_MEMORY=4GB \
  -s STACK_SIZE=5MB -s EXIT_RUNTIME=1 -s INITIAL_MEMORY=64MB
ls -l /engine/build
