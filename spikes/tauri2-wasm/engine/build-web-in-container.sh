#!/bin/bash
# Runs inside emscripten/emsdk. Browser/worker build (in-memory FS, ES module) -> /out
set -euo pipefail
W=/tmp/w; mkdir -p $W /out; cd $W
curl -fsSL https://www.lua.org/ftp/lua-5.2.4.tar.gz | tar xz
mkdir bitop && curl -fsSL https://github.com/LuaDist/luabitop/archive/refs/heads/master.tar.gz | tar xz -C bitop --strip-components=1
mkdir utf8 && curl -fsSL https://github.com/starwing/luautf8/archive/refs/heads/master.tar.gz | tar xz -C utf8 --strip-components=1
LUA=$W/lua-5.2.4/src
SRCS=$(ls $LUA/*.c | grep -v -E '/(lua|luac)\.c$')
emcc -O3 -DLUA_COMPAT_ALL -DLUA_USE_POSIX -I$LUA -I$W/bitop -I$W/utf8 \
  $SRCS $W/bitop/bit.c $W/utf8/lutf8lib.c /engine/main.c \
  -o /out/lua-web.js \
  -s MODULARIZE=1 -s EXPORT_ES6=1 -s EXPORT_NAME=createLua -s ENVIRONMENT=web,worker,node \
  -s FORCE_FILESYSTEM=1 -s EXPORTED_RUNTIME_METHODS=FS,callMain -s INVOKE_RUN=0 -s EXIT_RUNTIME=0 \
  -s ALLOW_MEMORY_GROWTH=1 -s MAXIMUM_MEMORY=4GB -s INITIAL_MEMORY=64MB -s STACK_SIZE=5MB
cp /engine/prelude.lua /engine/dialect.lua /engine/webbench.lua /spike/sample-build-realistic.xml /out/
ls -l /out
