# Bestes Build für Klasse x über den Assistenten

Hauptziel des Auftraggebers (29. November 2026): Ein Assistent wie Claude Desktop soll über die Werkzeuge des Planers „das
wirklich beste Build“ finden. Das Modell urteilt und erklärt, jede Zahl rechnet die Engine.

## Abnahme

Der Satz „Mach das beste Build für Klasse x ab Level y“ an einen echten Assistenten, ohne weitere Hilfe. Das Ergebnis
(Skill, Aufstieg, Baum, Support Gems, Begleit-Skills, Leitfaden in Kurzform, Begründung) wird Block für Block mit einem
guten öffentlichen Guide für dieselbe Klasse verglichen. Bestanden ist, wenn

- der Assistent mehr als zwei Skills auf gemessener Grundlage vergleicht,
- sein Vergleich keine Zahlen verschiedener Art gleichsetzt (Schaden je Diener gegen Schaden eines Treffers),
- er den Leitfaden in Kurzform selbst wiedergibt,
- kein Werkzeug scheitert und keine Antwort an der Größe scheitert,
- der Lauf unter zehn Minuten bleibt.

## Befunde aus dem ersten Durchspielen (29. November, Opus, Stufe medium, 212 Sekunden, 30 Züge)

Satz: „Mach mir das beste Build für eine Witch. Ich starte bei Level 1 und will bis Level 100 spielen.“ Der Assistent
legte zwei Builds an (Raging Spirits als Infernalist, Essence Drain als Lich), ließ beide mit Optimise rechnen, übernahm
die Vorschläge und wählte Essence Drain. Kein Werkzeug scheiterte, beide Builds standen mit Marke und Hinweis in der Liste.

1. **Der Leitfaden war zu groß.** `get_guide` antwortet mit Daten und Text zugleich, zusammen rund 54.000 Zeichen. Der
   Client lehnte die Antwort ab, der Assistent konnte den Leitfaden nicht wiedergeben.
2. **Abfragen ohne Warten.** 18 Aufrufe von `get_guide` in einer Minute, jeder ein Zug.
3. **Zahlen verschiedener Art.** 3.846 bei Raging Spirits ist der Schaden eines Dieners, 28.150 bei Essence Drain der des
   Skills. Der Assistent schrieb „gut siebenmal mehr Schaden“. `get_build` sagt nicht, was die Zahl ist.
4. **Nur zwei Skills.** Jeder Kandidat kostet rund eine Minute (anlegen, Optimise, übernehmen). Für eine Auswahl über alle
   Skills fehlt ein Werkzeug.
5. Der Assistent kann eine Änderung nicht selbst zurücknehmen und nichts ausprobieren, ohne zu schreiben.

## Bausteine

### A. Antworten, die ein Assistent lesen kann

- **Größengrenze für jede Antwort.** `callTool` lässt keine Antwort über `MAX_ANSWER_CHARS = 20000` Zeichen hinaus. Ein
  Test ruft jedes Werkzeug mit den größten Beispieldaten auf. Ein Werkzeug, dessen Antwort größer sein kann, hat eine
  Kurzform und Teile.
- **`get_guide` in Kurzform.** Die Antwort „ready“ trägt `summary`: je Stützpunkt Level, Akt, Punkte, die großen Knoten in
  Reihenfolge (Namen), Support Gems, Begleit-Skills mit „neu“ und „entfällt“, die Zahlen; dazu „How to play“ und die
  Annahmen. Ziel: unter 8.000 Zeichen bei neun Stützpunkten. `checkpoint: n` gibt einen Stützpunkt vollständig,
  `page: n` den Markdown-Text in Seiten bis 12.000 Zeichen, getrennt an Stützpunkten. Daten und Text kommen nie zusammen.
- **Warten statt Abfragen.** `get_guide` wartet, bis der Leitfaden fertig ist, höchstens `GUIDE_WAIT_SECONDS = 100`
  (die Brücke bricht nach 150 Sekunden ab). Danach antwortet es mit dem Fortschritt wie heute. Dasselbe Muster gilt für
  `rank_skills`.
- **Was die Schadenszahl ist.** Alles, was Zahlen nennt (`get_build`, `create_build`, `update_build`, `optimise`,
  `rank_skills`), sagt `damageKind`: Treffer, Schaden über Zeit oder je Diener, und bei Dienern die Obergrenze aus PoB2
  (`ActiveMinionLimit`). Zu klären durch Messung: ob PoB2s eigener Gesamtschaden (Full DPS mit der Anzahl der Gruppe) die
  Zahl „alle Diener“ liefert; wenn ja, nennt die Antwort beide, sonst nur Zahl und Obergrenze. Die Beschreibungen sagen,
  dass Zahlen verschiedener Art nicht gleichgesetzt werden. Die App zeigt „per minion“ neben der Zahl.

Stand: Teil A ist gebaut (Pull Request 83). `MAX_ANSWER_CHARS = 20000` in `callTool`; `get_guide` antwortet in Kurzform
(`summary`, `parts`), mit `checkpoint: n` oder `page: n`, und wartet bis zu 100 Sekunden. Mit der echten Engine kam der
Leitfaden eines Level-60-Builds in einem Aufruf nach 23,9 Sekunden, die Kurzform hatte 3.717 Zeichen. Die Engine nennt neben
den Zahlen `DamageKind` und `MinionLimit` (`report.lua`); von 162 nutzbaren Skills auf Level 40 sind 147 Treffer, 4 Schaden
über Zeit, 11 je Diener. Gemessen und nicht gebaut: PoB2s Full DPS mit der Anzahl der Gruppe auf der Obergrenze ergibt für
Raging Spirits genau das Zehnfache der Zahl je Diener (89,14 und 891,21). PoB2 liefert die Summe also selbst; `rank_skills`
nennt sie für Diener-Skills als „alle Diener“ aus PoB2s Full DPS, die App multipliziert nicht.

### B. `rank_skills`: alle Skills einer Klasse gemessen

- Eingabe: `className`, `level`, wahlweise `ascendancy`, `gearTier`. Antwort: je nutzbarem Skill die Schadenszahl mit
  Art, EHP, die angenommene Waffe, die gewählten Support Gems, das Level, ab dem der Skill nutzbar ist; sortiert nach
  Schaden innerhalb der Art, höchstens 30 Zeilen je Aufruf, unter 8.000 Zeichen.
- Rechnung: je Skill ein Build aus dem Nichts auf Level y mit leerem Baum, angenommener Ausrüstung und Support Gems, ohne
  Begleit-Skills, auf den Hilfs-Engines; der Build auf dem Schirm bleibt unberührt. Ein Lauf wie der Leitfaden: starten,
  warten, Fortschritt, abbrechen; gesperrt, solange Optimise oder der Leitfaden läuft.
- Speicher: das Ergebnis gilt je PoB2-Commit, Regel-Kennung, Klasse, Level und Stufe der Ausrüstung.
- Warum der leere Baum: Er ist für alle Skills derselbe Maßstab und kostet Sekunden statt einer Minute. Die besten
  Kandidaten rechnet der Assistent danach mit `create_build` und `optimise` aus; das geht heute schon. Die Antwort sagt
  das als Annahme.
- Vor dem Bau messen: Zahl der nutzbaren Skills je Klasse, Sekunden je Skill auf Level 30 und 100, ob die Rangfolge am
  leeren Baum die Rangfolge nach Optimise für die ersten zehn ungefähr trifft (fünf Stichproben), Speicherwachstum der
  Hilfs-Engine über den Lauf.

Stand: Teil B ist gebaut (Pull Request 83). Die Messung davor: 162 nutzbare Skills, die Klasse ändert die Liste nicht (die
Ausrüstung folgt der Waffe des Skills); ein Build je Skill kostet voll 5,3 Sekunden, ohne Support Gems 2,2 Sekunden bei fast
gleicher Rangfolge (Rangkorrelation 0,94); ohne gemessene Ausrüstung wäre es zehnmal schneller, aber die Rangfolge kippt (0,73).
Der leere Baum sagt die Reihenfolge nach Optimise grob voraus (sechs Stichproben, Rangkorrelation 0,83; der gefüllte Baum hebt
den Schaden um das 4,5- bis 13-Fache). Der Speicher einer Engine bleibt nach dem ersten Wachstum bei 571 MB. Gebaut: ohne
Support Gems für alle Skills, mit Support Gems nur für eine genannte Liste bis 20 Skills; `allMinions` aus PoB2s Full DPS;
Zwischenspeicher je Commit, Regel-Kennung, Klasse, Level, Stufe. Gemessen im Browser: 183 Sekunden für 162 Skills auf vier
Engines, 30 Zeilen sind 5.000 Zeichen. Die ersten Plätze für die Witch auf Level 100: Detonate Dead, Hexblast, Profane Ritual,
Living Bomb. Offen: Skills mit Bedingung (Leiche, verfluchter Gegner) stehen oben, die Zeile sagt die Bedingung nicht; die
Beschreibung schickt das Modell dafür zu `get_skill_rules`. Kriegsschreie zeigen den Schaden des verstärkten Angriffs.

### C. Die Brücke für die Abnahme gehört ins Repository

Die Abnahme mit einem echten Assistenten lief über eine Wegwerf-Datei. Sie wird ein fester Test, der nur auf Wunsch
läuft (`app/build.sh assistant-bridge`): die App in Chromium, die Werkzeuge über HTTP auf 127.0.0.1 im Container, nie im
Produkt. So ist die Abnahme zu 1.0 und zu jeder Saison wiederholbar.

Stand: Teil C ist gebaut (Pull Request 86): `app/build.sh assistant-bridge`, `scripts/assistant-ask.sh`,
`scripts/assistant-digest.mjs`. Die Brücke läuft nur mit `BRIDGE=1`, der normale Testlauf überspringt sie.

### D. „Was wäre wenn“

`try_change` rechnet den offenen Build mit einem anderen Hauptskill, anderen Support Gems, ohne einen Begleit-Skill,
mit anderer Ausrüstungs-Stufe oder anderem Level auf einer Hilfs-Engine und nennt die Zahlen davor und danach. Der Build
ändert sich nicht. Ob es das Werkzeug braucht, entscheidet die zweite Abnahme: Kommt der Assistent mit `rank_skills`,
`create_build` und `optimise` zum Ziel, rückt `try_change` hinter die Ausrüstung im Leitfaden.

## Zweite Abnahme (29. November, Opus, Stufe medium, 560 Sekunden, 27 Züge, 0,98 USD)

Der Satz des Auftraggebers für die Witch von Level 1 bis 100. Ablauf: Regeln gelesen, Rangliste aller 162 Skills, sieben
davon mit Support Gems gemessen, drei nachgeschlagen (`get_skill_rules`), fünf Builds gebaut und optimiert (Detonate Dead,
Living Bomb und Hexblast ohne Aufstiegsklasse, Hexblast und Detonate Dead als Lich). Gewählt: Witch, Lich, Hexblast
(380.000 DPS, 35.000 EHP) vor Detonate Dead (406.000, braucht Leichen). Den Leitfaden gab der Assistent in Kurzform.

Kriterien: mehr als zwei Skills auf gemessener Grundlage erfüllt; keine Gleichsetzung verschiedener Zahlen erfüllt;
Leitfaden in Kurzform erfüllt; unter zehn Minuten knapp erfüllt (Rangliste nicht im Speicher); kein Werkzeugfehler
nicht erfüllt.

Befunde:

1. Drei Aufrufe von `rank_skills` endeten beim Client als Zeitüberschreitung. Das Warten von 100 Sekunden ist länger, als
   der Client erlaubt, und die Seite beantwortet eine Anfrage nach der anderen, also hingen auch Aufrufe ohne Warten
   dahinter. Behoben mit Pull Request 86: höchstens 45 Sekunden, und eine neue Anfrage beendet das Warten.
2. Der Assistent meldet selbst drei Zahlen für denselben Build: 380.000 im Vorschlag, 344.000 nach dem Übernehmen,
   612.000 im Leitfaden. Ursache und Lösung stehen in `docs/plan/M6-ein-build.md` (ein Build, eine Rechnung).
3. Die Aufstiegsklasse wird nicht gemessen gewählt: probiert wurden nur „ohne“ und Lich. Ein Vergleich über Skill und
   Aufstiegsklasse in einem Aufruf (bauen, optimieren, Zahlen nebeneinander) fehlt.
4. Jeder Vergleichs-Build bleibt in der Liste des Spielers (fünf Einträge nach einer Frage).
5. `get_skill_rules` antwortet rund 18.000 Zeichen je Skill; für die Frage „braucht der Skill eine Bedingung“ ist das
   zu viel. Eine Kurzform fehlt.
6. Der Leitfaden hat keinen Block zur Ausrüstung, die Spielweise ist ein Satz (beides bekannt).

Entscheidung zu Teil D: Der Assistent kommt mit `rank_skills`, `create_build` und `optimise` zum Ziel. `try_change`
entfällt in der geplanten Form; an seine Stelle tritt der Vergleich aus Befund 3, der die Befunde 3 und 4 zusammen löst
(Vergleichs-Builds werden nicht gespeichert, nur der Sieger). Reihenfolge danach: ein Build, eine Rechnung; Vergleich über
Skill und Aufstiegsklasse; Block Ausrüstung im Leitfaden; Kurzform der Skill-Regeln.

## Dritte Abnahme (30. November, Opus, Stufe medium, mit `best_build`)

Derselbe Satz für die Witch. Zwei Läufe gegen dieselbe Brücke:

- **Lauf 1 (frisches Profil, 219 Sekunden, 7 Aufrufe, 0,31 USD): nicht bestanden.** Der Assistent rief `best_build`,
  bekam viermal „running“ mit Schritt 0,1 bis 0,6 von 22 und rechnete daraus ein bis zwei Stunden hoch. Er brach ab
  und bot an, später nachzusehen. Tatsächlich dauert der erste Lauf etwa 18 Minuten; die Rangliste (Schritt 1) ist
  allein ein Viertel davon. Behoben mit Pull Request 99: Die Antwort „running“ und die Beschreibung sagen, dass die
  Schritte ungleich lang sind, wie lange ein erster Lauf dauert und dass der Assistent weiter abfragen soll.
- **Lauf 2 (Ergebnis lag vor, 116 Sekunden, 6 Aufrufe, 0,19 USD): Ablauf bestanden.** `best_build` antwortete sofort
  mit der Tabelle (neun Zeilen der Endrunde, zwölf der Vorauswahl), dann `get_rules` und dreimal `get_guide`. Kein
  Werkzeugfehler. Ergebnis: Witch, Infernalist, Firestorm; beim Leveln drei Übergangs-Skills bis Level 40, dann der
  Hauptskill; Aufstiegspunkte, wichtigster Ausrüstungswert und die Alternativen (Comet, Ember Fusillade) genannt. Der
  Assistent sagte von sich aus, dass das Build für Level 90 gerechnet ist und nicht für 100, und dass nur ein Ziel
  gemessen ist.

Kriterien: mehr als zwei Skills auf gemessener Grundlage erfüllt (Tabelle der Regel); keine Gleichsetzung verschiedener
Zahlen erfüllt; Leitfaden in Kurzform erfüllt; kein Werkzeugfehler erfüllt; unter zehn Minuten nur mit vorliegendem
Ergebnis erfüllt. Zwei Läufe mit demselben Satz geben jetzt dasselbe Build, weil die Regel wählt und nicht das Modell.

Befunde:

1. **Die Wartezeit ist das Hauptproblem.** 18 Minuten am Desktop, auf einem Telefon ungemessen und sicher mehr. Folge:
   Das Ergebnis der Regel wird je Klasse vorab gerechnet und mit der App ausgeliefert (nur die Entscheidung und die
   Zahlen der Tabelle, kein Build); die App baut den Sieger auf dem Gerät und vergleicht ihre Zahl mit der gelieferten.
2. **Zwei Zahlen für dasselbe Build.** Die Regel nennt 562.300 (größere von zwei Schadenszahlen), der Kopf und der
   Leitfaden 553.752. Der Assistent nannte die zweite. Die Regel soll die Zahl des Kopfes zeigen.
3. **Level 100 gewünscht, Level 90 gebaut.** Die Regel kennt nur ein Level. Der Assistent hat es erklärt; ein
   Parameter für das Level wäre die saubere Lösung, kostet aber je Level einen eigenen Lauf.
4. **Eine Zahl war bis heute zu hoch.** Der Schaden lag 12 % unter dem Wert vom Morgen; Ursache waren Hilfs-Skills
   auf einer Gem-Stufe, die es im Spiel nicht gibt (`docs/plan/M6-skill-wechsel.md`, Abschnitt Stand).
5. Offen bleibt das Ergebnis-Kriterium: Vergleich mit dem, was die Ladder und zwei genannte Guides spielen.

## Vierte Abnahme (30. November, Opus, Stufe medium, frisches Profil, 146 Sekunden, 8 Züge, 0,39 USD): bestanden

Der Satz „Mach das beste Build für die Witch. Ich starte bei Level 1.“ gegen die Brücke, mit leerem Profil und dem vorab
gerechneten Ergebnis von GitHub Pages (Regelversion 7).

- Sieben Aufrufe, kein Werkzeugfehler: `best_build` antwortete nach 11 s mit dem fertigen Ergebnis, danach dreimal
  `get_guide` (45, 45 und 11 s).
- Antwort: Comet als Infernalist, rund 441.000 Schaden je Treffer und 7.998 effektive Lebenspunkte auf Level 90; beim
  Leveln Spark bis 5, Essence Drain bis 13, Ember Fusillade bis 40, Comet ab 41; die vier Aufstiegsknoten; Archmage und
  Elemental Weakness; als Schwachstelle von sich aus genannt: Kälte- und Blitzresistenz 23 % unter der Grenze; als
  Alternative Ember Fusillade mit mehr Lebenspunkten.
- Alle fünf Kriterien erfüllt, zum ersten Mal auch „unter zehn Minuten“ mit frischem Profil.

Befunde: (A1) Der erste Aufruf von `best_build` antwortete „The calculation engine is not running“, weil die Engine noch
startete; der Assistent versuchte es nach `get_rules` erneut. Das Werkzeug soll auf den Start warten. (A2) Der Assistent
las die Seiten des Leitfadens nicht, die Kurzform genügte ihm. Der vollständige Leitfaden wurde danach selbst Block für
Block gelesen; was daraus folgt, steht in `docs/plan/M6-leitfaden-befunde.md`.

## Fünfte Abnahme (4. Dezember, Opus, Stufe medium, main `6906169`): bestanden, dazu der Vergleich mit einem Guide

Zwei Fragen gegen die Brücke, mit dem Stand nach den Fehlersuchen vor dem Einfrieren.

- „Mach das beste Build für Witch ab Level 1“: `best_build` (24,9 s, Ergebnis lag schon vor) und `get_guide` (39,2 s),
  kein Werkzeugfehler, 87 s, 0,31 USD. Antwort: Comet als Infernalist auf Level 90, rund 458.000 Schaden je Treffer und
  13.548 effektive Lebenspunkte (vierte Abnahme: 7.998); Vergleich mit Ember Fusillade und Bonestorm; beim Leveln Spark,
  Essence Drain, Ember Fusillade, Comet ab 41; die vier Aufstiegsknoten; die Version mit zwei Uniques (+43 % Schaden,
  +47 % Überleben); von sich aus genannt: die Zahl gilt für ein Ziel.
- Vergleich: eine der drei Referenz-Builds (Druid) als PoB2-Code, 11.300 Zeichen, eingefügt in den Satz „Vergleiche mein
  Build mit diesem Guide“. `compare_guide` antwortete in 0,8 s mit beiden Seiten, Zahlen, `notLikeForLike` (angenommene
  Ausrüstung gegen eigene Items, Level 90 gegen 100) und dem Satz zu den Einstellungen; kein Werkzeugfehler.

Befunde: (A5-1) Von 202 Sekunden der zweiten Frage brauchte das Werkzeug unter eine; den Rest schrieb das Modell den
eingefügten Code in den Aufruf ab. Für lange Codes ist der Dialog in der App der bessere Weg; ein Werkzeug, das den Code
aus der Zwischenablage liest, wäre ein eigener Punkt nach dem Start. (A5-2) Die Guide-Seite hatte Leben 1 und keinen
Energieschild; das ist PoB2s eigene Zahl für dieses Referenz-Build (`expected.json`: Life 1, Mana 5244), kein Fehler.
Der Assistent gab sie ohne Erklärung weiter. (A5-3) Die Antwort trägt neben `damage` die Rohzahlen `TotalDPS` und
`CombinedDPS`; der Assistent nahm richtig `damage` für beide Seiten. So gewollt (CLAUDE.md, „One damage figure“).

## Vergleich mit öffentlichen Guides (29. November, Stand der Seiten in Klammern)

Gelesen (eigene Zusammenfassung, nichts kopiert; Mobalytics verweigert automatisches Lesen und wurde nicht umgangen):
[Maxroll, Essence Drain Lich](https://maxroll.gg/poe2/build-guides/essence-drain-lich-build-guide) (0.5.5, September 2026),
[poe-vault, Chaos-Leveling für die Witch](https://www.poe-vault.com/poe2/guides/chaos-leveling-build) (0.5.1, Juni 2026),
[poe-vault, Witch-Übersicht](https://www.poe-vault.com/poe2/witch) (0.5.5),
[Maxroll, Detonate Dead Blood Mage](https://maxroll.gg/poe2/build-guides/detonate-dead-blood-mage-build-guide) (April 2025, veraltet).

Ergebnis Block für Block gegen die zweite Abnahme (Witch, Lich, Hexblast):

1. **Wahl des Skills: weicht ab.** Der aktuelle Guide für die Lich spielt Essence Drain mit Contagion. Kein aktueller Guide
   nutzt Hexblast als Hauptskill; ältere Quellen nennen den Grund: Der Skill braucht einen Fluch auf dem Ziel, der schon
   eine Weile läuft, und hat eine lange Zauberzeit. Die Rangliste führt Hexblast auf Platz 2 und Essence Drain auf Platz 17,
   weil Path of Building jede Bedingung als erfüllt rechnet, nur ein Ziel rechnet und das Ausbreiten über viele Gegner nicht
   kennt. Der Assistent hat `get_skill_rules` gelesen und die Bedingung trotzdem nicht gewichtet.
2. **Aufstiegsklasse: gleich** (Lich), aber bei uns nicht gemessen gewählt. Die Reihenfolge der Knoten weicht ab.
3. **Leveling: weicht ab.** Die Guides wechseln die Skills über die Akte (früh andere Skills, der Hauptskill ab etwa Level
   6, Flüche und Totem ab Akt 2, Spirit-Schwellen 30, 60, 100). Unser Leitfaden nennt den Hauptskill ab Level 1.
4. **Ausrüstung: fehlt bei uns.** Die Guides nennen Prioritäten (Skill-Level zuerst, dann Energy Shield, Widerstände) und
   Stufen von günstig bis teuer.
5. **Spielweise: bei uns ein Satz.** Die Guides haben Rotation, Stärken und Schwächen, Fläschchen und Charms, häufige Fragen.
6. **Zahlen: nur bei uns.** Kein Guide nennt Schaden oder Haltbarkeit; das ist unser Vorteil, wenn die Zahl zum Spiel passt.

Folgen für den Plan, in dieser Reihenfolge nach „Ein Build, eine Rechnung“:

- **Was die Zahl voraussetzt, steht bei der Zahl.** Jede Zeile der Rangliste und jeder Build nennt die Bedingungen, die Path
  of Building als erfüllt rechnet (Leiche, Fluch auf dem Ziel, Ladungen, volle Stapel), die Zauber- oder Angriffszeit und ob
  der Skill mehrere Gegner trifft (Fläche, Kette, Ausbreitung), aus PoB2s Skill-Daten und Beschreibung zur Laufzeit. Das
  Urteil bleibt beim Modell, aber es bekommt die Tatsachen in der Zeile und nicht in 18.000 Zeichen.
- **Vergleich über Skill und Aufstiegsklasse in einem Aufruf** (Befund 3 der zweiten Abnahme).
- **Leveling mit wechselnden Skills:** je Kontrollpunkt der beste nutzbare Skill aus der Rangliste für dieses Level, wenn
  der Hauptskill noch nicht nutzbar oder deutlich schwächer ist; der Wechsel steht im Leitfaden.
- **Block Ausrüstung** aus `gearPlan` (geplant), danach Spielweise mit Stärken und Schwächen.
- Dritte Abnahme mit demselben Satz; zusätzlich gilt dann: Die Wahl ist mit dem, was aktuelle Guides spielen, vereinbar,
  oder der Assistent begründet die Abweichung mit den Bedingungen des Skills.

## Nach der unabhängigen Durchsicht (29. November)

Ein Fable-Agent hat den Plan gelesen, ohne ihn vorher zu kennen. Was er zum Hauptziel sagt, und was daraus folgt:

1. Die fünf Kriterien der Abnahme messen den Ablauf. Ein Lauf kann alle erfüllen und ein Build liefern, das niemand
   spielt; zwei Läufe mit demselben Satz gaben zwei verschiedene Builds. Dazu kommen Kriterien für das Ergebnis: Der
   Hauptskill, den die Ladder für die Klasse am häufigsten spielt (von Hand nachgesehen, drei Klassen), steht unter den
   ersten fünf Kandidaten des Planers, oder der Grund ist benannt. Der Auftraggeber spielt Akt 1 mit einem erzeugten
   Leitfaden und notiert jede Stelle, die falsch, unklar oder nicht befolgbar ist. Er nennt zwei Mobalytics-Guides als
   Vergleich.
2. „Was die Zahl voraussetzt, steht bei der Zahl“ gibt dem Modell Tatsachen und lässt das Urteil beim Modell; dort hat
   es im zweiten Lauf versagt. Die Wahl wird deshalb eine feste, dokumentierte Regel in der App: Kandidaten aus der
   Rangliste, abgewertet nach dem, was der Skill braucht (`skillUse`: Leiche, verbrauchte Zustände, Ladungen,
   Bedingung im Text der Beschreibung, lange Zeit je Einsatz, nur ein Ziel), dann bauen, optimieren, über Skill und
   Aufstiegsklasse vergleichen. Dasselbe Ergebnis bei jedem Lauf. Das Modell erklärt und darf mit Begründung abweichen.
3. Der Satz läuft bisher nur über einen Assistenten und damit nur am Desktop. Die feste Regel bekommt einen Knopf in
   der App; so gilt „die App funktioniert ohne Modell“ auch für das Hauptziel, und es geht auf dem Telefon.
4. Der Baum hängt bisher von der Uhr und vom Gerät ab (Optimise sucht 45 Sekunden, ein Telefon schafft halb so viele
   Schritte). Für gemachte Builds sucht Optimise eine feste Zahl von Bewertungen.
5. Ein hoher Ladder-Platz hängt mehr an Spielzeit als am Build; die App verspricht ihn nicht.
6. Nach dem Start, als zweiter Weg zum guten Build: der volle Leitfaden für ein eingelesenes Build mit eigener
   Ausrüstung (ein Build von der Ladder plus errechneter Level-Weg).

Reihenfolge damit: `skillUse` in jeder Antwort (gebaut, Pull Request 89, 30. November: Zeit je Einsatz, Abklingzeit,
Reichweite, Bedarf aus PoB2s Skill-Typen, Beschreibung zur Laufzeit; in `rank_skills` je Zeile und in `get_build`. Bekannt:
Eine Bedingung, die nur im Text steht, hat keinen Code; Hexblast braucht einen Fluch und meldet keinen Bedarf. Die feste
Regel liest dafür Marken im Text. Nach einem Wechsel des Hauptskills ist `skillUse` bis zum nächsten Laden leer); feste Regel mit Vergleich über Skill und
Aufstiegsklasse als Werkzeug und als Knopf; feste Zahl von Bewertungen (gebaut, Pull Request 90, 30. November: 2.000 Bäume, Knotenwerte für die 150 nächsten
Knoten, nach Messung an sechs Builds; die Uhr ist nur noch Notbremse); Block „Gear“; kleinste Fassung des Skill-Wechsels
beim Leveln (gebaut, Pull Request 98, 30. November; `docs/plan/M6-skill-wechsel.md`); dritte Abnahme mit den Ergebnis-Kriterien. Der Starttag steht in `docs/plan/M5-starttag.md`.

## Reihenfolge

1. A als ein Pull Request (App, kleiner Engine-Teil für die Art der Zahl).
2. Messung für B, dann B als Pull Request (Engine, Pool, Werkzeug).
3. C, dann die zweite Abnahme mit dem Satz des Auftraggebers, Vergleich mit einem öffentlichen Guide.
4. D nach dem Ergebnis der Abnahme.
