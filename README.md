<div align="center">

# PoE2 AI Build Planner

**Pick a class. Get a build that is calculated, not guessed. Start playing.**

An automatic build planner for Path of Exile 2, for Windows, Linux and Android.<br/>
Every number comes from the calculation engine of [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2).

[![CI](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml?query=branch%3Amain)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Platforms: Windows, Linux, Android](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20Android-informational)
![First release planned for 8 December 2026](https://img.shields.io/badge/first%20release-8%20Dec%202026-orange)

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
- **Helper skills.** A new build also gets the curses, marks and buffs that add most to its damage, within the limits of the game. You see what each one is worth and can leave one out.
- **Optimise.** One tap proposes a better tree for damage, defence or both. It never trades away more than a tenth of the other side, and it sets Strength, Dexterity and Intelligence so you can use your skill and gear. It searches in up to three rounds, because a better tree deserves other Support Gems. The same build gets the same proposal on every device.
- **Choose the parts.** A proposal lists its branches, each with what it is worth. Switch one off, or keep an old branch, and the numbers follow.
- **Keep or avoid nodes.** Mark a node you want to keep, or one you do not want, and Optimise respects it.
- **Up to three proposals.** For more damage or more defence, Optimise offers a safe, a balanced and a bold tree to choose from.
- **Levelling order.** A proposal tells you which points to take first.
- **Leveling guide.** A step-by-step plan from level 1 to your build's level, with the skills to play until your main skill can be used, the helper skills and the gear stats to look for at each step, the point where maps start, and a short "How to play"; read it in the app, copy it as text or save it as a PDF.
- **Node value.** Every node you do not have yet glows by how much it would add to your build.
- **Several builds.** The planner keeps a list of your builds: open, rename, copy and delete them; a new build or an import never replaces another.
- **Import and export.** Paste a Path of Building 2 code, see damage, life and defences, change the tree, copy the build back out.
- **Into the game.** "Export for the game" saves your build as a file for the build planner inside Path of Exile 2 (not yet tested in the game).
- **Warnings that matter in the game.** The app says when skill and gear need more Strength, Dexterity or Intelligence than you have.
- **The whole passive tree, smooth on a phone.** Search, shortest paths to far-away nodes, undo and redo.
- **Ready for a new game version.** When Path of Building does not know a new passive tree yet, the app is a tree planner without numbers and says so. When the game's tree and Path of Building's tree differ, the app says that too.
- **See the assumed gear.** "View" next to the gear tier shows every piece the numbers assume, with each stat's tier and item level and the runes in its sockets, so you can compare it with what you wear.
- **Honest about gaps.** When Path of Building cannot calculate an effect of your build yet, the app says so and lists it.
- **About and updates.** "About" shows the app version and where its data comes from; once a day the app looks for a newer version and shows a link. "Third-party licences" lists the licences of the code the app ships.
- **Ask an AI assistant (desktop).** Switch it on under "About", and an assistant on the same computer, such as Claude, can read your build, look up nodes, ask what a change is worth, start Optimise, read the rules of the game instead of guessing them and ask for a leveling guide of your build. It can ask the planner to measure every skill of the game for your class and level, so that it chooses from numbers and not from memory. It can also make a new build and change one of yours: the app says what it changed, "Undo" takes it back, and it cannot delete a build.
- **Numbers you can trust.** All of them come from the Path of Building 2 engine, equal to the last digit on three ladder builds.

The details of each feature are under [Recent changes](#recent-changes).

| Search: 272 nodes match "energy shield", the rest is dimmed | Three targets, connected for 44 points |
|---|---|
| <img src="docs/screenshots/search.png" alt="Search for energy shield with matching nodes highlighted on the whole tree"> | <img src="docs/screenshots/targets.png" alt="Three target nodes on the tree and the cheapest connection between them"> |

### What comes next

The leveling guide is the main work until the first release. The aim: a guide the planner calculates for your build that tells you what a good hand-written guide tells you.

What to expect around the launch of Path of Exile 2 1.0 on 11 December: every number comes from Path of Building 2, and Path of Building 2 gets the data of a new game version only after that version is out. So the plan is: version 0.1 of the planner a few days before the launch, for the current game version; the 1.0 passive tree without numbers as soon as Grinding Gear Games publishes it; numbers on the 1.0 tree when Path of Building 2 has the tree (at the last big patch that was on launch day); full guides for 1.0, including the new classes, when Path of Building 2 has the 1.0 skill gems (at the last big patch six days after the launch). Until then every guide says which game version its skill data comes from.

- In progress: the guide reads like a hand-written one. Done: the order of the passive points goes to the nearest worthwhile cluster first, so that the first levels feel stronger; the assumed gear wears resistance runes, so that fire, cold and lightning stand at the cap; every step names the gear stats to look for. Next: Support Gems that stay once you have them, and which reward to take at a quest with a choice.
- Next: a faster Optimise. A new build with a filled tree stands after about 69 s; the aim is about a minute.
- Planned: how to get the gear. The guide names the stats to look for; the easiest way to get them (which crafting currency, in which order) comes next.
- In progress: "make the best build for my class". A real assistant answers the sentence with one call to the fixed rule and one for the guide, and the result per class is calculated in advance, so the answer comes in seconds. We read the winners of all eight classes against public build lists (30 Nov) and corrected the rule twice. Next: the Monk, whose winner is not what players play; and builds that live from two skills together, which one damage number cannot rank.
- After the launch: plan backwards from a skill you want to play, a chat inside the app, a faster engine on the desktop.

### Try it

There is no release yet. If you are curious, every build of `main` produces preview packages: open the [latest CI run](https://github.com/tony-stark-eth/poe2-ai-build-planner/actions/workflows/ci.yml?query=branch%3Amain) and download `android-apk`, `windows-installer` or `linux-packages` under "Artifacts" (GitHub asks you to log in). These are test builds. The Android package is signed with a preview key, so it will have to be uninstalled once before the first real release.

The Windows installer is not signed yet, so Windows may show a blue "Windows protected your PC" window the first time you run it. Click "More info", then "Run anyway".

## Progress

<!-- status:start -->
**First release (M0 to M5): 59 of 79 tasks done** `███████░░░`

| | Milestone | Target (2026) | Tasks | State |
|---|---|---|---|---|
| M0 | Foundation | 29 Nov | `████████░░` 6/7 | 🚧 in progress |
| M1 | Passive tree | 2 Dec | `██████████` 6/6 | ✅ done |
| M2 | Calculation engine | 5 Dec | `██████████` 11/11 | ✅ done |
| M3 | Optimizer: best build for a class from a given level | 8 Dec | `██████████` 12/12 | ✅ done |
| M4 | 1.0 data and packaging | 10 Dec | `██████░░░░` 5/8 | 🚧 in progress |
| M4b | Leveling guide and AI assistant | 10 Dec | `██████░░░░` 19/29 | 🚧 in progress |
| M5 | Launch day, version 0.1 | 11 Dec | `░░░░░░░░░░` 0/6 | ⏳ planned |
| M6 | After launch: plan backwards from a skill, chat in the app, faster engine | about 24 Dec | `░░░░░░░░░░` 0/6 | ⏳ planned |
| M7 | Android polish | open | `░░░░░░░░░░` 0/3 | ⏳ planned |
<!-- status:end -->

The table is generated from the checkboxes in [`task_plan.md`](task_plan.md) (German). The full plan and the session log are in [`task_plan.md`](task_plan.md), [`docs/plan/`](docs/plan/) and [`progress.md`](progress.md).

### Recent changes

- **1 Dec** · The assumed gear wears resistance runes. A made build used to end with fire far above the cap and cold and lightning far below it (92, 54 and 54 % on the Witch). Now the four armour pieces have rune sockets as real gear has (one or two per piece, by gear tier), and the planner fills them with resistance runes, each socket for the element that is furthest below its cap. Where one element is still short after that, one stat of one piece is swapped for that resistance; which stat goes is measured, and the swap stays only when the element then reaches its cap. Measured on the winners of all eight classes at level 65 and 90: fire, cold and lightning stand at the cap everywhere, the damage at level 90 is unchanged, and five of the eight classes need no swap at all. The guide's Gear section and the dialog "Assumed gear" name the sockets and runes of each piece. Every made build's numbers change with this, so the best build of every class is calculated again.
- **1 Dec** · The guide answers three things its first reader asked. Gear used to be one list for the finished build; now every step names the stats that bring most at its own level and the weapons its numbers assume, and the full list at the end says which level it is for. The guide has a step of its own where maps start (level 65 in game version 0.5.5, from the campaign facts), with the range of waystone tiers. And every step names its helper skills in full instead of "as before", and lists its Support Gems in the same order as the step before, the new ones last. While the guide is being made, the slow part before the steps now says how many skills it has tried and for which level, and the bar fills.
- **30 Nov** · The first levels of a guide now bring something. The order of the points used to be found by taking the finished tree apart from its tips, which left the long trunk for the start: the Witch's guide spent 17 of its first 18 points on travel nodes, and the first node that is more than a small one came after 26 points. The order is now built forward: at every step the planner takes the piece of the finished tree that gains most per point for the tree as it stands then, so a strong group next to the start comes first. Measured on the best builds of all eight classes: the first 40 points are worth more on every one, and the Witch reaches her first bigger node after 5 points. A build with your own items keeps the old order, which measured better there.
- **30 Nov** · Two small things an assistant and a reader stumbled over. Asked for the best build right after the app started, the assistant's first call was answered with "the calculation engine is not running"; the tool now starts the engine itself and waits for it. And in the copied guide text, the options of a quest reward with a choice and the details of a gear piece stood as loose points on the top level; they are now indented under their quest and their piece, as the app and the PDF already showed them.
- **30 Nov** · "Make the best build for the Witch. I start at level 1." A real assistant now answers that sentence in about two and a half minutes on a fresh install, with the build, the skills to level with and its weak spot, and no tool call fails. A new test plays the same on a phone-size screen for all eight classes: best build, then the leveling guide. All eight come through without an error, the build is open after about 20 seconds and the guide after one to two and a half minutes. Then we read the Witch's guide line by line, as a player would. Two things a good hand-written guide would not do: the first 18 points go to small nodes on the way to a far cluster, and cold and lightning resistance end below the cap. Both are being fixed now.
- **30 Nov** · The best build now looks at the skills people really play. We read the candidates of all eight classes against public build lists and found the rule too strict: it set aside every skill that gets stronger with preparation (charges, stages built up, a frozen enemy). That removed every spear skill of the Huntress and Sunder of the Warrior. So we measured 76 skills: Path of Building's number is always the plain use, without the preparation. Such a skill is now a candidate, and its row says what it gains from. Only a skill that cannot be used at all without something (a corpse, rage, a combo) is still set aside. Skills that rain bolts or arrows over an area (Firestorm, Rain of Arrows) are set aside too: Path of Building counts every bolt as a hit on the same enemy, which no fight gives you. The result for typical gear at level 90: Witch Comet (Infernalist), Sorceress Comet (Stormweaver), Ranger Glacial Lance (Deadeye), Huntress Glacial Lance (Amazon), Warrior Supercharged Slam (Titan), Mercenary Armour Piercing Rounds (Gemling Legionnaire), Druid Oil Barrage (Oracle), Monk Flicker Strike (Invoker). Two of them are on public build lists exactly like that (Witch, Ranger); for five the ascendancy or the skill is; the Monk's is not, and we look at that one next.
- **30 Nov** · A new build stands sooner. Until now the planner chose gear, Support Gems and helper skills twice at the start: once when it made the build and once more right after, the way every later change does it. It now makes only the frame and chooses once. The build is on screen after about 10 seconds instead of 18 (level 60; 18 instead of 28 at level 100), and it is the same build to the last byte. Optimise also shows its proposal about a second earlier. We measured where the rest of the time goes: about half is the search, a third is choosing gear and gems once per round.
- **30 Nov** · The best build for a class no longer makes you wait 20 minutes. The rule that finds it is fixed and counts instead of timing, so every device gets the same result; it can therefore be calculated once for everybody. A job on GitHub now runs the rule for every class whenever the game data or the rule change and publishes the results. Before your device starts to calculate, the app asks for the result that fits its own data, checks it and opens the build: about 20 seconds instead of about 20 minutes. The results for all eight classes are published since 30 Nov, and the job checks after every publication that the app really takes them. The first real run also showed a flaw in the rule: for the Mercenary one very sturdy candidate pushed out a build with six times the damage. The rule now compares toughness with the middle of the field, not with its toughest build. Without a network, for a new state of the data that is not calculated yet, or for starter and strong gear, your device calculates as before. The window says which of the two happened.
- **30 Nov** · One damage number everywhere. Optimise and the choice of Support Gems count damage over time (burning, poison, bleeding) when a build has it; the header and the guide showed hits only. So Optimise could say "+12 %" while the header moved by 3 %, and a skill that deals only damage over time showed 0 and the guide treated it as unusable. Now every place shows the same number, the one the search works for, and says "with damage over time" when it includes it. Example: a level-40 Witch with Profane Ritual showed DPS 0 and now shows 4,170.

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
- **The language model never calculates.** It translates goals and explains results through a tool interface (`app/src/tools/`): fifteen tools that read the build on screen, search nodes, ask the engine what a change is worth, start the Optimise search, make the leveling guide, rank all skills for a class and level, list, open, make, copy and change builds, and give the rules of the game (derived from Path of Building 2 at run time, plus a small hand-curated file of campaign facts per game version in `app/src/rules/campaign/`; every answer names the PoB2 commit and a checksum of each part, so the same input gives the same answer), each calling the same functions as the interface. Before a tool changes a build the library saves its version (the last ten are kept), the app shows a notice with "Undo", and no tool deletes. No answer is longer than 20,000 characters (the rules, which cannot be asked for in parts, 30,000): the guide comes in a short form, by checkpoint or by page. On the desktop an MCP server puts them in front of an assistant on the same computer: off by default, bound to 127.0.0.1, with an access token and an Origin check; the protocol is TypeScript in the page (`app/src/tools/mcp.ts`), the Rust shell only carries the messages, and `poe2-planner --mcp-stdio` is a bridge for clients that start programs. Planned: a chat in the app with your own key.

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
| Best build for a class by the fixed rule (ranking, 12 short builds, 9 full builds; Witch, phone-size screen) | about 22 minutes the first time (the full builds search in rounds since 30 Nov), under a second when asked again; 13 to 22 s when the result calculated in advance is taken (all eight classes, from the real published files; the time is opening and fitting the build). Calculating a class in advance takes 27 to 46 minutes on GitHub's machines | not measured yet |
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
- **[poe.ninja](https://poe.ninja/)** lists the public ladder builds that serve as test references.
- **[Lua](https://www.lua.org/)**, [LuaBitOp](https://bitop.luajit.org/), [luautf8](https://github.com/starwing/luautf8), [Emscripten](https://emscripten.org/) and [musl](https://musl.libc.org/) make it possible to run Path of Building 2 as WebAssembly.
- **[Tauri](https://tauri.app/)**, [PixiJS](https://pixijs.com/), [Preact](https://preactjs.com/) and [Vite](https://vite.dev/) carry the app itself.

## Notice

This is a fan project. It is not affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile is a trademark of Grinding Gear Games.

This repository contains no game data and no game art. The app downloads the official passive tree export and the Path of Building 2 data at run time. There are two exceptions: three public ladder builds used as test references in `app/engine/reference/`, and the screenshots of the app in `docs/screenshots/`, which show artwork that belongs to Grinding Gear Games.

The project earns no money: no ads and no paid features.

## License

MIT, see [`LICENSE`](LICENSE). This covers the code in this repository only, not the game data or the Path of Building 2 data the app downloads.
