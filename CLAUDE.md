# CLAUDE.md

Automatic, interactive build planner for Path of Exile 2 (desktop app). Target: a first release for the PoE2 1.0 launch on 11 December 2026.

## Read first

- `task_plan.md`: milestones, decisions, risks. `progress.md`: what was done per session.
- `reports/PoE2 KI Build Planner Marktanalyse.md`: research behind the plan. Do not redo this research; extend it.

## Planning files

A task is done only when `task_plan.md` (checkbox, error log) and `progress.md` (session entry) reflect it. Detailed plans per milestone go in `docs/plan/`. The planning files are written in German; code, comments, README and commit messages are in English.

## Hard rules

- No game data and no game art in this repository. GGG's tree export has no license; the app downloads it and the Path of Building 2 data at run time.
- The app must show that it is not affiliated with or endorsed by Grinding Gear Games.
- No revenue features. GGG's third-party policy does not allow commercial use of its content.
- Every number shown to the user comes from the Path of Building 2 engine, pinned to a commit. The language model never calculates; the app must work without a model.
- The app never reads game memory or game files and never automates the game.
- Path of Building 2 code is third-party code: run it in a container or a child process, never patch the downloaded copy and never copy it into this repository.
- Changes to Path of Building 2 go into the fork `tony-stark-eth/PathOfBuilding-PoE2`: branch `dev` mirrors upstream untouched, branch `planner` is upstream plus small single-purpose commits, each one written to be sent upstream as a pull request. Prefer a shim loaded from outside over a patch. The app pins a commit of `planner` and shows the upstream base commit and the list of own patches. `.github/workflows/sync-pob2-fork.yml` fast-forwards `dev`, rebases `planner` and runs upstream's tests every six hours; never push to the fork's `dev` by hand.

## Measured facts

Path of Building 2 headless under LuaJIT (`spikes/pob2-headless/`, numbers in `progress.md`): about 21 ms per search step, about 230 MB per process, memory grows per step, so worker processes must be recycled.

Reproduce, with a shallow clone of `PathOfBuildingCommunity/PathOfBuilding-PoE2` (branch `dev`):

```bash
spikes/pob2-headless/run.sh <path-to-clone> real 50   # timings and memory on the realistic build
spikes/pob2-headless/run.sh <path-to-clone> diag 25   # which outputs react to each candidate node
```
