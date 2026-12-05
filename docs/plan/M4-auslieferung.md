# M4 1.0-Daten und Auslieferung: Detailplan

Termin: 10. Dezember 2026. Meilensteinplan: `task_plan.md`. Voraussetzung: M3. Der Plan enthält auch die drei offenen Punkte aus M2 und den offenen Gerätetest aus M0, weil sie vor der ersten Veröffentlichung fällig sind. M3 wird voraussichtlich vor seinem Termin (8. Dezember) fertig; die Arbeit an M4 beginnt deshalb am 30. November.

## Abnahme

1. Ein Freigabekandidat (Version 0.1.0-rc) läuft auf einem Windows-Rechner und auf dem Telefon des Auftraggebers.
2. Mit einem Baum-Export, den PoB2 noch nicht kennt, startet die App im Baum-Modus: Baum, Suche, Pfade und Export arbeiten, und die App sagt deutlich, dass Zahlen fehlen und warum.
3. Ein neuer Baum-Export ist in höchstens einem halben Tag eingespielt (Probe vorab mit einem erfundenen Export im erwarteten 1.0-Format).
4. Ein Build lässt sich als `.build`-Datei ausgeben.
5. Auf dem Telefon bleibt der Baum bei offener Kopf- und Fußzeile mindestens zwei Drittel des Bildschirms hoch.
6. Kein Worker wächst über die gemessene Speichergrenze; das Debug-Feld zeigt den Höchstwert.

## Grundsätze

- Erst das, was am Starttag jeder braucht (Baum-Modus, neuer Export, Pakete), dann der Feinschliff, zuletzt die KI-Schicht. Die Streichreihenfolge aus `task_plan.md` gilt.
- Jede Änderung an der Oberfläche wird in zwei Größen angesehen: 448 × 900 (Telefon) und 1280 × 800.
- Keine Spieldaten im Repository. Die Probe für das 1.0-Format nutzt einen erfundenen Export.
- Was eine Entscheidung des Auftraggebers braucht, steht unten unter „Offen beim Auftraggeber" und hält die übrige Arbeit nicht auf.

## Schritte

### 1. Speicher je Worker (M2)

Heute startet die Gruppe einen Worker nach einer festen Zahl von Bewertungen neu; die Zahl ist geschätzt. Der Spike maß 331 MB nach dem Start und 763 MB nach 500 Schritten.

- Der Worker meldet mit jeder Antwort die Größe seines WebAssembly-Speichers. Das kostet nichts, denn die Größe steht im Speicherobjekt.
- Die Gruppe startet einen Worker neu, sobald er eine Grenze überschreitet, statt nach einer festen Zahl. Die Grenze hängt vom Gerät ab (Arbeitsspeicher laut Browser) und wird gemessen: Desktop mit vier Workern, Telefon mit zwei und drei.
- Die Zeiten im Debug-Feld nennen Höchstwert und Zahl der Neustarts.
- Messung: 2.000 Bewertungen auf den drei Vergleichs-Builds; Speicher je 100 Bewertungen. Daraus die Grenze.
- Wichtig für Telefone mit drei Workern: Dort ist ein Absturz der App das Risiko. Der Auftraggeber testet einen langen Lauf.

### 2. Hinweis auf nicht gerechnete Wirkungen (M2)

PoB2 merkt sich je Zeile eines Knotens oder Gegenstands, ob es sie verstanden hat. Ein neuer Befehl im Rechenkern liefert die Zeilen des Builds, die PoB2 nicht rechnet. Die Zahlenleiste zeigt dann „3 effects not counted" und nennt sie auf Antippen. Das ist nach dem Start von 1.0 wichtig, weil PoB2 neue Knoten erst nach und nach versteht. Zuerst prüfen, welche Kennzeichen PoB2 dafür führt (Lesestudie, eine Stunde).

### 3. Knoten ohne Verbindung bearbeiten (M2): verschoben

Betrifft nur Builds mit bestimmten Juwelen. Die App zeigt und rechnet diese Knoten schon; nur das Ändern fehlt. Der Punkt wandert nach M6. Begründung: geringer Nutzen vor dem Start, und die Regeln können sich mit 1.0 ändern.

### 4. Baum-Modus und zwei Datenstände

Am Starttag kennt PoB2 den 1.0-Baum vielleicht noch nicht, und die Gems folgen erst um den 17. Dezember.

- Die App vergleicht den Stand des Baum-Exports mit dem Baum, den der festgelegte PoB2-Commit kennt. Passen sie nicht zusammen, startet sie ohne Rechenkern.
- Im Baum-Modus arbeiten Baum, Suche, Pfade, Punktzähler, Rückgängig, Speichern und der Export. Zahlenleiste, Knotenstärke und Optimise sind ausgeblendet; an ihrer Stelle steht ein Satz: „Numbers arrive when Path of Building supports this version."
- Solange beide Stände nebeneinander bestehen, kann der Spieler den älteren Baum mit Zahlen wählen. Die Wahl steht in den Einstellungen, der gewählte Stand immer sichtbar in der Fußzeile.
- Test: Ende-zu-Ende mit einem erfundenen Export, dessen Stand der falsche Rechenkern nicht kennt.

### 5. Neuen Baum-Export einspielen

- Probe vorab: ein erfundener Export mit Juwelenplätzen in den Gruppen und einem unbekannten Feld. Der Leser in `app/src/data/tree-format.ts` muss ihn lesen oder mit einer klaren Meldung ablehnen; unbekannte Felder dürfen nichts brechen.
- Ablauf am Tag X (der Wächter öffnet ein Issue): Stand in `app/src/data/sources.ts` anheben, Tests gegen den echten Export, Format anpassen, Bildschirmfotos ansehen, Freigabekandidat bauen.
- Sobald PoB2 den Baum kennt: Fork abgleichen, `engine-manifest`, `engine-compare`, Vergleichs-Builds prüfen. Die Vergleichs-Builds stammen aus 0.5; neue Builds brauchen die Zustimmung des Auftraggebers.

### 6. Export als `.build`

- Neuer Befehl im Rechenkern ruft PoB2s eigenen Exporter (`src/Modules/BuildExportPoE2.lua`).
- Knopf „Export for the game" neben „Copy PoB code". Am Desktop speichert er eine Datei, auf dem Telefon teilt er sie; dafür braucht die Hülle zwei Tauri-Erweiterungen (Dialog und Dateien). Ersatz, falls das hakt: Text in die Zwischenablage.
- Im Baum-Modus schreibt ein eigener kleiner Schreiber die Datei aus den Text-Kennungen des Baum-Exports (nur Baum, keine Skills).
- Vorab klären: wohin das Spiel die Datei erwartet und ob PoB2s Exporter ohne Oberfläche läuft.
- Prüfung: Schema-Test gegen GGGs veröffentlichtes Schema; ein Test im Spiel durch den Auftraggeber.

### 7. Pakete, Version, Update-Weg

- Die Pipeline baut schon den Windows-Installer, AppImage, deb und APK. Neu: Ein Tag `v*` erzeugt einen Entwurf einer Veröffentlichung auf GitHub mit allen Paketen und Prüfsummen.
- Die App zeigt ihre Version, den PoB2-Commit und den Stand des Baums an einer Stelle („About").
- Update-Weg für 0.1: Die App fragt beim Start GitHub nach der neuesten Veröffentlichung und zeigt einen Link, wenn es eine neuere gibt. Kein automatisches Update; das braucht einen Signaturschlüssel und kommt nach dem Start.
- Der Windows-Installer ist nicht signiert; Windows warnt beim ersten Start. Das README sagt das.
- Der Hinweis „nicht mit GGG verbunden" steht schon in der Fußzeile; er kommt zusätzlich in „About" und ins README der Veröffentlichung.

### 8. Feinschliff der Oberfläche

Zwei Pull Requests, jeder mit Bildschirmfotos vorher und nachher.

Telefon-Aufteilung:
- Die Kopfzeile nimmt die halbe Höhe: auf eine Zeile mit Klasse, Aszendenz und Punkten kürzen, der Rest hinter einem Knopf.
- Leerer Streifen über der Kopfzeile; Umbruch je nach Aszendenz; Fußzeile zu hoch.
- Zahlenleiste rechts abgeschnitten: sichtbarer Verlauf als Hinweis aufs Verschieben.

Optimise und Baum:
- Liste der Reihenfolge am Desktop nur 40 % der Höhe.
- Die laufende Zeile für das Ziel „Both" nennt Schaden und Verteidigung getrennt.
- Hinweis, wenn ein ausgeschlossener Knoten einen besseren Vorschlag verhindert hat.
- Weicht die Nachrechnung ab und ist das Ergebnis schlechter als das Build, wird kein Vorschlag gezeigt.
- Neue Knoten im Vorschlag sind in der Übersicht zu dünn gezeichnet.
- Auffällige Werte erklären (Leben 1 bei Chaos Inoculation): ein Satz am Wert, aus dem Namen des Schlüsselknotens.
- Level 1 zeigt 24 Punkte: Ursache klären, dann beheben oder erklären.
- Fehler aus `skills()` zeigen einen Lua-Stapel statt eines Satzes.
- Der Level-Plan bleibt nach „Apply" sichtbar.
- Eigener Test für die Zweige der Aszendenz.

Stand 29. November: beide Teile sind eingespielt (Pull Requests 50 und 55). Der Hinweis auf gemiedene Knoten ist nicht umgesetzt: Die Suche behandelt sie als Wand und kann ohne zweiten Lauf nicht sagen, was sie gekostet haben; er wandert nach M6. Die Höhe der Liste war schon begrenzt.

### 9. KI-Schicht in kleinster Form

Steht auf der Streichliste an erster Stelle. Reihenfolge, damit ein Teil auch allein nützt:

1. Werkzeug-Schnittstelle als eigenes Modul: Build lesen, bewerten, optimieren, Knoten suchen. Sie ruft dieselben Funktionen wie die Oberfläche.
2. MCP-Server am Desktop über diese Schnittstelle.
3. Ziel in Worten und Erklärung des Ergebnisses: braucht ein Modell und kommt nur, wenn 1 und 2 bis zum 7. Dezember fertig sind; sonst M6.

Stand 29. November: Teil 1 ist eingespielt (Pull Request 56). Das Modul `app/src/tools/` bietet `listTools()` und `callTool(name, eingabe)` mit vier Werkzeugen: `get_build`, `search_nodes`, `evaluate_nodes` (höchstens 40 Knoten, rechnet über die Kandidaten-Bewertung des Pools und ändert das Build nicht) und `optimise` (startet die Suche des Knopfes, wartet auf ihr Ende und gibt den Vorschlag zurück; angewendet wird er nur durch den Klick des Spielers). `callTool` wirft nie; Fehler sind ein Satz ohne Lua-Text. Jedes Ergebnis mit Zahlen nennt den PoB2-Commit. `optimise` hat keine Zeitvorgabe, weil die Suche ihr Zeitlimit als feste Größe führt.

Teil 2 ist eingespielt (Pull Request 57). Das Protokoll (MCP, Revision 2025-11-25, auf Wunsch des Clients auch 2025-06-18 und 2025-03-26) liegt in TypeScript in `app/src/tools/mcp.ts`; Rust reicht nur durch: HTTP auf 127.0.0.1, Prüfung von Origin, Token und Größe (1 MiB), Übergabe an die Seite per Ereignis, Antwort per Kommando, 150 Sekunden Frist. Einstellungen und Token stehen in `mcp.json` im Konfigurationsordner der App (nur für den Besitzer lesbar). `poe2-planner --mcp-stdio` ist die Brücke für Claude Desktop. Der Abschnitt „AI assistants“ unter „About“ schaltet den Server ein und kopiert den Befehl für Claude Code und die Einstellung für Claude Desktop; das Token steht nie als Text auf dem Bildschirm. Die Revision 2026-07-28 (zustandslos, mit Kopfzeilen) ist nicht umgesetzt; sie kommt, wenn Clients sie verlangen. Teil 3: Am Desktop übernimmt der Assistent das Ziel in Worten und die Erklärung; das Gespräch in der App selbst bleibt in M6 (dort schon geplant, mit eigenem Schlüssel).

## Zeitplan

| Tage | Inhalt |
|---|---|
| 30. November bis 1. Dezember | Schritte 1 und 2; Feinschliff Telefon-Aufteilung |
| 2. bis 3. Dezember | Schritt 4 (Baum-Modus) und Probe aus Schritt 5 |
| 4. bis 5. Dezember | Schritte 6 und 7; Feinschliff Optimise und Baum; Patchnotizen lesen |
| 6. bis 7. Dezember | Freigabekandidat 0.1.0-rc1, Test auf Windows und Telefon; Schritt 9, soweit Zeit bleibt |
| ab 8. Dezember | Tag X: 1.0-Export einspielen, zweiter Freigabekandidat |

Stand 5. Dezember: Freigabekandidat 1 ist der Probelauf 47513231036 von `release.yml` auf 282a6a2 (ohne Tag); die Testpakete liegen im Pre-Release `preview`. Die Patchnotizen zu 1.0 sind noch nicht da (angekündigt für den 7. Dezember).

Es laufen höchstens zwei Aufträge gleichzeitig. Mechanische Arbeit geht an Agenten; Entwurf, Durchsicht der Bildschirmfotos und die letzte Prüfung bleiben beim technischen Leiter.

## Offen beim Auftraggeber

- Test des Windows-Installers (offen seit M0). Der Freigabekandidat vom 6. Dezember ist der späteste Zeitpunkt.
- Endgültiger Schlüssel für Android. Ein Wechsel des Schlüssels nach der ersten Veröffentlichung erzwingt bei jedem Nutzer eine Neuinstallation. Deshalb muss er vor Version 0.1 feststehen.
- Ein Test der `.build`-Datei im Spiel, sobald der Export steht.
- Ein langer Optimise-Lauf auf dem Telefon mit drei Workern (Speicher).
- Der Server für KI-Assistenten mit Claude Desktop und unter Windows (Schalter unter „About“, Einstellung kopieren, eine Frage zum Build stellen).

## Risiken

| Risiko | Folge | Gegenmaßnahme |
|---|---|---|
| Der 1.0-Export kommt erst am Starttag | kein Test vor der Veröffentlichung | Probe mit erfundenem Export; Ablauf für Tag X steht; Version 0.1 notfalls mit 0.5-Baum und Hinweis |
| PoB2s Exporter für `.build` braucht die Oberfläche | Export nur mit eigenem Schreiber | eigener Schreiber ist für den Baum-Modus ohnehin geplant |
| Speichern von Dateien auf Android hakt | kein `.build` auf dem Telefon | Teilen-Dialog oder Zwischenablage |
| Drei Worker sprengen den Speicher großer Telefone | App stürzt ab | Grenze je Worker aus Schritt 1; im Zweifel zwei Worker |
| Der Feinschliff frisst die Zeit für den Baum-Modus | Starttag ohne brauchbare App | Reihenfolge im Zeitplan: Baum-Modus vor dem zweiten Feinschliff |
