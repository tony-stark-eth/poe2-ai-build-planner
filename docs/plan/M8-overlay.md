# M8: Overlay im Spiel (PC)

Status: **Vorschlag vom 25. Dezember 2026, wartet auf die Freigabe des Auftraggebers.** Auftrag vom selben Tag: ein Overlay auf dem PC, das Verbesserungen für den Build vorschlägt, im Handelsfenster nach passenden Stücken sucht und bei Angeboten zeigt, was wie viel besser wird. Recherche mit Quellen: `reports/overlay-2026-12/recherche.md`. Eine unabhängige Gegenprüfung vom selben Tag ist eingearbeitet (letzter Abschnitt).

## Kurzfassung

- **Machbar, aber nicht sparsam.** Unsere Engine misst ein Item in 0,5 bis 1,3 Sekunden, eines mit eigenem Skill in 1,1 bis 2,6 Sekunden, jedes weitere gewöhnliche Angebot in 12 bis 21 Millisekunden. PoB2s eigene Suchgewichte für einen Ausrüstungsplatz kosten 0,5 bis 2,3 Sekunden und passen in einen Link. Der Preis ist Speicher: mindestens 1,5 GB neben dem Spiel, solange die App so läuft wie heute.
- **Nicht neu.** Mindestens vier freie Werkzeuge sagen schon „Upgrade ja oder nein“. Am weitesten ist der [PoE Upgrade Checker](https://github.com/ets-public/poe2-upgrade-checker) (GPL-3.0, seit Oktober, täglich gepflegt).
- **Unsere Lücke:** eine einzige Liste „was bringt meinem Build als Nächstes am meisten“ über Gem-Stufen, Support Gems, Passivpunkte und Ausrüstung hinweg. Kein gelesenes Werkzeug hat sie. Als wir am 16. Dezember ein echtes Build durchgingen, war der größte Hebel kein Item, sondern die Stufe des Haupt-Gems.
- **Empfehlung:** bauen, und zwar das Neue zuerst. Stufe 1 ist die Liste mit der Suche, im normalen Fenster der App und ohne Risiko durch ein Overlay. Stufe 2 bringt sie mit Karte und Angebotsliste über das Spiel. Dann sind alle drei Wünsche im Spiel da, und der Auftraggeber entscheidet nach einer Woche Spielen, ob mehr folgt.
- **Entwurf zum Anklicken:** ein privates Artefakt des Auftraggebers („Overlay im Spiel“) mit fünf Ansichten. Namen und Zahlen darin sind erfunden.

## Für wen und wofür

Der Spieler sitzt am PC und spielt. Er will nicht in ein anderes Fenster wechseln, nichts abtippen und keine Tabellen lesen. Drei Fragen beantwortet das Overlay:

1. **Was mache ich als Nächstes besser?** (Liste)
2. **Ist das hier besser als meins?** (Karte)
3. **Welches Angebot lohnt sich?** (Handel)

## Was der Spieler sieht

Vier Flächen. Texte in der App sind englisch, wie überall in der App. Farben, Schriften und Abstände sind die von Design B (`app/src/ui/styles.css`): Gold nur für Gewinn, Glutrot nur für Probleme. Jede Aussage steht auch als Wort oder Zeichen da, nie nur als Farbe. Prozent stehen im Englischen ohne Leerzeichen, wie in der App.

### 1. Die Liste (next upgrades)

- **Wo:** in Stufe 1 als Dialog der App, auf jedem Gerät. In Stufe 2 zusätzlich über dem Spiel: Strg+Umschalt+U oder ein Klick auf die schmale Lasche am linken Bildrand, dieselbe Taste schließt sie. Links, weil das Inventar rechts aufgeht.
- **Inhalt:** höchstens fünf Zeilen, die nützlichste zuerst. Jede Zeile sagt, was zu tun ist, was es bringt und was man dafür braucht.
  - `Fix first` steht immer oben, wenn etwas kaputt ist: Resistenz unter dem Höchstwert, Spirit überzogen, ein Support Gem ohne Wirkung, ein fehlendes Attribut.
  - `No trade needed` kommt vor allem, was man kaufen muss: `Raise <Gem> to level 16: +14% damage` mit dem Zusatz `Needs an Uncut Skill Gem (level 16)`, freie Passivpunkte, ein besseres Support Gem.
  - `Buy`: je Ausrüstungsplatz, was ein typisches seltenes Stück auf dem Level des Spielers brächte (`Gloves: up to +11% survival`), dazu ein Unique mit dem Preis aus unserer Preisdatei. `Find` öffnet die gewichtete Suche für diesen Platz (Fläche 3).
  - Was das Level noch nicht erlaubt, steht in seiner Gruppe hinten, mit `from character level 78`.
- **Ziel:** derselbe Regler wie bei Optimise (`Damage`, `Both`, `Survival`).
- **Erledigt:** Der Haken links trägt den Schritt in den Build ein, mit „Undo“ wie bei den schreibenden Werkzeugen des Assistenten. Die Liste rechnet neu, der nächste Schritt rückt nach.

### 2. Die Karte (item card)

- **Auslöser:** Der Spieler kopiert ein Item: im Spiel mit Strg+C, im Marktfenster mit „Copy Item“. Das Overlay sendet selbst keine Taste an das Spiel.
- **Ort:** ein fester Platz, den der Spieler einmal verschiebt (Vorgabe: Bildmitte unten, über der Skill-Leiste). Nicht am Mauszeiger, denn dort liegt der Tooltip des Spiels.
- **Sofort da:** Die Karte erscheint gleich nach dem Kopieren mit dem Namen des Stücks und `Measuring`, das Urteil folgt.
- **Inhalt, von oben nach unten:**
  1. Urteil in einem Wort: `Better`, `Trade-off`, `About the same`, `Not better`, `Can't wear it`, `Not sure`.
  2. Zwei Zahlen: `Damage +7.0%`, `Survival −1.2%`. Gold erst ab +2 %, darunter gilt es als gleich.
  3. Was und wo: `<Name> in Ring 2, instead of <Name>`; bei Plätzen, die es nur einmal gibt, `<Name>, instead of <Name>`. Passt das Stück an zwei Plätze, zeigt die Karte den besseren und nennt den anderen in einer Zeile.
  4. Höchstens zwei Warnungen: `Fire resistance falls to 63% (needs 75%)`, `Needs 20 more Strength`, `Needs level 78, you are level 71`.
- **Regel für das Urteil:** eine reine Funktion für Karte, Angebotsliste und den Dialog „Check an item“ der App, mit den Grenzen von `uniqueVerdict` und `verdictWithAttributes`. Drei Dinge sind neu:
  - **Am Ziel gemessen.** Heute nennt die Regel +20 % Überleben bei −3 % Schaden „nicht besser“. Beim Ziel `Survival` gilt sie gespiegelt.
  - **Am getragenen Stück gemessen.** Drückt das neue Stück eine Resistenz unter ihren Höchstwert, oder eine zu niedrige noch tiefer, oder überzieht es das Spirit weiter als heute, heißt es nie `Better`, sondern `Trade-off` mit dem Grund. Was schon vorher fehlte, zählt nicht gegen das neue Stück.
  - **Unsicher ist ein eigenes Urteil.** Rechnet PoB2 eine Zeile des Stücks nicht und wäre das Urteil „nicht besser“ oder „gleich“, heißt es `Not sure` mit der Zahl der Zeilen.
- **Verschwinden:** nach 8 Sekunden oder beim nächsten Item. Ein Klick auf die Nadel heftet sie an. Angeheftet zeigt sie drei Knöpfe: `I wear this`, `Keep to compare`, `Details` (öffnet die volle Karte in der App).
- Kein Textfeld in Karte, Liste und Streifen: Die Tastatur gehört dem Spiel.

### 3. Der Handel (find and compare)

**Im Marktfenster des Spiels (Taste `/`), Stufe 2:**

- Ein schmaler Streifen neben dem Marktfenster: `Search for: Ring`, darunter die drei wichtigsten Werte mit Mindestwert und je einem Knopf `Copy`, dazu zwei bis drei Werte `nice to have`.
- Ein Hinweis auf die schnellste Art: im Spiel Umschalt+Alt+Klick auf das eigene Stück; der Markt öffnet sich mit dessen Werten als Filter, der Streifen sagt, welche man anhebt und welche man abschaltet.
- „Copy Item“ an einem Angebot: Das Stück wird gemessen und kommt in die Liste `Offers`. Erst `Better`, dann `Trade-off`, darin nach Nutzen oder nach Preis sortiert (`Most gain`, `Cheapest`). Kopiert das Spiel den Preis mit, steht er daneben; sonst wählt der Spieler ihn über Plus und Minus oder lässt ihn weg.
- **Keine Zahl „Nutzen je Divine“.** Das wäre eine Rechnung mit einem Preis, und die verbietet unsere harte Regel vom 3. Dezember. Wer sie will, ändert die Regel; das kann beim Halt entschieden werden.

**Auf der Handelsseite:**

- `Find` öffnet die gewichtete Suche: Jeder Wert, der diesem Build hilft, zählt so viel, wie PoB2 ihn misst. Filter: Preisgrenze, eigenes Level, „Instant Buyout“.
- **Weg A (Empfehlung):** im Browser des Spielers. In Stufe 1 fügt er ein kopiertes Angebot wie heute in „Check an item“ ein. Ab Stufe 2 drückt er nach „Copy Item“ die Lese-Taste (Vorgabe Strg+Umschalt+I), und die Karte erscheint. Nach `Find` gilt die Lese-Taste auch im Browser, bis das Spiel wieder vorn ist.
- **Weg B (Stufe 3, nur auf Wunsch):** in einem Fenster des Overlays. Es zeigt die echte Seite von GGG, der Spieler meldet sich dort selbst an. Unter jedem Angebot steht eine Zeile: `Better: +12.4% damage, +3.0% survival`. Bequemer, aber dem Wortlaut nach verboten (Entscheidung 2).

### 4. Einrichtung und Abgleich

- **Erste Seite (Stufe 2):** was das Overlay liest (die Zwischenablage, nur Item-Text, nur was der Spieler selbst kopiert), was es nie tut (Speicher, Dateien, Bildschirm, Tasten oder Klicks im Spiel), und dass GGG kein Werkzeug freigibt. Erst nach `Start` hört es zu.
- **Mein Build:** der offene Build der App. Am besten ein eingelesener mit den eigenen Stücken. Hat er nur angenommene Ausrüstung, legt das erste `I wear this` einen eigenen Eintrag „My character“ an; der Build des Planers bleibt, wie er ist.
- **Abgleich mit dem Spiel (Stufe 1):** sieben Zahlen nebeneinander: Leben, Energieschild, vier Resistenzen, Spirit. Resistenzen mit dem Wert über der Grenze, wie ihn das Spiel zeigt. Weicht das Spiel ab, stellt der Spieler den Wert aus dem Spiel ein; die Engine rechnet die Differenz als eigene Zeile dazu (`from the game`).
- **Gesperrte Plätze (Stufe 1):** `Keep this item`, mit einem Grund in Stichworten. Gesperrte Plätze kommen in keiner Kaufempfehlung vor.

Abgleich und Sperre sind keine Kür. Am 16. Dezember waren bei einem echten Build drei Empfehlungen falsch, weil genau das fehlte: Resistenzen, die im Spiel längst reichen; ein Stück, ohne das der Build nicht läuft; ein Skill, der kaum benutzt wird. Heute gemessen: PoB2s Suchgewichte setzen für den Ring dieses Builds noch immer Resistenzen auf Platz zwei bis fünf. Darum kommt der Abgleich vor der Karte.

## Regeln

Aus GGGs Text (Fundstellen im Bericht) und unseren harten Regeln:

1. **Keine Taste und kein Klick an das Spiel.** GGG erlaubt eine Handlung je Tastendruck; wir bleiben strenger, denn „die App automatisiert das Spiel nie“ ist eine harte Regel des Projekts. Der Spieler drückt ohnehin eine Kombination, Strg+C statt F2.
2. **Zwischenablage, einmal je Handlung des Spielers.** Von selbst liest das Overlay nur, was das Fenster des Spiels in die Zwischenablage gelegt hat (`GetClipboardOwner`; gibt Windows keinen Besitzer an, zählt das Fenster im Vordergrund). Überall sonst, auch im Browser, liest es nur auf die Lese-Taste: ein Druck, ein Lesen. Was nicht wie ein PoE2-Item beginnt, wird sofort verworfen, nie gespeichert und nie protokolliert. Schalter: `Only when I press the key`. Der Klick auf „Copy Item“ ist kein Tastendruck, wie GGGs Text ihn verlangt; das ist Teil von Entscheidung 3.
3. **Kein Bildschirm, kein Speicher, keine Spieldateien,** auch nicht das Protokoll `Client.txt`.
4. **Handelsseite:** Die App schickt keine eigenen Anfragen an `/api/trade2`. Sie öffnet Links im Browser. Mehr nur nach Entscheidung 2.
5. **Kein automatisches Kaufen, Flüstern oder Reisen.**
6. **Tasten** sind nur belegt, solange das Spiel vorn ist, die Lese-Taste nach `Find` auch im Browser.
7. **Jede Zahl kommt aus PoB2.** Preise stehen daneben mit Quelle und Alter und gehen in keine Rechnung ein. Sortieren nach Preis ist erlaubt, Teilen durch den Preis nicht.
8. Der Hinweis „nicht mit GGG verbunden“ steht auf der ersten Seite und in den Einstellungen.

Restrisiko, offen gesagt: GGG gibt keinem Overlay eine Zusage. Vergleichbare Werkzeuge laufen seit Jahren.

## Technik

### Fenster (Stufe 2)

- Dieselbe App, neue Fenster: `card`, `panel`. Tauri 2.12.7 hat dafür `transparent`, `always_on_top`, `skip_taskbar`, `focusable(false)`, `focused(false)` (im Quelltext gelesen).
- Kleine Fenster in der Größe ihres Inhalts, keine bildschirmgroße durchsichtige Fläche: Ist nichts zu zeigen, ist kein Fenster da, und das Spiel behält seine volle Leistung.
- `focusable(false)` setzt nur `WS_EX_NOACTIVATE`. Ob WebView2 beim Klick trotzdem die Tastatur an sich zieht, sagt keine Quelle; das misst die Probe.
- Alle 500 ms wieder nach oben setzen, solange sichtbar (Steam und Discord tun dasselbe; Vorbild ExileKit).
- Das Spiel muss im randlosen Fenster laufen („Windowed Fullscreen“). Die erste Seite sagt das.
- **Verdecktes Hauptfenster:** Dort läuft die Engine, und Chromium bremst verdeckte und minimierte Fenster. Tauris `background_throttling` hilft nicht: Unter Windows ist es ohne Wirkung (Hinweis im Quelltext, `webview_window.rs`). Bleiben die WebView2-Schalter gegen das Bremsen. Sie müssen für alle Fenster mit demselben Datenordner gleich sein, und Microsoft rät von ihnen im fertigen Produkt ab. Ersatz: die Engine in einem sichtbaren Fenster von einem Pixel. Welcher Weg trägt, entscheidet die Probe.
- **Schließen und Minimieren:** Minimieren lässt das Overlay laufen. Schließen beendet alles, auch die verborgenen Fenster.

### Rust-Seite (`app/src-tauri/src/overlay/`, nur Windows, hinter `cfg`)

- `foreground.rs`: ist PoE2 vorn, wo liegt sein Fenster, welcher Bildschirm, welche Skalierung. Nur Fenstertitel und Programmname, kein Zugriff auf den Prozess.
- `clipboard.rs`: `GetClipboardSequenceNumber` alle 100 ms, lesen nur nach Regel 2. Die Entscheidung „lesen oder nicht“ ist eine reine Funktion mit Tests.
- `placement.rs`: wohin ein Fenster kommt, rein und getestet (kleiner Bildschirm, zweiter Monitor, 125 % und 150 % Skalierung).
- Neue Abhängigkeiten: `tauri-plugin-global-shortcut`, `windows-sys`. Danach `app/build.sh licenses`.

### Seiten (`app/src/overlay/`)

- Eigener kleiner Einstieg (`overlay.html`), Preact ohne PixiJS. Die Seiten rechnen nichts und halten keinen Zustand: Sie zeigen, was die Hauptseite schickt.
- Die Engine bleibt in der Hauptseite (`session`). Der Weg: Rust meldet `overlay:item`, die Hauptseite ruft `session.checkItem`, das Ergebnis geht als fertige Ansicht an die Karte. Alle Sätze stehen wie bisher in reinen Dateien (`ui/item-check-view.ts`, neu `ui/upgrades-view.ts`, `overlay/card-view.ts`).

### Engine-Pool im Spielbetrieb

Heute hält die App eine Engine für die Anzeige und dazu Helfer, fest ab dem Start, und startet einen Helfer nach acht geprüften Items neu (`pool.ts`: 40 von 300 je Item). Während des Spiels wäre das zu viel. Neu ist ein Betrieb „Spiel vorn“:

- eine Engine statt mehrerer, wenn die Probe zeigt, dass der Speicher sonst stört;
- kein Neustart, solange das Spiel vorn ist (gemessen: 120 Prüfungen ohne Zuwachs), nachgeholt wird er in einer Pause;
- eigene Uhr: Der Pool zählt heute keine Zeit, solange die Seite verborgen ist (`limits.ts`). Im Spielbetrieb zählt er weiter, sonst bliebe die Karte bei einer hängenden Engine für immer auf `Measuring`;
- eine Karte geht vor: Die Rechnung der Liste macht Platz, sobald ein Item kommt;
- der Baum zeichnet nicht, solange das Fenster verdeckt ist.

### Engine (`app/engine/lua/api.lua`)

| Befehl | Stufe | Was er tut | Grundlage |
|---|---|---|---|
| `nextSteps({goal, locked})` | 1 | die Liste, als Auftrag mit Fortschritt | Vorauswahl mit den schnellen Befehlen (`nodePower`, `rankUniques`, `chooseGear` auf einer Kopie). Die sind Schätzungen; `rankUniques` liegt bis zu einem Drittel daneben. Danach wird jeder Endkandidat genau so gerechnet, wie er angewendet würde, und nur diese Zahl wird gezeigt |
| `setGems([{gem, level}, …])` | 1 | setzt Gem-Stufe oder Support Gem, auch in einem eingelesenen Build | neu; heute gibt es dafür keinen Befehl, `setSupports` lehnt solche Builds ab |
| `adjust({life, es, fire, …})` | 1 | Differenz zum Spiel als eigene Zeilen | PoB2s Feld für eigene Mods. Leben wird durch Nachrechnen getroffen, weil der Build eigene Zeilen mit seinen Prozenten malnimmt |
| `tradeWeights({slot, goal, budget, level})` | 1 | PoB2s Suchgewichte und die fertige Abfrage | PoB2s `TradeQueryGenerator`, unverändert, ohne Fenster; zwei Dateien mehr im Manifest (59 KB und 704 KB) |
| `checkItems([{text, slot?}])` | 2 | viele Items auf einmal, Zahlen gleich `checkItem` | `checkItem`, Rechner nur einmal aufbauen |
| `wearItems([{slot, text}])` | 2 | zieht kopierte Stücke an („I wear this“) | Weg von `fullWith`. Lehnt Builds ab, die der Planer gemacht hat: Ein fremdes Stück darin nähme ihnen Anpassung, Uniques und Leitfaden |

Regel wie immer: Messen lässt den Build unverändert, auch nach einer Ablehnung. Was schreibt, sichert vorher eine Version; ein Spielabend ist eine Version, sonst schöben zehn einzelne Stücke alle zehn gesicherten hinaus.

## Gemessen (25. Dezember, unsere Engine in WebAssembly unter Node, Entwicklungsrechner)

| Was | Echtes Build, mittleres Level | Referenz-Build (Stufe 100) |
|---|---|---|
| Ein Item prüfen (`checkItem`, wie heute) | 0,45 bis 0,6 s | 1,0 bis 1,3 s; Waffe an zwei Plätzen 2,5 s |
| Jedes weitere gewöhnliche Angebot (Rechner steht schon) | 12 bis 17 ms | 20 bis 21 ms |
| Ein Item prüfen, das einen eigenen Skill mitbringt (viele Waffen, manche Amulette und Schilde) | 1,1 bis 1,2 s | 2,4 bis 2,6 s; an zwei Plätzen 3,4 s |
| PoB2s Suchgewichte je Platz | 0,5 bis 2,3 s, alle neun 9,5 s | 0,5 bis 2,0 s, alle neun 12,7 s |
| Werte in der Suche | 7 bis 30 | 2 bis 33 |
| Länge des Links (gepackt) | 412 bis 860 Zeichen | 316 bis 872 Zeichen |
| Speicher einer Engine (Prozess unter Node) | 547 bis 671 MB | 686 MB |
| Derselbe Prozess nach 120 Prüfungen hintereinander | unverändert, 672 MB | unverändert, 673 MB |

Folgen:

- Zehn gewöhnliche Angebote kosten zusammen unter 1,5 Sekunden. Ein Stück mit eigenem Skill braucht zwei volle Rechnungen, je 0,6 bis 1,3 Sekunden mehr. Zehn davon kommen deshalb nach und nach in die Liste.
- Eine gewichtete Suche passt in einen Link.
- Der Speicher wächst beim Prüfen nicht. Der Neustart nach acht Items ist dafür unnötig.
- Eine Engine belegt gut 0,6 GB. Die App hält heute mindestens zwei, dazu kommt die Oberfläche: mindestens 1,5 GB neben dem Spiel. Das ist gerechnet, nicht gemessen; Stufe 0 misst es.

## Stufen

**Vorher nötig, mit oder ohne Overlay: PoB2 auf mindestens 0.28.1.** Unser Stand ist vom 12. Dezember, vor PoB2 0.26.0. Seitdem hat PoB2 am 19. Dezember die Einstellungen für Kampagnen-Belohnungen entfernt (Pull Request 2951), auf denen Anpassung, Regelpaket und Leitfaden stehen, und am 24. Dezember die 1.0.1-Daten bekommen. Unsere Engine startet auf dem neuen Stand nicht (Issue 214), der Fork-Abgleich steht seit dem 13. Dezember (Issue 213). Das ist eine eigene Aufgabe in M6, samt der Frage, was mit alten Builds geschieht, die ihre Kampagnen-Belohnungen verlieren. Ohne sie rechnet die Liste mit alten Grundwerten.

### Stufe 0: Probe am PC des Auftraggebers (klein)

Mit dem heutigen PoB2-Stand, unabhängig von allem anderen. Ein Paket mit einem Fenster über dem Spiel, das für ein kopiertes Item Name, Urteil und Rechenzeit zeigt. Es beantwortet:

1. Liegt das Fenster über dem Spiel, auch auf dem zweiten Bildschirm und mit Skalierung?
2. Rechnet die Engine weiter, wenn das Spiel die App zehn Minuten verdeckt, und wenn sie minimiert ist?
3. Bleibt die Tastatur beim Spiel, wenn man in die Karte klickt und dabei eine Lauftaste hält?
4. Kostet es Bilder pro Sekunde, mit und ohne sichtbare Karte?
5. Wie lange dauern zwölf Items hintereinander, und übersteht das Fenster zwanzigmal Zeigen und Verbergen?
6. Wie viel Speicher belegen alle Prozesse der App zusammen?
7. Was genau kopiert „Copy Item“ im Markt, steht der Preis dabei, und nennt Windows das Spiel als Besitzer?

Fertig, wenn: alle Antworten gemessen sind. Scheitert 2, 3 oder 4 ohne Ausweg, gibt es kein Overlay, und M8 endet nach Stufe 1.

### Stufe 1: Die Liste in der App (mittel bis groß)

Liste, Abgleich, gesperrte Plätze und `Find` als Link in den Browser, im normalen Fenster der App. Nützt ohne Overlay, auf jedem Gerät, und zeigt zuerst, ob das Neue an unserem Vorschlag trägt.

Fertig, wenn: An einem echten Build mit bekannten Antworten (bleibt beim Auftraggeber, nicht im Repository) steht der bekannte beste Schritt ohne Kauf oben, das gesperrte Stück kommt in keiner Empfehlung vor, und nach dem Abgleich wird keine Resistenz mehr empfohlen, die schon reicht. Jede Zahl der Liste gleicht der Zahl nach dem Umsetzen in der App. Die Suche für einen Platz findet ein Stück, das „Check an item“ `Better` nennt.

### Stufe 2: Das Overlay (mittel bis groß)

Erste Seite, Karte, Liste über dem Spiel, Streifen und Angebotsliste neben dem Marktfenster.

Fertig, wenn: Der Name steht sofort da, das Urteil höchstens zwei Sekunden nach dem Kopieren, bei Stücken mit eigenem Skill höchstens vier; die Zahlen sind gleich der Karte in der App; ohne sichtbare Karte kostet das Overlay keine messbaren Bilder pro Sekunde. Der Auftraggeber findet im Markt des Spiels in unter drei Minuten ein Stück, das die Karte `Better` nennt, und nach dem Kauf stimmt die Zahl.

**Halt und Entscheidung.** Eine Woche spielen, daneben der PoE Upgrade Checker. Zwei Fragen: Lässt der Auftraggeber unser Overlay offen? Reicht „Copy Item“ je Angebot, oder fehlt die Zeile an jedem Angebot? Bleibt es zu, bauen wir nicht weiter und verlinken den Upgrade Checker.

### Stufe 3: Handelsseite im eigenen Fenster (groß, nur nach Entscheidung 2, Weg B)

- Eigenes Fenster mit eigenem Profilordner, Adresse nur `https://www.pathofexile.com/trade2/…` und die Anmeldeseiten, jede andere Navigation geht in den Browser. Nur dieses Fenster bekommt die Tastatur.
- Die Seite bekommt keinen Zugang zu unserer App: keine Freigabe in `capabilities`. Cookies, Konto und Sitzung werden nicht angefasst.
- PoB2s Leser (`TradeQueryRequests`) versteht nur die Antworten der Schnittstelle, nicht den sichtbaren Text. Wir bräuchten einen eigenen Leser für die Seite. Ändert GGG sie, fehlen unsere Zeilen.

### Später, nicht zugesagt

Scan der zehn getragenen Stücke mit Strg+C in einen Eintrag „My character“ (ersetzt nur den Import der Ausrüstung, nicht Baum, Gems, Juwelen und Charms), ein zweiter Skill mit Anteil, eine Zeile mit dem Schritt des Leitfadens, Items gegen diesen Schritt statt gegen den Endzustand messen, Linux (X11 zuerst, Wayland braucht einen eigenen Weg), Fläschchen und Juwelen.

## Tests

- **Engine:** jede Zahl aus `nextSteps` gleich der Zahl nach dem Anwenden; `setGems`, `wearItems` und zurück gibt denselben Zustand; `checkItems` gleich `checkItem` für jedes Stück; `tradeWeights` gleich PoB2s eigenem Generator; alle alten Antworten Byte für Byte gleich.
- **Rust:** Entscheidung der Zwischenablage, Platzierung, Tasten nur bei Spiel im Vordergrund. Reine Funktionen.
- **Vitest:** jeder Satz der Karte und der Liste, Urteil je Ziel, Reihenfolge, gesperrte Plätze, Abgleich.
- **Browser, fest:** die Seiten bei 1080p, 1440p und 4K, Schrift ab 13 px, Kontrast, kein Text nur als Farbe; die Liste auch am Telefon.
- **Windows ohne Spiel, in der CI:** GitHubs Windows-Rechner haben eine Bildschirmsitzung. Ein kleines Ersatz-Spiel (randloses Fenster mit dem Titel des Spiels) steht vorn, der Test legt Item-Text in die Zwischenablage, die Karte muss erscheinen, ein Bildschirmfoto hängt am Lauf. So braucht nicht jede Runde den Auftraggeber.
- **Im Spiel:** je Stufe ein Test des Auftraggebers, höchstens zehn Minuten, mit Liste.
- Kein echter Item-Text im Repository, wie bisher.

## Risiken

| Risiko | Folge | Gegenmaßnahme |
|---|---|---|
| Andere Werkzeuge können mehr und sind schneller | niemand braucht unseres | das Neue zuerst (Stufe 1), Halt nach Stufe 2, Preise und Karten den anderen überlassen |
| GGG untersagt Overlays oder sperrt Nutzer | Funktion weg, Ärger für Spieler | keine Eingaben, kein Bildschirm, keine eigenen Anfragen, Weg A; ehrlicher Satz auf der ersten Seite; Overlay ist aus, bis man es startet |
| Verdecktes Hauptfenster rechnet nicht weiter | Karte kommt zu spät oder nie | Probe in Stufe 0; Ersatz: Engine in einem sichtbaren Fenster von einem Pixel |
| Mindestens 1,5 GB Speicher neben dem Spiel | Ruckeln auf kleinen PCs | Betrieb „Spiel vorn“ mit einer Engine und ohne Neustarts; in Stufe 0 messen |
| Ein Klick auf die Karte nimmt dem Spiel die Tastatur | Tod im Kampf | Probe in Stufe 0; sonst bleibt die Karte ohne Knöpfe |
| PoB2 rechnet eine Zeile nicht | falsches Urteil | `Not sure` mit Grund |
| Build in der App ist nicht der Charakter im Spiel | schiefe Zahlen | Abgleich mit sieben Zahlen aus dem Spiel, Hinweis bei großer Abweichung |
| Andere Overlays drücken selbst Strg+C (Exiled Exchange 2) | unsere Karte erscheint bei jeder Preisabfrage | Schalter `Only when I press the key` |
| Installer nicht signiert | Windows warnt beim Start | wie bisher: Satz im README; Signatur bleibt offener Punkt in M6 |

## Entscheidungen des Auftraggebers

Vor Stufe 0 braucht es Nummer 1. Nummer 2 hat Zeit bis zum Halt, Nummer 3 bis Stufe 2.

1. **Bauen?** Empfehlung: ja, Stufe 0 bis 2, dann der Halt. Kleiner: nur Stufe 1, die Liste in der App. Gar nicht: aus der App auf den PoE Upgrade Checker verlinken.
2. **Handelsseite:** Empfehlung: **A, im Browser öffnen,** je Angebot „Copy Item“ und die Lese-Taste. B, ein eigenes Fenster mit einer Zeile je Angebot, ist bequemer, aber GGGs Nutzungsbedingungen verbieten in 7.6 Werkzeuge, die Daten aus der Webseite ziehen („Use any data gathering and extraction tools or software to extract information from the Website“). Die Browser-Erweiterungen tun es trotzdem; das Risiko trägt das Konto des Spielers. C, selbst abfragen, trifft dasselbe Verbot und dazu das der nicht dokumentierten Schnittstellen; davon rate ich ab.
3. **Auslöser der Karte:** Empfehlung: jedes Kopieren im Spiel, Strg+C oder der Klick auf „Copy Item“. GGG spricht von einem Lesen je Tastendruck; der Klick ist die kleine Lücke darin. Streng: nur auf die Lese-Taste, ein Druck mehr je Item. Bequemer, aber gegen unsere Regel: Das Overlay drückt Strg+C selbst, dann genügt F2.

Dazu zwei Minuten im Spiel, vor Stufe 2:

- Markt mit `/` öffnen, an einem Angebot „Copy Item“ drücken, in den Editor einfügen und schicken. Steht der Preis dabei?
- Ein Bildschirmfoto des Marktfensters, damit der Streifen daneben passt.

## Bewusst nicht dabei

Preisprüfung, Währungskurse, Karten-Warnung, Loot-Filter, Verkaufshilfe, Kampagnen-Route, Kaufmeldungen, ein Konto, Telemetrie.

## Gegenprüfung (25. Dezember)

Ein zweiter Agent (Opus) hat die erste Fassung ohne unsere Schlüsse gelesen, gegen den Code, PoB2 und Tauris Quelltext geprüft und 15 Befunde gemeldet. Urteil: so nicht, mit den Änderungen ja; die Probe sofort. Alle 15 sind eingearbeitet:

1. Weg B verbietet Klausel 7.6 dem Wortlaut nach. Die erste Fassung empfahl ihn als „Grauzone“; jetzt ist A empfohlen, B nennt die Klausel und das Risiko.
2. `background_throttling` wirkt unter Windows nicht (nachgelesen in `webview_window.rs`, 2.12.7). Weg und Ersatz sind neu, die Probe prüft beide.
3. Fremde Stücke in einem Build des Planers brechen „ein Build, eine Rechnung“. `wearItems` lehnt sie ab, es gibt einen eigenen Eintrag.
4. Die Reihenfolge brachte das Bekannte zuerst. Jetzt kommt die Liste vor dem Overlay, und alle drei Wünsche liegen vor dem Halt.
5. Eine höhere Gem-Stufe ist nicht kostenlos, sie verbraucht einen Uncut Skill Gem. Die Gruppe heißt `No trade needed`, und die Zeile nennt ihn.
6. Für den Haken an einer Gem-Zeile fehlte der Befehl: `setGems`.
7. Die Liste stand auf Schätzungen. Endkandidaten werden jetzt genau gerechnet.
8. Das Urteil war zu starr: Bei einem Build mit überzogenem Spirit wäre nie etwas `Better` gewesen. Es misst jetzt am getragenen Stück und am Ziel, der Abgleich kommt vor der Karte.
9. „Nutzen je Divine“ bricht unsere Regel zu Preisen und entfällt.
10. Weg A hätte im Browser nie gelesen. Neu ist die Lese-Taste; von selbst wird nur gelesen, was das Spiel kopiert.
11. „Zehn Angebote unter 1,5 Sekunden“ gilt nicht für Stücke mit eigenem Skill. Nachgemessen, siehe Tabelle.
12. 0,7 GB galten für eine Engine. Die App hält mehrere und startet nach acht Items neu; Betrieb „Spiel vorn“.
13. Verborgene Seiten zählen keine Zeit, eine hängende Engine bliebe unbemerkt. Eigene Uhr, klare Regeln für Schließen und Minimieren.
14. Der Probe fehlten die wahrscheinlichsten Fehler (Tastatur beim Klick, minimiert, zehn Minuten, viele Items, Speicher). Ergänzt.
15. Der neue PoB2-Stand ist keine kleine Vorarbeit. Er ist eine eigene Aufgabe, die Probe läuft vorher.
