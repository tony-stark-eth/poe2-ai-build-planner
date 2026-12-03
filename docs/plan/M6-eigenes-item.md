# Eigenes Item einfügen und messen (Plan vom 3. Dezember, nach Gegenprüfung)

## Warum

Die Frage, die ein Spieler beim Leveln am häufigsten hat, ist: „Lohnt sich dieses Item?“ Bisher kann die App sie nicht beantworten. Sie kennt nur angenommene Ausrüstung und die Uniques aus PoB2s Liste. Einen Charakter-Import über OAuth gibt es nicht (GGG nimmt keine neuen Anwendungen an), die Handels-API nutzen wir nicht.

Der Weg ohne beides: Im Spiel kopiert der Spieler ein Item mit Strg+C. In der Zwischenablage steht dann das Item als Text. Er fügt ihn in der App ein, PoB2 liest ihn, und die Engine rechnet den Build mit dem Item im passenden Platz. Rang 2 der Vorschläge in `reports/wettbewerb-2026-12/gegenpruefung-fable.md`, Abschnitt 5.

Der Code-Freeze ist am 6. Dezember abends. Dieser Plan ist darum das Kleinste, das die Frage beantwortet: **messen, nicht behalten.** Ein Sonnet-Agent baut ihn in etwa einem Tag.

## Was der Spieler sieht

### Wo das Feld ist

- Desktop: in der Reihe der Build-Aktionen (`BuildActions` in `ui/StatsBar.tsx`, neben „Copy code“ und „Export for the game“) ein Knopf **„Check an item“**.
- Telefon: derselbe Knopf im More-Blatt (`MoreSheet` in `ui/Header.tsx` zeigt `BuildActions` schon).
- Kein Strg+V irgendwo in der App (gestrichen, siehe Gegenprüfung). Im Dialog fügt der Spieler mit Strg+V ins Textfeld ein.
- Der Knopf ist aus, solange kein Build Zahlen hat, während ein Build gemacht oder gefittet wird (`making`, `fitting`) und während Optimise oder die Regel „bestes Build“ läuft.

### Der Dialog „Check an item“

- Titel: „Check an item“
- Satz darunter: „In the game, hover over an item and press Ctrl+C. Then paste it here.“
- Textfeld mit der Beschriftung „Item text“ und dem Platzhalter „Paste the item here (Ctrl+V)“.
- Knopf „Check“. Während der Rechnung: „Checking the item…“ (keine Zeitangabe).
- Am Telefon füllt der Dialog den Bildschirm; Text nicht unter 12 px, jede Schaltfläche mindestens 44 px hoch. Muster: `ui/UncountedSheet.tsx`.

### Die Ergebnis-Karte

Kopf: der Name des Items und seine Basis, wie PoB2 sie gelesen hat.

Dann je Platz, in den das Item passt, ein Block. Ein Ring hat zwei Blöcke (Ring 1 und Ring 2). Die Reihenfolge kommt aus der Engine (Schadensgewinn absteigend, bei Gleichstand die feste Platzliste).

Überschrift des Blocks:

- Das Stück im Platz ist ein angenommenes seltenes Stück des Planers: „In Ring 1, instead of the assumed ring“
- Sonst (eigenes Item, auch ein vom Planer getragenes Unique): „In Ring 1, instead of <Name des getragenen Items>“
- Leerer Platz: „In Gloves (empty now)“

Urteil, eine Zeile. **Keine eigenen Schwellen:** `uniqueVerdict` und `verdictWithAttributes` aus `engine/unique-find.ts`, dazu „etwa gleich“ als Unterfall von `no`:

- `better`: „Better than what this build wears there.“
- `trade`: „A trade: more damage, less survival.“
- `attributes` (wäre besser oder Tausch, aber Attribute fehlen): „Would help, but your character lacks the attributes.“
- `no` und beide Änderungen innerhalb von ±2 %: „About the same as what this build wears there.“
- sonst: „Not better than what this build wears there.“

Zahlen (aus der Engine, mit denselben Wörtern und Formaten wie im Kopf der App):

- „Damage: 12,345 → 13,210 (+7.0 %)“, mit „with damage over time“, wenn `damageFigure` das sagt.
- Überleben ebenso (Wort wie im Kopf).
- Nur Resistenzen, die sich ändern: „Fire resistance: 75 % → 52 % (cap 75 %)“. Fällt eine unter die Grenze: „You lose resistance the current piece gave. Other pieces can make up for it.“

Was fehlt (nur wenn etwas fehlt):

- „Needs level 52. The build is level 40.“ Mit eingetragenem `playerLevel` darunter: „Needs level 52. You are level 30.“
- Attribute: der Satz von `attributeSentence` aus `ui/unique-view.ts` („needs 20 more Strength“), nicht neu formuliert.
- „Your main skill deals no damage with this item.“ (Schaden vorher über 0, nachher 0)
- „A two-handed weapon: the off-hand item comes off.“

Ehrlich über Grenzen:

- Zeilen, die PoB2 nicht rechnet: „Path of Building does not calculate 2 lines of this item, so the numbers leave them out:“ und darunter die Zeilen.
- Gewährt das Item einen Skill: „It grants the skill <Name>. The numbers are for your main skill; what that skill does itself is not in them.“

Fuß der Karte, immer:

- Build mit angenommener Ausrüstung: „Compared with the assumed gear of this build: level 90, Typical gear. Your own gear may be weaker or stronger.“
- Build mit eigenen Items: „Compared with the items this build wears.“
- „This check changes nothing in your build.“

### Was nicht geht, mit genauem Satz (aus der Engine)

- Leer: „Paste the text of an item first.“
- Zu lang (über 10.000 Zeichen): „This text is too long for one item.“
- PoB2 erkennt keine Basis: „Path of Building 2 does not recognise this item. Copy it in the game with Ctrl+C (with the game set to English) and paste the whole text.“
- Nicht identifiziert: „Identify this item first: an unidentified item has no lines to measure.“
- Fläschchen, Charm, Juwel: „Flasks, charms and jewels cannot be checked yet.“
- Kein Platz im Build passt (Schild bei Zweihänder, Köcher ohne Bogen): „This build has no place for this item.“
- Kein Build (Session): „Make or import a build first.“
- Optimise läuft (Pool): „Wait until Optimise has finished, then check the item.“

### Behalten: nicht in dieser Fassung

Entscheidung: Der Spieler kann das Item **nicht** in den Build übernehmen. Gründe:

1. Ein Build mit angenommener Ausrüstung ist eine Funktion seiner Eingänge (`docs/plan/M6-ein-build.md`). Ein eigenes Item müsste ein neuer Eingang des Fits werden, wie `uniques`. Das ist U3 noch einmal für seltene Items, mehr als ein Tag.
2. Die gemessene Zahl (Tausch eines Stücks) wäre nicht die Zahl nach dem Behalten (der Fit wählt die anderen Stücke und die Support Gems neu). Bei den Uniques hat genau das zur Regel geführt: gezeigt wird nur die Zahl der einen Rechnung.

Folge: Leitfaden, „Assumed gear“, Fingerabdruck, `GUIDE_FORMAT` und `BEST_RULE_VERSION` bleiben unberührt. Das Ergebnis lebt nur im Dialog und verfällt, wenn sich `session.stats` ändert.

## Was es schon gibt (geprüft am Code)

- **PoB2 liest Item-Text selbst.** `new("Item"):Item(text)` (`src/Classes/Item.lua`, `ParseRaw`, ab Zeile 472) erkennt das Spielformat: `Item Class:`, `Rarity:`, Name, Basis, `--------`, `Requires: Level N` (Zeile 790), `Item Level:`, `Quality:`, Zeilen mit `(implicit)`, `(rune)`, `(enchant)`, auch die erweiterte Kopie (`{ Prefix Modifier … }`, Zeile 708). Ohne erkannte Basis bleibt `item.base` leer; PoB2s Einfügeweg (`ItemsTab:CreateDisplayItemFromRaw`, Zeile 1998) prüft genau das. Attribut-Anforderungen kommen aus der Basis (`base.req`), nicht aus der `Requires:`-Zeile.
- **Achtung:** PoB2 merkt sich „Unidentified“ nur in einer lokalen Variablen von `ParseRaw` (Zeile 521 bis 541), nicht am Item. Die Prüfung liest die Zeilen selbst.
- **Achtung Qualität:** Ohne `Quality:`-Zeile und ohne `highQuality` setzt PoB2 die Qualität auf 0 (Zeile 1811 bis 1817). Die Stücke des Planers werden mit `highQuality = true` gemacht (`assembleRare`, `api.lua`), tragen also Qualität.
- **PoB2s eigener Vergleich.** Der Tooltip im Items-Tab rechnet je passendem Platz `calcFunc({repSlotName, repItem})` (`ItemsTab.lua` ab 4428). Ein Zweihänder in Weapon 1 nimmt Weapon 2 **nur auf dem Zweitrechner** ab (`CalcSetup.lua` 1228 bis 1238, `override.repSlotName`); die volle Rechnung tut das nicht von selbst.
- **Unsere Messung eines Items im Platz.** `rankUniques` (`api.lua`) misst auf dem Zweitrechner und rechnet ein Item voll, wenn es einen Skill gewährt, den das Stück im Platz nicht gewährt (`U.fullWith`). Messung und echtes Anziehen stimmen bis auf die letzte Stelle, außer bei einem gewährten Skill.
- `uniqueLines(item)`: nicht gerechnete Zeilen und gewährte Skills, für jedes Item.
- `resistanceState` liest `build.calcsTab.mainOutput`; `gainOf`, `ATTRIBUTE_ORDER`, `report.json(o, report.stats)`, `report.figure`.
- `U.isOwn(slot, item)` ist auch für ein vom Planer getragenes Unique wahr; „angenommen“ ist nur das seltene Stück des Planers (`item.crafted and item.title == "Gear " .. slot`).
- `plannerGear()`: ob der Build nur Stücke des Planers trägt.
- Pool: `rankUniques` und `verifyTree` (`pool.ts`) zeigen das Muster für eine Anfrage auf einem Helfer im Stand des Bildschirms (`evaluationSlots`, `syncForEvaluation`, `exclusive`). `uncounted` läuft dagegen auf Worker 0 und ist **nicht** das Muster. Während Optimise kann ein Helfer einen anderen Build halten (`setFrame`, `syncForEvaluation`).
- Urteile: `uniqueVerdict`, `verdictWithAttributes` (`engine/unique-find.ts`); Sätze: `attributeSentence`, `notCalculatedSummary` (`ui/unique-view.ts`).
- Tools: `get_uniques` (Form, Kürzung unter `MAX_ANSWER_CHARS`), `buildSettled` in `app-tools.ts`.
- Spieler-Level: `playerLevelOfOpen` in `ui/player-level.ts`.
- `docs/plan/M6-uniques.md`: gezeigt wird nur die Zahl der einen Rechnung; ehrlich über nicht gerechnete Zeilen; ein Stück, dem Attribute fehlen, heißt nie „besser“. Dieser Plan hält sich daran.

## Schritte

### 1. Engine-Befehl `checkItem` (`app/engine/lua/api.lua`)

Neuer Abschnitt nach `measureWorn`: „an item the player pastes“.

Anfrage `{text, slot?}`, Antwort JSON. Ablauf:

1. `checkHealthy()`. Text prüfen: leer (nach Trimmen), länger als `ITEM_TEXT_MAX` (10.000) → Fehler mit dem Satz oben.
2. Lesen mit einer kleinen Funktion `parsePasted(text)`: `new("Item"):Item(text)` in `pcall`, **ohne** Rarity und ohne `highQuality` (die `Rarity:`-Zeile entscheidet, wie in PoB2s Einfügeweg; die Qualität ist die kopierte). Jede Rechnung bekommt ein frisch gelesenes Item.
3. Ablehnen: Fehler beim Lesen oder `item.base == nil`; eine Zeile, die getrimmt genau `Unidentified` ist (selbst gelesen, PoB2 merkt es sich nicht); `item.base.flask`, `item.base.charm`, `item.type == "Jewel"`.
4. Plätze: die **feste Liste** `Helmet, Body Armour, Gloves, Boots, Amulet, Ring 1, Ring 2, Belt, Weapon 1, Weapon 2`, gefiltert mit `build.itemsTab:IsItemValidForSlot(item, slot)`. Keine Schleife über `itemsTab.slots` (dort stehen Swap-, Juwel-, Fläschchen- und Zusatzplätze wie Ring 3). Mit `slot` nur dieser (nicht in der Liste oder unpassend → Fehler). Keiner → „This build has no place for this item.“
5. Rechnung wie `rankUniques`: `recalculate()`, volle Zahlen des Builds merken; dann `withCalcsView`, `calculator()`, `base = calcFunc({}, false)`, je Platz `o = calcFunc({repSlotName = slot, repItem = item}, false)`.
6. Gewährt das Item einen Skill, den das Stück im Platz nicht gewährt (`uniqueLines`, zweite Liste, wie in `rankUniques`): volle Rechnung gegen die vollen Zahlen des Builds. Das ist bei Zauberstäben und Stäben der Normalfall (ihre Basis gewährt einen Skill), darum bleibt dieser Weg drin. `U.fullWith(slotName, dbItem, make)` bekommt einen dritten, optionalen Parameter: eine Funktion, die das Item macht (ohne ihn wie bisher `U.make(dbItem)`; `rankUniques` ruft unverändert). Für `checkItem` macht sie `parsePasted(text)`. Ist das Item zweihändig (`not data.weaponTypeInfo[type].oneHand`), der Platz Weapon 1 und Weapon 2 belegt, und ist es nicht Bogen mit Köcher: Weapon 2 für die Rechnung leeren und danach zurücksetzen, so wie der Zweitrechner es tut. Ausnahmen über Keystones (Giant's Blood und Ähnliche) bleiben unbeachtet; das steht als Risiko unten.
7. Je Platz antworten: `slot`; `replaces` (`{name, assumed}` oder `null` bei leerem Platz; `assumed` nur für das seltene Stück des Planers); `before` und `after` als Stats (`report.json`; bei voller Rechnung die vollen Zahlen); `resistancesBefore` und `resistancesAfter` (`resistanceState(o)`, Parameter optional, ohne ihn wie bisher `mainOutput`); `levelRequirement` (`U.levelRequirement`) und `characterLevel`; `unmetAttributes` als `{attribute, required, have}` wie in `rankUniques` (`required` aus `o["<Str|Dex|Int>RequirementsOn" .. slot]`, der Schlüssel hat ein Leerzeichen wie `StrRequirementsOnRing 1`; fehlt er, `item.requirements.strMod` usw.; `have` aus `o.Str` usw.); `notCalculated` und `grantsSkill` aus `uniqueLines`; `twoHandedOffhand`. Reihenfolge: Schadensgewinn absteigend, dann die feste Platzliste.
8. Kopf der Antwort: `item = {name, base, rarity}` und `ownItems` (`not plannerGear()`).
9. Der Build bleibt unverändert: der Zweitrechner ändert nichts; die volle Rechnung stellt Plätze zurück und löscht das Item, auch im Fehlerfall (`pcall`, wie `U.fullWith`).

`rankUniques`, `measureWorn`, `gearCheckJson` und alle anderen Antworten bleiben Byte für Byte gleich; der Test von `uniques-worn.test.mjs` und `uniques.test.mjs` muss grün bleiben.

Kosten: je Platz eine Rechnung auf dem Zweitrechner (Millisekunden), eine volle Rechnung nur bei gewährtem Skill (etwa 1 s). Zu messen und in `progress.md` einzutragen.

### 2. Pool, Protokoll, Session (`app/src/engine/`)

- `protocol.ts`: Befehl `checkItem` mit Anfrage- und Antworttyp.
- `pool.ts`: `checkItem(text, slot?)` nach dem Muster von **`verifyTree`/`rankUniques`**: der am wenigsten belastete der `evaluationSlots()`, `exclusive`, `syncForEvaluation`, ein Aufruf; `SUPERSEDED`, wenn sich `desired.version` geändert hat. Ist ein Rahmen gesetzt (`this.frame`, Optimise rechnet in Runden), sofort ablehnen mit dem Satz oben, sonst misst der Helfer den Rahmen statt des Builds auf dem Bildschirm. Grenze: `calcTimeoutMs + perItemTimeoutMs * 40` (zwei Plätze, je eine volle Rechnung). Nichts merken.
- Kein neues `item-check.ts`: Urteil und Reihenfolge stehen schon in `unique-find.ts` und in der Engine.
- `session.ts`: `checkItem(text, slot?)` → `Outcome`; verweigert mit „Make or import a build first.“ ohne Build. Kein Schreiben, kein Revisionseintrag.

### 3. Oberfläche (`app/src/ui/`)

- `item-check-view.ts` (neu, rein): Antwort → Zeilen der Karte (alle Sätze oben stehen hier, außer denen, die aus `unique-view.ts` kommen). Eingänge: Antwort, `playerLevel`, Gear-Stufe und Level des Builds.
- `ItemCheckDialog.tsx` (neu): Dialog, Textfeld, Knopf, Karte; das Ergebnis verfällt, wenn sich `session.stats` ändert.
- `StatsBar.tsx`: Knopf „Check an item“ in `BuildActions`. Test-IDs `item-check-open`, im Dialog `item-check-text`, `item-check-run`, `item-check-card`, `item-check-refused`.
- `styles.css`: Karte und Dialog, Telefonbreite 360 px ohne seitliches Scrollen.

### 4. Tool `check_item` (`app/src/tools/check-item.ts`)

- Lesend (`readOnlyHint: true`, `destructiveHint: false`). Eingabe: `text` (Pflicht, bis 10.000 Zeichen), `slot` (optional, einer der zehn Plätze).
- Beschreibung: Bitte den Spieler, das Item im Spiel mit Strg+C zu kopieren (Spiel auf Englisch) und den Text unverändert einzufügen; gib ihn unverändert weiter; erfinde nie Item-Text; die Zahlen kommen aus der Engine und messen nur den Tausch dieses einen Stücks.
- Wartet auf `buildSettled`; läuft Optimise, kommt der Satz des Pools als `ToolError`.
- Antwort: `item`, `basis` („assumed gear, level L, tier T“ oder „own items“), je Platz `slot`, `replaces`, `verdict`, `damage {before, after, changePercent}`, `damageKind`, `totalEhp {before, after, changePercent}`, `resistances` (nur geänderte), `levelRequirement`, `unmetAttributes`, `notCalculated` (gekürzt wie in `get_uniques`), `grantsSkill`; dazu `assumptions` (der Fuß der Karte als Sätze) und die `dataNote`.
- In `tools/index.ts` eintragen, in `app-tools.ts` verdrahten, `ToolDeps` (`types.ts`) und `fakes.ts` erweitern. Aus „seventeen“ wird „eighteen“ an allen Stellen: `tools/index.ts` (Kommentar), `tools/tools.test.ts`, `tools/app-wiring.test.ts`, `tools/mcp.test.ts`, README (Absatz über die Tools), CLAUDE.md.

### 5. Planungsdateien

`task_plan.md` (Zeile und Haken), `progress.md` (Eintrag mit gemessener Zeit), `README.md` („What works today“: „Paste an item from the game (game set to English) and see what it does for your build“; „Recent changes“; der Satz über die Tools), CLAUDE.md (ein kurzer Absatz zu `checkItem`).

## Tests

Keine echten Item-Texte im Repository. Das Test-Skript lädt kleine Lua-Helfer in die Engine (`HELPERS` wie in `uniques-worn.test.mjs`) und baut den Text **zur Laufzeit aus PoB2s eigenen Daten**. Kein Basis-Name und keine Mod-Zeile steht im Test.

Helfer `clipboardOf(slotName, title, change)` im Test: nimmt das Stück, das der von `createBuild` gemachte Build in dem Platz trägt, und schreibt es im Spielformat: `Item Class: <base.type>`, `Rarity: Rare`, der erfundene Name `title` („Tester's Find“), `item.baseName`, `--------`, `Quality: +N%` wenn `item.quality` über 0, `--------`, `Requires: Level N`, `--------`, `Item Level: N`, `--------`, die Implicit-Zeilen mit „ (implicit)“, `--------`, die Explicit-Zeilen mit aufgelöstem Wert (`itemLib.applyRange` mit `range` und `valueScalar` der Zeile). `change` erhöht optional die erste Zahl der ersten Explicit-Zeile. Getestet wird mit **Ring 1**: Ringe haben keine Rune-Sockel und keine Qualität, so bleibt das Format klein.

Engine (`app/engine/test/item-check.test.mjs`, WebAssembly unter Node, `POB2_CLONE`), ein Build wie in `uniques-worn.test.mjs` (Klasse und Skill über Eigenschaften):

1. **Selbe Zahlen und zwei Ringe:** Die Kopie des getragenen Rings gibt zwei Blöcke (Ring 1 und Ring 2); in Ring 1 ist `after` gleich `before` (Schaden und TotalEHP, auf die letzte Stelle). Mit `slot: "Ring 2"` nur ein Block.
2. **Gleich der vollen Rechnung:** Die Kopie mit `change` in Ring 1: `after` gleich den Zahlen, wenn ein Helfer dasselbe Item wirklich anzieht und voll rechnet (`fullNow`).
3. **Build unverändert:** `stateText()` vor und nach `checkItem` gleich, auch nach einer Ablehnung und nach dem Weg mit voller Rechnung (ein Waffen-Item, das einen anderen Skill gewährt, zur Laufzeit gefunden; findet der Build keins, wird der Teil übersprungen und sagt es).
4. **Ablehnungen** mit dem genauen Satz: leerer Text; 10.001 Zeichen; „Rarity: Rare / Tester's Find / No Such Base“; die Ring-Kopie mit einer Zeile `Unidentified`; ein Fläschchen (Basis zur Laufzeit aus `data.itemBases` mit `flask`, erste nach Name); `slot: "Helmet"` für den Ring.
5. **Nicht gerechnete Zeile:** Eine erfundene Zeile („Tester's whimsy grants nothing at all“) an der Ring-Kopie steht in `notCalculated`.
6. **Level:** `Requires: Level 100` auf einem Build der Stufe 90 → `levelRequirement` 100, `characterLevel` 90.
7. **Alte Antworten unverändert:** `rankUniques` auf demselben Build vor und nach dem Einbau gleich (der bestehende Test in `uniques-worn.test.mjs` deckt `U.fullWith` ab; er muss grün bleiben).

`app/engine/test/head-smoke.test.mjs`: `checkItem` einmal je Klasse mit `clipboardOf` (Ring 1); prüft nur die Form der Antwort, nennt keinen Wert und keinen Namen.

Vitest (`app/build.sh test`):

- `ui/item-check-view.test.ts`: jeder Satz der Karte, die fünf Urteile (auch `attributes`), beide Füße, mit und ohne `playerLevel`, Zweihänder, gewährter Skill, leerer Platz, getragenes Unique als „instead of <Name>“, keine Änderung der Resistenzen → keine Resistenz-Zeile.
- `tools/check-item.test.ts`: Schema, Antwort mit Fake-Engine (erfundene Namen), Ablehnung wird `ToolError` mit dem Satz der Engine, Kürzung langer `notCalculated`-Listen; `size.test.ts` mit großem Text bleibt unter `MAX_ANSWER_CHARS`; die Namensliste in `tools.test.ts`.
- `engine/pool.test.ts` (dort stehen schon die Tests von `verifyTree` und `setFrame`): `checkItem` läuft auf einem Helfer, nicht auf Worker 0, und lehnt mit gesetztem Rahmen ab.

Browser (`app/build.sh e2e`), nur fest:

- `e2e/itemcheck.spec.ts` mit Fake-Engine (`window.__plannerEngine` antwortet auf `checkItem` mit erfundenen Namen): Knopf, Einfügen, Karte mit Urteil und Zahlen, Ablehnung; „360 px phone“: Knopf im More-Blatt, Schrift ab 12 px, Schaltflächen ab 44 px. Vor dem Pull Request mit `--repeat-each=25` auf zwei Kernen.

Befehle: `ENGINE_TEST_FILES=engine/test/item-check.test.mjs app/engine/test.sh <PoB2 clone>` (ebenso `head-smoke.test.mjs` und `uniques-worn.test.mjs`), `app/build.sh test`, `app/build.sh lint`, `E2E_ONLY=e2e/itemcheck.spec.ts app/build.sh e2e`.

## Risiken

- **Vergleich mit angenommener Ausrüstung.** Ein Build der Stufe 90 trägt Ausrüstung der Stufe 90. Ein Fund auf Level 30 sieht dagegen fast immer schlechter aus. Der Fuß der Karte sagt es. Größtes inhaltliches Risiko; die Lösung steht unter „Später“.
- **Spielsprache.** Ein Spiel auf Deutsch kopiert deutschen Text; PoB2 kennt nur englische Basen und Zeilen. Ablehnungssatz und README sagen es.
- **Resistenzen.** Ein Stück ohne Resistenzen ersetzt ein angenommenes mit Resistenzen; das Überleben fällt deutlich. Die Zahl stimmt für „nur dieses Stück tauschen“; die Karte nennt die verlorene Resistenz.
- **Formatänderung zu 1.0.** PoB2 zieht nach; bis dahin lehnt die App sauber ab. Der Engine-Test schreibt das Format selbst und merkt eine Änderung nicht. Ein echter Text darf nur in `$E2E_OUT` liegen, nie im Repository.
- **Telefon.** Der Text liegt meist auf dem PC, auf dem das Spiel läuft. Am Telefon ist der Knopf da, der Nutzen ist am Desktop größer.
- **Zweihänder bei voller Rechnung.** Weapon 2 wird geleert wie auf dem Zweitrechner; Keystones, die eine Nebenhand trotz Zweihänder erlauben, sind nicht nachgebaut. Ein solcher Build mit einem Zweihänder, der einen Skill gewährt, kann eine andere Zahl zeigen als PoB2s Tooltip.
- **Ausgabeschlüssel.** `StrRequirementsOn<Platz>` ist PoB2-intern; fehlt er, Rückfall auf `item.requirements.strMod`.

## Was zuerst wegfällt, wenn der Tag zu kurz ist

1. Resistenz-Zeilen auf der Karte (das Tool behält sie).
2. Die Zeile mit `playerLevel` („You are level 30“).
3. Die volle Rechnung bei gewährtem Skill: dann misst der Zweitrechner und die Karte sagt nur, dass der Skill fehlt. Ablehnen ist keine Lösung, weil fast jeder Zauberstab einen anderen Skill gewährt.

Nicht wegfallen dürfen: Engine-Befehl mit sauberen Ablehnungen, Tests 1 bis 4, Ablehnung während Optimise, Karte mit Urteil (auch `attributes`) und Fuß, Tool `check_item`.

## Später (nach dem Start, nicht in diesem Plan)

- **Am Level des Spielers messen:** Mit fertigem Leitfaden und eingetragenem Level den Schritt des Spielers als `checkpoint` auf einem Helfer rechnen und dort `checkItem` aufrufen. Dann vergleicht die Karte mit dem, was der Plan auf diesem Level annimmt. Erst prüfen, wenn ein echter eingefügter Text nach dem Start gezeigt hat, dass das Lesen funktioniert.
- **Behalten („Wear it“):** Eingang `ownItems: [{slot, text}]` von `createBuild` und `checkpoint` wie `uniques`, eigene Markierung, Schreib-Tool mit Revision und „Undo“. Gezeigt wird dann die Zahl des Fits.
- Strg+V überall in der App, die erweiterte Kopie im Test, ein Live-Spec mit echtem Spieltext.
- Fläschchen, Charms und Juwelen.

## Gegenprüfung (3. Dezember)

Geprüft gegen `api.lua`, `pool.ts`, `unique-find.ts`, `unique-view.ts`, `StatsBar.tsx`, `Header.tsx`, die Tools und den angehefteten PoB2-Stand. Geändert:

1. **Unidentified:** PoB2 hält es nur lokal in `ParseRaw` (Item.lua 521 bis 541); der Plan sagte, PoB2 erkenne es. Jetzt liest `checkItem` die Zeile selbst.
2. **Pool-Muster:** `uncounted` läuft auf Worker 0 (`pool.ts` 526 bis 534), der Plan verlangte zugleich „Muster uncounted“ und „nie Worker 0“. Jetzt das Muster von `verifyTree`/`rankUniques` auf `evaluationSlots`.
3. **Optimise:** Während Optimise hält ein Helfer den Rahmen (`syncForEvaluation`, `pool.ts` 1262 bis 1271), die Messung hätte einen anderen Build verglichen als den auf dem Bildschirm. Jetzt lehnt der Pool ab und der Knopf ist aus.
4. **Plätze:** Eine Schleife über `itemsTab.slots` bringt Swap-, Juwel-, Fläschchen- und Zusatzplätze (Ring 3) und eine zufällig wirkende Reihenfolge. Jetzt eine feste Liste aus zehn Plätzen.
5. **Volle Rechnung bei gewährtem Skill bleibt, ist aber nicht mehr „zuerst streichen“:** Zauberstäbe und Stäbe gewähren über ihre Basis einen Skill, eine andere Basis also einen anderen; ablehnen hätte fast jeden Zauberstab abgelehnt. Neu: die volle Rechnung leert Weapon 2 bei einem Zweihänder (sie tut es nicht von selbst, nur der Zweitrechner, CalcSetup.lua 1228 bis 1238), und `U.fullWith` bekommt einen optionalen Item-Macher statt das Item mit `U.make` zu machen (das setzt `highQuality` und hätte die Qualität angehoben).
6. **Urteil:** Kein eigenes `item-check.ts` mit Schwellen; `uniqueVerdict` und `verdictWithAttributes` werden benutzt. Neu ist das Urteil `attributes`: ohne es hieße ein Stück „besser“, das der Charakter nicht tragen kann (genau der Fehler aus U2). Attribut-Satz aus `attributeSentence`.
7. **„Assumed“:** `U.isOwn` ist auch für ein getragenes Unique wahr; die Karte hätte „instead of the assumed ring“ für ein Unique gesagt. Jetzt gilt nur das seltene Stück des Planers als angenommen.
8. **Test-Text:** Die Stücke des Planers tragen Qualität (`highQuality`) und oft Rune-Sockel; eine Kopie ohne `Quality:`- und Rune-Zeilen hätte Test 1 scheitern lassen. Jetzt schreibt der Helfer `Quality:` und die Tests nehmen Ring 1 (ohne Sockel und Qualität); Ring-Test und Gleichheits-Test sind zusammengelegt.
9. **Gestrichen:** Strg+V überall (Knopf reicht, ein globaler Listener ist ein weiterer Weg, der stören kann); Live-Spec (er hätte PoB2s eigenes Build-Format aus `library:engine:<id>` eingefügt, nicht das Spielformat, und braucht eine CI-Gruppe); Test 8 (erweiterte Kopie).
10. **Verfall des Ergebnisses:** an `session.stats` statt an einem Fingerabdruck; einfacher und deckt jede Änderung.
11. **Toolzahl:** „seventeen“ steht auch in `tools/app-wiring.test.ts`, `tools/mcp.test.ts`, `tools/index.ts` und im README; alle Stellen sind jetzt genannt.
12. **Bestehendes bleibt gleich:** `resistanceState` und `U.fullWith` bekommen nur optionale Parameter; `rankUniques` und die veröffentlichten besten Builds ändern sich nicht (kein `BEST_RULE_VERSION`, kein `GUIDE_FORMAT`).
