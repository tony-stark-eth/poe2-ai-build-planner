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
| G14 | Eine Quest-Belohnung mit Auswahl („+5 % auf alle Elementar-Resistenzen“ oder ein Attribut) zählt im Build nicht, und der Leitfaden nennt die Möglichkeiten, ohne eine zu empfehlen. | In PoB2s Konfiguration ist eine solche Belohnung eine Liste mit der Vorgabe „None“. Der Planer setzt sie nie. | P7 |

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

Stand (1. Dezember, Pull Request 115): gebaut von einem Agenten nach Brief, Diff von `api.lua` selbst gelesen.

- Die Runen allein reichten nicht: Auf den acht Siegern blieb bei drei Klassen ein Element unter der Grenze, weil die
  Sockel der Stufe „typical“ (fünf) nicht für drei Elemente reichen. Dazu kam der Schritt „ein Suffix für die Grenze“.
- Fassung 1 des Schritts (vor der Auswahl durch Messung, feste Reihenfolge der Teile) brachte alle acht an die Grenze,
  kostete aber Lebenspunkte: Der feste Platz nahm der Auswahl einen Platz weg, auch wo es ohne ging (Warrior 12692 →
  11753 `TotalEHP`). Verworfen. Lehre: Eine feste Reihenfolge, die geraten ist, erst auf den acht Builds messen.
- Fassung 2 (gebaut): nach der Auswahl durch Messung. Je Element unter der Grenze, das am weitesten entfernte zuerst:
  Kandidaten sind jedes Teil, das die Resistenz noch nicht trägt, mit jedem seiner Suffixe, das keine Resistenz gegen
  Feuer, Kälte oder Blitz ist, oder einem freien Suffix-Platz. Jeder Kandidat wird gemessen wie in der Auswahl
  (Schadenszahl, dann `TotalEHP`, dann Reihenfolge der Teile); die besten drei werden nacheinander wirklich gesetzt und
  voll gerechnet. Der Tausch bleibt, wenn das Element dann an der Grenze steht und kein anderes dadurch darunter fällt.
- Gemessen auf den acht Siegern, Stufe „typical“ (`TotalEHP` nur Auswahl / Fassung 1 / Fassung 2, Level 90): Druid
  9299 / 8512 / 8900, Huntress 8451 / 8812 / 8451, Mercenary 7893 / 7979 / 7893, Monk 8793 / 8811 / 8793, Ranger 8445 /
  8365 / 8445, Sorceress 11879 / 11337 / 11606, Warrior 12692 / 11753 / 12692, Witch 9848 / 9249 / 9214. Alle acht
  stehen bei Level 65 und 90 an der Grenze. Die Schadenszahl bei Level 90 ist überall die der reinen Auswahl. Fünf
  Klassen tauschen nichts; Druid, Sorceress und Witch geben ein Suffix mit Chaos-Resistenz für Blitz her.
- Preis, bewusst hingenommen: Bei Level 65 tauschen Druid, Sorceress und Witch zwei bis drei Suffixe und verlieren 8
  bis 9 % `TotalEHP` gegenüber der reinen Auswahl, die dort zwei Punkte unter der Grenze stand (75 von 77 %); die Witch
  verliert außerdem 5 % Schaden (ein Suffix mit kritischem Schaden geht). Die Regel „an der Grenze“ ist einfach und
  ist, was jeder Guide sagt; eine Schwelle („zwei Punkte fehlen dürfen“) wäre geraten. Offen für P6.
- Zeit: 0,0 bis 0,2 s je Stufe; 0,7 s, wo kein Element die Grenze erreichen kann (niedrige Level). Offen: vorab
  prüfen, ob die Grenze erreichbar ist, und den Schritt dann auslassen.
- `GUIDE_FORMAT` 17, `BEST_RULE_VERSION` 8.

## P2: Reihenfolge der Punkte, vorwärts in Stücken

Entscheidung: Ein zweiter Durchgang geht vorwärts. In jedem Schritt wird jeder Knoten des fertigen Baums, der nicht
klein ist oder am bisherigen Teilbaum liegt, mit seinem kürzesten Weg im fertigen Baum als Stück gewertet: Gewinn je
Punkt, gemessen am Teilbaum, wie er dann steht. Das beste Stück wird genommen. So zählt eine nahe Gruppe mit dem, was
sie einem kleinen Baum bringt, und ein ferner Stamm muss seinen Weg mitbezahlen.

Der Durchgang ersetzt den bisherigen nur nach Messung an echten Builds. Regel dafür, vorab festgelegt: Auf jedem
gemessenen Build ist der Mittelwert über die ersten 40 Punkte höher als bisher, und der Mittelwert über alle Punkte
liegt höchstens 3 % darunter. Sonst bleiben beide im Code, und die Zahlen entscheiden neu.

Ergebnis (Pull Request 113). Erste Messung an den drei Vergleichs-Builds und zwei schnell gemachten Builds: Die
Regel ist nicht erfüllt. Auf den Builds mit eigenen Gegenständen ist vorwärts gleich oder schlechter (ein Build über
alle Punkte 42 % darunter), auf den gemachten besser. Zweite Messung an genau den Builds, die der Spieler bekommt,
den acht veröffentlichten besten Builds, mit derselben Regel nur für gemachte Builds: auf allen acht erfüllt.

| Klasse | Mittel der Punkte 1 bis 40, vorwärts | rückwärts | Punkte bis zum ersten nicht kleinen Knoten, vorwärts | rückwärts |
| --- | --- | --- | --- | --- |
| Druid | 0,1614 | 0,1123 | 12 | 16 |
| Huntress | 0,0954 | 0,0838 | 9 | 10 |
| Mercenary | 0,1062 | 0,0602 | 5 | 5 |
| Monk | 0,1011 | 0,0863 | 11 | 19 |
| Ranger | 0,1086 | 0,0928 | 5 | 10 |
| Sorceress | 0,2500 | 0,2386 | 5 | 5 |
| Warrior | 0,1810 | 0,1661 | 5 | 5 |
| Witch | 0,1980 | 0,1604 | 5 | 26 |

Der Mittelwert über alle Punkte ist auf allen acht ebenfalls höher, und der Durchgang braucht 0,37 bis 0,55 der
Engine-Aufrufe. Entscheidung: vorwärts für Builds, die der Planer gemacht hat (`passOf` in `app/src/guide/make.ts`),
rückwärts für Builds mit eigenen Gegenständen. Beide Durchgänge bleiben im Code.

## P3 bis P6

- P3, Support Gems wechseln nicht hin und her. Beleg aus den acht Leitfäden: 18 Gems gehen, 5 davon kommen später
  wieder (Witch: ein Gem geht mit Level 60, kommt mit 70, geht mit 80, kommt mit 90), alle in der Spanne des
  Hauptskills. Ursache: Jede Stufe wählt gierig von null, und die Zahl der Sockel wächst von 3 auf 5. Entscheidung
  (statt der zuerst gedachten Schwelle): Ein von Hand geschriebener Guide nennt die Gems am Ende und sagt „nimm davon,
  was du schon hast“. So macht es der Leitfaden: Eine Stufe mit dem Hauptskill des Builds setzt zuerst die Support
  Gems des fertigen Builds in dessen Reihenfolge, soweit Level und Sockel sie erlauben und sie den Schaden heben, und
  füllt nur die freien Sockel durch Messung. Ein Gem des fertigen Builds geht nie wieder, wenn es einmal da ist. Die
  letzte Stufe und die Stufen eines Ersatz-Skills bleiben, wie sie sind. Die Regeln und `BEST_RULE_VERSION` ändern
  sich nicht; `GUIDE_FORMAT` geht hoch. Auftrag nach dem Merge von P1.
  Stand (1. Dezember): gemessen, nicht geliefert. „Zuerst die Gems des fertigen Builds“ kostete den Ranger 7 bis 23 %
  Schaden je Stufe. „Bevorzugt innerhalb einer Toleranz“ (3, 5, 10 %) und die Kette (jede Stufe bevorzugt die Gems der
  Stufe davor) senken die Wechsel, aber bei Ranger und Monk kehrt weiter ein Gem zurück; die Kette macht außerdem die
  Stufen voneinander abhängig und auf dem Desktop seriell. Kriterium (kein Gem kehrt zurück) verfehlt, darum vor dem
  Einfrieren verworfen; der Zweig `m6/supports-stable` liegt abgelegt auf GitHub. Ersatz in der Darstellung (Pull
  Request 114): Die Liste einer Stufe hält die Reihenfolge der Stufe davor, neue Gems stehen am Ende.
- P4, erledigt (Pull Request 113): `best_build` startet die Engine selbst und wartet auf sie, bevor der Lauf
  beginnt.
- P5, erledigt (Pull Request 113): Im kopierten Text stehen die Möglichkeiten einer Auswahl unter ihrer Quest und
  die Angaben eines Ausrüstungsteils unter dem Teil, eingerückt. Ansicht und PDF zeigten es schon so.
- P6, Überleben in der Regel: nachdenken, nicht vor dem Einfrieren ändern. Mit P1 steigen die Lebenspunkte aller
  Kandidaten; danach neu lesen.

## Reihenfolge und Stand

1. P1 und P2 laufen als zwei getrennte Aufträge (30. November abends). P2 ist fertig (Pull Request 113), P1 ist
   fertig (Pull Request 115).
2. Nach jedem Merge, der die Regel ändert: Workflow abwarten, alle acht Ergebnisse lesen, Ablauf des Auftraggebers auf
   zwei Kernen spielen, Vorschau-APK senden.
3. P3 nach P1, P6 nach dem Lesen der neuen Ergebnisse, P7 nach P3.

## P7: Auswahl-Belohnungen einmal wählen

PoB2 kennt acht Quests mit Auswahl (Akt 2 bis Zwischenspiel 2). Messbar sind davon Attribute, Resistenzen und
Verteidigung; Charm-, Flaschen- und Betäubungswerte ändern keine Zahl des Planers.

- Eine Auswahl im Spiel gilt als endgültig. Darum wird sie einmal am fertigen Build gewählt, nicht je Stufe.
- Wann: nach Ausrüstung, Support Gems und Hilfs-Skills. Dann stehen die Resistenzen durch die Runen an der Grenze,
  und die Messung sagt von selbst „nimm das Attribut, nicht die Resistenz“.
- Wie: Quest für Quest in der Reihenfolge von PoB2s Liste. Gewählt wird die Möglichkeit mit der höchsten
  Schadenszahl, wenn sie über der Zahl ohne Belohnung liegt; sonst die mit den meisten effektiven Lebenspunkten,
  wenn sie darüber liegt; bei Gleichstand die erste der Liste. Ändert keine Möglichkeit eine Zahl, bleibt die Quest
  offen, und der Leitfaden sagt wie heute „choose one“.
- Eingabe statt Zustand: Die Anfrage `checkpoint` bekommt `questChoices`. Fehlt sie, wählt die Engine; die Stufen
  des Leitfadens bekommen die Wahl des fertigen Builds und wenden sie für Quests bis zu ihrem Level an (wie
  `companions.use`). Die letzte Stufe bekommt sie nicht und kommt so zum selben Ergebnis wie das Build im Kopf.
- Anzeige: Der Leitfaden nennt bei der Quest die gewählte Möglichkeit mit dem Grund (Schaden oder Überleben) und die
  anderen darunter. `get_build` antwortet die Wahl.
- Folgen: Die Zahlen jedes gemachten Builds ändern sich, also `BEST_RULE_VERSION` und `GUIDE_FORMAT` hoch; die
  Regeln nennen die Annahme. Der Workflow rechnet die acht Klassen neu.

### Stand (1. Dezember, Pull Request 115)

Gebaut wie entschieden. `checkpoint` nimmt `questChoices` und antwortet sie (Schlüssel, Möglichkeit, Grund); die
Einträge der Regeln tragen den Schlüssel, `rules.assumptions.questChoice` nennt die Regel. Das Build im Kopf merkt die
Wahl seiner Füllung (`AssumedGear.questChoices`), die Stufen des Leitfadens wenden sie an, die letzte wählt selbst.
Im Leitfaden steht unter der Quest zuerst „take: … (more damage)“ oder „(more survival)“, darunter die Möglichkeiten
wie bisher; eine offene Quest liest sich wie zuvor. `get_build` antwortet `questRewardChoices`. `GUIDE_FORMAT` 18,
`BEST_RULE_VERSION` 9.

Messung (Level 90, typical, Comet-Witch und Sunder-Warrior, je drei Läufe): Die Wahl kostet etwa 2 s je
`checkpoint` (rund 20 %, acht Quests mit zwei bis vier Möglichkeiten). Beide Builds wählen gleich: drei Quests
bekommen eine Möglichkeit (Tribal Medicine: 30 % mehr Rüstung, Ausweichen und Energieschild; Ngamahu's Test: +5
Stärke; Seven Pillars: 15 % mehr Rüstung, Ausweichen und Energieschild), fünf bleiben offen, weil keine Möglichkeit
eine Zahl ändert. Der Schaden bleibt gleich; `TotalEHP` steigt bei der Witch von 11.491 auf 13.509 (+18 %), beim
Warrior von 8.438 auf 8.918 (+6 %).

Offen: Keine Möglichkeit änderte in den zwei Builds den Schaden; die Zeile „more damage“ ist nur durch Unit-Tests
gedeckt. Eine gegebene Wahl wird vor der Ausrüstung angewendet und ändert deren Auswahl leicht; darum wählt die letzte
Stufe selbst und gleicht so dem Build im Kopf.

## P8: Ziel der Punkte-Reihenfolge (gemessen am 1. Dezember, bleibt „Schaden“)

Frage: Soll die Reihenfolge der Punkte statt nach Schaden nach beidem gehen, Schaden und Überleben („balanced“)? Anlass:
Im Leitfaden des Auftraggebers kam ein Knoten für das Überleben erst spät.

Messung an den acht veröffentlichten besten Builds (Regelversion 7), Reihenfolge einmal mit dem Ziel „Schaden“ und
einmal mit „balanced“, an jeder Stufe des Leitfadens die Schadenszahl und `TotalEHP` gelesen. Mittel über die Stufen,
„balanced“ gegen „Schaden“:

| Klasse | Schaden | `TotalEHP` |
| --- | --- | --- |
| Druid | +0,2 % | +1,7 % |
| Huntress | −3,9 % | +7,5 % |
| Mercenary | −0,3 % | +0,1 % |
| Monk | −0,2 % | +0,9 % |
| Ranger | 0,0 % | +3,5 % |
| Sorceress | −0,7 % | +5,3 % |
| Warrior | −0,6 % | +1,6 % |
| Witch | −0,4 % | +7,0 % |

Einzelne Stufen schwanken in beide Richtungen: Witch mit Level 70 −20,9 % Schaden bei +20,9 % `TotalEHP`, mit Level 45
−13,8 % bei +13,6 %, mit Level 31 dagegen +13,4 % Schaden; Huntress mit Level 70 +26,9 % `TotalEHP`. Beide Ziele sind
wiederholbar und brauchen gleich lang (2 bis 4 s).

Entscheidung: Das Ziel bleibt vor dem Einfrieren „Schaden“. Der Gewinn im Mittel ist klein und gemischt, und eine
einzelne Stufe verliert bis zu einem Fünftel ihres Schadens; das merkt ein Spieler beim Leveln eher als 7 % mehr
`TotalEHP`. Der Fall des Auftraggebers ließ sich an den veröffentlichten Siegern nicht nachstellen (der Sieger der
Witch hält den Knoten nicht). Idee für später: einen einzelnen Knoten vorziehen, wenn er allein `TotalEHP` um einen
großen Anteil hebt, statt das Ziel für alle Punkte zu wechseln.

## Durchsicht aller acht Leitfäden (1. Dezember) und Paket 2

Ein Arbeitsablauf mit mehreren Lesern hat die acht Leitfäden der Regel-Sieger gegen eine Prüfliste gelesen (34 zusammengeführte Befunde). Paket 1 (zehn Formulierungen und die Zählung der Ascendancy-Punkte) ist gebaut. Paket 2 sind die Befunde, die Daten oder Rechnung brauchen; Reihenfolge nach Nutzen für die erste Spielstunde.

1. **Die ersten Level (gebaut am 1. Dezember, Pull Request 121).** Vor der ersten Stufe (Level 15) nennt der Leitfaden nur den Skill je Spanne, keine Support Gems. Neu: je Spanne der Übergangs-Skills eine kurze Rechnung am Ende der Spanne (Level 5, 13 …), und der Block „Skills while leveling" nennt je Spanne die Support Gems, die die Engine dafür wählt. Kosten: zwei bis drei kleine Rechnungen je Leitfaden; gemessen wird am Telefon-Tempo, Grenze zehn Sekunden mehr.
2. **Ascendancy-Prüfung (gebaut am 1. Dezember, Pull Request 121).** Die Stufe, in der die ersten Ascendancy-Punkte erscheinen, sagt aus den Kampagnen-Fakten, wo man sie holt (erste Prüfung, ab Akt 2, Eingang auf Gebietslevel 22) und dass man dort die Ascendancy des Leitfadens wählt. Spätere Punkte: der Satz der Annahme steht an der Stufe, nicht nur am Ende unter „Assumptions".
3. **„At a glance" (gebaut am 1. Dezember, Pull Request 121).** Ein Block am Anfang aus den Daten des Leitfadens: Klasse und Ascendancy, Hauptskill und ab welchem Level, Übergangs-Skills, Waffenart, die drei wichtigsten Ausrüstungs-Werte, Schaden und Überleben am Ende, ab wann Karten. Keine neue Rechnung.
4. **Wechselnde Support Gems und Hilfs-Skills zwischen den Stufen.** Erst messen (wie oft, bei welchen Klassen, wie groß der Unterschied der Zahlen), dann entscheiden. Eine Trägheit in der Wahl der Engine ändert Zahlen aller Builds und kommt nur, wenn die Messung sie rechtfertigt. Gemessen am 1. Dezember an den acht Leitfäden der Sieger: fünf echte Fälle, in denen ein Support Gem oder Hilfs-Skill geht und später wiederkommt (Witch: Cold Penetration und Extraction; Warrior: Heft; Elemental Weakness bei Ranger und Huntress, dort wegen der Attribute auf Level 60; Freezing Mark bei der Huntress). Entscheidung: nicht vor dem Einfrieren am 6. Dezember, weil eine Trägheit die Zahlen aller Builds ändert; ein früherer Versuch liegt im zurückgestellten Zweig `m6/supports-stable`.
5. **Überlebens-Wert auf einer Waffe, die unverändert bleibt.** Annahme der Stufe prüfen; klein, nach 1 bis 3.
6. **Freie Ascendancy-Punkte (gebaut am 1. Dezember, Pull Request 121).** Der Ranger-Sieger gibt am Ende nur 4 bis 5 von 8 Ascendancy-Punkten aus: die übrigen Knoten ändern keine Zahl, die Path of Building rechnet (Bedingungen wie Rückenwind brauchen eine Einstellung). Ein Leitfaden mit ungenutzten Punkten wirkt kaputt. Neu: der Leitfaden nennt die freien Punkte und listet die erreichbaren Ascendancy-Knoten mit ihrem Text aus dem Baum, damit der Spieler wählt; er erfindet keine Zahl. Prüfen, ob Optimise mit Ziel Überleben einen davon nähme, und ob die Regel freie Ascendancy-Punkte zuletzt nach Überleben füllen soll (ändert Regel-Ergebnisse).

Nicht vor dem Start: Stufen für Akt 5 und 6 und Ratschläge für Karten (Fakten erst mit 1.0), Fundorte der Ausrüstung, Fläschchen, Talismane, Juwelen.
