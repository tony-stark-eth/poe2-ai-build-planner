# M6: Warnung vor der Schadensart (Rang 6, kleinste ehrliche Fassung)

Stand: 3. Dezember, nach der Gegenprüfung (letzter Abschnitt). Grundlage: `reports/wettbewerb-2026-12/gegenpruefung-fable.md`,
Abschnitt 5, Rang 6, und `luecken-schliessen.md`, Abschnitt 1. Einfrieren am Abend des 6. Dezember; die Arbeit ist für einen
halben bis einen Tag gedacht.

## Was die Guides tun und was vorgeschlagen war

Handgeschriebene Guides sagen: „Dieser Boss macht vor allem Kälte-Schaden, bring die Kälte-Resistenz vorher auf das
Maximum.“ Die Gegenprüfung schlug vor, die Schadensart je Boss in die Kampagnen-Fakten zu schreiben. Dann warnt die App
selbst: „Der Boss macht Kälte-Schaden, du hast 40 %.“

## Befund: Was PoB2 am festgelegten Commit wirklich hat

Gelesen im Klon des Forks (`planner`, Commit `601768b`).

- **Keine Daten zu Bossen der Kampagne.** `src/Data/BossSkills.lua` hat zehn Vorlagen für Boss-Angriffe („Boss Skill
  Preset“), alle aus Path of Exile 1. `src/Data/Bosses.lua` hat 22 Bosse, ebenfalls aus Path of Exile 1, mit nur
  Rüstungs- und Ausweich-Faktoren, keiner Schadensart. Kein Boss eines Akts von Path of Exile 2 steht darin.
- **Der Gegner ist ein Durchschnitt.** `src/Modules/ConfigOptions.lua` Zeile 1982, Option `enemyIsBoss` („Is the enemy a
  Boss?“: No, Standard Boss, Guardian/Pinnacle Boss, Uber Pinnacle Boss; `defaultIndex = 3`, also Guardian/Pinnacle). Jede
  Stufe gibt dem Gegner gleich viel physischen, Feuer-, Kälte- und Blitz-Schaden und weniger Chaos-Schaden
  (`src/Modules/Data.lua` 881: geteilt durch 4,40). Die Pinnacle-Stufe gibt dazu Durchdringung auf jedes Element
  (`data.misc.pinnacleBossPen`, `Data.lua` 298) und Gegner-Level mindestens 82.
- **Die Rechnung je Schadensart gibt es.** `src/Modules/CalcDefence.lua` ab Zeile 3635 rechnet `PhysicalMaximumHitTaken`,
  `FireMaximumHitTaken`, `ColdMaximumHitTaken`, `LightningMaximumHitTaken`, `ChaosMaximumHitTaken`: der größte Treffer
  dieser Art, den der Charakter mit vollen Reserven überlebt (Zeile 3797). Der Wert kann `math.huge` sein (Zeile 3762).
  PoB2s Seitenleiste zeigt einen Wert „Elemental Max Hit“, wenn die drei Elemente gleich sind
  (`BuildDisplayStats.lua` 143 bis 148). Die Werte entstehen in derselben vollen Rechnung wie `TotalEHP`.
- **Die Strafe je Akt** ist eine Option in `ConfigOptions.lua` Zeile 113 (`resistancePenalty`, Act 1 bis Endgame). Sie trifft
  nur die drei Elemente. Unsere Engine setzt sie schon je Schritt.

**Ergebnis:** Eine Warnung mit Namen („der Boss von Akt 2 macht Kälte-Schaden“) ist mit PoB2 nicht möglich. Es fehlt eine
Datenquelle, die wir nutzen dürfen. Wir erfinden keine Boss-Fakten und schreiben keine aus Wikis oder Guides ab. Was geht:
was der eigene Charakter je Schritt aushält, mit Zahlen der Engine, gerechnet mit der Strafe des Akts.

**Erwartung vorab:** Die angenommene Ausrüstung verteilt die Resistenzen gleichmäßig (Suffixe reihum, Runen auf das Element,
das am weitesten unter dem Maximum steht). Die drei Elemente liegen darum meist gleich auf; ein „schwächstes Element“ gibt es
höchstens in frühen Schritten, in denen eine Rune den Unterschied macht. Ein Leitfaden gibt es nur für Builds des Planers
(ein importiertes Build hat keine Zahlen je Schritt). Die Zeile mit den Zahlen ist also der Hauptteil, der Satz die Ausnahme.

## Entscheidung (kleinste Fassung)

1. Die Engine meldet in jeder Antwort, die `madeReply` baut (`createBuild`, `checkpoint`, `setGearTier`, `setSupports`), neben
   `gearCheck` ein neues Feld `maxHit`: die fünf Werte von PoB2 und den Namen des Gegners, gegen den PoB2 gerechnet hat (die
   gewählte Zeile der Option `enemyIsBoss`, zur Laufzeit gelesen). Kein Wert in `stats`, keine Änderung an `STAT_KEYS`, an der
   Suche, am Ziel oder an einer Zahl.
2. Der Leitfaden zeigt je Schritt mit Zahlen eine Zeile unter „Numbers“. Ist ein Element deutlich schwächer als die anderen,
   folgt ein Satz, der es nennt.
3. Zwei feste Sätze unter „Assumptions“ sagen, gegen welchen Gegner gerechnet ist und dass der Planer nicht weiß, welcher
   Boss welchen Schaden macht.
4. **Nicht vor dem Einfrieren:** das Fenster „Assumed gear“ der App. Der letzte Schritt des Leitfadens ist das Build auf dem
   Bildschirm, er trägt die Zahl schon.

„Deutlich schwächer“ heißt: Der größte überlebte Treffer eines Elements (Feuer, Kälte, Blitz) liegt mindestens 5 % unter
dem des stärksten Elements (`WEAK_ELEMENT_GAP = 0.05` in `gear.ts`). Physisch und Chaos stehen in der Zeile, werden aber nicht
als „schwächstes Element“ genannt: Die Strafe des Akts trifft nur die Elemente, und Chaos läge sonst fast immer vorn.

## Was der Spieler sieht

Im Leitfaden, in jedem Schritt mit Zahlen, als letzte Zeile der Liste unter „Numbers“ (Beispielzahlen):

- Drei Elemente gleich (der Normalfall): „Largest hit you survive at full life: physical 1,234, elemental 2,345, chaos 987.“
- Elemente verschieden: „Largest hit you survive at full life: physical 1,234, fire 2,345, cold 1,980, lightning 2,345,
  chaos 987.“
- Ein Wert, den PoB2 nicht als endliche Zahl liefert, fehlt in der Zeile; fehlen alle, fehlt die Zeile.
- Die Zeile endet mit einem Punkt. Das ist Absicht: `e2e/phoneflow.spec.ts` (Zeile 362) liest die Zeilen nach „Numbers“ als
  „Name: Zahl“; eine Zeile, die mit einer Zahl endet, würde dort als falsche Zeile gelesen.

Nur wenn ein Element deutlich schwächer ist, ein Absatz direkt nach der Liste:

- „Your weakest element is cold: a cold hit above 1,980 is more than you survive at full life.“
- Zwei schwache Elemente: „Your weakest elements are fire and cold: a fire hit above 2,010 or a cold hit above 1,980 is more
  than you survive at full life.“

Unter „Assumptions“, einmal im Leitfaden, nur wenn ein Schritt `maxHit` hat:

- „"Largest hit you survive" is Path of Building 2's maximum hit taken, calculated against its enemy setting "<enemy>" with
  the resistance penalty of each step; it is not a boss of the campaign.“ `<enemy>` kommt aus `maxHit.enemy` der Antwort,
  nicht aus einer Konstante; fehlt es, fällt der Teil mit dem Namen weg.
- „The planner does not know which damage a given boss deals: Path of Building 2 holds no boss data for the campaign, and
  the planner adds none.“

Die PDF und der Markdown-Text bekommen die Sätze ohne eigene Arbeit, weil sie aus `guideBlocks` kommen.

## Was es schon gibt (geprüft)

- `app/engine/lua/api.lua`: `resistanceState()` (Zeile 1513), `jnum` (2584; schreibt `inf` bei `math.huge`),
  `gearCheckJson()` (2649), `madeReply` (2713) hängt `gearCheck` an (Zeile 2746) und wird von `createBuild` (2864, 2927),
  `setGearTier`/`setSupports` (3003, 3030) und `checkpoint` (3294) benutzt. `resistancePenaltyValues` (2658) zeigt, wie man
  `build.configTab.varControls` liest.
- `app/engine/lua/report.lua`: `M.stats`; bleibt unverändert.
- `app/src/engine/protocol.ts`: `NewBuildInfo` (mit `gearCheck?`, Zeile 363); `CheckpointInfo` erbt davon (Zeile 414).
  `NewBuildCode` steht nicht hier, sondern in `app/src/engine/pool.ts` (Zeile 91) und wird für diese Fassung nicht gebraucht.
- `app/src/guide/guide.ts`: `SectionAnswer` (Zeile 240), wird aus der `CheckpointInfo` des Schritts gebaut (um Zeile 830);
  `assume` (678) hält die Annahmen ohne Doppel; `GUIDE_FORMAT = 29`.
- `app/src/guide/blocks.ts`: Block „Numbers“ (Zeile 688 bis 707), `formatWholeNumber` (100), `PENALTY_SENTENCE` (550).
- `app/src/guide/gear.ts`: `gearCheckLines`, `gearCheckSentences` (Muster für die neuen Sätze).
- `app/engine/test/skeleton.test.mjs` (Zeile 82 bis 88) vergleicht Teile der Antwort von `checkpoint` nach Rahmen und nach vollem
  Build; dort passt `maxHit` als weiterer Teil hinein.

## Schritte

1. **Engine** (`app/engine/lua/api.lua`): Funktion `maxHitJson()` neben `gearCheckJson()`. Sie liest aus
   `build.calcsTab.mainOutput` die fünf Werte `<Art>MaximumHitTaken` und gibt
   `{"physical":…,"fire":…,"cold":…,"lightning":…,"chaos":…,"enemy":…}`. Nur endliche Zahlen werden geschrieben, alles andere
   `null` (eigene kleine Prüfung, nicht `jnum` allein). `enemy` ist das Label der Zeile `selIndex` von
   `build.configTab.varControls.enemyIsBoss`, sonst `null`. In `madeReply` direkt nach `gearCheck` angehängt. Kommentar mit
   Quelle (`CalcDefence.lua`, `ConfigOptions.lua`).
2. **Protokoll** (`app/src/engine/protocol.ts`): Typ `MaxHit` (fünf `number | null`, `enemy: string | null`) und optionales
   Feld `maxHit?: MaxHit` an `NewBuildInfo`, mit Kommentar „optional: eine ältere Engine sagt nichts“. `api.lua` kommt per
   `?raw` in den Worker, kein neuer Engine-Bau nötig.
3. **Wortlaut an einer Stelle** (`app/src/guide/gear.ts`): `maxHitLine(maxHit)` (gibt `null` ohne Zahl; „elemental“, wenn die
   drei Elemente gleich sind) und `weakElementSentence(maxHit)` (gibt `null` oder einen Satz) mit `WEAK_ELEMENT_GAP`. Rein, ohne
   Gebietsschema (Zahlen über `formatWholeNumber`).
4. **Leitfaden** (`app/src/guide/guide.ts`, `app/src/guide/blocks.ts`): `SectionAnswer` bekommt `maxHit?` aus der Antwort des
   Schritts (nur wenn vorhanden, damit Fixtures ohne Feld gleich bleiben). `blocks.ts` hängt die Zeile an die Liste unter
   „Numbers“ und setzt den Satz danach. `guide.ts` ruft `assume` mit den zwei Sätzen, wenn ein Schritt `maxHit` hat.
5. **Planungsdateien, README, `GUIDE_FORMAT`** macht die Leitung (dieser Auftrag ändert sie nicht).

Die besten Builds müssen danach **nicht** neu veröffentlicht werden: Ihr Schlüssel (Commit, `rulesId`, Klasse, Stufe,
`BEST_RULE_VERSION`) enthält weder `GUIDE_FORMAT` noch die Engine-Id, der Leitfaden wird zur Laufzeit gerechnet, und `maxHit`
ändert keine Zahl und keine Wahl. `BEST_RULE_VERSION` bleibt.

## Tests

- Engine: das Feld in einen vorhandenen Test, keine neue lange Datei.
  - `app/engine/test/skeleton.test.mjs`: `maxHit: answer.maxHit` in `parts` aufnehmen; Rahmen plus Anpassung gibt dasselbe
    `maxHit` wie volles Build plus Anpassung.
  - `app/engine/test/newbuild-penalty.test.mjs`, ein Fall dazu: Witch Level 25 bei Strafe 0 und -60. Je Antwort fünf Felder,
    endliche Zahl oder `null`, `enemy` ein nicht leerer Text; dieselbe Anfrage zweimal gibt dasselbe `maxHit`. Innerhalb
    einer Antwort gilt: Ein Element mit niedrigerer Resistenz (`gearCheck`) hat keinen größeren Wert als eins mit höherer.
    Kein Vergleich von Physisch oder Chaos zwischen den Strafen: `createBuild` wählt die Ausrüstung je Strafe neu, Leben und
    Rüstung können sich ändern.
  - Lauf: `ENGINE_TEST_FILES="engine/test/newbuild-penalty.test.mjs engine/test/skeleton.test.mjs" app/build.sh engine-test <PoB2-Klon>`
  - `head-smoke.test.mjs` bleibt frei von Werten; kein neuer Name dort.
- Vitest (`app/build.sh test`):
  - `app/src/guide/gear.test.ts`: Zeile mit „elemental“ bei drei gleichen Werten, mit drei Werten sonst; Tausendertrennung;
    fehlender Wert fehlt, alle fehlend gibt keine Zeile; kein Satz unter 5 % Abstand; ein Satz für ein und für zwei
    schwache Elemente; Physisch und Chaos werden nie genannt.
  - `app/src/guide/blocks.test.ts`: Schritt mit `maxHit` hat die Zeile als letzte unter „Numbers“ und den Satz danach;
    Schritt ohne `maxHit` hat keine; die zwei Annahmen erscheinen genau einmal; der Gegner kommt aus der Antwort. Der
    Gegnername in Tests ist erfunden („Test Enemy“), nicht PoB2s Label.
  - `app/src/guide/guidetext.test.ts`, `app/src/guide/pdf.test.ts`: bleiben grün, solange `fixtures.ts` kein `maxHit` hat; einen
    Fall mit `maxHit` nur dann ergänzen, wenn er ohne Umbau geht.
- e2e: keine neue Prüfung nötig. `app/e2e/guide.spec.ts` darf `maxHit` in einer nachgebauten Antwort bekommen und die Zeile
  suchen, wenn Zeit bleibt. Vor dem Pull Request einmal `E2E_ONLY=e2e/phoneflow.spec.ts E2E_CPUS=2 app/build.sh e2e`, weil
  dort die Zeilen unter „Numbers“ gelesen werden und 360 px geprüft wird.
- `app/build.sh lint` vor dem Pull Request.

## Risiken

- **Der Gegner passt nicht zur Kampagne.** PoB2 rechnet gegen Guardian/Pinnacle Boss mit Durchdringung auf jedes Element;
  gegen einen Boss eines Akts sind die Element-Werte also etwas zu vorsichtig. Die Annahme sagt es. Den Gegner auf „Standard
  Boss“ umzustellen, ändert `TotalEHP`, damit das Ziel der Suche und jede Zahl der besten Builds; nicht vor dem Einfrieren.
- **Der Satz erscheint selten** (siehe „Erwartung vorab“). Das ist ehrlich: Der Planer füllt die Resistenzen gleichmäßig.
  Die Zeile trägt die Funktion. Ein Spieler sieht trotzdem Schritt für Schritt, dass physische Treffer (ohne Rüstung) oder
  Chaos-Treffer seine schwache Seite sind.
- **Ohne Maßstab.** Eine Zahl „2,345“ sagt nicht, wie hart ein Boss trifft; PoB2s eigener Boss-Treffer (Level 82) passt nicht
  zu einem Akt und wird darum nicht gezeigt. Die Zeile ist ein Vergleich zwischen Schadensarten und zwischen Schritten.
- **Näherung.** PoB2 rechnet den größten Treffer bei Umwandlung von Schaden nur ungefähr. Die 5 % fangen das ab.
- **Länge.** Jeder Schritt bekommt eine Zeile, selten zwei. 360 px prüft die Telefon-Spezifikation.
- **Alte Antworten.** Ohne `maxHit` fehlt die Zeile, ohne Fehler.
- **PoB2 1.0.** Benennt PoB2 die Werte um, kommt `null`, und die Zeile fehlt statt zu brechen.
- **Basis-Vergleiche.** `trigger.test.mjs` und `uniques-worn.test.mjs` vergleichen auf Wunsch Byte für Byte mit einem älteren
  `api.lua`. Wer sie nach diesem Zweig laufen lässt, nimmt als Basis ein `api.lua` mit `maxHit`.
- **Kein Widerspruch zu den laufenden Zweigen.** „Reasons with numbers“ und „Check an item“ ändern `stats` und `gearCheck`
  nicht. Beide erhöhen `GUIDE_FORMAT`; die Leitung setzt die Zahl nach dem Rebase.

## Was zuerst wegfällt

1. Der Satz zum schwächsten Element (dann nur die Zeile).
2. Die e2e-Prüfung in `guide.spec.ts`.

Nicht wegfallen dürfen: das Feld der Engine mit seinem Engine-Test und die zwei Sätze unter „Assumptions“. Ohne sie wäre die
Zahl nicht ehrlich.

## Was nicht geht und warum

- **Bosse mit Namen.** PoB2 hat keine Daten zu Bossen von Path of Exile 2. Die Vorlagen in `BossSkills.lua` sind aus Path
  of Exile 1. Wir schreiben keine Boss-Fakten aus Wikis oder Guides ab und lesen keine Spieldateien.
- **Die Schadensart je Boss in die Kampagnen-Fakten** (Vorschlag der Gegenprüfung) wäre eine Erweiterung der dritten
  Ausnahme in `CLAUDE.md`. Das entscheidet nur der Auftraggeber, es braucht eine Quelle in eigenen Worten je Boss, und mit
  1.0 können sich die Bosse ändern. Nicht vor dem Einfrieren; offene Frage an die Leitung.
- **Warnung „vor dem Boss“ im Wortlaut.** Der Leitfaden behauptet nicht, wo ein Boss steht. Er sagt nur, was der Charakter
  an diesem Schritt aushält.
- **Die Zeile im Fenster „Assumed gear“ und in `get_build`.** Später, zusammen mit `checkItem`; braucht `pool.ts`
  (`NewBuildCode`, `gearPlanOf`), `session.ts` (`AssumedGearPlan`, `storedPlan`), `gear-view.ts` und eine e2e-Prüfung.

## Gegenprüfung

Geprüft gegen den Code im Arbeitsbaum und den PoB2-Klon `601768b`. Geändert:

- **App-Fenster gestrichen** (alte Schritte 3 und 6, Tests zu `session.ts`, `gear-view`, e2e im Dialog). Etwa die Hälfte der
  Arbeit für dieselbe Zahl, die der letzte Schritt des Leitfadens schon zeigt. Vorzug: weniger Umfang vor dem Einfrieren.
- **Falsche Ortsangabe korrigiert:** `NewBuildCode` steht in `pool.ts` (Zeile 91), nicht in `protocol.ts`. In `protocol.ts`
  genügt `NewBuildInfo`, weil `CheckpointInfo` davon erbt.
- **Engine-Feld sitzt in `madeReply`** und steht damit auch in `setGearTier` und `setSupports`; so gesagt statt „createBuild
  und checkpoint“.
- **Engine-Test korrigiert.** Zwei Behauptungen des alten Tests stimmen nicht: „Physisch und Chaos sind bei 0 und -60 gleich“
  (createBuild wählt die Ausrüstung je Strafe neu, Leben und Rüstung können sich ändern) und „ein `checkpoint` gibt dasselbe
  `maxHit` wie `createBuild`“ (nur `checkpoint` wählt Quest-Belohnungen und passt an). Ersetzt durch Prüfungen in zwei
  vorhandenen Dateien: Gleichheit Rahmen gegen volles Build in `skeleton.test.mjs`, Form, Wiederholbarkeit und Reihenfolge
  nach Resistenz in `newbuild-penalty.test.mjs`.
- **Zeile kürzer:** „elemental“, wenn die drei Elemente gleich sind (wie PoB2s Seitenleiste); fehlende Werte werden
  weggelassen statt „-“. Der Zusatz „… under its cap.“ gestrichen: Die Resistenzen stehen schon in derselben Liste.
- **Wortlaut:** „kills you“ ersetzt durch „is more than you survive“; die Annahme nennt PoB2s Gegner-Einstellung und sagt,
  dass es kein Boss der Kampagne ist, statt einem Spieler im Akt 2 „Pinnacle Boss“ hinzustellen.
- **Kein Neu-Veröffentlichen der besten Builds:** `GUIDE_FORMAT` und Engine-Id gehören nicht zu ihrem Schlüssel, und kein
  Ergebnis ändert sich.
- **Tests:** erfundener Gegnername in Fixtures; Hinweis auf `phoneflow.spec.ts`, das die Zeilen unter „Numbers“ als
  „Name: Zahl“ liest (darum endet die Zeile mit einem Punkt).
- **Erwartung offen gesagt:** Der Satz zum schwächsten Element wird selten erscheinen, weil der Planer die Resistenzen
  gleichmäßig füllt, und importierte Builds haben keine Schritt-Zahlen. Die Zählung an den acht besten Builds vor dem Bau
  entfällt; die Zeile trägt die Funktion auch ohne den Satz.
- **Ortsangabe der Strafe korrigiert:** `resistancePenalty` steht in `ConfigOptions.lua` (Zeile 113), nicht in `CalcDefence.lua`.
