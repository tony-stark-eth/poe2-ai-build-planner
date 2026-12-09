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

## Belegt (Recherche 9. Dezember)

- **Grenze 250 Zeichen.** GGGs Patch Notes 0.5.0: „Increased the maximum character limit of search textboxes to 250 characters.“ (gelesen über poe2db, Seite `Version_0.5.0`, 9. Dezember). Die Patch Notes 1.0.0 ändern daran nichts. Davor waren es 48 Zeichen (Vorschlag im offiziellen Forum, Thread 3855389, September 2025). Leerzeichen zählen mit. `VENDOR_SEARCH_LIMIT = 250` mit dieser Quelle.
- **Treffer auf den erweiterten Text.** Ebenfalls 0.5.0: „Searching by an item's text will now match the advanced description format.“ Die Suche sieht also auch den Text der erweiterten Ansicht (Alt).
- **Nur englisch.** 1.0.0 erlaubt englische Suchbegriffe in anderen Sprachen nur für die Passivbäume, nicht für Items. Der Satz „nur mit englischem Spiel“ bleibt.

## Unbestätigt

- **Syntax: keine Quelle von GGG, aber gelebte Praxis.** Das quelloffene Werkzeug poe.re (https://github.com/veiset/poe.re, `poe2/src/pages/vendor/VendorResult.ts`, zuletzt gepflegt am 8. Dezember 2026, Lizenz AGPL-3.0) erzeugt Händler-Suchen für PoE2 so:
  - Jedes Stück steht in Anführungszeichen. Ein Leerzeichen zwischen zwei Stücken heißt „und“, `|` in einem Stück „oder“.
  - In einem Stück gilt ein regulärer Ausdruck mit `.`, `+`, `*`, `\d`, `[...]`, `(...)`, `\b`, `^` und `$` (`^`/`$` je Textzeile des Items, z. B. `"^\+.*ills$"`).
  - Getroffen werden auch die Kopfzeilen des Item-Texts: `Item Class: …` (`"s: (gl|boo)"`), `Rarity: …` (`"y: r"`), `Requires: Level …` (`"s: level (\d{1,2})\b"`) und `Item Level: …`.
  - Laufgeschwindigkeit zum Beispiel als `"(20|30)% i.+mov"`, Leben als `"\d.+m life"`.
- **Folge für den Plan.** Wir schreiben eigenen Code (AGPL-Code wird nicht übernommen) und nutzen nur diese Teilmenge. Ein Stück je gewünschtem Mod mit `|` verbunden, optional ein zweites Stück für die Item-Klasse der Waffe. Die Stücke entstehen aus PoB2s Mod-Text zur Laufzeit.
- **Händlerfenster.** Das Werkzeug ist ausdrücklich für Händler gemacht. Die Abnahme im Spiel prüft es trotzdem einmal.

## Abnahme

1. Der Auftraggeber fügt eine erzeugte Zeichenkette bei einem Händler in Akt 1 ein: Die passenden Stücke leuchten, nichts wird abgeschnitten. Erst danach Merge.
2. Unit-Tests: Budget nie überschritten, Reihenfolge nach Priorität, gleiche Eingabe gleiche Ausgabe, frei von Uhr und Locale (der bestehende Scan über `app/src/guide/` gilt).
3. Ohne Option byte-gleiche Leitfäden (Test wie bei `playerLevel`).

## Entscheidungen des Auftraggebers (9. Dezember)

- **Auch Ungemessenes, als benannte Annahme.** Laufgeschwindigkeit auf Stiefeln und ähnliche Dinge beim Leveln, die die Engine nicht misst, dürfen in die Suche. Sie stehen als feste Liste des Planers in `vendor-search.ts` (Stat-Kennung, nicht Item-Text; der Text kommt zur Laufzeit aus PoB2), kommen nach den gemessenen Prioritäten ins Budget, und der Leitfaden nennt sie unter „Assumptions“ als Annahme des Planers.
- **Zeitpunkt: nach dem Start.**
