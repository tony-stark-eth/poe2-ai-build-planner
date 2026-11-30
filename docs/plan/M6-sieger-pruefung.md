# Die Sieger der festen Regel gegen das, was Spieler spielen

Stand: 30. November. Anlass: Die Ergebnisse aller acht Klassen liegen veröffentlicht vor (Regelversion 4 und 5). Das
Hauptziel ist ein Build, das dem Vergleich mit guten öffentlichen Guides standhält. Also wurden die acht Sieger und ihre
Kandidatenlisten gegen öffentliche Listen gelesen.

## Befund

1. **Die Regel stellt zu viel zur Seite.** Jeder Skill mit einem Eintrag in `needs` galt als „braucht Vorbereitung“. Das
   trifft 64 von 162 Skills, darunter genau die, die gespielt werden: alle Speer-Skills der Huntress (sie bekam nur
   Bogen-Skills als Kandidaten), beim Warrior Sunder, Supercharged Slam und Perfect Strike (übrig blieben acht
   Kandidaten, Sieger Armour Breaker), beim Mercenary High Velocity Rounds und Plasma Blast.
2. **Gemessen: Die Zahl von PoB2 ist immer der einfache Einsatz.** Für 76 Skills (alle mit `needs`, die drei der
   Faktenliste, alle mit Marke im Text) wurde die Zahl mit jedem Schalter von PoB2 gerechnet, der für Vorbereitung steht
   (Ladungen, Gegner eingefroren, entzündet, blutend, Rüstung gebrochen, Stufen, Teile des Skills). Kein Skill rechnet
   den vorbereiteten Fall von sich aus ein. „Verbraucht Ladungen“ heißt: Der Skill wird mit Ladungen stärker; die Zahl
   zählt das nicht. Die Zahl ist damit eine ehrliche Untergrenze, kein Versprechen, das Vorbereitung voraussetzt.
3. **Was wirklich eine Hürde ist**, steht nicht in der Zahl, sondern in der Benutzbarkeit: ohne Leiche kein Detonate
   Dead, ohne Ruhm kein Hammer of the Gods, ohne Zustand am Gegner kein Snap.
4. **Öffentliche Listen** (Patch 0.5.5; Anteile je Aufstiegsklasse von einer Ladder-Auswertung, Stufen aus Maxrolls
   Liste; poe.ninja ließ sich nicht automatisch lesen und wurde nicht umgangen): Ranger Ice Shot (Deadeye) deckt sich
   mit unserem Sieger. Warrior: Titan mit Sunder. Huntress: Twister (Spirit Walker), Lightning Spear (Amazon).
   Mercenary: Gemling Legionnaire (unsere Aufstiegsklasse), aber mit Twister. Viele Spitzen-Builds sind Kombinationen
   aus mehreren Skills oder Diener-Builds; eine einzelne Schadenszahl bildet sie nicht ab (siehe „Offen“).

## Entscheidung (Regelversion 6)

- Zur Seite gestellt wird wegen `needs` nur noch, was den Einsatz verhindert: `corpse`, `usage condition`,
  `requires charges`, `combo`, `consumes rage`, dazu Kriegsschreie wie bisher. Die Marken im Text und die Faktenliste
  bleiben.
- Kandidat wird, was nur gewinnt, wenn etwas da ist: `consumes …` (außer Wut), `channel`, `stages`,
  `detonates after time`, `detonator`, `shield` (die angenommene Ausrüstung trägt den Schild). Der Kandidat trägt die
  Codes als Hinweis: „Die Zahl ist der einfache Einsatz; der Skill gewinnt durch …“. Der Hinweis steht in der Tabelle,
  im Werkzeug `best_build` und im Ergebnis.
- Faktenliste: Snap kommt dazu (braucht einen eingefrorenen, geschockten oder entzündeten Gegner).
- `BEST_RULE_VERSION` 6. Der Ersatz-Skill des Leitfadens nutzt dieselbe Auswahl, also `GUIDE_FORMAT` 12.

## Abnahme

- Tests der Regel: je ein Skill pro Code auf der richtigen Seite; der Hinweis am Kandidaten.
- Der Workflow rechnet alle acht Klassen neu. Gelesen wird wieder jede Klasse: Stehen beim Warrior Sunder oder
  Supercharged Slam in der Endrunde, bei der Huntress mindestens ein Speer-Skill unter den zwölf?
- Der Vergleich Sieger gegen öffentliche Liste wird je Klasse hier nachgetragen.

## Offen (bewusst nicht in Version 6)

- **Kombinationen**: Twister lebt von den Wirbeln eines zweiten Skills, „cast on crit“ von einem Auslöser. Die Regel
  kennt einen Hauptskill. Das Urteil darüber bringt der Assistent mit (`create_build`, `rank_skills`); die Regel sagt,
  was sie misst.
- **Waffe der Klasse**: Die Regel prüft Attribute, nicht die Waffe. Ein Mercenary kann so einen Streitkolben-Skill
  bekommen. Im Spiel ist das erlaubt und üblich (der meistgespielte Mercenary spielt einen Speer-Skill).
- **Teile eines Skills**: PoB2 zählt nur den ersten Teil (bei Sunder die Welle nicht, bei Lightning Spear die Blitze
  nicht). Die Zahl bleibt eine Untergrenze.
