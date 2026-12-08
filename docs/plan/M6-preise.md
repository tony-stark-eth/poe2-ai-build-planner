# Uniques mit Preis und Handels-Link

Stand: 3. Dezember 2026, nach der Gegenprüfung (letzter Abschnitt). Rang 5 der Gegenprüfung (`reports/wettbewerb-2026-12/gegenpruefung-fable.md`, Abschnitt 5), Punkt „Uniques aus PoB2 im Slot durchrechnen, mit Link auf die Handelsseite“ in M6. Ziel: fertig vor dem Einfrieren am 6. Dezember abends, gebaut und geprüft an einem Tag.

Probelauf (3. Dezember): `core.primary` ist da (`divine`), es gibt keinen `Last-Modified`-Kopf und nur einen schwachen ETag, rund 660 Stücke, rund 31 KB. Offene Fragen 1 und 2 sind damit beantwortet. Preise sind in Divine Orb; etwa ein Drittel der Stücke liegt unter 0.01, die Zeile sagt dann „Under 0.01 <Währung> on poe.ninja“. Das Listenfeld aus Entscheidung 5 ist nicht in der Datei (nur Name, Base, Preis); die Zahl der Angebote nutzt die App nicht. Der User-Agent ist „poe2-ai-build-planner (+https://github.com/tony-stark-eth/poe2-ai-build-planner)“. Der Merge braucht das Ja des Auftraggebers (Offen, Frage 1); die Texte in README und `CLAUDE.md` schreibt der Lead.

Einheit je Stück (Entscheidung des Leads, 3. Dezember): Die Einheit wird je Stück aus den Kursen von poe.ninja gewählt, weil die meisten Stücke weit weniger als eine Einheit der primären Währung kosten (rund 85 Prozent unter 1, ein Drittel bis die Hälfte unter 0.01). Die Datei hat dafür das Format 2 (siehe „Die Datei“).

## Problem

Die App misst Uniques am Build und listet die, die helfen (`docs/plan/M6-uniques.md`). Ein Gelegenheitsspieler fragt dann zwei Dinge: Kann ich mir das leisten? Wo bekomme ich es? Heute sagt die App nur „Fund oder Handel“.

## Was der Spieler sieht

Ort: der Abschnitt „Unique items“ im Dialog „Assumed gear“ (`ui/UniqueItems.tsx`). Jede gelistete Zeile bekommt zwei Dinge unter ihren Zahlen. Sonst ändert sich nichts.

Je Zeile:

- Mit Preis: „About 12 Exalted Orb on poe.ninja“. Die Währung ist der Name, den die Preisdatei nennt (siehe unten), nie ein Wort aus dem Code.
- Datei da, aber kein Preis für das Stück: „No price on poe.ninja“.
- Ein Link: „Find it on the trade site“. Er öffnet die Suche der offiziellen Handelsseite nach genau diesem Unique im Systembrowser (Tauri) oder in einem neuen Tab (Web). Ohne Datei (also ohne Liga) gibt es keinen Link.

Einmal unter der Liste (vor „12 items calculated in full …“):

- Frisch (jünger als 24 Stunden): „Prices from poe.ninja for the Standard league, 3 hours old. The trade site shows what is offered now.“
- Alt (24 Stunden oder älter): „Prices from poe.ninja for the Standard league, 2 days old, so they may be out of date. The trade site shows what is offered now.“
- Keine Datei bekommen: „No prices: the price list could not be loaded.“ Dann keine Preiszeilen und keine Links.
- Während die Datei geladen wird: kein Satz.

Das Alter heißt: „less than an hour old“, „1 hour old“, „N hours old“, „1 day old“, „N days old“. Eine Zeit in der Zukunft (falsch gestellte Uhr) gilt als „less than an hour old“. Keine Uhrzeit, kein Datum: Das Alter braucht keine Gebietsschema-Einstellung.

Zahlen: Erst runden, dann nach dem gerundeten Wert die Form wählen (9.96 wird „10“). Ab 10 ganze Zahl („12“, „1250“, ohne Tausenderpunkt); von 1 bis unter 10 eine Nachkommastelle, „.0“ fällt weg („3.5“, „4“); unter 1 zwei Nachkommastellen („0.35“); was auf 0.00 rundet, heißt „under 0.01“.

About (`ui/AboutDialog.tsx`), neuer Eintrag `<dt>Prices</dt>` nach „Passive tree“:

- „Prices of unique items come from poe.ninja. A workflow of this project collects them every three hours and publishes them on the project's page; the app reads that page and never contacts poe.ninja. Prices are approximate.“ „poe.ninja“ ist ein `ExternalLink` auf `https://poe.ninja/poe2/economy`.

README, Abschnitt „Credits“ (Path of Building bleibt zuerst), die Zeile zu poe.ninja wird:

- „**[poe.ninja](https://poe.ninja/)** lists the public ladder builds that serve as test references, and its economy data give the approximate prices shown next to unique items. A workflow of this project fetches them every three hours; the app never contacts poe.ninja.“

Nicht dabei: Leitfaden, Text und PDF zeigen keine Preise (der Leitfaden bleibt frei von Uhr und Zufall; `GUIDE_FORMAT` bleibt). Die Tools bleiben, wie sie sind (`get_uniques` ohne Preis). Der Test-Haken `window.__plannerUniques` bleibt, wie er ist.

## Was schon da ist (geprüft)

- Die Liste: `engine/unique-session.ts`, `engine/unique-find.ts` (`UniqueRow` mit `name` „Name, Base“ und eigenem Feld `base`), `ui/unique-view.ts` (`rowView`, `splitName`, alle Sätze), `ui/UniqueItems.tsx`.
- Links in den Systembrowser: `ui/ExternalLink.tsx`, ein echtes `<a href target="_blank">`; in Tauri ruft der Klick `openUrl` des Opener-Plugins. Die Freigabe in `app/src-tauri/capabilities/default.json` lässt heute nur `https://github.com/**` zu.
- Lesen von der eigenen Pages-Adresse: `best/published.ts` (`no-cache`, 8 Sekunden, jeder Fehler heißt „nicht da“). `connect-src` in `tauri.conf.json` enthält `https://tony-stark-eth.github.io`. Pages antwortet mit `access-control-allow-origin: *` (`M6-vorab.md`).
- Feste e2e-Specs: `serveFixture` in `app/e2e/support.ts` beantwortet `best/**` mit 404, damit kein fester Test das echte Pages liest.
- Gzip im Browser: `engine/pob-code.ts` nutzt `CompressionStream`; Vitest läuft in Node (`environment: "node"`), wo es die Klasse auch gibt.
- Veröffentlichen auf Pages: `.github/workflows/best-builds.yml`, Job `publish`. Heute enthält die Seite nur `best/`. `scripts/best-index.mjs merge` lässt Einträge, deren Datei fehlt, aus dem Index fallen; ein Index nennt also nur Dateien, die beim Schreiben da waren.

## Der Handels-Link

Aus PoB2s Code (gepinnter Commit `601768bd`):

- Packen: `tradeHelpers.B64GzipEncode` (`TradeHelpers.lua`, Zeile 603): `Deflate(str, true)` ist gzip (`_SimpleGraphic.def.lua`: `isGzip`), dann Base64 mit `-` statt `+` und `_` statt `/`, `=` bleibt.
- Form mit Realm: `https://www.pathofexile.com/trade2/search/poe2/<Liga>/<Abfrage>` (`TradeQuery.lua`, Zeile 1129 über `buildUrl`, und `CompareBuySimilar.lua`, Zeile 184 bis 192, wenn der Realm „PoE2“ gewählt ist).
- Achtung: PoB2 nutzt auch die Form ohne `poe2` (`TradeQuery.lua`, Zeile 1398, und `CompareBuySimilar.lua` mit dem Vorgabe-Realm „PC“). Welche die Seite für PoE2 erwartet, sagt der Code nicht eindeutig. Gebaut wird die Form mit `poe2`; die Abnahme klickt sie. Ersatz in dieser Reihenfolge: ohne `poe2`, dann `?q=`.
- Liga: PoB2 ersetzt jedes Zeichen außer Buchstaben, Ziffern und `-._~` durch `%XX` (Leerzeichen also `%20`). In TypeScript `encodeURIComponent` (gleich für alle Zeichen, die in Liganamen vorkommen).
- Abfrage wie PoB2s Unique-Suche (`CompareBuySimilar.lua`, `isUnique`): `{"status":{"option":"available"},"stats":[{"type":"and","filters":[]}],"name":"<Name>","type":"<Base>"}`. Name aus `splitName(row.name).name`, Base aus `row.base`; beides kommt aus PoB2s Daten zur Laufzeit. Die Daten des gepinnten Commits haben keine „Foulborn“-Uniques, also kein Abschneiden wie in PoB2.
- Der Link wird nur geöffnet, nie abgerufen.

Packen ist asynchron. Ein `<a>` braucht seine Adresse beim Zeichnen, darum baut die Liste alle Links einmal, sobald Zeilen und Datei da sind, und zeigt jeden Link erst, wenn seine Adresse steht. (Eine Popup-Sperre trifft ein echtes `<a>` nicht.)

## Die Preise

### Woher

poe.ninja erlaubt nur die Economy-Endpunkte und will keine Anfragen von Spielergeräten (`poe-ninja-api.txt`, ganz gelesen). Also:

- Ein Workflow fragt, nie die App.
- Nur `GET https://poe.ninja/poe2/api/economy/leagues` und `GET https://poe.ninja/poe2/api/economy/stash/current/item/overview?league=<id>&type=<Typ>` mit `UniqueWeapons`, `UniqueArmours`, `UniqueAccessories` (die App misst nur Waffe, Rüstung, Schmuck). Vier Anfragen je Lauf, ein Lauf alle drei Stunden.
- User-Agent: `poe2-ai-build-planner-prices/1 (+https://github.com/tony-stark-eth/poe2-ai-build-planner)`. Keine E-Mail (vom Auftraggeber so freigegeben).
- Bedingte Anfragen: `If-None-Match` und `If-Modified-Since` mit den Werten der zuletzt veröffentlichten Datei. Antworten alle drei mit 304, wird nichts veröffentlicht.
- Kein Wiederholen bei 403, 429 oder 5xx, kein Umgehen einer Sperre (auch nicht einer Bot-Prüfung, die GitHubs Rechner treffen kann). Jede Antwort außer 200 und 304 beendet den Lauf rot, ohne Veröffentlichen.
- Liga: der erste Eintrag (laut poe.ninja die aktuelle Liga). `id` für die Anfragen, `name` für den Satz und den Link. Wechselt die Liga, gelten die gemerkten ETags nicht.

### Die Datei

`https://tony-stark-eth.github.io/poe2-ai-build-planner/prices/uniques.json`, nur auf Pages, nie im Repository:

```json
{
  "format": 2,
  "source": "poe.ninja",
  "league": { "id": "…", "name": "…" },
  "currencies": [{ "id": "…", "name": "…" }, { "id": "…", "name": "…" }],
  "dataTime": "2026-12-11T14:05:00Z",
  "sources": { "UniqueWeapons": { "etag": "…", "lastModified": "…" } },
  "items": [["<Name>", "<Base>", 12.5, 0]]
}
```

- `currencies`: nur die Einheiten, die mindestens ein Stück nutzt, die primäre Bezugswährung (`core.primary`) zuerst. Das Skript liest `core.primary`, `core.rates` (Währungs-Id → wie viel dieser Währung eine Einheit der primären wert ist) und die Namen aus `core.items` der Stash-Antwort; fehlt `core.primary` oder ihr Name, veröffentlicht es nicht (keine Zahl ohne Einheit). Nie steht ein Kurs oder ein Währungsname als Konstante im Code.
- Einheit je Stück: die primäre, wenn `primaryValue >= 1`; sonst unter den Währungen aus `core.rates`, die in `core.items` einen Namen haben, nach Kurs aufsteigend die erste, bei der `primaryValue * Kurs >= 1`; erreicht keine die 1, die mit dem größten Kurs. Der Preis in der Datei ist `primaryValue * Kurs` (Kurs 1 für die primäre), auf vier gültige Stellen gerundet. Jede Antwort eines Laufs rechnet mit ihren eigenen Kursen; die primäre Währung muss in allen drei gleich sein.
- `dataTime`: das neueste `Last-Modified` der drei Antworten, sonst die Zeit der Anfrage.
- `items`: je Name und Base eine Zeile `[Name, Base, Preis, Index in currencies]`. Verdorbene Zeilen (`corrupted`) fallen weg; von den übrigen gewinnt die mit den meisten `listingCount`, bei Gleichstand der kleinere Preis; unter 5 Angeboten (`MIN_LISTINGS`) fällt die Zeile weg. Keine Mods, keine Bilder, kein Verlauf. Rund 400 Stücke, etwa 25 KB.
- `sources` und 304: eine unveränderte Antwort übernimmt ihre Zeilen samt Einheit aus der vorigen Datei (die Indizes werden auf die neue Liste umgelegt). Hat die vorige Datei die alte Form (`format` 1), gilt sie nicht; eine 304 ist dann in diesem Lauf ein Fehler dieser Antwort, kein Raten.

### In der App

- `app/src/prices/prices.ts` (rein): `readPrices(json)` (jeder Zweifel heißt „keine Datei“), `priceOf(file, name, base)` (erst Name und Base; sonst der Name allein, wenn genau ein Eintrag ihn trägt; sonst kein Preis), `priceText`, `ageText(dataTime, now)`, `pricesNote(file, now)` und `priceLine(file, name, base)` mit den Sätzen oben, `tradeUrl(league, name, base): Promise<string>`.
- `app/src/prices/price-store.ts`: `PRICES_URL`, Signal `uniquePrices` (`loading`, `none`, oder die Datei). Gefragt wird einmal je App-Start, sobald die Liste fertig ist und gezeigt wird; schlägt es fehl, beim nächsten Zeigen der Liste noch einmal. Abruf wie `fetchPublished` (8 Sekunden, `no-cache`, jeder Fehler ist `none`). Kein Speichern auf dem Gerät.
- `ui/unique-view.ts` und `rowView` bleiben unverändert. `UniqueItems.tsx` holt je Zeile `priceLine(...)` und den vorab gebauten Link, unter der Liste `pricesNote(...)`.

### Was passiert, wenn …

- **Kein Netz:** „No prices: the price list could not be loaded.“, kein Link. Die Messung der Uniques läuft wie immer. (Ohne Netz hilft auch die Handelsseite nicht.)
- **Alte Datei** (Workflow rot oder ausgelassen): ab 24 Stunden der zweite Satz („… so they may be out of date …“). Preise und Link bleiben.
- **Liga wechselt am Starttag:** Der nächste Lauf nach dem Wechsel bei poe.ninja schreibt die neue Liga (spätestens drei Stunden danach, länger, solange `best-builds.yml` läuft). In den ersten Stunden hat die neue Liga kaum Angebote: „No price on poe.ninja“, der Link führt in die neue Liga, der Satz nennt sie. Keine neue App-Version nötig.
- **Liga ohne jedes Angebot** (Liga zu Ende, oder neue Liga in den ersten Minuten; gemessen am 8. Dezember 2026: leere Antworten, teils ohne `core`): Eine Antwort ohne Zeilen ist ein leerer Teil und bringt keine Währung mit. Sind alle drei leer, schreibt das Skript die Datei mit Liga, `currencies: []` und `items: []`, der Lauf bleibt grün, und Pages hält nicht länger eine beendete Liga. `readPrices` nimmt leere `currencies` nur bei leeren `items`. Der Satz unter der Liste lautet „poe.ninja lists no prices for the <Liga> league yet. The trade site shows what is offered now.“, jede Zeile „No price on poe.ninja“, der Link führt in die Liga der Datei. Hat eine Antwort Zeilen, aber keine Währung, oder bleibt keine Zeile nach dem Filter übrig, schlägt der Lauf weiter fehl (Schutz gegen ein umbenanntes Feld).
- **Stück ohne Preis:** „No price on poe.ninja“, der Link bleibt.
- **Unique-Name, den poe.ninja anders schreibt** (Varianten, Umbenennung mit 1.0): kein Preis, der Link bleibt.
- **Währung:** der Name aus `currency.name` der Datei. Ändert poe.ninja die Bezugswährung, ändert sich das Wort mit der nächsten Datei.

## Pages: zwei Veröffentlicher auf einer Seite

Ein Pages-Deploy ersetzt immer die ganze Seite. `best-builds.yml` würde `prices/` löschen; ein Preis-Lauf, der nur `prices/` hochlädt, würde alle besten Builds löschen, und jeder Spieler rechnete 20 Minuten.

Entscheidung:

1. **Jeder Teil gehört einem Workflow.** `best/` gehört `best-builds.yml`, `prices/` gehört `prices.yml`. Jeder übernimmt den Teil des anderen unverändert von der laufenden Seite.
2. **Eine Gruppe für alles, was deployt.** Der Job `publish` in `best-builds.yml` und der Deploy-Job in `prices.yml` tragen `concurrency: { group: pages, cancel-in-progress: false }`. GitHub hält je Gruppe nur einen wartenden Job und bricht den älteren wartenden ab; ein Job kommt in die Gruppe, sobald er in die Warteschlange geht, also vor seinem ersten Schritt. Darum prüft ein **eigener Job `gate` ohne Gruppe** zuerst `gh run list --workflow best-builds.yml --json status`: Ist ein Lauf nicht `completed`, endet der Lauf hier, und der Deploy-Job (`needs: gate`, `if`) wird nie eingereiht. So verdrängt ein Preis-Lauf nie ein wartendes `publish`.
3. **Der Preis-Lauf hält die besten Builds fest.** Er holt `best/index.json` und jede Datei, die sie nennt (wie `publish`, ohne Cache). Fehlt eine oder schlägt ein Abruf fehl, bricht er ab. Vor dem Hochladen prüft er im zusammengelegten Ordner: `best/index.json` ist da, gleich der geholten, und jede genannte Datei liegt daneben. Nach dem Deploy holt er `best/index.json` mit einem Abfrage-Parameter (`?run=<run_id>`, sonst antwortet der Pages-Cache bis zu zehn Minuten mit der alten Datei) und schlägt rot an, wenn sie fehlt oder sich unterscheidet.
4. **Der Lauf der besten Builds nimmt die Preise mit.** Neuer Schritt in `publish` vor dem Hochladen: `prices/uniques.json` von der Seite nach `site/prices/`. Bei 404 nichts; bei einem anderen Fehler eine Warnung und Deploy ohne Preise (der nächste Preis-Lauf stellt sie wieder her).
5. **Zeitplan:** alle drei Stunden (`cron: "25 */3 * * *"`), dazu von Hand. Deployt wird nur, wenn sich die Preisdatei geändert hat. Das sind höchstens acht Deploys am Tag, je mit allen Dateien unter `best/` (heute 80, höchstens etwa 240). Für einen Gelegenheitsspieler reichen Preise, die einige Stunden alt sind.

### Verworfen

| Weg | Tauri-WebView (Desktop) | Android-WebView | Web-Build | Urteil |
|---|---|---|---|---|
| Pages, ein Teil je Workflow (gewählt) | ja | ja | ja | CORS `*`, `connect-src` hat die Adresse schon |
| Zweig im eigenen Repository, gelesen über `raw.githubusercontent.com` | ja | ja | ja | technisch am einfachsten, aber Item-Namen stünden im Repository und blieben in seiner Geschichte. Widerspricht „keine Spieldaten“ |
| Release-Datei | nein | nein | nein | Der Download leitet auf einen Host ohne CORS-Freigabe um (`M6-vorab.md`). Ginge nur über eine HTTP-Bibliothek in Rust, nie im Web-Build |
| Zweites Repository mit eigener Pages-Seite | ja | ja | ja | gleiche Herkunft, keine Kopplung an `best/`. Braucht ein neues Repository vom Auftraggeber; GitHub schaltet Zeitpläne nach 60 Tagen ohne Commit ab. Der Ausweg, falls die Kopplung Ärger macht |
| Preise in die App einbauen | | | | Item-Namen im Repository, und alt nach Stunden |
| `actions/cache` für `best/` im Preis-Lauf, stündlich | | | | gestrichen: mehr Teile, die nur nach dem Merge zu prüfen sind; alle drei Stunden ohne Cache reicht |

## Schritte

1. **Skript** `scripts/prices.mjs` mit Tests `scripts/prices.test.mjs`: `fetchPrices({ fetch, previous, userAgent })` und eine Kommandozeile `node scripts/prices.mjs --previous <Datei> --out <Datei>`, die `changed=true|false` ausgibt. `--probe` schreibt keine Datei und druckt nur die Form der Antworten (Schlüssel von `core`, Feldnamen einer Zeile, Zahl der Zeilen je Typ; keine Item-Namen). **Probelauf vor dem Pull Request:** einmal `--probe` vom Entwicklungsrechner (vier Anfragen mit dem User-Agent). Er klärt, ob `core.primary` da ist. Fehlt es: nicht raten, den Lead fragen (Offen, Frage 2).
2. **Workflow** `.github/workflows/prices.yml`: Zeitplan und von Hand; `permissions: contents: read, actions: read`. Job `gate` (ohne Gruppe): Tests des Skripts, `best-builds.yml` läuft oder wartet, dann Ausgabe `go=false`; laufende Preisdatei holen (404 ist der erste Lauf); Skript; Ausgabe `go=changed`, die neue Datei als Artefakt. Job `deploy` (`needs: gate`, `if: go == 'true'`, Gruppe `pages`, Umgebung `github-pages`, `pages: write`, `id-token: write`): Artefakt holen, `best/` holen (Fehler bricht ab), Prüfung vor dem Hochladen, `configure-pages`, `upload-pages-artifact`, `deploy-pages` mit dem zweiten Versuch nach einer Minute wie in `best-builds.yml`, Prüfung danach. Der Kopf-Kommentar nennt die Regel „ein Teil je Workflow“.
3. **`best-builds.yml`**, Job `publish`: Gruppe `pages` und der Schritt, der `prices/uniques.json` mitnimmt. Der Kopf-Kommentar nennt dieselbe Regel.
4. **App, rein:** `app/src/prices/prices.ts` und `prices.test.ts`.
5. **App, Laden:** `app/src/prices/price-store.ts` und `price-store.test.ts`. `app/e2e/support.ts`: `serveFixture` beantwortet `PRICES_URL` mit 404 wie `best/**`, damit kein fester Test das echte Pages liest.
6. **App, Anzeige:** `ui/UniqueItems.tsx` (Zeile: `unique-price`, `unique-trade`; Satz: `uniques-prices-note`; Links mit `ExternalLink`, am Telefon mindestens 44 px hoch), `ui/styles.css`.
7. **Freigabe zum Öffnen:** `app/src-tauri/capabilities/default.json`, `opener:allow-open-url` um `https://www.pathofexile.com/trade2/**` und `https://poe.ninja/**` erweitern. `connect-src` bleibt.
8. **About:** Eintrag „Prices“ in `ui/AboutDialog.tsx`.
9. **Texte:** README (Credits, „What works today“, „Recent changes“; Bildschirmfoto nur, wenn „Assumed gear“ darauf zu sehen ist), `CLAUDE.md` (nach dem Ja ein Satz in den harten Regeln: Preise von poe.ninja sind die einzige Zahl, die nicht aus der Engine kommt, immer mit Quelle und Alter, nur neben gemessenen Uniques; ein Absatz unter „Unique items“: Preisdatei, Workflow, Regel „ein Teil je Workflow“, keine Preise im Leitfaden), `docs/plan/M6-preise.md` (Stand), dazu `task_plan.md` und `progress.md` durch den Lead.

Reihenfolge beim Bauen: 4 (zuerst `tradeUrl`), 5, 6, 7, 8, dann 1 mit Probelauf, 2, 3, 9.

### Ohne Ja

Sagt der Auftraggeber nein zu Preisen: Das Skript fragt nur `leagues` und schreibt die Datei ohne `items` und ohne `currency`. Die App zeigt dann keine Preiszeilen, nur den Link, und unter der Liste: „Trade searches use the Standard league.“ Alles andere bleibt (die Liga braucht dieselbe Datei auf Pages).

## Tests

Alle Item-Namen, Basen, Ligen und Währungen in den Tests sind erfunden („Testblade“, „Invented Crown“, Liga „Test league“, Währung „Test Orb“).

- `node --test scripts/prices.test.mjs` (auch im Job `gate`): Liga ist der erste Eintrag; vier Anfragen mit dem User-Agent; `If-None-Match` aus der vorherigen Datei; drei 304 heißen `changed=false`; neue Liga ignoriert alte ETags; verdorbene Zeilen fallen weg; die meisten Angebote gewinnen, Gleichstand der kleinere Preis; unter `MIN_LISTINGS` fällt weg; ohne Währung, bei 429 oder 403 kein Ergebnis und keine zweite Anfrage.
- `app/build.sh test` (Vitest), neu `app/src/prices/prices.test.ts`: `readPrices` lehnt jede Abweichung ab (Format, fehlende Liga, Wert nicht endlich oder nicht über 0, `items` kein Array); `priceOf` mit Name und Base, nur Name eindeutig, nur Name doppelt (kein Preis); `priceText` bei 0.004, 0.35, 1, 3.45, 9.96 („10“), 10, 1250; `ageText` (Zukunft, 59 Minuten, 1 Stunde, 23 Stunden, 24 Stunden, 3 Tage); die Sätze wörtlich; `tradeUrl` beginnt mit `https://www.pathofexile.com/trade2/search/poe2/Test%20league/`, letzter Teil nur `[A-Za-z0-9_=-]`, mit `DecompressionStream("gzip")` zurück gleich dem erwarteten JSON.
- Vitest, neu `app/src/prices/price-store.test.ts`: eine Anfrage je Start; eine fehlgeschlagene darf beim nächsten Zeigen wieder fragen; eine ungültige Datei heißt `none`.
- `app/src/ui/unique-view.test.ts` bleibt unverändert grün (`rowView` ändert sich nicht).
- e2e fest, `app/e2e/uniques-dialog.spec.ts` ergänzt: `page.route` auf `PRICES_URL` (nach `serveFixture`) liefert eine erfundene Datei zu den erfundenen Uniques der Spec. Erwartet: Preiszeile, „No price on poe.ninja“ bei einem Stück ohne Eintrag, der Satz unter der Liste, `href` jedes Links mit der Liga der Datei; zweiter Fall mit der 404 aus `serveFixture`: „No prices: the price list could not be loaded.“ und kein Link; bei 390 px ist der Link mindestens 44 px hoch und kein Text unter 12 px. Vor dem Pull Request mit `--repeat-each=25 --workers=4` im Container mit `--cpus=2`.
- e2e fest, `app/e2e/about.spec.ts` ergänzt: About nennt poe.ninja mit Link.
- Live-Specs: kein `expect` auf Preise in `uniques.spec.ts` und `phoneflow.spec.ts`; sie müssen mit und ohne Datei grün sein.

Abnahme nach dem Merge (einmal echt):

- Workflow von Hand starten. Danach: `prices/uniques.json` liegt auf Pages, `best/index.json` ist unverändert, der Schritt `verify` von `best-builds.yml` bleibt beim nächsten Lauf grün.
- Der Auftraggeber öffnet einen Link aus der App im Browser: Die Handelsseite zeigt die Suche nach dem Stück in der Liga der Datei. Scheitert das, die Ersatzformen aus „Der Handels-Link“ (eine Funktion, ein Test).
- Am Starttag: nach dem Ligawechsel bei poe.ninja zeigt die App die neue Liga im Satz und im Link, ohne neue Version.

## Risiken

- **Regel „jede Zahl kommt aus der Engine“:** Ein Preis ist eine fremde Angabe. Ohne ausdrückliches Ja kein Merge des Preis-Teils (siehe „Ohne Ja“). `task_plan.md` führt „Budget mit Marktpreisen“ unter „Später“; Rang 5 nennt nur den Link.
- **Abbild der Seite:** Die Datei ist öffentlich und enthält alle Preise der drei Arten. Klein gehalten (Name, Base, eine Zahl), mit Quelle; die App zeigt einen Preis nur neben einem gemessenen Stück. Ein Rest, den poe.ninja anders sehen kann (Offen, Frage 4).
- **Ein Deploy löscht den anderen Teil.** Abgefangen durch Gruppe, Torjob, Abbruch bei fehlender Datei, Prüfung vor dem Hochladen und danach. Preise kurz weg ist hingenommen, beste Builds weg nicht.
- **Lange Läufe von `best-builds.yml`** (bis fünf Stunden, und jeder Push auf `main` mit `app/` startet einen): so lange keine neuen Preise. Der Satz nennt das Alter.
- **Bot-Prüfung von poe.ninja gegen GitHubs Rechner:** 403 macht den Lauf rot, ohne Umgehen. Dann gibt es keine Datei, also auch keinen Link. Zeigt erst der erste echte Lauf.
- **Link-Form und Liganame:** nicht gegen die Seite geprüft; PoB2 nutzt beide Formen (mit und ohne `poe2`). poe.ninjas `name` muss der Liganame der Handelsseite sein. Das prüft nur ein Klick.
- **Variante und Preis passen nicht zusammen:** PoB2 misst die Vorgabe-Variante, poe.ninja führt Varianten getrennt. „About“ und „approximate“ sagen das.
- **Neue 1.0-Uniques:** PoB2 rechnet sie erfahrungsgemäß erst nach etwa zwei Wochen; bis dahin keine Zeile, kein Preis.
- **poe.ninja ändert den Endpunkt ohne Ankündigung:** Der Workflow wird rot, die Datei altert, der Satz sagt es.
- **Neue Abhängigkeit:** keine.

## Zuerst streichen

1. Das Alter in Worten. Ersatz: nur „Prices from poe.ninja for the X league.“ und ab 24 Stunden der Zusatz.
2. Der Preis überhaupt: siehe „Ohne Ja“.

Nicht gestrichen werden darf: der Torjob, der Abbruch bei fehlender Datei der besten Builds und die Prüfungen vor und nach dem Deploy.

## Offen

1. Ja des Auftraggebers zur Ausnahme von „jede Zahl aus der Engine“ für Preise mit Quelle und Alter.
2. Hat die Stash-Antwort `core.primary` und `core.items`? Der Probelauf sagt es. Falls nein: eine fünfte Anfrage an `/poe2/api/economy/exchange/current/overview?league=<id>&type=Currency` nur für `core` (laut poe.ninja ein erlaubter Economy-Endpunkt, aber nicht in der Freigabe dieses Auftrags), oder keine Preise.
3. Liga: nur die erste von poe.ninja (diese Fassung; der Satz nennt sie), oder eine Wahl für Standard und Hardcore?
4. poe.ninja vorab Bescheid geben, dass ein Projekt alle drei Stunden vier Anfragen stellt und eine verkleinerte Datei veröffentlicht?

## Gegenprüfung

Geprüft gegen den Code (Worktree `prices`, PoB2 `601768bd`) am 3. Dezember. Geändert:

- **Torjob statt Prüfung im Deploy-Job.** Ein Job tritt beim Einreihen in die Gruppe `pages`, vor seinem ersten Schritt. Die Prüfung „läuft `best-builds.yml`?“ im selben Job käme zu spät: Der eingereihte Preis-Job hätte ein wartendes `publish` schon verdrängt.
- **Prüfung nach dem Deploy mit Abfrage-Parameter, und eine Prüfung vor dem Hochladen.** Ohne Parameter liest `curl` die alte `best/index.json` aus dem Pages-Cache (bis zehn Minuten) und meldet „gleich“, auch wenn `best/` gerade gelöscht wurde. Der echte Schutz ist die Prüfung des Ordners vor dem Hochladen.
- **Alle drei Stunden statt stündlich, ohne `actions/cache`** (der erste Punkt der alten Streichliste). Weniger Deploys der ganzen Seite, weniger Anfragen an poe.ninja, weniger Teile, die sich erst nach dem Merge prüfen lassen. Sätze in About und README angepasst („every three hours“).
- **Kein Speichern der Preisdatei auf dem Gerät, keine Stundensperre in der App.** Eine Anfrage je Start reicht; ohne Netz hilft die Handelsseite ohnehin nicht. Spart Speicher-Schlüssel und Tests.
- **`rowView` bleibt unverändert**; der Preis kommt über `priceLine` in `UniqueItems.tsx`. Die Änderung der Signatur hätte alle bestehenden Aufrufe in `unique-view.test.ts` berührt.
- **Test-Haken `window.__plannerUniques` bleibt.** Er ist eine Eingabe des Tests (er ersetzt den Job), kein Ort für die Preisdatei; `page.route` reicht.
- **Neu: 404 für `PRICES_URL` in `serveFixture`** (`app/e2e/support.ts`). Sonst läse jeder feste Test, der „Assumed gear“ mit Uniques öffnet, das echte Pages, und die Specs wären vom Netz abhängig.
- **Handels-Link: Belege berichtigt.** `TradeQuery.lua` Zeile 1398 baut die Form ohne `poe2` (mit Konto-Filter, nach Anmeldung), und `CompareBuySimilar.lua` nutzt ohne Wahl den Realm „PC“, also auch ohne `poe2`. Belegt ist `poe2` nur durch Zeile 1129 und die Wahl „PoE2“. Ersatzformen in fester Reihenfolge. Die Begründung „Popup-Sperre“ war falsch (ein echtes `<a>` wird nicht gesperrt); vorab gebaut wird trotzdem, weil das `<a>` seine Adresse beim Zeichnen braucht.
- **Linktext „Find it on the trade site“** statt „Search the trade site“: sagt dem Gelegenheitsspieler, dass es um dieses Stück geht.
- **Rundung:** erst runden, dann die Form wählen; 9.96 wird „10“ (im Test).
- **Probelauf `--probe` vor dem Pull Request**, damit die Frage nach `core.primary` vor dem Einfrieren beantwortet ist und nicht erst nach dem Merge.
- **„Ohne Ja“ als kleinster Rückfall:** dieselbe Datei nur mit Liga, Link ohne Preis. Der Link allein braucht die Liga trotzdem von Pages; eine feste Liga im Code wäre am Starttag falsch.
- **Neues Risiko:** Bot-Prüfung von poe.ninja gegen GitHubs Rechner; dann kein Preis und kein Link, ohne Umgehen.
- **Frage 4 (Tools) gestrichen:** entschieden, die Tools bleiben ohne Preis.
