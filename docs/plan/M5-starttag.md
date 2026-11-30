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

## Modell-Budget

Das Wochenkontingent ist knapp. Die am wenigsten planbare Arbeit liegt zwischen dem 8. und dem 17. Dezember. Deshalb: ab
dem 7. Dezember keine neuen Funktionen, höchstens ein Agent zur selben Zeit, und der Ablauf des Versionswechsels ist von
Hand ausführbar (Punkt 7 oben).

## Hinter den Start gelegt

Was von Hand für 0.5.5 gepflegt wird, ist am 11. Dezember überholt; was zur Laufzeit aus PoB2 kommt, bleibt. Deshalb nach
dem Start: der Weg zur Ausrüstung mit der Faktendatei zu den Crafting-Währungen und dem Link zu Craft of Exile, „What changes
here“ je Stufe, der Test der `.build`-Datei im Spiel (der Knopf bleibt mit Hinweis), die Kurzform der Skill-Regeln, die zweite
Runde in `checkpoint`, ein nachladbares Verzeichnis der Datenstände, macOS.
