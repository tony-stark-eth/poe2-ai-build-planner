# Build optimization and AI-assisted build planning for PoE1/PoE2 (state: 28 Nov 2026)

Method note: about 18 tool calls. The search tool returns summarized results, so many details are thin. Several primary pages could not be read: the Raidbots Medium post returned 403, and the arXiv PDF was unreadable. Anything not listed below was not verified and appears under Gaps.

## Passive tree optimizers (PoE1 and PoE2)

### Takeaway
I found no mature, automatic "best build from scratch" optimizer for PoE2. The one concrete open-source optimizer found (poe-optimizer) is PoE1-only and refines existing builds with PoB's engine. PoB's own power report and heatmap are the established per-node scoring method. Details of PoESkillTree's generator algorithm could not be verified.

### Cited Findings
- poe-optimizer (alecrivet) is a passive-tree optimizer built on PoB's headless Lua engine. It defaults to greedy search (evaluating mastery swaps, removals, adjacent additions and point-neutral remove-and-add swaps, then committing the best marginal gain). A genetic optimizer exists but is marked experimental with crude mutation operators. — [GitHub](https://github.com/alecrivet/poe-optimizer)
- poe-optimizer speed (author's own README numbers): about 0.2 s per candidate with incremental evaluation, down from 3-5 s. A 10-iteration greedy run takes about 1 minute, or about 5 s per iteration on 8 workers. It uses persistent LuaJIT workers that load the build once and score each candidate as a delta via PoB's node-hover calculator. — [GitHub](https://github.com/alecrivet/poe-optimizer)
- poe-optimizer limits (from its README): it only optimizes existing builds and is untested on empty trees. Items, gems and links are fixed. Ascendancy, jewel contents and timeless seeds are not optimized. Keystones are protected by default because PoB's numbers miss some keystone effects. It covers PoE1 only (tree 3.29), with no PoE2 mention. It has 4 stars and 0 forks, version v0.11.5, and no commit date visible (possibly stale). — [GitHub](https://github.com/alecrivet/poe-optimizer)
- PoB Power Report ranks all passive nodes and cluster jewels. It has to compute each node's before/after effect on each active skill, so Full DPS across many skills carries a performance cost (2.0.0 release notes). Node power accounts for the total power along the path to a node (so a node's value includes the nodes needed to reach it). An "add least effective allocated node" setting exists. — [PoB community fork 2.0.0 announcement (Reddit mirror)](https://lr.us.psf.lt/r/pathofexile/comments/mkgczk/path_of_building_community_200_coc_generals_cry)
- PoB-PoE2 changelog: "power report and trade search fixed for Minions" in v0.21.1 (2026/06/20). The power report therefore exists in the PoE2 version. — [CHANGELOG](https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/CHANGELOG.md)
- PathOfPathing.com (PoE1 tree pathing site, Oct 2023) is described by its creator as approximating a minimal Steiner tree. It allocates the desired node furthest from the closest available root, using BFS. A commenter suggests an exact solution via an MST on a graph of the desired nodes (a heuristic suggestion, not verified). — [Reddit mirror](https://lr.us.psf.lt/r/pathofexile/comments/171ldl7/presenting_pathofpathingcom_a_skill_tree_website)
- PoESkillTree (PoE1 planner) README only says its Skill Tree Generator "can create trees based on constraints set by you". I could not verify that it uses a Steiner tree plus genetic algorithm; the search results confirm neither. — [ManuelOTuga/PoE README mirror](https://github.com/ManuelOTuga/PoE/blob/master/README.md), [poeskilltree.engine](https://github.com/poeskilltree/poeskilltree.engine)
- A community "AI PoE2 Skills Planner" and "poe2builds.ai" appeared on Product Hunt. POE2Builds is described as 38 hand-curated builds across 22 ascendancies, an item database, and an AI-assisted gear planner (slot upgrade priorities plus prefilled trade searches). Launch got 0 upvotes and 1 comment (#151 that day). The builds are curated, not computed. — [Product Hunt](https://www.producthunt.com/products/poe2builds), [AI PoE2 Skills Planner](https://www.producthunt.com/posts/ai-poe2-skills-planner)
- Mainstream PoE2 tooling is manual: PoB2, the Maxroll PoE2 planner (passive progression and variant trees), and poe.ninja with a passive heatmap and PoB-simulated stats. No official automatic builder was found. — [Maxroll](https://maxroll.gg/poe2/news/announcing-the-maxroll-poe2planner-alpha), [poe.ninja PoE2](https://poe.ninja/poe2)

### Inferences
- The scoring primitive (calculate the delta of one node or swap with PoB's engine) is proven in two places: PoB's power report and poe-optimizer. At about 0.2 s per candidate, a whole-tree search needs on the order of 10^3-10^5 evaluations, which is feasible on a multi-core machine but not interactive for a full from-scratch search.
- The market gap for "from scratch" and "skill-first" planning in PoE2 appears real, but absence of evidence in a limited search is not proof.

### Gaps
- PoESkillTree generator's actual algorithm, runtime and node counts: not found.
- Timeless jewel finders (seed search tools, speeds): not researched.
- Any PoE2-specific optimizer repository other than the MCP below: none found; deeper GitHub search was not done.
- poe-optimizer last commit date.

## Algorithms (Steiner variants, ILP/CP-SAT, GA, SA, MCTS, RL, levelling order)

### Takeaway
No source found that applies these methods to a PoE tree with a measured benchmark. Only general literature titles were found, so algorithm choice for the planner has to be argued from theory and from the PoE tools above.

### Cited Findings
- Takahashi-Matsuyama (1980) is the classic shortest-path Steiner heuristic: start from a vertex and repeatedly add the nearest terminal path. — [Wikipedia, Steiner tree problem](https://en.wikipedia.org/wiki/Steiner_tree_problem)
- A paper exists on Steiner trees via graph-neural-network-assisted Monte Carlo tree search ("Nearly Optimal Steiner Trees using Graph Neural Network Assisted Monte Carlo Tree Search"). Its PDF could not be read, so results and graph sizes are not verified. — [arXiv 2305.00535](https://arxiv.org/pdf/2305.00535)
- Genetic algorithms for Steiner trees exist in the literature (hybrid greedy GA for the Euclidean variant; reported to find near-optimal solutions much faster than an exact algorithm). Euclidean, not graph-based. — [Academia.edu paper listing](https://www.academia.edu/74408883/Hybrid_greedy_genetic_algorithm_for_the_Euclidean_Steiner_tree_problem)
- Practical PoE tools use greedy local search (poe-optimizer) or BFS-style Steiner approximation (PathOfPathing) rather than exact solvers (see section above).

### Inferences
- Only the connection structure is a classic Steiner/budgeted-connected-subgraph problem. The objective (PoB's damage and defence) is non-linear and interaction-heavy (more/increased, conversion, thresholds), so a linear node-weighted ILP or CP-SAT model would only work as a candidate generator (surrogate scores), with the true score checked by PoB. This is my reasoning, not a sourced claim.
- A levelling order can be derived without a special algorithm: find the final tree, then order nodes by a greedy or dynamic-programming pass that keeps the allocated subtree connected and maximizes a per-level score. Weapon-set points are granted by campaign progress, which constrains the order. Not sourced.
- Local search with PoB evaluation (greedy, then SA or restarts) is the lowest-risk method given measured 0.2 s evaluations.

### Gaps
- No published benchmark of ILP/CP-SAT, SA, MCTS or RL on a PoE-sized graph (a few thousand nodes with a point budget).
- No source on levelling-order derivation for PoE.
- Whether any RL work on ARPG tree building exists: not found.

## Calculation engine (PoB headless, ports, speed, PoE2 accuracy)

### Takeaway
PoB can run headless through HeadlessWrapper.lua, and poe-optimizer demonstrates scripted evaluation at roughly 0.2 s per delta. A browser port (pob-web) exists with PoE2 support. PoB2 is actively maintained in 2026, but accuracy against the game is not measured anywhere I found.

### Cited Findings
- The PoB developer docs describe HeadlessWrapper.lua as providing stubs for the graphics host and environment so PoB can run from the command line, useful for automated testing. You must implement at least `Deflate()` and `Inflate()` to import or export builds. — [PoB docs rundown](https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/dev/docs/rundown.md)
- Calc entry points: Calcs.lua (stat build plus calculators for node, item and gem changes), CalcSetup.lua (mod databases, passive node list), CalcOffence/CalcDefence/CalcPerform. — [PoB docs rundown](https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/dev/docs/rundown.md)
- Practical headless reports are anecdotal: an Oct 2024 Reddit thread says running it directly fails at `require("xml")` until the bundled runtime/lua paths are added and the script is run from `src`; an Apr 2023 thread has an unanswered DPS question. A May 2026 PoB pull request moves HeadlessWrapper dummy functions into a definitions file, so the file is still maintained. — [Reddit mirror 2024](https://axebps-redlib.hf.space/r/pathofexiledev/comments/1fx227m/how_to_run_pob_in_headless_mode), [PR 9861](https://identichosting.duckdns.org/PathOfBuildingCommunity/PathOfBuilding/pull/9861/files)
- pob-web (pob.cool): Lua 5.2 interpreter compiled with Emscripten to WebAssembly, runs the original PoB Lua unchanged, WebGL renderer, supports PoE1, PoE2 and Last Epoch, hourly upstream sync with a tested/failed/untested flag per release. It has a `benchmark:driver` task but no published numbers. 914 commits, MIT licence. Network access goes through a shared CORS proxy, so rate limiting is likely. — [GitHub](https://github.com/atty303/pob-web)
- A Python wrapper repo exists: PathOfBuilding-Python (not examined). — [GitHub](https://github.com/pHiney/PathOfBuilding-Python)
- PoB PoE2 changelog (2026): v0.21.0 (2026/06/13) added 0.5.2 passive tree changes; v0.22.0 (2026/07/01) fixed Time-Lost jewel bonuses across weapon sets and added Sinister Jewel sockets; v0.23.0 (2026/07/24) and v0.23.1 (2026/07/28) are mostly calculation and accuracy fixes. Latest version I could read is dated July 2026 (the read covered the first 100k characters only). The steady stream of calc fixes (crit, base damage, cast time, stun buildup) shows the PoE2 engine is still being corrected. — [CHANGELOG](https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/CHANGELOG.md)
- The PoB-PoE2 README says it supports "all skills and support gems, and most passives and item modifiers", with unsupported ones shown in red; it has 135 open issues and 90 open PRs. — [GitHub](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
- Maxroll announced PoB for PoE2 and runs its own PoE2 planner. — [Maxroll](https://maxroll.gg/poe2/news/path-of-building-release-for-poe2)

### Inferences
- Treat PoB2 as a scoring oracle with known error. Unsupported mods (red) and frequent calc fixes mean rankings should be validated and flagged where a build relies on unsupported mods.
- Server-side batch use by poe.ninja or pobb.in was not confirmed (see Gaps). A planner can ship its own LuaJIT worker pool like poe-optimizer.

### Gaps
- Measured single-build evaluation time for PoB2 headless (only the PoE1 poe-optimizer delta figure exists).
- Any accuracy study of PoB2 vs in-game numbers.
- poe.ninja / pobb.in server-side PoB usage details.
- Rust, TypeScript or C# reimplementations of the PoB engine: none found in my searches.
- Whether poe-optimizer's approach works on the PoE2 branch: untested.

## LLM approaches (MCP servers, tool calling, quality, community opinion)

### Takeaway
At least one PoE2 MCP server exists (poe2-mcp), but it uses its own Python calculators, not PoB's engine, and I found no evaluation of its output quality. Community sentiment is that general chatbots give outdated or confidently wrong build advice.

### Cited Findings
- poe2-mcp (HivemindOverlord): Python MCP server with 38 registered tools covering poe.ninja character analysis, support-gem and item-mod validation, passive tree data, PoB code import/export, comparison with top ladder players, and trade search. Calculations (EHP, spirit, stun, spell DPS) use its own calculators and are compared against poe.ninja's stats; PoB is used for import and export. A live TCP bridge to a running PoB exists in code but is not registered as MCP tools. Claims 4,975+ passive nodes and 14,269 mods covered. No accuracy claims. Glama lists it as "Maintained". — [Glama](https://glama.ai/mcp/servers/HivemindOverlord/poe2-mcp)
- A Steam community thread describes an experimental PoE2 "build assistant" (chat advisor with wiki lookups and tree planning); release status unverified. — [Steam](https://steamcommunity.com/app/2694490/discussions/0/598517419154098118)
- PoE forum (PoE1): one poster praises ChatGPT for new players, another says answers look correct because they are well articulated but are often completely wrong, and that it mixes in information from old patches. — [PoE forum thread](https://pathofexile.com/forum/view-thread/3571584)
- Diablo 4 forum: a user reports an AI tool gave useful build suggestions; a reply says it just compiles published builds from the web. — [Blizzard forum](https://us.forums.blizzard.com/en/d4/t/using-ai-for-builds-it-works-i-tried-grok/218959)
- poe-optimizer contains a CLAUDE.md and .claude folder (AI-assisted development), but the optimizer itself uses no LLM. — [GitHub](https://github.com/alecrivet/poe-optimizer)

### Inferences
- The viable pattern is LLM for intent parsing and explanation, with PoB (or another calculator) as the numeric authority. The poe2-mcp design (own calculators) risks drift from PoB and from the game after each patch; it does not itself prove the pattern works.
- Pure-LLM builds are likely to fail on patch drift. This is consistent with the opinions above but there is no measurement.

### Gaps
- No quality benchmark of any LLM-built PoE2 build against PoB numbers.
- Reddit threads from 2024-2026 on AI builds and GGG's stance on AI tools: not found.
- PoB MCP servers specifically: a direct search found none.

## PoE2 mechanics an optimizer must model

### Takeaway
Weapon-set passives, spirit and gem rules are well documented in guides, but I found no source on how they change the optimization problem; the harder-than-PoE1 claims below are inference.

### Cited Findings
- Weapon-set points: each Book of Specialisation grants two passive points and two weapon-set points (about 24 weapon-set points across the campaign); allocating them requires an equal number of regular points, so they convert rather than add points. These allocations only apply while that weapon set is equipped. — [PCGamer](https://pcgamer.com/games/rpg/path-of-exile-2-weapon-set-skill-points), [Maxroll](https://maxroll.gg/poe2/resources/poe-2-passive-tree-and-dual-specialization), [PoE2 wiki](https://poe2wiki.net/wiki/Weapon_set)
- PoB2 handles weapon sets, with a v0.22.0 bug fix for Time-Lost jewel bonuses crossing weapon sets, so engine support exists but had bugs as of July 2026. — [CHANGELOG](https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/CHANGELOG.md)
- PoB2 added Sinister Jewel sockets and augment mods in v0.22.0/v0.23.0, which shows new jewel types are still being added in 2026. — [CHANGELOG](https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/CHANGELOG.md)
- Patch 0.5 (mid 2026) notes exist at Mobalytics; contents not read. — [Mobalytics](https://mobalytics.gg/poe-2/guides/0-5-patch-notes)

### Inferences
- Harder than PoE1 (reasoning, unsourced): two weapon-set subsets alongside the shared tree make it a multi-tree problem with a coupling budget; attribute choice on travel nodes adds a categorical variable per node; gem and support rules plus spirit add a joint skill/gear/tree search; frequent balance patches (0.5.x in 2026) change the tree and make results short-lived.

### Gaps
- Exact attribute-node mechanic, jewel socket counts, ascendancy point counts, spirit formulas for late 2026: not verified.
- Item and budget assumptions used by other tools: not researched.

## Comparable games (SimC/Raidbots, Genshin Optimizer, D4, deck builders)

### Takeaway
Raidbots shows the trusted pattern: exact enumeration of explicit combinations on a simulation engine, with the user choosing the candidate pool and seeing results as a ranked list. I could not retrieve primary documentation for Genshin Optimizer or Last Epoch tools.

### Cited Findings
- Raidbots runs SimulationCraft in the cloud; Top Gear simulates every combination of the gear and talents the user selects, building combinations (for example all pairs of trinkets and rings) before queueing them. Default 5,000 iterations per combination (from a snippet of the developer post; the page itself returned 403). Results can be copied as a SimC profile for further sims. — [Raidbots Medium post](https://medium.com/raidbots/top-gear-find-your-best-combination-7c5a2443718a), [Maxroll guide](https://maxroll.gg/wow/resources/simulationcraft-and-raidbots-guide)
- Droptimizer compares loot you do not own against current gear; one guide notes it generates a very large number of combinations; the exact method was not found. — [Wowhead](https://www.wowhead.com/news/raidbots-presents-the-droptimizer-check-your-best-upgrades-and-plan-your-coins-289920)
- Genshin Optimizer: described only at overview level (matches artifacts to characters); the algorithm was not found. — [bo3.gg](https://bo3.gg/ua/players/ruby3d/maps)

### Inferences
- Transferable ideas: let the user constrain the candidate pool; show a ranked list with deltas vs. the current build; reuse the community's accepted calculator (PoB, as SimC is for WoW) rather than a bespoke model; export results back into that calculator so users can verify. These follow from the Raidbots design, but the claim that they create trust is my inference, not a sourced finding.

### Gaps
- Raidbots noise handling (target error, staged sims), Genshin Optimizer algorithm, Last Epoch Tools, D4 planners and deck-building assistants: not researched or not retrievable.
- Any user-trust research for optimizers.
