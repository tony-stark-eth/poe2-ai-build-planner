# M6: „Skill Z spielbar machen“

Stand: 29. November 2026. Dieser Plan gehört zur Zeile „Skill Z spielbar machen“ in `task_plan.md`.

## Ziel

Der Spieler nennt einen Skill, den er spielen will. Die App rechnet aus, wie das geht: Klasse, Baum, Support Gems und angenommene Ausrüstung. Jede Zahl kommt aus Path of Building.

## Was es schon gibt

- „New build“: Klasse, Aufstieg, Level, Skill und Ausrüstungsstufe wählen; `createBuild` nimmt Ausrüstung an und wählt Support Gems nach berechnetem Schaden.
- „Optimise“ baut den Baum dazu.
- Drei Ausrüstungsstufen (Starter, Typical, Strong), auch nachträglich umschaltbar (Pull Request 58).

## Was fehlt, in dieser Reihenfolge

### 1. Support Gems abwählen (umgesetzt am 29. November)

Anlass: Die App wählt Support Gems nur nach Schaden. Manche lohnen sich nur unter Bedingungen, die die Rechnung nicht prüft, oder der Spieler hat sie nicht. Bisher kann er nichts daran ändern.

Verhalten: Unter den Zahlen nennt eine Zeile die gewählten Support Gems; sie bleibt eine Zeile, damit der Baum am Telefon Platz behält. Ein Tipp klappt sie auf: Jedes Gem ist dann eine Schaltfläche. Ein Tipp nimmt es heraus; die App wählt für den freien Platz neu, ohne die abgewählten. Abgewählte stehen daneben und lassen sich zurückholen. Die Wahl gilt für das aktuelle Level des Builds (Zahl der Plätze und Gem-Stufe folgen dem Level).

Technik: neues Lua-Kommando `setSupports {exclude}` nach dem Muster von `setGearTier`. Es entfernt die Support Gems der Hauptgruppe, ruft `chooseSupports` mit Ausschlussliste auf und antwortet wie `createBuild`. Es verweigert Builds, die nicht aus `createBuild` stammen, bevor sich etwas ändert. Die Seite übernimmt die Antwort wie bei `setGearTier`: Baum und Rückgängig-Verlauf bleiben. Gemessen: 1,5 bis 1,7 Sekunden je Wahl (Angriff, Level 60).

Nicht in diesem Schritt: ein bestimmtes Support Gem von Hand hinzufügen (braucht eine Auswahlliste mit über hundert Einträgen).

### 2. Klassen zum Skill vergleichen (gemessen am 29. November, vorerst nicht gebaut)

Frage des Spielers: „Mit welcher Klasse spiele ich diesen Skill am besten?“ Eine ehrliche Antwort braucht je Klasse einen Baum, also einen Optimise-Lauf je Klasse.

Messung (`app/src/optimizer/class-measure.test.ts`, nur mit Schalter `MEASURE_CLASSES=1`): Fireball, Lightning Arrow und Boneshatter; Level 60, Stufe Typical, jede Klasse ohne Aufstieg; Zeitlimits 10, 20 und 40 Sekunden; dazu Wiederholungen mit anderem Startwert und die Aufstiege der zwei besten Klassen. 177 Messzeilen.

Ergebnis:

- Acht Klassen lassen sich bauen. `createBuild` kostet 1,5 bis 2,0 Sekunden je Klasse.
- Die beste Klasse ist bei 10 und 40 Sekunden dieselbe für Fireball (Druid) und Lightning Arrow (Ranger). Bei Boneshatter führt bis 20 Sekunden Warrior, bei 40 Sekunden liegt Monk 0,2 Prozent davor; Monk steigt von 27 153 über 28 169 auf 35 746.
- Abstand zwischen Rang 1 und Rang 2 bei 40 Sekunden: 7,5 Prozent (Fireball), 1,4 Prozent (Lightning Arrow), 0,2 Prozent (Boneshatter). Zwischen Rang 1 und dem letzten Rang liegen 51 bis 97 Prozent.
- Streuung: Drei Läufe mit 10 Sekunden (Fireball) ergeben dieselbe Spitze, aber Warrior schwankt um 27 Prozent und Mercenary um 37 Prozent.
- Der Aufstieg bewegt mehr als die Klasse: Warrior Titan liegt 36 Prozent über Warrior ohne Aufstieg. Manche Läufe mit Aufstieg enden nach zwei bis vier Sekunden von selbst und liegen unter der Grundklasse.

Entscheidung: Eine Rangliste der Klassen wird vorerst nicht gebaut. Die Abstände an der Spitze sind kleiner als die Streuung eines einzelnen Laufs und kleiner als die Wirkung des Aufstiegs. Ehrlich wären alle Aufstiege mit je 40 Sekunden, also rund 13 Minuten am Desktop. Stabil ist nur die grobe Einteilung (passt gut, passt schlecht); die kennt der Spieler meist schon. Neu messen, wenn die Suche ruhiger geworden ist (siehe 2a).

Die Messung brachte zwei Funde, die dem Spieler direkt nützen:

#### 2a. Suche endet zu früh (behoben am 29. November, Pull Request 63)

Bei Builds mit Aufstieg endet „Optimise“ oft nach wenigen Sekunden, obwohl noch Zeit ist, und liegt dann bis zu 25 Prozent unter einem Baum, den dieselbe Suche später findet. Auftrag: Ursache finden (Verdacht: Neustarts, die nicht möglich sind, zählen trotzdem als Versuch), die Restzeit nutzen, vorher und nachher messen.

Ursache: Ein Neustart zählte als Versuch, bevor feststand, ob er sich durchsuchen lässt. Mit Aufstieg verweigert die Engine fast jeden Neustart-Baum, weil er einen Knoten enthält, der einen Skill gewährt (der schnelle Rechner kann das nicht). Sechs solche Versuche beendeten den Lauf. Jetzt zählen nur durchsuchte Neustarts; verweigerte Knoten nimmt ein Neustart nicht mehr; 40 Fehlversuche in Folge beenden den Lauf.

Gemessen (20 Sekunden, Boneshatter, Monk, Startwert 1): Invoker 27 099 → 31 129, Martial Artist 27 938 → 29 284, Acolyte of Chayula 26 639 → 26 911. Huntress Spirit Walker mit Lightning Arrow bleibt bei 12 314, sucht aber 16 statt 2 Sekunden. Builds ohne Aufstieg und die drei Referenz-Builds: unverändert.

Offen: Auch in der lokalen Suche verweigert die Engine mit Aufstieg 6 bis 25 Prozent der Kandidaten aus demselben Grund. Die Züge müssten diese Knoten meiden; eigener Schritt, noch nicht geplant.

#### 2b. Support Gems nach „Optimise“ neu wählen (umgesetzt am 29. November, Pull Request 62)

`createBuild` wählt die Support Gems, solange der Baum leer ist. Auf dem fertigen Baum neu gewählt, ändern sie sich in zwei von drei Fällen: plus 5,3 Prozent Schaden (Fireball) und plus 7,7 Prozent (Lightning Arrow). Die App wählt deshalb nach dem Übernehmen eines Vorschlags einmal neu und behält die neue Wahl nur, wenn die Rechnung mehr Schaden zeigt. Eine Markierung in der Zeile der Support Gems sagt das.

Technik: `setSupports` mit `onlyIfBetter`; die Engine vergleicht und legt sonst die alten Gems zurück. Eine Neuwahl kostet 1,4 bis 1,9 Sekunden. „Undo“ holt den Baum zurück und lässt die Gems, wie sie sind (Ausrüstung und Gems stehen nicht im Rückgängig-Verlauf).

### 3. Level-Zeitstrahl (geplant in `docs/plan/M6-regelpaket.md`)

Zeigen, wie der Build bei Level 20, 40, 60 und 80 aussieht: Punkte, Support Gems, Zahlen. Baut auf 1 auf (Wahl für ein Level). Kein Termin.

## Offen beim Auftraggeber

- Probieren am Telefon: Ausrüstungsstufe wechseln und Support Gems abwählen.
