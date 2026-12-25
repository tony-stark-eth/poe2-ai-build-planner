# Overlay im Spiel: Recherche

Stand: 25. Dezember 2026. Grundlage für `docs/plan/M8-overlay.md`. Alle Angaben sind an der genannten Quelle gelesen, wenn nichts anderes dabeisteht. Die Handelsseite und ihre Schnittstelle wurden für diese Recherche nicht aufgerufen.

## Kurz

1. **Die gewünschte Funktion gibt es schon mehrfach, frei und quelloffen.** Am nächsten kommt der PoE Upgrade Checker. Ein Overlay, das nur „Upgrade ja oder nein“ sagt, wäre der fünfte Nachbau.
2. **Eine Lücke bleibt:** Kein gelesenes Werkzeug stellt Ausrüstung, Gem-Stufen, Support Gems und Passivpunkte in eine gemeinsame, nach Nutzen sortierte Liste. Genau dafür hat der Planer die Rechnungen schon.
3. **Das Marktfenster im Spiel** (seit 0.5 mit Schnellsuche, in 1.0 überarbeitet) hat je Angebot „Copy Item“. Damit lässt sich ein Angebot messen, ohne die Handelsseite oder den Bildschirm zu lesen.
4. **Eigene Abfragen der Handelsseite sind formal nicht erlaubt**, auch wenn fast alle Werkzeuge es tun. Path of Building 2 hat dafür eine eigene Freigabe von GGG, die es öffentlich nicht gibt.

## GGGs Regeln

Quelle: https://www.pathofexile.com/developer/docs (gelesen am 25. Dezember 2026). Der Abschnitt über Makros und Overlays wurde laut Änderungsliste mit 3.30.0 am 12. November 2026 neu formuliert.

- Auslöser: „Macros must be invoked manually by the user“. Zeitgeber, Dateiänderungen und Bildschirminhalte sind als Auslöser ausgeschlossen (sinngemäß).
- Eine Taste, eine Handlung: „The resulting function may only perform one action that interacts with the game“.
- Lesen: „Reading from the screen or clipboard may only be performed once per manual key press.“
- Offenheit: „You may only read this information as long as the user is aware of what you are doing with that data.“
- Eingriff in Spiel oder Spieldateien: „Creation or use of these type of applications will result in immediate account termination.“
- Nicht dokumentierte Schnittstellen: „Requests for access to any other internal website APIs or in-game resources will be denied.“ und „It is against our Terms of Use (section 7i) to reverse-engineer endpoints outside of this documentation.“
- Neue OAuth-Anwendungen: „We are currently unable to process new applications.“
- Die Referenz (`/developer/docs/reference`) kennt keinen Endpunkt für Item-Angebote in PoE2, die Liste der Rechte (`/developer/docs/authorization`) keines mit „trade“.

Nutzungsbedingungen, Klausel 7 (https://www.pathofexile.com/legal/terms-of-use-and-privacy-policy): 7.2 kein Verändern des Clients auch durch Dritt-Werkzeuge, 7.3 keine automatische Software, 7.5 keine Verbindung zu den Servern mit anderer Software, 7.6 „Use any data gathering and extraction tools or software to extract information from the Website“. Dem Wortlaut nach trifft 7.6 auch Werkzeuge, die Angebote aus der offenen Seite lesen, also die Browser-Erweiterungen und ein eigenes Handelsfenster mit einer Zeile je Angebot.

Aussagen von Mitarbeitern: Es gibt weder eine Zusage noch ein Verbot für Overlays. CoryA_GGG, 15. Dezember 2024 (https://pathofexile.com/forum/view-thread/3637217): „we are unable to guarantee if a tool is allowed or would remain allowed in the future.“ Ein Nutzer berichtet dort eine Sperre nach einem Monat mit einem Overlay; das ist nicht belegt.

Eine offizielle Aussage zur Nutzung von `/api/trade2` durch Dritte wurde nicht gefunden.

## Handel in PoE2 1.0

- Im Spiel gibt es das Fenster „Trade Market“. Es öffnet sich mit `/`. Umschalt+Alt+Klick auf ein Item öffnet es mit den Werten dieses Items als Filter (https://outputlag.com/guides/path-of-exile-2-price-check-trade-site-exiled-exchange-2/, https://pathofexile2-wiki.wiki/equipment/path-of-exile-2-trade).
- Patch Notes 1.0.0 (Textfassung https://github.com/jackietieu/path-of-exile-2-1.0-patch-notes-en, Zeilen 1045 bis 1047): die Schnellsuche lässt selten genutzte Filter weg, das Suchfeld hat beim Öffnen den Fokus, und Enter sucht, einzelne Filter lassen sich an- und abschalten.
- Es hat dieselben Filtergruppen wie die Webseite und sucht in denselben Angeboten (outputlag). Eine gewichtete Suche im Spiel ist nirgends belegt.
- **„Copy Item“ im Marktfenster** schreibt den vollen Item-Text in die Zwischenablage, ohne Strg+C (ExileLens, `README.md` und `docs/MARKET_COPY_ITEM_HANDOFF.md`). Noch nicht selbst geprüft; ob der Preis mitkopiert wird, ist offen.
- Gekauft wird mit „Secure Item“ oder „Travel to Hideout“: Man landet beim Verkäufer, das Stück ist markiert. Die Quellen nennen den Knopf verschieden.
- Zugang: Ange, Akt 4 (Fextralife).

## Vergleichbare Werkzeuge

### Mit Bezug zum Build

| Werkzeug | Stand | Woher der Build | Was es zeigt | Handel |
|---|---|---|---|---|
| [PoE Upgrade Checker](https://github.com/ets-public/poe2-upgrade-checker) | 66 Sterne, GPL-3.0, Electron, seit Oktober 2026, täglich gepflegt | PoB-Code, pobb.in, gespeicherte PoB-Datei | F2 auf ein Item: Urteil in Worten, Punkte, Schaden und EHP in Prozent, Warnung bei Resistenzen, Spirit, Tempo; Runen, Anoints, Karten, Preise, Kampagnen-Route | sucht selbst auf der Handelsseite, „Where to spend“: Nutzen je Divine und Slot |
| [ExileLens](https://github.com/arewoz/ExileLens) | 47 Sterne, MIT, Python, Windows | PoB2 muss installiert sein | Umschalt+C: Upgrade, Downgrade, Sidegrade oder „UNCERTAIN“; „Analyze Build“ als Versuch | fragt die Handelsseite nie, öffnet eine gewichtete Suche im Browser, misst „Copy Item“ im Markt und auf der Seite |
| [ePOE](https://epoe.io) | geschlossen, Konto nötig, Windows, Linux, macOS | poe.ninja, PoB-Ordner, Sitzung | „+N%“ je Angebot, „improvement per Exalted“ | sucht selbst, „Buy Now“ mit Sitzung |
| [PoE2 Build Companion](https://github.com/Manu-Zaser/poe2-build-companion) | 1 Stern, MIT, Electron | PoB2, poe.ninja, Code | Alt+D: besser, schlechter, Tausch, je Slot; MCP-Server | sucht anonym („count“ statt gewichtet), 30 Angebote je Slot |
| [PoE2 Trade Compare](https://poe2k.com/db/tools/poe2-trade-compare), [PoE2 Valuator](https://poe2val.com/) | Browser-Erweiterungen | PoB-Code oder Link | Änderung von Schaden, EHP, Leben, Resistenzen unter jedem Angebot der Handelsseite | rechnen auf der offenen Seite, stellen keine eigenen Anfragen |
| [PoB2 „Trader“](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) | im Planer selbst | der offene Build | gewichtete Suche aus der Messung jedes Mods, Aufschlüsselung in Prozent je Angebot | eigene Freigabe von GGG (`account:trade` in `PoEAPI.lua`) |

### Ohne Bezug zum Build

- [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) (1.400 Sterne, MIT): Strg+D fragt den Preis ab, das Fenster schließt sich, wenn die Maus es verlässt; Strg+Alt+D hält es offen; Umschalt+Leertaste öffnet das Overlay.
- [ExileKit](https://github.com/Rakuraihs/exilekit) (MIT, Rust und Tauri 2, Windows): derselbe Aufbau wie unsere App. Tasten sind nur aktiv, solange das Spiel vorn ist. Strg+Alt+C heftet den Tooltip im Spiel fest, darum ist einfaches Strg+C der Standard (Pull Request 25).
- [PoE2 Overlay](https://github.com/andre-lund/poe2-overlay) (GPL-3.0, Tauri 2, KDE Wayland): zeigt, dass Linux unter Wayland einen eigenen Weg braucht (`wlr-layer-shell`).
- Sidekick, PoE Overlay II, XileHUD, Exile-UI: Preise, Karten, Crafting. Für uns kein Vorbild.

### Aus anderen Spielen

- [Pawn](https://www.curseforge.com/wow/addons/pawn) (World of Warcraft): ein grüner Pfeil am Item genügt, die Zahl steht daneben.
- [Raidbots](https://support.raidbots.com/article/59-droptimizer-how-does-it-work): zeigt den Gewinn in Prozent je Item, prüft Ringe an beiden Plätzen und nennt alles innerhalb von 0,1 % gleichwertig ([Top Gear](https://support.raidbots.com/article/61-top-gear-sidegrades)).

## Was wir übernehmen

- Das Urteil in einem Wort, dann zwei Zahlen (Schaden, Überleben), dann höchstens zwei Warnungen. Alles Weitere erst auf Wunsch (PoE Upgrade Checker, Pawn).
- Eine verlorene Resistenz oder ein fehlendes Attribut schlägt jeden Schadensgewinn (PoE Upgrade Checker).
- „Unsicher“ ist ein eigenes Urteil mit Grund, kein schwaches Upgrade (ExileLens).
- Beide Ringplätze, der bessere zuerst (alle).
- Das Kärtchen geht von selbst, wenn die Maus weitergeht; eine zweite Taste heftet es fest (Exiled Exchange 2).
- Tasten nur, solange das Spiel vorn ist (ExileKit). Einfaches Strg+C statt der erweiterten Kopie (ExileKit).
- Eine Seite beim ersten Start sagt genau, was gelesen wird (ExileLens).
- Der Preis steht neben dem Nutzen (PoE Upgrade Checker, ePOE). Deren Zahl „Nutzen je Währung“ übernehmen wir nicht: Unsere Regel vom 3. Dezember lässt Preise in keine Rechnung.

## Was wir weglassen

Preisprüfung, Währungskurse, Karten-Warnung, Loot-Filter, Verkaufshilfe, Kaufmeldungen. Das können Exiled Exchange 2, Sidekick und der PoE Upgrade Checker gut, und nichts davon beantwortet „was macht mein Build besser“.

## Lizenzen

Kein fremder Code wird übernommen. PoE Upgrade Checker und PoE2 Overlay sind GPL-3.0 und nur als Verhalten studiert. ExileLens, ExileKit und PoE2 Build Companion sind MIT; auch dort gilt: eigene Umsetzung, Nennung im README, wenn ein Weg übernommen wird. PoB2s Code läuft wie bisher unverändert zur Laufzeit.

## Offen

- Kopiert „Copy Item“ im Markt den Preis mit? (Test im Spiel, eine Minute)
- Rechnet die App weiter, wenn das Spiel sie verdeckt? (WebView2 drosselt verdeckte Fenster, und Tauris Schalter `background_throttling` wirkt unter Windows nicht; Test am PC des Auftraggebers)
- Nimmt ein Klick auf ein Overlay-Fenster dem Spiel die Tastatur? (Tauri setzt nur `WS_EX_NOACTIVATE`; Test am PC des Auftraggebers)
- Zahl der Nutzer und Bewertungen der Browser-Erweiterungen (die Seiten der Stores ließen sich nicht lesen).
