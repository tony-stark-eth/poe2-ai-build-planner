# M3 Optimierer: Detailplan

Termin: 8. Dezember 2026. Meilensteinplan: `task_plan.md`. Voraussetzung: M2 (Befehle an PoB2, Gruppe von Workern, Zahlenleiste). Grundlage: eine Lesestudie von PoB2s Knotenstärke am 28. November (Fundstellen unten) und die Messungen aus `progress.md`.

## Abnahme

1. Auf den drei Vergleichs-Builds liefert der Optimierer in höchstens 60 Sekunden am Desktop ein besseres Ergebnis als die gierige Wahl nach PoB2s Knotenstärke, bei gleicher Punktzahl.
2. Das Ergebnis lässt sich als PoB-Code ausgeben; PoB2 unter LuaJIT zeigt dafür dieselben Zahlen wie die App.
3. Der Start von null liefert für jede der Klassen einen gültigen Baum (zusammenhängend, Punktzahl eingehalten).
4. Die Suche lässt sich jederzeit abbrechen; das bis dahin beste Ergebnis bleibt.

## Grundsätze

- Jede Zahl kommt aus PoB2. Der Optimierer vergleicht nur PoB2s Zahlen und wählt aus; er rechnet keine Spielwerte selbst.
- Ob ein Baum gültig ist (Zusammenhang, Punkte, Aszendenz), entscheidet die App mit dem Code aus M1 (`app/src/tree/`). PoB2s Rechenweg prüft das nicht.
- Die Suche ist wiederholbar: Zufall nur über einen Startwert, der im Ergebnis steht.
- Erst messen, dann bauen. Schritt 1 entscheidet, wie viele Bewertungen in 60 Sekunden möglich sind; danach richtet sich der Suchraum.

## Neue Befehle an PoB2 (`app/engine/lua/api.lua`)

PoB2 hat für sein Wärmebild einen billigeren Rechenweg: `calcs.getMiscCalculator` (`src/Modules/Calcs.lua`, Zeilen 92 bis 147 im festgelegten Commit). Er liefert eine Funktion, die den Build mit zusätzlichen oder entfernten Knoten bewertet, ohne den Build zu ändern. Sie baut die Rechenumgebung je Aufruf neu, spart aber Aufschlüsselungen und Oberfläche. Der Spike maß auf diesem Weg 95 ms je Schritt am Desktop und 191 ms auf dem Telefon; `setTree` braucht 0,3 bis 0,4 s.

- `evaluate(addNodes, removeNodes)`: gibt dieselben Kennzahlen wie `setTree` zurück, der Build bleibt unverändert. Damit ist jeder Kandidat ein Unterschied zum geladenen Build, und jeder Worker kann jeden Kandidaten rechnen.
- `evaluateMany(Liste)`: mehrere Kandidaten in einer Nachricht, damit die Nachrichten nicht die Zeit bestimmen.
- `nodePower(stat, nodeIds?)`: Unterschied der gewählten Kennzahl je Knoten gegenüber dem Stand des Builds, wie PoB2s `CalculatePowerStat` (`src/Classes/CalcsTab.lua`, Zeile 711). Knoten mit gleicher Wirkung werden nur einmal gerechnet. PoB2s eigene Schleife (`PowerBuilder`) läuft als Koroutine und wird umgangen.

Bekannte Fallen aus der Lesestudie, jede bekommt einen Test:

- Die Tabellen `addNodes` und `removeNodes` erwarten Knoten-Objekte, nicht Nummern, und werden beschrieben: je Aufruf frisch anlegen.
- PoB2 setzt bei hinzugefügten Knoten `allocMode = 0`: nach dem Aufruf zurücksetzen.
- Die Funktion veraltet nach `setTree` und `loadBuild`: jedes Mal neu holen.
- `removeNodes` entfernt keine abhängigen Knoten; das stellt die App sicher.
- `build.viewMode` steht auf „TREE" und erzwingt die Gesamtrechnung über alle Skills. Prüfen, ob „CALCS" schneller ist und dieselben Zahlen gibt.
- Der schnellere Zweig mit `skipEHP` kommt nur in Frage, wenn er nachweislich dieselben Zahlen liefert, und nie für Verteidigungsziele.
- Attributknoten: Ein Kandidat nennt die Wahl je hinzugefügtem Attributknoten (`attributes`); der Rechenkern rechnet mit einer eigenen Kopie des Knotens, Build und Baum bleiben unverändert. Ohne Wahl wird der Kandidat abgelehnt.
- Entfernen muss vollständig sein: Der Rechenkern prüft die Verbindung zum Start vor und nach der Änderung (auch für Knoten in Waffensets, die PoB2s Liste der abhängigen Knoten nicht nennt) und lehnt unvollständige Listen mit den fehlenden Nummern ab.
- Abgelehnt bleibt das Entfernen eines Knotens, der Knoten ohne Verbindung erlaubt (Entwined Realities). Offen: Meisterschaften (der heutige Baum hat keine), hinzugefügte Knoten in einem Waffenset.

Prüfung: `evaluate` mit den Knoten eines Kandidaten ergibt dieselben Zahlen wie `setTree` auf denselben Baum, auf die letzte Stelle, für alle drei Vergleichs-Builds. Ohne diese Gleichheit wird nicht weitergebaut.

Stand 28. November: Die drei Befehle sind da. Gleichheit mit `setTree` auf alle 22 Kennzahlen: 33 von 36, 37 von 38 und 36 von 37 Kandidaten je Vergleichs-Build, der Rest wird mit Begründung abgelehnt. Gemessen unter Node am Desktop: `evaluate` 8,5 bis 17,6 ms je Kandidat, `setTree` 280 bis 470 ms; `nodePower` über alle freien Knoten 12 bis 25 s auf einem Worker (3.261 bis 3.450 Knoten), also über die Worker verteilen und die nächsten Knoten zuerst rechnen. Belegt bleiben nach 2.000 Bewertungen 115 bis 129 MB; der WebAssembly-Speicher wächst bis 571 bis 859 MB, weil PoB2 den Lua-Speicher weit ausschwingen lässt. Der Zweig mit `skipEHP` ist nicht schneller und wird nicht benutzt. Die Messung auf dem Telefon steht aus.

Bezugsbaum (Entscheidung vom 28. November): Kandidaten und Knotenstärke beziehen sich auf den Baum auf dem Bildschirm, nicht auf den Baum des geladenen Builds. Die Gruppe bringt einen Helfer vor jeder Rechnung mit `setTree` auf diesen Stand; `setTree` bleibt damit der Maßstab, und Sonderfälle wie Klassenwechsel, Waffensets oder lose Knoten brauchen keinen eigenen Weg. `powerGroups` liefert die Knoten nach gleicher Wirkung gruppiert (rund 1.500 Gruppen statt 3.300 Knoten).

## Ziel und Nebenbedingungen (`app/src/optimizer/goal.ts`)

- Ziele: Schaden (`TotalDPS`, bei Builds mit Gesamtschaden `FullDPS`), Verteidigung (`TotalEHP`), ausgewogen (Produkt aus beiden Verhältnissen zum Ausgangsstand, also gleich gewichtete relative Gewinne).
- Harte Bedingungen: Attributanforderungen erfüllt (PoB2s `Str` gegen `ReqStr` und so weiter), Spirit nicht überzogen, kein Widerstand fällt unter den Ausgangswert, wenn er dort am Maximum lag. Ein Kandidat, der eine Bedingung verletzt, scheidet aus.
- Die Bedingungen brauchen zusätzliche Kennzahlen in der Antwort (`ReqStr`, `ReqDex`, `ReqInt`, unreservierter Spirit). Runic Ward kommt in dieselbe Liste.
- Das Ziel ist eine reine Funktion über PoB2s Kennzahlen. Die Oberfläche zeigt immer die Kennzahlen selbst, nie den Zielwert als Spielwert.

## Suchraum (`app/src/optimizer/moves.ts`)

- Fest bleiben: Klassenstart, Knoten ohne Verbindung (Juwelen im Umkreis), Juwelenplätze mit Juwel, Punkte in Waffensets (erste Fassung), vom Nutzer gesperrte Knoten.
- Frei sind: die freien Punkte (Level und Quest-Punkte minus Belegung) und, wenn gewünscht, eine Zahl von Punkten, die umverteilt werden dürfen.
- Ein Zug nimmt einen Ast oder gibt einen auf: „bedeutenden Knoten X über den kürzesten Weg nehmen" (Kosten gleich Weglänge), „Blatt-Ast entfernen", „Tausch" aus beidem. Kleine Knoten zählen als Weg oder als Füllung am Ende.
- Vorauswahl: `nodePower` für alle erreichbaren bedeutenden Knoten, dazu die Stärke des ganzen Wegs. Weiter kommen die besten nach Gewinn je Punkt; die Zahl richtet sich nach der Messung aus Schritt 1.
- Aszendenz: eigene Punktzahl (8), dieselben Züge innerhalb der gewählten Aszendenz.
- Attributknoten: erst die Anforderungen erfüllen, sonst die beste der drei Wahlen nach Bewertung.

## Suche (`app/src/optimizer/search.ts`)

1. Vergleichsmaß: gierige Wahl. Wiederholt den Ast mit dem höchsten Gewinn je Punkt nehmen, bis die Punkte verbraucht sind. Das ist die Messlatte aus der Abnahme und zugleich der Startpunkt.
2. Lokale Suche: Tauschzüge vom Startpunkt aus; ein Zug gilt, wenn das Ziel steigt und die Bedingungen halten. Die Kandidaten einer Runde laufen gleichzeitig über die Gruppe von Workern.
3. Neustarts: Wenn kein Zug mehr hilft, einen Teil der Äste zufällig aufgeben und neu füllen. Das beste Ergebnis bleibt.
4. Ende: Zeitlimit (Vorgabe 60 s), Abbruch durch den Nutzer oder keine Verbesserung über mehrere Neustarts.

Rechenhaushalt bei 95 ms je Bewertung: vier Worker am Desktop schaffen rund 2.500 Bewertungen je Minute, zwei Worker auf dem Telefon rund 600. Die Vorauswahl muss den Suchraum darauf zuschneiden; auf dem Telefon gilt ein längeres Zeitlimit oder ein kleinerer Suchraum.

Stand des Suchkerns (28. November, gegen einen nachgestellten Rechenkern): Eine Runde bewertet höchstens `batchSize` Kandidaten (Vorgabe 48), die besten Schätzungen zuerst (beobachteter Gewinn je Punkt, sonst die Knotenstärke als `prior`, sonst die nächsten Äste); Wege länger als `maxTakeCost` Punkte (Vorgabe 10) scheiden aus. Eigene Rechenzeit auf dem echten Baum: 0,25 bis 0,5 ms je Bewertung, also unter einem Prozent der Bewertung selbst. Offen für Schritt 3: Beim leeren Baum verbraucht die gierige Wahl den ganzen Haushalt von 2.500 Bewertungen (rund 100 Schritte mal bis zu 48). Mit echter Knotenstärke bekommt sie kleinere Runden und höchstens die Hälfte des Haushalts; den Rest füllt die lokale Suche.

Stand Schritt 3 (28. November): Umgesetzt. Die gierige Wahl endet nach der Hälfte von Zeit oder Bewertungen (`greedyShare`), eine Runde nach einem Treffer bewertet höchstens 12 Kandidaten (`greedyBatchSize`). Das Ziel nutzt `ReqStr`, `ReqDex`, `ReqInt` und `SpiritUnreserved` aus der Antwort des Rechenkerns. Neue Attributknoten bekommen eine Wahl für die ganze Suche: das Attribut mit der größten Knotenstärke für das Ziel, sonst die Vorgabe der Klasse. `createOptimiserRun` (`run.ts`) verbindet Schätzung, Suche, Fortschritt und Abbruch. Offen: Messung am echten Rechenkern auf den Vergleichs-Builds, Wahl des Attributs je Knoten (Anforderungen zuerst), Speichergrenze je Worker.

Speicher: Der Verbrauch wächst je Bewertung. Die Grenze für den Austausch eines Workers wird in Schritt 1 gemessen (offene Aufgabe aus M2) und gilt auch während der Suche; ein ausgetauschter Worker lädt den Build neu.

## Zwei Einstiege

- Mit vorhandenem Build: Build übernehmen (Import aus M2), Level festlegen, freie und umverteilbare Punkte wählen, Ziel wählen.
- Von null: Klasse, Aszendenz, Level und Haupt-Skill wählen. Der Baum beginnt leer. Braucht einen neuen Befehl, der einen leeren Build mit einem Skill anlegt; die Skill-Liste kommt zur Laufzeit aus PoB2.
- Ausrüstung beim Start von null: geklärt durch eine Lesestudie am 28. November. PoB2 kann ohne Oberfläche einen leeren Build anlegen (`newBuild()`), Skills aus `data.gems` setzen und Gegenstände aus Text erzeugen (`Crafted: true` mit Kennungen der Modifikatoren, `Item:Craft()`). Weg: ein eigener Befehl `equipTypicalGear(level)` wählt zur Laufzeit aus PoB2s Tabellen eine Basis je Platz und Modifikatoren, deren Stufe zum Level passt; die Waffe richtet sich nach `weaponTypes` des Skills. Nichts davon liegt im Repository. Noch zu prüfen: Lauf unter Lua 5.2 in WebAssembly und die Waffenregel für Zauber. Rückfall bleibt: Start von null ohne Ausrüstung, mit deutlichem Hinweis, dass die Zahlen nur den Baum vergleichen.
- Weitere Befehle dafür: `newBuild`, `listClasses`, `listSkills`, `setSkill`, `equipTypicalGear` und für M4 `exportGameBuild` (ruft PoB2s `BuildExportPoE2.Export` mit der aktiven Auswahl auf und liefert den Text der `.build`-Datei).

## Ergebnis in der Oberfläche

- Unterschied auf dem Baum: neue Knoten und entfernte Knoten in zwei Farben; die Zahlenleiste zeigt vorher und nachher.
- Annehmen und Ablehnen je Ast; nach jeder Entscheidung rechnet PoB2 den Stand neu.
- Zahl je Ast: Was der Build ohne diesen Ast verlöre (eine Bewertung je Ast).
- Mehrere Kandidaten: je einer für Schaden, Verteidigung und ausgewogen, statt eines „besten" Builds.
- Reihenfolge je Level: die neuen Punkte gierig nach Gewinn ordnen, wobei jeder Zwischenstand zusammenhängend bleibt.
- Fortschritt: Zahl der Bewertungen, bester Stand, Restzeit; Knopf zum Abbrechen.
- Wärmebild (offene Aufgabe aus M2): `nodePower` färbt die erreichbaren Knoten. Es fällt aus Schritt 1 mit ab. Erledigt am 28. November (Pull Request 26): Schalter „Node value“, grüner Schein, Gewinn in Prozent; rund 10 s für den ganzen Baum auf 4 Workern. Offen: Zwischenspeicher für unveränderte Gruppen, Messung auf dem Telefon.

## Tests

- Suche mit nachgestelltem Rechenkern: erfundene Bäume mit bekannter bester Lösung, auch mit Wechselwirkung zwischen Ästen; gleicher Startwert ergibt gleiches Ergebnis.
- Jedes Ergebnis ist ein gültiger Baum; die Punktzahl ist eingehalten; feste Knoten bleiben.
- Echter Rechenkern unter Node: `evaluate` gleich `setTree` auf die letzte Stelle; Optimierer mindestens so gut wie die gierige Wahl auf den drei Vergleichs-Builds; der ausgegebene Code ergibt unter LuaJIT dieselben Zahlen.
- Im Browser: Suche starten, Fortschritt sehen, abbrechen, Ergebnis annehmen.

## Schritte

| Schritt | Inhalt | Bis |
|---|---|---|
| 1 | Befehle `evaluate`, `evaluateMany`, `nodePower` mit Gleichheitstest; Zeit und Speicher messen (Desktop, Telefon); Wärmebild; Runic Ward und Anforderungen in den Kennzahlen | 30. November |
| 2 | Ziel, Züge, gierige Wahl und lokale Suche mit nachgestelltem Rechenkern | 2. Dezember |
| 3 | Suche über die Gruppe von Workern: gleichzeitig, Fortschritt, Abbruch; Messung gegen die gierige Wahl auf den Vergleichs-Builds | 4. Dezember |
| 4 | Oberfläche: Einstieg mit vorhandenem Build, Ziele, Ergebnis als Unterschied, Annehmen und Ablehnen | 6. Dezember |
| 5 | Start von null (Befehl für leeren Build mit Skill; Entscheidung zur Ausrüstung), mehrere Kandidaten, Reihenfolge je Level | 7. Dezember |
| 6 | Abnahme am Desktop und auf dem Telefon | 8. Dezember |

## Streichreihenfolge innerhalb von M3

1. Reihenfolge je Level
2. Mehrere Kandidaten (dann nur das gewählte Ziel)
3. Ausrüstung beim Start von null (dann Rückfall mit Hinweis)
4. Umverteilen vorhandener Punkte (dann nur freie Punkte)

## Risiken

| Risiko | Folge | Gegenmaßnahme |
|---|---|---|
| `evaluate` weicht von `setTree` ab | Ergebnis stimmt nicht mit PoB2 überein | Gleichheitstest in Schritt 1; sonst Suche über `setTree` mit kleinerem Suchraum |
| Zu wenige Bewertungen je Minute, vor allem auf dem Telefon | schwache Ergebnisse | Vorauswahl nach Knotenstärke, längeres Zeitlimit auf dem Telefon, LuaJIT am Desktop (M4) |
| Speicher wächst während der Suche | Worker stürzt ab | gemessene Grenze, Austausch während der Suche |
| Erzeugte Gegenstände laufen unter Lua 5.2 nicht oder ergeben unpassende Ausrüstung | Start von null ohne Ausrüstung | früher Versuch in Schritt 5; Rückfall mit Hinweis |
| Gierige Wahl ist schon nahe am Besten | Abnahme 1 knapp | Tauschzüge über Äste mit Wechselwirkung; Abnahme misst auf allen drei Builds |
