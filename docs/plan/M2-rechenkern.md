# M2 Rechenkern: Detailplan

Termin: 5. Dezember 2026. Meilensteinplan: `task_plan.md`. Voraussetzung: M1. Grundlage: der Spike in `spikes/tauri2-wasm/engine/` (Zahlen in `progress.md`).

## Abnahme

1. Drei Vergleichs-Builds zeigen in der App dieselben Zahlen wie PoB2 unter LuaJIT auf demselben Commit, auf die letzte Stelle.
2. Der Durchsatz ist mit einem, zwei und vier Workern am Desktop und mit einem und zwei Workern auf dem Telefon gemessen.
3. Ein eingelesener PoB-Code kommt nach dem Ausgeben unverändert wieder heraus (Rundreise), solange nichts bearbeitet wurde.
4. Ohne Netz startet die App mit den zwischengespeicherten Dateien und rechnet.

## Aufbau

```
Oberfläche  ──  src/engine/pool.ts  ──  Worker 1..n (src/engine/worker.ts)
                    │                        │
              protocol.ts             lua.wasm + app/engine/lua/*.lua
                    │                        │
              files.ts (Zwischenspeicher)    PoB2 (zur Laufzeit geladen, unverändert)
```

Eigener Code liegt außerhalb von PoB2 und wird von außen geladen. Am Fork wird in M2 nichts geändert, solange es ohne geht.

## Lua als WebAssembly (`app/engine/`)

- Lua 5.2.4 mit LuaBitOp und luautf8, übersetzt mit Emscripten in Docker; Befehl `app/build.sh engine`. Die Schalter stehen im Spike.
- Dateien kommen aus einem Dateisystem im Speicher, nicht von der Platte. Der Browser-Test des Spikes macht das schon so.
- Das Ergebnis (`lua.wasm`, rund 380 KB, und die Ladedatei) liegt in `app/public/engine/` im Repository. Lua steht unter MIT; die Quellen und ihre Prüfsummen stehen daneben.
- Die Pipeline baut neu, wenn sich `app/engine/` ändert, und schlägt fehl, wenn das Ergebnis vom eingecheckten abweicht. Ist der Bau nicht bitgleich wiederholbar, baut die Pipeline stattdessen immer selbst.

## PoB2s eigene Schreibweisen (`app/engine/lua/dialect.lua`)

Entscheidung: Übersetzen über Token, nicht über einen geänderten Lua-Parser. Ein eigener Zerleger kennt Zeichenketten, lange Klammern und Kommentare; die Übersetzung von `+=`, `-=`, `..=`, `?.`, `continue` und der Kurzform für Funktionen arbeitet auf Token und behält die Zeilennummern.

- Grund: Der Eingriff in den C-Parser kostet Tage und muss bei jeder Lua-Version neu gepflegt werden. Die Token-Lösung erfüllt dasselbe Ziel: nichts wird still falsch übersetzt.
- Prüfung 1: Jede Lua-Datei des festgelegten Commits lässt sich nach der Übersetzung laden. Ein Fehler nennt Datei und Zeile.
- Prüfung 2: Dateien ohne die Sonderformen kommen Zeichen für Zeichen unverändert heraus.
- Prüfung 3: Der Abgleich des Forks (alle sechs Stunden) lässt Prüfung 1 gegen den neuen Stand des Originals laufen. Neue Schreibweisen fallen damit früh auf.
- Der geänderte Parser bleibt eine Möglichkeit für später, falls die Übersetzung beim Start messbar Zeit kostet.

## PoB2 laden (`src/engine/files.ts`)

- Festgelegt ist ein Commit des Zweigs `planner` im Fork. Die App zeigt diesen Commit, den Stand des Originals darunter und die Liste eigener Änderungen (derzeit leer).
- Eine Dateiliste (`pob-manifest.json`: Pfad, Größe, Prüfsumme) entsteht mit einem Skript aus einem Lauf mit Dateiprotokoll und liegt im Repository. Sie enthält nur Pfade, keine Inhalte.
- Geladen wird Datei für Datei von `raw.githubusercontent.com` (erlaubt die Inhaltsrichtlinie schon), acht gleichzeitig, mit Fortschrittsanzeige. Gemessen im Spike: 23 MB in gut fünf Sekunden auf dem Telefon.
- Zwischenspeicher in IndexedDB, Schlüssel ist die Prüfsumme der Datei, dazu ein Vermerk je vollständig geladenem Commit. Ein neuer Commit lädt nur geänderte Dateien.
- Die 119 Bilddateien, deren Vorhandensein PoB2 nur abfragt, werden nicht geladen. Der Lader beantwortet die Abfrage selbst.
- Die Worker teilen sich die Dateien: Der Hauptfaden liest sie einmal aus dem Zwischenspeicher und reicht sie weiter.

## Befehle an PoB2 (`app/engine/lua/api.lua`)

Eine dünne Schicht über PoB2 ohne Oberfläche. Sie nimmt Befehle als Text entgegen und antwortet als JSON.

| Befehl | Wirkung |
|---|---|
| `loadBuild(xml)` | Build laden; Antwort: Klasse, Aszendenz, Level, zugewiesene Knoten, Skill-Gruppen, Kennzahlen |
| `setTree(...)` | Klasse, Aszendenz, Level, Knoten, Attributwahl und gewählte Optionen setzen; Antwort: Kennzahlen |
| `setMainSkill(gruppe)` | Skill wählen, auf den sich der Schaden bezieht |
| `nodePower(knoten[], kennzahl)` | Änderung der Kennzahl je Knoten, wenn er dazukäme |
| `exportBuild()` | Build als XML |
| `unsupported()` | Zeilen von Knoten und Ausrüstung, die PoB2 nicht versteht |

- Punkte je Waffenset werden beim Einlesen übernommen und beim Ausgeben erhalten. Bearbeiten kommt später.
- Skills und Ausrüstung werden in M2 nur übernommen, nicht bearbeitet.

## Worker und Gruppe (`src/engine/worker.ts`, `pool.ts`, `protocol.ts`)

- Jede Anfrage trägt eine Nummer und den Stand des Builds. Ein Worker, der einen älteren Stand hat, lädt erst nach.
- Zeitlimit je Anfrage: Start 60 Sekunden, Bewertung 5 Sekunden. Bei Überschreitung beendet die Gruppe den Worker und startet einen neuen.
- Neustart nach einer festen Zahl von Bewertungen oder wenn der Speicher eine Grenze überschreitet; der neue Worker startet, bevor der alte endet.
- Größe der Gruppe: am Desktop Zahl der Kerne minus eins, höchstens vier; auf dem Telefon einer, zwei ab 8 GB Gerätespeicher. Einstellbar.
- Ein Worker gehört der Anzeige (schnelle Antwort nach jeder Änderung). Die übrigen rechnen das Wärmebild.
- Speicher: zuerst messen, ob eine strengere Einstellung der Speicherbereinigung das Wachstum bremst (Vermutung aus dem Spike). Danach die Grenze für den Neustart festlegen.

## PoB-Code (`src/engine/pob-code.ts`)

- Ein PoB-Code ist das Build-XML, mit zlib gepackt und als Base64 in der URL-Schreibweise. Packen und Entpacken übernimmt der Browser (`CompressionStream`, `DecompressionStream`).
- Prüfen im Linux-Paket: Fehlt die Funktion im dortigen WebView, kommt ein kleines Paket für zlib dazu.
- Eingabe in M2 nur als eingefügter Text. Links zu pobb.in und ähnlichen Seiten folgen später (Inhaltsrichtlinie).

## Oberfläche

- Zahlenleiste: Schaden des gewählten Skills, Leben, Mana, Energieschild, wirksames Leben, Rüstung, Ausweichen, vier Widerstände. Auf dem Telefon einklappbar.
- Auswahl des Haupt-Skills aus den Gruppen des Builds.
- Nach jeder Änderung am Baum rechnet der Anzeige-Worker neu; bis zur Antwort bleiben die alten Zahlen grau stehen.
- Wärmebild: Kennzahl wählbar (Schaden, wirksames Leben). Reihenfolge: zuerst Knoten nahe am Build, bemerkenswerte vor kleinen. Die Farbe erscheint Knoten für Knoten; eine Änderung am Build bricht ab und beginnt neu.
- Hinweiszeichen an der Zahlenleiste, wenn `unsupported()` Zeilen liefert; ein Tippen zeigt die Liste.
- Ohne Build aus PoB gibt es keine Zahlen. Die Leiste sagt das und bietet das Einfügen eines Codes an.

## Vergleichs-Builds und Messung

- Drei öffentliche Ranglisten-Builds von poe.ninja (zweimal Mercenary / Gemling Legionnaire, einmal Druid / Oracle, Level 100) liegen als XML in `app/engine/reference/`, daneben die Sollzahlen aus PoB2 unter LuaJIT. Der Auftraggeber hat sie am 28. November geliefert und als Ausnahme von der Regel „keine Spieldaten" freigegeben.
- Ein Skript vergleicht LuaJIT und WebAssembly unter Node. Die Pipeline lässt es laufen, wenn sich `app/engine/` oder der festgelegte Commit ändert.
- Ein End-to-End-Test lädt PoB2 wirklich aus dem Netz und prüft die Zahlen eines Builds im Browser.
- Messknopf in der Fehlersuche-Ansicht: Startzeit, Bewertungen je Sekunde je Gruppengröße, Speicher nach 100 und 500 Bewertungen. Gerätemessung durch den Auftraggeber.

## Reihenfolge

| Tag | Inhalt |
|---|---|
| 3. Dezember | Lua-Bau in `app/engine/`, Übersetzung über Token, Dateiliste, Lader mit Zwischenspeicher, ein Worker startet PoB2, Vergleich der drei Builds unter Node |
| 4. Dezember | Befehlsschicht, Gruppe mit Zeitlimit und Neustart, PoB-Code einlesen und ausgeben, Baum und Rechenkern abgleichen, Zahlenleiste |
| 5. Dezember | Wärmebild, Hinweis auf nicht unterstützte Zeilen, Messknopf, Messung auf Geräten |

## Risiken in M2

| Risiko | Gegenmaßnahme |
|---|---|
| Wärmebild zu langsam (rund 4.000 Knoten, 40 bis 190 ms je Bewertung) | Reihenfolge nach Nähe, mehrere Worker, auf dem Telefon nur die Umgebung des Builds; PoB2s eigenen kurzen Rechenweg für „Knoten dazu" nutzen und messen |
| Speicher auf dem Telefon (331 MB je Worker nach dem Start) | ein Worker als Vorgabe, Neustart nach Speichergrenze, Bereinigung strenger einstellen |
| Das Original führt neue Schreibweisen ein | Prüfung im Abgleich des Forks; der festgelegte Commit ändert sich nie von selbst |
| GitHub liefert die Dateien langsam oder gar nicht | Zwischenspeicher; Wiederholen je Datei; klare Meldung mit erneutem Versuch |
| Baum-Regeln der App und PoB2 weichen ab (Punktezahl, Meisterschaften) | beim Einlesen zählt PoB2; Abweichungen werden angezeigt und als Test festgehalten |
