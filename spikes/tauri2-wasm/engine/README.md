# PoB2 on Lua-in-WebAssembly (spike)

Question: can Path of Building 2 run headless on a stock PUC Lua compiled to Wasm (Emscripten, run by Node), and how
much slower and larger is it than the LuaJIT baseline? Same unchanged `../../pob2-headless/bench.lua`, same build
(`sample-build-realistic.xml`), same Docker host.

## Result (PoB2 commit 601768bd, 50 iterations, quiet machine, two runs)

| | LuaJIT | Lua 5.2.4 on Wasm | factor |
|---|---|---|---|
| start-up, in script (median of 3) | 1.47 s | 3.06 s | 2.1x |
| start-up, whole process | - | 4.1 s | |
| recalculation, median | 10.6 / 10.8 ms | 34.9 / 34.2 ms | 3.2x |
| search step (alloc + recalc + dealloc), median | 19.8 / 19.8 ms | 81.1 / 79.1 ms | 4.0x |
| Lua heap after start-up | 208 MB | 183 MB | |
| RSS at start of benchmark | 536 MB | 629 MB | |
| Wasm heap / Node RSS at end | - | 763 MB / 775-810 MB | |
| RSS growth per search step (steps 100-500) | 505-823 KB | 275-311 KB | noisy |

Correctness: all ten values (TotalDPS, AverageDamage, Life, Mana, EnergyShield, Evasion, Armour, Str, Dex, Int)
are bit-identical to 17 digits (TotalDPS 998.96666666666681). Both engines also print the same 14 "missing node" lines.

Engine: Lua 5.2.4, `-DLUA_COMPAT_ALL -DLUA_USE_POSIX`, emcc 7.0.1 `-O3 -s NODERAWFS=1 -s ALLOW_MEMORY_GROWTH=1
-s MAXIMUM_MEMORY=4GB -s STACK_SIZE=5MB`, plus LuaBitOp 1.0.2 (`bit`) and starwing/luautf8 (`lua-utf8`).
`lua.wasm` is 382 KB, `lua.js` 77 KB.

## What PoB2 needed beyond plain Lua (all in `prelude.lua` / `dialect.lua`, nothing edited in the clone)

PoB2's source is not plain LuaJIT. The test image's LuaJIT accepts extensions that no PUC Lua parses, so the
prelude rewrites source in memory at load time (line numbers are kept):

- `a += b`, `-=`, `..=` (about 15 places), `a?.b` / `a?.[k]` (8), `continue` statements (4), and `|a, b| -> expr`
  lambdas (1) are rewritten by `dialect.lua` (regex/line based, enough for this commit, not a general parser).
- `jit` table (`jit.opt.start`, `jit.off`), global `bit`, `unpack`/`loadstring`/`table.maxn` fallbacks,
  empty `lcurl.safe`, and a fake `ffi` that only offers `clock_gettime` for bench.lua.
- `string.format("%d", inf/nan)` raises on Lua 5.2 but not LuaJIT; wrapped with a retry that clamps the number
  (adds one pcall per format call, a small cost included in the Wasm timings).
- `package.searchers[2]`, `loadfile`, `dofile` replaced by one loader that applies the rewrite and logs opened files.

Not needed: setfenv/getfenv, a real ffi, curl.

## Files opened (start-up + benchmark)

321 files, 106.2 MB. 119 of them are `.dds.zst` tree images (82.9 MB) that PoB2 only probes with `io.open`
(headless never decodes them), so the real working set is 202 files, 23.3 MB. Largest non-image files:
`TreeData/0_5/tree.lua` 2.52 MB, `Data/ModItemExclusive.lua` 1.78 MB, `Data/ModCache.lua` 1.53 MB,
`Data/Skills/act_int.lua` 1.36 MB, `Data/ModScalability.lua` 1.29 MB. Largest images: 40.8 MB, 12.0 MB, 3.1 MB,
3.1 MB, 2.7 MB. (The probe means a phone build must still provide empty placeholder files for the images, or the
loader must stub the existence checks.)

## Reproduce

```bash
CLONE=<path to PathOfBuilding-PoE2 clone>
spikes/tauri2-wasm/engine/build.sh                      # Docker emscripten/emsdk, downloads Lua/LuaBitOp/luautf8 inside
spikes/tauri2-wasm/engine/compare.sh "$CLONE" 50 3      # correctness check + both columns (about 4 minutes)
spikes/tauri2-wasm/engine/run-wasm.sh "$CLONE" MODE=real ITER=50 FILELOG=1   # only the Wasm side, with file log
```

Build output (`build/`) is git-ignored. Everything runs in Docker with the clone mounted read-only.

## Caveats

- Timings come from a shared workstation; one earlier run under load gave LuaJIT 21-30 ms. Always check `uptime`.
- RSS growth per step is noisy (GC timing) and the Wasm heap never shrinks, so only the order of magnitude counts.
- Wasm memory includes the Lua heap plus malloc overhead; peak is the final heap size, since it only grows.
- The source rewrite is tied to this PoB2 commit; new extension syntax upstream will break parsing again.
