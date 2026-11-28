# PoE2 Build Planner and Tool Landscape (as of 28 Nov 2026)

Note on method: about 17 tool calls. Several primary pages returned HTTP 403 (poe.ninja posts, Epic news). Reddit and GitHub issue threads could not be reached directly, so user-complaint evidence is thin. Anything dated before mid 2026 is marked (possibly outdated). All PoE2 unless marked PoE1.

## 1. PoE2 1.0 launch facts

### Takeaway
1.0 launches 11 December 2026 (PST), ends Early Access, goes free-to-play on PC, PS5 and Xbox Series X|S, adds the Duelist class and the final two acts, and rebuilds the passive tree. As of mid-November the final 1.0 tree and patch notes were not yet published, so any planner's tree data will be stale on day one unless it can be updated within days.

### Cited Findings
- Release date 11 December 2026, announced at Gamescom Opening Night Live (Aug 2026); PC, PS5, Xbox Series X|S — [RPG Site](https://www.rpgsite.net/news/21188-path-exile-2-reaches-its-10-full-release-on-december-11); [Game Informer](https://gameinformer.com/gamescom-2026/2026/08/25/path-of-exile-2-launches-in-10-this-december)
- Free-to-play with optional cosmetic and stash-tab microtransactions; new Duelist class (sword and shield) on launch day; final two main-story acts launch with 1.0 (Act 4 was added Aug 2025) — [RPG Site](https://www.rpgsite.net/news/21188-path-exile-2-reaches-its-10-full-release-on-december-11)
- Passive tree rebuilt at 1.0; as of 16 Nov the tree was only a preview without final nodes or values — [expcarry](https://expcarry.com/poe-2-1-0-passive-tree-crit-jewel-changes) via search summary (secondary source; info from spoken dev discussion, not patch notes)
- Jewel sockets move into node clusters (GGG confirmed); press reports about 60 sockets, up from 18; hundreds of new stats; crit chance shifting from tree toward gear — [Kami Labs](https://kami-labs.fr/en/path-of-exile-2/builds-poe2-1-0-arbre-passif-uniques/) (secondary)
- Support gem changes (Chain, Brutality, Living Lightning, Malignant Growth changed; Cold/Fire/Lightning Penetration merge into Elemental Penetration); 40+ new and 70+ reworked uniques; Mercenary, Infernalist, Blood Mage, Acolyte of Chayula get major reworks; Atlas tree reworked (~70 nodes); patch notes expected around 4 Dec (inference by Maxroll) — [Kami Labs](https://kami-labs.fr/en/path-of-exile-2/builds-poe2-1-0-arbre-passif-uniques/) (secondary)
- 0.5.5 patch runs the Forbidden Rites league with no balance changes; 0.5 "Return of the Ancients" launched 29 May 2026 with a rebuilt Atlas and 50+ hours endgame — [Kami Labs](https://kami-labs.fr/en/path-of-exile-2/builds-poe2-1-0-arbre-passif-uniques/); [Wccftech](https://wccftech.com/path-of-exile-2-return-of-the-ancients-patch-may-2026/)
- Critic view: several planned classes, ascendancies and weapon types still absent at 1.0 — [Notebookcheck](https://www.notebookcheck.net/Path-of-Exile-2-is-going-1-0-but-I-m-still-wondering-where-the-rest-of-the-game-is.1379931.0.html)
- Official 0.5 Build Planner (in-game): reads pre-made .build files only; no creating or editing in client; folder Documents/My Games/Path of Exile 2/BuildPlanner; shows tree path, ascendancy, gems, supports, gear, notes; PC only (no console); GGG will not publish official builds; one-click import API "planned for later" — [BoostMatch](https://boostmatch.gg/blog/poe-2/articles/poe2-build-planner-guide-return-of-the-ancients) (boosting-service blog, weigh accordingly); GGG developer docs state creating/editing in-game is unsupported — per search summary of [GGG dev docs](https://ru.pathofexile.com/developer/docs/game)
- Forum thread asks how to get passive node IDs for custom .build files; dev docs use string IDs from PassiveSkills; no answer seen — [GGG forum](https://web.poecdn.com/forum/view-thread/3932993)

### Inferences
- The in-game Build Planner is a consumer of external planners: a new tool that exports valid .build files fits GGG's intended ecosystem. Console excluded.
- 1.0 tree rebuild (jewels in clusters, new stats) means every tool's tree data and calc engine resets around 11 Dec; update speed in the first 1-2 weeks is the competitive moment.

### Gaps
- Official 1.0 patch notes, final ascendancy count, exact passive node counts, and any GGG tree-data/API announcements for 1.0 were not found. Epic/GGG primary pages were not fetchable.

## 2. Tool inventory (PoE2 unless noted)

### Takeaway
The ecosystem is mature for viewing, sharing, theorycrafting and following builds, but every tool requires the human to pick or hand-build the build. Only experimental community MCP servers and a few small AI tools attempt automated optimization.

### Cited Findings
- **Path of Building 2 (PoB2), PathOfBuildingCommunity/PathOfBuilding-PoE2**: free open source desktop app; DPS/defence/reservation calcs, tree planner, skill and item planner, item import, crafting, share codes, character import; about 2.0k stars, 503 forks, 135 open issues, 90 open PRs, 10,181 commits on dev — [GitHub](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (page snapshot; Releases section appeared empty so latest version unconfirmed)
- PoB2 first released January 2025; v0.6.0 (6 Apr 2025, possibly outdated) shipped "freshly updated for Dawn of the Hunt" and added API character import, 0.2 tree, new ascendancies; more gems "over the next week" — [Maxroll](https://maxroll.gg/poe2/news/pob2-0-6-0-update); [Maxroll release](https://maxroll.gg/poe2/news/path-of-building-release-for-poe2)
- Maxroll has a partnership with the PoB team and hosts PoB2 patch update discussion in its Discord — [Maxroll](https://maxroll.gg/poe2/news/pob2-release-and-pob-team-partnership) (title seen only; content not read); [Maxroll 0.6.0](https://maxroll.gg/poe2/news/pob2-0-6-0-update)
- GGG removed mod weights from game files, complicating crafting emulation in PoB2 — Maxroll via search summary (secondary)
- **Maxroll PoE2Planner**: web passive tree/skill planner, alpha with Maxroll build database and public community builds, character import via account auth (0.2.0, Mar 2025, possibly outdated), supports Build File export from 0.5 — [Maxroll alpha](https://maxroll.gg/poe2/news/announcing-the-maxroll-poe2planner-alpha); [Maxroll community builds](https://maxroll.gg/poe2/news/maxroll-and-community-builds-added-to-the-poe2planner); [Dawn of the Hunt update](https://maxroll.gg/poe2/news/dawn-of-the-hunt-poe2planner-and-guide-updates); confirmed 0.5 launch support with level-based progression notes — [BoostMatch](https://boostmatch.gg/blog/poe-2/articles/poe2-build-planner-guide-return-of-the-ancients)
- **Mobalytics PoE2**: build planner, creator community builds, tier list, 0.5 starter builds, a Build Files guide; one page showed "Build Planner Update Coming Soon" — [Mobalytics](https://mobalytics.gg/poe-2); [Mobalytics build files](https://mobalytics.gg/poe-2/guides/build-files)
- **poeplanner.com**: passive tree and skill planner with export; can be imported into PoB — [BoostMatch](https://boostmatch.gg/blog/poe-2/articles/poe2-build-planner-guide-return-of-the-ancients); [PoB GitHub README](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
- **poe2.dev**: DPS calculators and item data — [BoostMatch](https://boostmatch.gg/blog/poe-2/articles/poe2-build-planner-guide-return-of-the-ancients)
- **poe.ninja PoE2 (builds)**: ladder-based statistics on popular items/skills/passives of top players; PoB2 integration for simulated stats; PoE2 site (poe2.ninja) merged into poe.ninja; has a "Build Planner Export (Early Prototype)" post (content not read, 403) — [poe.ninja PoE2](https://poe.ninja/poe2); [Launching builds](https://poe.ninja/posts/launching-builds); [Merging](https://poe.ninja/posts/merging-poe2ninja-into-poeninja); [Prototype](https://poe.ninja/posts/poe2-build-planner-prototype); tree version history post exists — [poe.ninja](https://poe.ninja/posts/poe2-tree-version-history)
- **poe2db.tw**: database from game data files plus a tools index (lists PoB, Exiled Exchange 2, Sidekick, PoeCharm) — [poe2db Tools](https://poe2db.tw/Tools)
- **pobb.in**: PoB share-link host; most creators host builds there; PoB2 imports pobb.in links — per search summary of guides (secondary; no primary page read)
- **Craft of Exile**: has a PoE2 mode with Calculator, Simulator, Emulator — [craftofexile.com](https://craftofexile.com/?game=poe2); completeness unverified. Community crafting tools also exist (poe2met.ro, pyoe2-craftpath) — [GGG forum](https://web.poecdn.com/forum/view-thread/3931714); [docs.rs](https://docs.rs/crate/pyoe2-craftpath/0.5.0/source/README.md)
- **Exiled Exchange 2** (Kvan7, Awakened PoE Trade fork) price-check overlay; **Sidekick** companion overlay (price check, dangerous map mods; Windows and Linux; needs borderless/windowed) — [poe2db Tools](https://poe2db.tw/Tools); [EE2 docs](https://kvan7.github.io/Exiled-Exchange-2/quick-start); [Patchcrazy](https://patchcrazy.co.uk/sidekick-poe-2-is-it-safe-download-options-and-more/)
- Other: poe2scout (prices), PoB-to-.build converters (community forum) — [GGG forum](https://web.poecdn.com/forum/view-thread/3931151)
- **GGG in-game Build Planner** (0.5): see section 1.
- **POE2Builds** (2026, Product Hunt, tagged AI): free, no account, no ads; 38 staged builds for all 22 ascendancies, tree viewer on official data, AI-assisted gear planner with prefilled trade searches, 1,800+ items, 6 languages; budget toggle on roadmap but "paused due to algorithm issues" — [Product Hunt](https://www.producthunt.com/products/poe2builds)

### Inferences
- "22 ascendancies" in POE2Builds suggests the current ascendancy count before the Duelist; to be verified with GGG.
- Wiki/CC-BY-NC data licensing (see MCP below) and lack of official bulk data may constrain commercial tools.

### Gaps
- No page-level facts found for Mobalytics export format, pobb.in PoE2 specifics, poe2db traffic, Craft of Exile accuracy, or a list of PoE1 tools (PoE1 tools like Maxroll PoE1 planner, PoB Community PoE1, poeplanner exist and are separate; only a Maxroll PoE1 planner post was surfaced: [Maxroll PoE1](https://maxroll.gg/poe/news/new-poeplanner-tool)).

## 3. Automatic build generation, AI and MCP tools

### Takeaway
No mainstream planner offers "give me the best build for class X / make skill Y viable". Only hobby MCP servers wrap PoB2's engine for LLMs, with greedy optimizers, and they are small and in some cases inactive. Independent quality data does not exist.

### Cited Findings
- **pob-mcp (juddisjudd)**: 44 tools, headless PoB2 in LuaJIT via JSON-RPC; `optimize_build` searches tree, supports and unique items toward damage/defence/balanced goal; greedy (adds nodes, swaps one gem/item at a time); does not search jewels, change config, price items or rare-craft; cannot import live poe.ninja profiles; requires local PoB2 install — [README](https://raw.githubusercontent.com/juddisjudd/pob-mcp/HEAD/README.md)
- **poe2-build-mcp (MaxWilk)**: 64 tools; imports PoB codes/pobb.in/pastebin; edit, `optimize_passives`, `craft_item`, `plan_gear`, `optimize_build` (bounded greedy search across tree, gear, jewels, supports); prices via poe2scout and poe.ninja; limits: PoB cannot model some mechanics (energy-meta triggers), crafts are theoretical, wiki content CC BY-NC-SA; Glama shows status "Inactive", quality score 3.8/5 — [Glama](https://glama.ai/mcp/servers/MaxWilk/poe2-build-mcp)
- **poe2-mcp (HivemindOverlord)**: 38 tools (PyPI), passive tree analysis, mod validation, live bridge to running PoB, compare to ladder players — [PyPI](https://pypi.org/project/poe2-mcp/); [Glama](https://glama.ai/mcp/servers/HivemindOverlord/poe2-mcp)
- Also: gfhdlcod02/mcp_pob (PoB code parsing and suggestions) and an mcpmarket web optimizer listing — [LobeHub](https://lobehub.com/zh/mcp/gfhdlcod02-mcp_pob); [mcpmarket](https://mcpmarket.com/server/path-of-exile-2-build-optimizer)
- Anecdotal LLM use: forum poster says ChatGPT is great for new players but gives outdated info from older patches; AI-generated tier lists posted on forum — [GGG forum](https://pathofexile.com/forum/view-thread/3571584); [GGG forum tier list](https://www.pathofexile.com/forum/view-thread/3740784). A Steam post promotes an "AI PoE2 Skills Planner" (unverified) — [Steam](https://steamcommunity.com/app/2694490/discussions/0/598517419154098118)
- Other AI-tagged small tools: poe2genie.duckdns.org, "POE Builder" on theee-ai.pages.dev (vendor claims only) — search results, not evaluated
- No custom GPT specifics, star counts, or user reviews were found for the MCP servers. No official GGG AI planner was found.

### Inferences
- The only automated search today is greedy local hill-climbing on PoB2 data; no global search, no "make skill X viable" goal-seeking, no budget/league-start awareness, no playstyle input. This is the open lane.
- Ground-truth engine accuracy depends on PoB2 itself; PoB cannot model every mechanic, so automated optimization inherits those errors.

### Gaps
- Real user opinions on these tools (Reddit/Discord) were not found; star counts unavailable.

## 4. User complaints about PoB2 and web planners

### Takeaway
Direct evidence was not retrievable. Indirect evidence points to a steep learning curve and lag/outdated data risk at patch time.

### Cited Findings
- PoB remains the deep theorycrafting tool; in-game planner replaces following builds, not theorycrafting; nothing curates builds so bad builds give no warning — [BoostMatch](https://boostmatch.gg/blog/poe-2/articles/poe2-build-planner-guide-return-of-the-ancients)
- Forum thread "Are build makers not putting out PoBs for POE2?" exists (content not read) — [GGG forum](https://web.poecdn.com/forum/view-thread/3942705)
- General PoE2 complaints: no onboarding, steep learning curve, unfriendly support-gem UI (in-game, not PoB) — [GGG forum](https://www.pathofexile.com/forum/view-thread/3775326); [PC Gamer](https://www.pcgamer.com/games/rpg/path-of-exile-2-makes-buildcrafting-more-approachable-than-ever-but-im-glad-i-can-still-sleepwalk-through-screenfuls-of-skeletons-in-the-original)
- PoB2 repo has 135 open issues — [GitHub](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
- Maxroll ad-heavy complaint context: Maxroll admits users see unwanted ads (RMT sites) — [Maxroll PoE1](https://maxroll.gg/poe/news/path-of-exile-new-maxroll-website-branch)

### Inferences
- Likely complaint categories (UX density, tree navigation, patch lag, stale data) are plausible but NOT verified here; treat as hypotheses.

### Gaps
- Reddit r/PathOfExile2, r/PathOfBuilding threads and GitHub issue themes not accessed; recommend a follow-up with gh CLI on PoB2 issues sorted by reactions.

## 5. Usage signals and monetization

### Cited Findings
- PoB2: about 2.0k GitHub stars, 503 forks — [GitHub](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
- Maxroll: ad-funded (NitroPay), says it must run ads — [Maxroll](https://maxroll.gg/poe/news/path-of-exile-new-maxroll-website-branch)
- Mobalytics: Mobalytics Plus subscription removes ads (page seen was TFT; price not found) — [Mobalytics Plus](https://app.mobalytics.gg/tft/plus)
- POE2Builds: free, no ads — [Product Hunt](https://www.producthunt.com/products/poe2builds)
- MCP servers: free, non-commercial — [Glama](https://glama.ai/mcp/servers/MaxWilk/poe2-build-mcp)
- PoE2 game: GGG says monetization same as PoE1, not pay-to-win — [Wowhead interview](https://wowhead.com/diablo-4/de/news/path-of-exile-2-interview-with-jonathan-rogers-and-jessirocks-343146)

### Gaps
- No traffic, Discord size, download counts, poe.ninja/poe2db/pobb.in monetization, Exiled Exchange 2 / Sidekick stars found.

## 6. Update speed at patch/league

### Cited Findings
- PoB2 0.6.0 (Dawn of the Hunt, 0.2 patch): released 6 Apr 2025, shortly after patch; follow-up gems "over the next week" (possibly outdated) — [Maxroll](https://maxroll.gg/poe2/news/pob2-0-6-0-update)
- Maxroll PoE2Planner gets "planner and guide updates" posts per patch (Dawn of the Hunt) and confirmed 0.5 support at launch — [Maxroll](https://maxroll.gg/poe2/news/dawn-of-the-hunt-poe2planner-and-guide-updates); [BoostMatch](https://boostmatch.gg/blog/poe-2/articles/poe2-build-planner-guide-return-of-the-ancients)
- poe.ninja maintains a tree version history for 0.5 — [poe.ninja](https://poe.ninja/posts/poe2-tree-version-history)

### Gaps
- No 2026 PoB2 release timings found; recommend checking GitHub releases via gh.

## 7. Gaps no tool fills (inferred)

### Inferences
- Goal-driven automatic build generation (class, level, budget, playstyle, "make skill X viable") with global rather than greedy search; none is productised, only hobby MCP servers.
- Conversational, explainable build adjustment integrated with a trusted calc engine; MCP tools need local setup (LuaJIT, PoB install, Python) so are inaccessible to normal players.
- Leveling/progression plans tied to 1.0's new acts and tree, plus in-game follow via .build export (console excluded).
- Fast handling of the 1.0 tree rebuild: day-one data pipeline is a differentiator; GGG's data/API for 1.0 unconfirmed.
- Budget-aware builds: even POE2Builds' budget toggle is paused.
- Accuracy transparency: PoB cannot model some mechanics; no tool flags modelling uncertainty.
