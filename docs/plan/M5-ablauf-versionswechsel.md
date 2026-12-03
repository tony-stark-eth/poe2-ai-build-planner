# Ablauf: Wechsel der Spielversion von Hand

Stand: 30. November 2026, aus der Probe mit der Geschichte von 0.5 (Befunde in `docs/plan/M5-starttag.md`). Diese Liste
ist ohne Modell ausführbar. Alles läuft in Docker über `app/build.sh`, aus `<Worktree>/app`, jeder Befehl im Vordergrund.

Vorher: `df -h /tmp /home` ansehen. Ein volles `/tmp` lässt jedes Werkzeug ohne Meldung scheitern.

## Was am Starttag wann kommt

Bei 0.5 kam der Baum-Export drei Tage vor dem Start (als „Preview“), PoB2 mit dem neuen Baum am Starttag, die fehlenden
Gems sechs Tage später, die Unikate nach dreizehn Tagen. Dazwischen lag ein Hotfix des Exports, den PoB2 erst eine Woche
später kannte. Die App folgt dem Zweig `dev` von PoB2 (über den Fork), nicht den Releases.

## Schritte

1. **Nachsehen, was neu ist.**

   ```bash
   gh api 'repos/grindinggear/poe2-skilltree-export/commits?per_page=5' -q '.[]|.sha+" "+.commit.committer.date+" "+.commit.message'
   gh api repos/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases -q '.[0:3][]|.tag_name+" "+.published_at'
   gh api 'repos/PathOfBuildingCommunity/PathOfBuilding-PoE2/commits?sha=dev&per_page=5' -q '.[]|.sha+" "+.commit.message'
   ```

   Ohne neuen Commit gibt es nichts zu tun.

2. **Nur der Baum-Export ist neu.** In `app/src/data/sources.ts` einen neuen ersten Eintrag in `TREE_SOURCES` anlegen
   (`version`, wie der Export sie nennt; `commit` mit 40 Zeichen); den alten Eintrag behalten. Den Export nach außerhalb
   des Repositorys laden und prüfen:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/<commit>/data.json -o <Datei>
   TREE_EXPORT=<Datei> ./build.sh test
   ```

   Tests mit festen Zahlen des alten Exports schlagen mit Absicht fehl (`src/tree/real.test.ts`,
   `src/tree/render/real.test.ts`, die Tests der Knotenlisten der Vergleichs-Builds): Zahlen ansehen, dann anpassen. Ein
   neues Feld oder ein Lesefehler ist ein echter Befund; er wird nur in `app/src/data/tree-format.ts` behoben. Ergebnis:
   Die App zeigt die neue Version im Baum-Modus (Baum und Punkte, keine Zahlen). Das ist eine Daten-Veröffentlichung.

3. **PoB2 kennt den neuen Baum.** Den Lauf des Abgleichs ansehen: `gh run list --workflow sync-pob2-fork.yml -L 3`. Rot
   heißt: Der Rebase oder die Tests sind gescheitert; zuerst das Protokoll lesen. Der zweite Job `engine-on-head` sagt,
   ob unsere Engine auf dem neuen Kopf läuft; scheitert er, steht im Issue „The engine does not run on PoB2's head“,
   welcher Befehl für welche Klasse bricht, mit Datei und Zeile. Dann einen echten Klon des Forks auf
   den Kopf von `planner` setzen (kein `git worktree`: der Engine-Test liest `.git/HEAD`). Nie von Hand nach `dev` pushen.

4. **Manifest.** Das macht jetzt `pin-pob2.yml` (Zweig `auto/pob2-pin`, Issue „PoB2 pin can move“); die Befehle bleiben für den Fall ohne GitHub.

   ```bash
   UPSTREAM_BASE=$(git -C <Klon> merge-base origin/dev HEAD) ./build.sh engine-manifest <Klon>
   ```

   Ansehen: „N files“ und der neue `commit`. Scheitert der Befehl mit `attempt to index local 'o'` oder
   `no skill group`, kann PoB2 die Vergleichs-Builds mit den neuen Daten nicht rechnen. Das ist ein Befund, kein Tippfehler.

5. **Engine-Tests in Gruppen**, jede unter zehn Minuten. Zuerst der Test ohne feste Werte (zwei Minuten); er zeigt, ob
   die Befehle überhaupt laufen, bevor Zahlen verglichen werden:

   ```bash
   ENGINE_TEST_FILES="engine/test/head-smoke.test.mjs" ./build.sh engine-test <Klon>
   ENGINE_TEST_FILES="engine/test/translator.test.mjs engine/test/commands.test.mjs" ./build.sh engine-test <Klon>
   ```

   Reihenfolge und grobe Zeiten: translator (15 s), commands (45 bis 85 s), rules (35 s), gear (25 s), uncounted (30 s),
   companions-reload (55 s), checkpoint-quests (130 s), companions (135 s), evaluate (150 s); dann einzeln und lang:
   checkpoint, all-minions, damage-kind, skill-use, newbuild-*.

   | Meldung | Bedeutung | Abhilfe |
   |---|---|---|
   | `attempt to call method '…' (a nil value)` in `api.lua` | PoB2 hat eine Schnittstelle geändert | `api.lua` anpassen (Shim, nie PoB2 ändern) |
   | `no file in src/rules/campaign for tree version X` | die Kampagnen-Fakten der neuen Version fehlen | `app/src/rules/campaign/<X>.json` schreiben: eigene Worte, Quellen, Ungeklärtes unter `unconfirmed` |
   | Translator: `every Lua file` scheitert | PoB2 nutzt eine neue Schreibweise | `app/engine/lua/dialect.lua` |
   | `loadBuild gives the numbers of PoB2` | die Daten haben sich geändert | Schritt 6 |

6. **Zahlen.** Auch das macht `pin-pob2.yml`; `compare.sh` schreibt jetzt auch `reference/expected.json`, und die Knotenlisten brauchen danach `biome format`. `./build.sh engine-compare <Klon>`: Für jeden Build muss „IDENTICAL“ stehen. Abweichungen gegen
   `expected.json` sind nach einem Datenwechsel normal; LuaJIT ungleich WebAssembly ist ein echter Fehler im Übersetzer.
   Danach `WRITE_EXPECTED=1 app/engine/compare.sh <Klon>` und `./build.sh engine-ids <Klon>`; den Diff lesen, bevor er
   übernommen wird.

7. **Regeln.** `./build.sh rules-dump <Klon> > neu.json`, dann `diff alt.json neu.json` (alt: vom vorigen Commit).
   Punkte, Quest-Belohnungen und Klassen ansehen. Eine neue Klasse oder Baum-Version zeigt sich hier zuerst.

8. **Baum gegen Baum.** Die Knoten des Exports mit denen in `src/TreeData/<x>/tree.lua` des Klons vergleichen, und zwar
   nur Knoten mit Werten (`stats`). Etwa 238 Knoten ohne Werte stehen nur im Export; das ist normal. Steht ein Knoten mit
   Werten nur auf einer Seite: keine Zahlen veröffentlichen, sondern den Baum-Modus lassen. Die App prüft das seit dem
   30. November selbst bei jedem Start der Engine: Der Kopf zeigt dann einen Satz, „About“ nennt die Knoten.

9. **Sind die Gem-Daten schon die der neuen Version?** Das ist der gefährliche Fall: Bei 0.5 hatte PoB2 sechs Tage lang
   den neuen Baum mit alten oder fehlenden Gems. Die App zeigte in der Probe dann Zahlen, die gut aussehen und falsch sind
   (Raging Spirits 6 statt 4 je Diener, andere Skill-Liste). Prüfen: Release-Notizen von PoB2 lesen; `rules-dump` und die
   Skill-Liste gegen die Patchnotes halten. Solange die Daten unvollständig sind, wird der Hinweis im Manifest gesetzt;
   Kopf, Leitfaden und Werkzeuge zeigen ihn dann an:

   ```bash
   DATA_NOTE="Skill gems are still those of the old game version; numbers for new skills can be wrong." \
     ./build.sh engine-manifest <Klon>
   ```

   Ohne `DATA_NOTE` schreibt derselbe Befehl das Manifest wieder ohne Hinweis. Der Satz ist englisch, kurz und für
   Spieler geschrieben.

10. **App-Tests und der Ablauf des Spielers.**

    ```bash
    ./build.sh lint && TREE_EXPORT=<Datei> ./build.sh test
    E2E_OUT=<Ordner> E2E_ONLY=e2e/phoneflow.spec.ts E2E_RETRIES=0 ./build.sh e2e
    ```

    Der Ablauf braucht bis zu 15 Minuten. Ansehen: rote Texte, die Zahlen im Kopf, der letzte Schritt des Leitfadens.
    „No skill matches.“ heißt: PoB2s Skill-Liste ist leer; nicht veröffentlichen. Danach `docker ps`: Ein abgebrochener
    Lauf lässt seinen Container stehen.

11. **Veröffentlichen.** Das Tag im Fork und den Zweig macht `pin-pob2.yml`; den Pull Request öffnet ein Mensch über den Link im Issue. Ein Pull Request mit `sources.ts`, `pob-manifest.json`, `expected.json`, angepassten Tests und
    der Kampagnen-Datei; README und Planungsdateien wie immer. Mergen, wenn die Prüfungen grün sind. Der festgelegte
    PoB2-Commit bekommt ein Tag im Fork.

## Was vor dem Starttag vorbereitet sein muss

- Die Kampagnen-Fakten der neuen Version brauchen Quellen und Zeit (Stunden, nicht Minuten). Sie werden aus den
  Patchnotes vorbereitet, sobald diese erscheinen, und unter dem Namen abgelegt, den PoB2 der Baum-Version gibt.
- Feste Texte „0.5.5“ stehen in `e2e/live.spec.ts`, `fixed.spec.ts`, `library.spec.ts`, `treemode.spec.ts` und in
  `LEGACY_BUILD_VERSION` (`tree-version.ts`).
