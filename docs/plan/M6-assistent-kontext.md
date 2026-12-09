# M6: Mehr Kontext für den Assistenten über MCP

Status: geplant für nach dem Start (M6). Entscheidungen des Auftraggebers vom 9. Dezember siehe unten.

## Ziel

Ein verbundener Assistent (Claude Desktop oder Claude Code über den MCP-Server der App) soll sich den Hintergrund nicht selbst zusammensuchen müssen. Er soll wissen, was sich in der Spielversion geändert hat, warum ein Build vorn liegt und wo er selbst nachlesen kann. Websuche bleibt ihm erlaubt. Anlass: Hinweis des Auftraggebers, 9. Dezember.

## Was es schon gibt (nicht doppelt bauen)

- `get_rules`: Version, Punkte, Quests, Widerstandsabzug, Klassen, Annahmen des Planers und `campaign` (Kampagnen-Fakten mit Quelle, `unconfirmed`).
- `get_build`, `best_build`, `rank_skills`: gemessene Zahlen, Gründe der festen Regel, `skillUse`, Datenhinweis.
- „Warum ist X gut“ beantworten `best_build` und `rank_skills` mit Zahlen der Engine, nicht gespeicherte Prosa mit Zahlen.

## Was fehlt

1. **Eine Gebrauchsanweisung:** Wie der Planer rechnet, welche Tools wofür da sind und dass Zahlen nur aus Tools kommen. Was offen ist, wird offen genannt.
2. **Was sich in der Spielversion geändert hat:** Heute weiß der Assistent das nur aus eigener Suche.
3. **Quellen zum Nachlesen:** Offizielle Patch Notes, poe2db, poe.ninja-Builds, als Links mit Datum.

## Umsetzung

- Ein neues lesendes Tool `get_context` (`app/src/tools/get-context.ts`, `readOnlyHint`). Es liefert Teile wie `get_guide` (`part: "usage" | "changes" | "sources"`), jede Antwort unter `MAX_ANSWER_CHARS`. Die Tool-Zahl im Test und die Beschreibungs-Tests werden angepasst.
- `instructions` im `initialize`-Ergebnis von `mcp.ts`: zwei, drei Sätze, die auf `get_context` zeigen. Der Inhalt selbst steht im Tool, weil nicht jeder Client `instructions` oder Ressourcen sicher an das Modell gibt (siehe „Zu klären“).
- Die Gebrauchsanweisung ist Text des Planers im Code. Der Teil `sources` ist eine kleine Liste von Links in `app/src/rules/sources/<version>.json`.
- Neue Dateien liegen außerhalb von `campaign/` und `skill-facts/` und gehen nicht in `rulesId` ein. So ändern sich keine Ids und `rule-version-check` schlägt nicht an.

## Entscheidungen des Auftraggebers (9. Dezember)

1. **Zusammenfassung der Patch Notes: ja.** Eine Datei je Spielversion in `app/src/rules/changes/<version>.json`, in eigenen Worten, jede Zeile mit Quelle, Patch und Datum, wie die Kampagnen-Fakten; nichts kopiert. Fünfte Ausnahme der Regel „keine Spieldaten im Repository“; der Pull Request, der sie einführt, trägt sie in `CLAUDE.md` unter „Hard rules“ ein. Was die Quellen nicht klären, steht unter `unconfirmed`.
2. **„Was andere Guides sagen“: Links plus eigene Websuche des Assistenten.** `get_context` nennt Quellen, speichert keine Meinungen anderer; kein Scraping, keine Transkripte im Repository.
3. **Zeitpunkt: nach dem Start.**

## Abnahme

- `app/build.sh assistant-bridge` mit der Frage „Warum ist Infernalist in 1.0 stark?“: Der Assistent ruft `get_context` und `best_build` oder `rank_skills`, nennt die Quellen und erfindet keine Zahl. Ergebnis in `docs/plan/M6-bestes-build.md`.
- Test: keine Antwort über `MAX_ANSWER_CHARS`, kein Item-Name, kein Tool schreibt.

## Zu klären

- Geklärt am 9. Dezember (Dokumentation, https://code.claude.com/docs/en/mcp.md): Claude Code gibt `instructions` beim Start an das Modell, gekürzt auf 4.096 Zeichen, und hat ein Tool zum Lesen von Ressourcen. Für Claude Desktop schweigt die Dokumentation. Darum steht der Inhalt im Tool, und `instructions` bleibt kurz und zeigt nur auf `get_context`.
- Beim Test mit Claude Desktop prüfen, ob die `instructions` ankommen.
