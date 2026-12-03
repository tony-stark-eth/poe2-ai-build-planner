# M6: Begründung mit Zahlen

Stand: 3. Dezember (nach Gegenprüfung, diese Fassung wird gebaut). Anlass: Rang 1 der gereihten Vorschläge in
`reports/wettbewerb-2026-12/gegenpruefung-fable.md`, Abschnitt 5. Der Auftraggeber hat am 3. Dezember entschieden
weiterzumachen. Die App bleibt die Mitte („ein Tipp, bestes Build, Leitfaden“), der Assistent ist eine Zugabe. Code-Freeze
ist am Abend des 6. Dezember. Dieser Plan ist darum das Kleinste, das den Nutzen bringt: an einem Tag von einem Agenten zu
bauen und zu testen.

## Zielbild

Ein Gelegenheitsspieler vertraut einem Guide, weil der Autor sagt, *warum*. Unsere App rechnet das Warum schon aus, zeigt
es aber an den wichtigsten Stellen nicht. Ziel: Bei jeder Support Gem und bei jedem gewählten Wert der Ausrüstung steht
**eine** Zahl, die die Wahl begründet, in einem kurzen Satz. Jede Zahl kommt aus der Engine. Kein Satz rechnet zwei Zahlen
zusammen.

Eine Zahl, eine Bedeutung, überall gleich: **was die Sache bringt, während alles andere an seinem Platz bleibt** („mit ihr
gegen ohne sie“). Das ist genau das, was `planPiece` für jeden Gear-Wert schon misst (`gainOf(figure, ohne)`), und das,
was dieser Plan für jede Support Gem neu misst.

## Befund: Was schon gemessen wird und was davon verloren geht

| Stelle | Was gemessen wird | Womit | Heute sichtbar? |
|---|---|---|---|
| Optimise, Liste der Zweige (`optimise.ts`, Effekt `stopCompositionWatch`) | was jeder Zweig für das Ziel und die andere Seite bringt, „+4.2 %“ | Kandidatenrechner (`evaluateMany`) | ja |
| Optimise, „Show the order“ (`order-rows.ts`, `stepGain`) | Gewinn je Schritt | Kandidatenrechner | ja |
| Knoten-Tooltip bei eingeschalteter Heatmap (`NodeDetails.tsx`, `heat.ts`) | was ein **nicht** genommener Knoten allein brächte | `nodePower`, Kandidatenrechner | ja; für einen genommenen Knoten nichts |
| Helfer-Skills (`HelperSkills.tsx`) | Gewinn je Skill in seiner Runde | volle Rechnung | ja, „+18.0 %“ |
| Gear-Werte (`planPiece` in `api.lua`, auf jedem Teil nach `capSuffixes`) | je Wert: Teil mit gegen Teil ohne diesen Wert (`damage`, `ehp`); je Teil: gegen die nackte Basis | misc-Rechner, innerhalb von `withoutSupports`: Hauptskill **ohne** Support Gems, ohne Helfer-Skills, Quest-Belohnungen „None“ | **nein** in der App: `gear-view.ts` zeigt nur das Wort aus `why`. Die Zahlen liegen in `AssumedGear.gear` (`storedPlan` hält das ganze Teil), also auch bei gespeicherten und veröffentlichten Builds |
| Support Gems (`chooseSupports`, Zeile ~1961) | jede passende Gem je Runde | misc-Rechner, `skipEHP` | **nein**. Behalten werden `id`, `name`, `tier` |
| Waffenbasis (`measuredWeaponBase`) | bis zu drei Basen als Rare, nur der Sieger kommt zurück | misc-Rechner, auf einem Build **ohne** Rüstung, Schmuck und Support Gems | nein (bleibt so, siehe „Nicht in diesem Plan“) |
| Werkzeuge | `evaluate_nodes` mit `remove` beantwortet „was bringt dieser Knoten“; `get_build` reicht `mainSkillSupports` unverändert durch | wie oben | Support- und Gear-Gründe fehlen |

Kernaussage: Für die Gear-Werte kostet die Begründung **nichts**, die Zahlen liegen schon in der App. Für die Support Gems
kostet sie einen kleinen Durchgang: je gewählter Gem eine Rechnung ohne sie (höchstens fünf, zu heute etwa Runden ×
Kandidaten Rechnungen; unter 2 %).

## Entscheidung: Die kleinste Menge an Stellen

1. **App, Support Gems** (aufgeklappte Zeile unter „Assumed gear“): je Gem ein Satz mit ihrer Zahl.
2. **App, Dialog „Assumed gear“**: je gewähltem Wert seine Zahl statt nur des Wortes.
3. **Leitfaden (Dialog, Text und PDF)**: an einer Support Gem, die in diesem Schritt **neu** ist, ihre Zahl.
4. **Werkzeug**: kein neues. `get_build` reicht die Support-Zahl von selbst weiter (ein Halbsatz in der Beschreibung).
   Optional (zuerst streichen): `get_build` nimmt `slot` und antwortet dann die Werte dieses Teils mit ihren Zahlen.

Bewusst **nicht** in diesem Plan:

- **Optimise-Karten**: haben die Zahl je Zweig schon.
- **„Der nächstbeste Knoten bringt 3,1 %“ und „Chosen over <Gem>“**: eine zweite Zahl mit anderer Bedeutung (Gewinn in
  der Runde statt „mit gegen ohne“) neben der ersten verwirrt mehr, als sie erklärt. Später, wenn der Spieler danach fragt.
- **Waffenbasis-Satz**: Die Basen werden auf einem Build ohne Rüstung, Schmuck und Support Gems gemessen, und die Mods des
  gemessenen Kandidaten sind nicht die, die das Teil am Ende trägt (es wird in der Schleife über `GEAR_PIECE_ORDER` neu
  gewählt). Ein ehrlicher Satz wäre lang und für einen Gelegenheitsspieler wertlos. Außerdem ginge ein am Item hängendes
  Feld bei `replacePiece` verloren (neues Item).
- **Wert des ganzen Teils** („All its stats together …“): mehr Zeilen auf dem Telefon, kaum mehr Vertrauen.
- **Tooltip „ohne diesen Knoten“** für genommene Knoten: kostet eine Rechnung je Tipp. `evaluate_nodes` kann es für den
  Assistenten schon.
- **Neues Werkzeug `explain_choices`**: das achtzehnte Werkzeug mit eigener Beschreibung, Größen- und Namens-Tests ist vor
  dem Freeze zu viel für das, was `get_build` fast umsonst liefert.
- **`createBuild` mit Gründen**: Die App macht ein Build als Gerüst (`skeleton: true`) und passt es danach mit `checkpoint`
  an; die Gründe kommen also immer aus `checkpoint`.

## Was der Spieler sieht

Alle Prozente sind ganze Zahlen mit „about“, wie heute in „Upgrade first“ (`upgradeLine` in `guide/gear.ts`, rundet mit
`Math.round(ratio * 100)`). Rundet die Zahl auf 0: „under 1 %“. Ist sie 0 oder kleiner (eine später gewählte Gem hat ihre
Wirkung übernommen): „almost nothing now“. Platzhalter wie `<Gem>` stehen hier für Namen, die zur Laufzeit aus PoB2 kommen.

### App, Support Gems (aufgeklappt)

Unter den Gem-Tasten je Gem eine Zeile, `data-testid="support-why-<id>"`:

- „<Gem>: about 18 % more damage with it.“
- „<Gem>: under 1 % more damage with it.“ / „<Gem>: almost nothing now.“
- Ohne das Feld (gespeichertes Build von vorher, veröffentlichtes bestes Build): keine Zeile.

Der feste Text unter der Liste wird zu:

„Picked by calculated damage, one at a time. Each percentage is what the gem adds with the others in place, measured
before helper skills; they do not add up to the numbers at the top. Some only pay off under conditions the calculation
does not check. Tap one to leave it out: the planner then picks another in its place, so you lose less than the
percentage.“

Der letzte Halbsatz ist wichtig: Wer eine Gem weglässt, bekommt eine andere; die Zahl ist nicht der Verlust beim Tippen.
Die zugeklappte Zeile („Support gems: …“) bleibt, wie sie ist.

### App, Dialog „Assumed gear“

- Ein Wert mit `why` `damage` oder `defence` zeigt statt des Wortes: „about 6 % more damage“ bzw. „about 4 % more hit
  points“ (die Zahl, die zum Grund gehört: `damage` bzw. `ehp`). Rundung wie oben. Ist die Zahl `null` (Teil ohne
  Messung): das alte Wort.
- Resistenzen und Vorlagen-Werte behalten ihr Wort („resistance“, „extra“).
- Unter „How this gear is chosen“ ein Satz dazu: „A percentage is what the stat adds with the other stats of the piece in
  place, measured on the main skill without Support Gems. It shows why the stat was chosen; the percentages do not add up
  to the numbers at the top.“

### Leitfaden (Dialog, Text und PDF, dieselben Blöcke)

- Gem-Zeile einer **neuen** Gem: „<Gem> (tier 3), new, about 18 % more damage“. Gems, die schon da waren, bleiben ohne
  Zahl (sonst stünde in jedem Schritt eine Zahl an jeder Gem).
- Unter den Annahmen, einmal, nur wenn mindestens eine Gem eine Zahl trägt: „A percentage next to a new Support Gem is what
  it adds with the step's other gems in place, measured before helper skills; it explains the choice and does not add up to
  the step's numbers.“
- Ohne die neuen Felder sind Blöcke, Text und PDF Byte für Byte wie vorher.
- Der Satz entsteht in `blocks.ts` (`GroupGem.note`, fertiger Text); `GuideDialog.tsx` zeigt `note` nur an, formatiert
  nichts (die Regel „the view formats nothing itself“).

`GUIDE_FORMAT` steigt (heute 29). Die Zahl setzt der Lead (andere Zweige heben sie auch).

### Werkzeug `get_build`

- `mainSkillSupports` trägt je Gem `adds` (Anteil, z. B. 0.18) von selbst, sobald `ChosenSupport` das Feld hat.
- Beschreibung, ein Halbsatz: „each support gem's `adds` is the fraction the damage figure gains with it, the other gems in
  place, measured while choosing and before helper skills (absent for a build made before; the fractions do not add up)“.
- Für Knoten bleibt `evaluate_nodes` mit `remove`; die Beschreibung von `get_build` verweist nicht neu darauf.
- Optional `slot`: siehe Schritt 5.

## Genau oder schnell: Was jede Zahl ist

| Zahl | Rechnung | Wann gemessen |
|---|---|---|
| Kopfzeile, Zahlen je Leitfaden-Schritt, geprüfter Optimise-Vorschlag | volle Rechnung (`checkpoint`, `verifyTree`, Fit) | am fertigen Build: **genau** |
| Optimise-Zweige, Reihenfolge, Heatmap, `evaluate_nodes` | Kandidatenrechner (`evaluate`, `evaluateMany`, `nodePower`); gleich `setTree` laut `evaluate.test.mjs` | am Baum auf dem Schirm |
| Support Gem `adds` (neu) | PoB2s misc-Rechner (dieselben Formeln) mit `skipEHP` | während der Wahl im Fit: nach dem Gear, **vor** Helfer-Skills, Trigger-Skill und Quest-Wahl |
| Gear-Wert `damage`/`ehp` | misc-Rechner | während der Wahl: auf dem Hauptskill **ohne** Support Gems, ohne Helfer-Skills |

Keine dieser Begründungszahlen kommt aus dem Kandidatenrechner für Knoten; ein Widerspruch Kandidatenrechner gegen
`setTree` kann sie nicht verfälschen. Sie sind genau für den Zustand, in dem gewählt wurde, und dieser Zustand ist nicht
der der Kopfzeile. Darum:

- Jeder Satz vergleicht nur „mit“ gegen „ohne“ in **derselben** Messung und nennt nie die Kopfzeile als Bezug.
- Ein fester Satz sagt, wann gemessen wurde und dass die Prozente sich nicht zur Kopfzeile summieren (App, Leitfaden,
  `get_build`: derselbe Inhalt).
- „about“ und ganze Prozente: Die Zahl erklärt die Wahl, sie verspricht keinen Wert im Spiel.
- Kein TypeScript rechnet eine Begründung aus zwei Engine-Zahlen, außer dem Runden. `adds` rechnet die Engine mit
  `gainOf`, wie bei Gear und Helfer-Skills.

## Schritte

1. **Engine** (`app/engine/lua/api.lua`). `checkpoint` liest `req.reasons == true` und reicht es als Argument an
   `chooseSupports` (nur für die Haupt-Gruppe; `chooseTriggerSupports` und `setSupports` geben nichts mit). Nach der
   letzten Runde, noch in `withCalcsView`: je gewählter Gem ihre Instanz aus `group.gemList` nehmen (`table.remove`), mit
   `figureWith(nil)` rechnen, dieselbe Tabelle an dieselbe Stelle zurücklegen (`table.insert`); `adds = gainOf(best,
   ohne)` mit `best` = Zahl nach der letzten Runde. Die Wahl und die Gem-Liste ändern sich nicht. `madeReply` schreibt
   `,"adds":<jnum>` an eine Support, **wenn das Feld da ist**; so bleibt jede Antwort ohne `reasons` Byte für Byte gleich
   (wie `slotUpgrades`), und `madeReply` braucht kein neues Argument.
2. **Protokoll und Fit** (`app/src/engine/protocol.ts`, `app/src/guide/fit.ts`). `ChosenSupport.adds?: number`,
   `CheckpointRequest.reasons?: boolean`. `fitRequest` setzt `reasons: true` **immer** (kein neues `FitInput`-Feld): der
   Fit auf dem Schirm, `fitOnHelper`, die Unique-Suche und die Schritte des Leitfadens bekommen so dieselben Felder, und
   „Kopfzeile gleich letzter Leitfaden-Schritt“ bleibt. Speichern und Laden: `named` in `session.ts` (Zeile ~1693)
   übernimmt alle Felder schon (`...x`); nur ein Test, dass `adds` überlebt. `choiceKey` bleibt (nur ids).
3. **App, Support Gems** (`app/src/ui/SupportGems.tsx`, neue reine Datei `app/src/ui/support-reasons.ts` mit
   `supportReason(s)`, Rundung einmal in einer gemeinsamen Funktion neben `upgradeLine` in `guide/gear.ts`). Neuer fester
   Text. Telefon: umbrechen, keine Schrift unter 0,8 rem, `styles.css`.
4. **App, „Assumed gear“** (`app/src/ui/gear-view.ts`: `GearViewStat.tag` wird bei `damage`/`defence` mit Zahl der Satz
   von oben; `GearDialog.tsx` unverändert, falls es `tag` nur ausgibt; der Satz in `how`).
5. **Leitfaden** (`app/src/guide/blocks.ts`: `GroupGem.note?: string`, gesetzt bei Zeile ~672 nur für `isNew` mit
   `adds`; `groupItems` hängt `, <note>` an; der feste Satz unter den Annahmen; `app/src/ui/GuideDialog.tsx` zeigt
   `note`). `GUIDE_FORMAT` hebt der Lead.
6. **Werkzeug** (`app/src/tools/get-build.ts`): Halbsatz in der Beschreibung. Optional (zuerst streichen): Eingabe
   `slot` (ein Platzname wie in `gearPlan`), Antwort `gear: {slot, base, stats: [{text, why, adds: {damage, ehp}}]}` nur
   für diesen Platz; ohne `slot` unverändert. Dann `size.test.ts` mit großem Teil.
7. **Planungsdateien und README** (`task_plan.md`, `progress.md`, `README.md`, CLAUDE.md-Absatz zu „The gear plan of a
   made build“ und zu `checkpoint`): macht der Lead beim Zusammenführen.

## Tests

- **Engine** `app/engine/test/reasons.test.mjs`, Lauf:
  `ENGINE_TEST_FILES=engine/test/reasons.test.mjs app/build.sh engine-test <PoB2 clone>`.
  - Dieselbe `checkpoint`-Anfrage mit und ohne `reasons`: nach Entfernen von `"adds"` sind beide Antworten gleich
    (Wahl, Zahlen, Gem-Reihenfolge). Zwei Klassen, Level 20 und 90 (vier Paare reichen; jedes kostet Sekunden).
  - Jede gewählte Gem hat `adds` als Zahl; die zuletzt gewählte hat `adds` > 0.
  - Ohne `reasons` steht kein `"adds"` in der Antwort. Die Grundlinien-Tests (`TRIGGER_BASELINE_API`,
    `UNIQUES_BASELINE_API`) laufen ohne `reasons` und bleiben gleich; einmal laufen lassen.
- **Vitest** (`app/build.sh test`):
  - `app/src/ui/support-reasons.test.ts`: jeder Satz, „under 1 %“, „almost nothing now“ bei ≤ 0, keine Zeile ohne Feld.
  - `app/src/ui/gear-view.test.ts`: Zahl bei `damage` und `defence`, Wort bei `resistance`, `template` und bei `null`.
  - `app/src/guide/fit.test.ts`: `reasons: true` im Ergebnis (das bestehende `toEqual` anpassen).
  - `app/src/guide/blocks.test.ts`, `guidetext.test.ts`, `pdf.test.ts`: neue Gem mit `adds` hat den Satz, alte nicht;
    der feste Satz einmal; ohne Felder gleiche Bytes wie vorher.
  - `app/src/engine/session.test.ts`: `adds` überlebt Speichern und Laden; altes Build lädt.
  - `app/src/tools/get-build.test.ts`: `adds` wird durchgereicht; der Test auf „delete“ in Beschreibungen läuft mit.
- **e2e, fest** (`app/build.sh e2e`): in `e2e/newbuild.spec.ts` gibt die Fake-Engine `adds`; nach dem Aufklappen ist ein
  `support-why-*` sichtbar, im Gear-Dialog steht bei einem Wert „% more“; die 360-px-Prüfung (Schrift, Höhe) bleibt grün.
  Vor dem Pull Request mit `--cpus=2 --repeat-each=25 --workers=4` wiederholen.
- **e2e, live** (`E2E_ONLY=e2e/phoneflow.spec.ts E2E_CPUS=2 app/build.sh e2e`, einmal mit und einmal ohne `E2E_OUT`):
  nach „New build“ zeigt die aufgeklappte Liste eine Zeile mit „more damage with it“, und der Leitfaden hat mindestens eine
  Gem-Zeile mit „more damage“. Die Debug-Zeiten der Fits gegen einen Lauf von `main` ansehen (Mehrkosten).

## Risiken

- **Veröffentlichte beste Builds** (der Hauptweg des Gelegenheitsspielers) tragen `adds` erst, wenn sie neu angepasst
  werden: Beim Öffnen läuft kein Fit. Die Gear-Zahlen und der Leitfaden haben die Gründe sofort (der Leitfaden rechnet
  jeden Schritt neu); nur die Zeilen unter „Support gems“ fehlen bis dahin (leer, kein Fehler). Siehe „Offen“.
- **Missverständnis „Summe“** und **„Weglassen kostet so viel“**: Der feste Text sagt beides. Gems wirken zusammen:
  Eine früh gewählte Gem kann mit allen anderen fast nichts mehr bringen; der Text sagt es („almost nothing now“) und
  glättet nichts.
- **Bezug der Gear-Zahlen**: gemessen ohne Support Gems. Der Satz sagt es.
- **Mehrkosten**: höchstens fünf Rechnungen je Fit und je Leitfaden-Schritt; im live-Lauf prüfen.
- **Zurücklegen der Gem**: Wird die Instanz nicht als dieselbe Tabelle an dieselbe Stelle gelegt, ändern sich spätere
  Rechnungen; der Engine-Test „mit gegen ohne `reasons`“ fängt das.
- **Zwei Zweige heben `GUIDE_FORMAT`**: nach dem Rebase von Hand setzen.

## Zuerst streichen, wenn der Tag zu kurz ist

1. `slot` in `get_build` (Schritt 6, optionaler Teil).
2. Der Leitfaden (Schritt 5): dann kein `GUIDE_FORMAT`-Sprung; App und `get_build` tragen die Zahlen allein.

Nicht streichen: Engine-Feld `adds`, die Zeile in der App, die Gear-Zahlen im Dialog. Das ist der Kern, und der Gear-Teil
kostet keine Engine-Arbeit.

## Offen (für den Lead)

- `GUIDE_FORMAT`: welche Zahl, vor oder nach anderen Zweigen, die sie heben?
- Beste Builds: `BEST_RULE_VERSION` nur dafür zu heben heißt, dass jede App bis zum neuen Veröffentlichen das Build selbst
  rechnet (Minuten je Klasse). Vorschlag: nicht dafür heben; hebt ein anderer Zweig vor dem Freeze ohnehin, kommen die
  Felder mit.
- README-Zeile unter „What works today“ („Every Support Gem and gear stat says what it adds“): mit diesem Zweig.

## Gegenprüfung

Geprüft am Code in `.worktrees/why` (3. Dezember). Geändert:

- **Eine Zahl statt drei je Gem.** Der Entwurf hatte Rundengewinn, Zweitbesten und „ohne sie“ (mit anderem Vorzeichen).
  Drei Zahlen mit verschiedener Bedeutung an einer Gem versteht ein Gelegenheitsspieler nicht. Jetzt `adds` =
  `gainOf(mit, ohne)`, also dieselbe Richtung und Bedeutung wie die Gear-Werte aus `planPiece` („mit gegen ohne, alles andere
  bleibt“). `gain` und `next` sind gestrichen.
- **Ehrlichkeit beim Weglassen.** „Without it: 18 % less“ neben „Tap one to leave it out“ hätte getäuscht: Der Fit wählt
  dann eine andere Gem, der Spieler verliert weniger. Der feste Text sagt das jetzt.
- **Waffenbasis gestrichen.** `measuredWeaponBase` misst auf einem Build ohne Rüstung, Schmuck und Support Gems (in
  `equipGear` kommen die Waffen zuerst, alles in `withoutSupports`), und die Mods des gemessenen Kandidaten sind nicht die
  getragenen. Außerdem hätte `plannerBases` am Item `replacePiece` nicht überlebt (Zeile ~1770 legt ein neues Item an).
- **Kein neues Werkzeug.** `get_build` reicht `mainSkillSupports` schon unverändert durch (`get-build.ts` Zeile ~106);
  das Feld kommt von selbst. Ein achtzehntes Werkzeug kostet Tests und Doku vor dem Freeze.
- **Nur `checkpoint`, immer im Fit.** Die App macht Builds als Gerüst und passt sie mit `checkpoint` an; `createBuild`
  braucht die Option nicht. `fitRequest` setzt `reasons` immer, statt eines `FitInput`-Felds: Bildschirm und Leitfaden
  bleiben gleich, ein Schalter weniger. `madeReply` schreibt das Feld, wenn es da ist; kein neues Argument.
- **Speichern** braucht keinen neuen Parser: `named` übernimmt alle Felder (`...x`).
- **Leitfaden: nur neue Gems** tragen die Zahl, und der Text entsteht in `blocks.ts` als `note`; der Dialog
  (`GuideDialog.tsx`, im Entwurf vergessen) zeigt ihn nur an.
- **Gear-Dialog kleiner:** nur die Zahl zum Grund (`damage` oder `ehp`), kein Wert je Teil.
- **Gestrichen:** Tooltip für genommene Knoten, „Chosen over“, Wert je Teil.
- **Klarstellung „genau oder schnell“:** Keine Begründungszahl kommt aus dem Kandidatenrechner für Knoten; alle sind
  Messungen von PoB2s misc-Rechner im Zustand der Wahl, nicht in dem der Kopfzeile.
- **Veröffentlichte beste Builds** als Hauptrisiko benannt: Beim Öffnen läuft kein Fit, die Gem-Zeilen fehlen dort bis zur
  nächsten Anpassung.
- **Spielnamen** aus den Beispielen genommen (Platzhalter `<Gem>`).
- Engine-Test von sechs auf vier Paare verkleinert; `fit.test.ts` ergänzt (sein `toEqual` bricht sonst).
