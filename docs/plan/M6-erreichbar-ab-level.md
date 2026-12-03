# M6: „Erreichbar ab Level N“ für die Knoten eines Schritts

Offener Punkt aus `task_plan.md`: „Reachable at level N“ für Knoten eines Schritts, die man noch nicht erreicht (Design B). Vom Lead entschieden: nur die Ansicht der App, wie die Karte aus B3. `guideBlocks` ohne Level, Markdown-Text und PDF bleiben byte-gleich, `GUIDE_FORMAT` bleibt 30, `BEST_RULE_VERSION` bleibt 16, kein Aufruf der Engine.

## Was der Spieler sieht

Die Karte „Where you are“ (`WhereCard` in `app/src/ui/GuideDialog.tsx`) sagt heute zum Beispiel: „You are at level 20. You can take the first 1 of this step's 2 passive nodes now. This is step 2 of 3.“ Neu folgt darunter, nur wenn ein Teil der Knoten des Schritts noch fehlt, eine kurze Liste (`data-testid="guide-where-later"`):

- Einleitung: `Still ahead in this step:`
- Ein Eintrag je großem Knoten (nicht `small`); die kleinen Knoten davor werden mitgezählt: `Level 33: Target Notable, after 2 small nodes` (bei einem: `after 1 small node`; ohne kleine: `Level 33: Target Notable`).
- Aufeinanderfolgende Einträge mit demselben Level werden ein Eintrag: `Level 35: Right One and Left Two` (drei und mehr: `A, B and C`), die kleinen Knoten zusammengezählt.
- Kleine Knoten am Ende des Schritts ohne großen danach: `Level 38: 2 small nodes`.
- Höchstens vier Einträge je Liste; der Rest in einer Zeile: `Level 37 to 40: 6 more nodes` (alle im selben Level: `Level 40: 6 more nodes`).
- Aufstiegsknoten getrennt gezählt (eigene Punkte aus `pointsByLevel[].ascendancy`), dieselben Formen mit dem Zusatz `(ascendancy)`: `Level 36: Node 101 (ascendancy)`, Restzeile `6 more ascendancy nodes`.
- Ein Knoten, den die Tabelle bis zum Level des Builds nicht erreicht: `2 nodes need more points than level 40 gives.`

Nebenbei: die Karte sagt bei einem Knoten heute „this step's 1 passive nodes“; `nodes` in `WhereCard` bekommt die Einzahl („this step's 1 passive node“). Nur Ansicht.

## Was es gibt (geprüft)

- `whereYouAre(guide, playerLevel)` in `app/src/guide/blocks.ts`: Schritt über `stepOfLevel`, Punkte des Levels aus `guide.pointsByLevel[min(level, length) - 1]`, vorher ausgegebene Punkte je Liste mit `pointsOfNodes`, Fortschritt über `progressOf` (privat) mit `nodesForPoints`. Ergebnis `WhereYouAre.have.atLevel.{passive,ascendancy}: NodeProgress` (`taken`, `of`, `lastBigNode`, `next`).
- `nodesForPoints`, `pointsOfNodes` in `app/src/guide/order-points.ts`: ein freier Knoten (`OrderNode.free`) kommt mit dem Knoten davor.
- `Guide.pointsByLevel` (`app/src/guide/guide.ts`, Index 0 = Level 1, Länge = Level des Builds), gefüllt in `makeGuide` (`app/src/guide/make.ts`) aus `pointsAtLevel(rules, campaign, level)`; fehlt bei alten Leitfäden.
- `OrderNode.kind` (`small` oder nicht) und `GuideSection.passiveNodes` / `ascendancyNodes` in `guide.ts`.
- `guideSummary` in `app/src/guide/summary.ts` gibt `whereYouAre` ganz als `youAreHere` an das Werkzeug `get_guide` weiter. Darum darf `WhereYouAre` kein neues Feld bekommen.
- `withoutCardFacts` in `GuideDialog.tsx` entfernt im Abschnitt die Zeilen, die die Karte schon sagt (`CARD_PROGRESS`).
- Stil `.guide-where*` in `app/src/ui/styles.css`; reine Ansichtshelfer mit Tests gibt es als `ui/*-view.ts` (`gear-view.ts`, `unique-view.ts`).
- Tests: `app/src/guide/where.test.ts` (Fixture mit `PASSIVE`/`ASCENDANCY` je Level, Byte-Gleichheit ohne Level), feste Spec `app/e2e/guide.spec.ts`, Test „marks the step of the player's level, collapses the earlier ones and keeps the level over a reload“ (die Fake-Guide dort hat heute kein `pointsByLevel`, die Karte zeigt deshalb nur „You are at level 30.“).
- Schrittansicht: `ui/guide-step-view.ts` (`splitSteps`, `stepView`), Leiste `ui/StepStrip.tsx`, Knotendetails `ui/NodeDetails.tsx` (prüft `stepView.value`).

## Schritte

1. `app/src/guide/reach.ts` (rein, ohne Uhr, Zufall, Gebietsschema): `reachLevels(guide, playerLevel): { passive: NodeReach[]; ascendancy: NodeReach[] } | null` mit `NodeReach = { node: OrderNode; level: number | null }` nur für die noch nicht erreichten Knoten des Spielerschritts. Rechnung je Liste: `before` wie in `whereYouAre` (`pointsOfNodes` über die früheren Schritte), für Knoten `k` das kleinste Level `L` (1 bis `pointsByLevel.length`) mit `nodesForPoints(step, max(0, points(L) - before)) > k`; keins: `null`. Null, wenn `whereYouAre` null ist oder kein `atLevel` hat. `blocks.ts` bleibt unverändert; nur `isMarkingLevel`, `stepOfLevel` werden importiert.
2. Ebenda `reachGroups(list, max = 4)`: faltet kleine Knoten in den nächsten großen, legt gleiche Level zusammen, kappt auf `max` Einträge plus Rest, trennt `null`-Knoten ab. Ergebnis: `{ level, toLevel?, names, small, more? }[]` und `unreachable: number`.
3. `app/src/ui/where-view.ts`: `laterLines(groups, kind)` macht die englischen Sätze oben (eigenes `plural`, Zahlen wie `formatGuideNumber`).
4. `WhereCard`: unter dem Satz `<p>` „Still ahead in this step:“ und `<ul class="guide-where-later">`, erst Passiv-, dann Aufstiegszeilen; Stil in `styles.css` (Text nicht unter 0,8 rem, lange Namen umbrechen, `flex-basis: 100%`). Einzahl in `nodes`.
5. Optional, zuerst gestrichen: in `withoutCardFacts` die Zeile „Next big passive node: X, N points away“ weglassen, wenn X in den Kartenzeilen steht (sonst doppelt).
6. Optional, als Erstes gestrichen: Schrittansicht. In `NodeDetails.tsx` bei aktivem `stepView`, wenn der Schritt der des Spielers ist und der gewählte Knoten in `reachLevels` steht: eine Zeile `Reachable at level 33`. Billig (ein Map-Lookup), aber eigene Spec-Prüfung nötig.
7. Planungsdateien: Haken in `task_plan.md`, Eintrag in `progress.md`, eine Zeile oben in „Recent changes“ der README; `app/build.sh readme`.

## Tests

- `app/src/guide/reach.test.ts` mit der Fixture aus `where.test.ts`: (a) Gleichheit mit `whereYouAre`: für jedes Level 2 bis 20 und beide Listen ist die Zahl der Knoten mit `level <= L` gleich `atLevel.*.taken` bei `L` (im selben Schritt); (b) Level 8: Werte von Hand; (c) freier Knoten kommt im Level des Knotens davor, freier Knoten am Schrittanfang ist schon genommen; (d) Aufstiegspunkte zählen nur gegen Aufstiegsknoten; (e) Build gibt weniger aus als das Level: frühere Level; (f) Tabelle reicht nicht: `level: null`; (g) ohne `pointsByLevel`, Level 1 oder ungültig: `null`; (h) Gruppen: Falten, gleiche Level, Kappung, Rest, `unreachable`.
- `app/src/ui/where-view.test.ts`: jede Satzform aus „Was der Spieler sieht“ wörtlich, Ein- und Mehrzahl.
- Byte-Gleichheit: die vorhandenen Tests in `where.test.ts` und `summary.test.ts` laufen unverändert; `git diff --stat` darf `blocks.ts`, `text.ts`, `pdf.ts`, `summary.ts`, `guide.ts` nicht nennen.
- Feste Spec `app/e2e/guide.spec.ts`: die Fake-Guide bekommt `pointsByLevel` für Level 1 bis 40 passend zu ihren fünf Knoten (0 bis Level 9, 1 ab 10, 2 ab 12, 3 ab 20, 4 ab 24, 5 ab 40; Aufstieg 0). Im Test „marks the step of the player's level …“: bei 30 enthält die Karte „none of this step's 1 passive node“ und `guide-where-later` „Level 40: Target Notable“; danach Level 20: „Level 24: A node with a very long name that must wrap“; Feld leeren: keine Liste. Im Abschnitt „leveling guide, phone“ ein Blick bei 360 px: kein waagrechtes Scrollen. Wiederholt mit `--cpus=2 --repeat-each=25 --workers=4`.

## Risiken

- Die Fake-Guide mit `pointsByLevel` ändert den Abschnitt „Where you are“ der Spec (zusätzlich „At level 30 a character has …“). Andere Tests setzen kein Level; Zahl der Abschnitte bleibt 7.
- Die Level setzen voraus, dass der Spieler die früheren Schritte genau so genommen hat und die Quest-Belohnungen holt; der Abschnitt darunter sagt das schon („when the quest rewards up to here are taken“, bleibt durch `withoutCardFacts` stehen).
- Viele Zeilen bei langen Schritten: durch Falten und Kappung höchstens 5 je Liste.

## Kürzungsreihenfolge

1. Schritt 6 (Schrittansicht). 2. Schritt 5 (doppelte „Next big“-Zeile). 3. Telefon-Blick in der Spec. 4. Aufstiegszeilen (nur Passiv). Nie gestrichen: `reach.ts` mit Tests, Kartenliste, Spec-Prüfung am Desktop.

## Gegenprüfung

- Harte Regel „jede Zahl aus PoB2“: die Level sind ein Abzählen über `pointsByLevel` (aus PoB2-Regeln und der genehmigten Kampagnen-Datei) und die Reihenfolge der Engine, dieselbe Art wie `taken` und `pointsAway` aus B3. Kein Modell, kein neuer Spielwert. Haltbar.
- `summary.ts` verteilt `whereYouAre` ganz in `youAreHere`: deshalb eigene Funktion statt neuem Feld; sonst änderte sich die Antwort von `get_guide`. Bleibt so.
- `nodesForPoints` nimmt freie Knoten direkt nach einem bezahlten mit, auch am Listenende: Test (c) deckt das; ein freier Knoten am Schrittanfang hat Level `<=` Spielerlevel und gehört nicht in die Liste (nur Knoten ab Index `taken`).
- `pointsByLevel` deckt nur Level 1 bis zum Level des Builds; ein Spieler darüber ist im letzten Schritt und hat in der Regel alles. `whereYouAre` klemmt den Index; `reachLevels` sucht nur bis `length` und gibt sonst `null`. Korrekt.
- Text unter 12 px ist auf dem Telefon verboten: `.guide-where-step` hat 0,85 rem; die neue Liste nimmt mindestens 0,85 rem.
- `src/guide/` wird von `text.test.ts` auf Uhr, Zufall und Gebietsschema durchsucht: `reach.ts` liegt dort und muss frei davon sein (keine `toLocaleString`). Zahlen formatiert erst `ui/where-view.ts` mit `formatGuideNumber`, das `blocks.ts` exportiert (geprüft).
- Korrektur zu Schritt 3: `plural` in `blocks.ts` ist nicht exportiert; `where-view.ts` schreibt eine eigene kleine Hilfe, `blocks.ts` bleibt unberührt.
- Nicht im Plan: README-Bildschirmfoto. `docs/screenshots/` zeigt nur Baum, Wärmekarte und Suche, nicht die Karte; kein Austausch nötig (außer Schritt 6 ändert `guide-step.png` sichtbar).
