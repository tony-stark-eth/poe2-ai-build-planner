# M6: Rückmeldung des Auftraggebers vom 30. November (Telefon, Vorschau cfde7bd)

Der Auftraggeber hat auf dem Telefon ein Build für Witch, Infernalist, Fireball, Level 100 erzeugt und den Leitfaden
gelesen. Seine Punkte, wörtlich:

1. „Create build dauert lange ohne Feedback oder progress währenddessen.“
2. „Choosing gear and gems dauert auch sehr lange aber zeigt auch keinen progress an.“
3. „gerade ist das optimize erst nach gear change gelaufen und dann plötzlich abgebrochen/zurückgesetzt“ (Bild: Fenster
   steht auf „Preparing“ mit leerem Balken).
4. „Man sieht keine facts zum gear und kann deshalb auch nicht beurteilen ob realistisch etc.“
5. Ein Beispiel-Leitfaden mit sichtbaren Schwächen (eigene Befunde unten).

Dieser Block geht vor allem anderen. Reihenfolge: Teil A (Fortschritt), Teil B (Ausrüstung ansehen), Teil C (Qualität
des Leitfadens).

## Zielbild

Ein Gelegenheitsspieler sieht bei jedem Schritt, der länger als zwei Sekunden dauert, **was** die App gerade tut und
**dass** sie vorankommt. Er sieht jedes angenommene Ausrüstungsteil mit seinen Werten und kann es mit dem vergleichen,
was er im Spiel findet. Der Leitfaden gibt in jedem Schritt einen Rat, dem er ohne Rückfrage folgen kann, und keine Zahl
fällt von einem Schritt zum nächsten ohne Erklärung.

## Teil A: Fortschritt

### Befund

- `createBuild`, `setGearTier`, `setSupports`, `setCompanions` sind je ein Lua-Befehl ohne Zwischenmeldung. Auf dem
  Telefon dauert `createBuild` 15 Sekunden (Debug-Zeile des Auftraggebers). Der Dialog zeigt nur „Creating“, die
  Ausrüstungszeile nur „Choosing gear and gems…“.
- **Der „Abbruch“ ist eine falsche Anzeige.** Nach der Suche prüft die App den Vorschlag mit `setTree` auf einem Helfer
  (auf dem Telefon 20,87 Sekunden). In dieser Zeit ist der Lauf `done`, die Phase noch `running`, und
  `OptimisePanel.tsx` zeigt für alles außer `searching` den Text „Preparing“ mit leerem Balken. Für den Spieler sieht es
  aus, als sei die Suche zurückgesetzt.
- Auch die echte Vorbereitung (Knotenwerte für die Suche, auf dem Telefon über 17 Sekunden) zeigt nur „Preparing“.
- Es gibt bereits einen Weg aus Lua heraus: `prelude.lua` druckt die Zeile `@@alive@@`, `host.ts` macht daraus eine
  Nachricht des Workers. Derselbe Weg trägt eine Schritt-Meldung.

### Entscheidung

1. **Schritt-Meldung der Engine.** Lua meldet benannte Schritte über eine gedruckte Zeile; der Worker schickt sie als
   Nachricht `step` (Schlüssel, erledigt, gesamt); der Client reicht sie an Zuhörer weiter. Die Schlüssel sind eine
   feste Liste in `protocol.ts`; die Texte stehen an einer Stelle in der Oberfläche. Die Meldung ändert kein Ergebnis
   und kostet höchstens einige Dutzend Zeilen je Befehl.
2. **Gemeldet wird in den Funktionen, die alle Befehle teilen:** Ausrüstung wählen (je Platz), Support Gems wählen,
   Hilfs-Skills wählen, Zahlen rechnen. Damit melden `createBuild`, `setGearTier`, `setSupports`, `setCompanions` und
   `checkpoint` ohne eigenen Code.
3. **Anzeige:** Text plus Balken. Der Balken zählt Schritte und innerhalb eines Schritts erledigt von gesamt. Keine
   Zeitangabe: Die Schritte sind ungleich lang (Lehre aus der dritten Abnahme).
   - Dialog „New build“: unter den Knöpfen, solange erzeugt wird; auch die Zeit davor (Engine startet) und danach
     (Build wird geladen) hat einen Text.
   - Ausrüstungszeile: statt „Choosing gear and gems…“ der laufende Schritt.
   - Optimise: „Preparing“ mit Zähler der bewerteten Knotengruppen; nach der Suche „Checking the result“ mit vollem
     Balken, nie wieder „Preparing“.
4. **Kein Schritt ohne Text.** Ein fester Test hält fest: Während `createBuild`, Ausrüstungswechsel und Prüfung steht
   ein Statustext da, der sich vom Anfangstext unterscheidet.

### Nicht in Teil A

Schneller werden die Befehle dadurch nicht. Die Prüfung des Vorschlags (20 Sekunden auf dem Telefon) ist der nächste
Kandidat für eine Beschleunigung und steht als offener Punkt im Plan.

## Teil B: Ausrüstung ansehen und einordnen

### Befund

- Die Teile und ihre Werte stehen nur im Leitfaden (Abschnitt „Gear“). In der App gibt es nur die drei Stufen-Knöpfe.
- Der Leitfaden nennt die Werte, aber nicht, **wie gut** sie sind. Die Stufen rechnen so (`GEAR_TIERS` in `api.lua`):
  „typical“ nimmt auf jedem der zehn Teile drei Präfixe und drei Suffixe, jeden Wert in der höchsten Stufe, die das Level
  erlaubt, mit mittlerem Wurf. Bei Level 100 ist das überall die beste Stufe (im Beispiel: Zauberstab mit +5 auf alle
  Feuer-Zauber). Das ist für einen Gelegenheitsspieler kein typischer Fund. Der Auftraggeber kann das heute nicht sehen,
  und die Schadenszahl hängt daran.

### Entscheidung

**B1, Ansicht (zuerst).** Ein Knopf „View“ in der Zeile „Assumed gear“ öffnet die Ausrüstung: je Platz das Teil, was es
verlangt (Level, Attribute), und je Wert: Text, wofür er zählt (Schaden, Trefferpunkte, Widerstand), **welche Stufe er
ist („tier 1 of 8“) und ab welchem Gegenstands-Level es ihn gibt**. Darunter die Widerstände. Die Stufe und das
Gegenstands-Level liest die Engine zur Laufzeit aus PoB2s Daten (Rang des Werts unter den Werten seiner Gruppe, die das
Teil tragen kann); nichts davon kommt ins Repository. Dieselben Angaben stehen danach im Abschnitt „Gear“ des Leitfadens
und in der Kurzform für den Assistenten. Auf dem Telefon ist die Ansicht ein eigenes Blatt.

**B2, Stufen neu einstellen (danach).** Mit der Ansicht wird sichtbar, dass „typical“ zu stark ist. Vorgehen: An den drei
Ladder-Builds im Repository messen, wie viele Werte ein Teil trägt und in welchen Stufen (das ist die Obergrenze,
„strong“). „typical“ liegt darunter: weniger gezielte Werte und nicht die beste Stufe. Die Regel bleibt eine feste
Formel aus Level und Stufe; kein Wert wird von Hand gesetzt. Folge: Alle Schadenszahlen sinken, auch die der festen
Regel „bestes Build“; README und Messwerte werden im selben Pull Request nachgezogen.

## Teil C: Qualität des Leitfadens

### Eigene Befunde am Beispiel (Format 6)

Akt 1 nennt 18 Weg- und Attributknoten, fast alle Strength, kein großer Knoten, die Liste beginnt mit „Then“. Der
Schaden fällt von Level 53 auf 60 und von 80 auf 90; von 90 auf 100 bleibt er gleich, alle Punkte gehen in Verteidigung,
obwohl das Ziel Schaden ist. Elemental Weakness kommt und geht. Quest-Zeilen haben keinen Namen und kaputte Umbrüche.
Auf dem Telefon fehlten mit Stufe „Strong“ 67 Intelligence.

### Messung (30. November, Agent, sieben Läufe am nachgebauten Beispiel; Bericht im Scratchpad, selbst gelesen)

Der Nachbau auf dem Stand nach Pull Request 98 gibt bei gleichen Eingaben viermal denselben Leitfaden, Byte für Byte.

1. **Schaden fällt von Level 53 auf 60: die Waffe.** Die Ausrüstung wird je Schritt neu gewählt; `bestBase` nimmt die
   Basis mit dem höchsten Level, das der Charakter tragen kann. Zwischen Level 56 und 64 ist das ein Zauberstab, der
   laut PoB2s Daten keine Feuer-Werte tragen kann. Probe: derselbe Baum bei Level 62 und 64 gibt 15.929 und 21.450, bei
   66 und 68 dann 51.724.
2. **Hilfs-Skills kommen und gehen.** Jeder Schritt wählt sie neu, mit einer festen Schwelle (Fluch 5 %), gemessen gegen
   die Support Gems des Schritts. Mit Fire Penetration II bringt Elemental Weakness noch 8 % und fällt bei Level 70
   unter die Schwelle. Der Text „No longer: Elemental Weakness“ liest sich wie ein Rat, obwohl der Skill dort 8 % bringt.
3. **Reihenfolge der Knoten.** `orderWholeTree` schält vom fertigen Baum Blätter ab (das mit dem geringsten Verlust
   zuerst) und dreht die Liste um. Die ersten 18 Punkte sind deshalb der Stamm am Start: im Nachbau 12 Attributknoten,
   ein großer Knoten. Kleine Knoten nach dem letzten großen stehen als „Then: …“; ohne großen Knoten ist das die ganze
   Liste.
4. **Die letzten zehn Punkte bringen keinen Schaden** (Level 90 auf 100: Schaden bis zur letzten Stelle gleich). Die
   Suche gibt alle Punkte aus; warum sie dafür keine Schadensknoten findet, ist noch nicht gemessen.
5. **Nur 2 von 8 Aufstiegspunkten** sind im Nachbau nach einem Lauf vergeben (beim Auftraggeber 8 von 8). Ursache
   offen, Nachmessung läuft.
6. **Quest-Zeilen.** PoB2 liefert Gebiet und Geber („Clearfell“, „Beira“); der Leitfaden wirft beides weg und druckt
   nur „Act 1“. Optionen enthalten Umbrüche und Tabulatoren (weitere Zeilen derselben Option); der Leitfaden druckt sie
   roh. Die Reihenfolge folgt den Daten, nicht dem Gebiets-Level.
7. **Zwei Zahlen.** Support Gems und Hilfs-Skills werden nach der größeren von zwei Schadenszahlen gewählt, gedruckt
   wird die kleinere (bei Level 90: 141.989 gegen 115.954).
8. Nicht nachgestellt: die Strength-Knoten und die fehlenden 67 Intelligence (ältere Fassung; im Nachbau sind alle 34
   Attributknoten Intelligence und alle Anforderungen erfüllt, auch nach Wechsel auf „Strong“). Freezing Mark ist weg.
9. Nebenbefund: Das Optimise-Fenster zeigte in zwei gleichen Läufen verschiedene Zahlen für denselben Vorschlag (die
   Zahl der Suche statt der geprüften); das angewandte Build war gleich.

### Entscheidung, in dieser Reihenfolge

- **C1, Waffe nach Messung.** Unter den Basen, die der Charakter tragen kann, wählt die Engine die mit dem höchsten
  gemessenen Schaden (die besten drei nach Level werden gemessen; Gleichstand: höheres Level, dann Name). Damit fällt
  keine Basis mehr, die den Schadenstyp des Skills nicht tragen kann. Ändert Zahlen, also die Regel-Kennung.
- **C2, Hilfs-Skills einmal wählen.** Sie werden für das fertige Build gewählt (wie heute im Kopf). Jeder Schritt nimmt
  davon, was auf seinem Level nutzbar ist (Gem-Stufe, Attribute, Spirit), in der Reihenfolge der Wahl. Ein Hilfs-Skill
  kommt dazu und geht nicht wieder. Der Text „No longer“ entfällt für Hilfs-Skills.
- **C3, Text.** Quest-Zeile: „Act 1, Clearfell (area level 2), Beira: …“; eine Wahl als Unterpunkte, weitere Zeilen
  einer Option als „(also: …)“; nach Gebiets-Level sortiert. Attributknoten eines Abschnitts als eine Angabe
  („Intelligence ×12“). Keine Liste beginnt mit „Then“.
- **C4, Stolperdraht.** Ein Live-Test hält fest: Im Leitfaden des Telefon-Ablaufs fällt der Schaden von Schritt zu
  Schritt nicht. Fällt er doch, sagt der Schritt in einem Satz, warum (welche Wahl sich geändert hat).
- **C5, Suche:** siehe unten.
- **Später:** eine Schadenszahl überall (die, nach der gewählt wird); Reihenfolge der Knoten mit frühem starkem Knoten;
  Hinweis „Optimise again“ an der Meldung über fehlende Attribute; Zahl im Optimise-Fenster immer die geprüfte.

### Nachmessung zur Suche (30. November, acht weitere Läufe; Bericht im Scratchpad, Abschnitt „Follow-up“, selbst gelesen)

- **2 von 8 Aufstiegspunkten: Die Suche rechnet im falschen Rahmen.** Sie rechnet jeden Baum mit Ausrüstung, Support Gems
  und Hilfs-Skills, wie sie für den Baum davor gewählt wurden; bei einem neuen Build ist das der leere Baum. Dort steht
  Elemental Focus (kein Entzünden), also sind die drei Entzünden-Knoten des Aufstiegs genau null wert. Nach dem Anwenden
  wählt die App neu (ohne Elemental Focus), und ein zweiter Lauf vergibt 8 von 8. Gegenprobe: ohne Elemental Focus vergibt
  schon der erste Lauf 8 von 8.
- **Ein zweiter und dritter Lauf bringen je knapp 6 %** auf die Zahl, die die Suche maximiert (zusammen 12,1 %). Viermal
  so viel Budget bringt dagegen nichts: derselbe Baum. Es fehlt nicht Rechenzeit, sondern der richtige Rahmen.
- **Die Suche maximiert eine andere Zahl, als die App zeigt.** Ziel ist der Schaden mit Schaden über Zeit (141.989), der
  Kopf zeigt den Treffer-Schaden (115.954). Folge: ein Vorschlag, den die Suche mit +6 % bewertet, zeigt „DPS −0,2 %“.
- **Zehn Punkte liegen in Knoten, die gar nichts bringen** (auch keine Verteidigung). Die Suche nimmt einen großen Knoten
  samt Weg als Paket; wird die Spitze später wertlos, entfernt kein Zug nur die Spitze, und ein Zug mit gleichem Ergebnis
  wird nicht angenommen.

### Entscheidung C5 (Suche), nach C1 bis C4

- **C5a, eine Schadenszahl überall.** Kopf, Leitfaden, Optimise-Fenster, feste Regel und Assistent zeigen die Zahl, nach
  der gewählt und gesucht wird (`report.figure`: die größere aus Treffer-Schaden und Schaden mit Schaden über Zeit). Wenn
  Schaden über Zeit enthalten ist, sagt die Anzeige das.
- **C5b, Runden.** Ein Optimise-Lauf prüft seinen Vorschlag ohnehin mit neu gewählter Ausrüstung und neuen Gems. Weicht
  diese Wahl von der ab, mit der gesucht wurde, sucht der Lauf vom Vorschlag aus noch einmal im neuen Rahmen; höchstens
  drei Runden, fest und wiederholbar. Gezeigt wird die Runde mit der besten geprüften Zahl. Die Anzeige nennt die Runde.
- **C5c, Aufräumen am Ende eines Laufs.** Jeder Blatt-Knoten wird einzeln ohne seinen Weg geprüft; fällt die Zahl nicht,
  geht der Punkt an den besten möglichen Zug.
- Die feste Regel „bestes Build“ und der Leitfaden profitieren ohne eigenen Code, weil sie denselben Lauf benutzen.

### Stand

- Teil A fertig mit Pull Request 100 (30. November).
- Teil B1 fertig mit Pull Request 101 (30. November). Gemessen für B2 (Witch, Raging Spirits): „typical“ hat bei Level 100 alle 48 Werte in Stufe 1, bei Level 60 sind es 23 in Stufe 1 und 25 in Stufe 2; „strong“ unterscheidet sich davon nur im Wurf und in vier weiteren Werten. Bei Level 30 liegen fast alle Werte in Stufe 4 oder tiefer, weil das Gegenstands-Level begrenzt.
- Teil C1 bis C4 fertig mit Pull Request 102 (30. November). Das Beispiel des Auftraggebers (Witch, Infernalist, Fireball, Level 100) nach der Änderung: Level 31 gibt 1.981 statt 1.177, Level 45 gibt 5.450 statt 2.873, Level 60 gibt 16.945 statt 8.986; kein Schritt fällt mehr, Elemental Weakness bleibt ab Level 31 durchgehend. Zwei Läufe geben denselben Text, Byte für Byte. `createBuild` braucht 0,4 s länger (drei Waffen statt einer). Level 90 und 100 sind noch gleich (115.954): das ist Sache der Suche (C5).
- Teil C5b und C5c fertig mit Pull Request 103 (30. November): Suche in bis zu drei Runden, Aufräumen wertloser Spitzen, übrige Punkte gehen an die zweite Zahl. Das Beispiel (Level 100) in einem Lauf: 8 von 8 Aufstiegspunkten statt 2, Kopf-Schaden 133.171 statt 115.954, zwei Runden, 44,8 s am Desktop; ein zweiter Lauf direkt danach findet nichts mehr. Level 70: 6 von 6, 47.961. Preis: der Ablauf des Auftraggebers (Level 60, zwei Kerne) braucht bis zum fertigen Build 70 bis 90 s statt 47 s (drei Läufe unter Last: 66, 77 und 92 s; zwei Runden, die zweite bewertet die Knoten neu). Die feste Regel sucht in der Vorauswahl eine Runde und in der Endrunde in Runden: 22 statt 17 Minuten, alle Endzahlen steigen, der Sieger der Witch wechselt (Firestorm, Lich, 735.461 statt Firestorm, Infernalist, 562.300). Nicht genommene Aufstiegs-Knoten des Beispiels: solche, die einen Skill geben (die Engine lehnt den Kandidaten ab), und solche, die Leben reservieren.
- Teil B2 fertig mit Pull Request 104 (30. November). Messung an den drei Ladder-Builds (Level 100): 6 Werte je seltenem Teil, 42 bis 79 % davon in Stufe 1, der Rest in Stufe 2 bis 4, Würfe bei 0,67 bis 1,0 der Spanne, dazu 4 bis 6 Uniques. Vorher hatte „typical“ 5 Werte, alle in Stufe 1, und „strong“ 6 Werte in Stufe 1 mit Wurf 0,9: „strong“ lag über der Ladder, „typical“ knapp darunter. Entscheidung: Eine Stufe ist eine Zahl von Präfixen und Suffixen, ein Wurf und ein Abstand in Stufen zur besten, die das Level erlaubt. starter: 2+2, drei Stufen darunter, Wurf 0,25, ein gemessener Wert. typical: 3+2, drei gemessene Werte eine Stufe darunter, die übrigen zwei, Wurf 0,5. strong: 3+3, vier gemessene Werte in der besten Stufe, die übrigen eine darunter, Wurf 0,8 (ergibt 68 bis 70 % in Stufe 1, wie die Ladder). Für typical wurden vier Varianten gemessen; die erste (alle Werte zwei Stufen darunter, zwei gemessene) lag fast bei starter (Fireball, Level 100: 773 / 1.021 / 9.191), die gewählte liegt der Mitte am nächsten (773 / 2.215 / 9.191; Level 60: 304 / 859 / 2.960; Level 45: 159 / 441 / 1.197; Twister 371 / 1.056 / 1.765; Ember Fusillade 2.085 / 6.020 / 26.652; Spark 358 / 1.708 / 4.454; alles ohne Baum und Support Gems). Vorher: Fireball Level 100 1.979 / 2.906 / 9.513. Den Satz je Stufe baut die App aus den Werten der Engine (`gearFacts`). Leitfaden-Format 10, Regel-Version 4. Ablauf des Auftraggebers (Level 60, Minion-Build, zwei Kerne): 66,9 s bis zum fertigen Build, Wechsel der Stufe 10 bis 11 s, Leitfaden 58 s, fehlerfrei; der Kopf zeigt mit „typical“ 1.356 Schaden je Minion und mit „strong“ 2.667. Nicht abgebildet: Uniques der Ladder-Builds.
- Teil C5a fertig mit Pull Request 105 (30. November): Eine Funktion (`damageFigure`) gibt die größere von `TotalDPS` und `CombinedDPS`; Kopf, Optimise, Leitfaden, PDF, Tabelle „bestes Build“ und die Werkzeuge zeigen sie und sagen „with damage over time“, wenn sie Schaden über Zeit enthält. Beispiel: Witch, Level 40, Profane Ritual zeigte im Kopf 0 (der Leitfaden hielt den Skill für unbenutzbar) und zeigt jetzt 4.170. Die Suche behält einen Schlüssel für den ganzen Lauf, bei Gleichstand `CombinedDPS`. Leitfaden-Format 11; die Regel-Version bleibt 4. Ablauf des Auftraggebers (Level 60, zwei Kerne): 75,5 s bis zum fertigen Build in zwei Runden, Leitfaden 58 s, fehlerfrei; die Zahlen im Kopf sind dieselben wie vor der Änderung (1.356 je Minion, mit „strong“ 2.667).
- Zeit der Runden, gemessen und nicht übernommen (30. November, Zweig `m6/rounds-speed`, abgelegt): Drei Ansätze. (1) Eine spätere Runde übernimmt die Knoten-Bewertung der ersten: keine messbare Wirkung. (2) Eine spätere Runde endet nach 300 Bäumen ohne besseren: kostet bei Level 100 Schaden (130.968 statt 133.171). (3) Auffüllen einmal nach den Runden: Der Ablauf bei Level 60 braucht dann eine Runde und 62 bis 66 s statt etwa 70 s, aber Level 100 braucht eine Prüfung mehr (55,7 statt 44,8 s am Desktop, am Telefon etwa 20 s mehr), und bei Level 70 findet ein zweiter Lauf wieder 3,8 %. Befund: Die zweite Runde im Ablauf löst das Auffüllen aus (gefüllte Verteidigungs-Knoten ändern die Wahl von Ausrüstung und Gems). Der Hebel ist nicht die Zahl der Bäume, sondern die Dauer von Wahl und Prüfung je Runde (10 bis 20 s).
- Offen: die Dauer von Wahl und Prüfung je Runde senken (Ziel: ein neuer Build steht wieder in etwa 60 s), die Reihenfolge der Knoten im frühen Leitfaden (beginnt mit dem Stamm), Aufräumen und Auffüllen auch für die Vorschläge „safe“ und „bold“, Knoten, die einen Skill geben, als Kandidaten.

## Teil D: Rückmeldung vom 1. Dezember (Telefon, Witch / Infernalist, Comet, Format 15)

### Befund des Auftraggebers

1. Beim Erstellen des Leitfadens dauert die Stelle „Choosing the skill to play before the main skill can be used“ lange
   und zeigt nichts außer dem Satz.
2. „Helper skills: as before“ kann verwirren. Die Ausrüstung steht nur einmal und allgemein im Leitfaden, nicht je Level
   oder Akt.
3. Der Leitfaden soll zeigen, ab wann das frühe Endgame (Karten) beginnt, zusätzlich zur Stufe Level 60.

### Ursachen (im Code gelesen)

- Die Wahl des Übergangs-Skills misst für jede Gruppe von Skills, die ab demselben Level nutzbar sind, einen Build je
  Skill. Der Fortschritt wurde nur je Gruppe gemeldet, der Text nannte keine Zahl, und der Balken lief ohne Füllstand.
- Jede Stufe wird schon mit eigener Ausrüstung für ihr Level gerechnet, und jede Antwort trägt den gemessenen Plan. Der
  Leitfaden zeigte davon nur den Plan der letzten Stufe.
- Die Kampagnen-Fakten kennen den Beginn der Karten (`endgame.waystonetier`: Stufe 1 bei Gebietslevel 65, Stufe 16 bei
  80). Die Stufen des Leitfadens nutzten ihn nicht: nach dem Ende von Akt 4 kamen nur volle Zehner.

### Entscheidung

- **D1, Fortschritt.** Die Wahl meldet nach jedem gemessenen Skill. Der Text nennt „n of m skills tried“ und das Level,
  dessen Skills gerade gemessen werden; der Balken füllt sich.
- **D2, Helfer-Skills.** Jede Stufe nennt ihre Helfer-Skills vollständig; „as before“ entfällt. „New here“ bleibt.
- **D3, Ausrüstung je Stufe.** Jede Stufe bekommt den Abschnitt „Gear to look for at this level“: höchstens vier Werte
  aus der Messung dieser Stufe (bis zu drei nach Schaden, dann nach Überleben) und die Waffen-Basen, mit denen gerechnet
  wurde. Die letzte Stufe verweist auf den Block „Gear“; dessen Einleitung nennt das Level, für das er gilt.
- **D4, Karten.** Eine eigene Stufe „Start of maps“ beim ersten Gebietslevel der Karten aus den Fakten, mit einem Satz
  über die Spanne der Waystone-Stufen. Sie kommt zusätzlich zu den Zehnern; fällt sie auf einen Zehner, behält sie ihren
  Namen. Ohne die Fakten oder wenn der Beginn innerhalb der Akte läge, gibt es die Stufe nicht.
- **D5.** Die Messungen des Übergangs-Skills werden gemerkt (je Klasse, Level, Stufe der Ausrüstung, Skill,
  PoB2-Commit und Engine), damit ein zweiter Leitfaden derselben Klasse nicht neu misst.
- `GUIDE_FORMAT` steigt um eins. Die Regeln und die veröffentlichten besten Builds bleiben unberührt.

### Stand

- D1 bis D4 fertig mit Pull Request 114 (1. Dezember). Dazu im selben Pull Request: Die Support Gems einer Stufe stehen in der Reihenfolge der Stufe davor, neue am Ende (`steadySupports`); der Ersatz für P3 aus `M6-leitfaden-befunde.md`, das vor dem Einfrieren nicht kommt (Messung: weder Toleranz noch Kette verhindern, dass ein Gem zurückkehrt).
- D5 fertig mit Pull Request 115 (1. Dezember). Ein Eintrag je PoB2-Commit, Engine-Kennung, Regel-Kennung, Klasse, Stufe der Ausrüstung und Level im Datei-Speicher der Engine (`standin:v1:…`), darin je Skill die gemessene Zeile. Gemerkt wird nur eine gemessene Zeile; eine Ablehnung oder ein abgebrochener Lauf wird neu gefragt. Beweis auf der echten Engine (Witch / Infernalist, Level 60, Comet, Telefon-Fenster): erster Leitfaden 108 s, davon 97 s für die 52 Messungen; nach einem Neustart der App 22 s, davon 3 s für den Übergangs-Skill; beide Texte Zeichen für Zeichen gleich. Der erste Stand des Agenten brach den Leitfaden auf der echten Engine ab (`pool.rankSkills` ohne `this` weitergereicht; seine Tests nutzten Attrappen ohne `this`); behoben mit `.bind(pool)`.

## Teil E: Skills, die einen anderen Skill brauchen (Rückmeldung vom 1. Dezember)

### Befund des Auftraggebers

„Raging Spirits kann doch gar nicht verwendet werden ohne so was wie Fireball?“ Das stimmt: PoB2 beschreibt den Skill
als Dauer-Skill, der Geister nur beschwört, wenn der Spieler selbst einen Feuerzauber wirkt. Wählt man ihn als
Haupt-Skill, nennt der Leitfaden keinen Feuerzauber und plant keinen ein.

### Ursache (im Code gelesen)

- Der Planer kennt einen Haupt-Skill und Helfer-Skills. Ein Helfer wird nur gewählt, wenn er die Schadenszahl des
  Haupt-Skills erhöht (`chooseCompanions`). Ein Skill, den der Haupt-Skill braucht, um überhaupt zu wirken, erhöht
  diese Zahl nicht und kommt deshalb nie vor.
- Die Skill-Fakten (`app/src/rules/skill-facts/`) kennen nur einen Satz über eine Bedingung, kein Feld „braucht einen
  Skill der Art X“.
- PoB2 rechnet die Schadenszahl der Geister, als wären sie da. Die Zahl sagt nichts darüber, womit sie beschworen werden.

### Entscheidung

- **E1, Fakt.** Ein Skill-Fakt bekommt das freiwillige Feld `needs`: die PoB2-Skill-Arten, die der auslösende Skill
  alle tragen muss (bei Raging Spirits `Fire` und `Spell`), und ein Verb für den Leitfaden (`cast`). Der Satz steht wie
  bisher in eigenen Worten. Welche Skills das Feld bekommen, entscheide ich an einer Liste: Ein Agent stellt aus der
  Liste der nutzbaren Skills alle zusammen, deren PoB2-Beschreibung einen eigenen anderen Skill verlangt; ich lese sie
  und schreibe die Fakten. Erste Fassung: nur Fälle nach demselben Muster („wirkt nur, wenn du selbst einen Skill der
  Art X benutzt“). Skills, die Leichen, Ladungen oder eingesetzte Zauber verlangen, bleiben für später.
  Erste Durchsicht der PoB2-Beschreibungen (1. Dezember, selbst gelesen): `needs` bekommt Raging Spirits (Feuerzauber).
  Tempest Bell und Mantra of Destruction (Combo aus Treffern mit anderen Skills) und Briarpatch (gespeicherter
  Angriffsschaden, ausgelöst durch einen Zauber) bekommen zunächst nur den Satz. Ein Skill mit `needs`, dessen Auslöser
  der Planer wählt, wird in der Rangliste der besten Builds nicht beiseitegelegt; ein Skill nur mit Satz wie bisher.
- **E2, Wahl durch Messung.** Hat der Haupt-Skill ein `needs`, wählt die Engine je Stufe den Auslöser: Kandidaten sind
  die aktiven Skills des Spielers mit allen genannten Arten, die keine Dauer-, Meta- oder Beschwörungs-Skills sind, mit
  dem Level und den Attributen der Stufe nutzbar (wie bei den Helfer-Skills) und ohne eigenen Fakt mit Bedingung.
  Jeder Kandidat wird als Gruppe eingesetzt und seine eigene Schadenszahl gelesen; die höchste gewinnt, bei Gleichstand
  die kleinste Kennung. Kein Kandidat: Der Leitfaden sagt, dass auf dieser Stufe keiner nutzbar ist.
- **E3, im Build.** Der Auslöser steht als eigene Gruppe ohne Support Gems hinter den Helfer-Skills und ist markiert.
  Der Haupt-Skill bleibt Haupt-Skill; seine Zahlen ändern sich nicht. Der Export nach PoB2 trägt die Gruppe.
- **E4, im Leitfaden.** Jede Stufe nennt ihn unter „Skills while leveling“ („Cast Fireball to summon the spirits“) mit
  dem Grund in einem Satz und dem Kriterium der Wahl. „How to play“ bekommt einen Schritt für ihn vor dem Haupt-Skill.
  Wechselt der Auslöser zwischen zwei Stufen, steht er unter „New here“.
- **E5, Assistent.** `get_build` nennt den Auslöser; `get_skill_rules` nennt das Feld `needs`.
- **E6, Auswahl im Dialog „New build“.** Der Satz des Fakts steht beim Skill in der Liste, damit man vor der Wahl weiß,
  dass ein zweiter Skill dazugehört. Nur wenn E1 bis E4 stehen.
- `GUIDE_FORMAT` steigt um eins. Der Regeltext ändert sich (neuer Schritt in `checkpoint` und `createBuild`), also
  steigt `BEST_RULE_VERSION` mit.

### Offen

- Wie viele Geister stehen, hängt davon ab, wie oft man zaubert. PoB2 rechnet mit einer festen Zahl; der Fakt sagt das
  in einem Satz. Die Wahl nach der höchsten eigenen Schadenszahl bevorzugt nicht den schnellsten Zauber.
- Support Gems für den Auslöser: nicht in der ersten Fassung.

### Reihenfolge

Nach den Quest-Belohnungen (P7), weil beide `checkpoint` in `api.lua` ändern; der Zweig baut auf deren Stand auf.

### Stand

- E1 bis E5 fertig mit Pull Request 116 (1. Dezember), gebaut von zwei Agenten nach Brief, selbst geprüft (Diff der
  Engine und der App gelesen, Rebase, Lint, Unit-Tests, Telefon-Ablauf und `mcp.spec.ts` selbst gefahren).
- Befund der ersten Fassung: Ab Level 31 gewann Detonate Dead mit dem 20- bis 40-Fachen des Nächsten, weil PoB2 die
  Explosion ohne die nötige Leiche rechnet. Behoben: Ein Kandidat, der etwas aus der Sperrliste der festen Regel
  braucht (`GATE_NEEDS`: Leiche, Ladungen, Combo, Bedingung), ist kein Kandidat; er wird nicht gerechnet.
- Skills mit eigenem Fakt sind ausgeschlossen, also auch Firestorm (Regen-Skill, Zahl zu hoch) und Snap. Ergebnis für
  Witch / Infernalist mit Raging Spirits im echten Ablauf: Ember Fusillade auf jeder Stufe des Leitfadens (ab Level 15);
  laut Messung des Agenten auf Level 10 Fireball.
- Die Marke übersteht Speichern und Laden: Die Gruppe heißt fest „Trigger skill“, PoB2 schreibt den Namen in die
  Build-Datei. Die eigene Schadenszahl des Auslösers geht dabei verloren, wie die Gewinne der Helfer-Skills.
- Kosten: 0,1 bis 0,8 s je Build (3 bis 7 Kandidaten). Telefon-Ablauf bei zwei Kernen unverändert: neuer Build 67 s,
  Leitfaden 68 s.
- E6 fertig im selben Pull Request: Die Liste von „New build“ zeigt den Satz des Fakts in der Zeile des Skills
  (alle Skills mit Fakt, nicht nur solche mit `needs`). Dazu steht der Auslöser auf dem Build-Bildschirm in einer
  Zeile unter den Helfer-Skills.
- Der Telefon-Ablauf prüft jetzt, dass die Liste den Satz zeigt, dass der Leitfaden den Auslöser nennt und dass der
  Bildschirm denselben nennt.
- Offen: Der Auslöser hat keine Support Gems. Die Wahl nach eigener Schadenszahl bevorzugt nicht den schnellsten
  Zauber. Wird der Name der Gruppe in PoB2 von Hand geändert, gilt sie nach dem Laden wieder als Helfer-Skill.
  Weitere Skills nach demselben Muster haben noch kein `needs`.

## Desktop-Test 9. Dezember: Trigger, Rolle, Pain Offering

Untersuchung ohne Produktcode zu den Punkten 3, 4, 6 und 7 aus dem ersten Test des Auftraggebers mit Claude Desktop
(Witch / Infernalist, Raging Spirits, Level 100, Ausrüstung typical, Helfer an; gewählt: Ember Fusillade als
Auslöser, Vulnerability und Pain Offering als Helfer). Die Spielmechanik-Aussagen der Rückmeldung stammten von einem
Assistenten und waren ungeprüft. Gemessen am 9. Dezember mit der Engine des Hauptzweigs (`createBuild` wie die App,
leerer Baum, Level 100, Fakten 0.5.5) auf dem gepinnten Stand `601768bd` und auf dem Kopf von `planner` (`0ed218c`,
enthält upstream #2589, die neue Trigger-Rechnung; `CalcMirages.lua` ist dort weg). Beide Stände kennen nur den Baum
0_5. Probe und Protokolle liegen im Scratchpad (`rs-probe/`), nicht im Repository.

### Punkt 3: Auslöser nach eigener Schadenszahl statt nach Zaubern je Sekunde

Befund: Die Zahl von Raging Spirits hängt in PoB2 nicht vom Auslöser ab, weder auf dem Pin noch auf dem Kopf.

| Auslöser (Gem-Level 20, Volcano 4) | eigene Zahl bei der Wahl | Zauber je s (mit seinen Support Gems) | Zahl Raging Spirits |
|---|---|---|---|
| Ember Fusillade | 1.447 (Kopf 1.518) | 2,125 | 1.062,487125 |
| Flame Wall | 625 (Kopf 93) | 0,85 | 1.062,487125 |
| Fireball | 543 (Kopf 552) | 0,708 | 1.062,487125 |
| Flameblast | 132 | 0,13 | 1.062,487125 |
| Volcano | 46 | 1,5 | 1.062,487125 |

- Level 100. Gemessen, indem jeder Kandidat der Reihe nach gewählt und für den nächsten Lauf ausgeschlossen wurde; die
  Zauber je Sekunde mit den Support Gems, die `chooseTriggerSupports` für die eigene Schadenszahl wählt (Ember
  Fusillade: 0,4 s Grundzeit, 2,125 je s). Die Zahl der
  Geister ist bei allen fünf gleich bis zur letzten Stelle, ebenso mit abgeschaltetem Auslöser.
- Gegenprobe ohne Nebenwirkungen anderer Skills: die Zauberzeit von Ember Fusillade im Speicher halbiert und geviertelt
  (2,125 → 4,25 → 8,5 Zauber je s): die Zahl des Haupt-Skills bleibt 2196,5264999999999, auf beiden Ständen.
- Ursache im Code: Die Werte `skill_raging_spirits_max_per_action` (2) und `skill_raging_spirit_per_x_radius` (15)
  stehen in den Skill-Daten, aber weder `SkillStatMap.lua` noch ein Modul liest sie. Raging Spirits steht auf dem Kopf
  nicht in der Tabelle der neuen Trigger-Rechnung (`configTable` in `CalcTriggers.lua`). Der Fakt sagt schon: „the
  engine's figure counts the spirits as present“.
- Eine Wahl nach der Zahl des Haupt-Skills (mit dem Kandidaten als Auslöser) wäre überall ein Gleichstand; es gewänne
  die kleinste Kennung, also Zufall. Eine Wahl nach Zaubern je Sekunde wählte heute dasselbe: Ember Fusillade ist auf
  beiden Ständen auch der schnellste Kandidat.

Empfehlung: jetzt nichts ändern. Die Wahl nach Zaubern je Sekunde (Zahl aus PoB2: `Speed` des Auslösers als
Haupt-Skill) ist der richtige Maßstab, sobald PoB2 die Zahl der Geister aus der Rate rechnet (Punkt 4); bis dahin
ändert sie das Ergebnis nicht und kostet `BEST_RULE_VERSION` und `GUIDE_FORMAT` (der Satz zur Wahl im Leitfaden).
Nach dem Start, zusammen mit Punkt 4 oder vorher als reiner Wechsel des Maßstabs, wenn ein Fall auftaucht, in dem der
stärkste nicht der schnellste Zauber ist.

### Punkt 4: Zahl der Geister und Gesamtschaden in PoB2

Was PoB2 schon hat (Pin und Kopf gleich, außer wo genannt):

- Grenze: `ActiveRagingSpiritLimit` (10) aus `base_number_of_raging_spirits_allowed`, als `ActiveMinionLimit` in
  `CalcOffence.lua` (Pin Zeile 1420, Kopf 1421) und in `CalcPerform.lua` (1352, setzt `Multiplier:SummonedMinion`).
- `SummonedMinionsPerCast` aus `MinionPerCastCount` (sonst 1) gilt für das Zaubern des Minion-Skills selbst, nicht für
  fremde Zauber. `skillData.summonSpeed` (Pin 4904, Kopf 4929) wird gerechnet und nirgends in `src/` gelesen.
- Keine Einstellung für die Zahl der Geister. Nächstes Vorbild: „# of Active Mist Ravens“ (`configMistRavenCount` in
  `ConfigOptions.lua` für Spiraling Conspiracy, ebenfalls ein Dauer-Skill mit Minions); der Wert geht als
  `Multiplier:MistRavenCount` in `Damage MORE` des Minions (`Data/Skills/minion.lua`), ändert also die Zahl je Minion,
  nicht Full DPS.
- Full DPS multipliziert einen Minion-Skill nur mit der von Hand gesetzten Anzahl der Gem (`calcs.getActiveSkillCount`,
  `CalcDefence.lua:149`; `Calcs.lua`, Akteure mit `count`). Unser `allMinions` setzt genau diese Anzahl auf die Grenze.
- Nur auf dem Kopf (#2589): `defaultTriggerHandler` in `CalcTriggers.lua` sucht unter den Skills des Spielers eine
  Quelle (`isHitSource` mit `sourceCond`, z. B. `isSpell`) und liest ihre Rate (`getSourceData`: `HitSpeed` oder
  `Speed`). Die Einstellung `triggerOverlapsDuration` (Elemental Storm) rechnet in `CalcOffence.lua:4075`
  `TriggerOverlaps = triggerRate × Duration` („average active at once“) und multipliziert sie in `DpsMultiplier`. Das ist
  das Vorbild „Anzahl aus Rate mal Dauer“, ohne Deckel durch eine Grenze. Die Zeile „Avg. Active Traps“ in
  `CalcSections.lua` ist ein Rest aus PoB1 ohne Rechnung.

Skizze eines Patches (nicht geschrieben):

- Variante A, klein: eine Einstellung „# of active Raging Spirits“. Nach dem Muster der Mist Ravens würde sie die Zahl
  je Geist vervielfachen (das Risiko unten); soll sie nur Full DPS treffen, braucht sie einen Weg in die Anzahl, die
  Full DPS heute nur aus der Gem oder Gruppe liest (`calcs.getActiveSkillCount`, `groupCount`). Etwa 15 bis 30 Zeilen
  in `ConfigOptions.lua` und `CalcDefence.lua` oder `Calcs.lua`, ein Test in `spec/`. Die Zahl setzt der Spieler, PoB2
  rechnet sie nicht; für uns brächte das wenig.
- Variante B, was der Auftraggeber meint: ein Eintrag für Raging Spirits in der Trigger-Rechnung des Kopfes, aber mit
  eigener kleiner Funktion statt `defaultTriggerHandler` (der setzt `triggered` und ersetzt `Speed` des Skills durch
  die Auslöserate). Quelle: die Feuerzauber, die der Spieler selbst wirkt (`Spell` und `Fire`, nicht ausgelöst, nicht Totem
  oder Falle); Rate: Summe oder schnellster, das muss upstream entscheiden. Neue Ausgaben `RagingSpiritSpawnRate`
  (Zauber je s × Geister je Zauber) und `RagingSpiritsActive = min(Grenze, Rate × Dauer)` mit Aufschlüsselung und einer
  Zeile in `CalcSections.lua`; `RagingSpiritsActive` geht in Full DPS als Anzahl, zusammen mit der eigenen Zahl des
  Auslösers ergibt Full DPS den Gesamtschaden. `skill_raging_spirits_max_per_action` und `..._per_x_radius` brauchen
  Einträge in `SkillStatMap.lua`. Etwa 60 bis 100 Zeilen Lua in `CalcTriggers.lua`, `CalcOffence.lua`,
  `CalcSections.lua`, `SkillStatMap.lua` (und `src/Export/Skills/act_int.txt`, falls ein Mod an den Skill muss), plus ein
  Test in `spec/System/TestTriggers_spec.lua`.
- Offene Spielmechanik, die upstream belegt haben will: wie viele Geister ein Zauber bringt (bis zu 2 je Aktion; was
  „per x radius“ bedeutet, sagen die Daten nicht, die Beschreibungstexte der beiden Werte passen nicht eindeutig zu
  ihnen), ob die Dauer von 5 s mit Dauer-Mods wächst, ob Zauber über Ember Fusillades Glut einzeln zählen.

Risiko für den Pin-Wechsel:

- Würde die Anzahl wie bei Elemental Storm in `DpsMultiplier` des Geistes multipliziert, wäre die Hauptzahl nicht mehr
  „je Minion“: `damageKind`, `allMinions` (zählte doppelt), das Verhältnis „alle Minions zu einem“ der festen Regel und
  der Minion-Satz im Leitfaden wären falsch. Der Patch darf die Anzahl nur in Full DPS und eine eigene Ausgabe geben.
- `CalcTriggers.lua` ist nach #2589 in Bewegung (angekündigt: Cast on Minion Death, weitere Trigger, verliehene Skills);
  ein eigener Commit auf `planner` hätte beim Rebase alle sechs Stunden ein hohes Konfliktrisiko.
- Keines der drei Referenz-Builds nutzt Raging Spirits; `expected.json` bliebe gleich.

Empfehlung: nach dem Start. Erst ein Issue upstream mit der Frage, ob sie Variante B wollen und welche Quelle (Summe
oder schnellster Zauber); dann der Patch auf einem Zweig des Forks, auf `planner` erst nach Annahme oder wenn der
Rebase ruhig ist. Die App rechnet die Zahl nicht selbst: Jede Zahl kommt aus PoB2.

### Punkt 6: Raging Spirits heißt „buff“

Befund: `roleOf` in `api.lua` nimmt die erste passende Regel; `Persistent` (buff) steht vor `Minion` (minion). Raging
Spirits trägt `Buff`, `Minion`, `CreatesMinion` und `Persistent`, also „buff“ (gemessen: `skillRules` sagt „buff“ auf
beiden Ständen). Das gilt für 30 Skills, fast alle dauerhaften Minion-Skills (alle Skelette, Spectre, Infernal Hound,
Wolf Pack, Companions …). In der veröffentlichten Witch-Datei (v17) stehen 17 Zeilen „buff“ und 2 „minion“.

Nicht nur Beschriftung:

- Leitfaden: `guide.ts` (Zeile 949) setzt „The damage figure is for one minion.“ nur bei der Rolle „minion“. Builds
  mit Raging Spirits und mit jedem Skelett-Skill fehlt dieser Satz.
- Helfer-Wahl: Die 30 Skills sind als „buff“ Helfer-Kandidaten für jeden Build. In den acht Ergebnisdateien v17
  (eine je Klasse) wurde nie einer gewählt; gewählt sind nur Freezing Mark, Elemental Weakness, Archmage und Voltaic
  Mark.
- Ohne Wirkung: Auslöser-Wahl (`TRIGGER_NOT_ROLES` sperrt buff und minion gleich), Opfergaben (`isMinionSkill` prüft
  auch die Skill-Arten), feste Regel (`isMinion` fällt auf `damageKind` „per minion“ und `minionLimit` zurück; die
  Antwort an den Assistenten im Test nannte für Raging Spirits „per minion“ und die Grenze 10, Punkt 4 der Rückmeldung).

Kleinste saubere Korrektur: in `ROLE_RULES` vor „buff“ eine Regel „minion“ für Effekte mit `Persistent` und eigener
`minionList`. Ohne Namen; Grim Feast, Sacrifice, Mist Raven und Verisium Manifestations haben keine `minionList` und
bleiben „buff“. Berührt: `GUIDE_FORMAT` 34 → 35 (neuer Satz), `BEST_RULE_VERSION` 18 → 19 (Rollen stehen in den
veröffentlichten Dateien, und die Helfer-Kandidaten werden weniger), den Schlüssel des Ranglisten-Speichers
(`rank:…:v2` → `v3`, er hält die Rolle je Zeile); `engineId` ändert sich von selbst. Nur die Beschriftung zu ändern
und die Helfer-Wahl getrennt zu halten, wäre mehr Code für keinen messbaren Unterschied.

Empfehlung: mit dem Pin-Wechsel. Der neue Pin ändert ohnehin jeden Schlüssel der festen Regel und alle Leitfäden;
dann kostet die Erhöhung beider Nummern keinen eigenen Lauf.

### Punkt 7: Pain Offering bei Raging Spirits

Befund (Pin und Kopf gleich):

- Gewinn gemessen +80,8 % (leerer Baum; Zahl 1.216,2 ohne, 2.196,5 mit; Vulnerability +14,4 %). Pain Offering gibt
  den Minions in PoB2s Rechnung 31 % erhöhte Geschwindigkeit und 64 % erhöhten Schaden (die Gem-Daten nennen für
  Level 20 29 % und 58 %, für Level 22 30 % und 62 %; der Rest kommt von Mods, die nicht einzeln aufgeschlüsselt
  wurden); die
  Angriffsrate des Geistes steigt 1,62 → 2,06 (× 1,27), sein Treffer 750,8 → 1.066,3 (× 1,42); 1,27 × 1,42 ≈ 1,80.
  Kein Rechenfehler: PoB2 rechnet den Buff wie bei jedem Minion (`buffMinions`), und erhöhte Werte addieren sich mit den
  anderen.
- PoB2 prüft nicht, ob ein Skelett zum Aufspießen da ist (kein Code, keine Einstellung; nur „Unwilling Offering“ in
  `ModParser.lua` für Opfergaben aus gekeulten Gegnern, ein Mod, dessen Herkunft nicht nachgeschlagen wurde). PoB2s Beschreibung sagt: „Skewer a Skeleton“.
- Ob ein Raging Spirit als Skelett zählt, sagen die Daten nicht sicher: In `Minions.lua` trägt der Geist die
  Monster-Tags `skeleton` und `undead`, gehört aber zur Kategorie `Construct`; die Patch Notes 1.0.0 nennen Raging
  Spirits nicht unter den neuen Undead-Minion-Skills. Dass ein 5-Sekunden-Geist für eine 6-Sekunden-Opfergabe
  aufgespießt werden kann, ist plausibel, aber nicht belegt.

Optionen: Ein Skill-Fakt allein hält die Wahl nicht auf, `chooseCompanions` liest keine Fakten. Eine Sperre in der
Helfer-Wahl („Opfergabe nur mit einem Skelett-Minion“) bräuchte eine belegte Regel, welche Minions zählen; mit dem
Tag `skeleton` würde sie Raging Spirits gerade zulassen. Empfehlung: jetzt nichts. Nach dem Start im Spiel prüfen
lassen (Auftraggeber: Infernalist mit nur Raging Spirits, Pain Offering wirken). Geht es nicht, ein Fakt mit
`unconfirmed` → belegt und eine Sperre über die Skill-Fakten (eigenes Feld, z. B. „needs a minion of tag X“), die
`chooseCompanions` liest; das hebt `GUIDE_FORMAT` und `BEST_RULE_VERSION`.

## Desktop-Test 9. Dezember

Erster Test des Auftraggebers mit Claude Desktop über MCP gegen die installierte App (9. Dezember). Build: Witch /
Infernalist, Raging Spirits, Level 100, Stufe typical; Optimise mit Ziel „both“ und „damage“, Leitfaden gemacht; der
Assistent bekam als Auslöser Ember Fusillade, als Helfer Vulnerability und Pain Offering. Wir sind im Einfrieren vor dem
Start: jetzt nur Fehler, Texte und Daten.

| Nr. | Befund | Entscheidung |
|---|---|---|
| 1 | Die Tools kennen nur 0.5.5 und warnen nicht, wenn nach 1.0 gefragt wird; `get_rules` nennt ein verwirrendes `liveTargetVersion: "0_1"`. | Jetzt (Text): `get_rules` antwortet `numbersFor` (die neueste Baumversion, die das gepinnte PoB2 kennt, und die Spielversion der Kampagnen-Fakten, beides zur Laufzeit gelesen) mit dem Satz, dass es für eine spätere Version keine Daten gibt und was der Assistent dann sagt, und erklärt `liveTargetVersion` (PoB2s Marke für das Format neuer Build-Dateien, keine Spielversion). Der Text der Engine-Regeln bleibt unverändert, sonst änderten sich `rulesId` und jeder Schlüssel der besten Builds. Die Beschreibung von `get_build` sagt dasselbe zu `treeVersion`. |
| 2 | `create_build` ersetzte einen Build, obwohl die Beschreibung sagte, nichts Bestehendes ändere sich: der neue Build bekam die Id b1, „My build“ war weg. | Jetzt (Text). Im Code geprüft: übernommen wird nur ein unberührter Build (Name „My build“, nichts verteilt, nie gerechnet: `isUntouched` in `library.ts`, `openNewEntry` in `app-session.ts`), und `make` in `app-tools.ts` sichert ihn vorher als Version, „Undo“ holt ihn zurück. Kein Datenverlust; die Beschreibung sagt das jetzt so. |
| 3 | Der Auslöser für Raging Spirits wird nach seiner eigenen Schadenszahl gewählt (Ember Fusillade); für die Geister zählt die Zahl der Zauber je Sekunde. | In Prüfung (eigener Agent). |
| 4 | Schaden je Geist: nur „per minion“ und Grenze 10, nicht wie viele Geister bei dieser Zauberrate stehen. Wunsch: Schätzung der Geister und des Gesamtschadens. | Geplant über den PoB2-Fork, Entwurf in Prüfung (rs-mechanics): Zahl der stehenden Geister und Gesamtschaden werden in PoB2 selbst gerechnet, als kleiner Commit auf dem Zweig `planner` des Forks, der als Pull Request upstream geht; so kommt auch diese Zahl aus PoB2, das Modell rechnet nie (Entscheidung des Auftraggebers über den Teamleiter, 9. Dezember). Vor dem Start nichts davon in der App. |
| 5 | Ein Aufstiegspunkt blieb frei: Optimise mit „both“ ließ 1 von 8 Punkten liegen, nur der Lauf mit „damage“ vergab ihn. | In Prüfung (eigener Agent, Nachstellung). |
| 6 | Rolle uneinheitlich: `get_skill_rules` nennt Raging Spirits „buff“, gerechnet wird aber Schaden von Dienern. | In Prüfung (eigener Agent). |
| 7 | Pain Offering als Helfer mit +40 bis 80 % gewählt; nicht geprüft oder gekennzeichnet, ob es die kurzlebigen Geister opfern kann. | In Prüfung (eigener Agent). |
| 8 | Lücke im Leitfaden: auf Level 45 steigen die Aufstiegspunkte von 2 auf 4, aber es stehen keine Knoten dabei. | In Prüfung (eigener Agent, Nachstellung). |
| 9 | Spirit zeigt nur die Summe (100), nicht reserviert und frei. | Nach dem Start. |
| 10 | Abfragen: Optimise und Leitfaden brauchten je etwa zehn Aufrufe; ein Prozentwert oder die Restzeit wäre schöner. | Jetzt (Text): Die Beschreibungen der langen Tools (`optimise`, `get_guide`, `rank_skills`, `get_uniques`, `best_build`) sagen, dass mehrere Antworten „running“ normal sind, sofort wieder aufrufen, dem Spieler den Schritt nennen, und was `step`, `phase`, `done` und `total` zählen (nur den laufenden Teil, kein Anteil der Zeit). `rank_skills` und `get_uniques` tragen denselben Satz als `note` in der Antwort. Keine Zeitangaben (Regel des Projekts: die Teile sind nicht gleich lang). Restzeit oder Prozent über den ganzen Lauf: nach dem Start. |
| 11 | Die Zeitpunkte der Aufstiegspunkte sind „unconfirmed“ geschätzt; gut, sollte für Spieler im Text des Leitfadens sichtbarer sein. | Jetzt (Text): Die Zeile zu angenommenen Aufstiegspunkten steht direkt unter den Punkten des Schritts (vorher nach der Knotenliste) und sagt in einfachen Worten, dass der Zeitpunkt eine Annahme des Leitfadens ist und für diese Spielversion nicht bestätigt. `GUIDE_FORMAT` 35. |

### Stand

- 1, 2, 10 und 11 mit Pull Request 197 (Zweig `agent/mcp-texts`, 9. Dezember). `numbersFor` nennt die Version der
  Regeln; die Zahlen eines Builds gehören zu dessen eigener Baumversion (`treeVersion` in `get_build`), die der
  Spieler älter gewählt haben kann.
- Nebenbefund zu 1: `gameVersionOf` in `app/src/guide/make.ts` nimmt für den Kopf des Leitfadens `liveTargetVersion`,
  wenn keine Kampagnen-Fakten da sind; dann stünde dort „0_1“. Mit Fakten für 0.5 und 1.0 tritt es nicht auf; nicht im
  Einfrieren geändert, nach dem Start auf `latestTreeVersion` umstellen.
- Restfenster zu 2: Zwischen `setOpen` und `showStoredBuild` beim Öffnen eines Builds las die Prüfung „nichts
  verteilt“ noch den alten Baum auf dem Bildschirm. Ein `create_build` genau in diesem Moment hätte einen Build mit dem
  Standardnamen und einem Baum, aber ohne Engine-Teil übernehmen können, und sein Speichern schrieb den alten Baum in den
  neuen Eintrag. Erledigt vor dem Start mit Pull Request 200 (9. Dezember): Änderungen der Liste und das Vergeben des
  Eintrags an einen neuen Build laufen nacheinander (`withList` in `library/list-gate.ts`); „unberührt“ verlangt einen
  leeren gespeicherten Baum und einen leeren Bildschirm und nennt die geprüfte Id; ein Build, den ein Öffnen während des
  Wartens ersetzt hat, bekommt keinen Eintrag (`NewEntry.current`). Offen nach dem Start: `best-wiring.ts` ruft
  `setOpen` und `writeTree` außerhalb des Schlosses.
