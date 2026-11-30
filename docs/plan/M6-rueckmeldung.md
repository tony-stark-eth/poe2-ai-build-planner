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

## Teil B: Ausrüstung ansehen

Ein Knopf neben den Stufen öffnet die angenommene Ausrüstung: je Platz das Teil, seine Werte, die Anforderungen, und
woran die Stufe sich bemisst. Die Daten sind dieselben wie im Abschnitt „Gear“ des Leitfadens. Detailplan folgt nach
Teil A.

## Teil C: Qualität des Leitfadens

Eigene Befunde am Beispiel (Format 6): Akt 1 nennt 18 Weg- und Attributknoten, fast alle Strength, kein großer Knoten,
die Liste beginnt mit „Then“. Der Schaden fällt von Level 53 auf 60 und von 80 auf 90; von 90 auf 100 bleibt er gleich,
alle Punkte gehen in Verteidigung, obwohl das Ziel Schaden ist. Elemental Weakness kommt und geht. Quest-Zeilen haben
keinen Namen und kaputte Umbrüche. Kein Wort zu Attribut-Anforderungen; auf dem Telefon fehlten mit Stufe „Strong“ 67
Intelligence. Die Ursachen misst ein Agent am nachgebauten Beispiel (Bericht im Scratchpad); der Detailplan folgt aus
dem Bericht.
