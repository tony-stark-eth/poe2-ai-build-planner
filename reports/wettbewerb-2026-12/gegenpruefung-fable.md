# Gegenprüfung: Planer gegen Guides, und die vier Lücken (3. Dezember 2026)

Geprüft wurden `vergleich-guides-0.5.5.md` und `luecken-schliessen.md`. Alle Aussagen unten stammen aus eigenen Abrufen vom 3. Dezember 2026 (Webseiten, GitHub-API). Status je Aussage: **bestätigt**, **falsch**, **teilweise** oder **ungeprüft**. Was eine Seite mit 403 oder Bot-Prüfung verweigert hat, steht als ungeprüft da; umgangen wurde nichts.

## 1. Urteil vorweg

**Weitermachen lohnt sich, aber nicht mit Claude Desktop im Zentrum.** Die App hat genau einen Vorsprung, den ich bei keinem anderen Werkzeug gefunden habe: ein gerechnetes Build samt Level-Leitfaden für jede Klasse, jeden Skill und jedes Level, ohne Einrichtung und ohne Sprachmodell. Dieser Vorsprung liegt in der App. Die Nische „Sprachmodell plus echte PoB2-Zahlen“ ist dagegen die am dichtesten besetzte im ganzen Feld: mindestens neun freie Projekte und ein gehosteter Dienst mit GGG-Freigabe. Claude gehört als Berater obendrauf, nicht in die Mitte.

Die drei wichtigsten Korrekturen:

1. **„PoB2-Rechnung habe ich nur bei uns gefunden“ ist falsch.** Der Vergleich lässt die ganze Klasse der MCP-Werkzeuge aus, die die eigene Marktanalyse schon nennt. Sie ist seither gewachsen (Abschnitt 4).
2. **Der OAuth-Import ist derzeit nicht machbar.** GGG schreibt auf der Entwicklerseite: „We are currently unable to process new applications.“ Das zweite Dokument empfiehlt die Anmeldung, ohne das zu erwähnen.
3. **Guides decken nicht „ein paar Dutzend Builds“ ab, sondern Hunderte**, und sie kommen seit Juni per Abo direkt ins Spiel, auch auf Konsolen. Der Maxroll-Leitfaden ist nicht von April 2025, sondern vom 8. September 2026.

## 2. Faktencheck `vergleich-guides-0.5.5.md`

| Aussage | Status | Beleg und Anmerkung |
|---|---|---|
| Mobalytics hat Builds und Tier-Listen für 0.5.5 | ungeprüft | Alle fünf Mobalytics-Links antworten automatischen Abrufen mit 403. Dass die Seiten existieren, zeigen nur Suchtreffer ([Builds](https://mobalytics.gg/poe-2/builds), [Community-Builds](https://mobalytics.gg/poe-2/community-builds)). Zahl der Builds und Patch-Stand konnte ich nicht lesen. |
| Mobalytics, Leveling Schritt für Schritt (Link „deadrabbit-crossbow-lich“) | ungeprüft | 403, und die Suche fand diese Seite nicht. Den Link bitte von Hand öffnen. |
| Mobalytics, Kampagnen-Checkliste 0.5 | ungeprüft | 403. |
| Mobalytics bietet `.build`-Dateien | bestätigt (über Suchausschnitt) | Die Anleitung beschreibt einen Knopf „Download Build File“ im Abschnitt „Build Planner Export“ jedes Guides; je Variante eine eigene Datei ([Mobalytics](https://mobalytics.gg/poe-2/guides/build-files)). |
| Maxroll-Leveling-Guide „Stand April 2025, also älter“ | **falsch** | Die Seite nennt als letzte Aktualisierung den 8. September 2026 für 0.5.5. Im April 2025 wurde sie zuerst geschrieben ([Maxroll](https://maxroll.gg/poe2/getting-started/comprehensive-league-start-leveling-guide)). |
| Maxroll hat einen eigenen Planer mit Community-Builds | bestätigt, Link veraltet | Der verlinkte Artikel ist vom 15. Dezember 2024. Der Planer hat Level-Schritte, Varianten und bewertete Community-Builds ([Ankündigung](https://maxroll.gg/poe2/news/announcing-the-maxroll-poe2planner-alpha)). Aktueller und wichtiger: Maxroll listet **63 Build-Guides für 0.5.5**, zuletzt geändert am 2. Dezember 2026 ([Maxroll Build Guides](https://maxroll.gg/poe2/build-guides)). |
| Domistae, Leveling-Guide (Fan-Seite) | bestätigt | Checkliste für die Akte I bis IV in 0.5.5, nach eigener Angabe mit KI-Hilfe erstellt und von der Community geprüft ([Domistae](https://domistae.github.io/poe2-leveling/poe2_leveling_guide.html)). |
| poebuilds.cc, Sammlung für 0.5.5 | bestätigt, Folgerung fehlt | Ein Verzeichnis von **529 Builds** für 0.5.5, meist YouTube-Videos mit Links zu Mobalytics, Maxroll, poe.ninja und pobb.in; eine Auswahl „1.0 Conquerors“ ist schon vorbereitet ([poebuilds.cc](https://www.poebuilds.cc/poe2)). |
| Der Planer im Spiel lädt `.build`-Dateien, rechnet nichts und erfindet keine Builds | bestätigt, unvollständig | GGG: „Editing or creating builds within Path Of Exile 2 is currently not supported.“ ([GGG, Dateiformate](https://www.pathofexile.com/developer/docs/game)). Es fehlt der zweite Weg: „The simplest way to use the Build Planner is to subscribe to a build via the pathofexile2.com website.“ Seit Juni 2026 können Guide-Seiten einen Abo-Knopf anbieten; abonnierte Builds aktualisieren sich selbst und erreichen auch Konsolen ([PCGamesN, 24. Juni 2026](https://www.pcgamesn.com/path-of-exile-2/build-import-subscriptions)). GGG liefert bewusst keine eigenen Builds ([FRVR, 12. Mai 2026](https://frvr.com/blog/news/path-of-exile-2-build-planner-will-never-include-official-ggg-builds/)). |
| FRVR-Artikel als Hintergrund | bestätigt | Artikel vom 14. Mai 2026 ([FRVR](https://frvr.com/blog/path-of-exile-2s-build-planner-was-designed-for-new-and-old-players-alike-as-ggg-simply-admits-builds-are-hard-to-follow-in-our-game/)). |
| POE2Builds: 38 von Hand gepflegte Builds, KI hilft bei der Ausrüstung | bestätigt | Die Seite selbst nennt oben „85 published builds“ und weiter unten „38 Curated Builds“. Der KI-Ausrüstungsplaner zeigt laut eigener FAQ noch Beispieldaten ohne Marktanbindung; der Kopf nennt Patch 0.5.4 ([poe2builds.ai](https://poe2builds.ai/), [Product Hunt](https://www.producthunt.com/products/poe2builds)). |
| poe2genie, KI-Vorschläge zum eigenen Build | ungeprüft | Die Adresse ließ sich nicht auflösen (DNS-Fehler). Ein Suchtreffer beschreibt die Seite als kostenlosen „build & trade companion“ mit Item-Suche und KI-Assistent ([poe2genie](https://poe2genie.duckdns.org/)). |
| AI PoE2 Skills Planner (Januar 2025, wohl veraltet) | bestätigt | Start am 14. Januar 2025, 11 Stimmen ([Product Hunt](https://www.producthunt.com/products/ai-poe2-skills-planner/launches)). Die Seite antwortet noch, zeigt aber ohne JavaScript nur den Titel. |
| „Keines dieser Werkzeuge rechnet komplette Builds mit PoB2 aus. Das habe ich nur bei uns gefunden.“ | **falsch** in dieser Breite | Für die drei genannten Werkzeuge stimmt es. Es gibt aber mindestens neun Projekte, die ein Sprachmodell an den echten PoB2-Rechenkern hängen (Abschnitt 4). Richtig bleibt: Keines davon ist eine fertige App mit Baum, Suche und Leitfaden, und alle brauchen Handarbeit bei der Einrichtung. |
| „Guides gibt es nur für das Meta, also ein paar Dutzend Builds“ | **falsch** | 63 bei Maxroll, 529 Einträge bei poebuilds.cc, dazu Mobalytics. Richtig ist nur: Kein Guide passt sich an *mein* Level und *meinen* Wunsch-Skill an. |
| „Unser `.build` funktioniert gleich wie der Export von Mobalytics“ | ungeprüft | Die eigene README sagt „not yet tested in the game“, und der Punkt ist in `task_plan.md` offen. Bis zum Test im Spiel ist das eine Hoffnung. |
| PoB2 bekommt die neuen Gems erst um den 17. Dezember | teilweise | Siehe Abschnitt 3, letzte Zeile: Die Geschichte ergibt eine Spanne vom 13. bis 17. Dezember. |
| Bausteine (MCP-Server, Engine, Leitfaden) haben wir schon | bestätigt | Auf `origin/main` vorhanden; `task_plan.md` nennt die Pull Requests 56, 57, 67 und 71. Die Abnahme mit Claude Desktop unter Windows ist noch offen. |

## 3. Faktencheck `luecken-schliessen.md`

| Aussage | Status | Beleg und Anmerkung |
|---|---|---|
| Das Wiki steht unter CC BY-NC-SA 3.0 | bestätigt (nur über Suchausschnitt) | Die Suche zeigt für die Disclaimer-Seite „CC BY-NC-SA 3.0“ und für die Copyright-Seite „Attribution-NonCommercial-ShareAlike 3.0 Unported“ ([Disclaimer](https://www.poe2wiki.net/wiki/Path_of_Exile_2_Wiki:General_disclaimer), [Copyrights](https://www.poe2wiki.net/wiki/Path_of_Exile_2_Wiki:Copyrights)). Die Seiten selbst konnte ich nicht lesen: Das Wiki stellt automatischen Abrufen eine Bot-Prüfung (Anubis) in den Weg. |
| „Bilder des Spiels sind ausgenommen“ | ungeprüft | Aus demselben Grund. poe2db nennt für sich dieselbe Lizenz und nimmt Grafiken als GGGs Eigentum aus ([poe2db](https://poe2db.tw/us/General_disclaimer)); das ist aber eine andere Seite. |
| poe.ninjas API ist für die Website da und kein Produkt | bestätigt (über Suchausschnitte) | Laut Suchausschnitt der Doku: Unterstützt sind die Wirtschafts-Endpunkte, ohne Versionierung und ohne Zusage; Builds, Profile, Charaktere und PoB-Endpunkte sind intern. Die deutsche Fassung nennt als Grund die Privatsphäre von Spielern ([poe.ninja](https://poe.ninja/docs/api)). Ein fremdes Projekt zitiert dieselbe Regel und ruft die Builds-Endpunkte deshalb nie auf ([DaAwesomePwner](https://github.com/DaAwesomePwner/PathOfBuilding-MCP)). |
| Desktop-Apps sollen über ein eigenes Backend gehen und Cache-Header beachten | ungeprüft | Die Seite antwortet mit 403, und kein Suchausschnitt enthielt diesen Teil. |
| „Preise gibt es bei poe.ninja, mit derselben Einschränkung wie oben“ | teilweise | Die Einschränkung ist nicht dieselbe. Preise liegen in der Wirtschafts-API, und die ist der unterstützte Teil. Ladder-Daten liegen in der Builds-API, und die ist ausdrücklich intern. Ob die Wirtschafts-API PoE2 abdeckt, konnte ich nicht lesen; Savecraft und ein MCP-Server nutzen sie dafür ([Savecraft](https://savecraft.gg/poe2), [sergeyklay](https://github.com/sergeyklay/poe2-mcp-server)). |
| GGGs OAuth-API hat keinen Zugang zur Handelssuche | bestätigt | Die Referenz kennt Profil, Item-Filter, Ligen, Charaktere, Truhen und die Währungsbörse, aber keinen Handels- oder Preis-Endpunkt ([GGG, Referenz](https://www.pathofexile.com/developer/docs/reference)). Die Währungsbörse liefert nur Stunden-Zusammenfassungen, auch für PoE2. |
| Die Handelsseite geht nur über den Sitzungs-Cookie | teilweise | Die Quelle ist ein Issue in einem Projekt ohne Sterne; es sagt genauer: Cookie oder ohne Anmeldung mit niedrigeren Grenzen ([Issue 330](https://github.com/coreydeli/path-of-upgrading/issues/330)). Wichtiger ist GGGs eigene Regel: Zugriff auf interne Website-APIs wird abgelehnt, und das Nachbauen nicht dokumentierter Endpunkte verstößt gegen die Nutzungsbedingungen ([GGG, Richtlinie](https://www.pathofexile.com/developer/docs/index)). |
| PoB2 kennt die Uniques mit ihren Werten | bestätigt, mit Einschränkung | PoB2 0.20.0 schreibt selbst: „Add new 0.5 Uniques with support for some of them“ ([Release 0.20.0](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/tag/v0.20.0)). Nicht jede Zeile eines Uniques wird gerechnet. |
| Charakter-Import über OAuth „wie PoB2“, braucht eine registrierte App | bestätigt, **entscheidender Teil fehlt** | PoB2 hat OAuth seit 0.16.0 ([Release 0.16.0](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/tag/v0.16.0)). Der Scope `account:characters` gilt auch für PoE2. Aber: „We are currently unable to process new applications.“ ([GGG, Richtlinie](https://www.pathofexile.com/developer/docs/index)). Eine Anmeldeadresse steht nicht mehr auf der Seite. Für eine Desktop-App gilt außerdem: nur „public client“ mit PKCE, Zugangstoken 10 Stunden, Warnhinweis beim Anmelden, keine Schlüssel im Programm ([GGG, Autorisierung](https://www.pathofexile.com/developer/docs/authorization)). |
| Der 1.0-Baum kommt am 11. Dezember | teilweise | Am 11. Dezember startet 1.0 ([Epic Games](https://store.epicgames.com/blog/path-of-exile-2-1-0-release-date-free-to-play-december-11)). GGGs Baum-Export kam bei 0.5 drei Tage vor dem Start; für 1.0 liegt am 3. Dezember noch nichts vor, der letzte Stand ist 0.5.5 vom 4. September ([Commits](https://github.com/grindinggear/poe2-skilltree-export/commits/main)). |
| Claude liest die offiziellen Patch Notes im GGG-Forum | bestätigt (technisch möglich) | Das Forum war automatisch lesbar. Neuester Eintrag: „0.5.5h Patch Notes“ vom 18. November; einen 1.0-Eintrag gibt es noch nicht ([GGG-Forum](https://www.pathofexile.com/forum/view-forum/2212)). |
| Die Abnahme „Hauptskill der Ladder unter den ersten fünf“ steht im Plan | bestätigt | In `task_plan.md`, noch offen. |
| PoB2 bekommt die 1.0-Gems um den 17. Dezember | teilweise | Das ist der langsamste von vier Fällen. Aus PoB2s Veröffentlichungen ([Releases](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases)): |

Wann PoB2 nach einem großen Patch nachzog (Veröffentlichungsdaten von GitHub; die Starttage von 0.2 bis 0.4 habe ich nicht neu nachgeschlagen):

| Patch | Start | Baum in PoB2 | Neue Gems in PoB2 | Uniques |
|---|---|---|---|---|
| 0.2 | 4. April 2025 | 6. April (Tag 2) | 6. April (Tag 2) | teils am Tag 2, ohne Wirkung |
| 0.3 | 29. August 2025 | 30. August (Tag 1) | 2. September (Tag 4) | 2. September |
| 0.4 | 12. Dezember 2025 | 15. Dezember (Tag 3) | 15. Dezember (Tag 3) | Werte am Tag 3 |
| 0.5 | 29. Mai 2026 | 29. Mai (Tag 0) | 4. Juni (Tag 6, „missing 0.5 skill gems“) | 11. Juni (Tag 13) |

Folgerung: Gems kamen nach 2 bis 6 Tagen, also zwischen dem 13. und 17. Dezember. 1.0 ist größer (zwei Klassen, über 60 neue Skills laut [Maxroll](https://maxroll.gg/poe2/news/everything-new-in-path-of-exile-2-1-0)), später ist also möglich. Auch der Baum am Starttag ist kein Naturgesetz: Das gab es nur einmal von vier Malen. Im PoB2-Zweig `dev` gab es zwischen dem 1. Oktober und dem 2. Dezember nur einen Commit; einen sichtbaren Zweig für 1.0 gibt es nicht.

## 4. Was fehlt

### Werkzeuge, die ein Sprachmodell an den echten PoB2-Rechenkern hängen

Stand der GitHub-Daten: 3. Dezember 2026.

| Projekt | Sterne, letzter Stand | Was es kann | Hürde |
|---|---|---|---|
| [exilemoulei/pob4agents](https://github.com/exilemoulei/pob4agents) | 171, heute geändert | Eigener PoE2-Zweig `pob2` (ab 0.5.5): PoB2 ohne Oberfläche für Agenten, Crafting-Wahrscheinlichkeiten, Runen-Rangliste, Resistenzen auffüllen | Installation per Skript; GPL-3.0 |
| [HivemindOverlord/poe2-mcp](https://github.com/HivemindOverlord/poe2-mcp) | 96, 23. November | 38 Werkzeuge, Brücke zu einem laufenden PoB, Vergleich mit Ladder-Spielern; als `.mcpb` für Claude Desktop mit einem Klick | Python nötig; holt Charaktere von poe.ninja, also aus der internen API |
| [DaAwesomePwner/PathOfBuilding-MCP](https://github.com/DaAwesomePwner/PathOfBuilding-MCP) | 0, 30. November | 63 Werkzeuge für PoE1 und PoE2: Was-wäre-wenn, beste nächste Knoten, Items vergleichen, Handels-Links aus PoB2s eigenem Generator, Vergleich mit eingefügten Community-Builds; für 1.0 vorbereitet | PoB2, LuaJIT und Node installieren |
| [zediir/poe2-pob-mcp](https://github.com/zediir/poe2-pob-mcp) | 0, neu seit 29. November | Claude liest und ändert das Build im offenen PoB2-Fenster | Windows, Python |
| [avdergh/poe2-exile-architect](https://github.com/avdergh/poe2-exile-architect) | 8, September | Agent entwirft ein Build für Klasse, Skill und Level; PoB prüft; erzeugt eine Lernseite | für Codex und ähnliche Agenten |
| [juddisjudd/pob-mcp](https://github.com/juddisjudd/pob-mcp), [MaxWilk](https://github.com/MaxWilk/poe2-build-mcp), [zgrummons](https://github.com/zgrummons/pob2-mcp) | 10 (archiviert), 4, 4 | Schon in der Marktanalyse; seit Sommer still | |
| [poe2-agent](https://lib.rs/crates/poe2-agent) | Version 0.5.0 vom 14. April | Gespräch über ein PoB2-Build | eigener OpenAI-Schlüssel |
| [Savecraft](https://savecraft.gg/poe2) | gehostet | MCP-Anschluss für Claude **und ChatGPT**, „nothing to install“, nach eigener Angabe „GGG-approved connecting application“ mit Charakter-Import über OAuth, Preise von poe.ninja. Für PoE1 rechnet ein PoB-Server; für PoE2 (Alpha) steht die PoB2-Rechnung „on the roadmap“ ([PoE-Seite](https://savecraft.gg/poe)) | keine |

Daneben ohne Rechenkern: [sergeyklay/poe2-mcp-server](https://github.com/sergeyklay/poe2-mcp-server) (Preise, Wiki und poe2db als Werkzeuge, also genau der „Kontext“-Teil von Lücke 1), [exile-forge](https://github.com/Y0hark/exile-forge) (Sprachmodell erfindet Builds), [PoE2AI](https://poe2ai.com/) („Launching soon“).

Was daraus folgt:
- „Claude erklärt, die Engine rechnet“ ist kein Alleinstellungsmerkmal. Es ist der Standard dieser Klasse.
- Unser Abstand zu ihr ist echt, aber er liegt woanders: keine Einrichtung außer einem Schalter, ein sichtbarer Baum mit Rückgängig, eine Suche statt gieriger Schritte, `rank_skills` über alle Skills, ein Leitfaden, der zweimal gleich herauskommt.
- Savecraft ist der gefährlichste Nachbar: null Installation, zwei Assistenten, und den OAuth-Zugang, den wir nicht bekommen. Sobald dort PoB2 rechnet, ist „mein echter Charakter mit echten Zahlen im Chat“ dort einfacher als bei uns.
- Die Marktanalyse vom 28. November nennt als größtes PoE2-Projekt eines mit neun Sternen. Das ist überholt.

### Weitere Wettbewerber und Nachbarn

- **poe.ninja exportiert seit dem 29. Mai 2026 jeden Ladder-Charakter als `.build`** (früher Prototyp, Knopf neben dem PoB-Export; die Seite selbst war nicht lesbar, Angabe aus dem Suchausschnitt: [poe.ninja](https://poe.ninja/posts/poe2-build-planner-prototype)). „Spiel, was die Ladder spielt“ geht damit ohne Guide und ohne uns.
- **Leveling-Overlays**: [ExileXP](https://web.poecdn.com/forum/view-thread/3934202) (frei, baut auf Domistaes Leitfaden auf) und ähnliche zeigen die Schritte neben dem Spiel.
- **PoB2 selbst** hat seit 0.16.0 einen Reiter zum Vergleich zweier Builds, OAuth-Import und ein Handelswerkzeug mit Preissortierung ([Release 0.16.0](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/tag/v0.16.0)). Drei unserer Vorschläge bauen also nach, was PoB2-Nutzer schon haben; neu wäre nur die einfache Form für Gelegenheitsspieler.

### Lücken jenseits der vier

1. **Auffindbarkeit.** Guides stehen dort, wo Spieler suchen: YouTube, Mobalytics, Maxroll, poebuilds.cc. Wir haben keinen Kanal, und der Windows-Installer ist unsigniert und löst die SmartScreen-Warnung aus (README). Für Gelegenheitsspieler ist das die höchste Hürde, höher als jede der vier Lücken.
2. **Der Weg ins Spiel ist bei den Guides kürzer.** Abo-Knopf, automatische Updates, Konsolen. Unsere Datei muss von Hand in einen Ordner, nur am PC, und sie ist im Spiel noch ungetestet. Das Format kennt laut GGG keine Meta-Gems ([GGG](https://www.pathofexile.com/developer/docs/game)).
3. **Konsole.** 1.0 erscheint auch für PS5 und Xbox und wird kostenlos. Ein Teil der neuen Gelegenheitsspieler kann eine Desktop-App gar nicht nutzen.
4. **Spielgefühl.** Viele wählen ein Build nach einem Video. Eine Rechnung zeigt nicht, wie sich ein Skill spielt.
5. **Endgame.** Atlas-Baum, Karten-Strategie und Crafting stehen in jedem guten Guide und fehlen bei uns.
6. **Sprache.** Mobalytics gibt es unter anderem auf Deutsch, Französisch, Polnisch und Italienisch; POE2Builds nennt sechs Sprachen. Unsere App ist englisch.
7. **Aktualität nach Hotfixes.** Abonnierte Guides ändern sich im Spiel von selbst. Unsere exportierte Datei bleibt, wie sie war.
8. **Abhängigkeit von einem kleinen Team.** Alles hängt an PoB2 (Gems, Uniques, Genauigkeit), und dort war im Herbst wenig Bewegung.
9. **Nachfrage unbelegt.** Daran hat sich seit der Marktanalyse nichts geändert. Reddit und Discord konnte ich wieder nicht auswerten.

## 5. Die Vorschläge für Claude Desktop, bewertet und gereiht

Maßstab: Nutzen für jemanden, der eine Klasse wählen und spielen will.

| Rang | Vorschlag | Nutzen | Aufwand | Risiko | Urteil |
|---|---|---|---|---|---|
| 1 | **Begründung mit Zahlen** (Dokument 2) | hoch | klein | keins | Zustimmung. Das ist der Kern des Assistenten, und die Daten sind da. |
| 2 | **Eigenes Item einfügen und messen** (neu) | hoch | klein bis mittel | keins | Der Spieler kopiert ein Item im Spiel mit Strg+C und fügt es ein; PoB2 liest den Text, die Engine misst ihn im Slot. Maxroll macht das so ([Maxroll](https://maxroll.gg/poe2/news/announcing-the-maxroll-poe2planner-alpha)). Damit wird „Lohnt sich dieses Item?“ aus Dokument 1 überhaupt erst beantwortbar, ohne OAuth und ohne Handels-API. |
| 3 | **Leitfaden mit Begründung ins Spiel** (neu) | hoch | klein bis mittel | gering | Zuerst den Export im Spiel testen. Dann die Felder `level_interval` und `additional_text` füllen, die das Format je Knoten, Gem und Slot vorsieht ([GGG](https://www.pathofexile.com/developer/docs/game)): „Level 14 bis 18, +4 % Schaden“. Dann steht der gerechnete Plan dort, wo gespielt wird. Die Texte erzeugt die App, nicht das Sprachmodell. |
| 4 | **Beste Builds neu rechnen, sobald PoB2 die Gems hat** (Dokument 2) | hoch in den ersten Wochen | klein | keins | Zustimmung. Kein Claude-Thema, aber die Voraussetzung für alles andere nach dem 11. Dezember. |
| 5 | **Uniques durchrechnen, mit Handels-Link** (Dokument 2) | mittel bis hoch | mittel, Link klein | gering | Zustimmung mit zwei Einschränkungen: PoB2 rechnet nicht jede Unique-Zeile, und die 1.0-Uniques kommen erfahrungsgemäß erst nach etwa zwei Wochen. Den Link kann PoB2s eigener Generator bauen; ein anderes Projekt macht das schon ([DaAwesomePwner](https://github.com/DaAwesomePwner/PathOfBuilding-MCP)). Nur verlinken, nie selbst abfragen. |
| 6 | **Boss-Warnung aus der eigenen Faktendatei** (meine Fassung von `step_context`) | mittel | mittel, Handpflege je Saison | gering | Die Schadensart je Boss in die vorhandene Kampagnen-Datei, dann warnt die App selbst: „Der Boss macht Kälte-Schaden, du hast 40 %.“ Das geht für alle, auch ohne Assistent. |
| 7 | **Vergleich mit einem eingefügten Guide** (Dokument 2) | mittel | mittel | gering | Niedriger als im Dokument, siehe unten. |
| 8 | **Patch Notes erklären** (Dokument 2) | niedrig bis mittel | klein | gering, Lesefehler des Modells | Das Forum ist lesbar. Aber das kann Claude auch ohne uns, und jeder Ersteller liefert am ersten Tag eine Zusammenfassung. Eigenen Wert hätte nur ein Vergleich der beiden Bäume aus der App: „Diese Knoten deines Builds haben sich geändert.“ |
| 9 | **`step_context`: Claude liest das Wiki** (Dokument 2) | mittel | klein | technisch unsicher | Die Wiki-Links sind in Ordnung. Dass Claude die Seite liest, ist fraglich: Mein automatischer Abruf lief in die Bot-Prüfung des Wikis. Mobalytics und poe.ninja antworten mit 403. Maxroll und GGG waren lesbar. |
| 10 | **Abgleich mit der Ladder über poe.ninja** (Dokument 2) | mittel | mittel | **hoch** | Die Daten liegen in genau dem Teil der API, den poe.ninja als intern und aus Gründen der Privatsphäre als gesperrt beschreibt. Ein täglicher Abruf mit Veröffentlichung auf Pages wäre deren Weitergabe. Ohne schriftliche Erlaubnis nicht bauen; ich rechne mit einer Absage. Ersatz ohne Risiko: ein Link auf die passende poe.ninja-Seite. |
| 11 | **Charakter-Import über OAuth** (Dokument 2) | hoch | groß | derzeit nicht möglich | GGG nimmt keine neuen Anwendungen an. Ersatz: Rang 2, und der Umweg über PoB2 (dort importieren, Code bei uns einfügen), der heute schon geht. PoB2s Zugang mitzubenutzen wäre das Auftreten als fremde Anwendung und scheidet aus. |

### Wo ich den Dokumenten widerspreche

- **„Desktop mit Claude Desktop ist die stärkste Nische.“** Nein. Es ist die Nische mit den meisten freien Mitbewerbern und der kleinsten Zielgruppe, und sie passt nicht zum Leser, den die README anspricht. Wer eine Klasse wählen und spielen will, hat meist kein Claude Desktop und richtet keinen MCP-Server ein. Die Stärke ist „ein Tipp, bestes Build, Leitfaden“. Den Assistenten als Zugabe behalten und ihn nicht an Claude binden: Der Server spricht Standard-MCP, Savecraft wirbt mit Claude und ChatGPT. Ob die kostenlose Claude-Stufe lokale MCP-Server zulässt, konnte ich nicht klären ([Anthropic-Hilfe](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)).
- **Empfehlung 1, „Vergleich mit einem eingefügten Guide schafft Vertrauen“.** Er kann das Gegenteil bewirken. Ein Guide-Build trägt echte Endgame-Ausrüstung und eigene Einstellungen in PoB; unseres trägt angenommene. Die Zahl des Guides wird fast immer höher sein, und ein Laie liest daraus „der Planer ist schlechter“. Sinnvoller: das Guide-Build einlesen (geht schon) und sagen, was auf *meinem* Level als Nächstes kommt.
- **Empfehlung 3, „bei GGG eine OAuth-App anmelden“.** Derzeit geschlossen, siehe oben. Als Entscheidung des Auftraggebers bleibt höchstens die Anfrage bei poe.ninja, und auch die nur für Preise, nicht für Ladder-Daten.
- **„Tempo: klein, das meiste ist da.“** Der Aufwand ist klein, die Lücke aber nicht. In der Woche mit dem größten Interesse haben wir einen Baum ohne Zahlen, und die Guides sind da. Das lässt sich überbrücken, nicht schließen.
- **„Laufwege: nur verlinken.“** Zustimmung, und das gilt für alle fremden Texte. Wiki-Text in der App wäre wegen „gleiche Lizenz“ mit der MIT-Lizenz des Projekts nicht vereinbar.

## 6. Urteil zur Wettbewerbsfähigkeit

**Wo die App gewinnt.** Für den Spieler mit einem Wunsch, den kein Guide bedient: ein Skill abseits des Meta, ein Einstieg mitten im Spiel, „was jetzt auf Level 40?“. Dafür habe ich kein zweites Werkzeug gefunden, das ohne Einrichtung ein gerechnetes Build mit Leitfaden liefert. Gegen die MCP-Projekte gewinnt sie bei der Bedienung deutlich.

**Wo sie nicht gewinnt.** Gegen einen guten Guide beim einzelnen Top-Build, beim Vertrauen, am ersten Tag nach einem Patch und auf dem Weg ins Spiel. Und beim Charakter-Import gegen Savecraft und PoB2, solange GGG keine Anwendungen annimmt.

**Das stärkste Argument gegen das Weitermachen.** Für den Gelegenheitsspieler ist die Frage „welches Build?“ am Starttag schon beantwortet: kostenlos, von bekannten Namen, hundertfach, und seit Juni per Abo direkt im Spiel, auch auf der Konsole. GGG hat diesen Weg selbst gebaut und überlässt die Builds ausdrücklich der Community. Wir kommen mit Zahlen erst Tage später, auf angenommener Ausrüstung, über einen unsignierten Installer, und wir können bis heute nicht belegen, dass dieser Spieler eine gerechnete Antwort lieber hätte als die eines Erstellers. Die Projekte mit ähnlichem Versprechen stehen bei 0 bis 171 Sternen. Dem steht dauerhafte Pflege gegenüber: jeder Patch, jede Saison, die Kampagnen-Fakten von Hand, ein Fork, ohne Einnahmen.

**Was ich daraus mache.** Das Argument spricht gegen weiteren Ausbau in die Breite, nicht gegen die Veröffentlichung. Das Teure ist gebaut. Mein Vorschlag:

1. Veröffentlichen wie geplant, Desktop zuerst. Android als Vorschau stehen lassen, nicht weiter polieren.
2. Bis Weihnachten nur die Ränge 1 bis 4.
3. Die Nachfrage billig messen (Downloads, ein Beitrag im GGG-Forum) und vorher eine Schwelle festlegen, unter der Ende Januar Schluss ist.
4. Claude als Zugabe für jeden MCP-fähigen Assistenten führen, nicht als Zentrum.

## 7. Was ich nicht prüfen konnte

- Mobalytics (alle Seiten 403), poe.ninja (alle Seiten 403), poe2wiki.net (Bot-Prüfung), poe2genie (DNS-Fehler), pathofexile2.com und die API-Doku von poe2scout (Inhalt nur mit JavaScript).
- Wie eine Guide-Seite den Abo-Knopf bekommt. GGGs Doku nennt dafür weder Adresse noch Endpunkt noch Scope.
- Reddit und Discord; damit bleibt die Nachfrage unbelegt.
- Ob Claude Desktop in der kostenlosen Stufe lokale MCP-Server erlaubt.
- Den Export im Spiel. Das kann nur der Auftraggeber.
