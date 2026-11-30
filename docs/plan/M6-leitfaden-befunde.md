# M6: Der Leitfaden des besten Builds, Block für Block gelesen (30. November)

Anlass: Die vierte Abnahme mit einem echten Assistenten ist bestanden (`docs/plan/M6-bestes-build.md`). Damit ist der Weg
zum Leitfaden kurz genug. Dieser Plan hält fest, was am Leitfaden selbst noch von einem guten, von Hand geschriebenen
Guide trennt. Gelesen wurde der vollständige Leitfaden der Witch (Comet, Infernalist, Level 90, Ausrüstung „typical“,
Format 13), danach die Leitfäden aller acht Klassen im Überblick.

## Zielbild

Ein Gelegenheitsspieler liest den Leitfaden und findet darin nichts, was ein erfahrener Spieler sofort als Fehler
erkennt. Die drei Dinge, die jeder Guide zuerst nennt, stimmen: Die Punkte der ersten Level bringen spürbar etwas, die
Resistenzen stehen an der Grenze, und die Support Gems wechseln nicht ohne Grund.

## Befunde

| Nr. | Befund | Ursache | Rang |
| --- | --- | --- | --- |
| G7 | Resistenzen am Ende: Feuer 92 % (Grenze 77 %), Kälte 54 %, Blitz 54 %. Die Liste „Priorities“ nennt sogar „+38% to Fire Resistance“. | Die angenommene Ausrüstung trägt je Teil eine Resistenz, reihum. Das reicht nicht bis zur Grenze. Die Auswahl durch Messung nimmt dann auf einem Teil noch eine Feuer-Resistenz für die Lebenspunkte. Sockel und Runen nimmt die Ausrüstung nicht an. | P1 |
| G1 | „End of Act 1 (level 15): Energy Shield, Intelligence ×17“. 17 von 18 Punkten sind Wegknoten. Die Gruppen neben dem Start der Witch kommen erst mit Level 70 und 80. | Die Reihenfolge nimmt vom fertigen Baum Blatt für Blatt zurück. Der Verlust einer Gruppe wird am vollen Baum gemessen. Dort ist viel „increased“ gestapelt, also verlieren nahe Gruppen wenig und gehen zuerst zurück. Übrig bleibt der Stamm zur fernsten Gruppe. | P2 |
| G6 | Support Gems wechseln hin und her: Cold Penetration geht mit Level 60, kommt mit 70, geht mit 80, kommt mit 90. | Jede Stufe wählt die Support Gems neu, ohne die Stufe davor zu kennen. Zwei fast gleich gute Gems tauschen den Platz. | P3 |
| A1 | Der erste Aufruf von `best_build` antwortet „The calculation engine is not running“, wenn die Engine noch startet. | Das Werkzeug wartet nicht auf den Start. | P4 |
| G2 | Belohnungen mit Auswahl („choose one“) stehen als eigene Punkte auf oberster Ebene, nicht unter ihrer Quest. | Layout der Blöcke. | P5 |
| G13 | Der Sieger hat 7.998 effektive Lebenspunkte auf Level 90. Das ist für einen Gelegenheitsspieler wenig. | Die Regel sucht den höchsten Schaden über einer Untergrenze, die sich am Feld der Kandidaten misst. | P6, erst nachdenken |
| G3 | Resistenzen und Chaos springen zwischen den Stufen (Feuer 67 → 49 → 67 %). | Die Ausrüstung wird je Stufe neu gemacht, der Abzug wechselt je Akt. Mit P1 erledigt, soweit die Sockel reichen. | folgt P1 |
| G9 | „How to play“ hat drei Zeilen. Nichts zu Mana oder zu den Infusionen. | Der Block kennt Rollen, keine Ressourcen. | offen |
| A2 | Der Assistent liest die Seiten des Leitfadens nicht und verweist auf die App. | Die Kurzform genügt ihm für die Antwort. Kein Fehler. | kein Auftrag |

Gut und so zu lassen (G4, G5, G8): Der Wechsel des Skills mit Level 41 bringt neue Support Gems mit. Der Schaden steigt
auf jeder Stufe (367 / 2.014 / 5.736 / 12.606 / 27.762 / 148.996 / 292.508 / 441.100). Die Prioritäten der Ausrüstung
lesen sich wie in einem Guide („+4 to Level of all Cold Spell Skills: etwa 95 % mehr Schaden“).

## Alle acht Klassen (Lauf vom 30. November, `BEST_EXPORT=guide`)

Der neue Modus von `app/e2e/bestexport.spec.ts` spielt je Klasse mit frischem Profil auf Telefon-Größe: „Best build“,
dann den Leitfaden, und speichert Text und Zahlen. Ergebnis: alle acht ohne Fehler; das Build ist nach 17 bis 25 s
offen (übernommen von GitHub Pages), der Leitfaden steht nach 65 bis 156 s; der Schaden fällt in keinem Leitfaden
zwischen zwei Stufen desselben Skills, und die letzte Stufe zeigt die Zahl des Kopfes.

- Skills beim Leveln: Witch und Sorceress Spark, Essence Drain, Ember Fusillade, Comet ab 41; Ranger und Huntress
  Twister, Fangs of Frost, Glacial Lance ab 22; Warrior Rolling Slam, Perfect Strike, Sunder, Supercharged Slam ab 41;
  Monk Falling Thunder, Ice Strike, Flicker Strike ab 52; Druid Volcano, Oil Barrage ab 31; Mercenary von Level 1 an
  der Hauptskill.
- G1 zeigt sich bei vier Klassen in der ersten Stufe: Witch (nur Wegknoten), Monk (nur kleine Knoten, 14 davon
  Attribute), Ranger und Huntress (ein leerer Juwelen-Sockel als erstes Ziel, acht Attributknoten auf dem Weg).
- G7 zeigt sich nur bei der Witch. Die anderen sieben stehen bei 77 % auf allen drei Elementen. Der Preis dafür: Bei
  ihnen gehen die Plätze, die die Auswahl für Lebenspunkte vergibt, an Resistenzen. Mit Runen werden diese Plätze frei.

## P1: Resistenz-Runen in den Sockeln der Rüstung

Entscheidung: Die angenommene Ausrüstung bekommt Sockel auf den vier Rüstungsteilen und füllt sie mit Resistenz-Runen,
bis alle drei Elemente an der Grenze stehen. Das ist, was jeder Spieler tut, und was jeder Guide als Erstes sagt.

- Sockel je Stufe der Ausrüstung: „starter“ 1 je Teil; „typical“ 1 auf Helm, Handschuhen und Stiefeln, 2 auf der
  Körperrüstung; „strong“ 2 je Teil. Nie mehr, als die Basis in PoB2 erlaubt. Beleg für die Zahl: Die drei
  Vergleichs-Builds von der Ladder tragen ein bis zwei Sockel je Rüstungsteil.
- Welche Runen: zur Laufzeit aus PoB2s Daten, jede Rune, deren Wert auf Rüstung genau eine Resistenz gegen Feuer, Kälte
  oder Blitz ist. Kein Name und kein Wert steht im Repository.
- Welche Stufe der Rune: die beste, die das Level erlaubt; „starter“ und „typical“ eine darunter.
- Füllen, einmal, bevor die Auswahl durch Messung beginnt: Sockel für Sockel bekommt das Element mit dem größten Abstand
  zur Grenze seine Rune; bei Gleichstand Feuer, Kälte, Blitz. Steht kein Element mehr unter der Grenze, bleiben die
  übrigen Sockel leer.
- Folge für die Auswahl durch Messung: Sie misst mit den Runen. Eine Resistenz, die schon an der Grenze steht, bringt
  dann nichts mehr und wird nicht gewählt.
- Die Antwort nennt Sockel und Runen je Teil; Leitfaden und Dialog „Assumed gear“ zeigen sie; die Regeln nennen die
  Annahme. Die Regel-Kennung ändert sich, `GUIDE_FORMAT` und `BEST_RULE_VERSION` gehen hoch, der Workflow rechnet die
  acht Klassen neu.

Nicht in P1: Runen in Waffen (sie heben den Schaden; jede Annahme dort verschiebt die Rangfolge der Skills) und andere
Runen in den Sockeln, die nach dem Füllen leer bleiben.

## P2: Reihenfolge der Punkte, vorwärts in Stücken

Entscheidung: Ein zweiter Durchgang geht vorwärts. In jedem Schritt wird jeder Knoten des fertigen Baums, der nicht
klein ist oder am bisherigen Teilbaum liegt, mit seinem kürzesten Weg im fertigen Baum als Stück gewertet: Gewinn je
Punkt, gemessen am Teilbaum, wie er dann steht. Das beste Stück wird genommen. So zählt eine nahe Gruppe mit dem, was
sie einem kleinen Baum bringt, und ein ferner Stamm muss seinen Weg mitbezahlen.

Der Durchgang ersetzt den bisherigen nur nach Messung an echten Builds. Regel dafür, vorab festgelegt: Auf jedem
gemessenen Build ist der Mittelwert über die ersten 40 Punkte höher als bisher, und der Mittelwert über alle Punkte
liegt höchstens 3 % darunter. Sonst bleiben beide im Code, und die Zahlen entscheiden neu.

## P3 bis P6

- P3, Wechsel der Support Gems dämpfen: Eine Stufe behält die Gems der Stufe davor, solange dieselbe Wahl höchstens um
  eine feste Schwelle unter der besten liegt. Erst entwerfen, wenn P1 und P2 gemergt sind, weil beide die Zahlen der
  Stufen ändern.
- P4, `best_build` wartet auf den Start der Engine, wie die anderen Werkzeuge mit langer Laufzeit warten.
- P5, Auswahl-Belohnungen unter ihre Quest einrücken.
- P6, Überleben in der Regel: nachdenken, nicht vor dem Einfrieren ändern. Mit P1 steigen die Lebenspunkte aller
  Kandidaten; danach neu lesen.

## Reihenfolge und Stand

1. P1 und P2 laufen als zwei getrennte Aufträge (30. November abends).
2. Nach jedem Merge, der die Regel ändert: Workflow abwarten, alle acht Ergebnisse lesen, Ablauf des Auftraggebers auf
   zwei Kernen spielen, Vorschau-APK senden.
3. P3 bis P5 danach, P6 nach dem Lesen der neuen Ergebnisse.
