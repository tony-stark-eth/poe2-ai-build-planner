# Reference builds

Three Path of Building 2 exports of public ladder characters listed on poe.ninja (PoE2 builds page), level 100, tree
version 0_5. They contain no account or character names.

They are used only to check that the WebAssembly engine computes the same numbers as LuaJIT:
`app/engine/compare.sh` runs each build under both and compares the ten headline numbers to the last digit.
Each `<name>.expected.json` holds the LuaJIT numbers and the PoB2 commit they were taken at; `WRITE_EXPECTED=1
app/engine/compare.sh <clone>` rewrites them (do this when the pinned commit changes).

The project owner approved committing them on 2026-11-28 as an explicit exception to the rule "no game data in this
repository".

| File                      | Build                                                          |
| ------------------------- | -------------------------------------------------------------- |
| `mercenary-gemling-1.xml` | Mercenary, Gemling Legionnaire; uses weapon-set passive points |
| `mercenary-gemling-2.xml` | Mercenary, Gemling Legionnaire                                 |
| `druid-oracle.xml`        | Druid, Oracle                                                  |

The older `expected.json` belongs to `spikes/pob2-headless/sample-build-realistic.xml`, an invented build used by the
end-to-end test.
