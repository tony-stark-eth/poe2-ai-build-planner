# Meilensteinplan

Stand: 28. November 2026. Ziel: eine erste Version zum Start von Path of Exile 2 1.0 am 11. Dezember 2026.

Grundlage ist der Bericht `reports/PoE2 KI Build Planner Marktanalyse.md` und die Messung in `spikes/pob2-headless/`. Dieser Plan nennt nur Meilensteine. Die Detailplanung je Meilenstein folgt nach der Freigabe in `docs/plan/`.

## Leitentscheidungen

| Thema | Vorschlag | Status |
|---|---|---|
| Hülle | Electron; die Oberfläche bleibt reiner Web-Code, damit die Hülle austauschbar ist | offen, Freigabe nötig |
| Baum | PixiJS 8 auf WebGL2 | Vorschlag |
| Rechenkern | Path of Building 2 ohne Oberfläche in LuaJIT-Prozessen, auf einen Commit festgelegt | gemessen: rund 21 ms je Suchschritt |
| Daten | GGGs Baum-Export und PoB2-Daten werden zur Laufzeit geladen und nicht mitgeliefert | Vorschlag |
| KI | Das Sprachmodell rechnet nie. Es übersetzt Ziele und erklärt Ergebnisse. Die App funktioniert auch ohne | Vorschlag |
| Lizenz | MIT, wie PoB2 und die Browser-Portierungen | offen, Freigabe nötig |
| Einnahmen | Keine. GGGs Richtlinie erlaubt sie grundsätzlich nicht | gesetzt |

## Äußere Termine

| Datum | Ereignis | Sicherheit |
|---|---|---|
| um 4. Dezember | Patchnotizen für 1.0 | laut Maxroll |
| um 8. Dezember | GGGs Baum-Export für 1.0 | Schätzung nach dem Muster von 0.5 |
| 11. Dezember | Start von 1.0; PoB2 mit dem 1.0-Baum | bei 0.5 kam der Baum am Starttag |
| um 17. Dezember | PoB2 mit den 1.0-Gems | bei 0.5 sechs Tage nach dem Start |
| um 24. Dezember | PoB2 mit den 1.0-Unikaten | bei 0.5 dreizehn Tage nach dem Start |

## Meilensteine

### M0 Fundament (bis 29. November)

- [ ] Lizenz und Hülle entschieden
- [ ] Gerüst: Electron, Vite, TypeScript, PixiJS 8; Tests und Lint
- [ ] GitHub Actions baut für Linux und Windows
- [ ] Datenlader: Baum-Export 0.5.5 von GitHub laden, lokal ablegen, Datenstand anzeigen

Fertig, wenn: die App unter Linux startet, die Knotenzahl des geladenen Baums zeigt und die Pipeline ein Windows-Paket erzeugt.

### M1 Baum-Erlebnis (bis 2. Dezember)

- [ ] Alle Knoten, Verbindungen und Symbole zeichnen; Zoom und Verschieben
- [ ] Klasse und Aszendenz wählen; Knoten zuweisen und entfernen
- [ ] Vorschau des kürzesten Pfads mit Punktekosten; laufende Punktesumme
- [ ] Suche über Namen und Stat-Texte; nicht passende Knoten abdunkeln
- [ ] Mehrere Zielknoten möglichst billig verbinden
- [ ] Rückgängig und Wiederholen; Tooltips

Fertig, wenn: der ganze Baum beim Zoomen mit 60 Bildern pro Sekunde läuft (gemessen) und die Pfadsuche durch Tests gedeckt ist.

### M2 Rechenkern (bis 5. Dezember)

- [ ] PoB2 auf festgelegtem Commit beim ersten Start laden
- [ ] Prozess-Gruppe mit LuaJIT: JSON-Schnittstelle, Zeitlimit, Neustart nach einer festen Zahl von Bewertungen (Speicher wächst um etwa 0,6 MB je Schritt)
- [ ] PoB-Code einlesen und ausgeben; Skills und Ausrüstung aus dem eingelesenen Build übernehmen
- [ ] Zahlenleiste (Schaden, Leben, Widerstände) und Knotenstärke als Wärmebild
- [ ] Hinweis, wenn eine Zahl auf nicht unterstützten Modifikatoren beruht

Fertig, wenn: drei Vergleichs-Builds dieselben Zahlen zeigen wie PoB2 selbst und der Durchsatz auf acht Kernen gemessen ist.

### M3 Optimierer „Start ab Level Y" (bis 8. Dezember)

- [ ] Vorhandenes Build übernehmen, Level und freie Punkte festlegen
- [ ] Ziele: Schaden, Verteidigung, ausgewogen; Suchraum eingrenzbar
- [ ] Lokale Suche mit Tauschzügen und Neustarts über die Prozess-Gruppe; Fortschritt und Abbruch
- [ ] Ergebnis als Diff auf dem Baum; Annehmen und Ablehnen je Ast; Zahl je Knoten
- [ ] Reihenfolge der neuen Punkte je Level
- [ ] Mehrere Kandidaten statt eines „besten" Builds

Fertig, wenn: der Optimierer auf drei Vergleichs-Builds in höchstens 60 Sekunden ein besseres Ergebnis liefert als die gierige Wahl nach PoBs Knotenstärke und sich das Ergebnis als PoB-Code in PoB2 nachprüfen lässt.

### M4 1.0-Daten und Auslieferung (8. bis 10. Dezember)

- [ ] 1.0-Baum einspielen, Format anpassen (Juwelenplätze in den Gruppen)
- [ ] Baum-Modus ohne Rechenkern, deutlich gekennzeichnet
- [ ] Export als `.build` für den Build Planner im Spiel (Schema beschaffen)
- [ ] Hinweis „nicht mit GGG verbunden"; Installer für Windows, AppImage für Linux; Update-Weg
- [ ] KI-Schicht in kleinster Form mit eigenem API-Schlüssel: Ziel in Worten, Erklärung des Ergebnisses

Fertig, wenn: ein Freigabekandidat auf einem Windows-Rechner mit dem 1.0-Baum läuft.

### M5 Starttag (11. Dezember)

- [ ] Version 0.1 veröffentlichen
- [ ] PoB2-Stand für 1.0 einspielen, sobald er vorliegt; Datenstand sichtbar machen
- [ ] Fehler vom Starttag beheben

### M6 Nach dem Start (bis etwa 24. Dezember)

- [ ] „Skill Z spielbar machen": Rückwärtsplanung mit Support-Wahl und drei Ausrüstungsstufen
- [ ] Build von null je Klasse; errechneter Level-Zeitstrahl
- [ ] KI-Gespräch ausbauen: Vorschläge im Dialog anpassen

### Später

Budget mit Marktpreisen, Zielregler, Charakterimport über GGGs API, Browser-Fassung.

## Streichreihenfolge bei Zeitnot

1. KI-Schicht (M4)
2. Export als `.build`
3. Suche mit Rechenkern; Ersatz ist eine Zielsuche über gewichtete Stat-Summen
4. Nie gestrichen: Baum, Suche, Pfadfindung, Export als PoB-Code

## Risiken

| Risiko | Folge | Gegenmaßnahme |
|---|---|---|
| 1.0-Baum kommt später als am 8. Dezember oder in geändertem Format | M4 rutscht auf den Starttag | Lader gegen 0.5.5 bauen, Format-Annahmen an einer Stelle bündeln |
| PoB2 braucht nach dem Start Tage für Gems und Unikate | Zahlen fehlen oder sind unvollständig | Baum-Modus; Datenstand und Lücken anzeigen |
| Nur ein Linux-Rechner zur Entwicklung | Fehler unter Windows fallen spät auf | Windows-Paket ab M0 aus der Pipeline; Test durch den Auftraggeber |
| Echte Endgame-Builds rechnen langsamer als das Test-Build | Suche dauert länger als 60 Sekunden | In M2 mit echten Builds messen, Suchraum eingrenzen |
| `.build`-Schema nicht dokumentiert | Export fehlt zum Start | Früh aus PoB2 und dem Forum-Konverter ableiten |
| Lizenz des Baum-Exports fehlt | rechtliche Grauzone | Daten nur nachladen, nichts davon ins Repository |

## Fehlerprotokoll

Noch keine Einträge.
