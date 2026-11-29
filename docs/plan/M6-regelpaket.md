# M6: Regelpaket und Level-Leitfaden

Stand: 29. November 2026. Idee des Auftraggebers vom selben Tag. Dieser Plan gehört zur Zeile „Skill Z spielbar machen“ in `task_plan.md` und ersetzt Schritt 3 („Level-Zeitstrahl“) in `docs/plan/M6-skill-z.md`.

## Ziel

Der Spieler nennt Klasse, Aufstieg und Skill (Beispiel: Infernalist mit Raging Spirits). Er bekommt einen Leitfaden von Level 1 bis 100: je Abschnitt die Punkte im Baum, die Gems, die Support Gems und was bei der Ausrüstung zuerst zählt. Derselbe Auftrag liefert bei gleicher Spielversion immer dasselbe Ergebnis. Ein Sprachmodell (Claude Desktop über den MCP-Server) bekommt die Regeln des Spiels mitgeliefert, statt sie zu raten.

## Grundsätze

- Wiederholbar: gleiche Eingabe, gleicher PoB2-Commit, gleicher Startwert der Suche ergeben dieselbe Ausgabe. Die Ausgabe nennt alle drei.
- Jede Regel hat eine Quelle (Datei und Commit von PoB2, oder eine öffentliche Seite mit Datum).
- Jede Zahl kommt aus der Engine. Das Sprachmodell rechnet nicht; es erklärt und ordnet.
- Kein Auslesen von Spieldateien. Keine Spieldaten im Repository, außer der kleinen Datei aus Teil B.
- Neue Spielversion heißt: PoB2-Pin heben, Paket neu erzeugen, Unterschied ansehen. Keine Handarbeit an abgeleiteten Regeln.

## Was das Regelpaket enthält

### Teil A: zur Laufzeit aus dem gepinnten PoB2 abgeleitet (nichts davon liegt im Repository)

- Punkte je Level und Punkte aus Quests. PoB2 führt die Quest-Belohnungen in `Data/QuestRewards.lua`: 29 Einträge mit Akt, Gebiet, Gebietslevel und Belohnung (Baum-Punkte, Waffenset-Punkte, Widerstände, Geist, Leben).
- Widerstands-Abzug je Akt (aus PoB2s Konfiguration).
- Je Gem: ab welchem Level welche Stufe spielbar ist, welche Attribute sie verlangt, welche Support Gems passen.
- Zahl der Support-Plätze und Gem-Stufe je Level, so wie `createBuild` sie annimmt (heute Konstanten in `api.lua`; sie werden benannt als Annahme, nicht als Spielregel).
- Klassen, Aufstiege, Aufstiegspunkte.

### Teil B: von Hand gepflegt, klein (im Repository; vom Auftraggeber am 29. November genehmigt)

Was PoB2 nicht kennt: wann die Aufstiegsprüfungen erreichbar sind, in welchem Level-Bereich welcher Akt liegt, woher Gems und Support Gems kommen. Geschätzt unter 60 Zeilen.

Der Auftraggeber hat die Datei als dritte Ausnahme von „keine Spieldaten“ erlaubt, mit der Auflage: deterministisch und wiederholbar, für 0.5.5 jetzt und für 1.0, sobald die Daten verfügbar sind. Daraus folgt:

- Je Spielversion eine eigene Datei (`0.5.5` jetzt, `1.0` später). Eine alte Datei wird nie überschrieben; so bleibt ein Leitfaden für 0.5.5 auch nach dem Start von 1.0 reproduzierbar.
- Jede Zeile nennt Quelle und Datum und ist in eigenen Worten geschrieben, nichts ist aus dem Spiel kopiert.
- Quellen in dieser Reihenfolge: die offizielle Seite (Patch-Notes), poe2db, das Wiki, bekannte Guide-Seiten. Eine erste Recherche am 29. November belegte die Level-Bereiche der Akte und den Einstieg ins Endgame; offen blieben Support-Plätze, Geist-Quellen, Item-Level und die Aufstiegspunkte 5 bis 8. Diese Lücken werden gezielt über poe2db gefüllt (Vorschlag des Auftraggebers).
- Ein Test prüft Form, Quellenangaben und Sortierung; das Paket aus Teil A und B hat eine Prüfsumme, die die Ausgabe nennt.
- Fehlt für eine Spielversion die Datei, sagt die App das und liefert nur Teil A. Sie rät nicht.
- Die Ausnahme wird in `CLAUDE.md` unter den festen Regeln eingetragen, im selben Pull Request wie die Datei.

## Schritte

1. **Kommando `rules` in der Engine (umgesetzt am 29. November, Pull Request 64).** Liefert Teil A als JSON mit Spielversion und PoB2-Commit. Tests: zwei Läufe ergeben dieselben Bytes; die Summe der Quest-Punkte stimmt mit dem überein, was `createBuild` bei Level 100 annimmt; jede Regel trägt ihre Quelle.
2. **MCP (umgesetzt am 29. November, Pull Request 64; die Resource ist offen).** Zwei Tools: `get_rules` und `get_skill_rules`. Eine Resource ginge ohne Änderung am Rust-Teil, nur in `app/src/tools/mcp.ts`; sie kommt, wenn ein Client sie braucht. Ursprünglicher Plan: Resource `rules` und ein Tool, das sie liefert. Die Beschreibungen der vorhandenen Tools verweisen darauf. Test mit dem vorhandenen MCP-Client-Test.
3. **Reihenfolge der Punkte (umgesetzt am 29. November, Pull Request 66; noch nicht mit der Oberfläche verbunden).** Aus einem fertigen Baum (von „Optimise“) macht die Engine eine Reihenfolge: Schritt für Schritt wird unter den erreichbaren Knoten des Baums der genommen, der die Zielzahl am meisten hebt. Das ergibt für jedes Level genau einen Teilbaum, der im nächsten enthalten ist. Geschätzte Kosten: etwa 1 000 Kandidaten, wenige Sekunden. Vorher messen. Gemessen an fünf Builds (drei Referenz-Builds, zwei aus „New build“): 600 bis 1 150 Kandidaten, 5 bis 15 Sekunden unter Node; alle 552 Teilbäume mit `setTree` nachgerechnet, keine Abweichung. Umgesetzt ist es rückwärts: Vom vollen Baum wird immer das Blatt zurückgenommen, das am wenigsten kostet; die umgekehrte Liste ist die Reihenfolge (im Mittel besser als vorwärts: 0,427 gegen 0,388 der Zielzahl über alle Punkte). Die Aufstiegspunkte werden vorwärts geordnet. Kandidaten, die die schnellen Kommandos ablehnen (4 bis 8 je Build), rechnet `setTree` nach; das kostet 0,4 bis 1,8 Sekunden.
4. **Stützpunkte (Engine-Teil umgesetzt am 29. November, Pull Request 65; der Zusammenbau zum Leitfaden ist offen).** Für das Ende jedes Akts und danach alle zehn Level: Gems und Support Gems neu wählen (wie nach „Optimise“), Zahlen aus der Engine. Dazu die Quest-Belohnungen bis dorthin.
5. **Ausrüstungs-Priorität.** Je Stützpunkt rechnet die Engine für jeden Platz, was der Wechsel auf die nächste Ausrüstungsstufe bringt, und ordnet die Plätze danach. Die Aussage lautet „zuerst Waffe, dann Handschuhe“, mit Zahl.
6. **Leitfaden in der App.** Ansicht „Guide“ zum Build, Export als Markdown und als PDF-Datei, die die App selbst schreibt (Entscheidung des Auftraggebers vom 29.11.: kein Umweg über den Druckdialog). Zuerst schlicht: Text, Listen, Seitenzahlen, auf jeder Seite Spielversion, `rulesId` und `campaignId`. Eine hübsche Fassung für den PC kommt danach und hat niedrigere Priorität. Die PDF-Bibliothek wird beim Detailplan gewählt (klein, ohne Netz, gleiche Eingabe ergibt die gleiche Datei). Über MCP als Tool, damit Claude Desktop den Leitfaden holen und erklären kann.
7. **Mobalytics.** Prüfen, ob die Seite einen Import oder ein Format für Guides anbietet. Wenn nicht: Markdown zum Einfügen. Kein Auslesen der Seite, nichts ohne deren Bedingungen.
8. **Begleit-Skills (neu am 29. November).** Ein Build hat mehr als seinen Haupt-Skill. Zuerst eine Messung: jeden aktiven Skill als zweite Gruppe zu einem Build aus `createBuild` legen und festhalten, was PoB2 an den Zahlen des Haupt-Skills ändert (Flüche, Buffs mit Spirit, Hilfs-Skills; welche Schalter in PoB2s Konfiguration nötig sind). Danach der Detailplan: feste Auswahlregel nach gemessenem Gewinn, Grenzen (Fluch-Limit, Spirit), Anzeige in der App, in `get_build` und im Leitfaden. Gleiche Anfrage, gleiche Auswahl. Die Messung ist erledigt; der Detailplan steht unten („Detailplan Schritt 8“). Dazu gehört die Spielweise: welche Skills in welcher Reihenfolge, abgeleitet aus den Rollen.
9. **Der Weg zur Ausrüstung (neu am 29. November).** Wie der Gelegenheitsspieler an die wichtigsten Werte kommt. Siehe „Zielbild des Leitfadens und Reihenfolge“. Dazu gehört die Spielweise (Wunsch des Auftraggebers vom selben Tag): Gute Guides sagen, in welcher Abfolge man die Skills benutzt (zum Beispiel erst der Zauber, der die Geister auslöst, dann der Fluch, dann wieder der Zauber). PoB2 rechnet keine Abfolge; ableitbar ist die Rolle jedes Skills aus seinen Daten (Schaden, Auslöser, Fluch, Dauer-Buff, Bewegung) und daraus eine feste Reihenfolge-Regel. Der Leitfaden bekommt je Stufe einen Abschnitt „How to play“ mit festem Wortlaut und dem Hinweis, dass die Abfolge abgeleitet und nicht gerechnet ist; der Assistent bekommt Rollen und Fakten über `get_build` und `get_guide` und erklärt frei darauf. Wichtig für Skills wie Raging Spirits, die erst durch einen anderen Skill wirken: Ohne den Auslöser ist der Build nicht spielbar, die App muss ihn mitplanen.

## Detailplan Schritt 4: Stützpunkte

Stand: 29. November 2026, nach Pull Request 64. Schritt 4 liefert Daten und eine Messung, keine Oberfläche (die kommt mit Schritt 6).

### Eingabe und Grenzen

- Ein Build aus „New build“ (angenommene Ausrüstung): Klasse, Aufstieg, Skill, Ausrüstungsstufe, ausgeschlossene Support Gems, dazu sein Baum und die Reihenfolge der Punkte aus Schritt 3.
- Ein importierter Build mit eigenen Gegenständen bekommt in der ersten Fassung nur die Reihenfolge der Punkte. Die Engine lehnt die Neuwahl dort ab (`ownGear`), und der Leitfaden sagt das.
- Ist der Skill auf einem Stützpunkt noch nicht spielbar (`skillDisabled` oder Gem-Anforderung über dem Level), nennt der Stützpunkt das Level, ab dem er spielbar ist (`skillRules`), und keine Schadenszahl. Einen Ersatz-Skill für die ersten Level wählt die erste Fassung nicht.

### Welche Level (reine Funktion `checkpointLevels(rules, campaign, buildLevel)`)

- Mit Faktendatei: das letzte Gebietslevel jedes Akts (`acts.actN`, Wert `lastAreaLevel`; für 0.5.5: 15, 31, 45, 53), beschriftet „End of Act N“. Danach jedes volle Zehner-Level über dem letzten Akt-Ende (60, 70, 80, 90, 100). Das Level des Builds ist immer der letzte Stützpunkt; höhere Level entfallen.
- Ohne Faktendatei: jedes Zehner-Level, und der Leitfaden sagt, dass die Akt-Grenzen fehlen. Es wird nie die Datei einer anderen Version benutzt.

### Wie viele Punkte auf einem Level (reine Funktion `pointsAtLevel(rules, campaign, level)`)

- Baum-Punkte: `(level - 1) * passivePointsPerLevel` plus die Quest-Punkte aller Einträge in `rules.questRewards` mit `areaLevel <= level`. Beides stammt aus Teil A. Obergrenze ist die Zahl der geordneten Knoten.
- Aufstiegspunkte: 2 ab dem ersten Stützpunkt, dessen Level das Gebietslevel der ersten Prüfung erreicht (`ascendancy.sekhemasentrance`, belegt). Die Schritte 2 bis 4 sind in 0.5.5 nicht belegt (`ascendancy.steps` steht unter `unconfirmed`). Dafür gilt eine Planer-Annahme an einer Stelle (`ASCENDANCY_STEP_LEVELS`: Ende von Akt 3, Level 65, Level 75), die jeder Leitfaden als Annahme nennt. Sobald eine Faktendatei die Schritte belegt, gewinnt der Fakt.
- Die Engine zählt nach: `countPoints` muss auf jedem Stützpunkt mit der App übereinstimmen.

### Engine: ein neues Kommando `checkpoint`

`{level, tree, tier, exclude}` auf dem Build, den der Worker hält. Es setzt das Level und den Teilbaum, hebt oder senkt den Skill-Gem auf die Stufe, die das Level erlaubt (`gemLevelFor`), macht die Ausrüstung der Stufe für dieses Level neu (`equipGear`) und wählt die Support Gems neu (`chooseSupports`, mit der Zahl der Plätze und der Gem-Stufe für das Level, ohne die ausgeschlossenen). Antwort wie `createBuild`, dazu die Gem-Stufe. Das Kommando ruft die vorhandenen lokalen Funktionen auf und kopiert keine Logik; es lehnt einen Build mit eigenen Gegenständen ab, bevor es etwas ändert.

Im Pool: `checkpoints(liste, {signal, onProgress})` rechnet auf einem Helfer (bei einem Worker: Worker 0) einen Stützpunkt nach dem anderen. Danach gilt der Stand des Helfers als unbekannt (`slot.applied = emptyState()`, wie bei `createBuildCode`), der nächste Abgleich lädt den Build neu. Ändert sich der Build währenddessen, ist die Antwort „superseded“.

### Ausgabe je Stützpunkt

Beschriftung und Level; Baum-Punkte und Aufstiegspunkte; die Knoten seit dem letzten Stützpunkt in ihrer Reihenfolge; Gem-Stufe; Support Gems mit dem Unterschied zum vorigen Stützpunkt; die Zahlen der Engine (dieselben wie in der Zahlenleiste); die Quest-Belohnungen bis dorthin (aus `rules.questRewards`, Wahlmöglichkeiten als Wahl); der Widerstands-Abzug des Akts; die Ausrüstung (für Schritt 5); die Annahmen.

### Wiederholbar

- Der Leitfaden nennt im Kopf: Spielversion, PoB2-Commit, `rulesId`, `campaignId`, Prüfsumme des Build-Codes, Zielzahl. Kein Datum und keine Uhrzeit in den Daten.
- Feste Reihenfolge der Schlüssel und Listen; Test: zwei Läufe ergeben denselben Text.
- Keine Zufallszahlen. Bei gleichem Wert entscheidet die Knoten-Nummer oder die Gem-Kennung.

### Tests und Messung

- Engine-Test für `checkpoint`: Gem-Stufe und Zahl der Support Gems passen zum Level (Level 1, 31, 100); ein importierter Build wird abgelehnt und bleibt unverändert; zwei Aufrufe antworten gleich.
- Unit-Tests für `checkpointLevels` und `pointsAtLevel` mit erfundenen Regeln, mit und ohne Faktendatei.
- Gemessen (Node, WebAssembly, kleiner Baum): Level 15 etwa 0,6 Sekunden, Level 45 etwa 1,6, Level 100 etwa 3,2; neun Stützpunkte zusammen rund 15 Sekunden am PC. Ziel: ein Leitfaden mit 9 Stützpunkten in unter 30 Sekunden am PC, mit Fortschrittsanzeige. Die Zeit am Telefon misst der Auftraggeber.

## Detailplan: Zusammenbau des Leitfadens

Stand: 29. November 2026, nach Pull Request 65. Der Zusammenbau verbindet die Reihenfolge der Punkte (Schritt 3) mit den Stützpunkten (Schritt 4) zu einem Datenmodell und einem festen Text. Er liefert noch keine Ansicht und keine PDF-Datei (Schritt 6); beide lesen später dasselbe Datenmodell.

### Zwei Teile, getrennt

- `assembleGuide(eingaben)` in `app/src/guide/guide.ts`: reine Funktion ohne Engine. Sie bekommt alles fertig gerechnet (Regelpaket, Reihenfolge, Stützpunkt-Level, Punkte je Level, Antworten der Engine) und baut das Datenmodell. Nur sie entscheidet, was im Leitfaden steht; darum ist sie mit erfundenen Daten vollständig testbar.
- `makeGuide(pool, build, optionen)` in `app/src/guide/make.ts`: der Ablauf mit der Engine. Regelpaket holen, Reihenfolge rechnen, Liste der Stützpunkte bilden, `pool.checkpoints` aufrufen, `assembleGuide` aufrufen. Mit Abbruch-Signal und Fortschritt (zwei Abschnitte: Reihenfolge, Stützpunkte). Ändert sich der Build währenddessen, ist die Antwort „superseded“.
- `guideText(guide)` in `app/src/guide/text.ts`: reine Funktion, macht aus dem Datenmodell Markdown. Die PDF-Datei und die Ansicht bauen später auf dem Datenmodell auf, nicht auf dem Markdown.

### Vom Level zum Teilbaum

- Die Reihenfolge liefert Schritte; jeder Schritt ist ein zusammenhängender Weg, der im zahlenden Knoten endet. Der Leitfaden legt die Knoten aller Schritte in Klick-Reihenfolge hintereinander: eine Liste für den Baum, eine für den Aufstieg.
- Teilbaum auf Level L: die ersten `min(Punkte(L), Länge)` Knoten der Baum-Liste und die ersten `min(Aufstiegspunkte(L), Länge)` der Aufstiegs-Liste (`pointsAtLevel`). Ein Schnitt mitten in einem Schritt ist erlaubt; der Teilbaum bleibt verbunden. Jeder Teilbaum ist im nächsten enthalten.
- Attribut-Wahl: Der Teilbaum trägt die Wahl genau der Knoten, die er enthält.
- Knoten, die die Reihenfolge nicht ordnet (`notOrdered`: Knoten der Waffen-Sets, lose Knoten), stehen in einem eigenen Abschnitt „nicht eingeordnet“ und sind in keinem Teilbaum vor dem letzten. Der letzte Stützpunkt rechnet den vollen Baum des Builds.
- Die Engine zählt nach: Auf jedem Stützpunkt muss `counted.used` zur Länge des Baum-Teils passen, `counted.ascendancyUsed` zum Aufstiegs-Teil, und `unknownNodes` muss leer sein. Weicht etwas ab, trägt der Stützpunkt einen sichtbaren Hinweis; es wird nichts still korrigiert.

### Datenmodell (feste Reihenfolge der Schlüssel)

- Kopf: `format` (Zahl, beginnt bei 1), Spielversion, PoB2-Commit und Upstream-Commit, `rulesId`, `campaignId` (oder „keine“), `inputId`, Klasse, Aufstieg, Skill, Level des Builds, Ausrüstungsstufe, ausgeschlossene Support Gems, Zielzahl.
- `inputId`: die ersten 16 Hex-Zeichen von SHA-256 über den festgelegten Text des Auftrags (Klasse, Aufstieg, Level, Knoten aufsteigend, Attribut-Wahl nach Knoten, Skill, Stufe, Ausschlüsse aufsteigend, Zielzahl). Das ersetzt die „Prüfsumme des Build-Codes“ aus dem ersten Plan: Der Build-Code ist gepackt und enthält mehr, als der Leitfaden benutzt; der Auftrag ist genau das, wovon der Leitfaden abhängt.
- Annahmen (Liste von Sätzen, jede nur einmal): die Sätze aus `pointsAtLevel`, die angenommene Ausrüstung mit Stufe, die Zahl der Support-Plätze je Level, fehlende Fakten.
- Abschnitt je Stützpunkt: Beschriftung, Level, Punkte (Baum, Aufstieg), die Knoten seit dem vorigen Stützpunkt in Reihenfolge (Nummer und Name), Gem-Stufe, Support Gems, dazu „neu“ und „entfällt“ gegenüber dem vorigen Stützpunkt, Zahlen der Engine, Quest-Belohnungen mit Gebietslevel über dem vorigen und bis zu diesem Stützpunkt, Widerstands-Abzug (aus Teil A), Ausrüstung (für Schritt 5), Hinweise.
- Ist der Skill auf einem Stützpunkt nicht spielbar, steht dort keine Schadenszahl, sondern das Level, ab dem er spielbar ist (`skillRules`).
- Importierter Build (eigene Gegenstände): nur Kopf, Annahmen und die Reihenfolge der Punkte, nach denselben Leveln gegliedert, ohne Zahlen. Der Leitfaden sagt, warum.

### Wiederholbar

- Kein Datum, keine Uhrzeit, keine Zufallszahl im Verzeichnis `app/src/guide/`. Ein Test durchsucht die Quelldateien nach `Date`, `Math.random` und `toLocale`.
- Zahlen im Text mit fester Schreibweise (Punkt als Dezimalzeichen, feste Stellen), nie nach der Sprache des Geräts.
- Listen mit fester Ordnung: Knoten in Klick-Reihenfolge, Support Gems wie die Engine sie wählt, „neu“ und „entfällt“ nach Kennung, Annahmen in der Reihenfolge ihres ersten Auftretens.
- Der Text ist Englisch wie die App. Ändert sich der Aufbau des Textes, steigt `format`.
- Test: `makeGuide` zweimal mit demselben Auftrag ergibt denselben Text, Byte für Byte, auch mit drei Workern (die Reihenfolge darf nicht davon abhängen, welcher Worker zuerst antwortet).

### Kosten

- Reihenfolge: 5 bis 15 Sekunden unter Node (Schritt 3), mit Nachrechnen der abgelehnten Kandidaten. Die erste Messung (88 Sekunden mit Nachrechnen) stammte aus der Zeit, bevor die Knoten der Waffen-Sets mitgeführt wurden.
- Stützpunkte: neun Stück rund 15 Sekunden am PC. Ziel für den ganzen Leitfaden: unter 30 Sekunden am PC, mit Fortschritt und Abbruch. Die Zeit am Telefon misst der Auftraggeber.
- Gemessen mit `makeGuide` (Pull Request 67; Witch, Infernalist, Raging Spirits, Level 100, 117 Knoten, unter Node): Reihenfolge 8 bis 10 Sekunden, neun Stützpunkte 30 bis 35 Sekunden, weil sie dort nacheinander auf einer Engine laufen. Das Ziel ist damit verfehlt. Abhilfe mit der Ansicht: Der Pool verteilt die Stützpunkte auf seine Helfer (drei am PC); erwartet sind dann 10 bis 12 Sekunden.
- Der fertige Leitfaden wird im Speicher gehalten, solange `inputId`, `rulesId` und `campaignId` gleich bleiben.

### Tests und Messung

- Unit-Tests für `assembleGuide` und `guideText` mit erfundenen Daten: Teilbäume wachsen und enthalten einander; Deckelung bei kurzer Reihenfolge; Unterschied der Support Gems; Quest-Belohnungen landen im richtigen Abschnitt; jede Annahme steht einmal im Text; Build ohne Faktendatei; importierter Build; Hinweis bei abweichender Zählung.
- Messung mit der echten Engine (wie die Messung von Schritt 3): Infernalist-Witch mit Raging Spirits auf Level 100 aus „New build“ und „Optimise“. Vorab prüfen, dass der Skill eine Schadenszahl gibt (`usableSkills`). Zwei Läufe, gleicher Text; Zeit je Abschnitt; die Zählung der Engine stimmt auf jedem Stützpunkt.
- Noch zu prüfen: ein Stützpunkt auf Level 1 (Build auf Level 1) und ein Build ohne angenommene Ausrüstung mit der echten Engine (mit erfundenen Daten ist beides getestet); `ownGear` verlangt mindestens einen gemachten Gegenstand.

### Reihenfolge der Arbeit

1. Schritt 3 abschließen (erledigt, Pull Request 66).
2. Datenmodell, `assembleGuide`, `guideText` mit Unit-Tests (erledigt, Pull Request 66).
3. `makeGuide` mit der Messung an der echten Engine (erledigt, Pull Request 67). Ergebnis: Raging Spirits gibt eine Schadenszahl; zwei Läufe ergeben denselben Text; die Zählung der Engine stimmt auf jedem Stützpunkt. Rückwärts gegen vorwärts auf diesem Build, Schaden je Stützpunkt: 18,7 gegen 16,8 (Level 15), 161 gegen 101 (31), 328 gegen 198 (45), 526 gegen 390 (53), 722 gegen 489 (60), 1 626 gegen 1 280 (70), ab Level 80 gleich. Rückwärts bleibt.
   Befunde, die offen bleiben: (a) `checkpoint` rechnet jeden Stützpunkt mit PoB2s Standard für den Resistenz-Abzug (Endgame, −60 %); die Resistenzen der frühen Akte sind damit falsch. Behoben mit Pull Request 68: `checkpoint` nimmt den Abzug als optionales Feld, der Leitfaden gibt den Abzug des Akts mit und nach der Kampagne den letzten der Liste (als Annahme benannt). Nachmessung am Raging-Spirits-Build: Level 15 Feuer 10 %, Kälte 60 %, Blitz 10 % (vorher −50, 0 und −50 %), Level 31 je 9 % (vorher −41 %), Level 45 je −10 % und Level 53 je −20 % (vorher je −50 %); ab Level 60 unverändert, zwei Läufe bytegleich. (b) Die Suche hört von selbst auf, wenn kein Knoten den Schaden mehr hebt: Der Baum der Messung nutzt 113 von 123 Punkten und 4 von 8 Aufstiegspunkten. Der Leitfaden sagt das jetzt („113 of 123“ und ein Hinweis); dass „Optimise“ die übrigen Punkte sinnvoll ausgibt (zum Beispiel für Leben), gehört zur Suche und steht in `task_plan.md`. (c) Der Leitfaden beginnt mit 16 Attributknoten in Folge; das ist der Weg zum ersten Minion-Cluster und bei beiden Reihenfolgen so.
4. Danach Schritt 5 (Ausrüstungs-Priorität) als weiterer Abschnitt je Stützpunkt, dann Schritt 6 (Ansicht, PDF, MCP-Tool).

## Detailplan Schritt 6: die PDF-Datei

Entscheidung (29. November): Die App schreibt die PDF-Datei mit einem eigenen kleinen Schreiber, `app/src/guide/pdf.ts`, ohne Bibliothek.

Warum kein fertiges Paket: Die Datei soll für dieselbe Eingabe Byte für Byte gleich sein. Fertige Pakete schreiben von sich aus ein Erstellungsdatum und eine zufällige Dateikennung hinein, und eingebettete Schriften machen die Datei groß. Für eine schlichte Textseite braucht es wenig: Seiten, Text, zwei Schriften.

- **Schriften:** die Standardschriften Helvetica und Helvetica-Bold, die jeder PDF-Betrachter mitbringt; nichts wird eingebettet. Zeichensatz WinAnsi. Ein Zeichen außerhalb davon wird durch „?“ ersetzt und im Test gemeldet (Knotennamen und Support Gems des gepinnten PoB2 werden einmal dagegen geprüft).
- **Seite:** A4 hoch, feste Ränder. Zeilenumbruch nach den festen Zeichenbreiten der beiden Schriften (eine Tabelle im Quelltext), nie nach einer Messung im Browser.
- **Inhalt:** aus dem Datenmodell (`Guide`), nicht aus dem Markdown: Titel, Kopf, Annahmen, je Stützpunkt Überschrift, Punkte, nummerierte Knoten, Support Gems, Zahlen, Quest-Belohnungen, Hinweise. Eine Überschrift steht nie allein am Seitenende.
- **Fußzeile:** „page n of m“, Spielversion, `rulesId`, `campaignId`, `inputId`. Kein Datum, keine zufällige Kennung; die Dateikennung im PDF besteht aus `inputId` und `rulesId`. Keine Kompression: Sie könnte je Gerät andere Bytes ergeben.
- **Speichern:** über den Weg, den die `.build`-Datei schon nimmt (Dialog am PC, Teilen am Telefon).
- **Tests:** dieselbe Eingabe ergibt dieselben Bytes; die Verweistabelle der Datei stimmt (jede Position zeigt auf ihr Objekt); in einem Container liest ein fremdes Werkzeug (poppler oder qpdf) die Datei ohne Warnung und gibt den Text der Seiten zurück; ein langer Leitfaden bricht richtig um.

Die hübsche Fassung für den PC (eigene Schrift, Farben, Baum-Ausschnitte) kommt später und darf dann ein Paket nehmen.

Stand (Pull Request 69): Der Schreiber ist gebaut, noch ohne Knopf in der App. `guideBlocks` (`blocks.ts`) ist die gemeinsame Liste für Markdown und PDF; das Markdown ist Byte für Byte gleich geblieben. Die Zeichenbreiten stammen aus Adobes AFM-Dateien (aus dem npm-Paket `pdfkit` 0.13.0 in einem Container geholt, per Skript in `pdf-widths.ts` geschrieben; geprüft: Leerzeichen 278, „A“ 667 und 722). Der echte Leitfaden (Witch, Infernalist, Raging Spirits, Level 100) ergibt 10 Seiten und 41 KB. `qpdf --check` und poppler lesen die Datei ohne Warnung; sie trägt kein Datum. Abweichungen vom Plan: Tabulator und Zeilenwechsel in einem Text werden zum Leerzeichen (PoB2 schreibt sie in Quest-Belohnungen), das Listenzeichen ist der Punkt aus WinAnsi, der Titel in den Dateiangaben steht bei Sonderzeichen in UTF-16. Offen: Speichern-Knopf (kommt mit der Ansicht), Prüfung aller Knoten- und Support-Gem-Namen des gepinnten PoB2 gegen WinAnsi, und der Text selbst (Kopf mit technischen Angaben zuerst, „Act 1: Act 1.“ doppelt, Zeilenwechsel in Quest-Belohnungen im Markdown).

## Detailplan Schritt 6: die Ansicht „Guide“ und `get_guide`

Stand: Der Unterbau ist gebaut (Pull Request 71): `pool.checkpoints` verteilt auf alle Helfer, `app/src/engine/guide-session.ts` und `guide-deps.ts`, MCP-Tool `get_guide`. Gemessen im Live-Test (echte Engine im Browser auf dem Entwicklungsrechner, neuer Witch-Build auf Level 60 nach einem Optimise-Vorschlag): Leitfaden in 11,2 Sekunden, davon etwa 5,6 Sekunden für die Stützpunkte. Die Ansicht ist gebaut (Pull Request 73): `ui/GuideDialog.tsx` zeigt die Blöcke aus `guideBlocks` (`layoutGuide` in `ui/guide-view.ts`: je Stützpunkt ein aufklappbarer Abschnitt, der erste offen; die technische Liste und die Annahmen stehen eingeklappt am Ende unter „About this guide“). „Save as PDF“ läuft über `saveBytesFile` in `ui/game-file.ts`; die Tauri-Berechtigung `fs:allow-write-file` kam dazu. Optimise startet nicht, solange ein Leitfaden läuft (`blocked` in `createOptimise`). Abweichungen vom Entwurf: Notables sind nicht hervorgehoben (die Blöcke tragen das nicht); der Einleitungssatz sagt „to your build's level“ statt „to 100“; am Telefon steht der Zugang nur im Blatt „More“. Nicht geprüft: Speichern der PDF in der Tauri-App am PC und am Telefon (der Auftraggeber testet). Offen: Tipp auf einen Knoten zeigt ihn im Baum; Ausrüstung je Stützpunkt (Schritt 5); Text für Gelegenheitsspieler glätten (erledigt mit Format 2, Pull Request 74: Die Reihenfolge wird über die Knoten erzählt, die nicht klein sind; kleine Knoten stehen ohne Nummer als „On the way“ dabei, gleiche Nachbarn zusammengefasst, Attribut-Knoten als „Intelligence (4 attribute nodes)“; die technische Liste steht am Ende unter „About this guide“. `OrderNode` trägt dafür die Art des Knotens. Die zweite Kennung der PDF-Datei trägt das Format, damit zwei Wortlaute desselben Leitfadens verschiedene Kennungen haben).

### Zwei Pull Requests

1. **Unterbau, ohne Oberfläche.** `makeGuide` läuft in der App-Sitzung mit dem Pool; MCP-Werkzeug `get_guide`.
2. **Ansicht.** Blatt „Leveling guide“ mit Fortschritt, Abschnitten, „Copy as text“ und „Save as PDF“. Gestaltung entscheide ich an Bildschirmfotos; danach APK an den Auftraggeber.

### Unterbau

- `pool.checkpoints` verteilt die Stützpunkte auf alle Helfer (gemeinsame Warteschlange wie `evaluateMany`, Antworten an ihrem Platz in der Liste). Jeder Helfer wird einmal auf den Stand gebracht und gilt danach als unbekannt. Abbruch: Antwort enthält nur den lückenlosen Anfang der Liste. Erwartung: 10 bis 12 s statt 30 bis 35 s bei drei Helfern; am Telefon (ein Helfer) bleibt es bei der Reihe.
- Sitzung: Signal `guide` mit `idle | running {phase, done, total} | ready {guide, text, madeFor} | failed {message} | superseded`. `makeGuideNow()` und `cancelGuide()`. `madeFor` ist ein Abdruck des Builds (gespeicherter Baum, Hauptskill, Annahmen); weicht der Build auf dem Bildschirm ab, zeigt die Ansicht „The build changed since this guide was made“ mit „Make again“. Der Leitfaden bleibt nur im Arbeitsspeicher.
- Leitfaden und Optimise nutzen dieselben Helfer: Läuft eines, lehnt das andere ab („busy“). Eine Änderung am Baum während des Laufs beendet ihn als „superseded“; nie ein halber Leitfaden.
- `get_guide` nach dem Muster von `optimise`: startet den Lauf oder meldet den Fortschritt; fertig gibt es den Leitfaden als Daten und als Markdown. Es ändert den Build nicht. Importierte Builds bekommen die Reihenfolge ohne Zahlen je Stützpunkt, wie `makeGuide` es heute liefert.

### Ansicht

- Zugang: Knopf „Leveling guide“ in der Leiste neben Optimise (PC), im Blatt „More“ (Telefon). Nur wenn die Engine einen Build hält.
- Leer: ein Satz („A step-by-step plan from level 1 to 100: which passive nodes to take in which order, and how your character stands after each act. Takes about a minute.“) und „Make guide“.
- Lauf: Balken mit Text („Ordering the passive tree“, „Calculating level 45 (3 of 9)“) und „Cancel“.
- Fertig: Kopfzeile (Klasse, Aufstieg, Skill, Spielversion), darunter je Stützpunkt ein aufklappbarer Abschnitt („Level 15 · end of Act 1“), der erste offen: Knoten in Reihenfolge (Notables hervorgehoben), Zahlen der Engine, Belohnungen der Kampagne, Hinweise. Annahmen stehen einklappbar am Ende. Oben „Copy as text“ und „Save as PDF“ (über die vorhandenen Speicherwege von `game-file.ts`).
- Später: Tipp auf einen Knoten zeigt ihn im Baum; Ausrüstungs-Reihenfolge je Stützpunkt (Schritt 5).

### Tests

- Pool: Verteilung, Reihenfolge der Antworten, Abbruch, „superseded“, ein Helfer.
- Sitzung: Zustände, „busy“ gegen Optimise, Abdruck und „Make again“.
- e2e: Leitfaden mit der Test-Engine machen, Abschnitte aufklappen, Text kopieren, PDF speichern (Bytes beginnen mit `%PDF-1.4`), Telefon-Format.

## Neue Spielversion oder Saison (1.0 und jede spätere)

Auflage des Auftraggebers: deterministisch und wiederholbar, für 0.5.5 jetzt, für 1.0 und für jede spätere Saison. Der Ablauf ist deshalb fest, und ein Test erzwingt ihn.

1. Vor dem Heben des Pins: `app/build.sh rules-dump <Klon> > alt.json`.
2. PoB2-Pin heben (`engine-manifest`, `WRITE_EXPECTED=1 app/engine/compare.sh <Klon>`), dann `app/build.sh rules-dump <Klon> > neu.json` und `diff alt.json neu.json` lesen. An den abgeleiteten Regeln wird nichts von Hand geändert.
3. Nennt PoB2 eine neue Baum-Version, schlägt `engine-test` fehl, bis es eine Faktendatei dafür gibt. Neue Datei `app/src/rules/campaign/<Spielversion>.json` anlegen (Kopie der letzten, `treeVersion` und `checked` anpassen), in `app/src/rules/campaign.ts` eintragen.
4. Jede Zeile der neuen Datei gegen eine Quelle prüfen, die vom neuen Patch spricht (Reihenfolge: offizielle Seite, poe2db, Wiki, Guide-Seiten). Was nicht geprüft ist, wandert nach `unconfirmed`. Eine neue Datei darf ohne einen einzigen Fakt starten.
5. Die Dateien älterer Spielversionen bleiben unverändert. Eine Korrektur an einer Datei ändert ihre Prüfsumme; jede Ausgabe nennt Spielversion, PoB2-Commit, `rulesId` und `campaignId`.
6. Tests laufen lassen. Ziel: ein halber Tag.

Bei einem Patch innerhalb derselben Baum-Version (etwa 0.5.5 auf 0.5.6): neue Datei für die neue Spielversion; die App nimmt für eine Baum-Version die Datei mit der höchsten Spielversion.

Stand der Datei für 0.5.5 (Pull Request 64): 17 belegte Fakten, 8 offene Punkte. Offen sind vor allem: welche Prüfung die Aufstiegspunkte 3 bis 8 gibt (Quellen widersprechen sich, die Trial of Chaos wurde in 0.5.5 umgebaut), die Gebietslevel der Zwischenakte (die abgeleiteten Regeln nennen die Gebietslevel der Quest-Belohnungen), die Stufen-Regel für gefundene Gems, die Gegenstandsstufe.

## Abnahme

- Derselbe Auftrag zweimal: identische Ausgabe.
- Der Leitfaden für einen der drei Referenz-Builds endet bei dessen Baum, und jeder Teilbaum ist in PoB2 gültig.
- Die App funktioniert ohne Sprachmodell; der Leitfaden auch.

## Offen beim Auftraggeber

- Entschieden am 29.11.: Die App schreibt die PDF-Datei selbst, zuerst schlicht; die hübsche Fassung für den PC hat niedrigere Priorität.
- Entschieden am 29.11.: Nutzer und Assistent sollen mehrere Builds speichern, anlegen, ändern und abrufen können; der Assistent darf bestehende Builds direkt ändern. Damit läuft „bestes Build für Raging Spirits mit Infernalist und ein Leitfaden 1 bis 100“ ganz über den Assistenten. Eigener Detailplan folgt nach dem Kern des Leitfadens.
- Entschieden am 29.11.: „Export zu Mobalytics“ meint den Leitfaden (1 bis 100, zum Beispiel Infernalist-Witch mit Raging Spirits auf 0.5.5), nicht die Build-Datei.

## Lehren aus einem Referenz-Guide (nur Aufbau)

Stand: 29. November 2026. Der Auftraggeber hat einen öffentlichen Guide als Vorbild genannt; die Seite ist für automatischen Abruf gesperrt, er hat Bildschirmfotos geschickt. Übernommen wird nur der Aufbau, in eigenen Worten; kein Text, keine Bilder, kein Auslesen.

- Die Stufe ist die Achse (Akt 1, Akt 2, ..., frühes, mittleres, spätes Endgame), und jede Stufe zeigt dieselben Blöcke. Das entspricht unseren Stützpunkten; die Endgame-Stufen entsprechen den Ausrüstungsstufen.
- Die Reihenfolge im Baum wird über die großen Knoten erzählt, nicht über jeden kleinen. Umgesetzt mit Format 2.
- Geplant, je Stützpunkt: ein bis drei Sätze „What changes here“, errechnet aus dem Unterschied zum vorigen Stützpunkt (neue Support Gems, Gem-Level, Aufstiegspunkte, neue Waffen-Basis); die Attribut-Anforderungen der Support Gems (aus `skillRules`); eine Reihenfolge der Support Gems nach gemessenem Gewinn.
- Geplant für Schritt 5: nummerierte Plätze der Ausrüstung und je Platz eine Kette der wichtigsten Werte, beides aus der Engine; Wechsel der Waffen-Basis nach Level aus PoB2s Basis-Daten.
- Lücke: Das Vorbild führt mehrere Skills mit eigenen Support Gems; wir kennen nur den Haupt-Skill (Schritt 8). Die Punkte der Waffen-Sets fehlen in unserer Reihenfolge.
- Nicht übernommen: Meinungstext, Handels-Links, Suchmuster für Händler. Der Leitfaden sagt nur, was die Engine oder die Regeln hergeben.

## Detailplan Schritt 8: Begleit-Skills und Spielweise

Stand: 29. November 2026. Grundlage ist die Messung vom selben Tag (Wegwerf-Zweig, Kommando `probeCompanions`): jeden
aktiven Skill als eigene Gruppe zu einem Build aus `createBuild` gelegt, Level 100, typische Ausrüstung, leerer Baum.

### Was die Messung zeigt

- PoB2 rechnet eine zweite, eingeschaltete Gruppe ohne Schalter mit: Flüche und Marks wirken auf den Gegner, Dauer-Buffs
  reservieren Spirit. PoB2 lehnt zu viel reservierten Spirit nicht ab (`SpiritUnreserved` wird negativ); das prüfen wir.
- Wirkung auf die Schadenszahl des Haupt-Skills: Raging Spirits (Witch, Infernalist) Pain Offering +95 %, Vulnerability
  +18 %, Sniper's Mark +4 %. Arc: Soul Offering +36 %, Archmage +29 % (100 Spirit), Elemental Weakness +25 %, Voltaic Mark
  +24 %, Elemental Conflux +20 % (60 Spirit). Mercenary mit Armour Piercing Rounds: Vulnerability +25 %, Sniper's Mark +7 %.
  Kein Kandidat ändert Leben, Energieschild oder EHP.
- Kosten: etwa 50 ms je Kandidat. Vier Läufe gaben dieselbe Tabelle.
- Die Rolle eines Skills steht in PoB2s Skill-Typen (`AppliesCurse`, `Mark`, `Persistent`, `Offering`, `Meta`, ...). Sie
  wird zur Laufzeit gelesen; im Repository steht keine Liste von Skills.
- Grenze von PoB2: Was ein Skill von einem anderen braucht, steht nur im Beschreibungstext. Raging Spirits entsteht durch
  Feuer-Zauber; PoB2 rechnet die Geister, aber nicht den Zauber, der sie erzeugt. Ein Offering braucht einen Diener, den es
  verbraucht; PoB2 rechnet es auch ohne.

### Auswahlregel (fest, gleiche Anfrage gibt gleiche Auswahl)

1. Kandidaten: alle aktiven Skill-Gems außer dem Haupt-Skill mit der Rolle Fluch, Mark, Dauer-Buff oder Offering, nach
   Kennung sortiert. Offerings nur, wenn der Haupt-Skill selbst Diener führt (Annahme, im Ergebnis genannt). Auslöser-Skills
   (`Meta`) und Schadens-Skills sind in der ersten Fassung keine Kandidaten, auch wenn die Messung bei einzelnen eine
   Wirkung zeigt (Pounce, Frost Bomb): Dort setzt PoB2 einen Zustand, den die Spielweise erst herstellen muss.
2. Gem-Level: das höchste, das das Charakter-Level erlaubt und das die Attribut-Anforderungen des Builds nicht erhöht.
   Passt kein Level, entfällt der Kandidat. So kostet ein Begleit-Skill keine Punkte im Baum.
3. Runden: jeden Kandidaten als eigene Gruppe dazulegen, rechnen, wieder entfernen. Gewählt wird der mit dem größten Gewinn
   der Schadenszahl (Gleichstand: kleinste Kennung); danach die nächste Runde auf dem neuen Stand, nur unter denen, die in
   der ersten Runde über der Schwelle lagen.
4. Grenzen: PoB2s Fluch- und Mark-Limit des Builds; höchstens ein Offering; `SpiritUnreserved` bleibt mindestens 0; der
   Skill ist mit der Waffe des Builds benutzbar; höchstens vier Begleit-Skills.
5. Schwelle: ein Dauer-Buff ab 2 % Gewinn (kein Tastendruck), jeder andere ab 5 % (ein Tastendruck mehr muss sich lohnen).
6. Das Ergebnis nennt die Gewählten (Name, Rolle, Gem-Level, Spirit, Gewinn) und die Verworfenen über der Schwelle mit Grund
   (Limit, Spirit, Offering ohne Diener). Die Konstanten stehen im Regelpaket.

Die Zahlen gelten bei aktiven Begleit-Skills; das sagt die App. Die Auswahl läuft bei `createBuild` und an jedem
Stützpunkt des Leitfadens auf dem Baum dieses Stützpunkts. Die Suche im Baum rechnet die Gruppen mit; sie bewertet damit
auch Knoten für Fluch-Wirkung oder Spirit richtig. Erwartete Kosten: drei bis vier Sekunden je Auswahl am PC.

### Spielweise („How to play“)

PoB2 rechnet keine Reihenfolge. Der Leitfaden leitet sie aus den Rollen ab und sagt das: Dauer-Buffs einschalten
(mit Spirit-Angabe); Fluch auf die Gegner; Mark auf den stärksten Gegner; Offering auslösen; dann der Haupt-Skill. Je Skill
steht ein eigener Satz zur Rolle und dazu der Beschreibungssatz aus PoB2, zur Laufzeit gelesen. Braucht ein Skill einen
anderen (Raging Spirits), steht dieser Satz dabei und der Hinweis, dass der Planer den Partner nicht wählt. Der Assistent
bekommt Rollen, Reihenfolge und Beschreibungen über `get_build` und `get_skill_rules` und erklärt auf dieser Grundlage.

Später, erst nach einer Messung: den Partner wählen, indem die Wörter des Beschreibungssatzes mit PoB2s Typ-Namen
verglichen werden („Fire“, „Spell“) und die passenden Skills nach ihrer eigenen Schadenszahl geordnet werden. Eine
gepflegte Liste je Spielversion wäre eine neue Ausnahme und bräuchte die Freigabe des Auftraggebers.

### Reihenfolge der Umsetzung

1. **Engine.** `createBuild` mit `companions` (ohne Angabe: keine, damit sich bis Teil 2 nichts ändert), Auswahl nach der
   Regel, Antwort mit Gewählten und Verworfenen; `describe` nennt für jeden Build alle Gruppen (Skill, Rolle, Gem-Level,
   Support Gems, Spirit). Tests: zweimal gleich; ohne `companions` derselbe Text wie heute; Grenzen; der Build nach der
   Auswahl gleicht einem frisch gerechneten.
2. **App und Assistent.** „New build“ wählt Begleit-Skills; die Anzeige nennt sie mit Rolle und Gewinn; `get_build` zeigt
   Skills, Support Gems, Gem-Level und Ausrüstungsstufe, auch bei importierten Builds.
3. **Leitfaden.** Begleit-Skills je Stützpunkt („New here: ...“), Abschnitt „How to play“, Format 3.
4. **Werkzeug „was wäre wenn“.** Einen Skill oder ein Support Gem dazulegen, tauschen oder entfernen und die Zahlen
   vergleichen, ohne den Build zu ändern.

Stand (Pull Request 77): Teil 1 ist gebaut. Geklärt: PoB2s Zahl für Raging Spirits gilt für einen Geist; das Limit (10) geht nur in Werte „je Diener“ ein. Die App zeigt die Zahl bisher ohne diesen Hinweis (offen). Eine Auswahl kostet etwa 3 Sekunden. Ein Begleit-Skill läuft auf dem höchsten Gem-Level, das die vorhandenen Attribute tragen: Der Mercenary bekommt deshalb keinen Fluch (Vulnerability bräuchte 157 Intelligenz, er hat 71).

Offen: Support Gems für Begleit-Skills; Schadens-Skills,
die dem Haupt-Skill helfen (Frost Bomb); Offerings für Builds ohne eigene Diener.

## Zielbild des Leitfadens und Reihenfolge

Stand: 29. November 2026. Anlass: Die Ideen zum Leitfaden kamen einzeln (Begleit-Skills, Spielweise, Werte der
Ausrüstung, Crafting). Dieser Abschnitt ordnet sie in ein Bild. Regel des Auftraggebers: erst planen, dann strukturiert
umsetzen; eine Idee kommt zuerst hier hinein (Block, Abhängigkeit, Platz in der Reihenfolge), dann in einen Detailplan,
dann in die Umsetzung. Ein laufendes Stück wird vorher fertig.

### Was ein guter Guide je Stufe enthält, und wo wir stehen

| Block | Stand |
|---|---|
| Reihenfolge der Punkte im Baum | fertig (Format 2) |
| Haupt-Skill, Gem-Level, Support Gems | fertig; offen: Reihenfolge der Support Gems nach Gewinn, ihre Attribut-Anforderungen |
| Begleit-Skills (Fluch, Mark, Dauer-Buff, Offering) | Schritt 8, Engine-Teil fertig (Pull Request 77), Anzeige offen |
| Spielweise: welche Skills in welcher Reihenfolge | Schritt 8, Teil 3 |
| Ausrüstung: welcher Platz zuerst | Schritt 5, gemessen, Detailplan steht |
| Ausrüstung: welche Werte auf dem Platz, in Reihenfolge | Schritt 5, gemessen, Detailplan steht |
| Ausrüstung: wie man an diese Werte kommt | Schritt 9, geklärt: ohne Prozentzahlen |
| „What changes here“ je Stufe | geplant, klein |
| Stufen nach der Kampagne (Starter, Typical, Strong) | Stufen gibt es; der Leitfaden nutzt bisher eine |

Nicht im Leitfaden: Meinungstext, Handels-Links, Boss-Taktik, Atlas-Strategie. Der Leitfaden sagt nur, was die Engine, die
Regeln oder eine benannte Faktendatei hergeben.

### Schritt 5 neu gefasst: Ausrüstung in drei Fragen

- **A. Welcher Platz zuerst?** Je Stützpunkt für jeden Platz rechnen, was der Wechsel auf die nächste Stufe bringt, und
  die Plätze danach ordnen („zuerst Waffe, dann Handschuhe“, mit Zahl).
- **B. Welche Werte auf dem Platz?** Je Platz für jede Wert-Gruppe, die die Basis tragen kann (PoB2s Daten), den Gewinn
  rechnen, wenn das Teil diesen Wert bekommt: Schaden für das Ziel Schaden, EHP für das Ziel Verteidigung. Daraus die
  Kette der drei bis fünf wichtigsten Werte je Platz. Dazu eine Prüfzeile je Stufe: Stehen die Widerstände am Limit? Die
  Kosten (Plätze mal Gruppen mal Rechnung) entscheiden, an wie vielen Stützpunkten das läuft; zuerst messen.
- **C. Wie komme ich an die Werte?** Das ist Schritt 9.

### Schritt 9 (neu): der Weg zur Ausrüstung

Idee des Auftraggebers: dem Gelegenheitsspieler erklären, wie er am leichtesten an die wichtigsten Werte kommt, mit
Wahrscheinlichkeiten, wie poe2db sie zeigt.

Was feststeht (geprüft am 29. November): PoB2s Daten sagen je Wert, auf welchen Basen er entstehen kann, ab welchem
Item-Level welche Stufe des Werts möglich ist und ob er Präfix oder Suffix ist. Die Gewichte in PoB2 sind aber nur 0 oder
1 („kann entstehen“); echte Wahrscheinlichkeiten stehen dort nicht. Was eine Crafting-Währung tut, steht in PoB2 gar nicht.

Zu klären, bevor etwas gebaut wird:

1. Dürfen wir poe2dbs Gewichte nutzen, und auf welchem Weg (Bedingungen der Seite, Sperre für automatischen Abruf; eine
   Sperre wird nicht umgangen)? Die Daten dort stammen aus den Spieldateien; wir selbst lesen keine Spieldateien.
2. Wiederholbar muss es bleiben: ein fester Stand je Spielversion mit Kennung, wie bei den Kampagnen-Fakten, kein Abruf,
   der morgen andere Zahlen gibt.
3. Was die Währungen tun, wäre eine kleine handgepflegte Faktendatei je Spielversion in eigenen Worten. Das erweitert die
   dritte Ausnahme; der Auftraggeber hat sie am 29. November freigegeben („du darfst alles“).

Fassung ohne Gewichte (geht sofort aus PoB2, ohne neue Ausnahme): je wichtigem Wert die Basen, die ihn tragen, das nötige
Item-Level für die Stufe und die Zahl der Werte, mit denen er um den Platz konkurriert. Keine Prozentzahl, solange keine
echten Gewichte da sind.

### Reihenfolge

1. Schritt 8, Teile 1 bis 3: Begleit-Skills und Spielweise (läuft).
2. Schritt 5 A und B: Plätze und Werte der Ausrüstung (Messung, Detailplan, Umsetzung).
3. „What changes here“ und die Reihenfolge der Support Gems (klein).
4. Schritt 9: erst die Klärung, dann die Fassung ohne Gewichte, dann Wahrscheinlichkeiten.
5. Schritt 8, Teil 4 („was wäre wenn“), Schritt 7 (Mobalytics, Markdown), die hübsche PDF.

Maßstab des Auftraggebers für den 11. Dezember: ein erzeugter Leitfaden, der den besten öffentlichen Guides entspricht
und einem Gelegenheitsspieler Spaß macht. Dafür müssen die Punkte 1 bis 4 stehen, Punkt 4 mindestens in der Fassung ohne
Gewichte. Abnahme: denselben Build als Leitfaden erzeugen und Block für Block gegen einen guten öffentlichen Guide legen.

## Detailplan Schritt 8, Teil 2: Begleit-Skills in App und Assistent

Stand: 29. November 2026. Voraussetzung: Teil 1 (Engine wählt Begleit-Skills, Schalter `companions`, Standard aus).

### Was der Spieler sieht

- **Zeile unter den Support Gems.** Gleiche Form wie die Zeile „Support gems“: `Helper skills: Vulnerability, Sniper's Mark`
  mit „Change“. Aufgeklappt je Skill ein Knopf mit Rolle und Gewinn („Curse · +18 %“; bei Dauer-Buffs dazu „Spirit 60“),
  ein Tipp lässt ihn weg; darunter „Left out“ mit Knöpfen zum Zurückholen. Ein Satz erklärt die Auswahl: „Picked by
  calculated damage, within the curse, mark and Spirit limits.“ Kein Skill gewählt: `Helper skills: none` und, wenn die
  Engine Gründe nennt, der häufigste Grund („nothing raises the damage by 5 percent“).
- **„New build“.** Ein Haken „Add helper skills (curses, marks, buffs)“, an als Standard. Die Zusammenfassung nach dem
  Erzeugen nennt sie in einem Satz.
- **Nach „Apply“ eines Vorschlags** wählt die Engine erneut, wie bei den Support Gems („picked again“).
- **Gespeicherte Builds** ohne die Angabe zeigen die Zeile nicht; ein gespeicherter Build mit Begleit-Skills kommt mit
  denselben wieder (die Liste und die Weggelassenen stehen im Eintrag).
- **Telefon:** dieselbe Zeile, einzeilig mit Auslassung; aufgeklappt umbrechen die Knöpfe.

### Engine-Erweiterung (klein, vor der App)

- `companions` nimmt neben `true` eine Liste `exclude` (Ids), wie `setSupports`; ein Befehl `setCompanions(exclude)` wählt
  neu und antwortet wie `createBuild` (gewählt, abgelehnt, Zahlen).
- Die Wahl der Support Gems des Haupt-Skills läuft vor den Begleit-Skills und danach nicht noch einmal (feste Reihenfolge,
  wiederholbar).

### Assistent

- `get_build` nennt zusätzlich: Support Gems des Haupt-Skills, Gem-Level, Ausrüstungs-Stufe, Begleit-Skills (Name, Rolle,
  Gem-Level, Spirit, Gewinn) und die abgelehnten mit Grund. Ohne erzeugten Build (Import) nennt es alle Skill-Gruppen, die
  PoB2 im Build findet, ohne Gewinn.
- `get_skill_rules` nennt die Rolle eines Skills.

### Tests

- Vitest: die Zeile (Namen, Zähler, „none“), die Knöpfe, Speichern und Laden; `get_build` mit und ohne Begleit-Skills.
- Playwright: neuer Build mit Haken, Zeile sichtbar, einen weglassen, zurückholen; Telefon-Breite.
- Engine: `setCompanions` zweimal gleich; ein weggelassener Skill kommt nicht wieder; Zahlen wie nach `createBuild` mit
  derselben Liste.

### Reihenfolge der Aufträge

1. Engine: `exclude` und `setCompanions`, Standard von `companions` in `createBuild` bleibt aus.
2. App und Assistent wie oben; die App schaltet `companions` ein. Erst damit ändern sich die Zahlen neuer Builds.
3. Teil 3 (Leitfaden) danach: Begleit-Skills je Stützpunkt, „How to play“, Format 3.

## Detailplan Schritt 5: Ausrüstung nach Messung

Stand: 29. November 2026. Grundlage: Messung an drei Builds (Arc, Raging Spirits, Mercenary mit Armbrust) bei Level 30, 60
und 100, dazu ein Fall mit echtem Baum.

### Was die Messung ergab

- PoB2s Vergleichs-Rechner mit ersetztem Teil (wie der Item-Tooltip) liefert dieselben Zahlen wie die volle Neuberechnung,
  bis zur letzten Stelle, in 4 bis 6 Millisekunden je Platz und etwa 10 je Wert. Alle Werte aller Plätze eines Builds: 2
  bis 3 Sekunden (220 bis 250 Wert-Gruppen).
- Der Wechsel auf die nächste Stufe bringt über Level 60 fast nichts (Waffe 3 bis 12 Prozent, alles andere 0). Die Frage
  „welcher Platz zuerst“ ist in Wahrheit „welcher Wert fehlt“.
- Die angenommene Ausrüstung trägt außerhalb der Waffe fast keine Schadens-Werte. Amulett, Ringe, Handschuhe und Helm
  lassen damit viel liegen (Arc: Amulett bis 47 Prozent, Ring 18; Mercenary: Handschuhe 20, Amulett 27). Auch auf der
  Waffe fehlen bei Arc drei der fünf besten Werte.
- Unter dem Limit bringt ein Widerstand viel (5 Prozent EHP je Suffix), am Limit nichts; dann zählt Chaos-Widerstand.
- Die Reihenfolge der Werte ändert sich mit dem Level (Ring bei 30, 60, 100 verschieden), mit einem echten Baum kaum.
- Raging Spirits: Nur Level von Minion-Skills bewegen die Zahl (Helm, Amulett); die Waffe ist wertlos.

### Entscheidung: ein Mechanismus für drei Dinge

Die Engine misst je Teil, was jeder mögliche Wert bringt, und wählt danach die Werte der angenommenen Ausrüstung. Daraus
folgen zugleich: realistischere Zahlen eines neuen Builds, die Reihenfolge der Werte je Platz im Leitfaden und die
Reihenfolge der Plätze. Was der Leitfaden empfiehlt, ist genau das, womit gerechnet wurde.

### Regel der Auswahl (fest, wiederholbar)

1. Teile in fester Reihenfolge (Waffe, Zweithand, Helm, Körper, Handschuhe, Stiefel, Amulett, Ringe, Gürtel). Jedes Teil
   wird gemessen, während die Teile davor schon gewählt sind und die danach noch die Vorlage tragen.
2. Widerstände zuerst, wie bisher (Anzahl je Stufe, reihum, gleichmäßig).
3. Für das Teil mit nur seinen Widerständen: jede Wert-Gruppe, die auf der Basis entstehen kann (höchste Stufe, die das
   Level erlaubt), einzeln einsetzen und rechnen: Gewinn der Schadens-Zahl und Gewinn an EHP.
4. Die freien Präfixe und Suffixe abwechselnd füllen: bester Schadens-Wert, bester Verteidigungs-Wert, und so weiter. Ein
   Wert zählt nur, wenn er mindestens 1 Prozent bringt. Ist eine Liste leer oder ihr Platz (Präfix, Suffix) voll, kommt
   die andere zum Zug. Gleichstand: kleinste Kennung. Bleibt etwas frei, füllt die bisherige Vorlage auf.
5. Die Stufen bleiben, was sie sind: Anzahl der Werte, Höhe des Wurfs, erlaubte Stufe der Werte.
6. Schwellen und Reihenfolge stehen im Regelpaket; die Regel-Kennung ändert sich, und jede Zahl eines neuen Builds.

Offen, bei der Umsetzung zu messen: Kosten je `createBuild` und je Stützpunkt (erwartet 3 Sekunden); ob ein zweiter
Durchgang über die Teile die Wahl ändert (wenn ja: bei einem Durchgang bleiben und es sagen); Zusammenspiel mit den
Attribut-Anforderungen der Support Gems.

Stand: Der Engine-Teil ist gebaut (Pull Request 82). Ergebnis der Umsetzung und Festlegungen:

- Die Regel allein füllte alle freien Plätze nach Messung. Das ergab nahezu perfekte Ausrüstung: Arc auf Level 100 mit „typical“
  52.031 statt 1.694 Schaden, und „strong“ lag unter „typical“. Deshalb begrenzt jede Stufe die gemessenen Plätze je Teil
  (`picks`: Starter 1, Typical 2, Strong 4); die übrigen Plätze füllt die Vorlage. `strong.resists` ist 1.
- Gemessen wird am Hauptskill ohne Support Gems (`withoutSupports`), damit die Wahl der Ausrüstung nicht von der späteren Wahl
  der Support Gems abhängt.
- Jedes Teil antwortet zusätzlich mit `ranking`: die einzeln gemessenen Gruppen ab 1 Prozent Gewinn, nach Schaden, dann EHP,
  höchstens acht, unabhängig von `picks`. Das ist die Grundlage für „welche Werte suchen“ im Leitfaden.
- Zahlen auf Level 100 (Schaden / EHP, Starter, Typical, Strong; vorher Typical): Arc 4.102 / 5.836, 6.856 / 13.556,
  26.920 / 15.624 (vorher 1.694 / 7.938); Raging Spirits 1.178 / 7.082, 1.553 / 13.139, 1.860 / 16.012 (vorher 430 / 7.938);
  Mercenary 13.143 / 3.781, 20.412 / 8.932, 24.605 / 12.812 (vorher 19.843 / 5.609). Auf Level 30 mit Starter liegt EHP bis
  5 Prozent unter vorher (Arc 740 statt 778), weil ein Schadens-Wert einen Platz der Vorlage nimmt.
- Kosten: rund 2 Sekunden je `createBuild` und je Stützpunkt (Arc Level 100: 3,2 auf 5,3 Sekunden unter Node). Ein Leitfaden
  mit neun Stützpunkten dauert damit rund 18 Sekunden länger. Offen: Stützpunkt-Antworten zwischenspeichern.
- Ein zweiter Durchgang über die Teile würde vier bis sieben Teile ändern, mit gemischtem Ergebnis; es bleibt bei einem.
- Beispiel `ranking`, Arc Level 100, Waffe: Lightning Damage +112 Prozent, Spell Damage +112, +5 Lightning Spell Skills +89,
  +4 Spell Skills +67, Cast Speed +34. Helm: Crit Chance +2,6 Prozent Schaden; Chaos Resistance +8,2 Prozent EHP, Life +5,1.

### Antwort der Engine

Je Platz: Basis, die gewählten Werte in der Reihenfolge der Wahl (Text des Werts aus PoB2 mit der Zahl dieser Stufe, Art,
Gewinn Schaden, Gewinn EHP) und der Gewinn des ganzen Teils gegen das leere Teil. Dazu eine Prüfzeile: die drei
Widerstände und ob sie am Limit stehen.

### Leitfaden

Je Stützpunkt ein Block „Gear“: die Plätze nach Gewinn geordnet, je Platz die Werte in Reihenfolge („Wand: Lightning
Damage, Spell Damage, Cast Speed“), mit den Zahlen der Stufe als Zielwert. Ändert sich die Liste gegen den vorigen
Stützpunkt nicht, steht nur „Gear: as before“. Die Prüfzeile sagt, ob die Widerstände am Limit stehen und was sonst
zuerst zu tun ist.

### Reihenfolge der Aufträge

1. Engine: messen und wählen, Antwort, Regeln, Tests (nach den Begleit-Skills, weil beide `createBuild` ändern).
2. Leitfaden: Block „Gear“ und die Prüfzeile.
3. Assistent: `get_build` nennt die Ausrüstung je Platz. App: ein Blatt „Gear“ (klein, danach).
4. Schritt 9 baut darauf: je empfohlenem Wert die Basen, das nötige Item-Level und die Zahl der Mitbewerber.

## Schritt 9: Ergebnis der Klärung (29. November 2026)

- **Keine Wahrscheinlichkeiten, weil es keine gibt.** poe2db zeigt für PoE2 in seinen Tabellen überall das Gewicht 1
  und sagt selbst, dass sich die Gewichte aus den Spieldateien nicht holen lassen (Seiten „Bows“, „Wands“, „weightings“).
  Es verweist auf eine Schätzung der Community, gemessen mit dem Recombinator, den es seit 0.5.0 nicht mehr gibt; Zahlen
  stehen dort nicht. Der Auftraggeber hat am 29. November entschieden, poe2db zu nutzen und in den Credits zu nennen
  (Inhalte unter CC BY-NC-SA 3.0); das gilt, sobald es dort etwas gibt, das PoB2 nicht hat. Geprüft am selben Tag: Die Tabelle der
  Community liegt in einem Discord-Kanal, ohne Nutzungsbedingungen; auch Craft of Exile schreibt, die Gewichte stünden
  nicht mehr im Client und seien geschätzt. Entscheidung: Der Leitfaden nennt keine Prozentzahl, bis GGG Gewichte
  veröffentlicht.
- **Link zu Craft of Exile** (Hinweis des Auftraggebers, geprüft am 29. November): Die Beta der Seite ist für 0.5.5
  aktuell und zeigt geschätzte Chancen. Sie hat keine Schnittstelle und keine Datendateien, erlaubt aber auf ihrer
  Entwicklerseite, ein Item per Link zu öffnen (`?game=poe2&eimport=<Item-Text>`). Der Leitfaden bekommt deshalb je
  empfohlenem Stück einen Link „In Craft of Exile öffnen“; Zahlen übernimmt der Planer nicht. Craft of Exile kommt in die
  Credits (README und About), sobald der Link gebaut ist. Vorher klären: welches Textformat `eimport` erwartet und ob
  PoB2s Item-Text dafür reicht (im Browser ausprobieren).
- **Was der Leitfaden stattdessen sagt** (alles aus PoB2s Daten und der Faktendatei): je empfohlenem Wert die Basen, die
  ihn tragen; das Item-Level, ab dem die empfohlene Stufe des Werts möglich ist; mit wie vielen anderen Präfixen oder
  Suffixen er um den Platz konkurriert; und in einem festen Absatz, was die Crafting-Währungen tun.
- **Faktendatei zu den Währungen.** Ein Entwurf für 0.5.5 liegt vor (18 belegte Fakten, 11 offene Punkte; Quellen: GGGs
  Patch-Notizen zu 0.5.0 und 0.5.5 und zwei Guide-Seiten). Das Community-Wiki und Mobalytics waren wegen einer Bot-Sperre
  nicht lesbar; die Sperre wird nicht umgangen. Vor der Übernahme wird jeder Satz gegen seine Quelle gelesen; was nur eine
  Guide-Seite stützt oder sich widerspricht, bleibt unter `unconfirmed` und erscheint nicht im Leitfaden. Die Datei ist die
  vierte Ausnahme von der Regel „keine Spieldaten im Repository“ (freigegeben am 29. November) und folgt denselben Regeln
  wie die Kampagnen-Fakten: eigene Worte, Quelle, Patch und Datum je Zeile, eine Datei je Spielversion.

## Detailplan Schritt 8, Teil 3: Begleit-Skills und Spielweise im Leitfaden

Stand davor: Die App wählt Begleit-Skills (Pull Request 78), der Leitfaden rechnet seine Stützpunkte noch ohne sie. Die
Zahl im letzten Stützpunkt ist deshalb kleiner als die in der Leiste.

### Was der Leser sieht

- **Je Stützpunkt** eine Zeile „Helper skills: Archmage (buff, Spirit 100), Elemental Weakness (curse)“, dazu „New here:
  …“ und „No longer: …“ gegenüber dem vorigen Stützpunkt. Unverändert: „Helper skills: as before“. Keine: „Helper skills:
  none yet“. Die Zahlen des Stützpunkts gelten mit den Begleit-Skills.
- **Abschnitt „How to play“** nach dem letzten Stützpunkt, vor den technischen Angaben, für den Build auf dem höchsten
  Level. Feste Reihenfolge nach Rolle: Dauer-Buffs einschalten (mit Spirit), Fluch auf die Gegner, Mark auf den stärksten
  Gegner, Offering auslösen, dann der Haupt-Skill. Je Skill ein fester eigener Satz zur Rolle und der Beschreibungssatz
  aus PoB2, zur Laufzeit gelesen und als „Path of Building says:“ gekennzeichnet. Ein Satz sagt, dass die Reihenfolge aus
  den Rollen abgeleitet ist und PoB2 keine Rotation rechnet.
- **Diener als Haupt-Skill:** ein Satz bei den Annahmen, dass die Schadenszahl für einen Diener gilt.

### Regeln

- Der Leitfaden wählt Begleit-Skills genau dann, wenn der Build auf dem Bildschirm welche führt (mit dem Kästchen
  gemacht); die weggelassenen des Builds gelten für jeden Stützpunkt. `checkpoint` bekommt `companions: { exclude }`.
- Der Auftrag (`inputId`) enthält „Begleit-Skills an oder aus“ und die weggelassenen Ids aufsteigend. Format 3.
- Rolle und Beschreibung kommen aus `skillRules` (neu: `role`, `description`); damit nennt auch `get_skill_rules` die Rolle.
- Der letzte Stützpunkt nennt dieselben Begleit-Skills wie die App für denselben Baum; ein Test hält das fest.
- Kosten: etwa 3 Sekunden je Stützpunkt mehr, auf die Helfer verteilt. Gemessen wird die ganze Dauer vorher und nachher.

### Reihenfolge

Ein Auftrag: Engine (`skillRules`), Leitfaden-Daten, Text, Ansicht, PDF, `get_guide`, Tests. Danach Abnahme mit der echten
Engine im Browser und Vergleich des letzten Stützpunkts mit der Leiste.

Stand (Pull Request 79): gebaut wie geplant. Gemessen auf einer Engine 71,5 statt 36,9 Sekunden für den ganzen Leitfaden. Befund: Die
Stützpunkte zählen alle Quest-Belohnungen als erhalten (Spirit 100 schon nach Akt 1); `checkpoint` muss sie nach
Gebietslevel schalten. Das steht als eigener Punkt im Plan.

## Detailplan: Stützpunkte folgen der Kampagne (Quest-Belohnungen nach Level)

Befund (29. November, beim Lesen eines echten Leitfadens): PoB2 schaltet jede Quest-Belohnung als erhalten ein
(Einstellungen „Quest Rewards“, Standard an). Ein Stützpunkt nach Akt 1 zeigt deshalb Spirit 100 und wählt einen Buff für
60 Spirit; Widerstände, Leben und weitere Belohnungen späterer Akte zählen ebenfalls zu früh.

### Regel

- Eine Belohnung zählt auf einem Stützpunkt, wenn ihr Gebietslevel höchstens das Level des Stützpunkts ist. Das ist
  dieselbe Regel, nach der der Leitfaden die Punkte aus Quests zählt und die Belohnungen je Abschnitt nennt.
- `checkpoint` bekommt dafür `questsUpTo` (ein Level). Ohne Angabe gilt PoB2s Standard, alle Belohnungen; nichts sonst
  ändert sich. Der Leitfaden gibt bei jedem Stützpunkt dessen Level an.
- Belohnungen mit Auswahl (PoB2s Listen): Bleibt die Einstellung des Builds, wenn die Belohnung zählt, sonst „Nothing“.
  Der Leitfaden nennt als Annahme, dass der Planer bei Auswahl-Belohnungen PoB2s Standard nimmt.
- Die Einstellung wird vor der Rechnung gesetzt, wie der Widerstands-Abzug; der Helfer lädt seinen Build danach neu.
- Die Wahl der Begleit-Skills sieht damit das Spirit, das der Spieler dort wirklich hat.

### Antwort und Leitfaden

- `checkpoint` nennt, wie viele Belohnungen zählen und wie viele nicht (`quests: { counted, later }`).
- Der Leitfaden sagt in den Annahmen: „Quest rewards count from the level of their area.“ Format 4, weil sich Zahlen
  und Begleit-Skills früher Stützpunkte ändern.

### Nicht in diesem Schritt

„New build“ auf niedrigem Level (Abzug und Belohnungen wie in der Kampagne) bleibt ein eigener offener Punkt.

Stand (Pull Request 80): gebaut wie geplant. Alle 29 Einträge von PoB2s Quest-Liste haben ein Gebietslevel; 17 stehen in den Einstellungen.
