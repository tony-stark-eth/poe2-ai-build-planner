# Planer gegen bestehende Guides für 0.5.5 (Stand 2. Dezember 2026)

Fazit vorweg: Bei der Qualität eines einzelnen Top-Guides gewinnen die Ersteller. Wir gewinnen bei der Breite: jede Klasse, jedes Level, jeder Skill, nachgerechnet. Ein Desktop-Produkt mit Claude Desktop als Berater ist die stärkste Nische.

## Was es gibt

**Von Menschen geschriebene Guides (der Maßstab)**
- Mobalytics, Builds und Tier-Listen für 0.5.5: https://mobalytics.gg/poe-2/builds, https://mobalytics.gg/poe-2/tier-list
- Mobalytics, Schritt-für-Schritt-Leveling, zum Beispiel: https://mobalytics.gg/poe-2/builds/deadrabbit-crossbow-lich
- Mobalytics, Kampagnen-Checkliste 0.5: https://mobalytics.gg/poe-2/guides/0-5-campaign-checklist-stats-rewards-skillpoints-and-more
- Mobalytics, `.build`-Dateien für den Planer im Spiel: https://mobalytics.gg/poe-2/guides/build-files
- Maxroll, Leveling-Guide für den Ligastart (Stand April 2025, also älter): https://maxroll.gg/poe2/getting-started/comprehensive-league-start-leveling-guide
- Maxroll, eigener Planer mit Builds aus der Community: https://maxroll.gg/poe2/news/maxroll-and-community-builds-added-to-the-poe2planner
- Domistae, Leveling-Guide (Fan-Seite): https://domistae.github.io/poe2-leveling/poe2_leveling_guide.html
- poebuilds.cc, Sammlung für 0.5.5: https://www.poebuilds.cc/poe2

**Der Planer im Spiel (seit 0.5)**: lädt `.build`-Dateien und zeigt dann den Baum des Guides im Spiel. Er rechnet nichts und erfindet keine Builds. Hintergrund: https://frvr.com/blog/path-of-exile-2s-build-planner-was-designed-for-new-and-old-players-alike-as-ggg-simply-admits-builds-are-hard-to-follow-in-our-game/

**KI-Werkzeuge**
- POE2Builds: 38 von Hand gepflegte Builds, die KI hilft bei der Ausrüstung: https://www.producthunt.com/products/poe2builds
- poe2genie, KI-Vorschläge zu einem eigenen Build: https://poe2genie.duckdns.org/
- AI PoE2 Skills Planner (Januar 2025, wohl veraltet): https://www.producthunt.com/products/ai-poe2-skills-planner/launches

Keines dieser Werkzeuge rechnet komplette Builds mit PoB2 aus. Das habe ich nur bei uns gefunden.

## Wo wir besser sind
- **Jede Kombination**: Klasse, Startlevel und Wunsch-Skill frei wählbar. Guides gibt es nur für das Meta, also ein paar Dutzend Builds.
- **Jede Zahl ist nachgerechnet**: PoB2 rechnet jeden Schritt, auch mit angenommener Ausrüstung. Guides beschreiben oft nur das fertige Build.
- **Auf deinen Stand zugeschnitten**: „Ich bin Level 40, was jetzt?“ beantwortet ein Guide nur grob.
- **Export ins Spiel**: Unser `.build` für den Planer im Spiel funktioniert gleich wie der Export von Mobalytics.

## Wo die Guides besser sind
- **Erfahrung**: Boss-Tipps, Laufwege, Crafting, das Gefühl für den Build. Das kann die Engine nicht.
- **Vertrauen**: Bekannte Ersteller wie Fubgun und die Ladder sind ein Beleg. Unser Ergebnis ist eine Rechnung.
- **Ausrüstung**: Guides nennen echte Uniques und Preise. Unsere Ausrüstung ist nur angenommen.
- **Tempo nach dem Patch**: Bei 1.0 haben die Ersteller am ersten Tag Guides. Unser PoB2 bekommt die neuen Gems erst um den 17. Dezember.

## Desktop mit Claude Desktop
Die stärkste Idee: Claude erklärt und berät, die Engine rechnet. Fragen wie „warum dieser Knoten?“, „was wenn ich Skill X spiele?“ oder „lohnt sich dieses Item?“ beantwortet Claude mit echten Zahlen. Das kann kein Guide und keines der KI-Werkzeuge oben. Die Bausteine dafür (MCP-Server, Engine, Leitfaden) haben wir schon. Ein Risiko: Die Zielgruppe schrumpft auf Spieler mit Claude Desktop.
