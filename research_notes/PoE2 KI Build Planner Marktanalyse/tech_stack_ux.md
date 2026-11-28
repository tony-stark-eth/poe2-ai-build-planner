# Tech stack and UX patterns for a PoE2 desktop build planner (as of 2026-11-28)

Scope note: about 20 tool calls were used. Several sub-questions are only partly answered; see Gaps. Search tools returned summaries and snippets, so some items are second-hand and marked.

## 1. Tauri vs Electron: current versions, size, memory, startup, update, signing

### Takeaway
Electron is at 45.x (Chromium 156) and Tauri at 2.12 (Sep 2026). Tauri wins clearly on installer size. The memory gap depends on platform and is not backed by a rigorous 2026 benchmark. Because Tauri uses three different system webviews, a GPU-heavy canvas behaves differently per OS.

### Cited Findings
- Electron stable lines, all dated 2026-11-24: 45.5.0 (Chromium 156.0.8078.109, Node 24.22.3), 44.11.6 (Chromium 152), 43.8.13 (Chromium 150). — [Electron releases](https://releases.electronjs.org/)
- Electron 40 (Jan 2026) shipped Chromium 144 and Node 24.11.1, which shows the roughly 8-week major cadence. Anything older than 3 majors is unsupported. — [Electron 40 blog](https://www.electronjs.org/blog/electron-40-0)
- Latest Tauri release found: 2.12.0 on 2026-09-26. The release adds an app exit function and raises the minimum Android Gradle version to 8.13. — [Tauri 2.12.0 release](https://v2.tauri.app/release/tauri/v2.12.0/); [Tauri blog](https://v2.tauri.app/blog/). tauri-runtime-wry 2.11.3 dates from Jun 2026. — [Tauri release index](https://v2.tauri.app/release/)
- Hello-world bundle: Tauri 3.2 MB vs Electron 85 MB (Electron 34.x). Six-window test: about 172 MB for Tauri vs 409 MB for Electron. On macOS, Electron renderers used about 2x the memory of WKWebView for the same window. Startup difference was negligible in that simple test. Blog benchmark, not rigorous. — [Hopp, DEV](https://dev.to/gethopp/tauri-vs-electron-performance-bundle-size-and-the-real-trade-offs-1el4)
- tech-insider claims 42 MB vs 168 MB idle memory, with no stated method. One figure in it looks like a bundle size mislabeled as memory. Treat as unreliable. — [tech-insider](https://tech-insider.org/tauri-vs-electron-2026/)
- On Windows, Tauri uses WebView2 (Chromium), so memory is similar to Electron. A Tauri issue reported that Tauri memory grew quickly in real use. — [tauri#5889](https://github.com/tauri-apps/tauri/issues/5889)
- Opinion: many articles overstate Tauri's memory advantage because they compare macOS WKWebView with Chromium. — [DEV post via search](https://dev.to/devtoolpicks/tauri-vs-electron-for-indie-hackers-in-2026-honest-comparison-o0e)

### Inferences
- For Windows players, Tauri (WebView2) and Electron render with the same Chromium engine family, so canvas performance should be close. Tauri's advantage there is mainly installer size.
- Electron means one engine on all three OSes, so the Linux dev machine behaves like the Windows users' machines.

### Gaps
- Auto-update and code-signing details (Tauri updater plugin, Electron autoUpdater, Windows signing cost, macOS notarization) were not researched. No measured startup times for 2026 were found.

## 2. WebGL / WebGPU in system webviews, Linux problems, alternative runtimes

### Takeaway
On Linux, Tauri uses WebKitGTK. Tauri's own documentation warns that WebGL can silently fall back to a slow path, and WebGPU is not available there as far as found. This is the main risk for a PixiJS tree on the Linux dev machine. CEF and Verso are options but their maturity is unconfirmed.

### Cited Findings
- Tauri docs: WebGL2 context creation can succeed while backed by a software rasterizer, with no error. The renderer string is masked ("Apple GPU on every Linux machine"). Symptoms are high input latency and low frame rates in WebGL-heavy views such as maps and charts. Recommendation: ship a non-WebGL fallback on Linux and consider a user setting to switch. — [Tauri Linux Graphics Issues](https://v2.tauri.app/develop/debug/linux-graphics/)
- Env vars: `WEBKIT_DISABLE_DMABUF_RENDERER=1` fixes NVIDIA blank window and Error 71 but disables the faster path. `__NV_DISABLE_EXPLICIT_SYNC=1` often fixes Wayland Error 71 at no cost. `WEBKIT_DISABLE_COMPOSITING_MODE=1` is a last resort. NVIDIA drivers older than 545 often need `nvidia_drm.modeset=1`. — [Tauri Linux Graphics Issues](https://v2.tauri.app/develop/debug/linux-graphics/)
- WebKit bug 278695 (GTK): slow WebGL framerate and sluggish panning on a heavy 3D map demo, status NEW. — [WebKit bug 278695](https://bugs.webkit.org/show_bug.cgi?id=278695)
- A GeoLibre write-up claims WebKitGTK runs WebGL work on the main thread while Chromium spreads it across threads. One project's claim, not an official finding. — [instagit](https://instagit.com/opengeos/GeoLibre/how-to-debug-webkitgtk-performance-linux/)
- WebGPU: Safari 26.0 ships WebGPU on macOS 26, iOS 26 and later. A flicker bug made it unusable in Safari 26.2 and it is reported fixed in 26.4. Firefox has it on Windows and macOS Tahoe ARM64; Linux in progress. — [WebKit bug 299237 area](https://bugs.webkit.org/show_bug.cgi?id=299237); [web.dev](https://web.dev/blog/webgpu-supported-major-browsers)
- WebKitGTK WebGPU: a 2023 maintainer reply said it was unsupported and nobody was working on it. Bug "[GTK] WebGPU support" has no resolution found. Possibly outdated (2023). — [WebKit bug 257694](https://bugs.webkit.org/show_bug.cgi?id=257694); [webkit-gtk list](https://lists.webkit.org/pipermail/webkit-gtk/2023-October/003947.html)
- Tauri experimental Verso (Servo-based) integration was announced Mar 2025; the Tauri blog shows no later status post. — [Tauri blog](https://v2.tauri.app/blog/)
- tauri-apps/cef-rs: Rust CEF bindings, about 1,147 commits, 501 stars, Linux/macOS/Windows on x64 and ARM64. crates.io `cef` versions track Chromium (146.5.0, 150.2.1 seen). A Mar 2026 Tauri issue says CEF webviews lack back/forward/reload API. A third-party fork pins CEF 146.4.1. Official status of a Tauri CEF runtime was not confirmed. — [cef-rs](https://github.com/tauri-apps/cef-rs); [docs.rs cef](https://docs.rs/crate/cef/=150.2.1)

### Inferences
- If Linux support matters, either Electron or Tauri with CEF gives a consistent Chromium. Plain Tauri on Linux needs a Canvas2D or WebGL fallback and real-hardware testing.
- WebGPU should not be a requirement. WebGL2 is the safe target; WebGPU is optional on Windows and macOS only.

### Gaps
- No measured WebGL frame rates on WebKitGTK for a sprite scene. WebGPU status in WebKitGTK for 2025-2026 was not found. Official CEF runtime status unknown.

## 3. Embedding the PoB calculation engine (mlua, WASM, Electron)

### Takeaway
Two web ports show that PoB's Lua can run unmodified in a Web Worker as Lua 5.2 in WASM (not LuaJIT). Native LuaJIT via mlua is feasible but I found no benchmarks.

### Cited Findings
- mlua supports LuaJIT via the `luajit` feature and builds it from source with the `vendored` feature (luajit-src). Tested on Windows/macOS/Linux in CI. Vendored mode for loadable modules on Windows has caveats. LuaJIT on macOS needs `MACOSX_DEPLOYMENT_TARGET`. — [mlua README](https://github.com/mlua-rs/mlua); [mlua discussion #390](https://www.github.com/mlua-rs/mlua/discussions/390)
- mlua latest seen on docs.rs: 0.12.x. — [docs.rs](https://docs.rs/crate/mlua/0.12.1)
- pob-web (atty303, pob.cool, MIT): PoB Lua unmodified, custom Lua 5.2 compiled to WASM with Emscripten, WebGL renderer for PoB's immediate-mode drawing, and a benchmark task with no published results. — [atty303/pob-web](https://github.com/atty303/pob-web)
- krauthaufen/pob-web (PoB2, pob.awx.at): Lua 5.2 in WASM inside a Web Worker, `lua-shims.ts` for LuaJIT compatibility (`bit`, `jit`, `utf8`), PixiJS 8 with WebGL tree renderer, BC7-decoded DDS atlases converted to PNG at build time, node power heatmap, path cost display, stat search, touch support. `pob-lua.json` about 34 MB (about 3.8 MB gzipped). Installable as PWA. — [krauthaufen/pob-web](https://github.com/krauthaufen/pob-web)
- PoB is single-threaded Lua, and its UI blocks during heavy work. — [Reddit thread via search](https://lr.us.psf.lt/r/pathofexile/comments/1bm62ww/path_of_building_community_2400_324_tree_new/kw9wqsk/?context=3)

### Inferences
- A worker or sidecar process for the calc engine keeps the UI responsive. PoB2's code expects a LuaJIT-like environment, which favors native mlua or a LuaJIT sidecar for speed; WASM Lua 5.2 needs shims and is likely slower (no measurement found).

### Gaps
- No benchmark of mlua+LuaJIT vs WASM Lua for PoB2 calcs. The headless API of PoB2 (HeadlessWrapper) licensing and update workflow were not examined.

## 4. Rendering technology and existing tree viewers

### Takeaway
PixiJS 8 is the proven choice (krauthaufen pob-web uses it with a 5,000-node-class tree). Plain Canvas2D viewers also exist. No measured 60 fps number for 3-5k nodes was found.

### Cited Findings
- PixiJS v8 launch benchmarks (Bunnymark, PixiJS's own): 100k moving sprites CPU about 50 ms to about 15 ms, GPU about 9 ms to about 2 ms; 100k static sprites CPU about 21 ms to about 0.12 ms. — [Pixi v8 launch](https://pixijs.com/blog/pixi-v8-launches)
- v8 falls back to WebGL when WebGPU is unavailable. WebGPU is not automatically faster because Pixi is usually CPU-bound; it helps most with many batch breaks (filters, masks, blend modes). Via a Chinese mirror of the launch post. — [mirror](https://pixi.nodejs.cn/blog/pixi-v8-launches)
- PixiJS 8.16.0 and a June 2026 update post exist; the exact latest version was not checked. — [Pixi 8.16.0](https://pixijs.com/blog/8.16.0); [Pixi June 2026](https://pixijs.com/blog/june-2026)
- A poe2 planner uses Vite, React, Zustand, Canvas2D. poe2builds.ai is described as plain Canvas2D (second-hand). EmmittJ/SkillTree_TypeScript is the base of Path of Pathing; its renderer was not verified. — [poe2-tools/poe2-build-planner](https://github.com/poe2-tools/poe2-build-planner); [Reddit via search](https://lr.us.psf.lt/r/pathofexile/comments/171ldl7/presenting_pathofpathingcom_a_skill_tree_website)

### Inferences
- 3-5k sprites is about 30-50x below Pixi's 100k-sprite benchmarks, so rendering cost should not be the bottleneck on a working GPU path. The bottleneck is the Linux WebKitGTK path (Section 2). Culling, atlases and batching matter mostly there.

### Gaps
- Not researched: three.js, regl, sigma.js, deck.gl comparisons; internals of GGG, Maxroll, poe2db and poe.ninja viewers. No measured fps for any tree viewer.

## 5. Tree UX patterns and praised tools

### Takeaway
Little direct evidence was found. Known in-product patterns: stat search, path cost, node power heatmap (pob-web), respec recording (Maxroll). Player requests point to shortest-path preview and live point totals.

### Cited Findings
- Maxroll PoE2 planner alpha: passive tree with variant trees, level progression steps with Prev/Next, a "record respec" button to capture respec steps, alerts for strengths/weaknesses. — [Maxroll alpha](https://maxroll.gg/poe2/news/announcing-the-maxroll-poe2planner-alpha)
- Player requests on the GGG forum: hold shift to highlight and count the shortest path, search/filter on the tree, live total of available and allocated points, recommended nodes similar to PoB power nodes. — [forum 3767066](https://www.pathofexile.com/forum/view-thread/3767066); [forum 3825737](https://web.poecdn.com/forum/view-thread/3825737)
- Maxroll's Last Epoch planner is called best by one guide (one outlet's opinion). A Last Epoch Tools forum user reported 80-85% CPU on the tree screen. — [ginx.tv](https://www.ginx.tv/en/?p=61161); [LE forum](https://forum.lastepoch.com/t/last-epoch-tools-build-planner/28469)

### Gaps
- No evidence found on semantic zoom, command palette, minimap, comparison view or natural-language search in any PoE tool. Grim Tools UX not documented in results.

## 6. Complaints about tree UX

### Takeaway
Complaints are mostly about the in-game tree: clutter, weak small nodes, and missing information. PoB-specific UX complaints were not found directly.

### Cited Findings
- Tree described as overwhelming; only about 122 points to spend, so players use a small slice. — [forum 3767066](https://www.pathofexile.com/forum/view-thread/3767066)
- Tree visuals "a bit of a mess". — [forum 3631742](https://www.pathofexile.com/forum/view-thread/3631742)
- Request for a live allocated/available point total and automatic refund of invalid allocations. — [forum 3677468](https://web.poecdn.com/forum/view-thread/3677468)
- UI feedback: switching Character/Skills visibly rebuilds the tree and flickers. — [forum 3913810](https://web.poecdn.com/forum/view-thread/3913810)
- GGG is adding an in-game build planner (reported May 2026). — [PC Gamer-class source via search](https://frvr.com/blog/path-of-exile-2s-build-planner-was-designed-for-new-and-old-players-alike-as-ggg-simply-admits-builds-are-hard-to-follow-in-our-game/) (secondary source)
- PoB2 launched Dec 2024 to wide praise but with accuracy gaps. — [GamesRadar](https://www.gamesradar.com/games/action-rpg/path-of-exile-2-players-say-the-official-launch-of-the-game-is-here-now-that-the-arpgs-unofficial-build-simulator-has-launched-finally-we-can-play-the-real-game/)

### Gaps
- No Reddit or GitHub issue threads on PoB/PoB2 tree UX were read in full.

## 7. AI assistant UX next to a canvas

### Takeaway
The consistent pattern is: proposed changes shown as a reviewable diff, per-change and bulk accept/reject, in the main surface rather than only in chat. Evidence is vendor docs, not user research.

### Cited Findings
- Qoder: green/red inline diff with accept/reject per block and per file. — [Qoder](https://docs.qoder.com/user-guide/diff-view)
- Tiptap AI Toolkit: tracked-changes mode and preview-diff mode, accept/reject per suggestion or all. — [Tiptap](https://tiptap.dev/docs/content-ai/capabilities/ai-toolkit/agents/review-changes)
- Liveblocks: editor switches to read-only diff while changes are pending. — [Liveblocks](https://liveblocks.io/blog/building-an-ai-copilot-inside-your-tiptap-text-editor)
- Google Antigravity puts accept/reject in the editor because the diff is most readable there; Alibaba Lingma lists multi-file changes in chat with batch controls. — [Google forum](https://discuss.ai.google.dev/t/purpose-of-accept-reject-in-editor-view/121145); [Alibaba](https://www.alibabacloud.com/help/doc-detail/2979965.html)
- Layout: persistent left panel (ChatGPT Canvas, Lovable) vs collapsible right panel (Copilot style); a single design essay's view. — [UX Collective](https://uxdesign.cc/where-should-ai-sit-in-your-ui-1710a258390e)
- HITL patterns list: inline accept/reject/edit, diff, partial acceptance, confirmation gates. — [rdinkar blog](https://rdinkarblog.vercel.app/blog/how-to-build-ai-assisted-uis-architecture-patterns-for-frontend-engineers)

### Inferences
- For a tree: ghost-highlight proposed nodes/paths on the canvas (added green, removed red), with accept/reject per branch and a point-delta summary, mirrors these patterns. Goal sliders and node-level "why" explanations were not found in any source and are my suggestions.

### Gaps
- No sourced examples for goal sliders, streaming progress, or explanations in canvas tools; pages were read only as snippets.

## 8. Distribution: desktop vs web vs both

### Takeaway
Web ports of PoB already exist and run offline as PWAs, so one web codebase wrapped in a shell is realistic. User preference data was not found.

### Cited Findings
- pob.cool and pob.awx.at run PoB in the browser; the latter is an installable PWA. — [atty303/pob-web](https://github.com/atty303/pob-web); [krauthaufen/pob-web](https://github.com/krauthaufen/pob-web)
- Browser PoB limitations: account import needs a CORS proxy, and POESESSID cookie is rejected. — [atty303/pob-web](https://github.com/atty303/pob-web)
- Overlay example: exile-build-poe desktop overlay with a passive tree canvas (second-hand). — [ecosyste.ms](https://awesome.ecosyste.ms/projects/github.com%2Felyelxd%2Fexile-build-poe)

### Gaps
- No survey or thread on what PoE users prefer (offline, second monitor, overlay, speed). Not researched: ToS stance on overlays.
