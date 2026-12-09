# M6: Neuer PoB2-Stand, alles folgt von selbst

Stand: 3. Dezember 2026. Rang 4 der Gegenprüfung (`reports/wettbewerb-2026-12/gegenpruefung-fable.md`, Abschnitt 5) und der
Punkt „Beste Builds automatisch neu rechnen, sobald der Fork-Abgleich einen PoB2-Stand mit neuen Gems bringt“ in M6.
Umfang: ein Tag für einen Agenten, vor dem Einfrieren am 6. Dezember abends. Nur gelesen, nichts gebaut.

## Problem

Ab dem 11. Dezember bekommt Path of Building 2 die Daten von 1.0: neuer Baum, neue Gems, andere Zahlen. Der Abgleich des
Forks holt jeden neuen Stand nach `planner` (alle sechs Stunden). Die App rechnet aber mit genau einem festgelegten Commit
(`app/src/engine/pob-manifest.json`). Diesen Commit zu versetzen ist heute Handarbeit (`M5-ablauf-versionswechsel.md`,
Schritte 3 bis 6 und 11) und wurde seit dem 28. November nie gemacht: die Kette ist ungeprobt. Am Starttag kostet das
Stunden, die der Leiter für Prüfen und Entscheiden braucht.

Ziel: Ein Workflow merkt, dass `planner` weiter ist als der festgelegte Commit, erledigt die mechanischen Schritte und
öffnet einen Pull Request. Der Leiter liest, entscheidet und merged. Danach rechnet `best-builds.yml` von selbst.

## Was ein Wechsel des Commits heute berührt

| Was | Wo | Wie es heute folgt |
|---|---|---|
| Manifest: Commit, Upstream-Basis, Dateien mit Größe und SHA-256, `dataNote` | `app/src/engine/pob-manifest.json` | `app/build.sh engine-manifest <Klon>` (`app/engine/make-manifest.sh`). `patches` ist in `app/engine/node/manifest.mjs` fest `[]`; die eigenen Commits stehen nur in `git log <Basis>..<Kopf>` des Forks |
| Erwartete Zahlen der drei Vergleichs-Builds (LuaJIT) | `app/engine/reference/*.expected.json` | `WRITE_EXPECTED=1 app/engine/compare.sh <Klon>`; ohne die Variable prüft derselbe Befehl, auch in CI (Job `engine-compare`). Gelesen von `commands.test.mjs`, `e2e/engine.spec.ts`, `e2e/stats.spec.ts` |
| Erwartete Zahlen des Beispiel-Builds `sample-build-realistic.xml` | `app/engine/reference/expected.json` | **von nichts.** `compare.sh` rechnet den Build, schreibt aber nur Dateien unter `reference/*.xml`. Gelesen vom Live-Test `e2e/engine.spec.ts` (Zeile 15 und 83): nach einem neuen Commit wird Job `live` (Gruppe `rest`) rot |
| Knotenlisten und Punktzahlen der Vergleichs-Builds | `app/engine/reference/*.nodes.json` | `app/build.sh engine-ids <Klon>`; geprüft von `reference-ids.test.ts` und `session.reference.test.ts` (beide nur mit `TREE_EXPORT`, also im Wächter, nicht in CI) |
| Engine-Tests auf dem festgelegten Commit | `app/engine/test/*.test.mjs` | CI-Job `engine` (vier Teile) läuft, sobald sich das Manifest ändert. Mehrere Tests nennen Skills oder Werte von 0.5.5 (`gear`, `trigger`, `companions`, `uniques`, `skill-use` und andere): auf 1.0-Daten können sie mit Grund rot werden |
| Kampagnen-Fakten je Baum-Version | `app/src/rules/campaign/` (heute nur `0.5.5.json`) | `rules.test.mjs` „has a campaign fact file for the tree version of the pinned PoB2“ schlägt fehl, wenn PoB2 eine neue Baum-Version kennt und die Datei fehlt. Die Datei schreibt ein Mensch, mit Quellen |
| Skill-Fakten je Baum-Version | `app/src/rules/skill-facts/` (heute nur `0.5.5.json`) | Pflicht, nicht optional: `rules.test.mjs` „has a skill fact file for the tree version of the pinned PoB2“ schlägt sonst fehl, und `runBest` bricht ohne Datei mit „No skill facts are stored for tree version X.“ ab. Ein Pin-Pull-Request bleibt ohne die Datei rot. Die Datei schreibt ein Mensch, mit Quellen |
| Live-e2e mit echtem PoB2 | `app/e2e/*.spec.ts`, Job `live` in `ci.yml` | laden die Dateien zum Commit des Manifests; laufen bei jeder Änderung unter `app/` |
| Schlüssel der vorab gerechneten Builds | `best:<commit>:<rulesId>:<class>:<tier>:v<n>` (`app/src/best/run.ts` Zeile 226, `bestFileName` in `published.ts`) | Der Commit steht im Schlüssel. Ein neuer Commit gibt neue Schlüssel; `BEST_RULE_VERSION` (15, `app/src/best/rule.ts`) muss dafür **nicht** steigen |
| Vorab gerechnete Builds auf Pages | `.github/workflows/best-builds.yml` | Push auf `main` unter `app/**` startet ihn; er rechnet nur fehlende Schlüssel. Ein neues Manifest heißt: alle Klassen neu |
| `usableSkills`, Ersatz-Skill, Rangliste, Funde der Uniques | Caches mit dem Commit im Schlüssel (`usableCache` in `app-session.ts` Zeile 147, `stand-in-cache.ts`, `rankKey` in `rank-session.ts`, `uniques:v1:` über den Schlüssel in `app-session.ts` Zeile 653) | folgen von selbst; alte Einträge bleiben liegen und stören nicht |
| PoB2-Dateien auf dem Gerät | IndexedDB, je Datei mit SHA-256 geprüft (`app/src/engine/files.ts`, Adresse `raw.githubusercontent.com/<repo>/<commit>/...`) | Beim ersten Start nach dem Wechsel lädt die App die geänderten Dateien neu |
| Tag im Fork | `tony-stark-eth/PathOfBuilding-PoE2` | von Hand. Installierte Apps laden ihre Dateien für immer per Commit. Hat `planner` eigene Commits, verwaist der festgelegte Commit beim nächsten Rebase; ohne Tag kann GitHub ihn irgendwann nicht mehr liefern. (Heute hat `planner` keine eigenen Commits; der Pin `601768b` ist ein Commit von `dev`.) |

Nicht berührt: `api.lua` und die anderen Lua-Dateien (also bleibt `engineId` gleich), `sources.ts`, `GUIDE_FORMAT`.

## Wie eine installierte App von einem neuen Commit erfährt

Gar nicht von selbst. `manifest.ts` importiert `pob-manifest.json` beim Bauen (Zeile 1); `TREE_SOURCES` in
`app/src/data/sources.ts` ebenso. Ein neuer Commit braucht eine neue Version der App. Die App erfährt davon über den
Update-Hinweis (`app/src/ui/update.ts`): einmal am Tag (`CHECK_EVERY_MS`) fragt sie GitHub nach dem neuesten
**veröffentlichten** Release; Vorschau-Stände (`preview`) und Entwürfe zählen nicht. Wer die Vorschau-Links im README
nutzt, bekommt den neuen Commit schon nach dem Merge (`preview.yml` nach CI auf `main`).

Verworfen: ein neueres Manifest zur Laufzeit lesen. `api.lua` liegt in der App und ist nur gegen den festgelegten Commit
geprüft (Vergleich LuaJIT gegen WebAssembly, Engine-Tests, e2e). Ein Manifest von außen würde Zahlen ohne diese Prüfungen
ändern, und der Spieler sähe andere Zahlen ohne neue Version. Das widerspricht „jede Zahl aus PoB2, an einem Commit
festgelegt“. Vor dem Einfrieren ist dafür ohnehin keine Zeit.

Eine ältere installierte Version fragt immer nur nach ihrem eigenen Schlüssel. Pages behält die Stände eines Release für
immer (`best-index.mjs`, `--release`). Alte Versionen behalten also ihre vorab gerechneten Builds.

## Entscheidung des Leiters

Diese Punkte gehen allem vor, was weiter unten steht (Risiken, Starttag, Tests, Gegenprüfung), soweit es widerspricht.

1. Der Workflow öffnet **keinen** Pull Request. Er pusht den Zweig `auto/pob2-pin` und öffnet oder ergänzt **ein** Issue
   „PoB2 pin can move“, dessen Text der Bericht ist, danach der Link
   `https://github.com/tony-stark-eth/poe2-ai-build-planner/compare/main...auto/pob2-pin?expand=1` und der Satz, dass ein
   Mensch dort den Pull Request öffnet, damit CI wie bei jedem Pull Request startet. Gibt es schon einen Pull Request für
   den Zweig, ergänzt der Workflow den neuen Bericht als Kommentar am Issue. Grund: Ein Pull Request mit `GITHUB_TOKEN`
   startet keine Prüfungen, und die Repository-Einstellung dafür bleibt aus.
2. Schritt 4 entfällt ganz: kein `workflow_dispatch` in `ci.yml`, keine Änderung an `build-macos`, kein
   `pull-requests: write`, kein `actions: write`. Der Auftraggeber stellt nichts ein außer später die Variable
   `POB2_AUTO_PIN`.
3. Der Zweig wird nie überschrieben, wenn auf ihm ein Commit liegt, den nicht der Workflow gemacht hat (Name des
   Committers gegen `github-actions[bot]`); dann kommentiert der Lauf nur den Bericht am Issue.
4. Gestrichen: der Rules-Dump-Vergleich im Bericht, das Label `pin-hold`. Bleibt: der Schalter `POB2_AUTO_PIN`, das Issue
   „Moving the PoB2 pin failed“, die Bedingung, die den Schritt mit dem Deploy-Key bei `pull_request` überspringt, und
   Schritt 6 (Update-Hinweis alle sechs Stunden mit Satz in About und Test).
5. Der Workflow lässt sich lokal nicht laufen. Stattdessen werden die mechanischen Schritte am festgelegten Commit lokal
   bewiesen (`engine-manifest`, `WRITE_EXPECTED=1 compare.sh`, `engine-ids`, dann `git diff --exit-code` über Manifest und
   `app/engine/reference`). Der Test des Berichtsskripts läuft in CI im Job `check`.
6. Die Datei des Workflows wird mit einem YAML-Parser (und, wenn das Image da ist, mit actionlint) geprüft.

## Entscheidung

1. Ein neuer Workflow `.github/workflows/pin-pob2.yml` macht die mechanischen Schritte, pusht den festen Zweig
   `auto/pob2-pin` und öffnet oder ergänzt **ein** Issue „PoB2 pin can move“ mit dem Bericht und dem Vergleichslink (siehe
   „Entscheidung des Leiters“). Einen Pull Request öffnet ein Mensch. Bewegt sich `planner` weiter, wird derselbe Zweig
   aktualisiert, aber nur, solange auf ihm kein Commit liegt, den nicht der Workflow gemacht hat.
2. Scheitert ein Schritt, öffnet oder ergänzt er das Issue „Moving the PoB2 pin failed“ mit Schritt und letzten Zeilen,
   statt den Zweig zu pushen. Ein späterer guter Lauf schließt es.
3. Der Leiter öffnet den Pull Request, wartet auf CI und merged von Hand. Der Merge ist ein Push auf `main` unter
   `app/**`: `best-builds.yml` und CI mit `preview.yml` laufen von selbst. Daran ändert sich nichts.
4. Keine neue Oberfläche, kein neuer Satz in der App (außer Schritt 6).

## Was der Spieler sieht

Nichts Neues; die Zustände gibt es schon. In der Reihenfolge des Starttags:

- **App kennt den 1.0-Baum noch nicht** (Version vor dem Eintrag in `sources.ts`): Baum 0.5.5 mit Zahlen. Sobald eine
  neuere Version veröffentlicht ist, eine Zeile (`app/src/ui/UpdateNotice.tsx`): „Version 0.1.1 is available.“ mit
  „Get it“ und „Dismiss“.
- **App kennt den 1.0-Baum, PoB2 noch nicht** (Baum-Modus; `engineKnowsTree` in `app/src/data/tree-version.ts` sucht
  `src/TreeData/<Ordner>/tree.lua` im Manifest, Satz `treeModeSentence` in `app/src/ui/tree-mode-text.ts`, gezeigt in
  `StatsBar.tsx`): „Path of Building 2 does not know this version of the tree yet, so there are no numbers. Planning,
  search and the export for the game work; the numbers come with an update of the app, usually within days of a new game
  version. To see numbers now, press "Use 0.5.5 with numbers".“ Dazu der Knopf „Use 0.5.5 with numbers“.
- **PoB2 kennt den Baum, die Gems sind noch alt** (der Leiter setzt den Hinweis beim Festlegen): im Kopf, am Anfang des
  Leitfadens und in den Werkzeugen „Skill gems are still those of the old game version; numbers for new skills can be
  wrong.“ (Satz aus `M5-ablauf-versionswechsel.md`, Schritt 9; Feld `dataNote`).
- **Baum des Spiels und Baum von PoB2 weichen ab** (`treeDifferenceSentence` in `app/src/tree/tree-check.ts`): „The
  game's passive tree and the tree Path of Building calculates with differ in N nodes; numbers that involve them can be
  wrong.“
- **PoB2 rechnet einen Build gar nicht** (`noResult` in `api.lua`): „Path of Building 2 gave no result for this build.“
- **Bestes Build, solange Pages den neuen Schlüssel noch nicht hat:** Die App rechnet selbst wie heute (etwa 20 Minuten).

## Was schon da ist

- `sync-pob2-fork.yml`: Abgleich alle sechs Stunden; Job `engine-on-head` mit `head-smoke.test.mjs` und dem Issue „The
  engine does not run on PoB2's head“. Er macht schon ein Manifest für den Kopf mit `ENGINE_NODE=host` und
  `UPSTREAM_BASE` (nur im Checkout, nie committet). Das ist die Vorlage für den neuen Workflow.
- `watch-tree-export.yml`: das Muster „oben hat sich etwas bewegt“ (Vergleich mit dem Pin, Probelauf im Pull Request).
- `make-manifest.sh`, `compare.sh` (mit `WRITE_EXPECTED`), `node.sh` mit `ENGINE_NODE=host` (ohne Docker-Image der App),
  `ids.mjs`, `rules-dump.mjs`.
- `ci.yml`: Jobs `engine` und `engine-compare` holen den Commit aus dem Manifest; Job `live` prüft den Ablauf mit echtem PoB2.
- `best-builds.yml`, `preview.yml` (nur nach CI-Läufen auf `main` mit Ereignis `push`), `release.yml` (ein Tag gibt nur
  einen Entwurf; der Auftraggeber veröffentlicht).
- `dataNote` im Manifest, `DATA_NOTE` in `make-manifest.sh`; ohne die Variable ist das Manifest bytegleich.
- Geheimnis `POB2_FORK_DEPLOY_KEY` (Schreibrecht im Fork).

## Vorher vom Auftraggeber einzustellen

- Repository-Variable `POB2_AUTO_PIN` (Wert `on` erst am 10. Dezember). Sonst nichts: keine Einstellung für Pull Requests
  von Actions.

## Schritte

1. **`compare.sh` schreibt auch `expected.json`.** Mit `WRITE_EXPECTED` schreibt es für `sample-build-realistic.xml` die
   Datei `app/engine/reference/expected.json` neu: Zeile 2 (`note`) bleibt wörtlich, die zehn Zahlen kommen als Text aus
   den `CHECK`-Zeilen von LuaJIT, so wie bei den anderen Dateien (kein `JSON.parse`/`stringify`: das würde
   `998.96666666666681` zu `998.9666666666668` kürzen und die Bytes ändern). Am festgelegten Commit muss die Datei
   bytegleich herauskommen; das prüft der Probelauf.
2. **Bericht als Skript.** `scripts/pin-report.mjs`: eine reine Funktion `pinReport` und ein kleiner Aufruf von der
   Kommandozeile. Eingaben: altes und neues Manifest, alte und neue `*.expected.json`, `expected.json` und `*.nodes.json`,
   die Liste der eigenen Commits (`git log --oneline <Basis>..<Kopf>`). Ausgabe: Markdown für den Pull Request oder das
   Issue:
   - Ganz oben, wenn sich die Baum-Ordner ändern: „PoB2 has a new tree. Check whether the gems are new too; if not, run
     this workflow again with `data_note`.“
   - Kopf, Upstream-Basis, alter Commit, Link auf den Vergleich im Fork, eigene Commits.
   - Zahl der geänderten, neuen und entfallenen Dateien im Manifest; die Ordner unter `src/TreeData/` alt und neu (daraus
     liest auch `engineKnowsTree`), neue fett, dazu der Satz, dass `sources.ts` und eine Kampagnen-Datei dazu passen müssen.
   - Je Build (drei Vergleichs-Builds und der Beispiel-Build) eine Tabelle alt gegen neu (zehn Werte), dazu die Zahl der
     geänderten Knoten.
   - Der `dataNote`: übernommen, neu gesetzt oder entfernt.
   - Eine Liste „Zu entscheiden“: Hinweis zu den Gems, Kampagnen-Datei, rote Tests mit Werten von 0.5.5, README und
     Planungsdateien, Release.
   - Der ganze Text höchstens 60.000 Zeichen.
   Test daneben: `scripts/pin-report.test.mjs` mit erfundenen Zahlen und Pfaden.
3. **Workflow** `.github/workflows/pin-pob2.yml`.
   - Auslöser: `workflow_run` nach „Sync PoB2 fork“ (abgeschlossen, nur wenn dessen Ereignis nicht `pull_request` war),
     `workflow_dispatch` mit `commit` (Standard: Kopf von `planner`), `data_note` (leer: übernehmen; `-`: entfernen; sonst
     der Satz) und `dry_run`, und `pull_request` auf die eigene Datei, `scripts/pin-report*.mjs` und
     `app/engine/compare.sh` als Probelauf.
   - Schalter: Der Lauf nach dem Abgleich arbeitet nur, wenn `vars.POB2_AUTO_PIN` gleich `on` ist. Von Hand geht es immer.
   - Rechte: `contents: write`, `issues: write`. `concurrency: pin-pob2`.
   - Ablauf: Checkout; Node 24; voller Klon des Forks über HTTPS (alle Zweige, damit `merge-base` mit `dev` geht); den
     Commit per SHA holen und auschecken. Kopf, Upstream-Basis und den alten Commit lesen. Nichts tun (ein Satz im
     Protokoll), wenn der Kopf der festgelegte ist, oder, nur beim Lauf nach dem Abgleich, wenn das Issue „The engine does
     not run on PoB2's head“ offen ist.
   - `ENGINE_NODE=host UPSTREAM_BASE=... DATA_NOTE=... bash app/engine/make-manifest.sh <Klon>`. `DATA_NOTE` kommt aus der
     Eingabe oder aus dem alten Manifest; im Zweifel bleibt der Hinweis stehen.
   - LuaJIT-Image ziehen, `ENGINE_NODE=host WRITE_EXPECTED=1 bash app/engine/compare.sh <Klon>`. „MISMATCH“ (LuaJIT
     ungleich WebAssembly) ist ein Fehler im Übersetzer: Issue „Moving the PoB2 pin failed“, kein Zweig.
   - `ENGINE_NODE=host bash app/engine/node.sh <Klon> -- ids.mjs /app/src/engine/pob-manifest.json`.
   - Bericht mit `pin-report.mjs`. Bei `dry_run` und im Probelauf nur ausgeben.
   - Tag im Fork `pin-<erste 12 Zeichen>` über den Deploy-Key (nie `dev` anfassen, nie `planner` pushen). Der Schritt mit
     dem Schlüssel hat `if: github.event_name != 'pull_request'`.
   - Zweig `auto/pob2-pin` von `main`, genau diese Dateien committen: Manifest, `reference/*.expected.json`,
     `reference/expected.json`, `reference/*.nodes.json`. Liegt auf dem Zweig ein Commit mit einem anderen Committer als
     `github-actions[bot]`, wird nicht gepusht; sonst `--force-with-lease` auf den zuletzt gelesenen Stand.
   - Issue „PoB2 pin can move“ öffnen oder dessen Text ersetzen (Bericht, Vergleichslink, Satz zum Pull Request). Gibt es
     einen offenen Pull Request für den Zweig oder ist der Zweig gehalten, kommt der Bericht als Kommentar.
   - Bei Fehler: Issue „Moving the PoB2 pin failed“ öffnen oder ergänzen; bei Erfolg ein offenes Issue mit Link schließen.
   - Probelauf im Pull Request: alle Schritte am **festgelegten** Commit, ohne Push und ohne Schritt mit dem Schlüssel.
     Danach muss `git diff --exit-code` über die Dateien oben leer sein.
4. **Entfällt** (Entscheidung des Leiters, Punkt 2): keine Änderung an `ci.yml` für den Zweig des Bots. Nur der Test des
   Berichtsskripts kommt in den Job `check`.
5. **Doku.** In `M5-ablauf-versionswechsel.md` bei den Schritten 4 bis 6 und 11 einen Satz: das macht jetzt
   `pin-pob2.yml`; die Befehle bleiben für den Fall ohne GitHub, und `compare.sh` schreibt jetzt auch `expected.json`. In
   `CLAUDE.md` ein Absatz zum Workflow neben `watch-tree-export.yml`. (Planungsdateien und README trägt der Leiter wie
   immer nach.)
6. **Klein, wenn Zeit bleibt:** Update-Hinweis alle sechs Stunden statt einmal am Tag (`CHECK_EVERY_MS` in
   `app/src/ui/update.ts`, Test in `update.test.ts`, der Satz in `AboutDialog.tsx` „Once a day the app asks GitHub
   whether a newer version exists.“ wird „Every six hours the app asks GitHub whether a newer version exists.“). Am
   Starttag sieht ein Spieler, der morgens schon gefragt hat, das Release sonst erst am nächsten Tag.

## Tests

- `node --test scripts/pin-report.test.mjs`: Tabelle alt gegen neu; ein neuer Ordner `src/TreeData/9_9/` wird genannt und
  gibt den Satz oben; der Hinweis übernommen, gesetzt, entfernt; Länge unter der Grenze; gleiche Eingabe, gleiche Bytes.
  Nur erfundene Zahlen und Pfade.
- Probelauf im Pull Request des Workflows (Ereignis `pull_request`): die Schritte am festgelegten Commit, dann
  `git diff --exit-code` leer (auch für `expected.json`), Bericht im Protokoll. Etwa 15 Minuten.
- Nach dem Merge einmal von Hand: `gh workflow run pin-pob2.yml -f dry_run=true` gegen den Kopf von `planner`; dann einmal
  echt mit `commit` gleich dem Kopf. Der Pull Request muss die CI-Prüfungen zeigen und darf keinen macOS-Job starten;
  danach schließen und den Zweig löschen, wenn er nicht gewollt ist. Das ist zugleich die erste Probe der ganzen Kette.
- Vorhandene Prüfungen, die der Pull Request des Bots durchläuft: `engine` (alle Engine-Tests am neuen Commit),
  `engine-compare` (die neuen erwarteten Zahlen gegen LuaJIT und WebAssembly), `check`, `live` (darin `engine.spec.ts`
  mit dem neuen `expected.json`).

## Was nie automatisch geschieht

- Mergen. Nur ein Mensch merged; nur sein Push startet `best-builds.yml` (ein Push mit `GITHUB_TOKEN` täte das nicht).
- Ein Release oder ein Tag `v*`. Auch der Entwurf aus `release.yml` wird von Hand veröffentlicht.
- Den Hinweis zu den Gems setzen oder entfernen. Der Workflow übernimmt nur, was im Manifest steht, oder was der Leiter
  als `data_note` eingibt.
- Kampagnen-Fakten, Skill-Fakten, der Eintrag in `sources.ts`, Tests mit Werten außer den Dateien in
  `app/engine/reference/`, `api.lua`, `BEST_RULE_VERSION`, README und Planungsdateien.
- Neue oder ersetzte Vergleichs-Builds (Freigabe des Auftraggebers nötig).
- Ein Push nach `dev` oder `planner` des Forks. Nur das Tag `pin-...` kommt dazu.
- Ein Push auf `auto/pob2-pin`, sobald dort ein Commit eines Menschen liegt.

## Der Starttag, Stunde für Stunde

Die Uhrzeit des Starts legt GGG fest. „S“ ist der Start. Der Abgleich läuft um :23 nach 0, 6, 12 und 18 Uhr UTC; der
Leiter startet ihn von Hand, sobald PoB2 sein Update zeigt, statt bis zu sechs Stunden zu warten.

| Zeit | Was geschieht | Wer |
|---|---|---|
| 10. Dezember | `POB2_AUTO_PIN` auf `on`. Kampagnen-Datei für 1.0 aus den Patch Notes so weit wie möglich vorbereitet | Leiter |
| sobald GGG den Export zeigt | Wächter-Issue; App mit 1.0-Baum in `sources.ts` veröffentlicht. Spieler sehen den Baum-Modus | Leiter, von Hand |
| PoB2 bringt den 1.0-Baum | Abgleich (von Hand gestartet oder planmäßig): `dev`, `planner`, PoB2-Tests, `engine-on-head` (bis 40 min) | von selbst |
| danach, etwa 30 min | `pin-pob2.yml`: Manifest, Zahlen, Knotenlisten, Bericht, Tag im Fork, Pull Request, CI gestartet. Ist `engine-on-head` rot, kommt kein Pull Request: dann muss zuerst `api.lua` folgen (Handarbeit, eigener Pull Request) | von selbst |
| danach, etwa 30 min | CI auf dem Pull Request. Erwartet rot: Kampagnen-Test, wenn die Datei fehlt; Tests mit Werten von 0.5.5 | von selbst |
| Prüfung, 1 bis 3 h | Bericht lesen. Gems schon 1.0? Wenn nein: **zuerst** den Workflow mit `data_note` und festem `commit` erneut starten. Danach Kampagnen-Datei und rote Tests auf demselben Zweig; ab diesem Commit fasst der Bot den Zweig nicht mehr an. README und Planungsdateien | Leiter |
| Merge | Push auf `main`. `best-builds.yml` rechnet alle Klassen (bisher 49 min für acht; mehr, falls 1.0 neue Klassen bringt), veröffentlicht und prüft. CI auf `main`, dann `preview.yml`: Vorschau-Pakete | von selbst |
| Merge + 1 h | Vorschau auf dem Telefon (Ablauf mit `E2E_CPUS=2`), dann Tag `v0.1.x` | Leiter |
| Tag + 1 h | `release.yml` macht den Entwurf; der Auftraggeber veröffentlicht. `best-builds.yml` markiert die Stände als Release | Auftraggeber, von selbst |
| bis 24 h danach (6 h mit Schritt 6) | Installierte Apps zeigen „Version 0.1.x is available.“ | von selbst |
| um den 17. Dezember | PoB2 bekommt die 1.0-Gems. Neuer Pull Request; der Leiter entfernt den Hinweis (`data_note` gleich `-`), merged, Release | von selbst, Leiter |

Ohne Modell geht derselbe Ablauf: der Bericht ersetzt die Schritte 3 bis 6 von `M5-ablauf-versionswechsel.md`.

## Risiken

- Die Prüfungen von CI erscheinen nach `workflow_dispatch` vielleicht nicht am Pull Request, oder der Pfadfilter wählt
  zu wenig. Ausweg: Pull Request schließen und wieder öffnen (das startet `pull_request`), ein Commit des Leiters auf dem
  Zweig, oder ein eigenes Token (offene Frage 1).
- Die Vergleichs-Builds sind Builds von 0.5. Kennt PoB2 den Baum 0_5 nach 1.0 nicht mehr, scheitern Manifest und Vergleich
  („attempt to index local 'o'“, „no skill group“). Dann kommt das Issue, kein Pull Request. Neue Vergleichs-Builds
  braucht die Freigabe des Auftraggebers.
- Der Hinweis zu den Gems wird übernommen. Steht keiner im Manifest, zeigt der erste Pull Request mit 1.0-Baum und alten
  Gems Zahlen ohne Warnung, bis der Leiter den Hinweis setzt. Der Bericht sagt das ganz oben, wenn sich die Baum-Ordner
  ändern.
- PoB2 kennt 1.0, `sources.ts` noch nicht (oder umgekehrt). Der Bericht nennt die Baum-Ordner; gemerged wird erst, wenn
  sie zu `sources.ts` passen.
- Am Starttag bewegt sich `dev` oft. Der Pull Request ändert sich, während der Leiter liest. Abhilfe: einen eigenen Commit
  auf den Zweig legen (dann ist er gehalten), oder den Workflow mit festem `commit` starten.
- Jeder neue Kopf startet CI mit allen Paketen (ohne macOS). Der Schalter `POB2_AUTO_PIN` hält das bis zum 10. Dezember aus.
- Der Deploy-Key darf Tags im Fork schreiben. Ein Pull Request aus diesem Repository bekäme Geheimnisse; deshalb steht der
  Schritt mit dem Schlüssel hinter einer Bedingung auf das Ereignis, und der Probelauf pusht nichts.
- Viele Engine-Tests nennen Skills und Werte von 0.5.5. Auf 1.0 werden einige rot. Das ist Arbeit für den Leiter, keine
  Automatik. Die Zweige „reasons with numbers“ und „Check an item“ bringen eigene Tests mit; der Workflow ändert keinen
  davon.
- Die Kette wurde nie geprobt (der Pin steht seit dem 28. November). Der Lauf von Hand nach dem Merge ist deshalb Pflicht,
  vor dem 10. Dezember.

## Zuerst streichen

1. Schritt 6 (Update-Hinweis alle sechs Stunden).
2. Die Zahl der geänderten Knoten je Build im Bericht.
3. Den Schalter `POB2_AUTO_PIN` (dann nur von Hand starten; am Starttag startet der Leiter ohnehin von Hand).
4. Den Auslöser `workflow_run` ganz (dasselbe: nur von Hand).

Nicht streichen: Pull Request statt Merge, Issue bei Fehler, Tag im Fork, Schritt 1 (`expected.json`), Probelauf mit
`git diff --exit-code`, die Sperre bei einem Commit eines Menschen.

## Pin-Wechsel `601768b` auf `0ed218c` (Kopf von `planner` am 9. Dezember): Zahlen der Referenz-Builds

Zwei Referenz-Builds rechnen auf dem Kopf weniger Schaden. Ursache ist PoB2 selbst, nicht unsere Engine: `check.lua`
(nur `HeadlessWrapper.lua`, `loadBuildFromXML` und das Lesen von `mainOutput`, ohne `api.lua`) gibt unter LuaJIT
dieselben Zahlen wie unsere WebAssembly-Engine. Halbiert über die 33 Upstream-Commits zwischen beiden Ständen, je Commit
ein LuaJIT-Lauf von `check.lua`:

| Build | `601768b` | nach #2658 (`a66e794`) | nach #2589 (`80a3603`) = Kopf |
|---|---|---|---|
| mercenary-gemling-2, TotalDPS | 2.343.113,76 | 953.534,99 | 730.178,25 |
| mercenary-gemling-2, AverageDamage | 1.249.660,67 | 508.551,99 | 508.551,99 |
| druid-oracle, TotalDPS | 314.659,80 | 290.240,18 | 290.240,18 |
| mercenary-gemling-1, TotalDPS | 305.662,70 | nicht gemessen | 305.662,70 |

`sample-build-realistic.xml` gibt auf dem Kopf dieselben Zahlen wie `reference/expected.json`. Bei Gemling-2 sind
Verteidigung, Leben, Mana und Attribute auf beiden Ständen gleich, ebenso die Meldungen über fehlende Knoten beim Laden.
#2652 (gleichnamige Basen, `e55add8` zu `875a23c`) bewegt bei Gemling-2 und dem Druiden weder TotalDPS noch
AverageDamage; die Gegenstände der Builds werden also gleich gelesen.

- **#2658 „Update Withered for PoE2 1.0“** (`a66e794`, `src/Modules/CalcPerform.lua`): Withered erhöht nicht mehr den
  erlittenen Chaos-Schaden, sondern den erlittenen Schaden über Zeit (`ChaosDamageTaken` wird `DamageTakenOverTime`), und
  die Stapel in der Konfiguration sind auf 10 begrenzt. Beide Builds haben 10 Withered-Stapel auf dem Gegner
  konfiguriert. Gemessen vor und nach dem Commit: beim Gegner `ChaosDamageTaken` INC 160 (Gemling-2, 16 Prozent je
  Stapel) und 50 (Druide, 5 Prozent) vorher, 0 nachher; dieselben Werte stehen nachher unter `DamageTakenOverTime`.
  Gemling-2 (Ember Fusillade) trifft fast nur mit Chaos: `ChaosHitAverage` 148.749 wird 57.211 (Faktor 2,6), Feuer,
  Kälte und Blitz bleiben. Beim Druiden (Spark) wird der kleine Chaos-Anteil kleiner: `ChaosHitAverage` 3.453 wird 2.302
  (Faktor 1,5), zusammen minus 7,8 Prozent TotalDPS.
- **#2589 „Implement support for PoE2 triggers“** (`80a3603`, `src/Modules/CalcTriggers.lua`): Ember Fusillade hängt bei
  Gemling-2 an Cast on Dodge. Vorher rechnete PoB2 mit der Zaubergeschwindigkeit (1,875 je Sekunde), jetzt mit der Rate
  des Auslösers: 14 Meter Ausweichrolle je Sekunde geteilt durch 9,75 Meter bis 40 Energie, also 1,436 je Sekunde
  (`SkillTriggerRate`, `skillData.triggersAtMaxEnergy`). Der Treffer bleibt gleich, die Rate fällt um den Faktor 1,31.

Beides sind gewollte Änderungen der Spielmechanik in PoB2. Beim Wechsel übernimmt der Pin einfach die neuen Zahlen
(`WRITE_EXPECTED=1 app/engine/compare.sh`); an `app/engine/lua/` und an den Referenz-Builds ist nichts zu ändern.
#2589 rechnet jeden ausgelösten Skill neu; Zahlen solcher Skills in Rangliste, besten Builds und Leitfäden bewegen sich
mit dem Pin.

## Offen

1. Eigenes Token (fein eingeschränkt, nur dieses Repository, Inhalte und Pull Requests) als Geheimnis `PIN_PR_TOKEN`,
   damit der Pull Request CI wie jeder andere startet? Ohne Token bleibt der Weg über `workflow_dispatch`.
2. Ab wann `POB2_AUTO_PIN` an: am 10. Dezember, oder schon nach dem Einfrieren zur Probe?

## Gegenprüfung

Geprüft am 3. Dezember gegen den Code im Zweig. Geändert:

- **`expected.json` ergänzt (neuer Schritt 1).** `app/engine/reference/expected.json` (Zahlen von
  `sample-build-realistic.xml`) liest der Live-Test `e2e/engine.spec.ts` (Zeile 15, 83), aber `compare.sh` schreibt nur
  Dateien unter `reference/*.xml`. Der Pull Request des Bots wäre in Job `live` sicher rot gewesen. Text statt JSON-Umweg,
  damit die Bytes am festgelegten Commit gleich bleiben.
- **Label `pin-hold` ersetzt** durch die Regel „ein Commit eines Menschen auf dem Zweig hält ihn“. Im alten Ablauf legte
  der Leiter Kampagnen-Datei und Testkorrekturen auf denselben Zweig, und ein späterer Lauf hätte sie mit Force
  überschrieben, wenn das Label fehlte. Dazu `--force-with-lease` und die Reihenfolge am Starttag (erst `data_note`, dann
  eigene Commits).
- **macOS:** `build-macos` läuft heute bei jedem Ereignis außer `pull_request`, also auch beim neuen Dispatch. Bedingung auf
  `push` oder Release geändert.
- **Vorbedingung ergänzt:** die Einstellung „Allow GitHub Actions to create and approve pull requests“; ohne sie öffnet
  `GITHUB_TOKEN` keinen Pull Request.
- **Geheimnisse im Probelauf:** Pull Requests aus diesem Repository bekommen Geheimnisse. „Ohne Geheimnisse“ muss eine
  Bedingung im Workflow sein, nicht eine Annahme.
- **`workflow_run`** nur nach Läufen des Abgleichs, die nicht selbst Probeläufe (`pull_request`) waren. Die Sperre über das
  Issue von `engine-on-head` gilt nur für diesen Auslöser.
- **Rules-Dump gestrichen.** Er braucht zwei Checkouts und zwei Engine-Starts. `latestTreeVersion` liest der Bericht
  stattdessen aus den Baum-Ordnern im Manifest; das ist dieselbe Quelle wie `engineKnowsTree`. Wer den Regel-Diff will,
  ruft `app/build.sh rules-dump` von Hand.
- **Richtiggestellt:** `patches` im Manifest ist in `manifest.mjs` fest leer; die eigenen Commits kommen aus `git log`.
  Die Funde der Uniques tragen den Commit schon im Schlüssel (`app-session.ts` Zeile 653); der Prüfauftrag entfällt.
  „Zehn Klassen statt acht“ war geraten. Der Tag im Fork ist für installierte Apps nötig, die ihre Dateien per Commit
  laden; heute ist der Pin ein Commit von `dev`.
- **Offene Fragen gekürzt:** README bleibt beim Leiter (CLAUDE.md verlangt es im selben Pull Request; der Bericht nennt es
  unter „Zu entscheiden“). Dass eine installierte App ein neues Release braucht, ist bestätigt (`manifest.ts` Zeile 1,
  Adresse in `files.ts` Zeile 69).
