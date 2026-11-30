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
| Maßstab und Freigaben | Am 11. Dezember erzeugt die App einen Leitfaden, der den besten öffentlichen Guides entspricht. Produktumfang, Reihenfolge und handgepflegte Faktendateien je Spielversion entscheidet der CTO selbst und berichtet danach; eine Idee des Auftraggebers kommt zuerst ins Zielbild, dann in einen Detailplan, dann in die Umsetzung | Auftraggeber am 29. November („Frag nicht mehr, du darfst alles“, „erst planen“). Unberührt: keine Sperre fremder Seiten umgehen, keine fremden Texte kopieren |

## Äußere Termine

| Datum | Ereignis | Sicherheit |
|---|---|---|
| um 4. Dezember | Patchnotizen für 1.0 | laut Maxroll |
| um 8. Dezember | GGGs Baum-Export für 1.0 | Schätzung nach dem Muster von 0.5 |
| 11. Dezember | Start von 1.0; PoB2 mit dem 1.0-Baum | bei 0.5 kam der Baum am Starttag |
| um 17. Dezember | PoB2 mit den 1.0-Gems | bei 0.5 sechs Tage nach dem Start |
| um 24. Dezember | PoB2 mit den 1.0-Unikaten | bei 0.5 dreizehn Tage nach dem Start |

Folge (unabhängige Durchsicht vom 29. November, `docs/plan/M5-starttag.md`): Am 11. Dezember gibt es für 1.0 keinen gerechneten Leitfaden. Bewiesen wird die Qualität des Leitfadens bis dahin an 0.5.5; für 1.0 folgt die App den Terminen oben, Zeile für Zeile mit einer eigenen Veröffentlichung. Das Muster „Baum am Starttag“ stützt sich auf einen Fall (bei 0.4 kam er laut Durchsicht drei Tage später). Einfrieren am 6. Dezember abends, Version 0.1.0 am 8. Dezember für 0.5.5, der Starttag ist nur noch eine Daten-Veröffentlichung.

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

### M4b Level-Leitfaden und Assistent (bis 10. Dezember)

Am 29. November aus M6 vorgezogen. Maßstab des Auftraggebers: Am 11. Dezember erzeugt die App einen Leitfaden von Level 1 bis 100, der den besten öffentlichen Guides entspricht und einem Gelegenheitsspieler Spaß macht; fest und wiederholbar für 0.5.5, für 1.0 und für jede Saison danach. Zielbild, Reihenfolge und Detailpläne: `docs/plan/M6-regelpaket.md` (Leitfaden) und `docs/plan/M6-bibliothek.md` (Liste der Builds, schreibender Assistent). Die Dateien behalten ihren Namen.

- [x] Annahmen für neue Builds: drei Ausrüstungsstufen (Starter, Typical, Strong), wählbar im Dialog und später umschaltbar (Pull Request 58); Support Gems abwählen, die App wählt neu (Pull Request 60); Support Gems werden nach Optimise neu gewählt (Pull Request 62)
- [x] Regelpaket: Regeln aus PoB2 zur Laufzeit (`rules`, `skillRules`, MCP-Tools `get_rules` und `get_skill_rules`) und die handgepflegte Faktendatei zur Kampagne für 0.5.5 mit Prüfsummen; fester Ablauf für jede neue Saison (Pull Request 64)
- [x] Stützpunkte: `checkpoint` rechnet einen Build auf einem Level mit Teilbaum, passender Ausrüstung und neu gewählten Support Gems (Pull Request 65), mit dem Resistenz-Abzug des Akts (Pull Request 68)
- [x] Reihenfolge aller Punkte vom Klassenstart an: `orderWholeTree`, jeder Teilbaum nachgerechnet (Pull Request 66)
- [x] Leitfaden erzeugen: `makeGuide` rechnet Regeln, Reihenfolge und Stützpunkte; zwei Läufe sind bytegleich (Pull Request 67); in der App-Sitzung und als MCP-Tool `get_guide` (Pull Request 71)
- [x] Leitfaden lesen und mitnehmen: Ansicht „Leveling guide“ mit Fortschritt, „Copy as text“ und „Save as PDF“ aus dem eigenen PDF-Schreiber (Pull Requests 69 und 73); Format 2 erzählt die Reihenfolge über die großen Knoten (Pull Request 74)
- [x] Liste der Builds: mehrere Builds speichern, öffnen, umbenennen, kopieren, löschen mit Rückgängig, am PC und am Telefon (Pull Requests 70 und 72)
- [x] Angenommene Ausrüstung trägt Element-Widerstände (Pull Request 76): je Rüstungs- und Schmuckteil Suffixe für Feuer, Kälte, Blitz reihum (Starter und Typical eins, Strong zwei; die letzten Teile eins mehr, damit alle drei Elemente gleich hoch stehen). Typical: 64 Prozent bei Level 60, 77 bei Level 100; vorher stand jeder neue Build auf der nackten Strafe
- [x] Begleit-Skills wählen (Schritt 8, Teile 1 und 2; Befund vom 29. November, Anstoß des Auftraggebers): Die App plant bisher genau einen Skill; gute Builds führen Flüche, Marks und Buffs mit Spirit. Der durchgespielte Anwendungsfall über MCP („Baue mir das beste Build für Raging Spirits Infernalist“, Sonnet und Opus) lieferte nur den Baum. Die Messung ist erledigt; `createBuild` und `checkpoint` wählen nach gemessenem Gewinn (Fluch- und Mark-Limit, Spirit, keine höheren Attribut-Anforderungen), die App und `get_build` zeigen Skills, Support Gems und Ausrüstungsstufe. Engine-Teil fertig (Pull Request 77, Schalter `companions`, noch aus; `setCompanions` zum Weglassen): Arc bekommt Archmage, Elemental Weakness und Voltaic Mark, Raging Spirits Pain Offering und Vulnerability, der Mercenary nur Sniper's Mark (für Flüche fehlt ihm Intelligenz). Teil 2 fertig (Pull Request 78): Die App schaltet die Auswahl bei „New build“ ein (Kästchen, Standard an), zeigt die Zeile „Helper skills“ mit Rolle, Gewinn und Spirit, lässt einen Skill weglassen und zurückholen, speichert das mit dem Build und wählt nach „Apply“ neu; `get_build` nennt Support Gems, Gem-Level, Ausrüstungsstufe, Begleit-Skills und abgelehnte Kandidaten. Mit der echten Engine im Browser abgenommen (Arc: 1.694 auf 3.235 Schaden; etwa 3 Sekunden mehr je neuem Build). Offen für Teil 3: Die Stützpunkte des Leitfadens rechnen noch ohne Begleit-Skills; `get_skill_rules` nennt die Rolle noch nicht
- [x] Spielweise im Leitfaden (Schritt 8, Teil 3): Begleit-Skills je Stützpunkt und der Abschnitt „How to play“ mit der Rolle jedes Skills und der Reihenfolge beim Spielen, aus PoB2s Skill-Daten abgeleitet und als abgeleitet benannt. Fertig (Pull Request 79): jeder Stützpunkt rechnet mit den Begleit-Skills und nennt sie („New here“, „No longer“), „How to play“ in fester Reihenfolge der Rollen mit PoB2s Beschreibung, Format 3; `get_skill_rules` nennt Rolle und Beschreibung. Der letzte Stützpunkt gleicht dem Build in der App nach „Apply“. Der Leitfaden braucht auf einer Engine 71 statt 37 Sekunden
- [x] Stützpunkte folgen der Kampagne (selbst gefunden am 29. November; fertig mit Pull Request 80: `checkpoint` nimmt `questsUpTo`, Spirit 30 nach Akt 1, 60 ab Akt 3, 100 ab Level 70; Format 4): PoB2 zählt alle Quest-Belohnungen als erhalten. Der Leitfaden zeigt deshalb schon nach Akt 1 Spirit 100 und wählt einen Buff für 60 Spirit, den der Spieler dort nicht tragen kann. `checkpoint` soll die Quest-Belohnungen nach Gebietslevel ein- und ausschalten (PoB2s Einstellungen „Quest Rewards“; die Gebietslevel kennt das Regelpaket schon)
- [ ] Ausrüstung im Leitfaden, welcher Platz zuerst (Schritt 5 A): je Stützpunkt der Gewinn je Platz, aus der Engine. Messung vom 29. November: Die nächste Stufe bringt über Level 60 fast nichts; es zählt, welcher Wert fehlt. Die Plätze werden deshalb nach dem Gewinn ihrer Werte geordnet (Detailplan Schritt 5)
- [x] Ausrüstung im Leitfaden, welche Werte je Platz (Schritt 5 B): Kette der wichtigsten Werte je Platz und eine Prüfzeile, ob die Widerstände am Limit stehen. Entscheidung vom 29. November nach der Messung: Die Engine misst je Teil, was jeder mögliche Wert bringt (10 Millisekunden je Wert, 3 Sekunden je Build), und wählt danach die Werte der angenommenen Ausrüstung; die bisherige Vorlage trägt außerhalb der Waffe kaum Schadens-Werte. Was der Leitfaden empfiehlt, ist dann das, womit gerechnet wurde. Engine-Teil fertig mit Pull Request 82 (`gearPlan`, `ranking`, `gearCheck`, `picks` je Stufe); offen ist der Block „Gear“ im Leitfaden. Block fertig mit Pull Request 95 (30. November): Abschnitt „Gear“ nach dem letzten Schritt mit bis zu sechs Prioritäten (gemessener Gewinn je Wert), je Platz „Look for“ und „Also assumed“, Prüfzeilen der Widerstände; in Ansicht, Text, PDF und in der Zusammenfassung von `get_guide`; `GUIDE_FORMAT` 5. Offen bleibt der Weg zur Ausrüstung (Crafting-Fakten) als eigener Punkt
- [ ] Hinter den Start gelegt (Durchsicht vom 29. November: von Hand für 0.5.5 gepflegt und mit 1.0 überholt): Weg zur Ausrüstung (Schritt 9, Wunsch des Auftraggebers vom 29. November): dem Gelegenheitsspieler sagen, wie er an die wichtigsten Werte kommt. Erste Fassung aus PoB2s Daten (Basen, Item-Level, Stufen der Werte) und einer handgepflegten Faktendatei zu den Crafting-Währungen (freigegeben am 29. November). PoB2 kennt keine echten Wahrscheinlichkeiten. Geklärt am 29. November: poe2db hat für PoE2 keine echten Gewichte (in den Tabellen steht überall 1; die Seite sagt, Gewichte seien aus den Spieldateien nicht zu holen, und verweist auf eine Schätzung der Community aus dem Recombinator, den es seit 0.5.0 nicht mehr gibt). Der Auftraggeber würde poe2db mit Nennung in den Credits nutzen; es gibt dort nur nichts zu holen. Der Leitfaden nennt deshalb keine Prozentzahl, sondern Basen, Item-Level, die Zahl der Mitbewerber und was die Währungen tun; dazu je empfohlenem Stück ein Link, der das Item in Craft of Exile öffnet (die Seite erlaubt das ausdrücklich; dort stehen geschätzte Chancen; Hinweis des Auftraggebers). Ein Entwurf der Faktendatei liegt vor und wird vor der Übernahme gegen die Quellen gelesen
- [ ] Hinter den Start gelegt (Durchsicht vom 29. November): „What changes here“ je Stufe; Reihenfolge und Attribut-Anforderungen der Support Gems
- [ ] Die Suche vergibt alle Punkte (sie hört bisher auf, wenn nichts mehr den Schaden hebt); „New build“ auf niedrigem Level rechnet mit dem Abzug des Akts
- [x] Schreibender Assistent (Bibliothek, Schritt 3): Der Assistent legt Builds an und ändert bestehende (zum Beispiel „bestes Build für Raging Spirits mit Infernalist“ samt Leitfaden). Schutz statt Verbot: nie still überschreiben, jede Änderung in der App sichtbar und rückgängig zu machen, kein Löschen durch den Assistenten (Pull Request 81: sechs neue Werkzeuge, gespeicherte Stände, Hinweis mit „Undo“, Marke in der Liste)
- [ ] Bestes Build für Klasse x über den Assistenten (Hauptziel, Festlegung vom 29. November): `rank_skills` misst alle nutzbaren Skills einer Klasse auf Level y in der Engine; ein Werkzeug „was wäre wenn“ für Skill, Support Gems und Begleit-Skills; Abnahme ist wörtlich der Satz „Mach das beste Build für Klasse x ab Level y“ mit Claude Desktop, Block für Block verglichen mit einem guten öffentlichen Guide. Das Modell urteilt, jede Zahl rechnet die Engine. Detailplan: `docs/plan/M6-bestes-build.md`. Erste Abnahme am 29. November gelaufen (Befunde im Plan); Teile A (lesbare Antworten, Art der Schadenszahl) und B (`rank_skills`) fertig mit Pull Request 83; Brücke als fester Test und zweite Abnahme fertig mit Pull Request 86 (Befunde im Plan); dritte Abnahme mit `best_build` am 30. November (Ablauf bestanden, wenn das Ergebnis vorliegt; der erste Lauf scheiterte an der Wartezeit von 18 Minuten, Hinweis in der Antwort mit Pull Request 99; daraus neu: Ergebnis je Klasse vorab rechnen); offen: ein Build, eine Rechnung (`docs/plan/M6-ein-build.md`), Vergleich über Skill und Aufstiegsklasse in einem Aufruf, Vergleich gegen einen öffentlichen Guide
- [ ] Abnahme: den Anwendungsfall als Spieler durchspielen (App und Assistent über MCP) und den erzeugten Leitfaden Block für Block gegen einen guten öffentlichen Guide legen; Lücken zurück in diesen Plan
- [x] Feste Regel „bestes Build für Klasse“ in der App, ohne Modell (Durchsicht, Befunde 2, 3 und 5): Kandidaten aus der Rangliste, abgewertet nach dem, was ein Skill braucht (PoB2s Skill-Daten zur Laufzeit), dann bauen, optimieren und über Skill und Aufstiegsklasse vergleichen; Vergleichs-Builds werden nicht gespeichert. Als Werkzeug für den Assistenten (er erklärt und darf mit Begründung abweichen) und als Knopf in der App, damit das Hauptziel auch auf dem Telefon geht. Die Rangliste läuft einmal je Spielversion, mit Fortschritt, und bleibt gespeichert. Erster Teil mit Pull Request 89 (30. November): Die Engine sagt zu jedem Skill, was er braucht und wie er Gegner erreicht (`skillUse`), und die Werkzeuge `rank_skills` und `get_build` geben es weiter. Fertig mit Pull Request 94 (30. November): Regel in `app/src/best/`, Knopf im Dialog „New build“, Werkzeug `best_build`, Plan und Messung in `docs/plan/M6-feste-regel.md`. Witch: Firestorm als Infernalist (638.826 Schaden, 13.893 EHP), zweimal dieselben neun Zeilen; erster Lauf etwa 18 Minuten am Desktop. Offen (im Plan): Dauer auf dem Telefon, fehlgeschlagene Zeilen noch einmal versuchen, Zahl aller Diener für angepasste Builds aus der Engine, dritte Abnahme mit echtem Assistenten
- [x] Bestes Build je Klasse vorab gerechnet (`docs/plan/M6-vorab.md`): Ein Workflow rechnet die feste Regel je Klasse und legt das Ergebnis auf GitHub Pages; die App holt es vor dem Rechnen (etwa 20 s statt etwa 20 Minuten). App, Export und Workflow sind mit Pull Request 106 gemergt. Der erste echte Lauf (30. November) hat alle acht Klassen veröffentlicht; eine frische App übernimmt jede in 13 bis 22 s. Der Workflow prüft das nach jedem Veröffentlichen selbst (Pull Request 107).
- [ ] Sieger der festen Regel gegen das, was Spieler spielen (`docs/plan/M6-sieger-pruefung.md`): Die Kandidatenlisten aller acht Klassen wurden gegen öffentliche Listen gelesen. Befund: Die Regel stellte jeden Skill mit einem Eintrag in `needs` zur Seite (64 von 162), darunter alle Speer-Skills der Huntress und Sunder beim Warrior. Gemessen an 76 Skills: Die Zahl von PoB2 ist immer der einfache Einsatz. Regelversion 6 (Pull Request 109): Zur Seite stellt nur noch, was den Einsatz verhindert (`GATE_NEEDS`); die anderen Codes reisen als Hinweis `gains` mit. Leitfaden-Format 12. Ergebnis von Version 6 gelesen: Warrior, Mercenary und Druid decken sich in der Aufstiegsklasse mit den öffentlichen Listen; Rain of Arrows und Firestorm gewannen vier Klassen, weil PoB2 bei Regen-Skills jeden Einschlag als Treffer am selben Gegner zählt. Regelversion 7 (Pull Request 110): Die vier Regen-Skills stehen über die Faktenliste zur Seite; Leitfaden-Format 13. Offen: Ergebnis von Version 7 lesen und nachtragen; der Monk-Sieger (Flicker Strike, Invoker) deckt sich nicht mit den Listen. Kombinationen aus mehreren Skills (Twister, „cast on crit“) kann die Regel nicht bewerten.
- [x] Skill-Wechsel beim Leveln, kleinste Fassung (`docs/plan/M6-skill-wechsel.md`; Pull Request 98, 30. November): Der Leitfaden wählt durch Messung Übergangs-Skills, bis der Hauptskill nutzbar ist, rechnet die Schritte davor mit ihnen und zeigt die Liste „Skills while leveling“. Dazu der Befund: Ab welchem Level ein Skill nutzbar ist, steht in PoB2 als Gem-Stufe (`Tier`); die Engine liest es jetzt dort, vorher galt jeder Skill ab Level 0. Folge: Hilfs-Skills unter ihrer Gem-Stufe fallen weg, manche Schadenszahlen sinken (beste Witch 562.300 statt 638.826, gleicher Baum). Offen: Messungen werden nicht gespeichert; Treffer-Zahl und Zahl je Diener sind nicht vergleichbar
- [ ] Rückmeldung des Auftraggebers vom 30. November (`docs/plan/M6-rueckmeldung.md`), geht vor allem anderen. Teil A, Fortschritt: fertig mit Pull Request 100 (Schritt-Meldung der Engine; Texte und Balken bei „Create build“ und beim Ausrüstungswechsel; Optimise zeigt die Vorbereitung mit Zähler und nach der Suche „Checking the result“). Teil B1, Ausrüstung ansehen: fertig mit Pull Request 101 (Ansicht „Assumed gear“ mit Stufe und Gegenstands-Level je Wert; dieselben Angaben im Leitfaden, Format 8). Teil B2, Stufen neu einstellen: fertig mit Pull Request 104 („strong“ ist, was die Ladder trägt; „typical“ und „starter“ liegen klar darunter; die Schadenszahlen sinken vor allem auf hohem Level). Teil C1 bis C4, Qualität des Leitfadens: fertig mit Pull Request 102 (Waffe nach Messung unter den drei höchsten Basen, Hilfs-Skills des fertigen Builds einmal gesetzt, Quest-Zeilen mit Gebiet und Geber, Stolperdraht gegen fallenden Schaden; Format 9). Teil C5b und C5c, Suche: fertig mit Pull Request 103 (bis zu drei Runden, Aufräumen, übrige Punkte an die zweite Zahl; das Beispiel vergibt 8 von 8 Aufstiegspunkten). Teil C5a, eine Schadenszahl überall: fertig mit Pull Request 105. Zeit: gemessen und der Start verkürzt mit Pull Request 108 (der Build steht nach 10 statt 18 s, der ganze Ablauf nach 69 statt 74 s). Offen bleibt die Zeit je Runde (Ziel etwa 60 s; nächster Hebel: die zweite Suche nur für die gezeigte Runde)
- [ ] Dasselbe Ergebnis auf jedem Gerät (Durchsicht, Befund 5): Optimise für gemachte Builds sucht eine feste Zahl von Bewertungen statt gegen die Uhr; die Uhr ist nur Abbruch, und dann steht am Ergebnis „nicht zu Ende gesucht“. Fester Test: derselbe Auftrag mit vier Workern und mit einem gedrosselten Worker gibt denselben Baum. Version der App und Prüfsumme der eigenen Lua-Dateien in jede Ausgabe. Erster Teil mit Pull Request 90 (30. November): Optimise zählt Bäume (2.000, gewählt nach Messung an drei leeren und drei Ladder-Builds) statt Sekunden; Tests halten fest, dass weder die Uhr noch die Zahl der Hilfs-Engines das Ergebnis ändert; der Ablauf auf Handy-Größe zeigt bei normalem Tempo und mit zwei Kernen dieselben Zahlen. Offen: Version und Prüfsumme in den Ausgaben
- [ ] Telefon (Durchsicht, Befund 7): der Ablauf des Auftraggebers als fester Test mit gedrosseltem Tempo; lange Befehle mit langer Frist und Fortschritt; Bildschirm wach, solange ein Lauf arbeitet; Fristen halten an, wenn die App im Hintergrund liegt. Erster Teil mit Pull Request 88 (30. November): fester Test `app/e2e/phoneflow.spec.ts`, auch gedrosselt; Frist für den Start 180 Sekunden, für die Wahl von Ausrüstung und Gems 120 Sekunden. Zweiter Teil mit Pull Request 91 (30. November): Lebenszeichen der Engine statt fester Fristen (30 Sekunden Stille, harte Grenze beim Zehnfachen der erwarteten Zeit), Bildschirm bleibt wach, Zeit im Hintergrund zählt nicht; der Lauf mit einem Kern besteht (neuer Build 71, Stufenwechsel 13, Leitfaden 78 Sekunden). Offen: eine Drosselung, die auch die Zahl der sichtbaren Kerne senkt; Zeiten auf dem echten Telefon (Test des Auftraggebers am 4. Dezember); ein Start der Engine, der lebt und trotzdem hängt, scheitert erst nach 30 Minuten
- [ ] Abnahme misst das Ergebnis (Durchsicht, Befund 2): für drei Klassen von Hand nachsehen, welchen Hauptskill die Ladder am häufigsten spielt, und prüfen, ob er unter den ersten fünf Kandidaten steht; der Auftraggeber spielt Akt 1 mit einem erzeugten Leitfaden und nennt zwei Mobalytics-Guides als Vergleich; der Satz läuft einmal mit Claude Desktop unter Windows gegen die installierte App
- [ ] Vor dem Start (Durchsicht, Befunde 4, 6 und 8; `docs/plan/M5-starttag.md`): Probe des Versionswechsels mit der Geschichte von 0.5 (erledigt am 30. November; Befunde im Plan, Ablauf von Hand in `docs/plan/M5-ablauf-versionswechsel.md`; daraus neu: Hinweis im Manifest bei unvollständigen Gem-Daten, besserer Satz im Baum-Modus, lesbare Meldung statt Lua-Fehler, Kampagnen-Fakten für 1.0 vorbereiten); Engine-Tests in WebAssembly im Abgleich des Forks (erledigt am 30. November, Pull Request 93: Job `engine-on-head` mit `head-smoke.test.mjs`); Knotenmenge des Exports gegen PoB2s Baum (erledigt am 30. November, Pull Request 97: Vergleich bei jedem Start der Engine, Satz in allen Ausgaben, wenn die Bäume abweichen); Wächter auf den ersten Eintrag begrenzt (erledigt, Pull Request 93); Kennzeichnung der Spielversion von Baum und Gem-Daten (erledigt am 30. November, Pull Request 96: Hinweis im Manifest, Satz im Baum-Modus, Satz statt Lua-Fehler, `engineId` und App-Version in den Ausgaben); Tag je festgelegtem PoB2-Commit; Lizenzhinweise Dritter unter „About“ (erledigt am 30. November, Pull Request 97: erzeugte Datei mit 19 npm-Paketen, 456 Rust-Crates und fünf festen Einträgen, in CI geprüft); Android als Release-Build mit endgültigem Schlüssel; Einfrieren am 6. Dezember, Freigabekandidat, Version 0.1.0 am 8. Dezember

Fertig, wenn: ein neuer Build (Klasse, Aufstieg, Skill) in der App und über den Assistenten zu einem Leitfaden führt, der Baum, Skills mit Support Gems, Begleit-Skills, Spielweise und Ausrüstung je Stufe nennt, und zwei Läufe dieselbe Datei geben.

### M5 Starttag (11. Dezember)

Detailplan mit den Zusagen je Ereignis, den Aufgaben des Auftraggebers mit Datum und der Reihenfolge der Veröffentlichungen: `docs/plan/M5-starttag.md`.

- [ ] Version 0.1.0 für 0.5.5 veröffentlichen (8. Dezember, nach Einfrieren und Freigabekandidat; der Auftraggeber schaltet frei)
- [ ] 1.0-Baum ohne Zahlen, sobald GGGs Export vorliegt (Baum-Modus)
- [ ] PoB2-Stand mit dem 1.0-Baum einspielen, sobald er vorliegt; jede Ausgabe nennt die Spielversion von Baum und Gem-Daten
- [ ] PoB2-Stand mit den 1.0-Gems einspielen (um 17. Dezember): volle Leitfäden, Rangliste, neue Klassen
- [ ] Fakten zur Kampagne für 1.0 (sechs Akte), sobald belastbare Quellen da sind
- [ ] Fehler vom Starttag und Hotfixes des Baums

### M6 Nach dem Start (bis etwa 24. Dezember)

- [ ] Knoten ohne Verbindung (Juwelen mit Wirkung im Umkreis) bearbeitbar machen; bisher nur angezeigt und mitgerechnet (am 29. November aus M2 hierher verschoben: geringer Nutzen vor dem Start, die Regeln können sich mit 1.0 ändern)
- [ ] „Skill Z spielbar machen": Rückwärtsplanung vom Skill aus. Detailplan: `docs/plan/M6-skill-z.md`. Was davon für den Leitfaden nötig war, steht seit dem 29. November in M4b (Ausrüstungsstufen, Support Gems, Regelpaket, Leitfaden). Hier bleibt: Klassen zum Skill vergleichen (gemessen und vorerst nicht gebaut: Abstände an der Spitze kleiner als die Streuung und als die Wirkung des Aufstiegs; Zahlen im Detailplan), ein bestimmtes Support Gem von Hand wählen, Level-Zeitstrahl
- [ ] Bestes Build je Klasse ganz ohne Vorgaben: Skills und Supports automatisch wählen und vergleichen (PoB2 hat die 1.0-Gems erst um den 17. Dezember); errechneter Level-Zeitstrahl
- [ ] Nach dem Leitfaden: Werkzeug „was wäre wenn“ für Skills und Support Gems (Schritt 8, Teil 4), Leitfaden für Mobalytics oder als Markdown zum Einfügen (Schritt 7), die hübsche PDF für den PC. Echte Wahrscheinlichkeiten beim Weg zur Ausrüstung entfallen, solange GGG keine solchen Daten veröffentlicht. Plan: `docs/plan/M6-regelpaket.md`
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

1. Aus M4b zuerst: Wahrscheinlichkeiten beim Weg zur Ausrüstung, dann der schreibende Assistent, dann „What changes here“. Nie gestrichen aus M4b: Baum-Reihenfolge, Support Gems, Begleit-Skills, Plätze und Werte der Ausrüstung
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
| PoB2 führt weitere Lua-Schreibweisen ein, die nur sein LuaJIT kennt | Rechenkern in WebAssembly lädt nicht mehr | Parser erweitern statt zeilenweise umschreiben; geplant und noch nicht gebaut (Durchsicht vom 29. November): der Abgleich-Workflow lädt jeden neuen Stand testweise in WebAssembly |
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
| 30. November | Die feste Regel stellte jeden Skill mit Bedingung zur Seite; Huntress ohne Speer-Skill, Warrior ohne Sunder. Aufgefallen erst beim Lesen aller Kandidatenlisten, nicht am Sieger | Regelversion 6: nur echte Hürden stellen zur Seite; Lehre: nach jeder Regeländerung die Kandidaten jeder Klasse gegen öffentliche Listen lesen, nicht nur den Sieger |
| 30. November | Regelversion 6 ließ Rain of Arrows und Firestorm vier Klassen gewinnen: PoB2 zählt bei Regen-Skills jeden Einschlag als Treffer am selben Gegner. Die Messung davor hatte nur Schalter geprüft, nicht die Trefferzeit | Regelversion 7: die vier Regen-Skills in der Faktenliste; Lehre: auffällig hohe Papierzahlen eines Skills in PoB2s Daten nachlesen, bevor sie in eine Regel eingehen |
