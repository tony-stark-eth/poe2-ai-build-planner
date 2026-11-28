# Fortschritt

## 28. November 2026

- Recherche abgeschlossen: `reports/PoE2 KI Build Planner Marktanalyse.md`, Notizen in `research_notes/`.
- Messung von Path of Building 2 ohne Oberfläche (`spikes/pob2-headless/`), Commit `601768bd` des Zweigs `dev`, Intel Core i7-13700K:
  - Start eines Prozesses: rund 1,4 Sekunden, rund 230 MB.
  - Volle Neuberechnung: Median 11 ms. Suchschritt (Knoten zuweisen, rechnen, lesen, entfernen): Median 21 ms.
  - Test-Build: 100 Knoten, Fireball mit fünf Supports, sechs einfache seltene Gegenstände. Ein echtes Endgame-Build ist nicht gemessen.
  - Der Speicher wächst um etwa 0,6 MB je Suchschritt und wird durch die Speicherbereinigung nicht frei. Prozesse müssen regelmäßig neu starten.
  - Geprüft: Leben, Mana und Attribute reagieren auf zugewiesene Knoten, die Rechnung läuft also nicht ins Leere.
- Stand der Daten: GGGs Baum-Export steht auf 0.5.5 (4. September). Einen Export für 1.0 gibt es noch nicht.
- Repository angelegt, Meilensteinplan in `task_plan.md` zur Freigabe.

Offen: Freigabe der Meilensteine, Entscheidung zu Electron und zur Lizenz.
