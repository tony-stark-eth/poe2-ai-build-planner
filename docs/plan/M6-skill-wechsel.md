# M6: Skill-Wechsel beim Leveln (kleinste Fassung)

Stand: 30. November. Entschieden vom Product Owner nach dem Vergleich mit öffentlichen Guides (`M6-bestes-build.md`, Block 3).

## Lücke

Der Leitfaden rechnet jeden Schritt mit dem Hauptskill des fertigen Builds. Viele Hauptskills gibt es erst ab einem
höheren Level. Für die Schritte davor steht heute nur „The skill can be used from level N“, ohne Zahl und ohne Rat. Ein
Gelegenheitsspieler, der Akt 1 mit dem Leitfaden spielt, erfährt nicht, womit er spielen soll. Öffentliche Guides wechseln
die Skills über die Akte.

## Entscheidung

1. **Übergangs-Skill je Abschnitt.** Für jeden Schritt, an dem der Hauptskill noch nicht nutzbar ist, wählt der Leitfaden
   einen Übergangs-Skill durch Messung, nicht durch Wissen.
2. **Kandidaten** sind Skills „wie der Hauptskill“: Sie verlangen dieselben Haupt-Attribute, passen zur selben Waffe, geben
   eine Schadenszahl, sind auf dem Level des Schritts nutzbar und fallen nicht unter „braucht Vorbereitung“ oder „trifft nur
   ein Ziel“ (dieselben Gründe wie in der festen Regel, `best/rule.ts`). So bleiben Baum und Ausrüstung des Builds passend.
3. **Messung.** Jeder Kandidat wird einmal gemessen, auf dem Level, auf dem er nutzbar wird, zusammen mit dem bisherigen
   Besten auf demselben Level (wie die Rangliste: Build aus dem Nichts, Ausrüstung der Stufe, ohne Support Gems). Der
   Bessere bleibt bis zur nächsten Stufe. Gleichstand: der frühere bleibt (kein unnötiger Wechsel), sonst der Name.
   Ein Wechsel lohnt erst ab 10 % mehr Schaden.
4. **Die Schritte davor werden mit dem Übergangs-Skill gerechnet.** `checkpoint` bekommt für diese Schritte den
   Übergangs-Skill als Hauptskill. Damit haben auch die frühen Abschnitte Zahlen, Support Gems und Hilfs-Skills. Jeder
   Abschnitt nennt den Skill, mit dem er gerechnet ist.
5. **Wortlaut.** Am Anfang des Leitfadens steht eine kurze Liste „Skills while leveling“ (Level von–bis, Skill). Am Schritt
   des Wechsels steht ein Satz, dass ab hier der Hauptskill gespielt wird. Die Support Gems beginnen beim Wechsel neu (keine
   Liste „weg“ für die Gems des alten Skills).
6. **Deterministisch.** Dieselben Eingaben geben denselben Leitfaden. Die Wahl ist eine reine Funktion der Messwerte; die
   Messwerte hängen nur von festgelegtem PoB2-Stand, Regeln, Klasse, Level und Ausrüstungsstufe ab.

## Was die kleinste Fassung nicht tut

- Kein eigener Baum für den Übergangs-Skill: Die Reihenfolge der Punkte bleibt die des Hauptskills.
- Kein Wechsel der Waffe. Hilfs-Skills wählt die Anpassung wie bisher.
- Kein Urteil über Spielgefühl; die Zahl gilt für ein Ziel.

## Kosten

Je Kandidat eine Messung von etwa 2 Sekunden, dazu je Stufe eine für den bisherigen Besten. Vor dem Bau wird gemessen, wie
viele Kandidaten es für typische Hauptskills gibt. Über 120 Sekunden am Desktop wird die Kandidatenliste nicht still
gekürzt, sondern die Entscheidung neu getroffen.

## Stand (30. November, Pull Request 98)

Gebaut wie entschieden. Dazu ein Befund, der die Arbeit erst wirksam gemacht hat:

- **Ab wann ein Skill nutzbar ist.** `listSkills` las das Level aus der niedrigsten Gem-Stufe; die verlangt bei allen 234
  Skills Level 0. PoB2 nennt je Gem eine Stufe (`Tier`): Ein Skill-Gem beginnt auf dieser Gem-Stufe, und deren Anforderung
  ist das Level, ab dem der Skill nutzbar ist (Stufe 4 ab Level 10, Stufe 5 ab 14, Stufe 11 ab 41). Die Engine liest das
  zur Laufzeit aus PoB2 (`firstGemLevel` in `api.lua`), ohne eigene Tabelle. Seitdem gilt überall dasselbe: Die Skill-Liste
  in „New build“ zeigt „from level N“, ein Build unter diesem Level meldet „the skill can be used from level N“, die
  Rangliste und die feste Regel überspringen solche Skills, Hilfs-Skills kommen erst ab ihrem Level.
- **Korrektur an bestehenden Zahlen.** Hilfs-Skills wurden bisher auch auf einer Gem-Stufe unter ihrer `Tier` gewählt,
  wenn die Attribute für höhere Stufen fehlten. Solche Gems gibt es im Spiel nicht. Beispiel: Sorceress mit Arc auf
  Level 100 bekam Voltaic Mark auf Gem-Stufe 3 (die Marke beginnt auf Stufe 7); ohne sie sinkt der Schaden um 14 %
  (108.551 auf 93.508), Baum und EHP bleiben gleich. Die feste Regel wählt für die Witch weiter Firestorm als
  Infernalist, jetzt mit 562.300 statt 638.826 Schaden. Gefunden in der dritten Abnahme, belegt mit einer Probe an
  beiden Ständen der Engine.
- **Messung** (eine Engine unter Node, typische Ausrüstung): Hexe mit Hauptskill ab Level 41: 46 Kandidaten in sieben
  Stufen, 52 Builds, 95 Sekunden. Hauptskill ab Level 10: 15 Kandidaten, 16 Builds, 25 Sekunden. Bogen-Skill ab 31: 28
  Builds, 46 Sekunden. Nahkampf ab 52: 33 Builds, 60 Sekunden. Alle unter der Grenze von 120 Sekunden. In der App verteilt
  der Pool die Builds: Der Leitfaden für Raging Spirits auf Level 60 braucht 55 statt 41 Sekunden, der für einen Skill ab
  Level 41 über das Werkzeug 62 Sekunden.
- **Die Liste steht auch ohne Schritt davor.** Liegt das erste Level des Hauptskills vor dem ersten Stützpunkt (Raging
  Spirits ab 10, erster Stützpunkt 15), zeigt der Leitfaden trotzdem die Liste „Skills while leveling“; kein Schritt wird
  dann mit einem Übergangs-Skill gerechnet.
- **Beispiel** (Hexe, Hauptskill ab Level 41): Level 1 bis 5 ein Skill, 6 bis 13 ein zweiter, 14 bis 40 ein dritter, ab 41
  der Hauptskill. Die Schritte „Ende Akt 1“ und „Ende Akt 2“ sind mit dem dritten gerechnet und sagen das; „Ende Akt 3“
  (Level 45) sagt „From here you play …“.

Offen:

- Die Messungen werden nicht gespeichert; jeder Leitfaden misst neu.
- Die Zahl des Übergangs-Skills (Treffer) und die eines Diener-Hauptskills (je Diener) sind nicht vergleichbar; der
  Leitfaden sagt nur, für welchen Skill die Zahlen gelten.
- Ein Übergangs-Skill wird einmal auf dem Level gemessen, auf dem er nutzbar wird, nicht an jedem Stützpunkt neu.
- `usableSkills` fragt weiter auf Level 60 nach einer Zahl, auch für Skills, die erst später nutzbar sind.
