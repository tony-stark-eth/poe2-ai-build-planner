# PoE2 AI Build Planner

An automatic, interactive build planner for Path of Exile 2. Status: early development, no usable release yet.

## Goals

- A passive tree that stays easy to use however large it gets: search, dimming of irrelevant nodes, shortest-path preview.
- "Improve my build from level Y": take an existing tree and compute how to spend the remaining points.
- "I want to play skill Z": work out how to make a chosen skill viable.
- Every number comes from the Path of Building 2 calculation engine. A language model only translates goals and explains results, and the app works without one.

## Repository

| Path | Content |
|---|---|
| `app/` | The app: Tauri 2, TypeScript, Preact, PixiJS 8 |
| `task_plan.md` | Milestone plan (German) |
| `docs/plan/` | Detailed plan per milestone (German) |
| `progress.md` | Session log (German) |
| `reports/` | Market and feasibility research (German) |
| `research_notes/` | Source notes behind the report |
| `spikes/pob2-headless/` | Benchmark of Path of Building 2 running headless under LuaJIT |
| `spikes/tauri2-wasm/` | Path of Building 2 on Lua compiled to WebAssembly, and a Tauri 2 test app for Android and Linux |

## Notice

This is a fan project. It is not affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile is a trademark of Grinding Gear Games.

This repository contains no game data or game art. The app loads the official passive tree export and the Path of Building 2 data at run time.

## License

MIT, see `LICENSE`. This covers the code in this repository only, not the game data or the Path of Building 2 data the app downloads.
