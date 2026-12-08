# M5 Starttag: was die App wann kann

Stand: 29. November 2026. Auslöser: eine unabhängige Durchsicht des Plans (Fable-Agent, nur lesend) auf Wunsch des
Auftraggebers. Die Kernbelege sind nachgeprüft. Diese Datei hält fest, was daraus folgt.

## Die Tatsache, die bisher nirgends in einem Satz stand

Am 11. Dezember kann die App für Version 1.0 keinen gerechneten Leitfaden erzeugen. Jede Zahl kommt aus Path of Building 2,
und Path of Building 2 hat Baum und Gems einer neuen Spielversion erst nach deren Start: bei 0.5 kam der Baum am Starttag
(29. Mai 2026), die fehlenden Gems sechs Tage später, die Unikate dreizehn Tage später. Bei 0.4 kam der Baum laut Durchsicht
erst drei Tage nach dem Start. Das Muster „Baum am Starttag“ stützt sich also auf einen einzigen Fall.

Was am 11. Dezember bewiesen sein kann: die Qualität des Leitfadens an der heutigen Spielversion 0.5.5. Was für 1.0 folgt,
hängt an fremden Terminen.

## Zusagen je Ereignis

| Ereignis | erwartet | Was die App dann kann | Was noch nicht |
|---|---|---|---|
| Version 0.1.0 der App | 8. Dezember | Alles für 0.5.5: Baum, Optimise, Leitfaden, bestes Build über Assistent und Knopf | nichts für 1.0 |
| GGGs Baum-Export für 1.0 (Vorschau) | um 8. Dezember, Schätzung aus einem Fall | Den 1.0-Baum ansehen und Punkte planen, ohne Zahlen (Baum-Modus) | Zahlen, Leitfaden |
| Start von 1.0, Export endgültig | 11. Dezember | Dasselbe mit dem endgültigen Baum | Zahlen, Leitfaden |
| PoB2 mit dem 1.0-Baum | 11. bis 14. Dezember | Zahlen auf dem 1.0-Baum. Leitfäden für die bisherigen Klassen, gerechnet mit den Gem-Daten aus 0.5.5 und in jeder Ausgabe so gekennzeichnet | die neuen Klassen und Skills |
| PoB2 mit den 1.0-Gems | um 17. Dezember | Volle Leitfäden und die Rangliste für alle Klassen, auch die neuen | Unikate (die angenommene Ausrüstung nutzt ohnehin keine) |
| Fakten zur Kampagne mit sechs Akten | einige Tage nach dem Start, sobald gespielt | Leitfaden nach Akten für 1.0 | bis dahin Stufen je zehn Level und Aufstiegspunkte ohne Akt-Bezug |
| Hotfix des Baums durch GGG | in den ersten zwei Wochen wahrscheinlich (bei 0.5 nach sechs Tagen) | Neue Veröffentlichung mit dem neuen Stand | |

Jede dieser Zeilen ist eine neue Version der App, die jeder Nutzer von Hand installiert. Nach dem Muster von 0.5 sind es
zwischen dem 11. und dem 24. Dezember vier bis sechs.

## Was vor dem Start gebaut wird

1. **Probe des Versionswechsels mit echter Geschichte.** Den Start von 0.5 nachspielen: Baum-Export vor und nach den
   Vorschau-Ständen, PoB2 beim Stand „Baum ohne Gems“, „mit Gems“, „mit Unikaten“. Messen, wie lange der Ablauf dauert, was in
   `api.lua` und `tree-format.ts` bricht und was die App bei „Baum ohne Gems“ zeigt. Nichts davon kommt ins Repository.
2. **Vorwarnung.** Der Abgleich des Forks (`sync-pob2-fork.yml`) lässt bisher nur PoB2s eigene Tests unter LuaJIT laufen. Er
   bekommt den Schritt, den die Risikotabelle schon behauptet hat: die Engine-Tests und ein neuer Build je Klasse in
   WebAssembly gegen den Kopf von `dev`, mit einem Issue bei Fehler. **Erledigt am 30. November (Pull Request 93):** Job
   `engine-on-head` im Abgleich; Test `app/engine/test/head-smoke.test.mjs` (61 Prüfungen, 111 Sekunden am festgelegten
   Stand, nur Formen, keine Werte); je Klasse `createBuild`, `describe`, `checkpoint`, `nodePower`, `evaluate`, `setTree`
   und der Export, jede Prüfung nach Befehl und Klasse benannt. Beweis: Ein umbenannter PoB2-Aufruf ließ `createBuild`
   für alle acht Klassen scheitern, mit Datei und Zeile im Issue-Text. Der Job läuft auch, wenn PoB2s eigene Tests rot sind.
3. **Baum gegen Baum.** Beim Start der Engine wird die Knotenmenge des Exports mit dem Baum verglichen, mit dem PoB2 rechnet;
   Abweichungen werden angezeigt. PoB2 hat bei 0.5 Fehler des Exports mit eigenen Daten überdeckt, und Hotfixes landen im
   selben Ordner. **Erledigt am 30. November (Pull Request 97):** Befehl `treeNodeIds` (6 ms), Vergleich in
   `app/src/tree/tree-check.ts`. Gemessen am festgelegten Stand: Export 5152 Knoten, davon 4494 mit Werten; PoB2 4914,
   davon 4496 mit Werten. 238 Knoten stehen nur im Export (Platzhalter ohne Namen für Aszendenzen, die es noch nicht
   gibt). Zwei davon füllt PoB2 schon mit Werten; sie zählen nicht, weil der Bildschirm sie nicht zeichnet. So gezählt
   ist die Abweichung heute null. Weicht etwas ab, steht ein Satz im Kopf, im Leitfaden und in den Antworten der
   Werkzeuge, und „About“ nennt die Knoten.
4. **Wächter des Exports.** Er liest den festgelegten Commit mit einem Muster, das jede `commit`-Zeile trifft. Sobald zwei
   Spielversionen in `TREE_SOURCES` stehen, fällt er aus. Er wird auf den ersten Eintrag begrenzt. **Erledigt am
   30. November (Pull Request 93).**
5. **Kennzeichnung.** Leitfaden, Rangliste und Build-Antworten nennen die Spielversion des Baums und die der Gem-Daten,
   solange sie verschieden sind. Dazu kommen die Version der App und eine Prüfsumme der eigenen Lua-Dateien in jede Ausgabe,
   damit zwei Ausgaben mit gleichen Kennungen wirklich gleich gerechnet sind. **Erledigt am 30. November (Pull Request
   96):** Feld `dataNote` im Manifest (gesetzt über `DATA_NOTE`), sichtbar im Kopf, am Anfang des Leitfadens und in den
   Antworten der Werkzeuge; `engineId` und App-Version unter „About“, im Leitfaden und in `get_build`/`get_rules`.
   Dazu aus der Probe: ein Satz statt des Lua-Fehlers, wenn PoB2 nichts rechnet, und ein Satz im Baum-Modus, der Grund,
   Dauer und den Weg zur älteren Version nennt.
6. **Jeder festgelegte PoB2-Commit bekommt ein Tag im Fork**, damit ihn der nächste Abgleich nicht verwaisen lässt.
7. **Ablauf ohne Agenten.** Der Ablauf des Versionswechsels steht als Liste von Befehlen im Repository und ist von Hand
   ausführbar, falls am Starttag das Modell-Budget leer ist.

## Probe mit der Geschichte von 0.5 (30. November)

Nachgespielt mit echten Ständen: letzter Stand 0.4, Export 0.5 mit altem PoB2, PoB2 v0.16.0 (Baum), v0.18.0 (Gems),
v0.20.0 (Unikate). Nichts davon liegt im Repository. Der Ablauf von Hand steht in `M5-ablauf-versionswechsel.md`.

- **Zeitfolge.** Der Baum-Export von 0.5 war drei Tage vor dem Start öffentlich (als „Preview“). PoB2 kannte den Baum am
  Starttag, die fehlenden Gems sechs Tage später. Ein Hotfix des Exports vom 4. Juni fehlte PoB2 eine Woche lang.
- **Neuer Baum, altes PoB2:** Die App geht von selbst in den Baum-Modus (Baum und Punkte, keine Zahlen). Der Satz dazu
  nennt weder Grund noch Dauer noch den Weg zurück zur alten Version mit Zahlen. Er wird verbessert.
- **Neuer Baum in PoB2, Gems alt oder unvollständig: der gefährliche Fall.** Die App zeigt Zahlen, die gut aussehen und
  falsch sind (Raging Spirits 6 statt 4 je Diener, andere Skill-Liste), ohne ein Wort. Folge für Punkt 5: Wir legen den
  Commit selbst fest, also wissen wir beim Festlegen, ob die Daten vollständig sind. Das Manifest bekommt ein Feld für
  einen Hinweis („Skill- und Gem-Daten sind noch die von Version X“); Kopf, Leitfaden, Rangliste und Werkzeuge zeigen ihn.
- **Unsere `api.lua` hängt am Kopf von `dev`.** Sie läuft auf keinem PoB2-Release bis Juli (drei Schnittstellen kamen
  später). Für den Starttag heißt das: Eine Änderung in PoB2 kann `createBuild` und `nodePower` brechen. Punkt 2
  (Engine-Tests gegen den Kopf im Abgleich des Forks) ist damit die wichtigste Vorwarnung.
- **Baum gegen Baum** (Punkt 3) darf nur Knoten mit Werten zählen: 238 Knoten ohne Werte stehen immer nur im Export. So
  gezählt hätte die Prüfung den alten PoB2 (145 Knoten) und den Hotfix (40 Knoten) gemeldet, den Fall der alten Gems nicht.
- **Kampagnen-Fakten.** Für eine neue Baum-Version gibt es keine Datei; der Engine-Test meldet das. Die Datei braucht
  Quellen und Stunden. Sie wird aus den Patchnotes vorbereitet, sobald sie erscheinen.
- **Kleinere Befunde:** Ein Build, den PoB2 nicht rechnen kann, lässt `loadBuild` mit einem Lua-Fehler abbrechen statt mit
  einer lesbaren Meldung (`report.lua`). Tests mit festen Zahlen des Exports 0.5.5 und feste Texte „0.5.5“ in vier
  e2e-Dateien müssen am Starttag angepasst werden. `tree-format.ts`, `dialect.lua` und `prelude.lua` hielten auf allen
  Ständen ohne Änderung.
- **Nicht geprobt:** die langen Engine-Tests und der volle Ablauf des Spielers auf den alten Ständen (Zeitgrenze).

## ExileCon-Keynote zu 1.0 (gelesen am 1. Dezember)

Quelle: Untertitel der Keynote (vom Auftraggeber genannt), Auswertung in eigenen Worten; Namen aus Untertiteln sind unsicher. Was die Keynote für den Planer bedeutet:

- **Termin der Daten.** Die Patch Notes kommen eine Woche vor dem Start, also um den 4. Dezember. Vorher gibt es keine Zahlen zu Baum, Klassen und Uniques. Der Wächter auf den Baum-Export bleibt die erste Quelle; die Patch Notes lese ich an dem Tag gegen diese Liste.
- **Baum.** „Total makeover“ mit Hunderten neuer Werte. Juwelenplätze: statt 18 an den Hauptwegen etwa 60 in den Clustern, dazu neue Verbindungen zwischen Clustern. Der Leser duldet neue Felder schon (Pull Request 51); neu zu prüfen am echten Export: Plätze in Clustern, die Wegsuche über die neuen Verbindungen, und ob die Suche einen Juwelenplatz als wertlosen Knoten behandelt. Juwelen selbst plant der Planer nicht; mit 60 Plätzen wird das die größte Lücke im Schaden eines fertigen Builds (nach dem Start, eigener Plan).
- **Klassen.** Zehn Klassen und 26 Aufstiegsklassen zum Start; neu sind Shadow (Dolche, Fallen, Stealth, Darkness als Ressource) und Duelist (Schwerter; Knight mit Knappe und Bannern). Klassenliste, Schlüssel und die Matrix des Vorab-Rechenlaufs kommen aus den Daten; geprüft am 1. Dezember: im Code der App, in der Engine-Anbindung und in den Workflows steht nirgends eine feste Klassenliste (nur Tests und Beispieltexte nennen Klassen). Stealth, Shades und Darkness rechnet der Planer erst, wenn Path of Building sie rechnet; bis dahin steht ein solcher Skill bei den beiseite gestellten, mit Grund.
- **Uniques.** Rund 70 überarbeitete und über 40 neue Uniques, viele mit eigenem Skill („tun wirklich etwas“). Die Stufe „With unique items“ misst den Schaden des Hauptskills; ein Unique, dessen Wert in einem eigenen Skill liegt, misst sie nicht. Das wird nach dem Start wichtiger: zuerst die Liste solcher Stücke mit Hinweis („gibt den Skill X“), dann die Messung.
- **Support Gems.** Großer Ausgleich, Supports zählen je nach Skill als Angriff oder Zauber, drei Durchdringungen werden eine. Die Wahl der Support Gems misst die Engine, also folgt sie den Daten; die Fakten-Dateien von Hand (Skill-Fakten) sind nach dem Start durchzusehen.
- **Kampagne.** Akt 5 und 6 (24 Gebiete, 18 Bosse) ersetzen den zweiten Durchgang. Stufen je Akt, Quest-Belohnungen und der Beginn des Endgames wurden nicht genannt: die Kampagnen-Fakten für 1.0 schreibe ich von Hand, sobald sie öffentlich sind, frühestens mit den Patch Notes.
- **Mechaniken mit neuer Rechnung.** Corrupted Blood (doppelter Schaden, wird verbraucht), Impale nach Treffern statt Zeit, Decay für Chaos-Schaden über Zeit, Nachladen des Mercenary. Alles Sache von Path of Building; unser Abgleich je festgelegtem Commit zeigt, wann es da ist.

Am Plan ändert sich nichts: Version 0.1 für 0.5.5 am 8. Dezember, der 1.0-Baum ohne Zahlen, sobald er veröffentlicht ist, Zahlen, sobald Path of Building sie hat. Neu ist der Prüftermin 4. Dezember (Patch Notes) und die Reihenfolge nach dem Start: erst Uniques mit eigenem Skill und Juwelen, dann „vom Skill rückwärts“.

Nachtrag aus den neun weiteren Videos des Kanals seit der Keynote (Fragestunde, Vortrag zu Duelist und Shadow, sieben weitere; Auswertungen in eigenen Worten, 1. Dezember):

- **Zahlen bewegen sich spät.** Die meisten Verbesserungen zu 1.0 kommen über Support Gems, die Patch Notes bringen dazu viele Abschwächungen; ein Duelist-Build wird laut den Entwicklern noch vor 1.0 abgeschwächt. Nach dem Start folgen schnelle Patches (1.0.1, 1.0.2). Folge: der Stand der Daten steht in jeder Ausgabe (ist so), und nach jedem festgelegten Commit rechnet der Vorab-Lauf neu.
- **Zustände.** Stealth, Darkness (teilt sich die Leiste mit Rage), Shades, die Haltungen des Duelist und Parry sind Zustände. Ein Build, dessen Zahl an einem Zustand hängt, braucht den Satz, welcher Zustand angenommen ist; das prüfe ich an Path of Buildings Schaltern, sobald die Daten da sind.
- **Aufstieg.** Die dritte Prüfung kommt nicht mit 1.0; neue Klassen starten mit zwei Aufstiegsklassen, weitere folgen (auch versteckte). Die Zahl der Aufstiegspunkte bleibt also, wie sie ist; die Liste kommt aus den Daten.
- **Kampagne.** Sechs Akte; freiwillige Bosse geben dauerhafte Belohnungen und gelten den Entwicklern selbst als Pflicht. Der Leitfaden führt solche Belohnungen schon; für Akt 5 und 6 fehlen die Fakten bis zur Veröffentlichung.
- **Anfangs-Skills.** Shadow beginnt mit Shroud (braucht einen Dolch), Duelist mit Bloody Blade. Für „die ersten Level“ des Leitfadens zu prüfen, wenn die Daten da sind.
- **Tod-Übersicht im Spiel.** Sie zeigt je Schadensart, wie viel abgewehrt wurde. Die Prüfzeile des Leitfadens zu den Widerständen passt dazu; eine Zeile je Schadensart wäre die gleiche Sprache (nach dem Start).
- **Nicht gesagt:** nichts zu einem Planer im Spiel, zu einer Schnittstelle, zum Handel oder dazu, wann der Baum veröffentlicht wird. Ein Entwickler nennt 1.0 „am 11. Dezember“.

## Reihenfolge der Veröffentlichungen

- **Einfrieren am 6. Dezember abends.** Danach nur noch Fehler. Beim Einfrieren `BEST_RULE_VERSION` einmal erhöhen: Der Schlüssel der vorab gerechneten Builds kennt den Code der App nicht, und nur so rechnet der Workflow alle Klassen mit genau dem Stand neu, den die Version 0.1.0 ausliefert.
- **Freigabekandidat am 6. und 7. Dezember** auf Windows und auf dem Telefon des Auftraggebers.
- **Version 0.1.0 am 8. Dezember für 0.5.5**, mit echtem Tag, endgültigem Android-Schlüssel und Freischalten durch den
  Auftraggeber. Vor dem Veröffentlichen wird der Auftraggeber gefragt.
- **Der Starttag ist nur noch eine Daten-Veröffentlichung** (0.1.1 und folgende). Der Update-Hinweis ist dann schon einmal
  echt gelaufen, und am Starttag fällt nur eine Unbekannte an statt zwei.

## Aufgaben des Auftraggebers, mit Datum

| bis | Aufgabe | Wozu |
|---|---|---|
| 2. Dezember | Windows-Installer starten, Server unter „About“ einschalten, Claude Desktop den Satz stellen, einmal mit verkleinertem Planer-Fenster | Die wörtliche Abnahme lief bisher nur im Container mit Claude Code |
| 3. Dezember | Akt 1 auf 0.5.5 mit einem erzeugten Leitfaden spielen und jede Stelle notieren, die falsch, unklar oder nicht befolgbar ist | Der einzige Test, der „macht einem Gelegenheitsspieler Spaß“ misst |
| 3. Dezember | Zwei Guides auf Mobalytics als Vergleich nennen | Die Seite verweigert automatisches Lesen; den Maßstab kennt nur er |
| 4. Dezember | Der Ablauf auf dem Telefon mit der dann aktuellen Vorschau (neuer Build, Stufe wechseln, Optimise, Leitfaden), Zeiten notieren | Sechs Zellen der Tabelle „Measured“ sind für das Telefon leer |
| 5. Dezember | Endgültigen Android-Schlüssel festlegen und verwahren | Ein Wechsel nach 0.1 erzwingt bei jedem Nutzer die Neuinstallation und löscht seine Build-Liste |
| 6. und 7. Dezember | Freigabekandidat auf Windows und Telefon | |
| 8. Dezember | Veröffentlichung 0.1.0 freischalten | |
| 11. Dezember ab 08:00 MEZ | `scripts/datamine/poe2-datamine.ps1` auf dem Laptop laufen lassen, sobald 1.0 heruntergeladen ist, und `summary.txt` schicken | Akt-Stufen, Prüfungen der Aufstiegsklassen und Sockel der Support Gems für die Fakten-Datei von 1.0 |

## Modell-Budget

Das Wochenkontingent ist knapp. Die am wenigsten planbare Arbeit liegt zwischen dem 8. und dem 17. Dezember. Deshalb: ab
dem 7. Dezember keine neuen Funktionen, höchstens ein Agent zur selben Zeit, und der Ablauf des Versionswechsels ist von
Hand ausführbar (Punkt 7 oben).

## Hinter den Start gelegt

Was von Hand für 0.5.5 gepflegt wird, ist am 11. Dezember überholt; was zur Laufzeit aus PoB2 kommt, bleibt. Deshalb nach
dem Start: der Weg zur Ausrüstung mit der Faktendatei zu den Crafting-Währungen und dem Link zu Craft of Exile, „What changes
here“ je Stufe, der Test der `.build`-Datei im Spiel (der Knopf bleibt mit Hinweis), die Kurzform der Skill-Regeln, die zweite
Runde in `checkpoint`, ein nachladbares Verzeichnis der Datenstände, macOS.

## 1.0: sechs Akte, keine Interludes (Stand 7. Dezember)

Vorab bekannt (poe2db, Übersetzung der chinesischen Patchnotizen von Tencent; GGGs eigene Notizen fehlen noch): Akte 5 und 6 kommen hinzu, die drei Interludes fallen weg, ihre dauerhaften Belohnungen (Spirit, Leben, Punkte des zweiten Waffensets) wandern in andere Quests, wohin ist offen. Durchsicht des Codes (Agent, nur gelesen):

- Folgt von selbst: die Stufen „End of Act N“ (`actEnds` läuft über `acts.act1`, `acts.act2` … bis eine Angabe fehlt), Abzug der Widerstände je Akt (Bezeichnung „Act N“ aus PoB2), Quest-Belohnungen und `questsUpTo` (aus PoB2, nach Gebietslevel), die Punkte des Waffensets je Level (Summe über PoB2s Quests).
- Muss angepasst werden: `ASCENDANCY_STEP_LEVELS` in `app/src/guide/checkpoints.ts` (Ende von Akt 3, Level 65, Level 75: Aufbau von 0.5), `SUPPORT_SOCKET_STEPS` in `api.lua` (ändert die Regel-Kennung), die Datei der Skill-Fakten für die neue Baumversion, `sources.ts` und `LEGACY_BUILD_VERSION`.
- Tests mit neuen Erwartungen: `session.test.ts` (echte Datei `0_5`, bleibt), `onebuild.spec.ts` (Fall „act3“, live), `checkpoints.test.ts` (Aufstiegsstufen), `mcp.spec.ts` (letzte Stufe Level 60).
- Die Datei der Kampagnen-Fakten für 1.0 braucht: `acts.act1` bis `acts.act6` (erstes und letztes Gebietslevel; am wichtigsten), `acts.order` (sechs Akte), `endgame.waystonetier` (sonst fehlt „Start of maps“), `ascendancy.sekhemasentrance` (ohne sie sind alle Aufstiegspunkte 0), `ascendancy.first`, `ascendancy.structure`. Unter `unconfirmed`: woher die Aufstiegspunkte 3 bis 8 kommen, solange die Quellen es nicht sagen.

## Data Mining am Starttag (entschieden 8. Dezember)

Der Auftraggeber hat die Regel „kein Data Mining“ aufgehoben. Ablauf:

1. 11. Dezember ab 08:00 MEZ (Realms aus, 1.0 lädt herunter): Auf dem Laptop `powershell -ExecutionPolicy Bypass -File scripts\datamine\poe2-datamine.ps1` starten. Das Skript findet eine Steam- oder Epic-Installation selbst; eine Installation ohne Steam (`Content.ggpk`) liest das Werkzeug nicht, dann `-Patch <Version>` (lädt nur die nötigen Bündel vom Patch-Server von GGG).
2. Es läuft mit Bun (`bunx --bun`, auf Wunsch des Auftraggebers), sonst mit Node.js 22, und nutzt `pathofexile-dat` (SnosMe/poe-dat-viewer) mit dem Schema von poe-tool-dev/dat-schema. Am Starttag kann das Schema hinter dem Spiel liegen: Dann bricht das Werkzeug ab oder liest Spalten falsch, und es hilft nur Warten auf ein neues Schema.
3. Ausgabe unter `%USERPROFILE%\poe2-datamine\<Datum>`: die Tabellen als JSON, `manifest.json` (Werkzeug-Version, SHA-256) und `summary.txt` (Stufen je Akt, Gebiete mit Prüfungen, Sockel nach Gem-Stufe). Nur `summary.txt` kommt zu mir, in den Scratchpad, nie ins Repository.
4. Daraus schreibe ich die Fakten-Datei von 1.0 von Hand, Quelle „game files <Version>“, und die Änderungen aus dem Abschnitt „1.0: sechs Akte“ oben. Was die Tabellen nicht sicher sagen, kommt unter `unconfirmed`.

Probelauf am 8. Dezember auf 0.5.5 per SSH auf dem Laptop (Steam auf `D:\SteamLibrary`, Bun 1.4.5 als Ordner unter `C:\poe2-datamine`, 3 Sekunden): Die Stufen der Gruppen G1 bis G3 und die Höchststufe von G4 stimmen mit `0.5.5.json` überein, die Interludes (P1 bis P3) liegen bei 54 bis 56. Gefunden und behoben dabei drei Fehler von Windows PowerShell 5.1 (`$PSScriptRoot` in Vorgaben leer, JSON-Liste wird zu `{value, Count}` und das Werkzeug exportiert still nichts, Liste als ein Objekt in der Pipeline). Die Spalte `Act` taugt nicht zum Gruppieren (Test- und Endspiel-Gebiete in Akt 1), die Kennung der Gebiete schon.

Ausgelesen werden zuerst nur `WorldAreas`, `Acts` und `GrantedSkillSocketNumbers` (`scripts/datamine/tables.json`). Mehr nur bei Bedarf, Spalten nach dem Schema.

### Daten für PoB2 selbst erzeugen (8. Dezember)

Frage des Auftraggebers: Lassen sich Skills, Gems, Uniques und der Baum der Aufstiegsklassen auslesen, um im Fork einen Pull Request vorzubereiten? PoB2 erzeugt `src/Data/**` mit eigenen Export-Skripten (`src/Export/Scripts`, sonst eine Windows-Oberfläche „Dat View“), die rohe `.datc64`-, `.csd`-, `.ot`- und `.it`-Dateien lesen. Der Weg:

1. `node scripts/datamine/pob-file-lists.mjs <PoB2-Klon> <Ordner>` schreibt `pob-files.txt` und `pob-regex.txt` aus `GGPKClass:GetNeededFiles` des Klons (am Starttag: Kopf von `dev`).
2. Auf dem Laptop `poe2-datamine.ps1 -PobLists <Ordner>` (mit `-PobOnly` ohne `pathofexile-dat`): lädt zao/ooz v0.2.4 (SHA-256 geprüft) und entpackt nach `<Ausgabe>\pob-raw`. Probe auf 0.5: 3.656 Dateien, 155 MB, rund 80 Sekunden.
3. Die Dateien per `ssh … tar` in den Scratchpad, dann `WORK=<Scratchpad-Ordner> scripts/datamine/pob-export/run.sh <PoB2-Klon> <pob-raw>`: die Export-Skripte unverändert unter LuaJIT im Test-Image von PoB2, rund 20 Sekunden.
4. Diff prüfen, Branch `datamine/<Version>` im Fork, Pull Request gegen `planner`. In die App (Pin) erst nach Freigabe des Auftraggebers.

Probe am 8. Dezember (Dateien von 0.5 vom Laptop, Klon am gepinnten Stand `601768bd1`): 21 von 24 Skripten laufen, 667 geschriebene Dateien, davon 662 bis aufs Byte gleich. Fünf unterscheiden sich nur durch einen neueren Patch (sechs neue Verstecke in `WorldAreas.lua`, ein Text, ein Skill eines Monsters). Zweimal wiederholt und in anderer Reihenfolge der Skripte: gleicher Diff.

Was nicht geht oder Handarbeit bleibt:

- `passivetree` und `assets` laufen seit dem 8. Dezember auch (siehe unten); nur die PNG-Bilder der Bahnlinien macht PoB2 mit GIMP und NVIDIAs Werkzeugen unter Windows, sie bleiben wie committet.
- Neue Uniques: PoB2 pflegt ihre Mod-Listen von Hand (`src/Export/Uniques/*.lua`), das Skript `uModsToText` macht nur Text daraus. Eigene Lösung siehe unten.
- Neue Gems: Die Skill-Dateien entstehen aus Vorlagen (`src/Export/Skills/*.txt`); ein neuer Gem braucht dort einen Eintrag. Eigene Lösung siehe unten.
- Risiko wie beim Schema von `pathofexile-dat`: Ändert 1.0 den Aufbau einer Tabelle, muss `src/Export/spec.lua` nachziehen, sonst liest der Exporter Spalten falsch.

### Baum samt Aufstiegsklassen aus eigenen Spieldaten (8. Dezember)

`passivetree` und `assets` laden Sprite-Bilder über SimpleGraphic (DDS lesen, zu Blättern stapeln, als `.dds.zst` speichern). Ohne Oberfläche ersetzt `scripts/datamine/pob-export/texture.lua` diese Textur-Klasse von außen (DDS-Kopf wie gli, Formatnamen wie SimpleGraphic, Speichern mit `ZSTD_compress` Stufe 3). Zwei Fallen, beide gemessen:

- zstd muss 1.5.7 sein wie in SimpleGraphic; 1.5.5 und 1.5.6 geben andere `.zst`-Bytes. `run.sh` baut 1.5.7 einmal aus dem GitHub-Release (SHA-256 geprüft, `ZSTD_DIR` hält den Bau).
- Die musl-Bibliothek im Test-Image von PoB2 rundet `sin`, `cos` und `atan2` manchmal in der letzten Stelle anders; eine Gruppe einer Aufstiegsklasse bekam dadurch ein anderes `y` in `tree.lua`. `mathfix.lua` rechnet die drei korrekt gerundet.

`pob-file-lists.mjs` nimmt jetzt `art/uiimages1.txt` und zehn Muster für die Baumdatei (`.psg`) und die Bild-Ordner auf, so dass ein Durchgang auf dem Laptop alles holt. Fehlt ein Bild (neuer Ordner in 1.0), endet der Lauf mit einem Fehler, und `<work>/asked.txt` nennt die Dateien für einen zweiten Durchgang.

Probe nur mit Dateien vom Laptop (0.5.5, gepinnter Stand `601768bd1`): ein Durchgang mit `-PobLists -PobOnly`, 15.316 Dateien, 1,2 GB, rund 4 Minuten Auspacken und 4 Minuten Kopieren. `tree.lua`, `tree.json`, alle 29 Bildblätter des Baums, `Assets.lua`, `SkillAssets.lua` und dessen 6 Blätter bis aufs Byte gleich; „Run All“ schreibt 718 Dateien mit denselben fünf Abweichungen durch den neueren Patch. Das ganze Ordner-Muster für die UI-Bilder hätte 32.431 Dateien und 5,7 GB geholt.

Ein erster Lauf des Agenten mit Dateien vom Patch-Server (gleiche Version, Tabellen bytegleich) ist verworfen: Auf Wunsch des Auftraggebers kommen Spieldateien nur vom Laptop, weil genau das am Starttag um 08:00 vorliegt.

### Neue Uniques aus eigenen Spieldaten (8. Dezember)

Die Spieldateien halten Name (`UniqueStashLayout` mit `Words`), Itemklasse und den Text, die Spannen und die Stufe jedes Mods, aber keine Verbindung von Unique zu Mods: Die steht auf GGGs Servern. Die Basis steht nur für ältere Rüstungen und Waffen indirekt da (über die Grafik-Kennung). Darum zwei Schritte:

1. Bericht aus den Dateien: `scripts/datamine/uniques/dump.lua` schreibt die nötigen Tabellen als JSON-Zeilen (`EXTRA=scripts/datamine/uniques OUT=<Scratchpad> run.sh <Klon> <Rohdateien> /extra/dump.lua`), `report.mjs --old <PoB2 der letzten Version> --dump <Ordner> --mods <neue ModItemExclusive.lua>` listet neue Namen, neue Mods und bekannte Uniques mit geändertem Mod-Text und schreibt Entwürfe. Die neue `ModItemExclusive.lua` machen PoB2s Skripte `statdesc mods` auf einer Kopie des Klons.
2. Itemtext aus dem Spiel: Der Auftraggeber kopiert jedes neue Unique einmal mit Strg+Alt+C (zeigt die Spanne jedes Mods), `from-copy.mjs` macht daraus fertige Einträge für `src/Export/Uniques/*.lua`. Von Hand bleiben `Variant`, `League` und `Source`.

Gemessen als echter Versionswechsel (alt: PoB2 v0.15.0 mit den Daten von 0.4, Eingabe: Dateien von 0.5, Wahrheit: gepinnter Stand `601768bd1`; `measure.mjs`, nennt keine Namen):

- Namen: 433 von 433 gefunden, alle 56 neuen von 0.5 (64 neue Namen in den Dateien, 8 davon hat PoB2 nie aufgenommen).
- Basis aus der Grafik-Kennung: 262 von 274 Vermutungen richtig, aber nur 7 Vermutungen für die 56 neuen (neue Basen des Endgames); Ringe, Amulette und Gürtel bekommen keine.
- Zuordnung der Mods ohne Kopie geht nicht: Die 648 neuen Mod-Kennungen halten 192 der 285 Mods der neuen Uniques, benachbarte Zeilen mischen Items.
- Geänderte bekannte Uniques: Der Bericht findet 12 von 26 Änderungen (12 von 14 Treffern richtig); die anderen bekamen neue Kennungen bei gleichem Text und zeigen sich nur in einer Kopie.
- Vom Itemtext zum Eintrag: mit Strg+Alt+C Text und Spannen bei 56 von 56 neuen Uniques und 273 von 273 Mods richtig (die Kennung bei 250; die übrigen haben unter anderer Kennung gleichen Text und gleiche Spanne, PoB2 rechnet gleich). Mit Strg+C allein nur 28 von 56. Gewährte Skills 42 von 42.
- Durch PoB2s eigenes `uModsToText`: zwei von drei Einträgen gleich bis auf die Zeile `League`, der dritte hatte die eingebaute Mod doppelt, weil dem Test-Text die Marke „(implicit)“ fehlte, die eine echte Kopie trägt.

Grenze: Der Itemtext der Messung ist aus PoB2s Daten erzeugt; eine echte Kopie aus PoE2 mit Strg+Alt+C ist noch nicht gesehen. Erster Schritt am Starttag: ein bekanntes Unique kopieren und mit `from-copy.mjs` prüfen.

### Unique-Mods ohne Kopie: Mod-Kennungen und poe2db (8. Dezember)

Frage: Geht es ohne, dass der Auftraggeber jedes neue Unique kopiert? Zwei Quellen, gleicher Aufbau der Messung wie oben (alt: PoB2 v0.15.0, Dateien von 0.5 vom Laptop, Wahrheit: `601768bd1`).

**A, Raten aus den Mod-Kennungen** (`guess.mjs`, Abschnitt H in `measure.mjs`, Entwürfe in `report.mjs`). „Sicher“ heißt nur noch: Kennung, Typ oder Familie eines Mods enthalten den ganzen Namen genau eines neuen Uniques, zusammengeschrieben (mit und ohne Genitiv-s). Einzelne Wörter eines Namens taugen nicht (gewöhnliche englische Wörter aus Namen stehen in Dutzenden Kennungen, eines ist sogar der Name einer Mod-Familie); Kennungen einer anderen Form des Items (Runenschmiede-Implizite, mutierte Fassung, Handwickel) lässt es weg, weil PoB2s Eintrag sie nicht führt. Ergebnis: 20 von 20 sicheren Zuordnungen richtig, aber nur bei 4 der 56 neuen Uniques und meist Varianten-Mods; von den 273 Mods der aktuellen Varianten trifft es 7. Die Zuordnung nach benachbarten Zeilen der Mods-Tabelle ist 0 von 13 richtig (benachbarte Zeilen mischen Items) und steht nur noch als Gegenbeleg im Code. Ein Lauf auf 0.5 setzt außerdem 95 sichere Mods an Namen, die PoB2 nie aufnahm (meist Zufalls-Mods eines Items, das Mods anderer Uniques würfelt); die sind nicht prüfbar. Schluss: Aus den Dateien allein kommt kein brauchbarer Eintrag; die sicheren Kennungen stehen im Entwurf als Kommentar außerhalb des Blocks.

**B, poe2db.tw** (Entscheidung des Auftraggebers vom 8. Dezember, mit Nennung; `poe2db-fetch.mjs`, `poe2db.mjs`, `measure-poe2db.mjs`). Die Seite `/us/Unique_item` hält alle Uniques mit Mods und Spannen auf einer Seite; eine Anfrage reicht. Der Leser hält sich an robots.txt (nur `/*/marked` und `/*/markdown_history` gesperrt), schickt den User-Agent des Projekts ohne Kontaktdaten, höchstens eine Anfrage alle 2 Sekunden (auch über Läufe hinweg), legt jede Seite in einen Cache und fragt sie nie zweimal, und hört bei 403, 429, 5xx, Netzfehler oder einer Cloudflare- oder Bot-Abfrage sofort auf (Datei `STOPPED`, kein neuer Versuch). Gestellt: 8 Anfragen (robots.txt, Übersicht, vier Detailseiten zum Ansehen, Startseite, Seite der 1.0-Uniques), kein Abbruch. Aus der Übersicht macht `poe2db.mjs entries` Einträge mit demselben Abgleich wie `from-copy.mjs` (die Spanne „(a—b)“ wird wie eine Strg+Alt+C-Kopie gelesen).

- poe2db zeigt Version 0.5: 432 eigene Einträge, 410 davon kennt PoB2; 412 der 435 PoB2-Einträge stehen dort (die übrigen sind in 1.0 geändert und stehen in der Ankündigungs-Form).
- Gegen die Wahrheit, alle 410: Mod-Texte samt Spannen gleich bei 378 (92,2 %), Mods 1813 von 1847 (98,2 %) richtig, 16 zu viel; gleiche Kennungen bei 181 (gleicher Text unter anderer Kennung, PoB2 rechnet gleich). Gewährte Skills 37 von 37.
- Die 56 neuen von 0.5: 49 (87,5 %) gleich, Mods 266 von 273 richtig, Skills 16 von 16.
- Was fehlt oder abweicht: poe2db zeigt je Item eine Variante, PoB2 nimmt die letzte (vor allem Juwelen und Items mit wählbaren Varianten; 5 Items gleichen statt dessen einer älteren Variante); Platzhalter in eckigen Klammern für Zufallsteile; manche versteckte Zeile, die PoB2 führt, fehlt; 34 Items tragen 48 interne Zeilen, die das Spiel nicht zeigt (Stat-Kennung mit Wert in eckigen Klammern); einige Texte weichen vom Spiel ab (Mehrzahl statt Einzahl, eine Zahl statt „an“). Spannen stehen bei jedem Mod mit Spanne; Implizite stehen als eigene Zeilen, die Zeile `Implicits:` stimmt aber nur bei 2 von 12 Einträgen, weil PoB2 dort teils die Implizite der Basis oder die eigene eines Zepters anders führt.
- Bei der Arbeit gefunden und behoben: `parseBases` las `\n` in Lua-Zeichenketten nicht als Zeilenumbruch, darum blieben mehrzeilige Basis-Implizite (Gürtel) als Mod stehen; eine Implizite, die nur im Text der Basis gleicht, aber andere Spannen hat, ist jetzt ein Mod; ein von der Basis gewährter Skill (Zauberstäbe, Zepter) und ein Skill, den eine Textzeile schon auslöst, zählen nicht doppelt. `from-copy.mjs` gibt auf der Probe dieselben Einträge wie vorher.

**Starttag-Urteil zu poe2db.** Vor dem Start stehen dort nur die von GGG angekündigten 1.0-Uniques (Seite der 1.0-Uniques, 17 Stück, in der Übersicht als eigene Form mit GGGs Bildern), fast alle mit einem Wert statt einer Spanne, also abgeschrieben aus gezeigten Items. Die Einträge mit Spannen zeigen Spuren einer Datenquelle mit Mod-Kennungen (Familie, Stat-Kennungen und interne Zeilen je Mod auf der Detailseite), nicht einer abgetippten Kopie. Ob poe2db diese Verbindung schon vor dem ersten Fund hat oder erst durch gefundene Items, lässt sich von außen nicht klären: Die Versionsgeschichte einer Detailseite nennt nur Patch-Notizen („New Unique item“), kein Funddatum. Was sicher ist: Drei Tage vor 1.0 hat poe2db für neue 1.0-Uniques keine Spannen. Am Starttag also erst die Übersicht neu holen (eine Anfrage, nach Leeren des Cache-Eintrags) und mit `poe2db.mjs entries --only-new` prüfen, welche neuen Uniques schon Spannen haben; für die übrigen bleibt die Kopie mit Strg+Alt+C. Ein Eintrag aus poe2db wird wie jeder andere vor einem Pull Request im Fork gegen eine Kopie oder den Spieltext geprüft, weil poe2db eine andere Variante zeigen kann.

### Neue Gems aus eigenen Spieldaten (8. Dezember)

PoB2 macht die Skill-Daten (`src/Data/Skills/*.lua`, `Gems.lua`) mit seinem Skript `skills` aus Vorlagen in `src/Export/Skills/*.txt`; ein Gem ohne Eintrag dort fehlt in den Daten. `scripts/datamine/pob-export/gem-templates.lua` schreibt für jeden Gem der Tabellen ohne Eintrag einen: `#skill`, ein `#set` je sichtbarem Wertesatz, `#flags` aus den Skill-Typen, `#mods`, `#skillEnd`, `#from tree` für Skills aus Knoten, eingefügt in die Datei und an die Stelle, an der PoB2s Wartende ihn hinschreiben würden. Lauf: `POBX_GEMS_MODE=write run.sh <Klon> <Rohdateien> /harness/gem-templates.lua skills` (ohne `POBX_GEMS_MODE` nur Bericht). Gems, die die Tabellen als unbenutzt oder nicht veröffentlicht zeigen, überspringt es und nennt sie.

Probe (`gem-rehearse.mjs`, Dateien von 0.5 vom Laptop, Klon am gepinnten Stand `601768bd1`): 30 Gems aus den Vorlagen nehmen, neu schreiben lassen, `skills` laufen lassen und mit den committeten Daten vergleichen. Von mir selbst wiederholt mit gleichem Ergebnis: 17 von 38 Einträgen geben bis aufs Byte gleiche Daten, 2 weitere nur mit anderer Reihenfolge der Flags; `Gems.lua` gleich, kein Eintrag außerhalb der Stichprobe verändert. Über alle Gems: Supports ohne Handarbeit 158 von 173 gleich, aktive Skills 158 von 257. Die Flags stimmen ganz bei 53 %, die Haupt-Flags (attack, spell, melee, projectile, minion, totem) bei 82 %. Im Lauf des Agenten auf den Dateien von 0.5 meldete es 64 neue Gems; alle laden und rechnen in einem Build (`gem-calc-check.sh`), 32 mit einer Zahl über 0.

Was Handarbeit bleibt: `statMap`-Blöcke in Lua, `#baseMod`, `#minionList`, `#from item` (nur als Hinweis gemeldet), Flags für Fläche und Dauer bei manchen Skills.

Zweite Runde (8. Dezember, Agent mit Opus): Der Generator lernt jetzt aus den Einträgen, die der Klon zu dem Zeitpunkt hält (nie aus dem Eintrag, den er schreibt). Gemessen mit drei Läufen der Probe: der bisherigen Stichprobe (zum Abstimmen), einer zweiten mit `--seed=heldout` (zur Gegenprobe) und `--folds=5` (jeder Gem einmal, die anderen vier Fünftel bleiben als Lernstoff; 1.109 Einträge). Jeder Teil lässt sich mit `POBX_GEMS_OFF` abschalten und wurde einzeln gemessen.

| Teil | Fünf Runden (bis aufs Byte gleich) | Abstimmung | Gegenprobe |
|---|---|---|---|
| vorher | aktiv 146 (+14 Reihenfolge), Support 304 | 17 von 38 (+2) | 8 von 36 (+1) |
| `statMap`-Blöcke übernehmen | Support 304 → 380 | Support 6 → 7 | aktiv 4 → 5 |
| Flags `area` und `projectile` per Entscheidungsbaum | aktiv 146 → 153; Flags je Satz 55 → 58 %, Haupt-Flags 81 → 83 % | aktiv 11 → 13 | Haupt-Flags 84 → 88 %, gleich viele Einträge |
| `#from item` nach Gruppe | aktiv 146 → 153 (34 richtig, 4 falsch gesetzt) | aktiv 11 → 12 | 1 falsch gesetzt |
| Datei nach PoB2s Farbreihenfolge | Klasse „file“ 146 → 15, gleiche Daten unverändert | unverändert | unverändert |
| alles | 541 von 1.109 (vorher 450), +19 Reihenfolge | 21 von 38 (+3) | 9 von 36 (+1) |

Was übernommen wird: Ein `statMap`-Block eines Stats wird übernommen, wenn alle gehaltenen Einträge mit Block für diesen Stat denselben schreiben (Namen und Kennungen des eigenen Gems als Platzhalter, so passen die Stufen I, II, III einer Familie zueinander) und mindestens die Hälfte der Einträge mit diesem Stat einen haben; ein Block mit `effectType` „Aura“ oder „Curse“ nur in einen Skill dieser Art. In fünf Runden 150 Blöcke wie von Hand, 7 mit anderem Text (ein Wert, der zwischen zwei Skills einer Familie abweicht), 12 dort, wo der Eintrag von Hand keinen Block hat (meist ein Geschwister-Eintrag, der ihn hat); 431 Blöcke von Hand haben kein Gegenstück und bleiben Handarbeit. Die Bäume (Tiefe 3, Entropie, die Regel-Flags als Merkmal) helfen nur bei `area` und `projectile`; für alle Flags verloren sie gegen die Regeln. Die Reihenfolge der Flags aus den gehaltenen Zeilen zu lernen verlor in fünf Runden (146 → 141 gleich), weil die Zeilen von Hand sich widersprechen; verworfen. Über alle fünf Runden wurden 98 Einträge neu gleich und 7 vorher gleiche ungleich (6 durch einen übernommenen Block, den der Eintrag von Hand nicht hat, 1 durch `#from item`). Die 64 neuen Gems aus den Dateien von 0.5 laden und rechnen weiter alle (`gem-calc-check.sh`, gleiche Zahlen wie vorher).

Was Handarbeit bleibt und warum: `#minionList` (die Namen sind PoB2s eigene, keine Tabelle verbindet einen Skill mit seinem Monster; `MinionType` nennt nur Grenzwerte), der Anzeigename im `#skill` (nur 4 von 9 vergleichbaren Einträgen haben einen, kein Muster), `#baseMod` und Lua außerhalb von `statMap` (Rechenlogik), `statMap`-Blöcke ohne Gegenstück, `#from item` in der Datei „other“ (dort sind die gehaltenen Einträge geteilt; die Tabelle `Mods` verweist auf keinen der Skills), die Flags `duration` und `channelRelease` (weder Regel noch Baum treffen die Einträge von Hand verlässlich). Ein erzeugter Eintrag ist ein Anfang für den Pull Request im Fork, kein fertiger; die Zahlen eines neuen Skills ohne Handarbeit können fehlen oder falsch sein, darum gehen sie erst mit Freigabe des Auftraggebers in die App.

## Fakten-Dateien 1.0 als Entwurf (8. Dezember)

`app/src/rules/campaign/1.0.0.json` und `app/src/rules/skill-facts/1.0.0.json` (Baumversion `1_0`) liegen bereit, damit der erste PoB2-Stand mit `1_0` nicht am Engine-Test scheitert. Solange PoB2 `0_5` meldet, ändern sie nichts. Quelle sind GGGs Patch Notes 1.0.0 (https://pathofexile2.com/community/post/683, 8. Dezember; die Seite baut sich erst im Browser auf). Bestätigt und deshalb unter `facts`: sechs Akte, keine Interludes, Akt 5 und 6 mit zusammen 24 Gebieten, und ein Uncut Spirit Gem beim ersten Sieg über Rattlecage in der Trial of the Sekhemas. poe2db wurde nicht abgefragt. Alles andere, was der Code liest, steht unter `unconfirmed`, und zwar unter der Kennung, die es als Fakt tragen wird. Die Patch Notes nennen keine Gebietslevel und keine Aufstiegspunkte. Sie sagen nur, dass die Erfahrung in der Kampagne angepasst wurde.

Skill-Fakten: Rapid Shot fällt weg, weil die Armbrust laut Patch Notes nicht mehr überhitzt. Hexblast ist neu formuliert: Der Fluch muss nicht mehr halb abgelaufen sein, bis dahin macht der Skill aber 65 % weniger Schaden auf halber Fläche. Die übrigen Fakten sind aus 0.5.5 übernommen, und jede Quelle sagt, was die Patch Notes am Skill ändern und was nicht. Offen: Die Patch Notes sprechen bei Walking Calamity von Glory, der Satz von 0.5.5 von Rage. Das ist am Spiel zu prüfen.

### Was das Data Mining am 11. Dezember füllt

Befehl auf dem Laptop, sobald 1.0 heruntergeladen ist (Steam-Installation, Bun liegt in `C:\poe2-datamine`):

```
powershell -ExecutionPolicy Bypass -File scripts\datamine\poe2-datamine.ps1
```

Die Zeilen unten heißen wie im aktuellen Skript (Gruppen nach Präfix der Kennung); die Probe vom 8. Dezember lief noch mit dem älteren Format nach der Spalte `Act`. Danach `summary.txt` aus `%USERPROFILE%\poe2-datamine\<Datum>` per `scp` in den Scratchpad holen, nie ins Repository.

| Kennung in `1.0.0.json` | Feld | Zeile in `summary.txt` (Tabelle) |
|---|---|---|
| `acts.act1` bis `acts.act6` | `firstAreaLevel`, `lastAreaLevel` | „Area levels per campaign group“ (`WorldAreas`, nach Präfix der Kennung `G1_` …). Welches Präfix Akt 5 und 6 tragen, zeigt die Zeile „Acts table“ (`Acts`). Bei 0.5.5 stimmten die Höchststufen aller Gruppen, die Mindeststufe aber nur bei G1 bis G3. |
| `acts.order` | `acts` | „Acts table“, nur zur Gegenprobe; der Fakt steht schon. Ungeprüft: Die Ausgabe der Probe vom 8. Dezember hatte diese Zeile noch nicht (älteres Format). |
| `ascendancy.sekhemasentrance` | `act`, `areaLevel` | „Areas whose id or name speaks of a trial“ (`WorldAreas`): Level aus der Zeile, Akt über das Präfix der Kennung, nicht über die Spalte `Act`. `keyDropLevel` liefern die drei Tabellen nicht. Probe 0.5.5: `G2_13`, Akt 2, Level 22, gleich `0.5.5.json`. |
| `supportsockets.start` | `sockets` | „Support sockets by gem level“ (`GrantedSkillSocketNumbers`), Wert auf Gem-Stufe 1. Probe 0.5.5: 2, gleich `0.5.5.json`. |
| `endgame.waystonetier`, `ascendancy.first`, `ascendancy.structure`, `supportsockets.lesser`/`greater`/`perfect`, `gems.*` | — | Nicht in `tables.json`. Bleiben offen, bis eine Quelle es sagt, oder die Tabelle kommt in `tables.json` dazu (vermutlich `BaseItemTypes` für Waystones und Jeweller's Orbs, ungeprüft; Spalten nach dem Schema prüfen). |

Fallen beim Umziehen von `unconfirmed` nach `facts`:

- **Quelle.** Erledigt am 8. Dezember: `campaign.test.ts` lässt neben `https://` auch „game files <Version>“ zu (wie CLAUDE.md es vorsieht).
- **Akte nur alle zusammen.** `actEnds` hört beim ersten fehlenden Akt auf. Akt 1 bis 4 ohne 5 und 6 würden die Kampagne nach Akt 4 enden lassen. `ascendancy.sekhemasentrance` nur zusammen mit Akt 1 bis 3, sonst entfällt der Aufstiegsschritt am Ende von Akt 3.
- **Eine Kennung nie in beiden Listen.** Der Test prüft das.
- **Rule version.** Ist `1.0.0.json` dann schon auf `main`, ist jede Korrektur eine Änderung, und `scripts/rule-version-check.mjs` verlangt ein höheres `BEST_RULE_VERSION`.
- **Datei ohne Akt-Fakten.** Mit `1_0` gepinnt und noch ohne Akte rechnet der Leitfaden in Zehnerstufen, mit dem Widerstandsabzug des Endgames auf jeder Stufe und ohne Aufstiegspunkte. Der Satz „There are no campaign facts …“ erscheint aber nur, wenn gar keine Datei da ist. Darum die Akte vor dem ersten Pin mit `1_0` eintragen.

## Ablauf vom 10. bis 18. Dezember (Nachträge 8. Dezember)

Reihenfolge, damit kein Schritt an einem fehlenden vorigen scheitert:

1. **10. Dezember:** Repository-Variable `POB2_AUTO_PIN` auf `on` setzen (`gh variable set POB2_AUTO_PIN --body on`). Am 8. Dezember ist sie noch nicht gesetzt.
2. **11. Dezember ab 08:00:** Data Mining wie oben, dann zusätzlich der Bericht von `gem-templates.lua` über die Rohdateien von 1.0 (neue Gems mit Vorlage, Anteil Handarbeit). Neue Werte von `ActiveSkillType` (etwa Stealth oder Haltungen) prüfen: gehört einer in `GATE_NEEDS` (`app/src/best/rule.ts`), braucht es eine Änderung samt höherem `BEST_RULE_VERSION`.
3. **11. bis 18. Dezember:** Fork-Sync stündlich statt alle sechs Stunden. Ohne Änderung am Workflow: `gh workflow run sync-pob2-fork.yml` je Stunde von Hand oder aus einem Cron auf dem Entwicklungsrechner. Danach wieder nur der Zeitplan.
4. **Pin auf `1_0` nur mit allen sechs Akten** in `campaign/1.0.0.json` unter `facts` (siehe „Akte nur alle zusammen“).
5. **Feste Annahmen nach dem Pin prüfen:** `QUEST_POINTS` (24) und `ASCENDANCY_POINTS_MAX` (8) in `app/src/tree/rules.ts` gelten nur ohne Regeln der Engine. Mit `rules-dump` gegen die Quest-Punkte und den Aufstiegs-Höchstwert von 1.0 vergleichen; weicht einer ab, die Konstante mit Quelle anpassen.
6. **Tests mit festem Stand 0.5.5:** Ein Pin auf `1_0` ändert erwartete Werte in Tests, die `0.5.5` oder `0_5` fest nennen (unter anderem `e2e/fixed.spec.ts`, `e2e/treemode.spec.ts`, `e2e/treecheck.spec.ts`, `e2e/support.ts`, `e2e/mcp.spec.ts` und der Test der Kennzahlen; viele Treffer der Suche nach `0_5` sind dagegen Bild- und Pfadnamen). Die Probe des Versionswechsels mit einem nachgemachten `1_0` zeigt, welche das sind.

