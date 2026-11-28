# M1 Baum-Erlebnis: Detailplan

Termin: 2. Dezember 2026. Meilensteinplan: `task_plan.md`. Voraussetzung: M0.

## Abnahme

1. Der ganze Baum läuft beim Zoomen und Verschieben mit mindestens 60 Bildern pro Sekunde. Gemessen wird mit der eingebauten Kamerafahrt auf dem Telefon und am Rechner des Auftraggebers.
2. Pfadsuche, Verbinden mehrerer Ziele, Suche und Rückgängig sind durch Tests gedeckt.
3. Jede Funktion ist ohne Maus bedienbar (Regel aus den Leitentscheidungen).

## Datenmodell (`src/tree/model.ts`)

- Aus dem Export entsteht ein unveränderlicher Graph: Knoten mit Nummer, Name, Stat-Texten, Art, Aszendenz, Position; Nachbarn als kompakte Zahlenfelder.
- Arten: Klassenstart, normal, bemerkenswert, Schlüsselknoten, Juwelenplatz, Aszendenz. Die Zuordnung aus den Exportfeldern steht nur in `tree-format.ts`.
- Platzhalter-Knoten ohne Namen werden nicht gezeichnet und sind nicht begehbar.

### Exportformat (in M0 geklärt, Stand 0.5.5)

- Verbindungen: `{from, to}`; `from` ist eine Zahl oder `"root"`. 1.735 von 6.076 sind Bögen mit `orbit`, `orbitX`, `orbitY` (Mittelpunkt). 143 haben nur `orbit`; Annahme: Mittelpunkt ist die Gruppe, beim Zeichnen prüfen. `hideConnection` blendet eine Verbindung aus.
- Kennzeichen am Knoten: `isNotable` (1.192), `isKeystone` (33), `isJewelSocket` (19), `isMastery` (368), `isGenericAttribute` (293), `ascendancyId` (669), `isAscendancyStart` (36), `classStartIndex` (6 Startknoten, je zwei Klassen).
- Auswahlknoten: `isMultipleChoice` am Elternknoten (5), `isMultipleChoiceOption` an den Optionen (15).
- Punkte: `isFree`, `passivePointsGranted`, `weaponPassivePointsGranted`, `grantedPassivePoints`; Bedingung `unlockConstraint`.
- Der Knoten `"root"` hat keine Position und wird nicht gezeichnet.
- Symbole: Atlas im Format „JSON hash" von TexturePacker (`frames` mit `x, y, w, h`, `meta.scale` 0.5). Schlüssel wie `normalActive:<Pfad>` in `skills.json` und `frame:<Name>` in `frame.json`. PixiJS liest dieses Format direkt.

Folgen für M1:

- Attributknoten: Der Build merkt sich je Knoten die Wahl Stärke, Geschick oder Intelligenz. Vorgabe ist das Hauptattribut der Klasse.
- Auswahlknoten: Der Build merkt sich die gewählte Option.
- Zu klären beim Zeichnen: ob `isMastery`-Knoten zuweisbar sind oder nur Schmuck der Gruppe, und wie `isFree` und `unlockConstraint` die Punktzahl ändern. Maßstab ist PoB2.

## Zustand des Builds (`src/tree/build.ts`)

- Klasse, Aszendenz, Menge der zugewiesenen Knoten. Jede Änderung erzeugt einen neuen Zustand.
- Regel: Alle zugewiesenen Knoten hängen am Klassenstart. Aszendenz-Knoten hängen am Start der gewählten Aszendenz.
- Entfernen eines Knotens entfernt auch alles, was nur über ihn erreichbar war. Die Vorschau zeigt das vorher.
- Punkte: normale Punkte und Aszendenz-Punkte getrennt gezählt, Obergrenze aus dem gewählten Level.
- Rückgängig und Wiederholen: Stapel der letzten 200 Zustände.
- Der Stand bleibt über einen Neustart erhalten (IndexedDB).
- Nicht in M1: Punkte je Waffenset, Juwelen in den Plätzen. Beides kommt mit dem Einlesen von PoB-Codes in M2.

## Pfade (`src/tree/path.ts`)

- Nach jeder Änderung läuft eine Breitensuche von allen zugewiesenen Knoten aus. Sie liefert für jeden Knoten Kosten und Vorgänger. Bei 5.000 Knoten dauert das unter einer Millisekunde, die Vorschau beim Überfahren kostet danach nichts.
- Gesperrt sind: Starts anderer Klassen, fremde Aszendenzen, Platzhalter.
- Mehrere Ziele verbinden: zuerst eine schnelle Näherung (jeweils das nächste Ziel anschließen, danach Teilpfade verbessern). Bis acht Ziele rechnet ein Worker zusätzlich die beste Lösung exakt aus und ersetzt die Näherung, wenn sie billiger ist.
- Tests: feste kleine Graphen, dazu Zufallsgraphen, bei denen die exakte Lösung gegen stures Durchprobieren geprüft wird.

## Zeichnen (`src/tree/render/`)

- Ebenen von unten nach oben: Hintergrund, Verbindungen, Knotenrahmen, Symbole, Hervorhebungen, Beschriftung.
- Verbindungen liegen als ein gemeinsames Netz vor, nicht als einzelne Objekte. Der Zustand (zugewiesen, Vorschau, abgedunkelt) steckt in der Farbe je Abschnitt.
- Symbole kommen aus den Atlas-Dateien des Exports, zur Laufzeit geladen und abgelegt.
- Detailstufen: weit weg nur Rahmen, ab mittlerer Nähe Symbole, ganz nah Namen. Was außerhalb des Bildes liegt, wird nicht gezeichnet.
- Kamera: Verschieben, Mausrad, Zwei-Finger-Zoom (aus dem Spike), Sprung zu einem Knoten, „alles zeigen".
- Treffer: ein Raster über die Knotenpositionen statt 5.000 klickbarer Objekte. Trefferfläche mindestens 44 Bildpunkte auf Touch-Geräten.

## Bedienung (`src/ui/`)

- Maus: Überfahren zeigt Tooltip und Pfadvorschau, Klick weist zu oder entfernt.
- Touch: Tippen wählt den Knoten und zeigt Tooltip und Pfadvorschau in einer Leiste; ein Knopf dort weist zu oder entfernt.
- Tooltip: Name, Art, Stat-Texte, Punktekosten des Pfads, bei Entfernen die Zahl der mitentfernten Knoten.
- Kopfzeile: Klasse, Aszendenz, Level, Punkte verbraucht und frei, Rückgängig, Wiederholen, Zurücksetzen.
- Mehrere Ziele: Knoten als Ziel markieren, Kosten sehen, alle zusammen zuweisen.
- Android: Systemleisten dunkel färben und Randabstände des Geräts beachten (im M0-Test blieb unten ein heller Streifen).

## Suche (`src/tree/search.ts`)

- Durchsucht Namen und Stat-Texte, Groß- und Kleinschreibung egal, mehrere Wörter müssen alle vorkommen.
- Einfaches Durchsuchen aller Knoten reicht (unter fünf Millisekunden), kein Zusatzpaket.
- Nicht passende Knoten und Verbindungen werden abgedunkelt. Anzeige der Trefferzahl, Sprung zum nächsten Treffer, Treffer als Ziel markieren.

## Messung

- Eingebaute Kamerafahrt wie im Spike: Mittel, langsamstes Prozent, längstes Bild, Knopf zum Kopieren.
- Gerätemessung durch den Auftraggeber: Telefon (Android-APK aus der Pipeline) und Rechner.
- In der Pipeline nur als Schutz gegen Rückschritte: Rechenzeit je Bild im Browser ohne Bildschirm. Das sagt nichts über die Grafikkarte.

## Reihenfolge

| Tag | Inhalt |
|---|---|
| 30. November | Datenmodell, Zeichnen ohne Zustand, Kamera, Treffer |
| 1. Dezember | Klasse und Aszendenz, Zuweisen und Entfernen, Pfadvorschau, Punkte, Rückgängig |
| 2. Dezember | Suche und Abdunkeln, mehrere Ziele, Tooltips, Touch-Leiste, Messung |

## Risiken in M1

| Risiko | Gegenmaßnahme |
|---|---|
| Format von `edges` oder der Atlas-Dateien weicht von den Annahmen ab | am Ende von M0 klären; Annahmen nur in `tree-format.ts` |
| Der echte Baum zeichnet langsamer als die Testszene des Spikes (Symbole, Text) | Detailstufen; Text nur ganz nah; früh auf dem Telefon messen |
| Regeln des Spiels für Aszendenz und Klassenstarts falsch umgesetzt | gegen PoB2 prüfen: gleicher Baum, gleiche Punktzahl |
