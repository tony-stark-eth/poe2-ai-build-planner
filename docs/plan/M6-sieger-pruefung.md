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

## Ergebnis unter Regelversion 6 (gelesen am 30. November)

Der Workflow hat alle acht Klassen gerechnet (24 bis 47 Minuten je Klasse). Beide Fragen der Abnahme sind mit Ja
beantwortet: Beim Warrior stehen Sunder und Supercharged Slam in der Endrunde, bei Huntress und Ranger fünf Speer-Skills
unter den zwölf.

- **Warrior**: Supercharged Slam (Titan) 310.252, Sunder (Titan) 293.961 knapp dahinter. Öffentlich: Titan mit Sunder.
  Die Aufstiegsklasse deckt sich, der Skill liegt 5 % daneben.
- **Mercenary**: Armour Piercing Rounds (Gemling Legionnaire) 474.412. Öffentlich: Gemling Legionnaire mit Twister (eine
  Kombination). Die Aufstiegsklasse deckt sich.
- **Druid**: Oil Barrage (Oracle) 554.212. Öffentlich: Oracle mit Totems oder Entangle; Oil Barrage steht dort für den
  Monk weit oben. Die Aufstiegsklasse deckt sich.
- **Monk**: Flicker Strike (Invoker) 791.032. Öffentlich: Martial Artist mit Whirling Assault, Falling Thunder, Storm
  Wave. Deckt sich nicht; Falling Thunder und Storm Wave stehen unter unseren Kandidaten.
- **Ranger** und **Huntress**: Rain of Arrows (Deadeye 499.261, Amazon 560.375). **Witch** und **Sorceress**: Firestorm
  (Lich 480.024, Chronomancer 398.948). Keiner der beiden Skills steht auf einer öffentlichen Liste. Das führte zum
  nächsten Befund.

## Befund: Regen-Skills (Regelversion 7)

Rain of Arrows hat auf dem Papier das Dreifache von Ice Shot, obwohl ein Pfeil weniger Schaden macht. Der Grund steht in
PoB2: Für Firestorm, Icestorm, Rain of Arrows und Thunderstorm ist die Zeit zwischen zwei Treffern der Abstand zweier
Einschläge, begrenzt durch die höchste Trefferrate je Gegner (`hitTimeOverride`, `maxHitRatePerEnemy`). Die Zahl zählt
also jeden Einschlag als Treffer am selben Gegner. Die Einschläge verteilen sich aber über ein Feld, das viel größer
ist als ein Einschlag. Das ist die Obergrenze, nicht der einfache Einsatz. Der Satz „die Zahl von PoB2 ist immer der
einfache Einsatz“ gilt für diese vier nicht.

Entscheidung: Die vier kommen in die Faktenliste und stehen damit zur Seite. `BEST_RULE_VERSION` 7, `GUIDE_FORMAT` 13.

### Ergebnis unter Regelversion 7 (gelesen am 30. November, Lauf 46497607006)

Alle acht Klassen gerechnet (24 bis 40 Minuten je Klasse), veröffentlicht und vom Job `verify` geprüft. Das Ergebnis
ist genau das, was aus den Endrunden von Version 6 abzulesen war.

- **Witch**: Comet (Infernalist) 441.100; dahinter Ember Fusillade (Infernalist) 282.043, Bonestorm (Infernalist)
  240.750. Öffentlich: Infernalist mit Comet ist der meistgespielte Witch-Build (dort über „cast on crit“ ausgelöst).
  Skill und Aufstiegsklasse decken sich.
- **Ranger**: Glacial Lance (Deadeye) 290.326; dahinter Primal Strikes (Pathfinder) 229.048. Öffentlich: Deadeye mit
  Glacial Lance auf Stufe A bei Maxroll. Deckt sich.
- **Sorceress**: Comet (Stormweaver) 294.859; Comet (Chronomancer) 263.246. Öffentlich: Comet steht bei Disciple of
  Varashta auf Stufe A (über „cast on crit“), Stormweaver mit Spark und Arc. Der Skill deckt sich, die Aufstiegsklasse
  steht mit anderen Skills auf der Liste.
- **Huntress**: Glacial Lance (Amazon) 275.159; Glacial Lance (Ritualist) 226.806, Fangs of Frost (Amazon) 211.308.
  Öffentlich: Amazon mit Speer-Skills (Lightning Spear, Elemental Spears) auf Stufe B; ganz oben steht Spirit Walker
  mit Twister, eine Kombination. Aufstiegsklasse und Waffe decken sich.
- **Warrior** Supercharged Slam (Titan) 310.252, **Mercenary** Armour Piercing Rounds (Gemling Legionnaire) 474.412,
  **Druid** Oil Barrage (Oracle) 554.212: unverändert, die Aufstiegsklasse deckt sich jeweils.
- **Monk**: Flicker Strike (Invoker) 791.032, unverändert; Falling Thunder (Invoker) 339.997 und Storm Wave (Invoker)
  421.871 stehen jetzt in der Endrunde. Deckt sich nicht mit der Liste (Martial Artist). Die Zahl von Flicker Strike
  ist das 1,9-fache des Zweiten und nicht bestätigt (siehe Offen).

Urteil: Zwei Sieger stehen so auf den öffentlichen Listen (Witch, Ranger). Bei fünf deckt sich die Aufstiegsklasse
oder der Skill (Warrior, Mercenary, Druid, Sorceress, Huntress). Der Monk deckt sich nicht. Kein Sieger ist mehr ein
Skill, den niemand spielt. Was bleibt, steht unter Offen; der Monk ist der nächste Schritt.

Lehre: Eine Messung an 76 Skills mit Schaltern beweist nur, was die Schalter abdecken. Wie PoB2 die Trefferzeit eines
Skills bestimmt, war nicht Teil der Messung.

## Offen (bewusst nicht in Version 6 und 7)

- **Kombinationen**: Twister lebt von den Wirbeln eines zweiten Skills, „cast on crit“ von einem Auslöser. Die Regel
  kennt einen Hauptskill. Das Urteil darüber bringt der Assistent mit (`create_build`, `rank_skills`); die Regel sagt,
  was sie misst.
- **Waffe der Klasse**: Die Regel prüft Attribute, nicht die Waffe. Ein Mercenary kann so einen Streitkolben-Skill
  bekommen. Im Spiel ist das erlaubt und üblich (der meistgespielte Mercenary spielt einen Speer-Skill).
- **Teile eines Skills**: PoB2 zählt nur den ersten Teil (bei Sunder die Welle nicht, bei Lightning Spear die Blitze
  nicht). Die Zahl bleibt eine Untergrenze.
- **Weitere Skills mit eigener Trefferzeit**: Ball Lightning, Volcano, Starfall, Solar Orb und einige mehr haben in PoB2
  auch eine feste Zeit zwischen Treffern, aber keine Grenze je Gegner. Sie sind einzeln nicht geprüft und stehen nirgends
  unter den ersten drei.
- **Flicker Strike**: PoB2 rechnet den Skill mit sehr hohem Tempo je Einsatz. Ob das im Spiel ohne Ladungen so gilt, ist
  nicht bestätigt. Der Monk-Sieger ist damit der unsicherste der acht. In PoB2s Daten gelesen (30. November): Das Tempo
  ist von den Autoren von Hand gesetzt, die zusätzlichen Schläge zählen nur mit Ladungen, die Zahl gilt also ohne
  Ladungen. Das Spiel zeigt für den Skill den Schaden je Einsatz statt je Sekunde; PoB2 überschreibt genau das, und nur
  bei diesem Skill. Die Zahl ist also Absicht, kein Versehen. Der Skill bleibt Kandidat.
- **Schaden je Einsatz**: Das Spiel zeigt bei 74 Skills den Schaden je Einsatz statt je Sekunde, darunter Comet,
  Supercharged Slam, Sunder und Fangs of Frost. PoB2 rechnet für sie trotzdem einen Schaden je Sekunde. Nichts geändert;
  festgehalten, weil fünf der acht Sieger dazugehören.
- **Aufstiegsklasse nach Spielgefühl**: Spieler wählen beim Monk fast immer Martial Artist, die Regel nach Schaden
  Invoker. Was die Liste der Spieler treibt, sieht eine Schadenszahl nicht.
