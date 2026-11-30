# Ein Build, eine Rechnung

Stand: 29. November 2026. Auslöser: Bildschirmfotos des Auftraggebers vom Handy (Witch, Infernalist, Level 60, Raging
Spirits) und die zweite Abnahme mit einem echten Assistenten.

## Befund

1. Der Kopf zeigte „DPS per minion 753“, der letzte Schritt des Leitfadens für denselben Build „DPS: 2,335.7“; auch Mana,
   Energy Shield und Spirit wichen ab.
2. Der Assistent meldete für seinen Hexblast-Build drei Zahlen: 380.000 im Vorschlag von Optimise, 344.000 nach dem
   Übernehmen, 612.000 im Leitfaden.
3. Der Leitfaden schrieb „The build has 8 passive points more than the rules give at level 60“ und dasselbe für vier
   Aufstiegspunkte: Kopf und Suche rechnen auf jedem Level mit allen 24 Quest-Punkten und allen 8 Aufstiegspunkten.

## Messung (echte Engine im Browser, 29. November)

Der Leitfaden berechnet seinen letzten Schritt mit `checkpoint`: Ausrüstung, Support Gems und Hilfs-Skills werden auf dem
vollen Baum neu gewählt. Der Build auf dem Bildschirm behält dagegen, was zu früheren Zeitpunkten gewählt wurde (beim
Anlegen auf dem leeren Baum, nach „Apply“ nur die Support Gems und Hilfs-Skills, beim Wechsel der Stufe nur die
Ausrüstung). Sein Zustand hängt damit vom Weg ab:

| Arc, Sorceress, Level 100, typical | DPS |
|---|---|
| Bildschirm nach Optimise und Apply | 82.583 |
| Bildschirm nach Stufe „Strong“ und zurück | 138.841 |
| Letzter Schritt des Leitfadens | 108.551 |

Bei der Witch mit Raging Spirits: Bildschirm 2.639, Leitfaden 2.199 je Diener; andere Support Gems, andere Hilfs-Skills
(deshalb Spirit 100 gegen 60).

## Entscheidung

Der Auftraggeber verlangt deterministische und wiederholbare Ergebnisse. Der Zustand eines vom Planer gemachten Builds ist
deshalb **eine Funktion seiner Eingaben und sonst nichts**: Klasse, Aufstiegsklasse, Hauptskill, Level, Stufe der
Ausrüstung, Baum, ausgeschlossene Support Gems, Wahl der Hilfs-Skills. Die Funktion ist `checkpoint` der Engine mit genau der
Anfrage, die der Leitfaden für seinen letzten Schritt stellt. Bildschirm und Leitfaden nutzen denselben Baustein für die
Anfrage; sie stimmen damit überein, ohne dass jemand vergleicht.

## Bausteine

1. Ein Baustein für die Anfrage („dieser Build auf seinem Level mit diesem Baum“), den Leitfaden und Sitzung nutzen.
2. Pool: `fitCode(request)` auf der Haupt-Engine (wie die bisherigen Änderungen), dazu eine Variante auf einer
   Hilfs-Engine für Vorschläge.
3. Sitzung: `fit()` ersetzt die drei getrennten Änderungen. Stufe, Support Gems und Hilfs-Skills ändern heißt: Eingabe
   setzen, dann `fit()`. Ein Schritt im Verlauf, Anzeige „Choosing gear and gems…“.
4. Vorschläge von Optimise (und das Füllen bei „New build“) werden für gemachte Builds mit dem Fit geprüft. Der Vorschlag
   trägt den fertigen Build; „Apply“ und `apply_proposal` übernehmen Baum und Build, ohne neu zu rechnen. Was der Vorschlag
   zeigt, gilt danach. Importierte Builds mit eigener Ausrüstung bleiben beim bisherigen Weg.
5. Änderungen von Hand am Baum bleiben billig: kein Fit je Klick. Der Build gilt dann als „nicht angepasst“; die Leiste
   „Assumed gear“ zeigt eine Zeile mit dem Knopf „Choose again“. Der Leitfaden passt vorher an (als normale, rücknehmbare
   Änderung).
6. Punkte nach Level: Kopf, Suche und Werkzeuge nutzen `pointsAtLevel` (Regeln und Kampagnen-Fakten). Ein Build mit mehr
   Punkten behält sie über den bestehenden Weg für Zusatzpunkte.

## Abnahme (fester Live-Test mit der echten Engine)

Für einen Diener-Build auf Level 60 und einen Treffer-Build auf Level 100:

- Nach „New build“ mit Füllen sind alle Zahlen des Builds gleich denen des letzten Leitfaden-Schritts, ebenso Support Gems
  und Hilfs-Skills.
- Die Zahlen des Vorschlags sind die Zahlen nach „Apply“.
- Stufe auf „Strong“ und zurück ergibt die Zahlen von vorher.
- Nach einer Änderung von Hand erscheint „Choose again“; nach dem Leitfaden stimmen die Zahlen wieder.
- Auf Level 60 hat der Leitfaden keine Notiz „more than the rules give“.

## Stand (30. November, Pull Request 88)

Gebaut wie oben beschrieben. Der Live-Test `app/e2e/onebuild.spec.ts` hält die Gleichheiten fest (Diener-Build auf Level
60, Treffer-Build auf Level 100, ohne Toleranz). `app/e2e/phoneflow.spec.ts` spielt den Ablauf des Auftraggebers auf
Handy-Größe nur über die Oberfläche: neuer Build, Stufe hin und zurück, Leitfaden; Kopf und letzter Schritt stimmen in
allen zwölf Zeilen überein, keine Notiz „more than“, kein Fehlertext.

| Sekunden | normal | 2 Kerne | 1 Kern |
|---|---|---|---|
| neuer Build mit Füllen, bis alles steht | 72 | 76 | 89 |
| Stufe wechseln | 11 | 13 | 14 |
| Leitfaden | 41 | 43 | Frist gerissen |

Der Preis: Ein Wechsel der Stufe dauert 11 statt 2 Sekunden, weil Ausrüstung, Support Gems und Hilfs-Skills zusammen
gewählt werden. Die Anzeige sagt „Choosing gear and gems…“.

Zwei Befunde aus den gedrosselten Läufen, beide wären auf einem langsamen Handy als roter Fehlertext erschienen:

1. „The engine did not start within 60000 ms“ im Dialog „New build“ bei einem halben und bei einem Kern; „Try again“ half
   nicht, weil jeder Versuch von vorn beginnt. Die Frist für den Start ist jetzt 180 Sekunden.
2. „The engine did not answer checkpoint within 120000 ms“ im Leitfaden bei einem Kern: Der Leitfaden rechnet seine
   Stützpunkte auf allen Hilfs-Engines zugleich, und die Zahl der Engines richtet sich nach den Kernen des Rechners (24),
   nicht nach dem einen Kern des Tests. Ein echtes Handy hat so viele Kerne, wie die App Engines startet; der Befund
   zeigt aber, dass feste Fristen der falsche Ansatz sind. Eine Frist soll eine hängende Engine erkennen, keine langsame:
   Die Engine meldet Lebenszeichen, die Frist zählt ab dem letzten (Kästchen „Telefon“ in `task_plan.md`).

Die Wahl von Ausrüstung und Gems (`createBuild`, `checkpoint`) hat eine eigene Frist von 120 Sekunden statt der 30
Sekunden fürs Laden.

## Folgepunkte

- Die Rechnung selbst lässt Schaden liegen: Der Weg „Stufe hin und zurück“ fand für Arc 138.841, `checkpoint` 108.551.
  Eine zweite Runde (Ausrüstung, Support Gems, Hilfs-Skills noch einmal, behalten wenn besser) gehört in die Engine;
  vorher Kosten messen.
- Der Testlauf mit gedrosseltem Tempo ist gebaut (`E2E_ONLY=e2e/phoneflow.spec.ts E2E_CPUS=2 app/build.sh e2e`). Seit
  Pull Request 91 gelten Lebenszeichen statt fester Fristen: Die Engine meldet sich beim Rechnen, die App gibt erst nach
  30 Sekunden Stille auf; der Lauf mit einem Kern besteht (Leitfaden nach 78 Sekunden). Offen: eine Drosselung, die
  auch die Zahl der sichtbaren Kerne senkt.
- Die Felder `repicked` und `companionsRepicked` werden nicht mehr gesetzt; sie und ihre Markierungen in der Oberfläche
  können entfallen.
- Schaltet der Spieler Zweige eines Vorschlags um, kommen dessen Zahlen aus der schnellen Rechnung; nur ein unveränderter
  Vorschlag zeigt genau, was „Apply“ ergibt.
- Vor jeder Vorschau-APK wird der Ablauf des Auftraggebers (Build auf mittlerem Level, Stufe wechseln, Leitfaden) einmal
  durchgespielt und Kopf gegen Leitfaden gelesen.
