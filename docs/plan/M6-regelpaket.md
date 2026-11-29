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

1. **Kommando `rules` in der Engine.** Liefert Teil A als JSON mit Spielversion und PoB2-Commit. Tests: zwei Läufe ergeben dieselben Bytes; die Summe der Quest-Punkte stimmt mit dem überein, was `createBuild` bei Level 100 annimmt; jede Regel trägt ihre Quelle.
2. **MCP.** Resource `rules` und ein Tool, das sie liefert. Die Beschreibungen der vorhandenen Tools verweisen darauf. Test mit dem vorhandenen MCP-Client-Test.
3. **Reihenfolge der Punkte.** Aus einem fertigen Baum (von „Optimise“) macht die Engine eine Reihenfolge: Schritt für Schritt wird unter den erreichbaren Knoten des Baums der genommen, der die Zielzahl am meisten hebt. Das ergibt für jedes Level genau einen Teilbaum, der im nächsten enthalten ist. Geschätzte Kosten: etwa 1 000 Kandidaten, wenige Sekunden. Vorher messen.
4. **Stützpunkte.** Für das Ende jedes Akts und danach alle zehn Level: Gems und Support Gems neu wählen (wie nach „Optimise“), Zahlen aus der Engine. Dazu die Quest-Belohnungen bis dorthin.
5. **Ausrüstungs-Priorität.** Je Stützpunkt rechnet die Engine für jeden Platz, was der Wechsel auf die nächste Ausrüstungsstufe bringt, und ordnet die Plätze danach. Die Aussage lautet „zuerst Waffe, dann Handschuhe“, mit Zahl.
6. **Leitfaden in der App.** Ansicht „Guide“ zum Build, Export als Markdown und als druckbare Seite (PDF über den Druckdialog; keine eigene PDF-Bibliothek). Über MCP als Tool, damit Claude Desktop den Leitfaden holen und erklären kann.
7. **Mobalytics.** Prüfen, ob die Seite einen Import oder ein Format für Guides anbietet. Wenn nicht: Markdown zum Einfügen. Kein Auslesen der Seite, nichts ohne deren Bedingungen.

## Für Version 1.0

PoB2-Pin heben, `rules` neu erzeugen, den Unterschied zum alten Paket als Liste zeigen (ein Skript), Teil B Zeile für Zeile gegen die Patch-Notes prüfen, die Tests laufen lassen. Ziel: ein halber Tag.

## Abnahme

- Derselbe Auftrag zweimal: identische Ausgabe.
- Der Leitfaden für einen der drei Referenz-Builds endet bei dessen Baum, und jeder Teilbaum ist in PoB2 gültig.
- Die App funktioniert ohne Sprachmodell; der Leitfaden auch.

## Offen beim Auftraggeber

- Reicht die druckbare Seite, oder muss die App selbst eine PDF-Datei schreiben?
