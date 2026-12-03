# Höchstwert je Widerstand in der Kachel (Design B) und der Haken bei „Typical“

Offener Punkt aus `task_plan.md` (M7): „Höchstwert je Element aus PoB2 in die Widerstandskachel“. Nur Anzeige: keine Rechnung, keine Suche, kein Text des Leitfadens; `GUIDE_FORMAT` (30) und `BEST_RULE_VERSION` (16) bleiben.

## Was der Spieler sieht

- Kachel „niedrigster Widerstand“ (Telefon-Blatt eingeklappt und linke Spalte am Desktop, `data-testid="lowest-resist"`): Name und Wert bleiben wie heute („Lightning resistance“, „-10%“). Neu darunter eine Zeile `lowest-resist-note`:
  - unter dem Höchstwert: „85% under its maximum of 75%“ (Abstand und Höchstwert, beide aus PoB2)
  - am Höchstwert: „At its maximum of 78%“ (zeigt einen angehobenen Höchstwert)
- „All numbers“ (Telefon hochgezogen, Desktop aufgeklappt): die Zeilen Fire, Cold, Lightning, Chaos tragen unter dem Wert dieselbe Zeile „3% under its maximum of 78%“ (`stat-FireResist-note` usw.), nur wenn der Wert unter dem Höchstwert liegt; am Höchstwert keine Zeile.
- Ohne Höchstwert in der Antwort (alte Antwort, PoB2 liefert ihn nicht) erscheint keine Zeile; die App nimmt nie 75 an.
- Gleich für ein Build des Planers und ein Build mit eigenen Items (beide Zahlen kommen aus derselben Antwort).
- Desktop 1280 px: der Haken der gewählten Ausrüstungsstufe in der Zeile „Assumed gear“ steht vor dem Wort wie bei „Off“ und „Damage“, nicht mehr über dem letzten Buchstaben von „Typical“.

## Was es gibt (geprüft)

- Kachel: `LowestResist` in `app/src/ui/StatsBar.tsx` (Z. 71–95, Liste `RESISTS`), eingebunden in `StatsBarWithNumbers`; Zeilen: `Pair` (hat schon `note` mit `counter-note`), Liste `PAIRS` in `app/src/ui/stat-pairs.ts`. CSS `.low-res`, `.counter-note` in `app/src/ui/styles.css` (≤640 px und ≥641 px je ein Block).
- Zahlen: `session.stats` wird nur an drei Stellen gesetzt (`session.ts` Z. 797 Build-Info, 912 `setTree`, 1749 `setMainSkill`); in `api.lua` kommen alle drei aus `stats()` (Z. 141) = `report.json(mainOutput, report.stats)`. `report.lua` `M.json` hängt bei `M.stats` schon `DamageKind` und `MinionLimit` „beside the numbers“ an.
- `FireResist` usw. in den Stats ist PoB2s gekappter Wert (`output[elem.."Resist"] = final`). PoB2 hat keine Ausgabe für den Höchstwert; `CalcDefence.lua` setzt `output["Missing"..elem.."Resist"] = max(0, max - final)`, also Höchstwert = `Resist + MissingResist` (gilt für Fire, Cold, Lightning, Chaos). Genau diese Formel nutzt schon `resistanceState` in `api.lua` (Z. 1514).
- `gearCheck` (`gearCheckJson`, `api.lua` Z. 2666; `GearCheckElement` in `protocol.ts`; in der Sitzung `AssumedGearPlan.check`): hat `cap`, aber nur für Builds des Planers und nur für die drei Elemente. Ein Build mit eigenen Items hat keine solche Quelle, also reicht es nicht; ein neues Feld ist nötig.
- Werkzeuge: `barNumbers`/`damageFields` in `app/src/tools/common.ts` wählen Schlüssel einzeln; die Antworten der Werkzeuge ändern sich durch ein zusätzliches Stats-Feld nicht. Leitfaden und PDF lesen feste Schlüssel.
- Haken: `GearTierChoice.tsx`; CSS `.gear-tier-option[data-checked="true"]::after` absolut `top:5px; right:5px; 12px` (Z. ~1124), die Zeile `.gear-tier-row .gear-tier-option` hat nur `padding: 0.2rem 0.6rem` (9 px rechts), der Haken ragt 8 px in den Text. Andere gewählte Knöpfe (`.heat-group`, `.optimise-choices`, Z. ~615) zeigen den Haken als `::before` vor dem Text.

## Schritte

1. `app/engine/lua/report.lua`, `M.json` im Zweig `keys == M.stats`: nach `MinionLimit` vier Felder `FireResistMax`, `ColdResistMax`, `LightningResistMax`, `ChaosResistMax` = `o[E.."Resist"] + o["Missing"..E.."Resist"]`, `null`, wenn einer der beiden Werte fehlt oder nicht `usable` ist. Kommentar: abgeleitet, PoB2 hat keine eigene Ausgabe. `M.stats`, `M.keys`, `M.lines` bleiben unverändert (`expected.json` und `compare.sh` unberührt). `api.lua` bleibt unverändert, damit `gearCheck` bytegleich bleibt.
2. `app/src/engine/protocol.ts`: `Stats` bekommt die vier Felder optional (`number | null`), nicht in `STAT_KEYS` (damit `changedRows`, `differingStats`, Werkzeuge, Suche sie nicht sehen). Kommentar wie bei `DamageKind`.
3. Neue reine Datei `app/src/ui/resist-view.ts`: `RESISTS` (aus StatsBar verschoben), `lowestResist(stats)` (heutige Logik, unverändert), `resistMaxOf(stats, key)`, `resistNote(stats, key, { atMax: boolean })` → Text oder `undefined`. Zahlen über `formatNumber` aus `stat-pairs.ts`.
4. `StatsBar.tsx`: `LowestResist` zeigt `<span class="counter-note" data-testid="lowest-resist-note">` mit `resistNote(..., { atMax: true })`; in der `PAIRS`-Schleife bekommen die vier Widerstandszeilen `note={resistNote(stats, p.key, { atMax: false })}` (der Pool-Hinweis bleibt für Life/ES).
5. `styles.css`: `.low-res .counter-note` falls nötig (Abstand); Haken in der Zeile: `.gear-tier-row .gear-tier-option { flex-direction: row; align-items: center }` und `.gear-tier-row .gear-tier-option[data-checked="true"]::after { position: static; order: -1; width: 14px; height: 14px; margin-right: 6px }`. Der Dialog „New build“ (breite Felder mit Zeile) behält den Haken oben rechts.
6. Planungsdateien: Haken in `task_plan.md`, `app/build.sh readme`, Sitzung in `progress.md`, eine Zeile oben in „Recent changes“ im README; `docs/screenshots/search.png` ersetzen, wenn die linke Spalte darauf die Kachel zeigt.

## Tests

- Engine: neue Datei `app/engine/test/resist-max.test.mjs`: auf den drei Referenz-Builds je Element `XResistMax === XResist + MissingXResist` aus PoB2s `mainOutput` derselben Rechnung, und `XResistMax >= XResist`; gleiche Werte in `loadBuild`, `setTree`, `evaluate`. `head-smoke.test.mjs`: nur die Form (die vier Felder sind Zahlen), ohne Werte und Namen, damit ein Umbenennen von `Missing…Resist` in PoB2 als Issue auffällt.
- Vitest `app/src/ui/resist-view.test.ts`: unter dem Höchstwert, am Höchstwert (mit und ohne `atMax`), angehobener Höchstwert (78), fehlendes Feld (keine Zeile, keine 75), negativer Wert (-10 → „85% under its maximum of 75%“), `lowestResist` wie bisher.
- Feste Specs:
  - `app/e2e/optimise.spec.ts`, Test „the sheet peeks with four tiles …“ (360 px): Fake-Stats Z. 53 um die vier Felder ergänzen; erwartet `lowest-resist-note` „85% under its maximum of 75%“; die bestehenden Prüfungen (Kachel im Peek, schwebende Knöpfe über dem Blatt) halten die größere Kachel fest.
  - `app/e2e/stats.spec.ts`, „stats bar, desktop“, Test „shows the numbers of the engine, formatted …“: `FakeOptions` um `resistMax` erweitern (`FireResistMax: 78`); erwartet `stat-FireResist-note` „3% under its maximum of 78%“, keine `stat-ColdResist-note` bei 75/75, `lowest-resist-note` bei 1280 px sichtbar in der linken Spalte.
  - `app/e2e/support.ts` `plainEngine`: die vier Felder (75), damit andere Specs dasselbe Bild haben.
  - `app/e2e/newbuild.spec.ts`, „Create makes the build …“ (1280 und 448 px): rechte Kante von `.gear-tier-name` im gewählten Feld ≤ linke Kante des Hakens (über `getComputedStyle(label, "::after")` und das Rechteck des Felds), und das Feld ist breit genug (`scrollWidth <= clientWidth`); die bestehende Prüfung „the row is one line“ bleibt.
- Vor dem Pull Request: `app/build.sh lint`, `test`, feste Specs; die neuen festen Tests mit `--repeat-each=25 --workers=4` und `--cpus=2`; `engine-test` mit dem Klon des gepinnten Stands.

## Risiken

- Jede Antwort mit Stats (auch `evaluateMany`, `nodePower` `base`) wird um vier Felder länger; Werkzeug-Antworten, Leitfaden, PDF, `rules` (rulesId) und `expected.json` bleiben bytegleich. Der `engineId` ändert sich (report.lua gehört dazu): lokal gespeicherte Ersatz-Skill-Messungen (`standin:v1:…`) werden einmal neu gemessen; veröffentlichte beste Builds sind nicht betroffen (Schlüssel ohne engineId, `keepStandIn` legt unter dem aktuellen ab).
- Am Telefon (360 px) bricht „85% under its maximum of 75%“ in der schmalen Kachel um; der Peek wird um ein bis zwei Zeilen höher, der Baum kleiner. Prüfen auf dem Bild `b2-peek-360.png`.
- Die Formel hängt an PoB2s Ausgabe `Missing<E>Resist` (geprüft in `CalcDefence.lua` am gepinnten Commit 601768bd1, `resistTypeList` mit Chaos, Z. 30 und 967–970). Ein neuer Pin kann sie umbenennen: dann `null`, keine Zeile, und `head-smoke` meldet es.
- Die Kachel nennt den niedrigsten Wert, nicht den größten Abstand; mit angehobenem Höchstwert kann ein anderes Element weiter darunter liegen (die Zeilen in „All numbers“ zeigen es).
- Der gewählte Knopf wird mit dem Haken davor 20 px breiter; beim Wechsel der Stufe springt die Zeile wie bei „Node value“.

## Reihenfolge beim Kürzen

1. „At its maximum of …“ in der Kachel weglassen (nur unter dem Höchstwert eine Zeile).
2. Zeilen in „All numbers“ weglassen, nur die Kachel.
3. Chaos ausnehmen (nur die drei Elemente).
4. Engine-Feld und Kachelzeile bleiben, der Haken-Fix bleibt (klein, eigener Commit).

## Gegenprüfung

- Harte Regel „jede Zahl aus PoB2“: Höchstwert ist Summe zweier PoB2-Ausgaben derselben Rechnung in der Engine; der Abstand in TypeScript ist `max - value` zweier PoB2-Zahlen, das ist Anzeige wie „-10%“, keine neue Rechnung. Keine 75 im TypeScript, auch nicht in Tests außer als Fake-Antwort. Korrektur: der Abstand ist gleich PoB2s `Missing<E>Resist`; der Plan bleibt bei `max - value`, weil `Missing` nicht gesendet wird, beide sind identisch, solange `final <= max` (PoB2 setzt `final = max(min(total, max), min)`; nur wenn der Höchstwert unter dem Boden läge, wäre `final > max` – dann zeigt `resistNote` keine Zeile, statt einen negativen Abstand).
- Bytegleich „wo möglich“: Variante „nur in `stats()` von `api.lua`“ geprüft und verworfen: `evaluateMany` bliebe gleich, aber die Byte-Vergleiche `uniques-worn.test.mjs` und `trigger.test.mjs` laufen gegen ein altes `api.lua` mit dem aktuellen `report.lua`; die Felder in `report.lua` halten beide Seiten gleich, die Felder in `api.lua` würden jeden Vergleich brechen. Deshalb `report.lua`.
- `head-smoke.test.mjs` muss frei von Werten und Namen bleiben: dort nur `typeof === "number"`.
- Spiel-Daten im Repository: keine; die Specs nutzen erfundene Zahlen. Keine Leitfaden-Änderung, `GUIDE_FORMAT` und `BEST_RULE_VERSION` bleiben; die Regel des besten Builds liest die Felder nicht.
- Das README-Bild: nur ersetzen, wenn `search.png` die Kachel tatsächlich zeigt (aus einem echten Lauf, höchstens 1280 px breit), sonst keins anfassen.
