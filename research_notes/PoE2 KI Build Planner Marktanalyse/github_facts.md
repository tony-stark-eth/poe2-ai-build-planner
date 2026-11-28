# GitHub facts: PoE2 build tool ecosystem (state 28 Nov 2026)

Method: `gh` CLI (authenticated) and GitHub API, read 28 Nov 2026. Star counts are from search/repo API at that time. Reaction counts come from the issue `reactionGroups` (sum of all reaction types); GitHub's `sort:reactions` search did not give a strictly ordered list, so the "top" lists below are the best the API returned, not a guaranteed ranking.

## 1. PathOfBuilding-PoE2: releases, cadence, 1.0 preparation, issues, HeadlessWrapper

### Takeaway
Repo `PathOfBuildingCommunity/PathOfBuilding-PoE2` has 1,957 stars, 135 open issues, 90 PRs, licence "Other" (not SPDX), last push 2026-11-27. Latest published release is v0.23.1 (2026-07-28); since then development continues on `dev`/`beta` (weekly beta release 2026-11-27) without a new stable tag for 4 months. No branch, PR or issue mentioning a 1.0 release was found. User-visible issues are dominated by crashes, auth/import and calculation accuracy; very few issues have more than 5 reactions.

### Cited Findings
- Repo stats: 1,957 stars, pushed 2026-11-27, licence key "other" — [repo](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
- Latest release: v0.23.1, 2026-07-28T01:26:32Z (bugfix: trader crash, Gemling Frost Wall, Commandment legacy flag) — [release](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/tag/v0.23.1)
- Release list (published_at): 0.23.1 2026-07-28; 0.23.0 2026-07-24; 0.22.0 2026-06-30; 0.21.1 2026-06-23; 0.21.0 2026-06-13; 0.20.0 2026-06-11; 0.19.0 2026-06-05; 0.18.0 2026-06-04; 0.17.1 2026-06-02; 0.16.0 2026-05-29; 0.15.0 2026-01-13; (2025: 0.14.0 12-19, 0.13.0 12-15, 0.12.x Sep, 0.11.x 09-02, 0.10.0 08-30, 0.9.0 08-23, 0.8.0 04-16 ...; v0.1.0 "Path of Exile 2 Initial Release" 2025-01-17) — [releases](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases)
- 2026 cadence: 12 releases in 2026 (0.15.0 to 0.23.1; counts 1 in January, none Feb-Apr, 10 from 29 May to 28 Jul, none after 28 Jul). Median gap inside the burst of 29 May-28 Jul is about 4-6 days — computed from the list above.
- v0.16.0 (2026-05-29) release notes: "Add support for 0.5 skill tree" (PR #1984 by justjuangui) — [v0.16.0](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/tag/v0.16.0). This is the only 2026 release that explicitly states a new passive tree for a game patch.
- GGG's export repo tagged "0.5.0 Preview" on 2026-05-26T04:47Z (see section 2), so PoB's tree-support release (2026-05-29) landed about 3 days after GGG's tree export tag. Exact PoE2 patch dates are not in either repo; I could not derive "days after each patch" from repository data alone. For the 0.4 patch (Fate of the Vaal, Dec 2025): issues #1552 (2025-12-13, import crash) and #1659 (2025-12-19, "0.4 Fate of the Vaal") exist and releases 0.13.0 (2025-12-15) and 0.14.0 (2025-12-19) followed — [#1552](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/issues/1552), [#1659](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/issues/1659). Release notes of those two were not read.
- Branches: `dev`, `beta`, `master`, `add_updater-checks`, `full-dps-optimisation`, `pob1-pr-10535`, `pob1-pr-10550`. No 1.0 branch — [branches](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/branches)
- Latest commits: `beta` "Weekly beta release" 2026-11-27T06:09Z; `dev` head "Update DLLs to SimpleGraphic-v2.5.6 (#2586)" 2026-11-10; branch `full-dps-optimisation` last commits 2026-07-19 ("Speed up Full DPS and hit DPS power reports") — [commits](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/commits/beta)
- Open PRs (examples, Nov 2026): #2576 key-based localisation with Chinese/Japanese/Korean; #2589 basic support for PoE2 triggers; #2585 Remnants and Infusions in Calcs tab; #2591 convert PoE1 leech mechanics; #2597-#2601 recoup/deflection/commanding rage support; #2594 docs point CN/KR players to third-party "POBT" — [PR list](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/pulls)
- Searches for "1.0", "early access", "release branch" in issues and PRs returned no issue/PR about preparing the 1.0 release (11 Dec 2026). Searches returned only unrelated hits (e.g. #2311 "Turning off FullDPS"). 
- `src/HeadlessWrapper.lua` exists (2,494 bytes). Header comment: "This wrapper allows the program to run headless on any OS (in theory). It can be run using a standard lua interpreter, although LuaJIT is preferable". It dofiles `_SimpleGraphic.def.lua` (stub/dummy SimpleGraphic API), defines `GetVirtualScreenSize()` 1920x1080, a callback table/`runCallback`, stubs `lcurl.safe`, then `dofile("Launch.lua")`; sets `continuousIntegrationMode` from env var `CI` to skip ModCache loading — used for the test suite — [file](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/HeadlessWrapper.lua)
- Installed release builds leave `HeadlessWrapper.lua` out (per juddisjudd/pob-mcp README, citing `manifest.cfg`) — [README](https://github.com/juddisjudd/pob-mcp)

#### Issues (open and closed) with most reactions/comments
Reaction numbers are small across the whole tracker.
Most reactions:
- #275 "Flatpack release (Like of POB 1)" — closed, 18 reactions, 8 comments — https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/issues/275
- #1829 "Feature suggestion: Export to GGG's .build (in-game Build Planner) format" — closed, 13 reactions, 5 comments — https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/issues/1829 (PR #2563 "Add option to set the build planner export path" in Oct 2026 suggests it was implemented)
- #812 "Different Icon for POB2?" — open, 6 reactions, 3 comments — .../issues/812
- #214 "Add Skill error On Frame" — closed, 5 reactions, 7 comments — .../issues/214
- #324 "Magma barrier damage calculation is incorrect" — closed, 5 / 6 — .../issues/324
- #224 "Beidat's Hand Infernalist ascendancy node not working" — closed, 5 / 2 — .../issues/224
- #471 "Trader 'Required Stats' option" — closed, 5 / 2 — .../issues/471
- #925 "Could not generate search ... Weapon 1 Spear" — closed, 4 / 4 — .../issues/925
- #2396 "Failure to Search when using 'Trade for these items'" — closed, 4 / 6 — .../issues/2396
- #2025 "Runegraft items cannot added pob" — closed, 4 / 4 — .../issues/2025
- #704 "Weird calculation of average damage on the preview of the item since 0.4.0" — closed, 3 / 2 — .../issues/704
- #196 "Support PoB 2 for Whisky (Wine) or any other alternative for MacOS" — closed, 3 / 6 — .../issues/196
- #765 "We need LInux/Mac version" — closed, 3 / 1 — .../issues/765
- #2151 "Mirage archer spirit cost not reported" — open, 3 / 1 — .../issues/2151
- #510 "Factor in curses ... from secondary weapon sets (2nd item + 2nd tree)" — open, 2 / 0 — .../issues/510
- #493 "QoTF Movement Speed penality is not applied" — open, 2 / 1 — .../issues/493

Most comments:
- #1543 "pob closing when open, after open too much time have error" — closed, 24 comments
- #255 "Error on startup" — closed, 21 comments, 2 reactions
- #562 "Base miscalculation on attack speed and damage on monk" — open, 19
- #1045 "ISSUE importing and authorization" — closed, 19
- #2236 "Unable to search POE trade for items" — closed, 17
- #699 "Crash since 0.4.0 upgrade" — closed, 16
- #1301 "Character import failed." — open, 16
- #300 "Cannot save build" — closed, 14
- #1330 "Spirit inaccuracy and Quest Rewards" — closed, 14
- #2210 "Unable to authorize account" — open, 13
- #1850 "Ember Fusillade DPS calculation does not respect projectile count" — open, 13
- #543 "Support for MacOS (Apple Silicon)" — closed, 12
(all URLs: `https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/issues/<number>`)

Requests in the user-wish themes you asked about (all open, 0-2 comments, no meaningful reactions):
- Tree navigation/optimisation: #2578 "Find the optimal path between several selected passive nodes" (created 2026-11-04, 0 comments); #1425 "Calculate Node Power in Planned Path"; #1726 "Option to hide or mark passive tree nodes that I'm not interested in" (2 comments); #2056 "Add an option to always show 'secret' tree nodes"; #1962 "Semi transparent stripes in tree render window"
- Learning curve: #1785 "Beginner-friendly feature" (2 comments)
- Web version: #1776 "PoB Web - Browser-based Path of Building for PoE2" (open)
- Performance: branch `full-dps-optimisation` and merged "Speed up Full DPS..." commits (July 2026); #2565 "Fix two unbounded-growth paths in copyTableSafe and SwitchAttributeNode" (PR)
- Accuracy: steady stream of calc-bug issues (#562, #1850, #2102, #2151, #2227, #2573) and PRs adding support for mods
- Platform: Linux/macOS requests (#196, #543, #765), Wine auth failures (#1324)
- Search: #1670 "Add Search to Notes tab"; tree stat search not requested as an issue in the results I saw
- Levelling plans: no issue found with that topic in my searches (not exhaustive).
- Automatic optimisation: no dedicated open issue besides #2578; PoB2 has "Node Power" (PR #2559 fix) and trader features.

### Inferences
- A tool with an AI optimiser would address a gap that the community requests only weakly in the tracker (#2578 has no reactions), so the tracker is not strong demand evidence; the maintainers focus on accuracy and mod support.
- The 4-month gap since v0.23.1 together with a "weekly beta" suggests that stable releases are now cut around patches, with beta in between (inference from commit message "Weekly beta release"; not documented here).

### Gaps
- Exact PoE2 patch dates in 2026 are not in these repositories, so the "days after each patch" metric could be computed only for 0.5 (about 3 days from GGG's tree tag to PoB v0.16.0).
- The `beta` branch is ahead of `master` with weekly builds; I did not read its release notes or check whether a prerelease/tag exists for it.
- Nothing found for 1.0 preparation; GitHub issue search is keyword-based and may miss it. Wikis/Discussions were not checked.
- Whether PoB2 has built-in "tree search" and "levelling plans" was not checked in code.

## 2. grindinggear/poe2-skilltree-export

### Takeaway
Small, GGG-owned repo (64 stars, no licence) with `data.json` (5.1 MB) and `assets/`. Last push 2026-09-04 (tag 0.5.5); updates are irregular and only a few per patch.

### Cited Findings
- 64 stars, `licenseInfo` null, no license file in the root (root files: `README.md` 184 bytes, `assets/`, `data.json` 5,140,821 bytes). README says only "Exported data for Path of Exile 2's Passive Skill Tree" and points to the OAuth documentation — [repo](https://github.com/grindinggear/poe2-skilltree-export)
- Commits (7 in history, date / message): 2026-09-04T17:12 "0.5.5"; 2026-09-04T17:10 "0.5.4"; 2026-06-15 "0.5.2"; 2026-06-04 "0.5.1"; 2026-05-28 "0.5.0 Preview 2"; 2026-05-26T04:47 "0.5.0 Preview"; 2026-05-26T04:32 "0.4.0". Releases/tags exist: 0.5.2 and 0.4.0 both published 2026-05-26 (likely retroactive) — [commits](https://github.com/grindinggear/poe2-skilltree-export/commits/main)
- No commits since 2026-09-04 (nearly 3 months before 28 Nov 2026), although the repo's own version labels show patches 0.5.x only. Whether GGG exports the 0.5.5.x tree changes (repoe is at 0.5.5.10) is not shown.
- Update lag versus patches: Only the 0.5.0 timing is checkable (export on 2026-05-26 = PoB tree support 2026-05-29). The 0.4.0 commit has the 2026-05-26 date, i.e. history seems to start then (earlier history not visible).
- `data.json` top-level keys (verified with jq): `tree` ("Default"), `classes` (12 entries), `groups` (object, 1,623), `nodes` (object, 5,153), `edges` (array, 6,076), `skillOverrides` (80), `jewelSlots` (31), `min_x`, `min_y`, `max_x`, `max_y`. Node shape: `{id, skill, name, icon, stats[], ascendancyId, group, orbit, orbitIndex, x, y, out[], in[], edges[]}`; group shape `{x, y, orbits[], nodes[]}` — downloaded copy inspected with jq.
- Classes list contains 12 entries: Marauder, Witch, Ranger, Duelist, Shadow, Templar, Warrior, Sorceress, Huntress, Mercenary, Monk, Druid. Marauder/Duelist/Shadow/Templar have 0 ascendancies (PoE1 legacy placeholders). Ascendancies: Witch 4 (Infernalist, Blood Mage, Lich, Abyssal Lich), Ranger 3 (Deadeye, one null name, Pathfinder), Warrior 3 (Titan, Warbringer, Smith of Kitava), Sorceress 3 (Stormweaver, Chronomancer, Disciple of Varashta), Huntress 3 (Amazon, Spirit Walker, Ritualist), Mercenary 3 (Tactician, Witchhunter, Gemling Legionnaire), Monk 3 (Martial Artist, Invoker, Acolyte of Chayula), Druid 3 (Oracle, Shaman, one null). Null entries presumably unreleased/unnamed ascendancies (e.g. 0.5 classes); 25 named ascendancies in total. Count of 5,153 nodes includes placeholder nodes with empty names.
- `assets/` contains 36 files, pairs of `.webp` + `.json` (sprite sheets plus atlas coordinates): background (+ per-class: druid, huntress, mercenary, monk, ranger, sorceress, warrior, witch), frame, group-background, jewel, jewel-radius, line, mastery-effect-active, mastery-effect-disabled, skills, skills-disabled — [assets](https://github.com/grindinggear/poe2-skilltree-export/tree/main/assets)

### Inferences
- With no licence, the data is "all rights reserved" by default; use is governed only by GGG's developer terms (the README points to the OAuth docs).
- Passive tree data is thus an official source but ships only a few times per league patch and with null/placeholder entries; RePoE or PoB's own data may be better maintained for Lua-engine use.

### Gaps
- No patch calendar in the repo; update lag for 0.4 (Dec 2025) not visible.
- Whether last update 2026-09-04 matches the newest patch 0.5.5.x is not verified.

## 3. MCP servers and optimisers (Path of Building / PoE2 driven by a language model)

### Takeaway
At least 10 PoB-based MCP repos exist; nearly all are small (0-135 stars). The pattern is the same: Python/TypeScript MCP wrapper over a headless LuaJIT process running PoB's own `HeadlessWrapper.lua`. Only `juddisjudd/pob-mcp`, `zgrummons/pob2-mcp`, `maxrenke/pob2-mcp`, `MaxWilk/poe2-build-mcp` and `addynetgrp-rgb/poe2-pob-optimizer-mcp` target PoE2. The optimiser is search/greedy-style scored by PoB; only `alecrivet/poe-optimizer` offers a genetic algorithm (PoE1).

### Cited Findings
- **juddisjudd/pob-mcp** — 9 stars, created 2026-08-18, last push 2026-08-19, Python 3.12+, licence MIT (LICENSE.md; API shows NOASSERTION). PoE2. Spawns real PoB-PoE2 under `luajit` via `lua/pob_bridge.lua` (fork of `HeadlessWrapper.lua`), JSON-RPC over stdio; says "does not reimplement that engine". Tools by group: Load a build (3, `load_build` accepts PoB codes, pobb.in/Maxroll/poe.ninja/poe2db.tw/Pastebin/Rentry links, xml), Inspect (13), Change (13, e.g. `list_valid_supports`), Manage tree specs and gear sets (12), Improve (1: `optimize_build` "goal-directed (damage/defence/balanced) search over the passive tree, support gems, and local unique items, scoring every candidate change against PoB's real engine"), Compare/export (2). Limits: optimiser never changes config options. Setup: uv/pip, LuaJIT 5.1-compatible on PATH or `POB_MCP_LUAJIT`, a PoB-PoE2 checkout (`POB_MCP_SOURCE_DIR`) or install (`POB_MCP_INSTALL_DIR`), zlib for build codes — [repo](https://github.com/juddisjudd/pob-mcp). The optimiser algorithm type (greedy, other) was not read in code.
- **ianderse/pob-mcp** — 63 stars, created 2025-10-28, last push 2026-11-15, TypeScript, GPL-3.0. PoE1 (README states "3.29 league"), uses unmodified PoB source + LuaJIT with own stdio adapter loading `HeadlessWrapper.lua`. Features: build analysis from XML, live stats, build creation, passive tree edit/specs/search, anointment ranking, defensive analysis, node suggestions, passive simulation, "tree optimization: recommend nodes within reach of the current allocation", item upgrade analysis, skill link optimisation, budget build creation, trade API use. Needs a LuaJIT that can parse PoB source (LuaJIT v2.1 builds from July 2026 or patched; `POB_CMD`). — [repo](https://github.com/ianderse/pob-mcp)
- **maxrenke/pob2-mcp** — 3 stars, created 2026-05-23, push 2026-10-08, TypeScript, GPL-3.0. README is a copy of ianderse's (including its donation link) — a PoE2 fork "analyze, optimize, and import builds from Mobalytics"; same tools list (live stats, tree edit, node suggestions, support-gem recommendations, validation score 0-10) — [repo](https://github.com/maxrenke/pob2-mcp). Copies: `Demonad112/pob2-mcp3` (0 stars, same description).
- **zgrummons/pob2-mcp** — 4 stars, push 2026-07-06, TypeScript, GPL-3.0. Port of pob-mcp to PoE2; headless `luajit` with `api-stdio` JSON bridge vendored in `pob-api/` against unmodified PathOfBuilding-PoE2 checkout; engine-backed tools `analyze_skills`, `suggest_supports` (incl. `measure_dps`), `list_gems`, `get_classes`; poe.ninja currency tools on by default; PoE1-style gem tools opt-in; PoE2 trade API opt-in — [repo](https://github.com/zgrummons/pob2-mcp)
- **MaxWilk/poe2-build-mcp** — 3 stars, push 2026-06-23, Python, MIT. Claims "Path-of-Building-faithful calculation engine"; "Every DPS / EHP / resistance figure ... is computed by a real headless Path of Building ... When PoB can't model something, it says so"; ships as `.mcpb` for Claude Desktop with PoB engine, LuaJIT, game-data corpus; needs Python 3.11+; corpus and engine self-update — [repo](https://github.com/MaxWilk/poe2-build-mcp)
- **addynetgrp-rgb/poe2-pob-optimizer-mcp** — 0 stars, created/pushed 2026-11-24, no licence, description "Headless Path of Building 2 (PoE2) LuaJIT bridge, build decoder, and multi-mode MCP optimizer". Readme not available via API (404); not analysed — via search results.
- **exilemoulei/pob4agents** — 135 stars (the most starred of this group), created 2026-11-12, pushed 2026-11-28, Python, GPL-3.0. Chinese-first README (EN in README_EN.md). "Path of Building for AI agents": import via poe.ninja/official character links or PoB codes, runs real PoB calcs, trade search with PoB comparisons (`pob trade plan`), `pob weights` (DPS/EHP value of each affix), map regex, data lookup. Targets PoE1 (Divine/Chaos market, T16/T17 maps, "abyss eternal jewels"). CLI + agent skill rather than MCP server — [repo](https://github.com/exilemoulei/pob4agents)
- **deepwa7er/poe2-mcp** — 2 stars, push 2026-06-20, Python 3.11+, no licence. PoE2. Decodes PoB codes/pobb.in, tools `load_build`, `get_stats`, `get_passives`, `get_items`, `get_skills`, `search_passives`, `search_tree` (full tree, ~4,700 nodes, Voronoi class regions), `get_reachable_nodes`. Stats come from the PoB export (no engine mentioned: it reads saved stats, no recalculation) — [repo](https://github.com/deepwa7er/poe2-mcp)
- **sergeyklay/poe2-mcp-server** — 5 stars, push 2026-04-16, TypeScript, MIT. No PoB: data tools only (poe.ninja currency/prices, poe2scout, wiki, datamined info, ladder meta stats) — [repo](https://github.com/sergeyklay/poe2-mcp-server)
- Other small hits: `hrahmanov89/pob-mcp` (0), `wahid/pob-mcp` (3, Python, push 2026-11-22), `DaAwesomePwner/PathOfBuilding-MCP` (0, PoB fork with MCP server, push 2026-11-28), `MatthewWinnan/poe2-crafting-mcp` (0, crafting advisor), `gede-cahya/poe2-build-mcp` (0), `neckttiie090520/ChatPoE` (0, Gemini chat app with PoE2 MCP tools) — GitHub search.
- **alecrivet/poe-optimizer** — 4 stars, created 2025-10-31, last push 2026-09-10, Python, no licence (null). PoE1 ("Path of Exile build optimizer"). Description: "using genetic algorithms and Path of Building's calculation engine". Uses PoB's real Lua engine in persistent parallel workers (about 0.2 s per candidate; a 10-iteration greedy run about 1 minute). Two algorithms: Greedy (default; `tree_optimizer.py`) and Genetic (experimental; `genetic_optimizer.py`, population and generations configurable, parallel evaluation). Objectives dps/ehp/life/balanced. Point-neutral swaps, protects jewel-modified nodes, mastery selection, outputs PoB codes. Does NOT: create builds from scratch, optimise items/gems/links/ascendancy/timeless seeds; untested from empty trees. Requirements: Python 3.9+, LuaJIT, Git submodules; local web UI (`poe-optimizer web`) and CLI — [repo](https://github.com/alecrivet/poe-optimizer). Not an MCP server and no PoE2 support is stated.
- The repos named "pob-mcp"/"poe2-mcp" in search with the highest activity: ianderse/pob-mcp (63) and exilemoulei/pob4agents (135).

### Inferences
- The market is fragmented and young (most repos created 2026) with the shared architecture of "PoB headless over LuaJIT"; stars suggest low adoption for PoE2 specifically (max 9 stars for a PoE2 MCP engine-backed repo).
- None of the PoE2 repos documented a global (genetic/Steiner) tree optimiser; `optimize_build` in juddisjudd is the closest and only 1 tool.

### Gaps
- I did not read the source code of the optimisers (algorithm in juddisjudd `optimize_build`, maxrenke, MaxWilk); "greedy" etc. only where stated in README.
- Tool counts for ianderse/MaxWilk/zgrummons not enumerated; the addynetgrp repo README was not accessible.
- Whether any of them run on PoB2 `0.23.x` or the 0.5 tree was not tested.

## 4. PoESkillTree tree generator

### Takeaway
PoESkillTree (C#/WPF, MIT, 675 stars, last push 2022-06-20, i.e. dormant) has a "Skill tree generator" with two solvers: a Steiner-tree solver and a genetic-algorithm solver.

### Cited Findings
- Repo: 675 stars, MIT, C#, last push 2022-06-20 — [repo](https://github.com/PoESkillTree/PoESkillTree)
- Code lives in `WPFSKillTree/TreeGenerator/`: `Solver/` (`ISolver.cs`, `AbstractSolver.cs`, `SteinerSolver.cs`, `AbstractGeneticSolver.cs`, `AdvancedSolver.cs`), `Algorithm/` (`SteinerPreprocessor.cs` and `SteinerReductions/` with reduction tests such as DegreeTest, NearestVertexTest, FarAwayNonTerminalsTest, PathsWithManyTerminalsTest, BottleneckSteinerDistanceCalculator), `Genetic/` (`GeneticAlgorithm.cs`, `BitArray.cs`, `WeightedSampling.cs`), `Settings/` (`AdvancedSolverSettings`, `AutomatedSolverSettings`, `SolverSettings`). Tests in `WPFSKillTree.Tests/TreeGenerator/Genetic` — [folder](https://github.com/PoESkillTree/PoESkillTree/tree/master/WPFSKillTree/TreeGenerator)
- `SteinerSolver` is for choosing a cheapest connected set of selected target nodes (tagged "Steiner" in the source tree). `AdvancedSolver` inherits `AbstractGeneticSolver<AdvancedSolverSettings>`; XML doc: "Implementation of AbstractGeneticSolver that tries to find optimal trees based on constraints" (attribute/pseudo-attribute constraints with weights). `GeneticAlgorithmParameters` has `PopulationSize`, `DnaLength` (bool array DNA = node on/off) and a mutation-acceptance factor ("how often worse mutated individuals will replace the original") — source files via API.
- The wiki was not read in this round.

### Inferences
- Approach: Steiner for target-node connection; genetic algorithm with boolean node-set DNA for attribute-weighted optimisation. It evaluates stat constraints, not PoB's full damage model.

### Gaps
- Wiki text not read; algorithm details beyond class doc comments not examined. Project is PoE1-only and unmaintained since 2022.

## 5. Browser ports of Path of Building

### Takeaway
`atty303/pob-web` (pob.cool) is the established one: 104 stars, MIT, active (last push 2026-11-25), supports PoE1, PoE2 and Last Epoch. `krauthaufen/pob-web` (5 stars, MIT) is a PoE2-only newer port. Both run PoB's own Lua in WebAssembly.

### Cited Findings
- **atty303/pob-web** — 104 stars, MIT, TypeScript, created 2024-05-05, last push 2026-11-25, homepage https://pob.cool; latest release v0.34.1 (2026-11-19) — [repo](https://github.com/atty303/pob-web)
  - README: "browser version of Path of Building", choose PoB version, builds in local storage, cloud folder when logged in, `#build=<url>` load. Limits: network via shared CORS proxy (rate-limit risk), POESESSID requests rejected. Principle: no changes to original PoB.
  - Engine: `vendor/lua` is "a maintained runtime fork that uses Lua 5.2 as its implementation baseline and targets LuaJIT compatibility" (AGENTS.md); built as Wasm, with ADR on "Atomics RPC without native Wasm SJLJ"; rendering through a `driver` that implements SimpleGraphic (Canvas/WebGL2; docs mention "WebGL2 rendering" and Canvas tests). So the tree is drawn by PoB's own Lua code through a SimpleGraphic reimplementation, not a separate JS tree renderer.
  - PoE2: yes. Dev commands `mise run pack --game poe2 --tag v0.8.0`; AGENTS.md references "current PoE 1, PoE 2, and Last Epoch heads from version.json" and e2e tests `--game poe2`.
  - Repo has a `NOTICE.md` (third-party notices) and the code licence is MIT per API (`LICENSE` file).
- **krauthaufen/pob-web** — 5 stars, MIT, TypeScript, last push 2026-07-27, live at pob.awx.at. PoE2 only. "The full PoB calculation engine runs client-side — Lua compiled to WebAssembly". Architecture: React + PixiJS main thread, Web Worker with Lua 5.2 (WASM via Emscripten, `bridge.c` for JS-Lua FFI); `lua-shims.ts` for LuaJIT-to-Lua 5.2 compatibility (bit, jit, utf8); bundled PoB Lua data `pob-lua.json` about 34 MB (3.8 MB gzipped). Features: interactive passive tree (allocate, path cost, stat search, node power heatmap), ~200 config options, OAuth import, share links, PWA. The PixiJS tree renderer is custom (`PassiveTree/`) — [repo](https://github.com/krauthaufen/pob-web)
- PoB-PoE2 issue #1776 "PoB Web - Browser-based Path of Building for PoE2" is open — [issue](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/issues/1776)
- Other results (`Josieljcc/pob-web`, 0 stars; others unrelated).

### Inferences
- Both prove PoB calc can run in a browser with unmodified Lua, so a hosted AI planner can reuse the same engine client-side; the Lua 5.2 fork needs LuaJIT shims (bit, jit, utf8).

### Gaps
- GitHub licence of the vendored Lua fork and of PoB itself (MIT, per upstream) not verified; I did not confirm how pob.cool selects the PoE2 version at runtime beyond the dev docs.

## 6. repoe-fork PoE2 data

### Takeaway
PoE2 exports live in the org `repoe-fork`, repo `repoe-fork/poe2` (published at https://repoe-fork.github.io/poe2), updated within the last days; no clear permissive licence.

### Cited Findings
- Org repos: `poe2` (pushed 2026-11-26), `pob-data` (2026-11-26), `dat-export` (2026-11-26), `repoe-fork.github.io` (2026-11-26, 4 stars), `repoe` (code, 2026-11-19, licence "other/NOASSERTION"), `pypoe` (2026-11-19, GPL-3.0, "Collection of Python Tools for Path of Exile"), `webapp` (2026-08-12), `poe2-0.4` ("snapshot of the 0.4 repoe export", 2026-06-28) — [org](https://github.com/repoe-fork)
- `repoe-fork/poe2` contents: `data/`, `exported-version.txt`, `schema.txt`, `version.txt`; both version files read `0.5.5.10`; recent commits 2026-11-26 "Version 0.5.5.10", 2026-11-19 "Export 0.5.5.10" (automatic commits) — [repo](https://github.com/repoe-fork/poe2)
- README of the site: PoE2 data exports use the same data formats as the PoE1 export; there is also a Path of Building data export `pob-data` for poe1 and poe2 (PoB's own data, including hand-maintained `Uniques`) — [README](https://github.com/repoe-fork/repoe-fork.github.io)
- Licence: `repoe-fork/repoe` code reports `NOASSERTION` ("Other") and no LICENSE file at the paths I tried; `poe2` data repo has no licence file at root (files listed above). The `pypoe` tool is GPL-3.0.

### Inferences
- The data is derived from GGG's game files; absence of a licence means that use rests on community practice rather than a licence.

### Gaps
- The exact content of the licence field in the `repoe` repo not read; the per-file layout inside `poe2/data` not enumerated.
