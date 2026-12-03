# Wo die Guides besser sind – was wir dagegen tun können (3. Dezember 2026)

Ergänzt `vergleich-guides-0.5.5.md`. Grundidee für alle vier Lücken: Die App liefert Fakten und Zahlen über MCP. Claude Desktop liest auf Wunsch des Spielers öffentliche Quellen und erklärt. Die App kopiert keine fremden Texte und scrapt keine Guide-Seiten.

## 1. Erfahrung: Boss-Tipps, Laufwege, Crafting

**Lage**
- Das Wiki steht unter CC BY-NC-SA 3.0. Erlaubt sind nicht-kommerzielle Nutzung mit Nennung und gleicher Lizenz. Bilder des Spiels sind ausgenommen. Quelle: https://www.poe2wiki.net/wiki/Path_of_Exile_2_Wiki:General_disclaimer
- Wir haben schon Quest-Zeilen mit Gebiet und Geber sowie Links zu Craft of Exile.

**Vorschlag für Claude Desktop**
- MCP-Werkzeug `step_context`: Gebiet, Boss und Quest des aktuellen Schritts, dazu der Wiki-Link. Claude liest die Wiki-Seite auf Wunsch und fasst sie für *diesen* Build zusammen. Beispiel: „Dein Build hat 40 % Kälte-Resistenz, der Boss macht Kälte-Schaden.“ Das kann kein fester Guide.
- Die Resistenzen und Werte je Schritt kommen schon heute von PoB2. Der Mehrwert liegt in der Verbindung mit dem Boss.
- Laufwege: nur verlinken, nicht nachbauen.

**Aufwand**: klein bis mittel. Das Risiko ist gering, weil wir nur verlinken.

## 2. Vertrauen

**Lage**
- poe.ninja zeigt, was die Ladder spielt. Laut den eigenen Docs ist die API für die Website da und nicht als Produkt. Desktop-Apps sollen über ein eigenes Backend gehen und Cache-Header beachten. Den vollen Text konnte ich nicht lesen, die Seite blockt automatische Abrufe. Quelle: https://poe.ninja/docs/api
- Die Abnahme „Hauptskill der Ladder unter den ersten fünf Kandidaten“ steht schon im Plan.

**Vorschlag**
- **Begründung statt Behauptung**: Claude erklärt jede Wahl mit unseren Zahlen. Beispiele: „Dieser Knoten bringt +4,2 % Schaden, der nächstbeste +3,1 %“ und „ohne diesen Support Gem −18 %“. Die Daten dafür haben wir schon (`nodePower`, die Bewertung der Kandidaten).
- **Abgleich mit der Ladder**, erst nach Klärung mit poe.ninja: Ein Lauf in GitHub Actions holt einmal am Tag zusammengefasste Daten und legt sie auf Pages. Das wäre das „eigene Backend“, das die Docs verlangen. Dann zeigt die App zum Beispiel: „Unser Vorschlag ist der Skill, den 31 % der Ladder-Infernalists spielen.“ Vorher bei poe.ninja nachfragen.
- **Vergleich mit einem Guide**: Der Spieler fügt den PoB-Code eines Guides ein, und die Engine rechnet beide Builds nebeneinander. Das ist legal, weil der Spieler die Daten selbst bringt, und es baut Vertrauen auf.

**Aufwand**: Begründung klein, Vergleich mittel, Ladder mittel und abhängig von poe.ninja.

## 3. Ausrüstung: echte Uniques und Preise

**Lage**
- PoB2 kennt die Uniques mit ihren Werten. Wir laden PoB2 zur Laufzeit, also ist das ohne Spieldaten im Repository machbar.
- Die offizielle OAuth-API von GGG hat keinen Zugang zur Handelssuche. Die Handelsseite geht nur über den Sitzungs-Cookie, und den nutzen wir nicht. Quellen: https://www.pathofexile.com/developer/docs und https://github.com/coreydeli/path-of-upgrading/issues/330
- Preise gibt es bei poe.ninja, mit derselben Einschränkung wie oben.

**Vorschlag**
- **Uniques durchrechnen**: Die Engine setzt jeden passenden Unique aus PoB2 in den Slot und misst ihn. Claude sagt dann zum Beispiel: „Dieser Unique bringt +22 % Schaden und −8 % Leben.“ Das sind echte Zahlen ohne fremde Texte.
- **Preise**: Wir verlinken eine Suche auf der offiziellen Handelsseite und bauen den Link nur zusammen. Preise erst mit dem Weg über Pages wie bei Punkt 2.
- **Charakter-Import über OAuth** (wie PoB2): Danach rechnet die App mit der echten Ausrüstung statt mit angenommener. Das ist der größte Hebel, braucht aber eine registrierte OAuth-App bei GGG.

**Aufwand**: Uniques mittel, Handels-Links klein, OAuth-Import groß (mit Anmeldung bei GGG).

## 4. Tempo nach dem Patch

**Lage**: Der 1.0-Baum kommt am 11. Dezember, PoB2 bekommt die 1.0-Gems um den 17. Dezember. Unser Baum-Modus läuft ab dem ersten Tag.

**Vorschlag**
- **Die ersten Tage ehrlich überbrücken**: Claude liest die offiziellen Patch Notes (GGG-Forum) und erklärt am Baum-Modus, was sich ändert. Zahlen gibt es erst ab dem neuen PoB2-Stand, und die App sagt das klar.
- **Schneller umstellen**: Der Fork-Abgleich alle sechs Stunden gibt es schon. Neu wäre, die besten Builds automatisch neu zu rechnen, sobald PoB2 die Gems hat.
- **Unser Vorteil danach**: Ersteller schreiben Guides für ein paar Dutzend Builds. Wir rechnen ab dem neuen PoB2-Stand jede Kombination neu.

**Aufwand**: klein, das meiste ist da.

## Empfehlung, falls es weitergeht
1. Begründung mit Zahlen und Vergleich mit einem eingefügten Guide. Das schafft Vertrauen und nutzt Vorhandenes.
2. Uniques durchrechnen und `step_context` mit Wiki-Links. Damit wirkt der Guide erfahrener.
3. Bei poe.ninja wegen Ladder- und Preisdaten anfragen und bei GGG eine OAuth-App für den Charakter-Import anmelden. Beides sind deine Entscheidungen, nach außen gerichtet und mit Wartezeit.
