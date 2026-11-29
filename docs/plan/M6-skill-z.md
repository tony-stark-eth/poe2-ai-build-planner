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

### 2. Klassen zum Skill vergleichen (größer, erst messen)

Frage des Spielers: „Mit welcher Klasse spiele ich diesen Skill am besten?“ Eine ehrliche Antwort braucht je Klasse einen Baum, also einen Optimise-Lauf je Klasse. Ohne Baum unterscheiden sich die Klassen kaum.

Vor dem Bau messen (Auftrag für einen Sonnet-Agenten, noch nicht vergeben):

- Wie lange muss ein Lauf je Klasse dauern, damit die Rangfolge stabil ist? Messen mit drei Skills (Zauber, Bogen, Nahkampf), Level 60, Stufe Typical, Zeitlimits 10, 20 und 40 Sekunden.
- Reicht die Grundklasse ohne Aufstieg für die Rangfolge?

Entscheidung danach: Wenn 10 bis 20 Sekunden je Klasse reichen, kommt „Compare classes“ in den Dialog „New build“ (Desktop zuerst, mit Fortschritt und Abbruch). Wenn nicht, bleibt es bei der Wahl von Hand.

### 3. Level-Zeitstrahl (später)

Zeigen, wie der Build bei Level 20, 40, 60 und 80 aussieht: Punkte, Support Gems, Zahlen. Baut auf 1 auf (Wahl für ein Level). Kein Termin.

## Offen beim Auftraggeber

- Probieren am Telefon: Ausrüstungsstufe wechseln und Support Gems abwählen.
