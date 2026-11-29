# Meilensteinplan

Stand: 28. November 2026. Die Meilensteine, Tauri 2 als Hülle und WebAssembly als Rechenkern hat der Auftraggeber am 28. November freigegeben. Ziel: eine erste Version zum Start von Path of Exile 2 1.0 am 11. Dezember 2026.

Grundlage ist der Bericht `reports/PoE2 KI Build Planner Marktanalyse.md` und die Messung in `spikes/pob2-headless/`. Dieser Plan nennt nur Meilensteine. Die Detailplanung je Meilenstein steht in `docs/plan/` (M0 bis M4).

## Leitentscheidungen

| Thema | Vorschlag | Status |
|---|---|---|
| Hülle | Tauri 2 für Windows, Linux und Android aus einer Codebasis (vorher: Electron, das Android nicht kann). Die Oberfläche bleibt reiner Web-Code | freigegeben am 28. November. Gemessen: Android-Build in Docker, 120 Bilder pro Sekunde auf dem Telefon. Ungetestet: Windows, WebGL unter Linux |
| Android | Läuft mit derselben Codebasis. Vorschau-APK zum Start (M4), Feinschliff der Touch-Bedienung in M7. Regel schon jetzt: keine Funktion hängt allein am Überfahren mit der Maus | Wunsch des Auftraggebers; mit den Meilensteinen freigegeben am 28. November |
| Baum | PixiJS 8 auf WebGL2 | Vorschlag |
| Rechenkern | Path of Building 2 ohne Oberfläche auf Lua 5.2 in WebAssembly, in Web Workers, auf allen Plattformen gleich und auf einen Commit festgelegt. Natives LuaJIT kommt später als Beschleuniger am Desktop hinter derselben Nachrichten-Schnittstelle | freigegeben am 28. November. Gemessen je Suchschritt: 95 ms im Desktop-Browser, 191 ms auf dem Telefon, 20 ms mit LuaJIT; Ergebnisse identisch |
| PoB2-Fork | `tony-stark-eth/PathOfBuilding-PoE2`. Zweig `dev` bleibt Spiegel des Originals, Zweig `planner` ist Original plus kleine Einzel-Commits, die als Pull Request zurückgehen. Vorrang hat ein Shim von außen; in den Fork kommt nur, was anders nicht geht. Die App zeigt Basis-Commit und eigene Patches an | angelegt am 28. November, noch ohne Änderungen |
| Daten | GGGs Baum-Export und PoB2-Daten werden zur Laufzeit geladen und nicht mitgeliefert | Vorschlag |
| KI | Das Sprachmodell rechnet nie. Es übersetzt Ziele und erklärt Ergebnisse. Die App funktioniert auch ohne. Mehrere Zugänge über dieselbe Werkzeug-Schnittstelle: MCP-Server am Desktop (Claude Desktop und andere MCP-Clients, kein Schlüssel nötig) und Gespräch in der App mit eigenem Schlüssel (OpenRouter und andere OpenAI-kompatible Dienste, auch lokale Modelle) | Grundsatz gesetzt; Zugänge Wunsch des Auftraggebers vom 28. November, Reihenfolge ist Vorschlag. Am 29. November entschieden: Der Assistent darf Builds anlegen und bestehende ändern, sobald es die Build-Bibliothek gibt; bis dahin lesen die Werkzeuge nur |
| Lizenz | MIT, wie PoB2 und die Browser-Portierungen. Erwogen und verworfen: PolyForm Noncommercial und AGPL, denn GGGs Richtlinie verbietet Einnahmen ohnehin, auch Dritten | entschieden vom Auftraggeber am 28. November |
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

- [x] Hülle entschieden: Tauri 2 (28. November)
- [x] Lizenz entschieden: MIT (28. November)
- [x] Gerüst: Tauri 2, Vite, TypeScript, PixiJS 8; Tests und Lint
- [x] GitHub Actions baut für Linux, Windows und Android
- [x] Datenlader: Baum-Export 0.5.5 von GitHub laden, lokal ablegen, Datenstand anzeigen
- [x] Test der Oberfläche im Browser ohne Bildschirm (dieser Rechner hat keinen)
- [ ] Pakete auf echten Geräten starten: Android erledigt am 28. November (Startbildschirm mit 5.153 Knoten, aus dem Netz geladen), Windows steht aus

Fertig, wenn: die App im Browser-Test die Knotenzahl des geladenen Baums zeigt und die Pipeline ein Windows-Paket und eine Android-APK erzeugt.

Stand: erfüllt am 28. November mit Pull Request 3. Die Pakete sind gebaut, aber noch auf keinem Gerät gestartet.

### M1 Baum-Erlebnis (bis 2. Dezember)

- [x] Alle Knoten, Verbindungen und Symbole zeichnen; Zoom und Verschieben
- [x] Klasse und Aszendenz wählen; Knoten zuweisen und entfernen
- [x] Vorschau des kürzesten Pfads mit Punktekosten; laufende Punktesumme
- [x] Suche über Namen und Stat-Texte; nicht passende Knoten abdunkeln
- [x] Mehrere Zielknoten möglichst billig verbinden
- [x] Rückgängig und Wiederholen; Tooltips

Fertig, wenn: der ganze Baum beim Zoomen mit 60 Bildern pro Sekunde läuft (gemessen) und die Pfadsuche durch Tests gedeckt ist.

Abnahme am 28. November: Kamerafahrt auf dem Telefon des Auftraggebers (Mali-G715, WebGL, 5.152 Knoten) mit 119,5 Bildern pro Sekunde im Mittel, 79,4 im langsamsten Prozent, längstes Bild 25,1 ms. Die Pfadsuche ist durch Tests gedeckt. M1 ist damit abgenommen; die Messung am Rechner des Auftraggebers steht noch aus.

### M2 Rechenkern (bis 5. Dezember)

- [x] PoB2 auf festgelegtem Commit des Forks beim ersten Start laden (197 Dateien, 24 MB) und lokal zwischenspeichern
- [x] Gruppe von Web Workers mit Lua in WebAssembly: Nachrichten-Schnittstelle, Zeitlimit, Neustart nach einer festen Zahl von Bewertungen (Grenzen für den Neustart noch geschätzt, nicht gemessen)
- [x] PoB2s eigene Lua-Schreibweisen (`+=`, `?.`, `continue`, Kurzform für Funktionen) robust übersetzen: über Token statt zeilenweise; jede Datei des festgelegten Commits muss sich laden lassen (Detailplan `docs/plan/M2-rechenkern.md`)
- [x] Speicher je Worker begrenzen und messen (im Spike 331 MB nach dem Start, 476 MB nach 70 Schritten, 763 MB nach 500): Sammler-Pause 150 ab dem ersten Laden, 476 bis 667 MB statt 763 bis 859 MB; Grenze je Worker aus Gerätespeicher und Worker-Zahl, 763 MiB bis 1 GiB (29. November, Pull Request 54). Offen: langer Lauf auf dem Telefon durch den Auftraggeber
- [x] PoB-Code einlesen und ausgeben; Skills und Ausrüstung aus dem eingelesenen Build übernehmen (seit 28. November auch in der Oberfläche: Code einfügen, Code kopieren)
- [x] Start auf dem Telefon beschleunigen: vorher 17 s bis PoB2 bereit ist und 3,8 s für das erste Laden eines Builds (Desktop 4 s und 0,5 s). 55 % der Zeit kostete das Übersetzen der Schreibweisen, 35 % PoB2s eigener Start, 7 % das Kompilieren. Dateien ohne PoB2s Schreibweisen überspringen jetzt die Übersetzung (31 statt 213 Dateien). Gemessen am 28. November: Desktop 3,9 auf 2,6 s, Telefon des Auftraggebers 17,3 auf 5,9 s (Übersetzen 2,30 s, Kompilieren 0,64 s, PoB2s Start 2,79 s, Dateien aus dem Zwischenspeicher lesen 0,19 s). Das Ziel von höchstens 10 s ist erreicht. Zurückgestellt: übersetzten Text zwischenspeichern (spart bis zu 2,3 s auf dem Telefon) und ein Speicherabbild
- [x] Zahlenleiste (Schaden, Leben, Widerstände) mit Auswahl des Haupt-Skills; rechnet nach jeder Änderung am Baum neu
- [x] Knotenstärke als Wärmebild (über PoB2s billigeren Rechenweg; Schritt 1 im Detailplan zu M3): Schalter „Node value“ mit Schaden oder Verteidigung, grüner Schein je Knoten, Gewinn in Prozent in den Knotendetails; rechnet in Teilen, nächste Knoten zuerst, je Gruppe gleicher Wirkung einmal
- [x] Runic Ward in der Zahlenleiste (nach dem Energieschild, nur wenn über 0). Der Rechenkern liefert dazu die Anforderungen an Stärke, Geschick und Intelligenz und den freien Spirit; beides braucht der Optimierer
- [x] Energieschild in der Zahlenleiste nur, wenn er über 0 liegt (Runic Ward rückt auf dem Telefon ins Bild); das Debug-Feld zeigt die Zeiten des eigenen Starts der App ohne zweiten Start
- [x] Hinweis, wenn eine Zahl auf nicht unterstützten Modifikatoren beruht: Befehl `uncounted` im Rechenkern, Knopf „3 effects not counted“ unter der Zahlenleiste mit Liste (29. November)

Fertig, wenn: drei Vergleichs-Builds dieselben Zahlen zeigen wie PoB2 selbst und der Durchsatz mit mehreren Workern am Desktop und auf dem Telefon gemessen ist.

### M3 Optimierer „Bestes Build für Klasse X ab Level Y" (bis 8. Dezember)

Detailplan: `docs/plan/M3-optimierer.md`.

- [x] Start mit vorhandenem Build: der eingelesene Build ist der Ausgangspunkt; freie Punkte werden vergeben, bis zu 20 belegte Punkte dürfen auf Wunsch umziehen
- [x] Start von null: Klasse, Level und Skill wählen; leerer Baum, Ausrüstung zur Laufzeit aus PoB2s Daten erzeugt (passend zum Level)
- [x] Zur Klasse passende Skills zuerst; Warnung, wenn Skill und Ausrüstung mehr Attribute verlangen, als der Build hat
- [x] Anforderungen erfüllen: der Vorschlag wählt für seine neuen Attributknoten die fehlenden Attribute, damit er im Spiel nutzbar ist (eigene Knoten nur, wenn das nicht reicht)
- [x] Start von null verfeinern: Begleiter und Totems als Hauptskill, Support Gems (Buffs bewusst nicht: sie haben keine Schadenszahl und sind im Dialog ausgegraut)
- [x] Ziele: Schaden, Verteidigung, ausgewogen
- [x] Suchraum eingrenzen: einzelne Knoten festhalten oder ausschließen
- [x] Lokale Suche mit Tauschzügen und Neustarts über die Gruppe von Workern; Fortschritt, Abbruch und „bestes Ergebnis bisher zeigen“
- [x] Ergebnis als Vorschlag auf dem Baum (neue und entfernte Knoten) mit den Zahlen vorher und nachher; Übernehmen als ein Schritt, der sich rückgängig machen lässt
- [x] Annehmen und Ablehnen je Ast; Zahl je Ast
- [x] Reihenfolge der neuen Punkte je Level
- [x] Mehrere Kandidaten statt eines „besten" Builds: eine Suche mit dem ganzen Zeitbudget, ein Archiv hält je Klasse (sicher 100 %, ausgewogen 90 %, mutig 75 % des anderen Werts) den besten Baum; Auswahl im Panel (29. November)

Fertig, wenn: der Optimierer auf drei Vergleichs-Builds in höchstens 60 Sekunden ein besseres Ergebnis liefert als die gierige Wahl nach PoBs Knotenstärke und sich das Ergebnis als PoB-Code in PoB2 nachprüfen lässt. Der Start von null liefert für jede Klasse einen gültigen Baum.

### M4 1.0-Daten und Auslieferung (8. bis 10. Dezember)

Detailplan: `docs/plan/M4-auslieferung.md` (enthält auch die offenen Punkte aus M2 und den Gerätetest aus M0; Beginn am 30. November).

- [x] Wächter für GGGs Baum-Export: prüft alle drei Stunden auf einen neuen Stand, lässt die Baum-Tests dagegen laufen und öffnet ein Issue mit dem Ergebnis (`.github/workflows/watch-tree-export.yml`)
- [ ] 1.0-Baum einspielen, Format anpassen (Juwelenplätze in den Gruppen). Stand 29. November: Probe mit erfundenen Exporten bestanden, der Leser duldet neue Felder und führt Notizen (Pull Request 51); offen ist der echte Export am 11. Dezember
- [x] Baum-Modus ohne Rechenkern, deutlich gekennzeichnet: Liste der Datenstände, Regel „kennt PoB2 den Baum“ aus dem Manifest, Wahl „Game version“, Build je Datenstand (29. November)
- [x] Feinschliff der Oberfläche vor dem Start (Wunsch des Auftraggebers nach dem Gerätetest vom 28. November). Liste aus den Bildschirmfotos: „Import PoB code" liegt auf dem Telefon außerhalb des Sichtbereichs der Zahlenleiste (behoben am 28. November: der Knopf steht auf schmalen Bildschirmen vorn); die Leiste ist rechts abgeschnitten, ohne Hinweis aufs Verschieben; gesperrte Knöpfe „Undo" und „Redo" wirken hervorgehoben (behoben am 28. November); leerer Streifen über der Kopfzeile; Kopfzeile bricht je nach Aszendenz verschieden um; Fußzeile nimmt viel Platz; auffällige Werte (Leben 1) ohne Erklärung. Stand 29. November: Telefon-Aufteilung fertig (Pull Request 50); der Teil „Optimise und Baum“ folgte mit Pull Request 55. Nicht umgesetzt: der Hinweis, dass ein gemiedener Knoten einen besseren Vorschlag verhindert hat (die Suche behandelt gemiedene Knoten als Wand und kennt ihren Preis nicht ohne zweiten Lauf; nach M6). Offen beim Auftraggeber: ob der leere Streifen über der Kopfzeile auf dem Telefon weg ist
- [ ] Export als `.build` für den Build Planner im Spiel. Das Schema ist öffentlich (JSON, „Version 1 (Experimental)", GGGs Entwicklerseite); das Spiel liest solche Dateien nur ein. Weg: PoB2s eigenen Exporter über den Rechenkern aufrufen (`src/Modules/BuildExportPoE2.lua`, schon in der Dateiliste); im Baum-Modus ohne Rechenkern ein eigener Schreiber aus den Text-Kennungen des Baum-Exports. Stand 29. November: Knopf „Export for the game“ mit dem Rechenkern fertig (Pull Request 49), der eigene Schreiber ist gebaut; sein Knopf im Baum-Modus folgte mit Pull Request 53; offen ist der Test im Spiel durch den Auftraggeber
- [x] Hinweis „nicht mit GGG verbunden"; Installer für Windows, AppImage für Linux; Update-Weg: Hinweis in Fußzeile, „About“ und Veröffentlichungstext; ein Tag `v*` baut alle Pakete mit Prüfsummen in einen Entwurf; Update-Hinweis mit Link (29. November, Pull Request 52). Noch kein Tag gesetzt
- [ ] Android-APK als Vorschau. Fester Vorschau-Schlüssel seit 28. November in der Pipeline; den endgültigen Schlüssel für Veröffentlichungen legt der Auftraggeber fest und verwahrt ihn
- [x] KI-Schicht in kleinster Form: Werkzeug-Schnittstelle (Build lesen, bewerten, optimieren, Knoten suchen; Pull Request 56) und MCP-Server am Desktop (Pull Request 57): aus, bis der Spieler ihn unter „About“ einschaltet; nur 127.0.0.1, Zugangs-Token, Origin-Prüfung; Brücke `--mcp-stdio` für Programme, die nur Programme starten. Getestet mit Claude Code über HTTP und über die Brücke. Das Ziel in Worten und die Erklärung des Ergebnisses übernimmt am Desktop der Assistent über diesen Server; das Gespräch in der App selbst steht in M6. Offen beim Auftraggeber: Claude Desktop und Windows

Fertig, wenn: ein Freigabekandidat auf einem Windows-Rechner mit dem 1.0-Baum läuft.

### M5 Starttag (11. Dezember)

- [ ] Version 0.1 veröffentlichen
- [ ] PoB2-Stand für 1.0 einspielen, sobald er vorliegt; Datenstand sichtbar machen
- [ ] Fehler vom Starttag beheben

### M6 Nach dem Start (bis etwa 24. Dezember)

- [ ] Knoten ohne Verbindung (Juwelen mit Wirkung im Umkreis) bearbeitbar machen; bisher nur angezeigt und mitgerechnet (am 29. November aus M2 hierher verschoben: geringer Nutzen vor dem Start, die Regeln können sich mit 1.0 ändern)
- [ ] „Skill Z spielbar machen": Rückwärtsplanung mit Support-Wahl und drei Ausrüstungsstufen. Vorgezogen am 29. November (Pull Request 58): drei Ausrüstungsstufen (Starter, Typical, Strong) für Builds aus „New build“, wählbar im Dialog und später umschaltbar unter den Zahlen. Am selben Tag (Pull Request 60): Support Gems abwählen, die App wählt neu. Detailplan: `docs/plan/M6-skill-z.md`. Klassen zum Skill vergleichen: gemessen und vorerst nicht gebaut (Abstände an der Spitze kleiner als die Streuung und als die Wirkung des Aufstiegs; Zahlen im Detailplan). Support Gems werden nach Optimise neu gewählt (Pull Request 62). Die Suche endet mit Aufstieg nicht mehr zu früh (Pull Request 63). Neuer Detailplan für Regelpaket und Level-Leitfaden (Idee des Auftraggebers): `docs/plan/M6-regelpaket.md`. Regelpaket geliefert (Pull Request 64): Regeln aus PoB2 zur Laufzeit (`rules`, `skillRules`, MCP-Tools `get_rules` und `get_skill_rules`) und die handgepflegte Faktendatei für 0.5.5 mit Prüfsummen; fester Ablauf für jede neue Saison im Detailplan. Stützpunkte, Engine-Teil (Pull Request 65): Kommando `checkpoint` rechnet einen Build auf einem Level mit Teilbaum, passender Ausrüstung und neu gewählten Support Gems. Reihenfolge der Punkte und reiner Teil des Leitfadens (Pull Request 66): `orderWholeTree` ordnet alle Punkte eines Baums vom Klassenstart an (5 bis 15 Sekunden, jeder Teilbaum nachgerechnet); `assembleGuide` und `guideText` bauen aus fertigen Eingaben das Datenmodell und den Markdown-Text. Ablauf mit der Engine (Pull Request 67): `makeGuide` rechnet Regeln, Reihenfolge und Stützpunkte und baut den Leitfaden; gemessen an einer Infernalist-Witch mit Raging Spirits (zwei Läufe bytegleich, 40 bis 45 Sekunden unter Node, Ziel 30). Resistenz-Abzug je Akt in den Stützpunkten (Pull Request 68). Eigener PDF-Schreiber für den Leitfaden, noch ohne Knopf (Pull Request 69). Leitfaden in der App-Sitzung und MCP-Tool `get_guide`, Stützpunkte auf alle Helfer verteilt, noch ohne Ansicht (Pull Request 71). Ansicht „Leveling guide“ mit Fortschritt und Abbruch, aufklappbaren Abschnitten, „Copy as text“ und „Save as PDF“; Optimise wartet, solange ein Leitfaden läuft (Pull Request 73). Offen: Leitfaden (Ausrüstung, Text für Gelegenheitsspieler glätten, nach `docs/plan/M6-regelpaket.md`), die Suche soll alle Punkte ausgeben (sie hört auf, wenn nichts mehr den Schaden hebt), ein bestimmtes Support Gem von Hand wählen, Level-Zeitstrahl
- [ ] Begleit-Skills (Befund vom 29. November, Anstoß des Auftraggebers): Die App plant bisher genau einen Skill. Gute Builds und Guides führen neben dem Haupt-Skill weitere Skills (Flüche, Buffs mit Spirit-Reservierung, Hilfs-Skills). Der durchgespielte Anwendungsfall über MCP („Baue mir das beste Build für Raging Spirits Infernalist“, Sonnet und Opus) zeigt: Beide Modelle liefern nur den Baum; `get_build` zeigt weder Support Gems noch Ausrüstung noch Skills; kein Werkzeug rechnet Support Gems oder Zweit-Skills. Schritte: (1) Messung, welche Zweit-Skills PoB2 beim Haupt-Skill mitrechnet; (2) `get_build` zeigt Skills, Support Gems und Ausrüstungsstufe; (3) `createBuild` und `checkpoint` wählen Begleit-Skills deterministisch nach gemessenem Gewinn (Fluch-Limit, Spirit); (4) Werkzeug „was wäre wenn“ für Support Gems und Skills; (5) der Leitfaden nennt sie je Stützpunkt, mit einem Abschnitt „How to play“: die Rolle jedes Skills (Schaden, Auslöser, Fluch, Dauer-Buff) und die Reihenfolge beim Spielen, aus PoB2s Skill-Daten abgeleitet und als abgeleitet benannt, weil PoB2 keine Abfolge rechnet; der Assistent erklärt sie auf dieser Grundlage. Plan: `docs/plan/M6-regelpaket.md`, Schritt 8
- [ ] Bestes Build je Klasse ganz ohne Vorgaben: Skills und Supports automatisch wählen und vergleichen (PoB2 hat die 1.0-Gems erst um den 17. Dezember); errechneter Level-Zeitstrahl
- [ ] Build-Bibliothek und schreibender Assistent (Entscheidung des Auftraggebers vom 29. November): mehrere Builds mit Namen speichern, öffnen, kopieren, umbenennen, löschen, am PC und am Telefon; der Assistent darf Builds anlegen und bestehende ändern (zum Beispiel „bestes Build für Raging Spirits mit Infernalist“ samt Leitfaden). Schutz statt Verbot: nie still überschreiben, jede Änderung in der App sichtbar und rückgängig zu machen, kein Löschen durch den Assistenten. Detailplan: `docs/plan/M6-bibliothek.md`. Erledigt: Schritt 1, Speicher und Übernahme des einen Builds, ohne sichtbare Änderung (Pull Request 70); Schritt 2, die Liste: öffnen ohne Neuladen, umbenennen, kopieren, löschen mit Rückgängig, „New build“ und Import legen Einträge an, der Hauptskill wird gespeichert (Pull Request 72). Offen: schreibender Assistent (Schritt 3)
- [ ] Gespräch in der App mit eigenem Schlüssel: OpenRouter und andere OpenAI-kompatible Dienste, auch lokale Modelle, auch auf Android; Vorschläge im Dialog anpassen
- [ ] Natives LuaJIT als Beschleuniger am Desktop (im Spike viermal schneller als WebAssembly)

### M7 Android-Feinschliff (nach M6, Termin offen)

- [ ] Baum mit Touch: Tooltips ohne Überfahren, große Trefferflächen, Aufteilung für schmale Bildschirme
- [ ] Rechenlast ans Gerät anpassen: Zahl der Worker, Suchraum, Speichergrenze
- [ ] Veröffentlichung: APK über GitHub Releases, Play Store prüfen

Fertig, wenn: Baum, Suche, Pfadfindung und Optimierer auf einem Android-Telefon ohne Maus vollständig bedienbar sind.

### Später

Budget mit Marktpreisen, Zielregler, Charakterimport über GGGs API, Browser-Fassung (teilt den WebAssembly-Weg mit M7).

## Streichreihenfolge bei Zeitnot

1. KI-Schicht (M4)
2. Android-Vorschau zum Start
3. Export als `.build`
4. Start von null in M3; Ersatz ist der Start mit eingelesenem Build
5. Suche mit Rechenkern; Ersatz ist eine Zielsuche über gewichtete Stat-Summen
6. Nie gestrichen: Baum, Suche, Pfadfindung, Export als PoB-Code

## Risiken

| Risiko | Folge | Gegenmaßnahme |
|---|---|---|
| 1.0-Baum kommt später als am 8. Dezember oder in geändertem Format | M4 rutscht auf den Starttag | Lader gegen 0.5.5 bauen, Format-Annahmen an einer Stelle bündeln |
| PoB2 braucht nach dem Start Tage für Gems und Unikate | Zahlen fehlen oder sind unvollständig | Baum-Modus; Datenstand und Lücken anzeigen |
| Nur ein Linux-Rechner zur Entwicklung | Fehler unter Windows fallen spät auf | Windows-Paket ab M0 aus der Pipeline; Test durch den Auftraggeber (zugesagt am 28. November) |
| Echte Endgame-Builds rechnen langsamer als das Test-Build | Suche dauert länger als 60 Sekunden | In M2 mit echten Builds messen, Suchraum eingrenzen |
| `.build`-Schema nicht dokumentiert | Export fehlt zum Start | Früh aus PoB2 und dem Forum-Konverter ableiten |
| Lizenz des Baum-Exports fehlt | rechtliche Grauzone | Daten nur nachladen, nichts davon ins Repository |
| Eigener PoB2-Fork läuft dem Original davon, das um den Start herum täglich Daten nachliefert | Zahlen veralten oder weichen von PoB2 ab | Patches klein halten und früh zurückgeben; `planner` regelmäßig auf das Original setzen und PoB2s eigene Tests laufen lassen |
| Suche in WebAssembly ist viermal langsamer als mit LuaJIT, auf dem Telefon zehnmal | weniger Kandidaten je Minute, schwächere Ergebnisse | Suchraum eingrenzen, mehrere Worker; LuaJIT als Beschleuniger am Desktop in M6 |
| PoB2 führt weitere Lua-Schreibweisen ein, die nur sein LuaJIT kennt | Rechenkern in WebAssembly lädt nicht mehr | Parser erweitern statt zeilenweise umschreiben; der Abgleich-Workflow lädt jeden neuen Stand testweise in WebAssembly |
| WebGL in WebKitGTK (Tauri unter Linux) ungetestet, Windows ungetestet | Baum ruckelt oder startet nicht | Test durch den Auftraggeber; dieselbe Oberfläche läuft notfalls im Browser |

## Fehlerprotokoll

| Datum | Fehler | Lösung |
|---|---|---|
| 28. November | Tauri 2 lehnt Unterstriche in der App-Kennung ab | Kennung mit Bindestrichen: `io.github.tony-stark-eth.poe2planner` |
| 28. November | Ein Hintergrundauftrag mit eigener Arbeitskopie bekam das übergeordnete Homeserver-Repository statt dieses Repositorys | Arbeitskopie selbst mit `git worktree add` anlegen und dem Auftrag den Pfad nennen |
| 28. November | Tests des Rechenkerns unter Node fielen einmal aus (10 von 122), als der Rechner stark ausgelastet war: Aufrufe zehnmal langsamer, danach fehlten die Waffenset-Punkte nach Ausgeben und Einlesen. Zwei weitere Läufe waren grün | Ursache gefunden am 28. November, zwei Fehler übereinander. Erstens: PoB2 fängt Fehler je Bild ab und zeigt sie nur als Meldung; unsere Befehle sahen nicht nach und gaben alten oder halb gebauten Stand zurück. Jetzt schlägt jeder Befehl mit PoB2s Meldung fehl, der Worker wird ersetzt. Zweitens der Auslöser: PoB2s `copyTableSafe` schreibt beim Kopieren eines Attributknotens in das Original zurück; der Speicher vervierfacht sich dann mit jedem Laden, in etwa der Hälfte der Starts, bis 4 GB voll sind („not enough memory"). Mit der Last des Rechners hatte es nichts zu tun. Behoben durch eine berichtigte Kopierfunktion von außen (`api.lua`). Nachtrag vom selben Tag: die erste Fassung wirkte nicht, weil PoB2 die Funktion beim eigenen Start neu definiert und unsere dabei überschrieb; Test und CI waren nur zufällig grün (der Fehler tritt nicht in jedem Start auf). Aufgefallen bei den Messungen zu M3. Jetzt wird die berichtigte Funktion in dem Moment eingesetzt, in dem PoB2 seine definiert; ein Test prüft ohne Zufall, welche Funktion aktiv ist und dass kein Baumknoten beschrieben wurde. Unter LuaJIT schreibt PoB2 ebenfalls ins Original, der Speicher wächst dort aber nicht. Kandidat für einen Pull Request an PoB2 |
| 28. November | Optimierer am echten Rechenkern: „node is already allocated“ und Punktezähler über dem Maximum; Knoten außerhalb des Builds der App (ohne Verbindung belegt, Waffenset, geschenkt) galten der Suche als frei oder verschiebbar | solche Knoten sind für die Suche gesperrt oder fest; Punktgrenzen aus den freien Punkten der Kopfzeile; Probelauf am echten Rechenkern vor jedem Merge der Suche |
| 28. November | „Undo“ stellte die Zahlen nicht wieder her, wenn ein Waffenset-Knoten entfernt worden war: `setTree` bekam die Waffensets nicht mit | die Waffensets des Imports gehen bei jedem `setTree` mit; Test in `session.test.ts`, Nachstellung am echten Rechenkern |
| 28. November | Android verweigert das Update einer APK mit anderer Debug-Signatur; jeder Pipeline-Lauf signiert anders | fester Vorschau-Schlüssel in der Pipeline seit 28. November; einmal noch deinstallieren, danach klappen Updates |
| 28. November | „No better tree found“ auf einem Build mit zwei Waffensets: feste Knoten außerhalb des Build-Zustands ließen die Suche jeden Baum verwerfen; außerdem baute die Suche Äste an Waffenset-Knoten, die PoB2 nicht verbindet (angezeigter Gewinn zu hoch) | feste Knoten zählen nur, wenn der Zustand sie hält; Waffenset-Knoten sind für die Suche Wände; Probelauf am Build des Auftraggebers gegen `setTree` |
| 29. November | Telefon-Test: Suche lief 65 s statt 30 s (Knotenwerte vor der Zeitgrenze); Vorschlag entfernte einen Keystone (Life 1 → 1.536); `evaluate` rechnete den Schaden eines entfernten Skill-Knotens weiter mit (angezeigter Gewinn zu hoch) | Grenze zählt ab dem Antippen (45 s); gehaltene Keystones und Skill-Knoten sind fest; offen: Engine lehnt solche Kandidaten ab, Vorschlag wird mit `setTree` nachgerechnet |
| 29. November | `evaluate` wich in zwei Klassen von `setTree` ab (Skill gewährende Knoten; Knoten an unverbundenen Knoten) | Messung über alle Knoten von vier Builds; die Engine verweigert beide Klassen; jeder Vorschlag wird vor der Anzeige mit `setTree` nachgerechnet |
