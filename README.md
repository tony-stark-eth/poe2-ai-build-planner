<div align="center">

# PoE2 AI Build Planner

**Pick a class. Get a build that is calculated, not guessed. Start playing.**

An automatic build planner for Path of Exile 2, for Windows, Linux and Android.<br/>
Every number comes from the calculation engine of [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2).

[![CI](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml?query=branch%3Amain)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Platforms: Windows, Linux, Android](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20Android-informational)
![Target: PoE2 1.0 on 11 December 2026](https://img.shields.io/badge/first%20release-11%20Dec%202026-orange)

*A fan project. Not affiliated with or endorsed by Grinding Gear Games.*

[For players](#for-players) · [Progress](#progress) · [For developers](#for-developers) · [Credits](#credits)

<img src="docs/screenshots/heat-map.png" alt="An imported ladder build in the app: numbers from Path of Building 2 above the passive tree, and a green glow on every node that would add damage" width="900">

</div>

> [!NOTE]
> **In development, no release yet.** The first version is planned for the launch of Path of Exile 2 1.0 on 11 December 2026. This page is updated with every merge, so you can follow the progress here.

## For players

### What it is for

You want to play, not study a passive tree with more than 5,000 nodes or read three guides first. The planner is built for exactly that:

1. **Choose a class** and the level you start from: level 1, or the character you already have.
2. **Let the planner work out the build.** Either the strongest one it can find for your class, or one built around a skill you want to play because it looks fun.
3. **Follow the plan.** The tree shows which passive to take at each level. Export the build to Path of Building 2 when you want to check or share it.

A build that is planned from the first level on saves respec costs and detours. That helps on a relaxed playthrough and it helps if you want to push for a place on the ladder. The planner cannot play for you, but it can make sure the points are well spent.

### Why you can trust the numbers

Every number comes from the calculation engine of [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2), the tool the community uses to check builds. The planner runs that engine unchanged, and the optimizer will test every candidate tree against it. The AI part only turns what you want into a search goal and explains the result. It never makes up a number, and the app works without it.

### What works today

- The whole passive tree, smooth on a phone: zoom, pan, pick class and ascendancy, allocate and remove nodes.
- Search by name or stat text. Everything that does not match is dimmed.
- Tap a far-away node and see the shortest path and what it costs. Pick several targets and the planner connects them as cheaply as it can.
- Undo and redo, running point totals, attribute choices.
- Paste a build code from Path of Building 2 and see its damage, life, energy shield, Runic Ward, defences and resistances. Change the tree and the numbers follow; pick which skill the damage refers to; copy the build back out as a code.
- Node value: switch on Damage or Defence and every node you do not have yet glows green, brighter the more it would add to your build. Tap a node to see the gain in percent. Nodes near your build are calculated first, and the tree stays usable meanwhile.
- Optimise: with a build loaded, press Optimise and choose damage, defence or both. The planner spends your free points and, if you allow it, moves up to 20 of the points you already placed. Every tree it tries is calculated by the Path of Building 2 engine. The proposal shows on the tree with the numbers before and after; one tap applies it, and undo brings the old tree back.
- New build: no build code needed. Pick a class, a level and a skill (attacks and spells for now); the planner makes the character with typical rare gear for that level, and Optimise fills the passive tree. The numbers are Path of Building 2's for that assumed gear, and the app says so.
- Skills that fit your class come first in the list; the others work too and say which attribute they need. When your skill and gear need more Strength, Dexterity or Intelligence than the build has, the app says how much is missing, because in the game you could not use them.
- Levelling order: in a proposal, press Show the order. The planner lists the new points step by step, strongest gain per point first, and every step keeps the tree connected. Tap a step to see it on the tree.
- The Path of Building 2 engine runs inside the app and gives the same numbers as Path of Building 2 itself, checked to the last digit on three ladder builds.

| Search: 272 nodes match "energy shield", the rest is dimmed | Three targets, connected for 44 points |
|---|---|
| <img src="docs/screenshots/search.png" alt="Search for energy shield with matching nodes highlighted on the whole tree"> | <img src="docs/screenshots/targets.png" alt="Three target nodes on the tree and the cheapest connection between them"> |

### What comes next

- Start from nothing, refined: skills that fit your class first, support gems, and minions, totems and buffs as the main skill.
- Accept or reject single branches of a proposal.
- After the launch: "make this skill work".
- The 1.0 passive tree as soon as Grinding Gear Games publishes it.

### Try it

There is no release yet. If you are curious, every build of `main` produces preview packages: open the [latest CI run](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml?query=branch%3Amain) and download `android-apk`, `windows-installer` or `linux-packages` under "Artifacts" (GitHub asks you to log in). These are test builds. The Android package is signed with a preview key, so it will have to be uninstalled once before the first real release.

## Progress

<!-- status:start -->
**First release (M0 to M5): 29 of 48 tasks done** `██████░░░░`

| | Milestone | Target (2026) | Tasks | State |
|---|---|---|---|---|
| M0 | Foundation | 29 Nov | `████████░░` 6/7 | 🚧 in progress |
| M1 | Passive tree | 2 Dec | `██████████` 6/6 | ✅ done |
| M2 | Calculation engine | 5 Dec | `███████░░░` 9/12 | 🚧 in progress |
| M3 | Optimizer: best build for a class from a given level | 8 Dec | `█████░░░░░` 7/12 | 🚧 in progress |
| M4 | 1.0 data and packaging | 10 Dec | `█░░░░░░░░░` 1/8 | 🚧 in progress |
| M5 | Launch day, version 0.1 | 11 Dec | `░░░░░░░░░░` 0/3 | ⏳ planned |
| M6 | After launch: make a chosen skill work, chat, faster engine | about 24 Dec | `░░░░░░░░░░` 0/4 | ⏳ planned |
| M7 | Android polish | open | `░░░░░░░░░░` 0/3 | ⏳ planned |
<!-- status:end -->

The table is generated from the checkboxes in [`task_plan.md`](task_plan.md) (German). The full plan and the session log are in [`task_plan.md`](task_plan.md), [`docs/plan/`](docs/plan/) and [`progress.md`](progress.md).

### Recent changes

- **28 Nov** · New build: skills that fit your class come first, the others say which attribute they need. A red line now tells you when skill and gear need more Strength, Dexterity or Intelligence than the build has, and how much. Path of Building 2 only reports this; in the game you could not use them ([#33](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/33)).
- **28 Nov** · Long searches need less memory: each helper of the optimizer now settles at about 667 MB instead of 763 to 859 MB, and no helper is restarted in the middle of a search. A repeatable measurement on three ladder builds backs the optimizer: moving 15 points raised damage by 14 to 67 %, and every result matched Path of Building 2 to the last digit ([#32](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/32)).
- **28 Nov** · Levelling order: a proposal now tells you which points to take first. Each step names the node that pays, the points on the way to it and what it adds, for example "Points 2 to 11: +54 % damage". The list is ready about a second after the proposal ([#31](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/31)).
- **28 Nov** · New build: start without a build code. Pick a class, a level and a skill; the planner creates the character with typical rare gear for the level in under a second and opens the optimizer, which fills the tree in 6 to 10 s on a desktop ([#30](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/30)).
- **28 Nov** · Fixed: after removing a passive node that belongs to a weapon set, Undo brought the node back but not its weapon set, so the numbers were slightly off. Undo now restores the numbers exactly ([#29](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/29)).
- **28 Nov** · Optimise: with a build loaded, the planner now proposes a better passive tree for damage, defence or both. It spends your free points and may move up to 20 placed ones; every tree it tries is calculated by Path of Building 2. On two ladder builds, moving 10 points gave 13 % and 37 % more damage; the proposal shows what it costs elsewhere before you apply it ([#28](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/28)).
- **28 Nov** · Node value on the tree: switch on Damage or Defence and every node you do not have yet glows green, brighter the more it adds; the node details show the gain in percent. On a ladder build the whole tree is calculated in about 10 s on a desktop, nearest nodes first, while the tree stays smooth ([#26](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/26)).
- **28 Nov** · The engine can now try a changed tree in about 10 ms instead of 0.3 to 0.5 s, without touching the build, and tell how much each single node would add. The numbers match the slow way to the last digit. Heat map and optimizer build on this ([#23](https://github.com/tony-stark-eth/poe2-ai-build-planner/pull/23)).

## For developers

### How it works

```mermaid
flowchart LR
  subgraph app["App: Tauri 2 on Windows, Linux and Android"]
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
- **The language model never calculates.** It translates goals and explains results through a tool interface. Planned ways in: an MCP server on the desktop and a chat in the app with your own key.

### Measured

| | Desktop, headless Chromium | Phone, Android WebView (Mali-G715) |
|---|---|---|
| Camera tour over the whole tree | not measured yet | 119.5 fps average, 79.4 fps in the slowest 1 % |
| Engine start until PoB2 is ready | 2.6 to 3.1 s | 5.9 s (17.3 s before the speed-up below) |
| Load a build and calculate it once | 0.4 to 0.5 s | 3.8 s |
| Try one changed tree (candidate for the optimizer) | 9 to 18 ms under Node (0.28 to 0.47 s the slow way) | not measured yet |
| Node value for the whole tree (1,529 groups of nodes, one ladder build) | about 10 s on 4 workers, first glows after 0.6 to 2 s, frames stay at 16.7 ms | not measured yet |
| Optimise a ladder build (move 10 points, 30 s limit) | proposal after 7 to 30 s on 4 workers, 500 to 1,600 trees tried, frames stay at 16.7 ms | not measured yet |
| New build from class, level and skill, then fill the tree | list of skills after 4 s (cold start), build with numbers after 0.7 s, full tree proposed after 6 to 10 s | not measured yet |
| WebAssembly memory after the start | 330 to 397 MB | 331 MB |
| WebAssembly memory of one worker in a long search (5,000 trees tried) | settles at 667 MB under Node (763 to 859 MB before); no worker restarted during a search | not measured yet |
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
- **[poe.ninja](https://poe.ninja/)** lists the public ladder builds that serve as test references.
- **[Lua](https://www.lua.org/)**, [LuaBitOp](https://bitop.luajit.org/), [luautf8](https://github.com/starwing/luautf8) and [Emscripten](https://emscripten.org/) make it possible to run Path of Building 2 as WebAssembly.
- **[Tauri](https://tauri.app/)**, [PixiJS](https://pixijs.com/), [Preact](https://preactjs.com/) and [Vite](https://vite.dev/) carry the app itself.

## Notice

This is a fan project. It is not affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile is a trademark of Grinding Gear Games.

This repository contains no game data and no game art. The app downloads the official passive tree export and the Path of Building 2 data at run time. There are two exceptions: three public ladder builds used as test references in `app/engine/reference/`, and the screenshots of the app in `docs/screenshots/`, which show artwork that belongs to Grinding Gear Games.

The project earns no money: no ads and no paid features.

## License

MIT, see [`LICENSE`](LICENSE). This covers the code in this repository only, not the game data or the Path of Building 2 data the app downloads.
