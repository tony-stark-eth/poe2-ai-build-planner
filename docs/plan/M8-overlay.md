# M8: Overlay im Spiel (PC)

Status: **Vorschlag vom 25. Dezember 2026, wartet auf die Freigabe des Auftraggebers.** Auftrag vom selben Tag: ein Overlay auf dem PC, das Verbesserungen für den Build vorschlägt, im Handelsfenster nach passenden Stücken sucht und bei Angeboten zeigt, was wie viel besser wird. Recherche mit Quellen: `reports/overlay-2026-12/recherche.md`.

## Kurzfassung

- **Machbar.** Unsere Engine misst ein Item in 0,5 bis 1,3 Sekunden, jedes weitere Angebot in 12 bis 21 Millisekunden. PoB2s eigene Suchgewichte für einen Ausrüstungsplatz kosten 0,5 bis 2,3 Sekunden und passen in einen Link (gemessen am 25. Dezember, Abschnitt „Gemessen“).
- **Nicht neu.** Mindestens vier freie Werkzeuge sagen schon „Upgrade ja oder nein“. Am weitesten ist der [PoE Upgrade Checker](https://github.com/ets-public/poe2-upgrade-checker) (GPL-3.0, seit Oktober, täglich gepflegt).
- **Unsere Lücke:** eine einzige Liste „was bringt meinem Build als Nächstes am meisten“ über Gem-Stufen, Support Gems, Passivpunkte und Ausrüstung hinweg, Gratis-Verbesserungen zuerst. Kein gelesenes Werkzeug hat sie. Als wir am 16. Dezember ein echtes Build durchgingen, war der größte Fund kein Item, sondern eine Gem-Stufe, die nichts kostet.
- **Empfehlung:** bauen, aber schmal. Nach Stufe 2 sind alle drei Wünsche in einfacher Form da: Vorschläge (Liste), Suche (Link in den Browser), Nutzen je Angebot (Karte nach „Copy Item“). Dann eine Woche neben dem PoE Upgrade Checker spielen und entscheiden, ob Stufe 3 den Handel bequemer macht.
- **Entwurf zum Anklicken:** ein privates Artefakt des Auftraggebers („Overlay im Spiel“) mit allen fünf Ansichten. Namen und Zahlen darin sind erfunden.

## Für wen und wofür

Der Spieler sitzt am PC und spielt. Er will nicht in ein anderes Fenster wechseln, nichts abtippen und keine Tabellen lesen. Drei Fragen beantwortet das Overlay:

1. **Was mache ich als Nächstes besser?** (Liste)
2. **Ist das hier besser als meins?** (Karte)
3. **Welches Angebot lohnt sich?** (Handel)

## Was der Spieler sieht

Vier Flächen. Texte in der App sind englisch, wie überall in der App. Farben, Schriften und Abstände sind die von Design B (`app/src/ui/styles.css`): Gold nur für Gewinn, Glutrot nur für Probleme. Jede Aussage steht auch als Wort oder Zeichen da, nie nur als Farbe.

### 1. Die Karte (item card)

- **Auslöser:** Der Spieler kopiert ein Item: im Spiel mit Strg+C, im Marktfenster mit „Copy Item“. Das Overlay sendet selbst keine Taste an das Spiel.
- **Ort:** ein fester Platz, den der Spieler einmal verschiebt (Vorgabe: Bildmitte unten, über der Skill-Leiste). Nicht am Mauszeiger, denn dort liegt der Tooltip des Spiels.
- **Sofort da:** Die Karte erscheint gleich nach dem Kopieren mit dem Namen des Stücks und `Measuring`, das Urteil folgt.
- **Inhalt, von oben nach unten:**
  1. Urteil in einem Wort: `Better`, `Trade-off`, `About the same`, `Not better`, `Can't wear it`, `Not sure`.
  2. Zwei Zahlen: `Damage +7.0%`, `Survival −1.2%` (Prozent ohne Leerzeichen, wie überall in der App). Gold erst ab +2 %, darunter gilt es als gleich.
  3. Was und wo: `<Name> in Ring 2, instead of <Name>`; bei Plätzen, die es nur einmal gibt, `<Name>, instead of <Name>`. Passt das Stück an zwei Plätze, zeigt die Karte den besseren und nennt den anderen in einer Zeile.
  4. Höchstens zwei Warnungen: `Fire resistance falls to 63% (needs 75%)`, `Needs 20 more Strength`, `Needs level 78, you are level 71`.
- **Regel für das Urteil:** `uniqueVerdict` und `verdictWithAttributes` wie bisher. Neu davor: Fällt eine Resistenz unter ihren Höchstwert oder reicht das Spirit nicht, heißt es nie `Better`, sondern `Trade-off` mit dem Grund. Rechnet PoB2 eine Zeile des Stücks nicht und wäre das Urteil „nicht besser“ oder „gleich“, heißt es `Not sure` mit der Zahl der Zeilen.
- **Verschwinden:** nach 8 Sekunden oder beim nächsten Item. Ein Klick auf die Nadel heftet sie an. Angeheftet zeigt sie drei Knöpfe: `I wear this`, `Keep to compare`, `Details` (öffnet die volle Karte in der App).
- Kein Textfeld im ganzen Overlay: Die Tastatur gehört dem Spiel.

### 2. Die Liste (next upgrades)

- **Auslöser:** Strg+Umschalt+U oder ein Klick auf die schmale Lasche am linken Bildrand. Dieselbe Taste schließt sie. Links, weil das Inventar rechts aufgeht.
- **Inhalt:** höchstens fünf Zeilen, die nützlichste zuerst. Jede Zeile hat: was zu tun ist, was es bringt, was es kostet.
  - `Fix first` steht immer oben, wenn etwas kaputt ist: Resistenz unter dem Höchstwert, Spirit überzogen, ein Support Gem ohne Wirkung, ein fehlendes Attribut.
  - `Free` kommt vor allem, was Geld kostet: `Raise <Gem> to level 16: +14% damage` (mit `from character level 78`, wenn es noch nicht geht), freie Passivpunkte, ein besseres Support Gem.
  - `Buy`: je Ausrüstungsplatz, was ein typisches seltenes Stück auf dem Level des Spielers brächte (`Gloves: up to +11% survival`), dazu ein Unique mit dem Preis aus unserer Preisdatei. Der Knopf `Find` öffnet die gewichtete Suche für diesen Platz (Fläche 3).
- **Erledigt:** Der Haken links trägt den Schritt in den Build ein, mit „Undo“ wie bei den schreibenden Werkzeugen des Assistenten. Die Liste rechnet neu, der nächste Schritt rückt nach.
- **Ziel:** derselbe Regler wie bei Optimise (`Damage`, `Both`, `Survival`).
- Spielt der Spieler nach einem Leitfaden, steht darüber eine Zeile mit dem Schritt, in dem er ist, und den nächsten Knoten.

### 3. Der Handel (find and compare)

Zwei Wege, weil es zwei Fenster gibt.

**Im Marktfenster des Spiels (Taste `/`):**

- Ein schmaler Streifen neben dem Marktfenster: `Search for: Ring`, darunter die drei wichtigsten Werte mit Mindestwert und je einem Knopf `Copy`, dazu zwei bis drei Werte `nice to have`.
- Ein Hinweis auf die schnellste Art: im Spiel Umschalt+Alt+Klick auf das eigene Stück; der Markt öffnet sich mit dessen Werten als Filter, der Streifen sagt, welche man anhebt und welche man abschaltet.
- `Copy Item` an einem Angebot: Das Stück wird gemessen und kommt in die Liste `Offers`, sortiert nach Nutzen. Das beste steht oben und ist markiert. Kopiert das Spiel den Preis mit, steht auch der Nutzen je Divine da; sonst wählt der Spieler den Preis über Plus und Minus oder lässt ihn weg.

**Auf der Handelsseite:**

- `Find` öffnet die gewichtete Suche: Jeder Wert, der diesem Build hilft, zählt so viel, wie PoB2 ihn misst. Filter: Preisgrenze, eigenes Level, „Instant Buyout“.
- Weg A (Stufe 2): im Browser des Spielers. `Copy Item` dort führt zur selben Karte.
- Weg B (Stufe 3, Empfehlung, braucht Entscheidung 2): in einem Fenster des Overlays. Es zeigt die echte Seite von GGG, der Spieler meldet sich dort selbst an. Unter jedes Angebot schreibt das Overlay eine Zeile: `Better: +12.4% damage, +3.0% survival`. Gekauft wird mit den Knöpfen der Seite.

### 4. Einrichtung und Abgleich

- **Erste Seite:** was das Overlay liest (die Zwischenablage, nur wenn das Spiel vorn ist und nur Item-Text), was es nie tut (Speicher, Dateien, Bildschirm, Tasten oder Klicks im Spiel), und dass GGG kein Werkzeug freigibt. Erst nach `Start` hört es zu.
- **Mein Build:** der offene Build der App. Hat er nur angenommene Ausrüstung, bietet die Seite den **Ausrüstungs-Scan** an: zehn Plätze als Checkliste, der Spieler fährt über jedes getragene Stück und drückt Strg+C. Danach vergleicht die Karte mit dem, was er wirklich trägt. Das ersetzt den Charakter-Import, den GGG neuen Anwendungen nicht gibt.
- **Abgleich mit dem Spiel:** sieben Zahlen nebeneinander (Leben, Energieschild, vier Resistenzen, Spirit). Weicht das Spiel ab, stellt der Spieler den Wert aus dem Spiel ein; die Engine rechnet die Differenz als eigene Zeile dazu („from the game“).
- **Gesperrte Plätze:** `Keep this item`, mit einem Grund in Stichworten. Gesperrte Plätze kommen in keiner Kaufempfehlung vor.
- **Welche Skills zählen:** ein Haupt-Skill, dazu wahlweise ein zweiter mit Anteil.

Abgleich, Sperre und zweiter Skill sind keine Kür. Am 16. Dezember waren bei einem echten Build drei Empfehlungen falsch, weil genau das fehlte: Resistenzen, die im Spiel längst reichen; ein Stück, ohne das der Build nicht läuft; ein Skill, der kaum benutzt wird. Heute gemessen: PoB2s Suchgewichte setzen für den Ring dieses Builds noch immer Resistenzen auf Platz zwei bis fünf.

## Regeln

Aus GGGs Text (Fundstellen im Bericht) und unseren harten Regeln:

1. **Keine Taste und kein Klick an das Spiel.** GGG erlaubt eine Handlung je Tastendruck; wir bleiben strenger, denn „die App automatisiert das Spiel nie“ ist eine harte Regel des Projekts. Der Spieler drückt ohnehin eine Kombination, Strg+C statt F2.
2. **Zwischenablage:** Das Overlay fragt nur die Zählnummer der Zwischenablage ab. Den Text liest es, wenn sie sich ändert, das Spiel oder unser Handelsfenster vorn ist und der Spieler das Overlay gestartet hat. Was nicht wie ein PoE2-Item beginnt, wird sofort verworfen, nie gespeichert und nie protokolliert. Schalter: `Only when I press the hotkey`.
3. **Kein Bildschirm, kein Speicher, keine Spieldateien,** auch nicht das Protokoll `Client.txt`.
4. **Handelsseite:** Die App schickt keine eigenen Anfragen an `/api/trade2`. Sie öffnet Links und liest höchstens, was die Seite dem Spieler im eigenen Fenster ohnehin zeigt.
5. **Kein automatisches Kaufen, Flüstern oder Reisen.**
6. **Tasten** sind nur belegt, solange das Spiel vorn ist.
7. **Jede Zahl kommt aus PoB2.** Preise stehen daneben mit Quelle und Alter und gehen in keine Rechnung ein, nur in die Reihenfolge „je Divine“.
8. Der Hinweis „nicht mit GGG verbunden“ steht auf der ersten Seite und in den Einstellungen.

Restrisiko, offen gesagt: GGG gibt keinem Overlay eine Zusage. Vergleichbare Werkzeuge laufen seit Jahren.

## Technik

### Fenster

- Dieselbe App, neue Fenster: `card`, `panel`, später `trade`. Tauri 2.12.7 hat alles Nötige (im Quelltext geprüft): `transparent`, `always_on_top`, `skip_taskbar`, `focusable(false)`, `focused(false)`, `background_throttling`, `additional_browser_args`, `data_directory`, `eval_with_callback`.
- Kleine Fenster in der Größe ihres Inhalts, keine bildschirmgroße durchsichtige Fläche: Ist nichts zu zeigen, ist kein Fenster da, und das Spiel behält seine volle Leistung.
- `focusable(false)`: Ein Klick ins Overlay nimmt dem Spiel die Tastatur nicht weg. Nur das Fenster `trade` bekommt den Fokus, weil man dort tippt und sich anmeldet.
- Alle 500 ms wieder nach oben setzen, solange sichtbar (Steam und Discord tun dasselbe; Vorbild ExileKit).
- Das Spiel muss im randlosen Fenster laufen („Windowed Fullscreen“). Die erste Seite sagt das.

### Rust-Seite (`app/src-tauri/src/overlay/`, nur Windows, hinter `cfg`)

- `foreground.rs`: ist PoE2 vorn, wo liegt sein Fenster, welcher Bildschirm, welche Skalierung. Nur Fenstertitel und Programmname, kein Zugriff auf den Prozess.
- `clipboard.rs`: `GetClipboardSequenceNumber` alle 100 ms, lesen nur nach Regel 2. Die Entscheidung „lesen oder nicht“ ist eine reine Funktion mit Tests.
- `placement.rs`: wohin ein Fenster kommt, rein und getestet (kleiner Bildschirm, zweiter Monitor, 125 % und 150 % Skalierung).
- Neue Abhängigkeiten: `tauri-plugin-global-shortcut`, `windows-sys`. Danach `app/build.sh licenses`.

### Seiten (`app/src/overlay/`)

- Eigener kleiner Einstieg (`overlay.html`), Preact ohne PixiJS. Die Seiten rechnen nichts und halten keinen Zustand: Sie zeigen, was die Hauptseite schickt.
- Die Engine bleibt in der Hauptseite (`session`). Der Weg: Rust meldet `overlay:item`, die Hauptseite ruft `session.checkItem`, das Ergebnis geht als fertige Ansicht an die Karte. Alle Sätze stehen wie bisher in reinen Dateien (`ui/item-check-view.ts`, neu `overlay/card-view.ts`, `overlay/upgrades-view.ts`).
- **Hauptfenster verdeckt:** Chromium drosselt verdeckte Fenster. Darum `background_throttling` aus und die passenden WebView2-Schalter. Das ist die größte technische Unbekannte und Teil von Stufe 0.
- Solange das Overlay läuft und das Hauptfenster verdeckt ist: ein Engine-Helfer statt mehrerer, der Baum zeichnet nicht.

### Engine (`app/engine/lua/api.lua`)

| Befehl | Was er tut | Grundlage |
|---|---|---|
| `checkItems([{text, slot?}])` | viele Items auf einmal, Zahlen gleich `checkItem` | `checkItem`, Rechner nur einmal aufbauen |
| `tradeWeights({slot, goal, budget, level})` | PoB2s Suchgewichte und die fertige Abfrage | PoB2s `TradeQueryGenerator`, unverändert, ohne Fenster; zwei Dateien mehr im Manifest (59 KB und 704 KB) |
| `wearItems([{slot, text}])` | zieht kopierte Stücke an (Scan, „I wear this“) | Weg von `fullWith`, mit Revision und „Undo“ in der Bibliothek |
| `adjust({life, es, fire, …})` | Differenz zum Spiel als eigene Zeilen | PoB2s Feld für eigene Mods |
| `nextSteps({goal, locked, skills})` | die Liste, als Auftrag mit Fortschritt | `nodePower`, Gem-Stufen, Support-Wahl nur lesend, `chooseGear` auf einer Kopie, `rankUniques` |

Regel wie immer: Messen lässt den Build unverändert, auch nach einer Ablehnung. `nextSteps` weicht jedem anderen Auftrag wie `uniqueSession`.

### Handelsfenster (Weg B)

- Eigenes Fenster mit eigenem Profilordner, Adresse nur `https://www.pathofexile.com/trade2/…` (und die Anmeldeseiten), jede andere Navigation geht in den Browser.
- Die Seite bekommt keinen Zugang zu unserer App: keine Freigabe in `capabilities`. Rust fragt sie über `eval_with_callback` nach den Angeboten, die gerade zu sehen sind, und setzt die Zeile darunter.
- Die Angebote übersetzt PoB2s eigener Leser (`TradeQueryRequests`) in Item-Text. Cookies, Konto und Sitzung werden nicht angefasst.
- Ändert GGG die Seite, fehlen unsere Zeilen, und die Seite geht weiter.

## Gemessen (25. Dezember, unsere Engine in WebAssembly unter Node, Entwicklungsrechner)

| Was | Echtes Build, mittleres Level | Referenz-Build (Stufe 100) |
|---|---|---|
| Ein Item prüfen (`checkItem`, wie heute) | 0,45 bis 0,6 s | 1,0 bis 1,3 s; Waffe an zwei Plätzen 2,5 s |
| Jedes weitere Angebot (Rechner steht schon) | 12 bis 17 ms | 20 bis 21 ms |
| PoB2s Suchgewichte je Platz | 0,5 bis 2,3 s, alle neun 9,5 s | 0,5 bis 2,0 s, alle neun 12,7 s |
| Werte in der Suche | 7 bis 30 | 2 bis 33 |
| Länge des Links (gepackt) | 412 bis 860 Zeichen | 316 bis 872 Zeichen |
| Speicher des Prozesses | 547 bis 671 MB | 686 MB |

Folgen: Zehn Angebote auf einer Seite kosten unter 1,5 Sekunden. Eine gewichtete Suche passt in einen Link. Der Speicher ist der Preis: Das Overlay braucht neben dem Spiel rund 0,7 GB.

## Stufen

### Stufe 0: Grundlage und Probe (klein)

1. **PoB2 auf den heutigen Stand** (mindestens 0.28.1). Unser Stand ist vom 12. Dezember, vor PoB2 0.26.0. Seitdem hat PoB2 die 1.0.1-Daten bekommen und am 19. Dezember die Einstellungen für Kampagnen-Belohnungen entfernt (Pull Request 2951). Unsere Engine läuft auf dem neuen Stand noch nicht (Issue 214), der Fork-Abgleich steht seit dem 13. Dezember (Issue 213). Ohne das vergleicht das Overlay mit falschen Grundwerten.
2. **Probe am PC des Auftraggebers:** ein Paket mit einem Fenster über dem Spiel, das den kopierten Item-Namen und die Rechenzeit zeigt. Beantwortet vier Fragen: Liegt es über dem Spiel? Rechnet die Engine, wenn das Spiel die App verdeckt? Kostet es Bilder pro Sekunde? Was genau kopiert „Copy Item“ im Markt?

Fertig, wenn: alle vier Antworten gemessen sind. Fällt die zweite oder dritte schlecht aus, endet M8 hier.

### Stufe 1: Karte, Einrichtung, Ausrüstungs-Scan (mittel)

Die Karte gilt für jedes kopierte Item: eigenes Inventar, Beute, Angebote im Marktfenster und auf der Handelsseite.

Fertig, wenn: Der Scan der zehn Plätze dauert unter zwei Minuten; das Urteil steht höchstens zwei Sekunden nach Strg+C da, der Name sofort; die Zahlen sind gleich der Karte in der App; ohne sichtbare Karte kostet das Overlay keine messbaren Bilder pro Sekunde.

### Stufe 2: Liste, Suche, Abgleich, gesperrte Plätze (mittel bis groß)

`Find` öffnet die gewichtete Suche im Browser (Weg A). Damit sind alle drei Wünsche des Auftrags in einfacher Form erfüllt.

Fertig, wenn: An einem echten Build mit bekannten Antworten (bleibt beim Auftraggeber, nicht im Repository) steht der bekannte beste Gratis-Schritt oben, das gesperrte Stück kommt in keiner Empfehlung vor, und nach dem Abgleich wird keine Resistenz mehr empfohlen, die schon reicht. Jede Zahl der Liste gleicht der Zahl nach dem Umsetzen in der App. Die Suche für einen Platz findet ein Stück, das die Karte `Better` nennt.

**Halt und Entscheidung.** Eine Woche spielen, daneben der PoE Upgrade Checker. Ist unsere Liste nicht der Grund, das Overlay offen zu lassen, bauen wir Stufe 3 nicht und verlinken den Upgrade Checker.

### Stufe 3: Handel im Fenster (mittel, mit Weg B groß)

- 3a: Streifen und sortierte Angebotsliste neben dem Marktfenster im Spiel.
- 3b: Handelsfenster mit einer Zeile je Angebot, nach Entscheidung 2.

Fertig, wenn: Der Auftraggeber findet für einen Platz in unter drei Minuten ein Stück, das die Karte „Better“ nennt, kauft es, und die Zahl nach dem Anziehen stimmt.

### Später, nicht zugesagt

Items gegen den Schritt des Leitfadens messen (Level des Spielers statt Endzustand), Linux (X11 zuerst, Wayland braucht einen eigenen Weg), Fläschchen und Juwelen, die ganze Marktliste mit einem Tastendruck.

## Tests

- **Engine:** `checkItems` gleich `checkItem` für jedes Stück; `tradeWeights` gleich PoB2s eigenem Generator; `wearItems` und zurück gibt denselben Zustand; alle alten Antworten Byte für Byte gleich.
- **Rust:** Entscheidung der Zwischenablage, Platzierung, Tasten nur bei Spiel im Vordergrund. Reine Funktionen.
- **Vitest:** jeder Satz der Karte und der Liste, Reihenfolge, gesperrte Plätze, Abgleich.
- **Browser, fest:** die Overlay-Seiten bei 1080p, 1440p und 4K, Schrift ab 13 px, Kontrast, kein Text nur als Farbe.
- **Windows ohne Spiel, in der CI:** GitHubs Windows-Rechner haben eine Bildschirmsitzung. Ein kleines Ersatz-Spiel (randloses Fenster mit dem Titel des Spiels) steht vorn, der Test legt Item-Text in die Zwischenablage, die Karte muss erscheinen, ein Bildschirmfoto hängt am Lauf. So braucht nicht jede Runde den Auftraggeber.
- **Im Spiel:** je Stufe ein Test des Auftraggebers, höchstens zehn Minuten, mit Liste.
- Kein echter Item-Text im Repository, wie bisher.

## Risiken

| Risiko | Folge | Gegenmaßnahme |
|---|---|---|
| Andere Werkzeuge können mehr und sind schneller | niemand braucht unseres | schmal bleiben, Halt nach Stufe 2, Preise und Karten den anderen überlassen |
| GGG untersagt Overlays oder schließt Nutzer aus | Funktion weg, Ärger für Spieler | keine Eingaben, kein Bildschirm, keine eigenen Anfragen; ehrlicher Satz auf der ersten Seite; Overlay ist aus, bis man es startet |
| Verdecktes Hauptfenster rechnet nicht weiter | Karte kommt zu spät | Probe in Stufe 0; Ersatz: Engine in der Seite der Karte |
| 0,7 GB Speicher neben dem Spiel | Ruckeln auf kleinen PCs | ein Helfer, Baum aus, Speicher in Stufe 0 messen |
| PoB2 rechnet eine Zeile nicht | falsches Urteil | `Not sure` mit Grund |
| Kopierte Ausrüstung passt nicht zum Build (anderer Baum, andere Gems) | schiefe Zahlen | Abgleich mit sieben Zahlen aus dem Spiel, Hinweis bei großer Abweichung |
| Andere Overlays drücken selbst Strg+C (Exiled Exchange 2) | unsere Karte erscheint bei jeder Preisabfrage | Schalter `Only when I press the hotkey` |
| Installer nicht signiert | Windows warnt beim Start | wie bisher: Satz im README; Signatur bleibt offener Punkt in M6 |

## Entscheidungen des Auftraggebers

Nummer 1 und 3 braucht es vor Stufe 0, Nummer 2 erst beim Halt nach Stufe 2.

1. **Bauen?** Empfehlung: ja, Stufe 0 bis 2, dann der Halt. Alternative: gar nicht bauen und aus der App auf den PoE Upgrade Checker verlinken.
2. **Handelsseite:** A nur öffnen (sauber nach GGGs Text), **B eigenes Fenster mit Zeile je Angebot (Empfehlung; Grauzone wie die Browser-Erweiterungen, aber keine eigenen Anfragen)**, C selbst abfragen (so machen es die meisten; nach GGGs Text nicht erlaubt, darum abgeraten).
3. **Tasten:** Bleibt es dabei, dass das Overlay nie eine Taste an das Spiel schickt? Empfehlung: ja.

Dazu zwei Minuten im Spiel, vor Stufe 0:

- Markt mit `/` öffnen, an einem Angebot „Copy Item“ drücken, in den Editor einfügen und mir schicken. Steht der Preis dabei?
- Ein Bildschirmfoto des Marktfensters, damit der Streifen daneben passt.

## Bewusst nicht dabei

Preisprüfung, Währungskurse, Karten-Warnung, Loot-Filter, Verkaufshilfe, Kampagnen-Route, Kaufmeldungen, ein Konto, Telemetrie.
