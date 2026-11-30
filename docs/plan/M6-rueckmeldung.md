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
- **C5, Suche** (nach der Nachmessung): Aufstiegspunkte vollständig vergeben; letzte Punkte nicht verschenken.
- **Später:** eine Schadenszahl überall (die, nach der gewählt wird); Reihenfolge der Knoten mit frühem starkem Knoten;
  Hinweis „Optimise again“ an der Meldung über fehlende Attribute; Zahl im Optimise-Fenster immer die geprüfte.
