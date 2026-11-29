# M6: Build-Bibliothek und schreibender Assistent

Entscheidung des Auftraggebers vom 29. November 2026: Nutzer und Assistent sollen mehrere Builds speichern, anlegen, ändern und abrufen können. Der Assistent darf bestehende Builds direkt ändern, nicht nur Kopien. Anlass war die Frage: „Warum kein Build-Change, wenn ich sage: Gib mir das beste Build für Raging Spirits mit Infernalist und einen Leitfaden 1 bis 100?“

Schutz statt Verbot (vom Auftraggeber nicht widersprochen): Der Assistent überschreibt nie still, jede seiner Änderungen ist in der App sichtbar und rückgängig zu machen, und er löscht nichts.

## Stand heute

- Ein Build je Spielversion: Schlüssel `build:current:<Version>` mit `SavedBuild` (Klasse, Aufstieg, Level, Knoten, Attributwahl, behaltene und gemiedene Knoten). Ein Effekt in `app/src/ui/state.ts` schreibt ihn 150 ms nach jeder Änderung.
- Der Engine-Teil liegt getrennt und ohne Version unter `engine:last-import`: XML, Code und bei einem Build aus „New build“ die Annahmen (`AssumedGear`: Level, Stufe der Ausrüstung, Support Gems, ausgeschlossene Support Gems).
- Nicht gespeichert: Verlauf für Rückgängig (nur im Speicher, 200 Schritte), Wahl des Hauptskills, Ziel von Optimise.
- „New build“ und Import ersetzen den einen Build. Das ist heute der einzige Weg, einen Build zu verlieren.
- Die sechs Werkzeuge des Assistenten lesen nur. `OptimiseHandle` enthält `applyProposal` absichtlich nicht.

## Zielbild

Ein Spieler hat eine Liste von Builds mit Namen. Genau einer ist offen. Alles, was die App heute kann, wirkt auf den offenen Build. „New build“ und Import legen immer einen neuen Eintrag an und ersetzen nichts mehr. Der Assistent sieht dieselbe Liste, kann Builds anlegen, öffnen, kopieren und den offenen Build ändern.

## Speicher

Schlüssel im vorhandenen Speicher (`appStore`):

| Schlüssel | Inhalt | Wird geschrieben |
|---|---|---|
| `library:index` | `{version: 1, nextId, active: {<Spielversion>: id}, entries: [...]}` | bei Anlegen, Umbenennen, Löschen, Öffnen und wenn sich die Kurzangaben ändern |
| `library:tree:<id>` | `SavedBuild` wie heute | 150 ms nach jeder Änderung am Baum (klein) |
| `library:engine:<id>` | `{version: 1, xml, code, assumed?, mainSkill?}` | nach Import, „New build“, Wechsel von Ausrüstung, Support Gems oder Hauptskill (groß, selten) |
| `library:rev:<id>:<n>` | Stand vor einer Änderung des Assistenten | vor jedem schreibenden Werkzeug |

Ein Eintrag im Index: `{id, name, gameVersion, className, ascendancy, level, skillName, origin, changedAt, assistantChange?, deleted?}`. `origin` ist `"user"`, `"import"`, `"new-build"` oder `"assistant"`.

Entscheidungen:

- **Kennungen zählen hoch** (`b1`, `b2`, …; `nextId` im Index). Kein Zufall: Tests bleiben wiederholbar, und es gibt keinen Abgleich zwischen Geräten, der eindeutige Kennungen bräuchte.
- **Baum und Engine-Teil getrennt**, wie heute. So schreibt ein Klick auf einen Knoten nicht jedes Mal das große XML.
- **Offener Build je Spielversion.** Ein Wechsel der Spielversion lädt weiter neu und öffnet den Build, der für diese Version zuletzt offen war.
- **Namen müssen nicht eindeutig sein.** Der Vorschlag für einen neuen Namen ist „Klasse / Aufstieg, Skill“, bei Gleichheit mit „(2)“.
- **Der Hauptskill wird mit gespeichert.** Heute geht die Wahl beim Neustart verloren; mit mehreren Builds fiele das stärker auf.
- **Das Ziel von Optimise bleibt eine Einstellung der Sitzung.** Es gehört nicht zum Build.
- **Löschen ist zweistufig.** Der Eintrag bekommt `deleted`, die Liste zeigt „Gelöscht. Rückgängig“. Erst beim nächsten Start werden die Schlüssel entfernt. Der letzte Build lässt sich nicht löschen.

### Übernahme des einen Builds

Beim ersten Start ohne `library:index`:

1. Für jeden Schlüssel `build:current:<Version>` (und den alten `build:current` für 0.5.5) entsteht ein Eintrag mit dem Namen „My build“ und `origin: "user"`.
2. `engine:last-import` geht an den Eintrag der gewählten Spielversion.
3. Der Index wird zuletzt geschrieben. Bricht die Übernahme vorher ab, läuft sie beim nächsten Start noch einmal; sie schreibt dann dieselben Schlüssel.
4. Die alten Schlüssel bleiben liegen und werden nicht mehr gelesen. Eine spätere Version räumt sie weg.

Die Übernahme ist die riskanteste Stelle: Ein Fehler kostet den Build des Spielers. Sie bekommt eigene Tests mit dem Speicherstand der heutigen App (ein Build, zwei Spielversionen, alter Schlüssel, mit und ohne Engine-Teil, abgebrochen nach Schritt 1).

## Öffnen eines anderen Builds

Ablauf: Speichern sofort (`flushSave`), laufende Suche abbrechen und Vorschlag verwerfen, `active` setzen, dann derselbe Weg wie beim Start der App: `restoreBuild`, `restorePins`, neuer Verlauf, `session.resume()` mit dem Engine-Teil des Eintrags.

Kein Neuladen der Seite, solange die Messung nichts anderes sagt: Die Engine müsste sonst neu starten, am Telefon mehrere Sekunden. Der Import-Weg ersetzt den Build in der laufenden Engine schon heute. Gemessen wird die Zeit vom Tippen bis zu den Zahlen, am PC und im Telefon-Test; Ziel unter 2 Sekunden am PC.

Der Verlauf für Rückgängig beginnt beim Öffnen neu. Das entspricht dem Neustart heute.

## Oberfläche

Für den Gelegenheitsspieler: eine Liste, ein Tipp zum Öffnen, nichts geht verloren.

- **Zugang.** Am PC steht der Name des offenen Builds links im Kopf und öffnet die Liste. Am Telefon steht „Builds“ oben im Blatt „More“; der Name des offenen Builds steht in der Kopfzeile, wenn Platz ist.
- **Liste.** Je Zeile: Name, Klasse und Aufstieg, Level, Skill. Der offene Build ist markiert. Aktionen je Zeile: öffnen (Tipp auf die Zeile), umbenennen, kopieren, löschen. Darunter „New build“ und „Import“, die es heute schon gibt.
- **Andere Spielversionen.** Die Liste zeigt die Builds der gewählten Spielversion und eine Zeile „n builds for other game versions“, die zur Versionswahl führt.
- **Änderung durch den Assistenten.** Ein Hinweis bleibt stehen, bis der Spieler ihn schließt: „The assistant changed ‚Name‘: 12 nodes added, 3 removed, level 90 to 100.“ mit „Undo“. In der Liste trägt der Eintrag die Marke „changed by the assistant“ mit „Restore the version before“.

Die Gestaltung (Platz im Kopf, Blatt am Telefon) entscheide ich an Bildschirmfotos, bevor der Auftraggeber die APK bekommt.

## Rückgängig für Änderungen des Assistenten

Zwei Wege, damit „sichtbar und rückgängig“ auch nach einem Neustart gilt:

1. **Im Verlauf.** Ändert der Assistent den Baum des offenen Builds, läuft das über `record` wie ein Klick. Das normale Rückgängig nimmt es zurück.
2. **Als gespeicherter Stand.** Vor jedem schreibenden Werkzeug legt die Bibliothek den Stand ab (`library:rev:<id>:<n>`: Baum, Name und der Engine-Teil, wenn er sich ändert). „Undo“ im Hinweis und „Restore the version before“ in der Liste stellen ihn wieder her, auch nach einem Neustart und auch für das, was nicht im Verlauf steht (Hauptskill, Ausrüstung, Support Gems, Level). Je Build bleiben die letzten 10 Stände.

Eigene Änderungen des Spielers bekommen vorerst keine gespeicherten Stände; dafür gibt es den Verlauf der Sitzung.

## Werkzeuge des Assistenten

Grundregel: **Schreibende Werkzeuge wirken auf den offenen Build.** Die Engine hält genau einen Build, und so steht jede Änderung des Assistenten sofort auf dem Bildschirm. Einen anderen Build ändert der Assistent, indem er ihn zuerst öffnet.

| Werkzeug | Wirkung |
|---|---|
| `list_builds` | Liste mit Kennung, Name, Klasse, Aufstieg, Level, Skill, Spielversion, welcher offen ist |
| `open_build` | öffnet einen Build in der App |
| `create_build` | legt mit Klasse, Aufstieg, Level, Skill und Stufe der Ausrüstung einen neuen Build an und öffnet ihn (der Weg von „New build“) |
| `copy_build` | kopiert einen Build unter neuem Namen |
| `apply_proposal` | übernimmt den Vorschlag von `optimise` in den offenen Build |
| `update_build` | ändert am offenen Build: Name, Level, Hauptskill, Stufe der Ausrüstung, ausgeschlossene Support Gems, Knoten dazu und weg (mit Attributwahl) |

- Kein Werkzeug löscht.
- `get_build` und die anderen lesenden Werkzeuge bleiben beim offenen Build. Zahlen gibt es nur für ihn, weil sie aus der Engine kommen.
- Jedes schreibende Werkzeug antwortet mit dem, was sich geändert hat, und mit den neuen Zahlen der Engine. Es rechnet nichts selbst.
- Knotenänderungen prüft die App wie einen Vorschlag: einmal mit `setTree` auf einem Helfer. Was die Engine ablehnt (nicht erreichbare Knoten, fehlende Attributwahl, zu viele Punkte), wird nicht geschrieben; die Antwort nennt den Grund.
- Läuft gerade eine Suche des Spielers, lehnen die schreibenden Werkzeuge ab („busy“).
- Die Werkzeuge tragen im MCP die Angaben „ändert etwas“ und „zerstört nichts“, damit das Programm des Assistenten nach seinen eigenen Regeln nachfragen kann.
- Der Schalter unter „About“ bleibt ein Schalter. Sein Text sagt neu, dass der Assistent Builds anlegen und ändern kann und dass jede Änderung angezeigt wird und zurückgenommen werden kann.

Der Satz des Auftraggebers läuft damit so: `create_build` (Witch, Infernalist, Raging Spirits) → `optimise` → `apply_proposal` → `get_guide` (aus dem Plan des Leitfadens).

## Tests

- Unit: Bibliothek auf dem Speicher im Arbeitsspeicher (Übernahme in allen Fällen oben, Anlegen, Umbenennen, Kopieren, zweistufiges Löschen, Stände mit Obergrenze, Kurzangaben im Index).
- e2e: zwei Builds anlegen, wechseln, neu laden, beide sind da und der richtige ist offen; dasselbe im Telefon-Format; ein Speicherstand der heutigen App wird übernommen; „New build“ ersetzt nichts.
- Werkzeuge: jede Änderung legt einen Stand an und zeigt den Hinweis; „Undo“ stellt Baum und Engine-Teil wieder her; abgelehnte Änderungen schreiben nichts; kein Werkzeug kann löschen.

## Reihenfolge der Arbeit

Stand: Schritt 1 ist gebaut (Pull Request 70). Abweichungen und Festlegungen: `ascendancy` im Index ist Text (leer, wenn keiner); `skillName` bleibt leer, bis Schritt 2 den Hauptskill speichert; `changedAt` kommt von einer Uhr, die die Tests festhalten. Die Übernahme schreibt nie über einen vorhandenen `library:`-Schlüssel und setzt `nextId` über jede vorhandene Kennung: Geht der Index verloren, bleibt der neuere Build stehen. Der Engine-Teil gehört jetzt zum Build einer Spielversion; vorher wurde der letzte Import bei jeder Spielversion geladen.

Stand: Schritt 2 ist gebaut (Pull Request 72). Öffnen läuft ohne Neuladen über `openBuild` in `ui/builds.ts` und `session.reopen`; „New build“ und Import fragen über `newEntry` nach einem Eintrag, bevor der Baum wechselt; ein unberührter offener Build (nichts vergeben, Standardname, kein Engine-Teil) wird übernommen statt daneben stehen zu bleiben. Der Namensvorschlag ist „Klasse / Aufstieg, Skill“, bei Gleichstand mit Zähler; Namen müssen nicht eindeutig sein, eine Kopie heißt „Name (copy)“. Löschen markiert den Eintrag (Zeile „Deleted: Name“ mit „Undo“); beim nächsten Start räumt `openLibrary` markierte Einträge ab, Schlüssel zuerst, Index zuletzt. Abweichungen: Am Telefon steht der Name nur im Blatt „More“, nicht in der Kopfzeile; der Namensknopf am PC ist höchstens 10rem breit, der volle Name steht im Tooltip; „n builds for other game versions“ ist eine Zeile ohne Sprung zur Versionswahl; das Optimise-Feld schließt bei jedem Wechsel. Bekannte Grenze: Der Engine-Teil geht an den Eintrag, der beim Schreiben offen ist; fällt ein Wechsel genau mit einer fertig werdenden Rechnung zusammen, kann er beim falschen Eintrag landen. Schritt 3 bindet das Schreiben an die Kennung. Nach dem Öffnen eines Eintrags ohne Engine-Teil hält der Pool noch den alten Build: Werkzeuge des Assistenten prüfen zuerst `hasBuild`. Die Zeit vom Tippen bis zu den Zahlen: 0,87 s am Telefon des Auftraggebers (Build mit Engine-Teil, 29. November; Zeile „open build“ unter Debug); am PC noch nicht gemessen. Am Telefon hat jede Zeile drei Knöpfe in voller Breite; ein Menü „⋯“ wäre knapper.

Stand: Schritt 3 ist gebaut (Pull Request 81). Dreizehn Werkzeuge, davon sechs neue: `list_builds` (liest nur), `open_build`, `create_build`, `copy_build`, `apply_proposal`, `update_build`; alle tragen MCP-Annotationen. `optimise` antwortet mit `proposalId` und bei mehreren Kandidaten mit `proposals` (safe, balanced, bold), `apply_proposal` nimmt Kennung oder Nummer. Gespeicherte Stände: `library:rev:<id>:<n>`, die letzten zehn je Build, geschrieben nur, wenn ein Teil der Änderung schreibt. Der Hinweis nennt die Teile (Knoten, Level, Hauptskill, Ausrüstung, neu gewählte Support Gems und Begleit-Skills, alter Name) und bleibt bis „Close“; er lebt nur im Speicher, die Marke „Changed by the assistant“ mit „Restore the version before“ in der Liste bleibt. „Undo“ stellt Baum, Name, Engine-Teil und die Angaben des Eintrags wieder her; bei einem neu angelegten Build öffnet es den vorherigen und markiert den neuen als gelöscht. Festlegungen: `update_build` wendet die Teile einzeln an und nennt abgelehnte unter `refused`; Level und Hauptskill eines angelegten Builds laufen über `session.remake` (derselbe Eintrag, Baum bleibt); der Hauptskill wird über den Namen der Hauptgruppe gefunden; `copy_build` zeigt keinen Hinweis; das Schreiben des Engine-Teils ist an die Kennung gebunden (`heldEntryId`), auch für den Spieler. Offen: `update_build` mit Level oder Hauptskill ist nur mit der nachgebauten Engine getestet; der Hinweis überlebt keinen Neustart.

1. **Speicher und Übernahme.** Bibliothek mit Index, Übernahme des einen Builds, Speichern und Start laufen über die Bibliothek. An der Oberfläche ändert sich nichts. Eigener Pull Request, weil hier der Build des Spielers auf dem Spiel steht.
2. **Liste.** Öffnen, Umbenennen, Kopieren, Löschen; „New build“ und Import legen neue Einträge an; Hauptskill wird gespeichert. APK an den Auftraggeber.
3. **Schreibender Assistent.** Gespeicherte Stände, Hinweis, die sechs Werkzeuge, Text unter „About“, README (der Satz „It cannot change your build.“ fällt dann weg).
4. `get_guide` kommt aus dem Plan des Leitfadens dazu.

Die Schritte 1 und 2 berühren `ui/state.ts`, `engine/session.ts` und die Kopfzeile, der Leitfaden `app/src/guide/`. Beides kann nebeneinander laufen.

## Später

- Sicherung der ganzen Bibliothek als Datei (und Einlesen).
- Gespeicherte Stände auch für eigene Änderungen („Optimise übernommen“).
- Der letzte Leitfaden je Build im Speicher. Vorerst wird er neu gerechnet.
