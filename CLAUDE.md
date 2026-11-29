# CLAUDE.md

Automatic, interactive build planner for Path of Exile 2 (desktop app). Target: a first release for the PoE2 1.0 launch on 11 December 2026.

## Read first

- `task_plan.md`: milestones, decisions, risks. `progress.md`: what was done per session.
- `reports/PoE2 KI Build Planner Marktanalyse.md`: research behind the plan. Do not redo this research; extend it.

## Planning files

A task is done only when `task_plan.md` (checkbox, error log), `progress.md` (session entry) and `README.md` reflect it. Detailed plans per milestone go in `docs/plan/`. The planning files are written in German; code, comments, README and commit messages are in English.

`README.md` is the public face of the project and how the project owner follows the progress. It has a part for players (plain language, no jargon; the target reader wants to pick a class, get a build and play) and a part for developers. Every pull request that changes what the app can do updates it in the same pull request: move items between "What works today" and "What comes next" ("What works today" stays a short list, one line per feature; the details go into "Recent changes"), add one line at the top of "Recent changes" (keep about eight), correct the "Measured" table when a number changes, and replace a screenshot in `docs/screenshots/` when the interface it shows has visibly changed. Keep the "Credits" section in line with what the app actually uses; Path of Building always comes first there. The milestone table is generated: run `app/build.sh readme` after changing checkboxes in `task_plan.md`; CI fails when it is out of date. When a milestone heading changes, update its English name in `scripts/readme-status.mjs`. Promise nothing in the README that the plan does not contain, and mark planned things as planned.

## Hard rules

- No game data and no game art in this repository. GGG's tree export has no license; the app downloads it and the Path of Building 2 data at run time. One exception, approved by the project owner on 2026-11-28: the three reference builds in `app/engine/reference/` (public ladder builds from poe.ninja, without account or character names), which the engine comparison and CI use. Do not add further builds without asking. A second exception, approved on the same day: screenshots of the running app in `docs/screenshots/` for the README (they show GGG's tree art). Keep them few, at most 1280 pixels wide, and replace them instead of adding more. A third exception, approved on 2026-11-29: the campaign facts Path of Building 2 does not hold, one small hand-curated file per game version in `app/src/rules/campaign/` (area levels of the acts, ascendancy trials, support sockets, endgame entry). Every line is written in own words and names its source, the patch the source speaks about and its date; what the sources do not settle goes under `unconfirmed`, never under `facts`. A file belongs to one game version and stays when a newer version gets its own, so that output made for an old version can be made again. Nothing is copied from the game or from a page.
- The app must show that it is not affiliated with or endorsed by Grinding Gear Games.
- No revenue features. GGG's third-party policy does not allow commercial use of its content.
- Every number shown to the user comes from the Path of Building 2 engine, pinned to a commit. The language model never calculates; the app must work without a model.
- The app never reads game memory or game files and never automates the game.
- Path of Building 2 code is third-party code: run it in a container or a child process, never patch the downloaded copy and never copy it into this repository.
- Changes to Path of Building 2 go into the fork `tony-stark-eth/PathOfBuilding-PoE2`: branch `dev` mirrors upstream untouched, branch `planner` is upstream plus small single-purpose commits, each one written to be sent upstream as a pull request. Prefer a shim loaded from outside over a patch. The app pins a commit of `planner` and shows the upstream base commit and the list of own patches. `.github/workflows/sync-pob2-fork.yml` fast-forwards `dev`, rebases `planner` and runs upstream's tests every six hours; never push to the fork's `dev` by hand.
- `.github/workflows/watch-tree-export.yml` checks GGG's tree export every three hours and opens an issue when it has moved past the commit pinned in `app/src/data/sources.ts`, with the result of the real-export tests against the new data. Getting game data earlier by reading game files (data mining) is ruled out.

## Measured facts

Path of Building 2 headless under LuaJIT (`spikes/pob2-headless/`, numbers in `progress.md`): about 21 ms per search step, about 230 MB per process, memory grows per step, so worker processes must be recycled.

Reproduce, with a shallow clone of `PathOfBuildingCommunity/PathOfBuilding-PoE2` (branch `dev`):

```bash
spikes/pob2-headless/run.sh <path-to-clone> real 50   # timings and memory on the realistic build
spikes/pob2-headless/run.sh <path-to-clone> diag 25   # which outputs react to each candidate node
```

Path of Building 2 on Lua 5.2 compiled to WebAssembly (`spikes/tauri2-wasm/`, numbers in `progress.md`): same results as LuaJIT, about 95 ms per search step in desktop Chromium and 191 ms on a phone, 330 to 480 MB of WebAssembly memory. PoB2 uses syntax only its LuaJIT accepts (`+=`, `?.`, `continue`, `|a| -> expr`); `spikes/tauri2-wasm/engine/dialect.lua` rewrites it at load time.

```bash
spikes/tauri2-wasm/engine/build.sh && spikes/tauri2-wasm/engine/compare.sh <path-to-clone> 50 3   # LuaJIT vs WebAssembly under Node
spikes/tauri2-wasm/engine/browser-test.sh    # engine in a Web Worker in headless Chromium, data loaded from GitHub
spikes/tauri2-wasm/app/build.sh android      # Tauri 2 test app as APK (also: linux, web); everything runs in Docker
```

This machine has no display. Test user interface code in headless Chromium; rendering speed can only be measured on a real device.

## App

`app/` is the product app (Tauri 2, Vite, TypeScript, Preact, PixiJS 8). Everything runs in Docker, nothing is installed on the host:

```bash
app/build.sh lint      # Biome and tsc
app/build.sh test      # Vitest
app/build.sh e2e       # Playwright in headless Chromium: fixed specs, then the live spec against the real export
app/build.sh web       # also: linux, android
app/build.sh rust-test # cargo test in app/src-tauri (the local MCP server and its stdio bridge)
app/build.sh engine    # Lua 5.2.4 as WebAssembly into app/public/engine (committed; CI checks that a fresh build is identical)
app/build.sh engine-test <PoB2 clone>       # translator tests: every Lua file of the pinned commit must compile
app/build.sh engine-compare <PoB2 clone>    # LuaJIT against WebAssembly on the reference builds, to the last digit
app/build.sh engine-manifest <PoB2 clone>   # rewrites app/src/engine/pob-manifest.json (paths, sizes, SHA-256, pinned commit)
app/build.sh engine-ids <PoB2 clone>        # rewrites the node id lists next to the reference builds (used by a Vitest check)
app/build.sh rules-dump <PoB2 clone>        # prints the rules the pinned PoB2 holds as indented JSON (compare two pins with diff)
app/build.sh readme                         # rewrites the milestone table in README.md from task_plan.md (readme --check only compares)
```

The engine (`app/engine/`, `app/src/engine/`): PoB2 runs unchanged on Lua compiled to WebAssembly in a Web Worker. `app/engine/lua/dialect.lua` translates PoB2's own syntax on tokens at load time, `prelude.lua` holds the shims. The app downloads the files listed in `pob-manifest.json` from the pinned commit of the fork, checks each against its SHA-256 and caches them in IndexedDB. The `<PoB2 clone>` is a clone of the fork at the commit named in the manifest. When the pinned commit changes, rerun `engine-manifest` and `WRITE_EXPECTED=1 app/engine/compare.sh <clone>`.

Candidate commands (`evaluate`, `evaluateMany`, `nodePower` in `app/engine/lua/api.lua`) calculate the build as the worker holds it (for a helper of the pool that is the tree on screen) with nodes added and removed on PoB2's misc calculator, about 30 times faster than `setTree`, and leave the build unchanged. A candidate's `remove` list must be complete (the caller adds the nodes that hang on the removed ones). The commands refuse what they cannot calculate like `setTree` does (an added attribute node without a choice in `attributes`, removal of a node that allows unconnected allocation, incomplete removals): an error, or `null` in `evaluateMany`. They also refuse a candidate that adds or removes a node that grants a skill (the calculator keeps or lacks the skill's damage) and one that adds a node no walk from the start reaches (`setTree` would drop it; the search treats weapon-set nodes as walls for that reason). Before a proposal is shown, the app calculates its tree once with `setTree` on a helper (`verifyTree` in the pool) and shows those numbers; the Debug timings say whether they differed from the search's own. `powerGroups` groups the nodes `nodePower` would calculate by equal effect, without calculating. `app/engine/test/evaluate.test.mjs` holds the equality test against `setTree`.

`createBuild` makes a build from nothing with assumed gear and support gems; the assumptions (support sockets and gem tier by level) are constants in `api.lua`, and its answer names what was assumed. `usableSkills` says which skills give a damage figure; it costs about 56 ms per skill, so the pool runs it in chunks on a helper worker and caches the answer per pinned PoB2 commit. `listSkills` must stay cheap. The assumed gear has three tiers (`GEAR_TIERS` in `api.lua`: starter, typical, strong; `gear: true` is typical and must stay the same text); `setGearTier` replaces the gear of a build that `createBuild` made and refuses a build with its own items. `setSupports` chooses the support gems of such a build again for its current level, without the gems in `exclude`; it refuses the same builds `setGearTier` refuses. With `onlyIfBetter` it keeps the new choice only when the damage figure is higher (the page asks for that once after an Optimise proposal is applied); a gem in `exclude` is never put back. `checkpoint` answers such a build as it would be at a character level with a partial tree: gem level, gear of the tier and support gems are made again for that level, from the request alone, so the answer does not depend on what the worker held before. Its optional `resistancePenalty` (one of the values of PoB2's list, else refused) is set on PoB2's configuration before the calculation, and PoB2's default (the endgame penalty) when the request has none; the guide passes the penalty of the checkpoint's act and the list's last one after the campaign (`penaltyOf` in `guide.ts`, named as an assumption in the guide). It changes the held build; the pool runs a list of checkpoints on one helper under the slot's lock (`checkpoints`) and reloads the build afterwards. `app/src/guide/checkpoints.ts` says which levels are checkpoints and how many points a level has, from the rules and the campaign facts; what the facts do not settle is a named assumption there (`ASCENDANCY_STEP_LEVELS`). `app/src/optimizer/leveling-order.ts` (`orderWholeTree`) gives the order of all points of a finished tree from the class start: the engine holds the full tree and every candidate is the full tree minus nodes; passive points are taken back leaf by leaf (the one that loses least) and the list is reversed, ascendancy points go forward; a candidate the fast commands refuse is calculated with `setTree` (`FallbackEvaluator`). Nodes the app's state does not hold (weapon-set nodes, detached nodes) are passed as `held` groups so that removals stay complete. `app/src/guide/guide.ts` assembles the guide from finished inputs and `text.ts` writes it as Markdown; both are pure and must stay free of the clock, random numbers and the device's locale (a test scans the directory for them). The guide's last checkpoint is always the build's full tree. `make.ts` (`makeGuide`) is the run with the engine: rules, checkpoint levels, order, checkpoints, assembly; it gets every engine call through `deps` (pool, bare engine or fakes), ends as ok, aborted, superseded or failed and never gives a partial guide. A guide says when the build spends fewer points than its level gives. `blocks.ts` (`guideBlocks`) turns a guide into a flat list of blocks that holds all wording; `text.ts` lays them out as Markdown and `pdf.ts` (`guidePdf`) as a PDF file written by the app's own small writer: PDF 1.4, the standard fonts Helvetica and Helvetica-Bold without embedding, no compression, no dates, the file id made of `inputId` and `rulesId`, so the same guide gives the same bytes. `pdf-widths.ts` is generated from Adobe's Core 14 AFM files (the notice stays in the file); never type widths by hand. The plan for the build library and the assistant's writing tools is `docs/plan/M6-bibliothek.md`.

The rule pack (`docs/plan/M6-regelpaket.md`) must be deterministic and repeatable, for this game version and every later one: the same pinned commit gives the same bytes. `rules` (no input) answers what PoB2 holds about the game as JSON text with a fixed order of keys and lists: tree version, levels and points, quest rewards, resistance penalty per act, classes, and the planner's own assumptions (named as such); every part names its `source`. `skillRules` answers the level and attribute requirements per gem level of one skill and the support gems that fit. Both must not depend on the build the worker holds and must not change it. The page hashes the exact text (`rulesId`, `app/src/engine/rules-pack.ts`) and keeps it in memory only, never in the store: the text also depends on `api.lua`, which ships with the app. The pack adds the campaign fact file whose `treeVersion` equals PoB2's `latestTreeVersion` (`app/src/rules/campaign.ts`, `campaignId`), or says that none is stored; it never uses another version's facts. An engine test fails when the pinned PoB2 names a tree version without a fact file. `app/build.sh rules-dump <PoB2 clone>` prints the rules as indented JSON, to compare two pins with `diff`. The steps for a new game version or season are in the plan.

The AI layer: `app/src/tools/` is the tool interface (`listTools`, `callTool`; six tools that call the same functions as the interface, compute nothing themselves and never apply a proposal). `mcp.ts` speaks the Model Context Protocol over it (one JSON-RPC message in, one answer out); `mcp-host.ts` answers the desktop shell's requests one at a time. The Rust side (`app/src-tauri/src/mcp*.rs`, desktop only) is a pipe: an HTTP server on 127.0.0.1 that checks Origin, bearer token and body size and hands the body to the page; `--mcp-stdio` bridges stdin and stdout to it. The server is off unless the player switches it on under About; settings and token are in `mcp.json` in the app's config directory. Never log the token, never bind another address, and keep new tools read-only towards the build until the build library exists: the project owner decided on 2026-11-29 that an assistant may then create and change saved builds (see `task_plan.md`); it must never overwrite without the change being visible and undoable in the app, and it must not delete.

All assumptions about the format of GGG's tree export live in `app/src/data/tree-format.ts`. Test fixtures are invented; never commit real export data. `.github/workflows/ci.yml` checks the README table on every pull request; it runs the app checks and builds Linux, Windows and Android packages only when `app/` or the workflow changes. The app identifier `io.github.tony-stark-eth.poe2planner` must never change after the first release. CI signs every APK with a fixed preview key (secrets `ANDROID_PREVIEW_KEYSTORE_B64` and `ANDROID_PREVIEW_KEYSTORE_PASSWORD`; the files are in `~/.config/poe2-planner/` on the development machine, never print them). It is not the release key.

## Git

A hook blocks direct pushes to `main`. Work on a feature branch, open a pull request, and merge it yourself once its checks are green.

Subagents started with worktree isolation get a worktree of the parent repository `/home/kmauel/Projects`, not of this one. Create a worktree with `git worktree add` yourself and give the agent its path. Put worktrees under `.worktrees/` in the repository root (ignored by git), not in a temporary directory: it survives a restart and has the disk space.
