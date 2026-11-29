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
3. **Reihenfolge der Punkte.** Aus einem fertigen Baum (von „Optimise“) macht die Engine eine Reihenfolge: Schritt für Schritt wird unter den erreichbaren Knoten des Baums der genommen, der die Zielzahl am meisten hebt. Das ergibt für jedes Level genau einen Teilbaum, der im nächsten enthalten ist. Geschätzte Kosten: etwa 1 000 Kandidaten, wenige Sekunden. Vorher messen.
4. **Stützpunkte.** Für das Ende jedes Akts und danach alle zehn Level: Gems und Support Gems neu wählen (wie nach „Optimise“), Zahlen aus der Engine. Dazu die Quest-Belohnungen bis dorthin.
5. **Ausrüstungs-Priorität.** Je Stützpunkt rechnet die Engine für jeden Platz, was der Wechsel auf die nächste Ausrüstungsstufe bringt, und ordnet die Plätze danach. Die Aussage lautet „zuerst Waffe, dann Handschuhe“, mit Zahl.
6. **Leitfaden in der App.** Ansicht „Guide“ zum Build, Export als Markdown und als PDF-Datei, die die App selbst schreibt (Entscheidung des Auftraggebers vom 29.11.: kein Umweg über den Druckdialog). Zuerst schlicht: Text, Listen, Seitenzahlen, auf jeder Seite Spielversion, `rulesId` und `campaignId`. Eine hübsche Fassung für den PC kommt danach und hat niedrigere Priorität. Die PDF-Bibliothek wird beim Detailplan gewählt (klein, ohne Netz, gleiche Eingabe ergibt die gleiche Datei). Über MCP als Tool, damit Claude Desktop den Leitfaden holen und erklären kann.
7. **Mobalytics.** Prüfen, ob die Seite einen Import oder ein Format für Guides anbietet. Wenn nicht: Markdown zum Einfügen. Kein Auslesen der Seite, nichts ohne deren Bedingungen.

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
- Entschieden am 29.11.: „Export zu Mobalytics“ meint den Leitfaden (1 bis 100, zum Beispiel Infernalist-Witch mit Raging Spirits auf 0.5.5), nicht die Build-Datei.
