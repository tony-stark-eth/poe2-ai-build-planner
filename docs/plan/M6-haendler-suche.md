# M6: Händler-Suche im Leitfaden

Status: geplant für nach dem Start (M6). Entscheidungen des Auftraggebers vom 9. Dezember siehe unten.

## Ziel

Beim Leveln, vor allem in den ersten Akten, zeigt der Leitfaden je Schritt eine kurze Zeichenkette für das Suchfeld der Händler. Der Spieler fügt sie ein, und der Händler hebt die Stücke hervor, die zum Build passen. Anlass: ein Video-Guide macht das so (Hinweis des Auftraggebers, 9. Dezember).

## Woher die Zeichenkette kommt

- Nur aus Daten, die der Leitfaden schon hat: `gearPlan` jedes Schritts (`GearPlanMod.text` ist PoB2s Item-Text des Mods, `GearPlanPiece.base` die Basis) und `gearPriorities` (`app/src/guide/gear.ts`). Kein Engine-Aufruf, keine neue Zahl.
- Reine Funktion `vendorSearch(step, limit)` in `app/src/guide/vendor-search.ts`. Sie füllt das Zeichenbudget in der Reihenfolge der Prioritäten: Ziffern, Vorzeichen und Platzhalter aus dem Mod-Text entfernen, ein unterscheidendes Stück wählen und mit `|` verbinden. Zu viele Treffer schaden nicht, darum einfache Stücke statt eines klugen Minimierers.
- Dazu die Waffenart des Builds, wenn das Budget reicht.
- Kein Mod-Text, keine Basis und kein Item-Name im Repository. Die Stücke entstehen zur Laufzeit aus PoB2. Tests nutzen erfundene Zeilen.
- Ein Leitfaden für ein Build mit eigenen Items hat keinen Gear-Block und darum keine Suche.

## Wo sie erscheint

- Als Anzeige-Eingabe wie `playerLevel`: `guideBlocks(guide, { vendorSearch: true })`. Ohne die Option sind Blöcke, Text und PDF byte-gleich, `GUIDE_FORMAT` bleibt. Nur die Schritte der Kampagne zeigen sie.
- Im Dialog mit einem Knopf „Copy“, in Text und PDF als Zeile „Vendor search: …“.
- `get_guide` liefert sie je Schritt mit, wenn sie angefragt wird.
- Ein Satz sagt, dass die Suche nur mit englischem Spiel funktioniert.

## Unbestätigt (nicht aus dem Gedächtnis festlegen)

- Ob das Suchfeld der Händler in PoE2 reguläre Ausdrücke annimmt, mit welcher Syntax (`|`, Anführungszeichen, `!`) und wie viele Zeichen es fasst. Werkzeuge anderer zeigen, dass es geht, aber Grenze und Syntax sind hier nicht belegt. Wiki-Scraping ist nicht erlaubt.
- Die Grenze wird eine Konstante mit Quelle, erst nach dem Test im Spiel.

## Abnahme

1. Der Auftraggeber fügt eine erzeugte Zeichenkette bei einem Händler in Akt 1 ein: Die passenden Stücke leuchten, nichts wird abgeschnitten. Erst danach Merge.
2. Unit-Tests: Budget nie überschritten, Reihenfolge nach Priorität, gleiche Eingabe gleiche Ausgabe, frei von Uhr und Locale (der bestehende Scan über `app/src/guide/` gilt).
3. Ohne Option byte-gleiche Leitfäden (Test wie bei `playerLevel`).

## Entscheidungen des Auftraggebers (9. Dezember)

- **Auch Ungemessenes, als benannte Annahme.** Laufgeschwindigkeit auf Stiefeln und ähnliche Dinge beim Leveln, die die Engine nicht misst, dürfen in die Suche. Sie stehen als feste Liste des Planers in `vendor-search.ts` (Stat-Kennung, nicht Item-Text; der Text kommt zur Laufzeit aus PoB2), kommen nach den gemessenen Prioritäten ins Budget, und der Leitfaden nennt sie unter „Assumptions“ als Annahme des Planers.
- **Zeitpunkt: nach dem Start.**
