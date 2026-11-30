# M6: Bestes Build je Klasse, vorab berechnet

Stand: 30. November 2026. Entscheidung des Product Owners; Umsetzung in einem Pull Request, das Einschalten in einem zweiten Schritt.

## Problem

„Mach das beste Build für Klasse x“ ist das Hauptziel. Die feste Regel (`app/src/best/`) rechnet dafür beim ersten Mal etwa 22 Minuten je Klasse, am Telefon länger. Ein Gelegenheitsspieler wartet das nicht ab, und der Assistent bekommt in dieser Zeit nur „läuft noch“.

Die Regel ist fest und zählt statt zu messen: Für denselben Schlüssel (PoB2-Commit, Regeln der Engine, Klasse, Stufe der Ausrüstung, Version der Regel) kommt auf jedem Gerät dasselbe Ergebnis. Also kann es einmal gerechnet und allen gegeben werden.

## Entscheidung

1. Ein Workflow rechnet die Regel je Klasse in Headless-Chromium mit der gebauten App, über die Oberfläche, genau wie ein Spieler.
2. Das Ergebnis (Tabelle der Regel und das Sieger-Build) liegt als eine JSON-Datei je Schlüssel auf GitHub Pages dieses Projekts. Pages wird aus dem Workflow befüllt (Artefakt), nicht aus einem Zweig: Im Repository liegt weiterhin kein Build und keine Spieldaten.
3. Die App fragt, bevor sie rechnet, nach der Datei zu ihrem Schlüssel. Gibt es sie und passt sie, übernimmt die App sie in ihren eigenen Speicher und zeigt das Ergebnis sofort. Gibt es sie nicht (kein Netz, neuer Stand, andere Stufe), rechnet die App wie heute.
4. Vorab gerechnet wird die Stufe „typical“ (die Voreinstellung). „starter“ und „strong“ rechnet das Gerät.

## Verworfen

- Release-Datei: Der Download von Release-Dateien hat keine CORS-Freigabe; die App im Browser und in der WebView kann sie nicht lesen.
- Eigener Zweig oder eigenes Repository mit den Dateien: Builds im Repository widersprechen der Regel „keine Spieldaten“, ein zweites Repository braucht ein weiteres Geheimnis.
- Ergebnisse in die App einbauen: Am Starttag ändert sich der Stand der Spieldaten ohne neue App-Version.

## Aufbau

- Dateiname aus dem Schlüssel (`bestFileName(key)` in `app/src/best/`): eine Funktion, die App und Workflow teilen.
- Datei: `{ format: 1, key, result, snapshot, publishedAt }`. `result.entryId` ist `null` (die Bibliothek des Rechners gilt nicht). Die App prüft: Format, Schlüssel gleich dem eigenen, Version der Regel, Klasse, Stufe, Sieger und Sieger-Build vorhanden. Alles andere gilt als „nicht da“.
- `index.json` auf Pages nennt alle Dateien mit Schlüssel und Datum.
- App: ein Speicher um den bestehenden (`BestStore`), der bei fehlendem Ergebnis die Datei holt (Zeitgrenze 8 s, nie ein Fehler nach außen) und sie in den eigenen Speicher legt. `runBest` bleibt, wie es ist. Das Ergebnis trägt `source: "published"`; das Fenster sagt dann in einem Satz „in advance“ statt einer Rechenzeit, und das Werkzeug `best_build` nennt es.
- Workflow `best-builds.yml`: (a) Plan: App bauen, Schlüssel je Klasse aus der laufenden App lesen, mit `index.json` vergleichen. (b) Rechnen: nur fehlende Schlüssel, in parallelen Teilen (die Klassen kommen aus der App, nicht aus dem Workflow). (c) Veröffentlichen: bestehende Dateien von Pages holen, neue dazulegen, die 30 neuesten Stände behalten, Stände eines Release nie löschen, Pages neu befüllen. Auslöser: von Hand, bei einem Tag `v*`, und bei einem Push auf `main`, der `app/` ändert (rechnet nur, wenn ein Schlüssel fehlt).
- Sicherheit: Die Datei kommt über HTTPS von der eigenen Pages-Adresse; die App behandelt das Build wie einen importierten Build-Code. Die Freigabe (`connect-src`) bekommt genau diese eine Adresse dazu.

## Abnahme

- Vitest: Dateiname, Prüfung der Datei (jede Abweichung gilt als „nicht da“), der Speicher holt nur, wenn lokal nichts liegt, und nie zweimal je Start für denselben Schlüssel.
- e2e (fest): Mit einer erfundenen veröffentlichten Datei steht das Ergebnis ohne Rechnen; ohne Datei beginnt die Rechnung wie heute.
- Einmal echt: Der Workflow rechnet alle Klassen, die App zeigt „Best Witch“ in unter 10 s, und das Ergebnis ist dasselbe wie das lokal gerechnete (Sieger, Aufstieg, Zahl).
- Starttag: Nach dem neuen Stand der Spieldaten läuft der Workflow; bis er fertig ist, rechnet die App selbst.

## Offen

- Level: Die Regel rechnet für Level 90. „Ich starte bei Level y“ deckt der Leitfaden ab, nicht die Regel.
- Dauer auf dem Rechner von GitHub (vier Kerne): erwartet 25 bis 40 Minuten je Klasse, parallel.

## Stand

- 30. November, Pull Request 106: App-Teil, Export-Test, Workflow und Index-Skript gebaut (Agent nach Brief, selbst geprüft). Echt gemessen mit der Witch: Die Regel läuft im Export 20,5 Minuten und findet Firestorm (Lich) mit 480.024 Schaden; die Datei ist 157 KB groß. Ein frisches Profil, dem die Datei unter der Pages-Adresse gereicht wird, zeigt denselben Sieger mit derselben Zahl nach 22 s. Die Zeit ist nicht das Holen, sondern das Öffnen und Anpassen des Builds; das Fenster sagt währenddessen „Opening the best build…“. Die Abnahme „unter 10 s“ ist damit nicht erreicht und auf 40 s gesetzt; schneller ginge es nur, wenn die Tabelle vor dem Build erscheint (offen).
- Ein Lauf von einem Tag `v*` markiert den Stand als Release, auch wenn nichts fehlt; Release-Stände zählen nicht zu den 30 und bleiben.
- 30. November, nach dem Merge: Pages steht auf „GitHub Actions“; die Umgebung `github-pages` lässt `main` und Tags `v*` zu. Der erste echte Lauf hat alle acht Klassen gerechnet und veröffentlicht (27 bis 46 Minuten je Klasse auf den Rechnern von GitHub, nebeneinander; der ganze Lauf 49 Minuten). Pages antwortet mit `access-control-allow-origin: *`. Die Datei der Witch von GitHub gleicht der lokal gerechneten bis auf die gemessenen Sekunden: derselbe Sieger, dieselbe Zahl, derselbe Build. Sieger: Witch Firestorm (Lich), Sorceress Firestorm (Chronomancer), Druid Firestorm (Oracle), Monk Storm Wave (Invoker), Huntress Electrocuting Arrow (Amazon), Ranger Ice Shot (Deadeye), Warrior Armour Breaker (Titan), Mercenary Armour Breaker (Gemling Legionnaire).
- Pull Request 107: Der Export-Test hat den Modus `BEST_EXPORT=real` (ein frisches Profil fragt die echte Adresse und muss jede Klasse ohne Rechnen bekommen; lokal 13 bis 22 s je Klasse). Der Workflow läuft ihn als Schritt `verify` nach jedem Veröffentlichen: Eine Datei, die die App ablehnt, fiele sonst nicht auf.
- Befund aus dem ersten Lauf: Beim Mercenary gewann Armour Breaker (80.324) gegen Armour Piercing Rounds (474.412), weil die EHP-Grenze am höchsten EHP der Runde hing. Die Grenze hängt seit Regelversion 5 am Median (Pull Request 107); bei den übrigen sieben Klassen war der Sieger ohnehin der Build mit dem höchsten Schaden. Der Workflow rechnet alle Klassen für den neuen Schlüssel neu.
- Offen: die Sieger gegen öffentliche Guides prüfen (Armour Breaker beim Warrior: spielbar oder eine Eigenheit der Rechnung?); die Übernahme unter 10 s; der Schritt `verify` läuft erst beim nächsten neuen Schlüssel zum ersten Mal auf GitHub.
