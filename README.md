<div align="center">

# PoE2 AI Build Planner

**Pick a class. Get a build that is calculated, not guessed. Start playing.**

An automatic build planner for Path of Exile 2, for Windows, macOS, Linux and Android.<br/>
Every number comes from the calculation engine of [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2).

[![CI](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml?query=branch%3Amain)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Platforms: Windows, macOS, Linux, Android](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-informational)
![First release planned for 8 December 2026](https://img.shields.io/badge/first%20release-8%20Dec%202026-orange)

**Latest preview build:** [Android](https://github.com/tony-stark-eth/poe2-ai-build-planner/releases/download/preview/poe2-planner-preview-android.apk) · [Windows](https://github.com/tony-stark-eth/poe2-ai-build-planner/releases/download/preview/poe2-planner-preview-windows-setup.exe) · [macOS](https://github.com/tony-stark-eth/poe2-ai-build-planner/releases/download/preview/poe2-planner-preview-macos.dmg) · [Linux AppImage](https://github.com/tony-stark-eth/poe2-ai-build-planner/releases/download/preview/poe2-planner-preview-linux.AppImage) · [Linux .deb](https://github.com/tony-stark-eth/poe2-ai-build-planner/releases/download/preview/poe2-planner-preview-linux.deb)<br/>
Test builds of the newest change, not a release. [What to expect](#try-it)

*A fan project. Not affiliated with or endorsed by Grinding Gear Games.*

[For players](#for-players) · [Progress](#progress) · [For developers](#for-developers) · [Credits](#credits)

<img src="docs/screenshots/heat-map.png" alt="An imported ladder build in the app: numbers from Path of Building 2 above the passive tree, and a green glow on every node that would add damage" width="900">

</div>

> [!NOTE]
> **In development, no release yet.** The first version is planned for 8 December 2026, for the current game version; the data of Path of Exile 2 1.0 (out on 11 December) follows as soon as it exists (see [What comes next](#what-comes-next)). This page is updated with every merge, so you can follow the progress here.

## For players

### What it is for

You want to play, not study a passive tree with more than 5,000 nodes or read three guides first. The planner is built for exactly that:

1. **Choose a class** and the level you start from: level 1, or the character you already have.
2. **Let the planner work out the build.** Either the strongest one it can find for your class, or one built around a skill you want to play because it looks fun.
3. **Follow the plan.** A leveling guide takes you from level 1 to your build: which passive points in which order, and which support gems after each act. Read it in the app or save it as a PDF. Export the build to Path of Building 2 when you want to check or share it.

A build that is planned from the first level on saves respec costs and detours. That helps on a relaxed playthrough and it helps if you want to push for a place on the ladder. The planner cannot play for you, but it can make sure the points are well spent.

### Why you can trust the numbers

Every number comes from the calculation engine of [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2), the tool the community uses to check builds. The planner runs that engine unchanged, and the optimizer will test every candidate tree against it. The AI part only turns what you want into a search goal and explains the result. It never makes up a number, and the app works without it.

### What works today

- **New build from nothing.** Pick a class, a level and a skill; the planner creates the character with gear and support gems and fills the passive tree. You choose how good the gear is: starter (what drops while leveling), typical (solid gear after some weeks) or strong (what characters at the top of the ladder wear); all three carry elemental resistances, and the other stats on each piece are the ones that help your skill most, measured in Path of Building. A support gem you do not want can be left out; the planner then picks again. After Optimise it picks the support gems again for the new tree. Minions and totems work as the main skill too.
- **Best build for my class.** One tap in "New build": the planner measures every skill, builds the strongest candidates with every ascendancy and opens the best one. It lists the skills it set aside and why. For typical gear the result is calculated in advance and opens after about 20 seconds; otherwise your device calculates it, which takes about 20 minutes the first time. The result is the same on every device.
- **Reasons with numbers.** Each Support Gem says what it adds to your damage with the others in place, and each stat of the assumed gear says what it is worth. The guide names the number for every new Support Gem.
- **Helper skills.** A new build also gets the curses, marks and buffs that add most to its damage, within the limits of the game. You see what each one is worth and can leave one out.
- **Optimise.** One tap proposes a better tree for damage, defence or both. It never trades away more than a tenth of the other side, and it sets Strength, Dexterity and Intelligence so you can use your skill and gear. It searches in up to three rounds, because a better tree deserves other Support Gems. The same build gets the same proposal on every device.
- **Choose the parts.** A proposal lists its branches, each with what it is worth. Switch one off, or keep an old branch, and the numbers follow.
- **Keep or avoid nodes.** Mark a node you want to keep, or one you do not want, and Optimise respects it.
- **Up to three proposals.** For more damage or more defence, Optimise offers a safe, a balanced and a bold tree to choose from.
- **Levelling order.** A proposal tells you which points to take first.
- **Leveling guide.** A step-by-step plan from level 1 to your build's level, opened by a short overview and marked at the level you are on, with the skills to play until your main skill can be used and their Support Gems, the helper skills and the gear stats to look for at each step, where the ascendancy comes from, the point where maps start, and a short "How to play"; read it in the app, see each step on the passive tree, copy it as text or save it as a PDF.
- **Node value.** Every node you do not have yet glows by how much it would add to your build.
- **Several builds.** The planner keeps a list of your builds: open, rename, copy and delete them; a new build or an import never replaces another.
- **Import and export.** Paste a Path of Building 2 code, see damage, life and defences, change the tree, copy the build back out.
- **Into the game.** "Export for the game" saves your build as a file for the build planner inside Path of Exile 2 (not yet tested in the game).
- **Largest hit you survive.** Each step of the guide says the largest hit of each damage type your character survives at full life, and names an element that is clearly weaker than the others.
- **Check an item.** In the game, hover over an item and press Ctrl+C, then paste it into "Check an item". The planner says whether it is better than what your build wears, with damage and survival before and after. The game must be set to English.
- **Compare with a guide.** Paste the Path of Building 2 code of a guide's build. The planner calculates it with the same engine and shows its numbers next to yours, and says what is not like for like. Nothing of the guide is kept.
- **Warnings that matter in the game.** The app says when skill and gear need more Strength, Dexterity or Intelligence than you have.
- **The whole passive tree, smooth on a phone.** Search, shortest paths to far-away nodes, undo and redo.
- **Ready for a new game version.** When Path of Building does not know a new passive tree yet, the app is a tree planner without numbers and says so. When the game's tree and Path of Building's tree differ, the app says that too.
- **See the assumed gear.** "View" next to the gear tier shows every piece the numbers assume, with each stat's tier and item level and the runes in its sockets, so you can compare it with what you wear.
- **Unique items.** In "Assumed gear", one tap measures the unique items Path of Building knows on your build and lists the ones that help, with the damage and survival your build shows when you wear one. "Wear it" calculates the whole build again around the item, and the guide names the items worth looking for. "Best build for my class" shows its winner first and then tries unique items on it: a second version that wears the items that help the winner most. You can stop that part and start it again later with "Try unique items". Each listed item shows an approximate price from poe.ninja and a link to its search on the official trade site.
- **Honest about gaps.** When Path of Building cannot calculate an effect of your build yet, the app says so and lists it.
- **About and updates.** "About" shows the app version and where its data comes from; every six hours the app looks for a newer version and shows a link. "Third-party licences" lists the licences of the code the app ships.
- **Ask an AI assistant (desktop).** Switch it on under "About", and an assistant on the same computer, such as Claude, can read your build, look up nodes, ask what a change is worth, start Optimise, read the rules of the game instead of guessing them and ask for a leveling guide of your build. It can ask the planner to measure every skill of the game for your class and level, so that it chooses from numbers and not from memory. It can also make a new build and change one of yours: the app says what it changed, "Undo" takes it back, and it cannot delete a build.
- **Numbers you can trust.** All of them come from the Path of Building 2 engine, equal to the last digit on three ladder builds.

The details of each feature are under [Recent changes](#recent-changes).

| Search: 272 nodes match "energy shield", the rest is dimmed | A step of the leveling guide on the tree (phone) |
|---|---|
| <img src="docs/screenshots/search.png" alt="Search for energy shield with matching nodes highlighted on the whole tree"> | <img src="docs/screenshots/guide-step.png" alt="The passive tree on a phone showing the 20 points of one step of the leveling guide: the step's connections are bright, earlier steps muted, the rest dimmed" width="260"> |

### What comes next

The leveling guide is the main work until the first release. The aim: a guide the planner calculates for your build that tells you what a good hand-written guide tells you.

What to expect around the launch of Path of Exile 2 1.0 on 11 December: every number comes from Path of Building 2, and Path of Building 2 gets the data of a new game version only after that version is out. So the plan is: version 0.1 of the planner a few days before the launch, for the current game version; the 1.0 passive tree without numbers as soon as Grinding Gear Games publishes it; numbers on the 1.0 tree when Path of Building 2 has the tree (at the last big patch that was on launch day); full guides for 1.0, including the new classes, when Path of Building 2 has the 1.0 skill gems (at the last big patch six days after the launch). Until then every guide says which game version its skill data comes from.

Status on 11 December: a test build with the 1.0 tree and numbers from data we exported from the 1.0 game files ourselves is in a pull request; it becomes the public preview after the project owner's test.

- In progress: the guide reads like a hand-written one. Done: the order of the passive points goes to the nearest worthwhile cluster first, so that the first levels feel stronger; the assumed gear wears resistance runes, so that fire, cold and lightning stand at the cap; every step names the gear stats to look for; a quest with a choice names the reward to take; a skill that needs another skill to work names that skill; the guide opens with an overview, the first levels name their Support Gems, and the step with the first ascendancy points says where they come from.
- Next: a faster Optimise. A new build with a filled tree stands after about 69 s; the aim is about a minute.
- Planned: how to get the gear. The guide names the stats to look for; the easiest way to get them (which crafting currency, in which order) comes next.
- In progress: "make the best build for my class". A real assistant answers the sentence with one call to the fixed rule and one for the guide, and the result per class is calculated in advance, so the answer comes in seconds. We read the winners of all eight classes against public build lists (30 Nov) and corrected the rule twice. Next: the Monk, whose winner is not what players play; and builds that live from two skills together, which one damage number cannot rank.
- After the launch: plan backwards from a skill you want to play, a chat inside the app, a faster engine on the desktop.
- Proposed, not decided: an overlay on the PC that shows your next upgrades while you play, in one list (gem levels, Support Gems, passive points and gear), and says for an item you copy how much it would change. Nothing of it is built. The plan is in [`docs/plan/M8-overlay.md`](docs/plan/M8-overlay.md) (German).

### Try it

There is no release yet. If you are curious, the links at the top of this page always give the packages of the newest change on `main` (the pre-release ["Preview builds"](https://github.com/tony-stark-eth/poe2-ai-build-planner/releases/tag/preview)). These are test builds. The Android package is signed with a preview key, so it will have to be uninstalled once before the first real release.

The Windows installer is not signed yet, so Windows may show a blue "Windows protected your PC" window the first time you run it. Click "More info", then "Run anyway".

The macOS package is new and has not been started on a real Mac yet. It is not signed with an Apple developer certificate, so macOS refuses the first start: open System Settings, "Privacy & Security", and click "Open Anyway".

## Progress

<!-- status:start -->
**First release (M0 to M5): 93 of 114 tasks done** `████████░░`

| | Milestone | Target (2026) | Tasks | State |
|---|---|---|---|---|
| M0 | Foundation | 29 Nov | `█████████░` 9/10 | 🚧 in progress |
| M1 | Passive tree | 2 Dec | `██████████` 6/6 | ✅ done |
| M2 | Calculation engine | 5 Dec | `██████████` 11/11 | ✅ done |
| M3 | Optimizer: best build for a class from a given level | 8 Dec | `██████████` 12/12 | ✅ done |
| M4 | 1.0 data and packaging | 10 Dec | `██████░░░░` 5/8 | 🚧 in progress |
| M4b | Leveling guide and AI assistant | 10 Dec | `████████░░` 38/47 | 🚧 in progress |
| M5 | Launch day, version 0.1 | 11 Dec | `██████░░░░` 12/20 | 🚧 in progress |
| M6 | After launch: plan backwards from a skill, chat in the app, faster engine | about 24 Dec | `███░░░░░░░` 8/25 | 🚧 in progress |
| M7 | Android polish | 10 Dec | `████████░░` 15/18 | 🚧 in progress |
| M8 | In-game overlay on PC (a proposal, not decided yet) | open | `░░░░░░░░░░` 0/5 | ⏳ planned |
<!-- status:end -->

The table is generated from the checkboxes in [`task_plan.md`](task_plan.md) (German). The full plan and the session log are in [`task_plan.md`](task_plan.md), [`docs/plan/`](docs/plan/) and [`progress.md`](progress.md).

### Recent changes

- **12 Dec** · Passive nodes that change with your class (169 in the 1.0 tree) now show your class's version, name and text, in the node panel, the search and the leveling guide.
- **9 Dec** · An assistant always gets the leveling guide in short, also for a long guide: the summary leaves out what does not fit and says where to find it.
- **12 Dec** · Numbers for Path of Exile 2 1.0 now come from Path of Building 2's own 1.0 data: all skill gems and unique items it knows, instead of the data we exported ourselves before it caught up.
- **11 Dec** · Test build for Path of Exile 2 1.0: the 1.0 passive tree from Grinding Gear Games, and numbers from Path of Building 2 data we exported from the 1.0 game files ourselves. 11 skills, 5 unique items and the skill gems new in 1.0 are still missing; every output says so.
- **11 Dec** · Gladiator's Prowess (a skill new in 1.0 that needs a sword in each hand) can be used in a new build: the planner now gives it two one-handed swords.
- **11 Dec** · A build saved on an older passive tree (a 0.5 build imported into the 1.0 planner) is converted to the tree on screen first, the way Path of Building 2 converts a tree, and the planner says how many passive points the new tree no longer has. Optimise on such a build no longer fails with "unknown node id".
- **11 Dec** · Test build for Path of Exile 2 1.0: the 1.0 passive tree from Grinding Gear Games, and numbers from Path of Building 2 data we exported from the 1.0 game files ourselves. 11 skills, 5 unique items and the skill gems new in 1.0 are still missing; every output says so. Incinerate and Infernal Cry give numbers again (two small fixes in our copy of Path of Building 2), and Infernal Cry now assumes a two-handed mace instead of a wand.
- **9 Dec** · Optimise no longer leaves passive or ascendancy points free on a new build: the filling of free points tries again only the nodes that can still help.
- **9 Dec** · Optimise with the goal "Both" also fills free passive and ascendancy points, and the assistant's short guide names the small ascendancy nodes of each step.
- **9 Dec** · A new build made while another build is being opened now waits for it, and only ever takes the place of an empty, never-used build.
- **9 Dec** · The assistant tools say which game version the numbers are for, say how a long run reports its progress, and the guide shows right under a step's points when the timing of an ascendancy point is only assumed.
- **8 Dec** · Unique item prices no longer break when a league has no listings yet: the app says so and the trade link still works.
- **8 Dec** · On a new game version the planner says that your builds of the older version are kept, and one tap opens them.
- **5 Dec** · When a new tree no longer holds all of a saved build, the old version is kept and the app says so.
- **5 Dec** · Launch-day safety: the best-build rule stops instead of guessing when skill facts for a new game version are missing, and a failed check never hides the update notice.

## For developers

### How it works

```mermaid
flowchart LR
  subgraph app["App: Tauri 2 on Windows, macOS, Linux and Android"]
    ui["Interface<br/>Preact, signals"]
    tree["Passive tree<br/>PixiJS 8 on WebGL"]
    pool["Engine pool<br/>latest request wins,<br/>time limits, restarts"]
    w1["Web Worker<br/>Lua 5.2 as WebAssembly<br/>running PoB2 unchanged"]
    w2["Web Worker<br/>..."]
    cache[("IndexedDB<br/>cache")]
  end
  ggg["Passive tree export<br/>by Grinding Gear Games"]
  fork["Path of Building 2 fork<br/>pinned commit"]
  ui --> tree
  ui --> pool
  pool --> w1
  pool --> w2
  ggg -- "downloaded at run time" --> cache
  fork -- "197 files, 24 MB,<br/>SHA-256 checked" --> cache
  cache --> tree
  cache --> w1
```

- **One code base, three platforms.** The interface is plain web code in a Tauri 2 shell. The tree is drawn with PixiJS 8 on WebGL.
- **Path of Building 2 runs unchanged.** Lua 5.2.4 is compiled to WebAssembly (383 KB) and runs PoB2 in Web Workers. PoB2 uses syntax that only its own LuaJIT accepts (`+=`, `?.`, `continue`, `|a| -> expr`); a token-based translator rewrites it at load time and is tested against all 1,082 Lua files of the pinned commit.
- **Pinned and comparable.** The app pins one commit of the fork [`tony-stark-eth/PathOfBuilding-PoE2`](https://github.com/tony-stark-eth/PathOfBuilding-PoE2). CI compares the WebAssembly engine with PoB2 under LuaJIT on the reference builds, to the last digit.
- **No game data in this repository.** The tree export and the PoB2 files are downloaded at run time, checked against their SHA-256 and cached.
- **The language model never calculates.** It translates goals and explains results through a tool interface (`app/src/tools/`): nineteen tools that read the build on screen, search nodes, ask the engine what a change is worth, start the Optimise search, make the leveling guide, rank all skills for a class and level, list, open, make, copy and change builds, measure unique items on a build and wear one, compare a guide's build with the one on screen, and give the rules of the game (derived from Path of Building 2 at run time, plus a small hand-curated file of campaign facts per game version in `app/src/rules/campaign/`; every answer names the PoB2 commit and a checksum of each part, so the same input gives the same answer), each calling the same functions as the interface. Before a tool changes a build the library saves its version (the last ten are kept), the app shows a notice with "Undo", and no tool deletes. No answer is longer than 20,000 characters (the rules, which cannot be asked for in parts, 30,000): the guide comes in a short form, by checkpoint or by page. On the desktop an MCP server puts them in front of an assistant on the same computer: off by default, bound to 127.0.0.1, with an access token and an Origin check; the protocol is TypeScript in the page (`app/src/tools/mcp.ts`), the Rust shell only carries the messages, and `poe2-planner --mcp-stdio` is a bridge for clients that start programs. Planned: a chat in the app with your own key.

### Measured

| | Desktop, headless Chromium | Phone, Android WebView (Mali-G715) |
|---|---|---|
| Camera tour over the whole tree | not measured yet | 119.5 fps average, 79.4 fps in the slowest 1 % |
| Engine start until PoB2 is ready | 2.6 to 3.1 s | 5.9 s (17.3 s before the speed-up below) |
| Load a build and calculate it once | 0.4 to 0.5 s | 3.8 s |
| Try one changed tree (candidate for the optimizer) | 9 to 18 ms under Node (0.28 to 0.47 s the slow way) | not measured yet |
| Node value for the whole tree (1,529 groups of nodes, one ladder build) | about 10 s on 4 workers, first glows after 0.6 to 2 s, frames stay at 16.7 ms | not measured yet |
| Optimise a ladder build (move 10 points) | a fixed 2,000 trees, plus up to 500 for a bolder proposal; 25 to 52 s under Node on one engine for three ladder builds (30 Nov), less on several workers; frames stay at 16.7 ms | not measured yet |
| New build from class, level and skill, then fill the tree | list of skills after 4 s (cold start); the build itself after 10 s (18 s until 30 Nov); with the tree filled the build stands after about 69 s (74 s until 30 Nov; Optimise in two rounds; 54 s with one); a change of the gear tier takes 12 s, the leveling guide 59 s including the choice of the skills while leveling (level 60 minion build on a phone-size screen, 30 Nov; with two processor cores for the whole browser the guide takes 61 s, and the numbers on screen are the same) | not measured yet |
| Rank all 162 usable skills for a class and level (one build per skill, no support gems) | 183 s on 4 workers | not measured yet |
| Unique items for a build (about 300 measured, then one full calculation each for up to 12; level 90 Witch) | 60 s; wearing one 10 s; with two cores 57 to 64 s and 12 s (level 60); from the store at once | not measured yet |
| Best build for a class by the fixed rule (ranking, 12 short builds, 9 full builds; Witch, phone-size screen) | about 22 minutes the first time (the full builds search in rounds since 30 Nov), under a second when asked again; 13 to 22 s when the result calculated in advance is taken (all eight classes, from the real published files; the time is opening and fitting the build). Calculating a class in advance takes 25 to 50 minutes on GitHub's machines, and the part with unique items 9 to 47 minutes more there (about 11 on the development machine; 14 before a build was calculated once per search, which the numbers from GitHub's machines do not include yet) | not measured yet |
| WebAssembly memory after the start | 330 to 397 MB | 331 MB |
| WebAssembly memory of one worker in a long search (5,000 trees tried) | settles at 476 to 667 MB under Node, depending on the build (763 to 859 MB with Path of Building's own collector setting); a worker is replaced above a limit that follows the device's memory, 763 MB to 1 GB | not measured yet |
| Numbers compared with PoB2 under LuaJIT | identical on four builds | identical on the one build checked |

Where the start-up time goes, one worker, files already cached (desktop measured under Node, phone measured in the app):

| Phase | Desktop | Phone |
|---|---|---|
| Translate PoB2's own syntax (31 of 213 files; all 213 before: 2.05 s on desktop) | 0.83 s | 2.30 s |
| Compile | 0.27 s | 0.64 s |
| PoB2's own start-up | 1.5 s | 2.79 s |
| Read and write the files, WebAssembly instance | under 0.1 s | 0.27 s |

Caching the translated files would save up to 2.3 s more on the phone; it waits behind the optimizer.

### Build and test

Everything runs in Docker; nothing is installed on the host.

```bash
app/build.sh lint      # Biome and tsc
app/build.sh test      # Vitest
app/build.sh e2e       # Playwright in headless Chromium, fixed specs and live specs
E2E_ONLY=e2e/phoneflow.spec.ts E2E_CPUS=2 app/build.sh e2e   # one live spec with limited CPU: the owner's flow on a phone-size screen at reduced speed
app/build.sh rust-test # cargo test for the desktop shell (the local server for AI assistants)
E2E_OUT=<dir> app/build.sh assistant-bridge   # acceptance test: the real app's tools on 127.0.0.1:47830 for a real assistant (scripts/assistant-ask.sh, scripts/assistant-digest.mjs)
app/build.sh web       # also: linux, android
app/build.sh engine    # Lua 5.2.4 as WebAssembly into app/public/engine
app/build.sh readme    # rewrite the progress table above from task_plan.md
```

The engine checks need a clone of the fork at the pinned commit (`commit` in `app/src/engine/pob-manifest.json`): `app/build.sh engine-test <clone>` and `app/build.sh engine-compare <clone>`.

### Repository

| Path | Content |
|---|---|
| `app/` | The app: Tauri 2, Vite, TypeScript, Preact, PixiJS 8 |
| `app/engine/` | Lua as WebAssembly, the syntax translator, the commands sent to PoB2, the reference builds |
| `task_plan.md` | Milestones, decisions, risks (German) |
| `docs/plan/` | Detailed plan per milestone (German) |
| `progress.md` | Session log with all measurements (German) |
| `reports/`, `research_notes/` | Market and feasibility research (German) |
| `spikes/` | The experiments behind the decisions: PoB2 headless under LuaJIT, PoB2 on WebAssembly, a Tauri 2 test app |
| `scripts/` | Repository tooling, such as the generator of the progress table |

## Credits

This project stands on the work of others.

- **[Path of Building Community](https://github.com/PathOfBuildingCommunity)** maintains [Path of Building for Path of Exile 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (MIT license, originally written by David Gowor, known as Openarl). It is the calculation engine behind every number in this app. The planner runs it unchanged and downloads it at run time. If the numbers help you, the thanks belong to them.
- **[Grinding Gear Games](https://www.grindinggear.com/)** made Path of Exile 2 and publishes the [passive tree export](https://github.com/grindinggear/poe2-skilltree-export) the app loads.
- **[poe.ninja](https://poe.ninja/)** lists the public ladder builds that serve as test references, and its economy data give the approximate prices shown next to unique items. A workflow of this project fetches them every three hours; the app never contacts poe.ninja.
- **[Lua](https://www.lua.org/)**, [LuaBitOp](https://bitop.luajit.org/), [luautf8](https://github.com/starwing/luautf8), [Emscripten](https://emscripten.org/) and [musl](https://musl.libc.org/) make it possible to run Path of Building 2 as WebAssembly.
- **[Tauri](https://tauri.app/)**, [PixiJS](https://pixijs.com/), [Preact](https://preactjs.com/) and [Vite](https://vite.dev/) carry the app itself.
- **[Cinzel](https://github.com/NDISCOVER/Cinzel)** by the Cinzel Project Authors and **[Source Sans 3](https://github.com/adobe-fonts/source-sans)** by Adobe are the app's fonts (SIL Open Font License 1.1).

## Notice

This is a fan project. It is not affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile is a trademark of Grinding Gear Games.

This repository contains no game data and no game art. The app downloads the official passive tree export and the Path of Building 2 data at run time. There are two exceptions: three public ladder builds used as test references in `app/engine/reference/`, and the screenshots of the app in `docs/screenshots/`, which show artwork that belongs to Grinding Gear Games.

The project earns no money: no ads and no paid features.

## License

MIT, see [`LICENSE`](LICENSE). This covers the code in this repository only, not the game data or the Path of Building 2 data the app downloads.
