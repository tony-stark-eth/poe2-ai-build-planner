# Feste Regel „bestes Build für Klasse“

Stand: Detailplan vom 30. November 2026, nach der Messung (Abschnitte „Messung“ und „Was daraus folgt“ gelten vor „Verfahren“). Grundlage: `docs/plan/M6-bestes-build.md` (Abschnitt „Nach der
unabhängigen Durchsicht“) und `docs/plan/M5-starttag.md`.

## Ziel

Der Satz „Mach das beste Build für Klasse x ab Level y“ gibt bei jedem Lauf und auf jedem Gerät dasselbe Build. Die App
kann das ohne Modell (Knopf, auch auf dem Telefon); ein Assistent ruft dieselbe Regel als Werkzeug, erklärt das Ergebnis
und darf mit Begründung abweichen. Die Regel ist dokumentiert und nennt bei jedem Kandidaten, warum er vorn oder hinten
steht. Sie behauptet nicht, die Wahrheit zu kennen: Sie ist ein festes Verfahren über gemessene Zahlen.

## Was „ab Level y“ heißt

Der Spieler steht auf Level y. Das Build wird für ein festes Ziel-Level gemacht (90, Stufe „Typical“ der Ausrüstung); der
Leitfaden zeigt den Weg dorthin und markiert, wo der Spieler steht. Ein Build nur für Level y wäre nach zwei Abenden
überholt.

### Wo der Spieler steht (Detailplan vom 1. Dezember; gebaut mit Pull Request 117)

Bis zum 1. Dezember markierte kein Code das Level des Spielers; `best_build` und `get_guide` kannten es nicht. Regeln:

- Das Level des Spielers ist eine Angabe zur **Darstellung**, kein Eingang der Rechnung. Der Leitfaden eines Builds bleibt
  derselbe; ohne Angabe sind Text und PDF Byte für Byte wie vorher. Mit Angabe kommt nur dazu, was aus dem fertigen
  Leitfaden abzulesen ist. Kein Engine-Aufruf.
- Oben ein Block „Where you are": Level, in welchem Schritt der Spieler steht, und was er bis hier haben sollte: Zahl der
  Punkte, der letzte große Knoten der Reihenfolge bis zu diesem Level (und der nächste), Aufstiegspunkte, der Skill dieser
  Spanne mit seinen Support Gems, Begleit-Skills, die Quest-Belohnungen bis zu diesem Level. Ein Satz, was zu tun ist,
  wenn der eigene Charakter anders aussieht (Punkte neu setzen kostet Gold; erst ab dem nächsten Schritt folgen geht auch).
- Die Schritte davor heißen „(behind you)", der Schritt des Spielers „(you are here)". Nichts fällt weg.
- App: Feld „Your level" im Leitfaden-Dialog, je Build gemerkt; der Dialog springt zum Schritt, frühere Schritte sind
  eingeklappt. Vorgabe leer.
- Assistent: `get_guide` nimmt `playerLevel` und antwortet `youAreHere`; `best_build` nimmt `playerLevel` und merkt es am
  Build, damit der Satz „ab Level y" in einem Zug geht. Die Beschreibungen sagen dem Modell, das Level weiterzugeben.
- Level über dem des Builds: der letzte Schritt gilt. Level 1 oder leer: keine Markierung.

## Verfahren

1. **Rangliste** (gibt es): alle nutzbaren Skills am leeren Baum, Ziel-Level, Stufe „Typical“. Einmal je Spielversion,
   gespeichert. Zu messen: ob die Zeilen von der Klasse abhängen; wenn nicht, gilt eine Rangliste für alle Klassen.
2. **Kandidaten**: Zeilen mit Rolle Schaden oder Diener und einer Zahl über null. Zur Seite gestellt, mit Grund in
   Worten, wird ein Skill, der
   - etwas braucht (`needs` nicht leer: Leiche, verbrauchter Zustand, Ladungen, Zünder und so weiter),
   - eine Bedingung nur im Text nennt (feste Marken in PoB2s Beschreibung, zur Laufzeit gelesen; Liste nach Messung),
   - Gegner nur einzeln erreicht (`reach` leer und kein Diener): Als Hauptskill räumt er keine Gruppen.
   Vergleichszahl: bei Dienern die Zahl mit allen Dienern (`allMinions`), sonst die Schadenszahl.
   Zur Seite gestellte Skills bleiben in der Ausgabe sichtbar („auf dem Papier stärker, braucht X“).
3. **Vorauswahl je Klasse**: Die Rangliste am leeren Baum kennt die Klasse kaum. Die ersten M Kandidaten (Vorschlag 12)
   bekommen deshalb einen kurzen Baum für die Klasse (Optimise mit kleinem festem Budget). Zu messen: wie gut die kurze
   Füllung die Reihenfolge der vollen trifft, und was sie kostet.
4. **Endrunde**: Die ersten K (Vorschlag 3) werden für jede Aufstiegsklasse voll gebaut: `createBuild`, Optimise mit
   festem Budget, Anpassung (`fit`). Vergleichs-Builds werden nicht gespeichert.
5. **Wahl**: der höchste Schaden unter den Builds, deren EHP eine Untergrenze hält (Vorschlag: mindestens drei Viertel
   des höchsten EHP der Endrunde; nach Messung der Streuung festlegen). Bei Gleichstand entscheidet die Reihenfolge der
   Rangliste, dann der Name.
6. **Ausgabe**: das Build (in der Bibliothek, mit Namen aus Klasse und Skill), die Tabelle der Endrunde, die
   zur Seite gestellten Skills mit Grund, und die Angaben, mit denen das Ergebnis wiederholbar ist (PoB2-Commit,
   Regel-Kennung, App-Version, Budget). Danach wie bisher: Leitfaden.

## Wo es läuft

- Werkzeug `best_build` (`className`, `level`, wahlweise `gearTier`): startet den Lauf, wartet höchstens 45 Sekunden je
  Aufruf, nennt Fortschritt und den Führenden; das Ergebnis bleibt je Commit, Regel-Kennung, Klasse und Stufe gespeichert.
- Knopf „Best build for my class“ im Dialog „New build“: Klasse und Level, dann eine Fortschrittsanzeige mit Abbrechen.
  Jeder Schritt speichert, was fertig ist; ein abgebrochener Lauf setzt dort fort.
- Gesperrt, solange Optimise, der Leitfaden oder eine Rangliste läuft (wie die Rangliste heute).

## Kosten (Schätzung, wird gemessen)

Desktop: Rangliste 183 Sekunden einmal je Spielversion; Vorauswahl 12 kurze Füllungen; Endrunde 3 Skills mal 2 bis 3
Aufstiegsklassen mal etwa 40 Sekunden. Zusammen beim ersten Mal etwa acht bis zehn Minuten, auf dem Telefon das Zwei- bis
Dreifache. Das ist nur mit Fortschritt, Fortsetzen und gespeichertem Ergebnis vertretbar. Wenn die Messung zeigt, dass
die Vorauswahl mit weniger Kandidaten oder kleinerem Budget dieselbe Endrunde ergibt, wird gekürzt.

## Vor dem Bau messen

- Hängen die Zeilen der Rangliste von der Klasse ab (zwei Klassen, Level 90)?
- Die ersten 40 Zeilen mit `needs`, `reach` und den Sätzen der Beschreibung, die eine Bedingung nennen: Welche festen
  Marken trennen Skills mit Bedingung (Hexblast, Detonate Dead, Profane Ritual, Living Bomb) von den übrigen?
- Für zwei Klassen und zwölf Kandidaten: Zahl am leeren Baum, nach kurzer Füllung (300 Bewertungen), nach voller Füllung
  (2.000); Rangkorrelation kurz gegen voll; Sekunden.
- Für die ersten drei je Klasse: jede Aufstiegsklasse voll gebaut; Schaden und EHP; Streuung des EHP.
- Steht der Hauptskill, den die Ladder für die Klasse am häufigsten spielt (von Hand nachgesehen), unter den ersten fünf?

## Messung (30. November, Bericht im Arbeitsverzeichnis; Witch und Warrior, Level 90, Stufe „Typical“)

- Die Rangliste am leeren Baum hängt nicht von der Klasse ab: 4 von 162 Zeilen weichen ab, nur Schild-Skills. Die Klasse
  kommt erst über Baum und Aufstiegsklasse in die Zahl. Nach reinem Schaden bekäme ein Warrior Hexblast.
- `needs` trennt Leichen-, Ladungs- und Zustands-Skills sauber. Im Text trennen nur „can only“, „requires“ und
  „detonate“ (Hexblast); „consume“ und „if“ treffen freiwillige Boni und würden gute Skills aussortieren. Living Bomb hat
  eine Bedingung, aber keine Marke.
- Eine kurze Füllung (300 Bewertungen) ordnet zwölf Kandidaten fast wie die volle (Rangkorrelation 0,94 und 0,99); die
  ersten drei der vollen Füllung standen immer unter den ersten fünf der kurzen. Der leere Baum allein ist schlechter
  (0,84 und 0,88). Kosten je Kandidat: Build 7 Sekunden, kurze Füllung 2, Anpassung 9; volle Füllung 13.
- Die Aufstiegsklasse zählt so viel wie der Skill (Faktor 1,3 bis 1,9).
- EHP liegt fast überall zwischen 12.000 und 14.700. Einzelne Füllungen mit reinem Schadensziel opfern die Hälfte
  (Hexblast als Infernalist 6.176). Die Regel füllt deshalb wie der Knopf Optimise mit Untergrenze für die andere Seite.
- Diener-Skills haben in der Rangliste die Rolle „buff“ und die Art „je Diener“. Nur Raging Spirits und Raise Zombie
  haben eine Zahl für alle Diener; bei Skeletten hängt die Anzahl am Spirit, die Engine nennt sie nicht.
- Ein Lauf ließ sich nicht auf die Ziffer wiederholen (Warrior, Rapid Shot, Warbringer: 593.710 und 572.668). Die Messung
  lief noch mit der Suche nach der Uhr (der Teil für die Knotenwerte endet dort nach Zeit). Mit dem festen Budget muss
  derselbe Lauf zweimal dasselbe geben; das wird vor dem Bau geprüft.

## Was daraus folgt (Entscheidungen)

1. **Zur Klasse passend** ist ein Skill, wenn alle Attribute, die sein Gem am stärksten verlangt, Hauptattribute der
   Klasse sind (Gem: PoB2s Anforderungen; Klasse: die höchsten Grundattribute aus dem Baum-Export; beides zur Laufzeit).
   Ein Gem mit Stärke und Geschick gleichauf passt zum Mercenary, nicht zum Warrior. Dafür nennt `listSkills` künftig alle
   Attribute eines Gems statt nur des ersten. Skills anderer Attribute erscheinen als „passt nicht zur Klasse“.
2. **Zur Seite gestellt** wird, was `needs` nennt, was im Text „can only“, „requires“ oder „detonate“ trägt, und was eine
   kleine handgeschriebene Liste je Spielversion nennt (Skills, deren Zahl eine Bedingung voraussetzt, die die Daten nicht
   kennen; eigene Worte, ein Satz je Skill). Die Liste beginnt mit dem, was die Durchsicht der ersten Kandidaten zeigt.
3. **Diener**: Kandidat ist auch eine Zeile der Art „je Diener“ mit einer Zahl für alle Diener. Skelette ohne diese Zahl
   stehen als „nicht vergleichbar“ in der Ausgabe. Die Anzahl aus dem Spirit ist ein eigener Punkt nach der ersten Fassung.
4. **Vorauswahl**: zwölf Kandidaten, kurze Füllung (300 Bewertungen), ohne Anpassung, erste Aufstiegsklasse. Die ersten
   drei gehen in die Endrunde.
5. **Endrunde**: drei Skills mal alle Aufstiegsklassen, gefüllt wie der Knopf Optimise (festes Budget, ausgewogener
   Vorschlag), dann die Anpassung.
6. **Wahl**: höchster Schaden unter den Builds mit mindestens drei Vierteln des mittleren EHP (Median) der Endrunde.
   Bis Regelversion 4 galt das höchste EHP. Der erste echte Lauf (30. November) zeigte den Fehler: Beim Mercenary zog ein
   einzelner zäher Kandidat (11.500) die Grenze so hoch, dass Armour Piercing Rounds mit 474.412 Schaden und 7.122 EHP
   gegen Armour Breaker mit 80.324 verlor. Der Median lässt einen Ausreißer nach oben nicht die ganze Runde verdrängen
   und hält einen einzelnen zerbrechlichen Build weiter draußen. Seit Regelversion 5.
7. **Eine Rangliste für alle Klassen**: Der Schlüssel der Rangliste verliert die Klasse nicht (Schild-Skills weichen ab),
   aber die Regel nutzt eine vorhandene Rangliste einer anderen Klasse nicht. Das bleibt, wie es ist; gespart wird später.

Kosten damit am Desktop unter Node auf einer Engine: Vorauswahl 12 mal 9 Sekunden, Endrunde 9 bis 12 mal 30 Sekunden,
zusammen etwa sieben Minuten; im Browser mit drei Hilfs-Engines etwa ein Drittel. Dazu einmal die Rangliste.

## Was die Regel nicht kann (steht so in der App)

Die Zahl gilt für ein Ziel und setzt voraus, dass der Skill ohne Vorbereitung wirkt. Sie misst weder Räumtempo noch
Spielgefühl. Ein Skill mit einer Bedingung, die weder die Daten noch die Liste kennen, kann zu weit vorn stehen.

## Abgrenzung

- Ein Hauptskill, kein Wechsel zwischen Räum- und Boss-Skill. Hilfs-Skills wählt die Anpassung wie bisher.
- Kein Urteil über Spielgefühl. Die Regel sagt, was sie misst, und was sie nicht weiß.
- Ein hoher Ladder-Platz wird nicht versprochen.

## Stand (30. November, Pull Request 94)

Gebaut wie entschieden: `app/src/best/` (Regel, Lauf, Sitzung), `app/src/engine/best-wiring.ts`, Knopf und Ergebnisansicht
im Dialog „New build“, Werkzeug `best_build`, Faktendatei `app/src/rules/skill-facts/0.5.5.json`.

Ergebnis für die Witch (Level 90, Stufe „Typical“, Handy-Größe, echte Engine): Firestorm als Infernalist mit 638.826
Schaden und 13.893 EHP, vor Comet als Infernalist (510.687) und Firestorm als Lich (500.330). Vorauswahl: Ember Fusillade,
Firestorm, Essence Drain, Comet, Raging Spirits, Flame Wall, Fireball, Frostbolt, Contagion, Arc, Orb of Storms, Ball
Lightning. Zur Seite gestellt: 128 Skills (Hexblast, Detonate Dead, Profane Ritual, Living Bomb, Bone Cage als „braucht
Vorbereitung“). Zwei Läufe von Grund auf (der zweite abgebrochen und in drei Teilen fortgesetzt) gaben dieselben neun Zeilen.

Dauer am Desktop im Browser, beim ersten Mal etwa 18 Minuten: Rangliste etwa 5, Vorauswahl etwa 6, Endrunde etwa 7.
Erneut gefragt: unter einer Sekunde. Abbrechen und Fortsetzen geprüft.

Vergleich mit öffentlichen Guides (30. November, von Hand): Für Infernalist nennen die Listen vor allem Comet-Varianten,
Spark und Diener. Comet steht in unserer Endrunde auf Platz zwei; Firestorm nennt keine der gefundenen Listen. Das Ergebnis
ist damit vereinbar, aber nicht bestätigt. Die Regel misst ein Ziel und kein Räumtempo.

Abweichungen vom Plan:

- Diener in der Endrunde: Ein angepasster Build hat keine Zahl für alle Diener. Die Vergleichszahl ist die Zahl je Diener
  mal dem Verhältnis aus der Rangliste; sie ordnet nur, angezeigt wird die Zahl der Engine.
- Arbeits-Eintrag: Der Lauf nutzt einen Eintrag „Best build (working)“, der am Ende zum Sieger wird oder verschwindet.
- Zeilen ohne Schadenszahl und Bewegungs-Skills werden gezählt, nicht aufgelistet.
- Warcries erkennt die Regel auch am Gem-Tag (zwei Schreie haben den Skill-Typ nur an ihrem ausgelösten Angriff).
- Der lange Live-Test läuft nur auf Wunsch, nicht bei jedem Pull Request.

Folgepunkte:

- **Dauer.** 18 Minuten sind für einen Knopf lang, auf dem Telefon ungemessen. Wege: die Rangliste über Klassen teilen
  (4 von 162 Zeilen weichen ab); das Ergebnis je Klasse beim Festlegen der Daten einmal rechnen und zur Laufzeit laden
  (außerhalb des Repositorys, wie die PoB2-Daten), weil es auf jedem Gerät dasselbe ist.
- **Fehlgeschlagene Zeilen** bleiben im gespeicherten Ergebnis, bis sich Daten oder Regel ändern. Die Ansicht nennt sie; ein
  Knopf „noch einmal versuchen“ fehlt.
- **Zahl aller Diener** für angepasste Builds aus der Engine (zusammen mit der Anzahl aus dem Spirit).
- **Kopf und Regel** nennen verschiedene Zahlen, wenn ein Skill Schaden über Zeit hat (Kopf: nur Treffer). Die Ansicht sagt
  es in einem Satz; besser wäre eine Zahl überall.
- **Werkzeug** ist nur mit Attrappen getestet; die dritte Abnahme mit echtem Assistenten steht aus.
