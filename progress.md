# Fortschritt

## 28. November 2026

- Recherche abgeschlossen: `reports/PoE2 KI Build Planner Marktanalyse.md`, Notizen in `research_notes/`.
- Messung von Path of Building 2 ohne Oberfläche (`spikes/pob2-headless/`), Commit `601768bd` des Zweigs `dev`, Intel Core i7-13700K:
  - Start eines Prozesses: rund 1,4 Sekunden, rund 230 MB.
  - Volle Neuberechnung: Median 11 ms. Suchschritt (Knoten zuweisen, rechnen, lesen, entfernen): Median 21 ms.
  - Test-Build: 100 Knoten, Fireball mit fünf Supports, sechs einfache seltene Gegenstände. Ein echtes Endgame-Build ist nicht gemessen.
  - Der Speicher wächst um etwa 0,6 MB je Suchschritt und wird durch die Speicherbereinigung nicht frei. Prozesse müssen regelmäßig neu starten.
  - Geprüft: Leben, Mana und Attribute reagieren auf zugewiesene Knoten, die Rechnung läuft also nicht ins Leere.
- Stand der Daten: GGGs Baum-Export steht auf 0.5.5 (4. September). Einen Export für 1.0 gibt es noch nicht.
- Repository angelegt, Meilensteinplan in `task_plan.md` zur Freigabe.

Lizenz entschieden am 28. November: MIT. Erwogen und verworfen: PolyForm Noncommercial (schließt kommerzielle Nutzung aus, ist aber kein Open Source) und AGPL. Grund des Auftraggebers: GGGs Richtlinie verbietet Einnahmen ohnehin. Als Rechteinhaber steht vorerst der GitHub-Name in `LICENSE`. Offene Entscheidungen: keine.

Zugesagt am 28. November: Der Auftraggeber testet Windows-Pakete.

Freigegeben am 28. November („Ja gebe ich frei"): die Meilensteine in `task_plan.md`, Tauri 2 als Hülle und WebAssembly als Rechenkern für alle Plattformen. Die Android-Vorschau zum Start ist Teil der freigegebenen Meilensteine.

Entschieden am 28. November: Eigene Pull Requests in diesem Repository merge ich selbst, wenn die Prüfungen grün sind. Direkte Pushes auf `main` verbietet ein Hook.

Spike „Tauri 2 und Lua in WebAssembly" (gestartet am 28. November, Auftrag des Auftraggebers), in `spikes/tauri2-wasm/`. Er entscheidet die Hülle und damit M0:

- Frage 1: Wie viel langsamer rechnet PoB2 auf Lua in WebAssembly als auf LuaJIT (gleiches Build, gleiche Messung), und rechnet es dasselbe?
- Frage 2: Lässt sich eine Tauri-2-App mit demselben Web-Code für Android und Linux bauen, und wie flüssig läuft eine Szene in Baumgröße auf einem echten Telefon?
- Nicht messbar auf diesem Rechner: WebGL in WebKitGTK unter Linux, weil er keinen Bildschirm hat.

Ergebnis zu Frage 2 (Hülle), Stand 28. November:

- Tauri 2.12.7 baut in Docker eine Android-APK (arm64, ab Android 7, 13,5 MB) und ein Linux-Programm; nichts auf dem Rechner installiert. Befehle: `spikes/tauri2-wasm/app/build.sh android|linux`.
- Messung auf dem Telefon des Auftraggebers (Mali-G715, 8 Kerne, 8 GB, WebView auf Chrome 157, WebGL2, 1344×2991 Pixel bei Pixelverhältnis 3): Testszene mit 5.200 Knoten und 6.100 Kanten, zehn Sekunden Kamerafahrt: 119,9 Bilder pro Sekunde im Mittel, 79,7 im langsamsten Prozent, längstes Bild 19,8 ms.
- Einschränkungen: Die Szene ist einfacher als der echte Baum (keine Symbole, kein Text). Ein Telefon der Oberklasse; ein schwächeres Gerät ist nicht gemessen. Urteil zum Gefühl von Ziehen und Zoom steht aus.

Ergebnis zu Frage 1 (Rechenkern), Stand 28. November, mit eigenem Kontrolllauf bestätigt (`spikes/tauri2-wasm/engine/compare.sh <Klon> 50 3`):

- PoB2 läuft auf Lua 5.2.4, mit Emscripten nach WebAssembly übersetzt, unter Node. Zehn Kennzahlen des Test-Builds stimmen mit LuaJIT auf die letzte Stelle überein.
- Volle Neuberechnung: 34 ms statt 11 ms. Suchschritt: 79 ms statt 20 bis 21 ms, also etwa viermal langsamer. Start: 3,0 statt 1,7 Sekunden.
- Speicher: Der WebAssembly-Speicher steht am Ende bei 763 MB je Prozess (LuaJIT: 539 MB zu Beginn der Messung). Ursache und Sparpotenzial sind offen.
- PoB2 nutzt Schreibweisen, die nur sein LuaJIT kennt (`+=`, `?.`, `continue`, Kurzform für Funktionen); das LuaJIT im Test-Image nimmt sie an, geprüft. Für WebAssembly schreibt `dialect.lua` sie beim Laden zeilenweise um. Das reicht für den Spike; fürs Produkt braucht es einen robusten Weg (Parser von Lua 5.2 erweitern oder echter Übersetzer).
- Zum Laden nötig: 202 Dateien mit 23 MB. Weitere 119 Bilddateien (83 MB) werden nur auf Vorhandensein geprüft.
- Im Browser bestätigt (Chromium 140 ohne Bildschirm, `spikes/tauri2-wasm/engine/browser-test.sh`, eigener Kontrolllauf): Der Rechenkern läuft in einem Web Worker, lädt 196 Dateien (23 MB) zur Laufzeit von GitHub, Neuberechnung 40 ms, Suchschritt 95 ms, Start 4 Sekunden, Kontrollwerte stimmen.
- Speicher im Browser: 331 MB nach dem Start, 476 MB nach rund 70 Schritten. Die 763 MB von oben sind der Höchststand nach 500 Schritten. Vermutete Ursache: PoB2 stellt die Speicherbereinigung auf das Vierfache der lebenden Daten ein. Nicht nachgemessen.
- Auf dem Telefon des Auftraggebers gemessen (zweite APK, Mali-G715, WebView auf Chrome 157): Kontrollwerte stimmen. Start 5,1 Sekunden, Neuberechnung 76 ms, Suchschritt 191 ms, Speicher 331 MB nach dem Start und 476 MB am Ende, Herunterladen der 23 MB in 5,2 Sekunden. Das Telefon rechnet also halb so schnell wie der Desktop-Browser und rund zehnmal langsamer als LuaJIT am Desktop.
- Beim Installieren der zweiten APK über die erste meldete Android einen Fehler; nach Deinstallieren ging es. Vermutung, nicht geprüft: Die beiden Builds trugen verschiedene Debug-Signaturen. Für Veröffentlichungen braucht es einen festen Schlüssel.

Empfehlung nach dem Spike (in `task_plan.md` als Vorschlag eingetragen, Freigabe steht aus): Tauri 2 als Hülle für Windows, Linux und Android; ein Rechenkern für alle Plattformen (Lua in WebAssembly in Web Workers); natives LuaJIT später als Beschleuniger am Desktop.

PoB2-Fork angelegt (Vorschlag des Auftraggebers): https://github.com/tony-stark-eth/PathOfBuilding-PoE2, noch ohne Änderungen. Regeln stehen in `CLAUDE.md` und in den Leitentscheidungen. Erste Kandidaten für Patches: Speicherwachstum je Suchschritt, Schnittstelle ohne Oberfläche, Verträglichkeit mit Lua in WebAssembly.

Abgleich des Forks automatisiert: `.github/workflows/sync-pob2-fork.yml` läuft alle sechs Stunden und von Hand. Er zieht `dev` auf den Stand des Originals nach, setzt `planner` neu auf das Original, lässt danach PoB2s eigene Tests laufen und öffnet bei Konflikt oder Testfehler ein Issue. Schreibzugriff über einen Deploy-Key am Fork; der private Teil liegt nur als Secret `POB2_FORK_DEPLOY_KEY` in diesem Repository.

Planänderungen am 28. November nach Rückfragen des Auftraggebers:

- „Rechnerisch bestes Build für Klasse X" war auf M3 (mit vorhandenem Build) und M6 (von null) verteilt und unklar benannt. M3 heißt jetzt so und bekommt einen einfachen Start von null: Klasse, Level und Skill wählen, leerer Baum, Vorlagen-Ausrüstung. Die automatische Wahl von Skill und Supports bleibt in M6, weil PoB2 die 1.0-Gems erst um den 17. Dezember hat.
- KI-Zugänge: eine Werkzeug-Schnittstelle, darüber zwei Wege. Vorschlag zur Reihenfolge: MCP-Server am Desktop in M4 (kein Schlüssel, keine eigene Gesprächsoberfläche nötig, ohne Auftraggeber testbar), Gespräch in der App mit OpenRouter-Schlüssel in M6 (läuft auch auf Android). Einzelheiten zu Claude Desktop vor der Detailplanung von M4 gegen die Dokumentation prüfen.

Detailpläne geschrieben am 28. November: `docs/plan/M0-fundament.md` und `docs/plan/M1-baum.md`.

M0 abgeschlossen am 28. November (Pull Request 3, alle fünf Prüfungen grün):

- `app/`: Gerüst mit Tauri 2, Vite, TypeScript, Preact, PixiJS 8. Der Datenlader holt den Baum-Export 0.5.5 (Commit `bd87e651`) zur Laufzeit, prüft das Format und legt ihn in IndexedDB ab.
- Selbst nachgeprüft: `app/build.sh lint`, `test` (26 Tests) und `e2e` (5 feste Browser-Tests, 1 Live-Test mit 5.153 Knoten).
- Pipeline `.github/workflows/ci.yml`: Prüfung in 1 Minute, Builds in 4 bis 6 Minuten. Artefakte des ersten Laufs: Windows-Installer 2,1 MB, Linux-Pakete 84 MB, Android-APK 8,8 MB.
- Nicht geprüft: Start der Pakete auf echten Geräten, die Inhaltsrichtlinie in einem echten WebView, IndexedDB im WebView unter Linux. Der Auftraggeber testet Windows und Android.
- Das Format des Exports ist geklärt und steht im M1-Plan (Bögen, Kennzeichen, Atlas-Format).
- Abweichungen vom Plan: App-Kennung mit Bindestrichen. Die Actions in der Pipeline sind über Versionsnamen eingebunden, nicht über feste Commits; das ist nachzuholen.

Gerätetest Android am 28. November (Bildschirmfoto des Auftraggebers): Die APK aus der Pipeline startet, lädt den Export aus dem Netz und zeigt 5.153 Knoten, 6.076 Verbindungen, 12 Klassen. Damit sind die Inhaltsrichtlinie und PixiJS in einem echten WebView bestätigt. Mangel: Unter der Fußzeile bleibt ein heller Streifen, vermutlich die Navigationsleiste des Systems in heller Farbe. Windows steht aus.

M1, Logik-Schicht fertig am 28. November (`app/src/tree/`: `model.ts`, `rules.ts`, `build.ts`, `history.ts`, `path.ts`, `search.ts`), selbst nachgeprüft: Lint sauber, 117 Tests grün, davon 6 gegen den echten Export (nur lokal, über `TREE_EXPORT`).

- Erreichbarkeit aller Knoten im echten Baum: 0,25 bis 0,6 ms. Die exakte Verbindung mehrerer Ziele stimmt auf Zufallsgraphen mit sturem Durchprobieren überein.
- Regeln aus PoB2 abgeleitet, im Code mit Fundstelle: Startknoten, freie Knoten und Auswahl-Optionen kosten nichts; Aszendenz hat einen eigenen Topf von 8 Punkten; ein Pfad bleibt in einer Region; Knoten mit Bedingung brauchen ihre Voraussetzung.
- Offen: Die 368 Meisterschaftsknoten sind hier nicht begehbar, PoB2 lässt einen Pfad darauf enden. Punkte je Waffenset fehlen (M2). Die Punkte aus Quests sind eine Eingabe, kein fester Wert. Attributknoten haben als Vorgabe Stärke statt des Hauptattributs der Klasse.

Fester Vorschau-Schlüssel für Android am 28. November (Wunsch des Auftraggebers, aus M4 vorgezogen): Schlüssel und Passwort liegen auf dem Entwicklungsrechner in `~/.config/poe2-planner/` und als Secrets `ANDROID_PREVIEW_KEYSTORE_B64` und `ANDROID_PREVIEW_KEYSTORE_PASSWORD` im Repository. Die Pipeline signiert damit jede APK gleich. Es ist kein Schlüssel für Veröffentlichungen.

Fester Schlüssel bestätigt am 28. November: Das Pipeline-Log zeigt `CN=PoE2 Build Planner Preview` und denselben SHA-256-Fingerabdruck wie der lokale Schlüssel. Der Auftraggeber hat die APK installiert; das Aktualisieren ohne Deinstallieren wird mit der nächsten APK geprüft.

M1, Zeichnen und Bedienung fertig am 28. November (`app/src/tree/render/`, `app/src/ui/`), selbst nachgeprüft: Lint, Tests und End-to-End-Tests grün, Bildschirmfotos angesehen.

- Der ganze Baum wird gezeichnet: Verbindungen als ein Netz, Bögen als kürzerer Kreisbogen, Symbole aus den Atlas-Dateien, Trefferraster statt klickbarer Objekte.
- Bedienung mit Maus und Touch: Klasse, Aszendenz, Level, Zuweisen und Entfernen mit Pfadvorschau, Punktezähler, Rückgängig, Wiederholen, Zurücksetzen. Der Stand bleibt über einen Neustart erhalten.
- Android: dunkle Systemleisten, Abstand zu Leisten und Aussparungen als Polsterung. Auf dem Gerät noch nicht geprüft.
- Messung ohne Grafikkarte (Software-Rendering): 4,4 ms Rechenzeit je Bild im Mittel, 13,7 ms höchstens. Die Bildrate auf echten Geräten steht aus.
- Abweichungen vom Detailplan: Symbole liegen unter den Rahmen, weil der runde Rahmen die eckigen Symbole verdecken muss. Neue Builds beginnen auf Level 100. Die 143 Verbindungen nur mit `orbit` sind Geraden.
- Offen in M1: Suche mit Abdunkeln, mehrere Ziele verbinden, Namen bei naher Ansicht, Mindestgröße der Knoten in der Gesamtansicht, Meisterschaftsknoten.

Detailplan M2 geschrieben am 28. November (`docs/plan/M2-rechenkern.md`). Entscheidungen darin:

- PoB2s Schreibweisen werden über Token übersetzt, nicht über einen geänderten Lua-Parser. Der Eingriff in den Parser kostet Tage; die Prüfung „jede Datei lädt" sichert dasselbe Ziel.
- PoB2 wird Datei für Datei über eine Dateiliste geladen und je Commit zwischengespeichert. Die Befehlsschicht liegt außerhalb von PoB2; am Fork ändert sich vorerst nichts.
- Skills und Ausrüstung werden in M2 nur übernommen. Punkte je Waffenset bleiben beim Einlesen und Ausgeben erhalten.

Modellregel am 28. November entschieden (Auftraggeber): Subagenten bleiben bei Sonnet; Entwurf und Sichtprüfung macht die Leitung selbst. Messung dazu: Opus brauchte je 1.000 gelieferter Zeilen rund doppelt so viel Eingabe, Nacharbeit gab es bei keinem.

Gerätetest der Baum-APK am 28. November (Bildschirmfoto des Auftraggebers, „Geht gut"): Baum, Klassenwahl, Pfadvorschau mit Kosten und die dunkle Leiste unten stimmen. Die Knoten waren in mittlerer Zoomstufe kaum als Punkte zu erkennen. Offen: Bildrate der Kamerafahrt auf dem Telefon; Bestätigung, dass die Installation ohne Deinstallieren ging.

M1, restliche Funktionen fertig am 28. November, selbst nachgeprüft: Lint sauber, 200 Tests grün, End-to-End-Tests grün (32 feste, 3 gegen den echten Export), Bildschirmfotos angesehen.

- Suche mit Abdunkeln, Trefferzahl und Sprung zum nächsten Treffer; der Suchindex nutzt den bereinigten Stat-Text.
- Mehrere Ziele: markieren, Gesamtkosten sehen, alle in einem Schritt zuweisen. Die exakte Lösung rechnet ein Worker (8 Ziele: 21 ms Näherung, 340 ms exakt).
- Namen bei naher Ansicht aus einem festen Vorrat von Textobjekten; wichtige Knoten bleiben in der Gesamtansicht als Punkte sichtbar.
- Attributknoten: Vorgabe ist das höchste Grundattribut der Klasse aus dem Export; die Wahl steht in den Knotendetails.
- Meisterschaftsknoten: Alle 368 haben Verbindungen (644, davon 631 zu bemerkenswerten Knoten). Sie bleiben vorerst nicht begehbar und ungezeichnet; die Klärung gegen PoB2 folgt in M2 beim Einlesen von Builds.
- Offen: Tastaturbedienung nur über die Suche, kein Gang über den Baum mit Pfeiltasten. Auf dem Telefon kann die Detailleiste den angesprungenen Knoten verdecken. Der Worker ist nur in Chromium geprüft, nicht im WebView von Tauri.

Vergleichs-Builds am 28. November: Der Auftraggeber hat drei PoB-Codes geliefert (zweimal Mercenary / Gemling Legionnaire, einmal Druid / Oracle, Level 100, Baumstand 0.5; öffentliche Ranglisten-Builds von poe.ninja, ohne Konto- oder Charakternamen). Entscheidung des Auftraggebers: Sie kommen ins Repository und in die Pipeline, als ausdrückliche Ausnahme von der Regel „keine Spieldaten".

Gerätetest der Suche am 28. November (Bildschirmfoto des Auftraggebers, „Geht"): Suche, Sprung zum Treffer und Details stimmen. Zwei Mängel daraus behoben: Die Kopfzeile brauchte auf dem Telefon fünf Zeilen, jetzt drei (Suchfeld mit Zählung und drei Symbolknöpfen in einer Zeile, der Suchknopf neben Rückgängig). Der erste Treffer lag in einer fremden Aszendenz; solche Treffer kommen jetzt zuletzt. Rückgängig, Wiederholen und Zurücksetzen sind auf Touch-Geräten 44 Pixel hoch.

M1 abgenommen am 28. November: Kamerafahrt aus der Fehlersuche-Ansicht auf dem Telefon des Auftraggebers (Mali-G715, WebGL, Pixelverhältnis 3, 448 × 560 CSS-Pixel, 5.152 Knoten, 6.069 Verbindungen): 119,5 Bilder pro Sekunde im Mittel, 79,4 im langsamsten Prozent, längstes Bild 25,1 ms, Skriptzeit je Bild 4,89 ms im Mittel und 21 ms höchstens, 1.196 Bilder in 10 Sekunden. Das Ziel von 60 Bildern pro Sekunde ist erfüllt. Offen bleibt die Messung am Rechner.

M2, erster Schritt fertig am 28. November (Rechenkern in der App), selbst nachgeprüft: Lint sauber, 187 Tests, 17 feste und 3 Live-End-to-End-Tests, 98 Übersetzer-Tests grün.

- Lua 5.2.4 mit LuaBitOp und luautf8 als WebAssembly (`app/build.sh engine`, 383 KB). Quellen und Emscripten-Abbild sind über Prüfsummen festgelegt; ein frischer Bau ergibt bitgleich die eingecheckten Dateien.
- Übersetzung von PoB2s Schreibweisen über Token (`app/engine/lua/dialect.lua`): Alle 1.082 Lua-Dateien des festgelegten Commits lassen sich laden, bis auf eine Datei für Lua 5.3, die nie geladen wird. 22 Dateien nutzen die Sonderformen.
- Festgelegter Commit des Forks: `601768bd` (gleich dem Stand des Originals, keine eigenen Änderungen). Dateiliste: 197 Dateien, 24,1 MB, dazu 119 nur abgefragte Bildpfade.
- Lader mit Zwischenspeicher in IndexedDB: acht Anfragen gleichzeitig, Wiederholung je Datei, Prüfsumme je Datei. Schlüssel ist die Prüfsumme, damit ein neuer Commit nur geänderte Dateien lädt.
- Ein Web Worker startet PoB2 und rechnet einen Build; Anzeige in der Fehlersuche-Ansicht. Gemessen im Browser ohne Bildschirm: Start 4,0 bis 4,6 s, erste Rechnung 0,4 bis 0,5 s, Speicher 330 bis 397 MB nach dem Start und 476 MB nach der Rechnung.
- Vergleich LuaJIT gegen WebAssembly: Die drei Vergleichs-Builds und der erfundene Build stimmen in allen zehn Kennzahlen auf die letzte Stelle. Sollzahlen liegen neben den Builds; die Pipeline prüft sie (neuer Job `engine`).
- Fehler gefunden und behoben: Der Druid-Build brach unter WebAssembly ab, weil `%d` dort nur 32 Bit fasst. Die Zwischenschicht wiederholt solche Formatierungen mit `%.0f`; betroffen ist nur Text, keine Zahl.
- Inhaltsrichtlinie: `script-src 'self' 'wasm-unsafe-eval'` ergänzt; ohne den Eintrag startet der Rechenkern nicht.
- Offen: Der Job `engine` lief noch nie auf einem Runner. Die Prüfsummenfunktion des Browsers ist im WebView von Android und Linux ungetestet. Befehlsschicht, Gruppe mit Zeitlimit, PoB-Code und Zahlenleiste folgen.

Gerätetest des Rechenkerns am 28. November (Bildschirmfotos des Auftraggebers, „Geht"): Auf dem Telefon (Android-WebView, Chrome 157, Mali-G715) startet PoB2 in 17,25 s (WebAssembly 42 ms, Speicher 330,5 MB). Der Build Druid / Oracle ergibt TotalDPS 314659,80000000005, auf die letzte Stelle gleich wie LuaJIT; Laden plus erste Rechnung dauern 3,8 s. Die Prüfsummenfunktion des Browsers arbeitet im WebView. Folgerung: Die ersten Läufe sind auf dem Telefon vier- bis achtmal langsamer als am Desktop; neue Aufgabe in M2.

M2, zweiter Schritt fertig am 28. November, selbst nachgeprüft: Lint sauber, 255 Tests, 32 feste und 4 Live-End-to-End-Tests, 119 Tests des Rechenkerns unter Node, Vergleich der vier Builds identisch.

- Befehle an PoB2 (`app/engine/lua/api.lua`): `loadBuild`, `setTree`, `setMainSkill`, `exportBuild`. Jede Antwort trägt dieselben 17 Kennzahlen; alle 17 gibt es in PoB2. `setTree` meldet Knoten, die PoB2 nicht kennt.
- Gruppe von Workern (`app/src/engine/pool.ts`): Größe nach Gerät, Stand des Builds je Worker, bei der Anzeige gewinnt die neueste Anfrage, Zeitlimit (Start 60 s, Laden 30 s, Rechnung 5 s) mit Neustart, Austausch nach 300 Rechnungen oder 1 GiB (geschätzt, noch nicht gemessen). Mit nachgestellten Workern getestet.
- PoB-Code (`app/src/engine/pob-code.ts`): Einlesen und Ausgeben über die Packfunktionen des Browsers; beide Base64-Schreibweisen, klare Fehlermeldungen.
- Alle Knoten der drei Vergleichs-Builds (134, 157, 135) gibt es im Baum der App. Der Baumteil des XML übersteht Laden und Ausgeben bytegleich; Skill-Gruppen ordnet PoB2 beim ersten Laden neu (aus 11 werden 9). Eine unveränderte Rundreise braucht deshalb den aufbewahrten Originalcode.
- Gemessen unter Node: `setTree` 281 bis 434 ms, `setMainSkill` 112 bis 363 ms; Speicher bis 763 MB im Browser nach vier geladenen Builds.
- Auffällig in PoB2: Ein Build nur mit Punkten im zweiten Waffenset verlöre sie beim Speichern. Die Vergleichs-Builds trifft das nicht; Kandidat für einen Pull Request an das Original.
- Offen: Oberfläche (Zahlenleiste, Skill-Auswahl, Code einfügen und kopieren), Messung der Neustart-Grenzen, schnellerer Start auf dem Telefon.

README am 28. November neu geschrieben (Wunsch des Auftraggebers: Fortschritt im Repository verfolgen, auch für andere): ein Teil für Spieler in einfacher Sprache (Klasse wählen, Build errechnen lassen, losspielen; was heute geht, was als Nächstes kommt, Vorschau-Pakete), ein Abschnitt Fortschritt und ein Teil für Entwickler (Aufbau als Schaubild, Messwerte, Befehle). Die Tabelle der Meilensteine erzeugt `scripts/readme-status.mjs` aus den Kästchen in `task_plan.md` (`app/build.sh readme`); die Pipeline schlägt fehl, wenn sie veraltet ist. Regel in `CLAUDE.md`: Jeder Pull Request, der den Funktionsumfang ändert, pflegt die README mit. Der Auftraggeber hat am selben Tag Bildschirmfotos der App in der README freigegeben (`docs/screenshots/`, zweite Ausnahme von der Regel „keine Spielgrafik") und einen Abschnitt mit Dank an Path of Building gewünscht; beides ist enthalten.

M2, dritter Schritt fertig am 28. November (Zahlenleiste und Build-Import in der Oberfläche), selbst nachgeprüft: Lint sauber, 302 Tests, 47 feste und 5 Live-End-to-End-Tests, 122 Tests des Rechenkerns unter Node.

- Import: Knopf „Import PoB code" öffnet ein Fenster zum Einfügen. Der Rechenkern startet beim ersten Import und wird bei späteren Starts vorgewärmt. Klasse, Aszendenz, Level, Knoten und Attributwahl kommen aus PoB2; der Verlauf beginnt neu.
- Zahlenleiste zwischen Kopfzeile und Baum: Auswahl des Haupt-Skills, Schaden, Leben, Mana, Energieschild, Spirit, wirksames Leben, Rüstung, Ausweichen, vier Widerstände. Jede Änderung am Baum rechnet nach 60 ms neu; die neueste Anfrage gewinnt, alte Zahlen bleiben bis zur Antwort grau. Auf dem Telefon eine seitlich verschiebbare Zeile.
- „Copy code" gibt bei unverändertem Build den Originalcode zurück, sonst den Export aus PoB2.
- Knoten ohne Verbindung: Ranglisten-Builds enthalten Knoten, die Juwelen im Umkreis zuweisen (Druid 23, zweiter Gemling 9). Sie werden als zugewiesen gezeichnet, gezählt und mitgerechnet, sind aber noch nicht bearbeitbar; eine Zeile unter der Leiste sagt das. Klassenwechsel und Zurücksetzen entfernen sie, Rückgängig holt sie zurück.
- Punktezählung wie PoB2: Das Maximum ist Level minus 1 plus 24 Quest-Punkte plus geschenkte Punkte, die der Rechenkern meldet (`points.extra`); kostenlose Knoten zählen nicht. Punkte in Waffensets zählen einmal (Knoten außerhalb plus das größere Set). Ergebnis gleich PoB2 bei allen drei Builds: Druid 124/125, Gemling 1 122/123, Gemling 2 124/123. Der zweite Gemling liegt auch in PoB2 einen Punkt über dem Maximum.
- Auffällig: Ein Lauf der Rechenkern-Tests fiel unter hoher Last des Rechners aus (siehe Fehlerprotokoll); Ursache offen.
- Offen in M2: Wärmebild, Hinweis auf nicht unterstützte Zeilen, Messknopf, Speichergrenzen, Start auf dem Telefon, Bearbeiten der Knoten ohne Verbindung.

Wächter für den Baum-Export am 28. November (Wunsch des Auftraggebers; Data Mining aus Spieldateien bewusst verworfen: kaum Zeitgewinn gegenüber GGGs eigenem Export und gegen die Regel, keine Spieldateien zu lesen): `.github/workflows/watch-tree-export.yml` vergleicht alle drei Stunden den Hauptzweig von `grindinggear/poe2-skilltree-export` mit dem Commit in `app/src/data/sources.ts`. Bei einem neuen Stand lädt er `data.json`, lässt die Tests gegen den echten Export laufen und öffnet ein Issue mit Ergebnis, geänderten Dateien und den nötigen Schritten; je Commit nur ein Issue. Im Pull Request beweist er sich selbst mit einem älteren Stand als angeblich neuem, ohne ein Issue zu öffnen. Vom Export wird nichts gespeichert.

Gerätetest des Build-Imports am 28. November (fünf Bildschirmfotos des Auftraggebers, „Hat geklappt denke ich"): Auf dem Telefon (APK `d2a85e6`) startet PoB2 aus der Zahlenleiste, ein eingefügter PoB-Code (Witch / Infernalist, Level 100) wird geladen: Zähler 124/123 und 8/8, 14 Knoten ohne Verbindung, Haupt-Skill wählbar, Schaden 2.569.843. Damit arbeiten die Packfunktionen des Browsers (`DecompressionStream`) auch im WebView von Android.

- Noch zu prüfen: Die Leiste zeigt Leben 1 und Energieschild 0. Das kann stimmen (Chaos Inoculation setzt das Leben auf 1), der Energieschild 0 passt dazu aber nicht. Ohne den Code lässt sich das nicht gegen PoB2 prüfen; Code beim Auftraggeber erfragt.
- Wunsch des Auftraggebers: später Feinschliff der Bedienung. Die Mängel aus den Bildschirmfotos stehen als Aufgabe in M4.

Nachtrag zum Gerätetest am 28. November: Der Auftraggeber hat den Code des Builds geliefert (bleibt außerhalb des Repositorys). Leben 1 und Energieschild 0 sind richtig: Die im Code gespeicherten Kennzahlen des Exports lauten genauso (Leben 1, Energieschild 0, Mana 886, TotalDPS 2569842,9866196), und der höchste Chaos-Treffer ist unbegrenzt, also Chaos Inoculation. Die Verteidigung des Builds ist Runic Ward (über 1.400 aus der Ausrüstung), und genau diese Kennzahl fehlt in der Zahlenleiste. Neue Aufgabe in M2. Der eigene Gegenlauf unter LuaJIT steht noch aus.

Zwei Lesestudien am 28. November, parallel zur Startmessung (Wunsch des Auftraggebers, etwas vorzubereiten; nur gelesen, nichts gebaut):

- Knotenstärke in PoB2: Das Wärmebild nutzt `calcs.getMiscCalculator` (`src/Modules/Calcs.lua`, Zeilen 92 bis 147). Die Funktion bewertet den Build mit zusätzlichen oder entfernten Knoten, ohne ihn zu ändern, und läuft ohne Oberfläche. PoB2s eigene Schleife ist eine Koroutine und wird umgangen. Fallen: Knoten-Objekte statt Nummern, `allocMode` wird überschrieben, die Funktion veraltet nach jeder Änderung am Build, entfernte Knoten nehmen ihre Abhängigen nicht mit. Ungeprüft: Geschwindigkeit, der Zweig mit `skipEHP`, Attributknoten.
- Datei für den Build Planner im Spiel: JSON mit der Endung `.build`, „Version 1 (Experimental)", beschrieben auf GGGs Entwicklerseite. Pflicht ist nur `name`; dazu `ascendancy`, `passives` (Text-Kennungen, wahlweise mit Waffenset), `skills`, `inventory_slots`. Das Spiel liest nur ein (Ordner `BuildPlanner` oder Hochladen im Konto). Selbst nachgesehen: PoB2 schreibt das Format im festgelegten Commit (`src/Modules/BuildExportPoE2.lua`), die Datei steht schon in unserer Dateiliste, und GGGs Baum-Export nennt die Text-Kennung je Knoten. Einschränkung: Die Recherche konnte GGGs Seite nicht wörtlich lesen; das Schema wird gegen PoB2s Exporter abgeglichen.

Detailplan für M3 geschrieben (`docs/plan/M3-optimierer.md`): neue Befehle `evaluate`, `evaluateMany` und `nodePower` auf PoB2s billigerem Rechenweg, Ziel und harte Bedingungen, Züge über ganze Äste, gierige Wahl als Messlatte, lokale Suche mit Neustarts über die Worker, Ergebnis als Unterschied auf dem Baum, sechs Schritte bis zum 8. Dezember. Offene Frage: Ausrüstung beim Start von null, ohne Spieldaten im Repository.

Suchkern des Optimierers am 28. November (M3 Schritt 2, vorgezogen und parallel zur Startmessung gebaut; selbst nachgeprüft: Lint sauber, 341 Tests mit echtem Export): `app/src/optimizer/` enthält Ziel und harte Bedingungen (`goal.ts`), Züge über ganze Äste (`moves.ts`: nehmen, aufgeben, tauschen, zusammengesetzte Züge, Störung für Neustarts), die Suche (`search.ts`: gierige Wahl als Messlatte, lokale Suche, Neustarts) und einen festen Zufallsgenerator. Der Rechenkern steckt hinter einer Schnittstelle (`Evaluator`); die Tests nutzen einen nachgestellten Rechenkern mit erfundenem Baum.

- Gleicher Startwert ergibt dasselbe Ergebnis. Zeitlimit, Abbruch und Höchstzahl an Bewertungen werden zwischen den Paketen geprüft; das beste Ergebnis bleibt.
- Auf Ästen, die nur gemeinsam lohnen, schlägt die Suche die gierige Wahl (Test auf dem erfundenen Baum).
- Auf dem echten Baum (rund 5.000 Knoten) kostet die Suche selbst 0,25 bis 0,5 ms je Bewertung; PoB2 braucht dafür 95 ms. Eine Runde bewertet höchstens 48 Kandidaten, geordnet nach beobachtetem Gewinn je Punkt und später nach PoB2s Knotenstärke.
- Noch nicht enthalten: Anbindung an die Worker (Schritt 3), Knotenstärke als Vorauswahl (Schritt 1), Attributwahl, Meisterschaften, Juwelen, Waffensets. Die Bedingung für Spirit nutzt vorerst den gesamten statt den freien Wert.
- Offen: Beim leeren Baum verbraucht die gierige Wahl den ganzen Haushalt einer Minute. Sie bekommt in Schritt 3 kleinere Runden und höchstens den halben Haushalt.

Lesestudie zum Start von null am 28. November (nur gelesen): PoB2 kann ohne Oberfläche einen leeren Build anlegen, Skills aus den eigenen Daten setzen und Gegenstände aus Text erzeugen, samt Modifikatoren passend zum Level. Damit ist die offene Frage des Detailplans beantwortet: Die Ausrüstung entsteht zur Laufzeit aus PoB2s Tabellen, nichts davon liegt im Repository. PoB2s Exporter für die `.build`-Datei lässt sich ebenfalls ohne Oberfläche aufrufen und gibt den Text zurück. Ungeprüft: der Lauf unter Lua 5.2 in WebAssembly, die Waffenregel für Zauber und ob das Spiel die Startknoten in der Liste annimmt.

Start des Rechenkerns gemessen und beschleunigt am 28. November (M2), selbst nachgeprüft: Lint sauber, 345 Tests mit echtem Export, 125 Tests des Rechenkerns, 51 feste und 5 Live-End-to-End-Tests.

- Ursache der ausgefallenen Rechenkern-Tests, zwei Fehler übereinander. Erstens führt PoB2 jedes Bild in einem geschützten Aufruf aus und merkt sich einen Fehler nur als Meldung; unsere Befehle prüften das nicht und gaben alten oder halb gebauten Stand zurück. Jetzt schlägt jeder Befehl mit PoB2s Meldung fehl, und die Gruppe ersetzt den Worker. Zweitens der Auslöser, erst beim Fehlschlag in der Pipeline gefunden: PoB2s Kopierfunktion `copyTableSafe` schreibt beim Kopieren eines Attributknotens (`SwitchAttributeNode`, bei jedem Laden und jedem `setTree`) in das Original zurück, weil die Kopie den Metatisch des Originals trägt. Die Modifikator-Listen der Knoten wachsen dadurch mit jeder Kopie; der belegte Speicher vervierfacht sich je Laden, in etwa der Hälfte der Starts (abhängig von der zufälligen Reihenfolge in Tabellen), bis die 4 GB voll sind. Die erste Erklärung (Speichermangel des Rechners) war falsch. Behoben durch eine berichtigte Kopierfunktion, die von außen geladen wird; PoB2 bleibt unverändert. Nachweis: ohne Korrektur wuchsen 5 von 12 Läufen, mit Korrektur 0 von 8; die Rechenkern-Tests liefen danach fünfmal hintereinander durch. Das ist ein Kandidat für einen Pull Request an PoB2.
- Messung dabei: Belegt sind nach dem Laden eines Builds rund 115 bis 130 MB. PoB2 lässt den Lua-Speicher auf das Vierfache wachsen, bevor es aufräumt; der WebAssembly-Speicher eines Workers pendelt sich deshalb bei rund 1 GB ein. Mit einer vollen Bereinigung nach jedem Befehl bleibt er bei 476 MB (kostet 0,1 s). Das entscheidet die offene Aufgabe zur Speichergrenze je Worker.
- Wo die Startzeit blieb (ein Worker, Dateien im Zwischenspeicher; Desktop / Rechenmodell 4,5-fach langsamer, das die Zeiten des Telefons trifft): Übersetzen der Schreibweisen 2,05 / 9,95 s (55 %), PoB2s eigener Start 1,42 / 6,5 s (35 %), Kompilieren 0,27 / 1,2 s (7 %), Dateien lesen und schreiben unter 2 %. Einen Worker im Browser künstlich zu bremsen geht nicht; das Modell läuft unter Node mit belegtem Prozessorkern.
- Erste Beschleunigung: Nur noch Dateien mit PoB2s eigenen Schreibweisen gehen durch den Übersetzer (25 von 213 geladenen, 31 von 1.082 im ganzen Commit). Ein Test prüft für jede Datei des Commits, dass eine übersprungene Datei unverändert bliebe und keine Datei mit solchen Schreibweisen übersprungen wird. Das Wort `continue` zählt nur dort, wo es eine Anweisung sein kann; die größte Skill-Datei enthielt es nur in einem Beschreibungstext. Ergebnis unter Node: Übersetzen 2,05 auf 0,83 s, Start 3,9 auf 2,6 s, erstes Laden eines Builds 0,77 auf 0,68 s. Für das Telefon ergibt das Modell rund 11,7 statt 17,6 s; die Messung auf dem Gerät steht aus.
- Anzeige: Die Zahlenleiste zeigt beim Start „Loading Path of Building 2: 120 of 197 files", dann „Starting Path of Building 2…", ohne dass die Leiste springt. Das Debug-Feld zeigt die Zeit je Abschnitt, damit das Telefon dieselbe Tabelle liefert.
- Neue Kennzahlen aus PoB2: Runic Ward, Anforderungen an Stärke, Geschick und Intelligenz, freier Spirit (22 statt 17). Die Leiste zeigt Runic Ward nach dem Energieschild, wenn er über 0 liegt. Gegenlauf mit dem Build des Auftraggebers (außerhalb des Repositorys): LuaJIT und WebAssembly gleich, Runic Ward 3.385, Leben 1, Energieschild 0. Auffällig: Der freie Spirit des Builds ist −150.
- Feinschliff aus der Liste des Gerätetests: „Import PoB code" steht auf schmalen Bildschirmen vorn, gesperrte Knöpfe sind neutral statt hervorgehoben.
- Zurückgestellt: die Pause der Lua-Speicherbereinigung zu senken. Ein Versuch ließ den Speicher auf 4 GB wachsen; das war sehr wahrscheinlich derselbe Kopierfehler und wird mit der Speichergrenze neu geprüft.
- Offen: Zwischenspeicher für übersetzten Text (weitere 0,8 s am Desktop, rund 3,7 s am Telefon), Lesezeit des Zwischenspeichers auf dem Telefon, ob vier gleichzeitige Starts einander bremsen, Speichergrenze je Worker.

- Nachtrag zum Speicherfehler (Pull Request 21): Die berichtigte Kopierfunktion aus Pull Request 20 war nicht aktiv. `api.lua` wird vor PoB2s Start geladen, und PoB2 definiert `copyTableSafe` beim Start selbst neu. Test und CI waren zufällig grün, weil der Fehler nur in einem Teil der Starts wächst. Gefunden bei den Messungen zu den Bewertungsbefehlen: ein Lauf von neun wuchs wieder, die Speichersuche zeigte dieselbe Kette wie zuvor, und `debug.getinfo` nannte PoB2s eigene Funktion. Jetzt fängt `engine_api.start` die Zuweisung ab und setzt die berichtigte Funktion ein, bevor PoB2 die erste Kopie macht. Ein Test prüft die aktive Funktion und dass keine Optionsliste eines Baumknotens beschrieben wurde (vorher 396, jetzt 0). Lehre: einen Test, der nur mit Wahrscheinlichkeit rot wird, durch einen ersetzen, der die Ursache direkt prüft.
- Unter LuaJIT nachgemessen (PoB2s Testabbild, sechs Ladevorgänge je Lauf): PoB2 schreibt auch dort ins Original (147 Listen), der Speicher wächst aber nicht. Das Leck trifft nur unsere WebAssembly-Fassung. Ein Pull Request an PoB2 bleibt möglich, mit niedrigem Rang.
- Start auf dem Telefon des Auftraggebers gemessen (Vorschau `83c3741`, Dateien aus dem Zwischenspeicher, zwei Worker): 5,91 s statt 17,3 s. Dateien lesen 0,19 s, WebAssembly 0,04 s, Dateien schreiben 0,04 s, Übersetzen 2,30 s (31 von 213 Dateien), Kompilieren 0,64 s, PoB2s eigener Start 2,79 s. Das Ziel von höchstens 10 s ist erreicht; der Zwischenspeicher für übersetzten Text ist zurückgestellt.
- Kleine Oberflächenänderung (Pull Request 22), Anlass war das Bildschirmfoto des Auftraggebers: Der Energieschild erscheint in der Zahlenleiste nur noch, wenn er über 0 liegt; bei 448 Pixel Breite steht Runic Ward damit ohne Wischen im Bild (gemessen: x 339, Breite 56). Das Debug-Feld zeigt die Abschnittszeiten des eigenen Starts der App; der zweite Start über „Start engine" ist dafür nicht mehr nötig.
- M3 Schritt 1, Befehle (Pull Request 23): `evaluate`, `evaluateMany` und `nodePower` rechnen Kandidaten auf PoB2s billigerem Rechenweg, ohne den Build zu ändern. Gleich mit `setTree` auf alle 22 Kennzahlen bei 33 von 36, 37 von 38 und 36 von 37 Kandidaten der drei Vergleichs-Builds; die übrigen lehnt der Rechenkern mit Begründung ab (Attributknoten ohne Wahl, Entfernen von Entwined Realities). Zeit unter Node: 8,5 bis 17,6 ms je Kandidat statt 280 bis 470 ms, rund 30-mal schneller.
- Attributknoten: Ein Kandidat nennt die Wahl; gerechnet wird mit einer eigenen Kopie des Knotens. Die Knotenstärke liefert zusätzlich den Wert eines Attributknotens je Wahl.
- Gelernt: „Entfernen eines Attributknotens weicht ab" war eine Fehldiagnose. `setTree` ließ fünf Knoten im Waffenset 2 mit fallen, die nur an diesem Knoten hingen; PoB2s Liste der abhängigen Knoten nennt sie nicht. Der Rechenkern prüft deshalb selbst die Verbindung zum Start.
- Gruppe von Workern: verteilt Bewertungen und Knotenstärke in kleinen Teilen auf die Helfer. `PoolEvaluator` verbindet die Suche mit der Gruppe. Offen für Schritt 3: Abbruch eines laufenden Teils, Speichergrenze je Worker, die Wahl des Attributs im Schlüssel der Suche, Messung auf dem Telefon.
- Entscheidung: Die Helfer-Worker folgen dem Baum auf dem Bildschirm. Vor Bewertungen und Knotenstärke bringt die Gruppe einen Helfer auf den aktuellen Stand (Build, angezeigter Baum, Haupt-Skill); Kandidaten sind Unterschiede zu diesem Baum. Eine Gruppe mit einem Worker nutzt ihn, wie er ist. Geprüft: Nach `setTree` ist `evaluate` gleich `setTree` auf alle 22 Kennzahlen, je 8 bis 9 Kandidaten auf zwei geänderten Bäumen je Vergleichs-Build. Ändert sich Build, Baum oder Haupt-Skill während einer Rechnung, wird ihr Ergebnis verworfen.
- Neuer Befehl `powerGroups`: ordnet die Knoten ohne Rechnung nach gleicher Wirkung. 3.261 bis 3.450 Knoten fallen in 1.436 bis 1.529 Gruppen; das Wärmebild rechnet je Gruppe einmal. `nodePower` rechnet den Wert der Attributknoten nur noch im ersten Teil einer geteilten Liste.
- M3 Schritt 3, Suchkern für den echten Rechenkern: Das Ziel liest Attributanforderungen und freien Spirit aus PoB2s Kennzahlen; ein Build, der eine Anforderung schon verfehlt, darf nicht schlechter werden. Kandidaten tragen die Wahl der Attributknoten, auch im Schlüssel des Zwischenspeichers. Die gierige Wahl bekommt höchstens die Hälfte von Zeit und Bewertungen und nach einem Treffer kleinere Runden (12 statt 48): im Test mit 30 gleichen Ästen 79 statt 141 Bewertungen bei gleichem Ergebnis.
- Neuer Ablauf `createOptimiserRun` (`app/src/optimizer/run.ts`): holt die Knotenstärke der nahen bedeutenden Knoten als Schätzung, wählt das Attribut mit dem größten Gewinn für neue Attributknoten, startet die Suche auf der Gruppe von Workern und meldet Zustand, Fortschritt, Abbruch und „Build geändert" über Signale. Noch offen: Anbindung an die Oberfläche und Messung am echten Rechenkern.
- Wärmebild der Knotenstärke (Pull Request 26, M2-Aufgabe, zugleich Schritt 1 von M3): Der Schalter „Node value“ über dem Baum bietet Aus, Schaden und Verteidigung. Jeder noch nicht belegte Knoten bekommt einen grünen Schein, heller und größer, je mehr er allein bringt; die Knotendetails nennen den Gewinn in Prozent, bei Attributknoten je Wahl. Grün, weil Rahmen und Linien des Baums golden sind (die erste Fassung in Gold war im echten Baum nicht zu lesen). Im Überblick bleiben die 25 stärksten Knoten mit mindestens 16 Pixel sichtbar, schwächere verschwinden unter 5 Pixel und kommen beim Hineinzoomen zurück.
- Rechnung: je Gruppe gleicher Wirkung einmal (`powerGroups`), in Teilen, die nächsten Knoten zuerst; die Teilgröße richtet sich nach der gemessenen Zeit (Ziel 300 ms je Teil). Jede Änderung am Build bricht ab und beginnt neu; das alte Bild bleibt stehen, bis der erste neue Teil da ist.
- Am echten Rechenkern im Browser gemessen (Desktop, 4 Worker, Vergleichs-Build Druid): erste Werte nach 0,6 bis 2 s, alle 1.529 Gruppen nach rund 10 s, Bildabstand durchgehend 16,7 ms, Zoomen währenddessen 46 bis 63 ms, keine Fehler in der Konsole. Größter Gewinn eines Knotens: 8,9 % Schaden. Selbst nachgeprüft: Lint sauber, 423 Tests mit echtem Export, 59 feste und 5 Live-End-to-End-Tests.
- Offen: Nach jedem belegten Knoten rechnet das Wärmebild den ganzen Baum neu (rund 10 s am Desktop); ein Zwischenspeicher für unveränderte Gruppen fehlt. Nicht gemessen: Telefon mit einem Worker und ein warmer Zwischenspeicher. Das README-Bild oben zeigt jetzt das Wärmebild statt der Zahlenleiste.
- Nachtrag zum Wärmebild (Pull Request 27): Nach einer Änderung am Baum bleibt der alte Schein stehen und wird Teil für Teil ersetzt, statt für rund 10 s zu verschwinden. Ein belegter Knoten verliert seinen Schein sofort. Die Knotendetails zeigen für noch nicht neu gerechnete Knoten „Damage: updating“ statt einer veralteten Zahl.
- Optimierer in der Oberfläche (M3 Schritt 4, erste Fassung, Pull Request 28): Knopf „Optimise“ neben dem Wärmebild, sobald ein Build mit Zahlen geladen ist. Einstellen: Ziel (Schaden, Verteidigung, beides) und wie viele belegte Punkte umziehen dürfen (0, 5, 10, 20). Während der Suche: Zahl der probierten Bäume, bester Gewinn bisher, „Stop and show the best so far“ und Abbruch. Ergebnis: neue und entfernte Knoten auf dem Baum, Zahlen vorher und nachher mit Unterschied in Prozent; „Apply“ ist ein Schritt der Historie, „Undo“ holt den alten Baum zurück. Zeitlimit 30 s.
- Am echten Rechenkern im Browser zuerst gescheitert: Knoten, die der Rechenkern außerhalb des Builds der App hält (ohne Verbindung belegte Knoten, Waffenset-Knoten, geschenkte Knoten), galten der Suche als frei oder als verschiebbar. Jetzt sind sie für die Suche gesperrt oder fest, und die Suche gibt nur die Punkte aus, die die Kopfzeile als frei zeigt. Fehlermeldungen zeigen nur die erste Zeile, ohne Lua-Aufrufliste.
- Probelauf (Desktop, 4 Worker, zwei Vergleichs-Builds, 10 Punkte dürfen umziehen): Druid +13,2 % Schaden nach 6,8 s (EHP -0,3 %); Mercenary +36,6 % Schaden nach 29,8 s, aber EHP -23,9 %; Ziel Verteidigung: EHP +11,7 % und +51,1 %. Nach „Apply“ stimmen alle Zahlen der Leiste mit dem Vorschlag überein, der Punktezähler bleibt im Rahmen, „Undo“ stellt die alten Zahlen her. Bildabstand 16,7 ms, keine Fehler in der Konsole. Das Wärmebild rechnet nach einer Suche nicht neu, wenn sich nichts geändert hat.
- Messung der Suche unter Node (24 Läufe, drei Vergleichs-Builds): jedes Ergebnis stimmt mit `setTree` überein; die Suche endet meist nach 4 bis 14 s von selbst (sechs Neustarts ohne Verbesserung); 10 bis 30 % der Versuche lehnt der Rechenkern ab, weil außerhalb gehaltene Knoten an entfernten hängen.
- Offen: Das Ziel „Schaden“ darf die Verteidigung beliebig senken (der Vorschlag zeigt es, begrenzt es aber nicht). Annehmen und Ablehnen je Ast, Knoten festhalten oder ausschließen in der Oberfläche, Telefonmessung, 2 bis 4 Worker-Neustarts je Suche (Austauschregel folgt mit der Messung).
- Fehler bei „Undo“ behoben (Pull Request 29): Die App schickte bei `setTree` die Waffenset-Zuordnung der Knoten nicht mit; der Rechenkern behält sie nur, solange ein Knoten im Baum bleibt. Ein entfernter und per „Undo“ zurückgeholter Waffenset-Knoten kam deshalb ohne sein Set zurück, und die Zahlen wichen ab (Mercenary: 311.859 statt 305.663 Schaden). Jetzt gehen die Waffensets des eingelesenen Builds bei jeder Baumänderung mit, solange der Build noch vom Import abstammt. Das war auch die eigentliche Ursache des Zählers 128/123 und des fehlgeschlagenen „Undo“ beim Optimierer. Am echten Rechenkern mit drei von Hand entfernten Knoten nachgestellt; selbst nachgeprüft: Lint, 457 Tests, 71 feste und 5 Live-End-to-End-Tests.
