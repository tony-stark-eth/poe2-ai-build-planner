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

## Folgepunkte

- Die Rechnung selbst lässt Schaden liegen: Der Weg „Stufe hin und zurück“ fand für Arc 138.841, `checkpoint` 108.551.
  Eine zweite Runde (Ausrüstung, Support Gems, Hilfs-Skills noch einmal, behalten wenn besser) gehört in die Engine;
  vorher Kosten messen.
- Testlauf mit gedrosseltem Tempo (wie auf dem Handy) für „New build“, Wechsel der Stufe und Leitfaden. Der Fehler „The
  engine did not answer setGearTier within 5000 ms“ wäre damit aufgefallen.
- Vor jeder Vorschau-APK wird der Ablauf des Auftraggebers (Build auf mittlerem Level, Stufe wechseln, Leitfaden) einmal
  durchgespielt und Kopf gegen Leitfaden gelesen.
