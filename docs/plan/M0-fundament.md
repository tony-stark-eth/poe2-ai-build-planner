# M0 Fundament: Detailplan

Termin: 29. November 2026. Meilensteinplan: `task_plan.md`.

## Abnahme

1. Der Browser-Test ohne Bildschirm lädt den Baum-Export 0.5.5 und zeigt die Knotenzahl.
2. Die Pipeline erzeugt ein Windows-Paket, ein Linux-Paket und eine Android-APK als Artefakte.
3. Jeder Pull Request hat eine automatische Prüfung (Lint, Typen, Tests).

## Entscheidungen für M0

| Thema | Entscheidung | Grund |
|---|---|---|
| Ort | Die App liegt in `app/`. Die Spikes bleiben unverändert | Messungen bleiben nachvollziehbar |
| Sprache und Bau | TypeScript im strengen Modus, Vite 7 | wie im Spike gemessen |
| Oberfläche | Preact mit Signals für Bedienelemente; der Baum selbst ist reines PixiJS 8 | klein (wenige kB), Bedienelemente wachsen bis M4 deutlich |
| Lint und Format | Biome | ein Werkzeug, schnell |
| Tests | Vitest für Logik, Playwright mit Chromium ohne Bildschirm für die Oberfläche | dieser Rechner hat keinen Bildschirm |
| Lokaler Bau | Alles in Docker über `app/build.sh`, nichts auf dem Rechner installiert | wie im Spike |
| Zwischenspeicher | IndexedDB im WebView, Schlüssel ist der Datenstand | läuft in Browser, Desktop und Android gleich; kein Rust-Code nötig |
| Android-Projekt | `src-tauri/gen/android` wird eingecheckt | der feste Signaturschlüssel in M4 braucht Änderungen dort |
| App-Kennung | `io.github.tony-stark-eth.poe2planner`, Name „PoE2 Build Planner". Tauri erlaubt keinen Unterstrich; für das Android-Paket macht es aus dem Bindestrich selbst einen | muss ab der ersten Veröffentlichung gleich bleiben, sonst scheitern Updates |
| Datenquelle | `raw.githubusercontent.com/grindinggear/poe2-skilltree-export/<Commit>/`, Commit von 0.5.5 fest eingetragen | reproduzierbar; Wechsel auf 1.0 ist eine Zeile |

## Arbeitspakete

### 1 Gerüst

- `app/` anlegen: `index.html`, `src/main.tsx`, `src/data/`, `src/tree/`, `src/ui/`, `src-tauri/`.
- Aus dem Spike übernehmen: Dockerfile, `build.sh`, Cargo-Profil (kleine Debug-Builds), Vite-Einstellungen.
- `build.sh` kennt: `web`, `linux`, `android`, `lint`, `test`, `e2e`.
- Inhaltsrichtlinie von Tauri: Verbindungen nur zur App selbst und zu `raw.githubusercontent.com`.

### 2 Datenlader

- `src/data/sources.ts`: Quelle, Commit und Versionsname an einer Stelle.
- `src/data/tree-format.ts`: alle Annahmen über das Format von `data.json` an einer Stelle. Prüft die Felder `classes`, `groups`, `nodes`, `edges`, `jewelSlots` und die Grenzen. Meldet verständlich, welches Feld fehlt.
- `src/data/cache.ts`: Ablage in IndexedDB. Ohne Netz gilt der letzte abgelegte Stand. Ohne IndexedDB bleibt der Stand nur im Arbeitsspeicher.
- `src/data/loader.ts`: laden, prüfen, ablegen; liefert Daten und Datenstand (Version, Commit, Ladezeit, Herkunft Netz oder Ablage).
- Klären und im M1-Plan nachtragen: Aufbau eines Eintrags in `edges` und Format der Atlas-Dateien in `assets/`.

### 3 Startbildschirm

- Zeigt Datenstand, Zahl der Knoten, Verbindungen und Klassen.
- Zeigt dauerhaft den Hinweis „nicht mit Grinding Gear Games verbunden".
- Fehlerzustand mit Meldung und Knopf „Erneut versuchen".

### 4 Tests

- Vitest: Formatprüfung und Lader gegen eine kleine, selbst erfundene Testdatei. Echte Spieldaten liegen nicht im Repository.
- Playwright, fest: die App mit der erfundenen Testdatei (Netzabruf abgefangen), prüft Knotenzahl und Fehlerzustand.
- Playwright, live: die App gegen den echten Export, prüft „5.153 Knoten". Eigener Schritt mit zwei Wiederholungen, weil er vom Netz abhängt.

### 5 Pipeline

`.github/workflows/ci.yml`, läuft bei jedem Pull Request und auf `main`:

| Job | Läufer | Inhalt |
|---|---|---|
| `check` | Ubuntu | Biome, Typprüfung, Vitest, Playwright fest und live |
| `build-linux` | Ubuntu | `tauri build`, Artefakte AppImage und deb |
| `build-windows` | Windows | `tauri build`, Artefakt NSIS-Installer |
| `build-android` | Ubuntu | JDK 17, NDK 27, `tauri android build --apk` für arm64, Debug-Signatur |

Zwischenspeicher für npm, Cargo und Gradle. Die Bau-Jobs laufen nur, wenn sich `app/` oder die Pipeline ändert.

### 6 Abschluss

- `README.md` und `CLAUDE.md`: Aufbau und Befehle nachtragen.
- Lizenzdatei, sobald der Auftraggeber entschieden hat.
- `task_plan.md` abhaken, `progress.md` ergänzen.

## Reihenfolge

1. Pakete 1 bis 4 lokal, bis `build.sh lint`, `test` und `e2e` grün sind.
2. Paket 5 auf dem Zweig, bis alle vier Jobs grün sind.
3. Pull Request mergen, Paket 6.

## Nicht in M0

Baum zeichnen (M1), Rechenkern (M2), fester Signaturschlüssel und Update-Weg (M4).

## Risiken in M0

| Risiko | Gegenmaßnahme |
|---|---|
| Windows-Bau läuft erstmals in der Pipeline | früh anstoßen; Fehler dort haben Vorrang vor Feinschliff |
| Android-Bau dauert auf dem Läufer lange | Zwischenspeicher; Job nur bei Änderungen an `app/` |
| Live-Test scheitert an GitHub-Ausfällen | zwei Wiederholungen; fester Test deckt die Logik ab |
| IndexedDB fehlt im WebView unter Linux | Rückfall auf den Arbeitsspeicher; unter Linux noch zu prüfen |
