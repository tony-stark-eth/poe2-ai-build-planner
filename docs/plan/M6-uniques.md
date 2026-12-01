# Uniques und ihre Effekte

Wunsch des Auftraggebers vom 1. Dezember: „wir müssen noch uniques und ihre Effekte mit einbeziehen, gerade zu 1.0 dürfte das dramatisch wichtig sein und meta builds auf den Kopf stellen".

## Stand vor dieser Arbeit

- Die Engine nimmt für jeden Build seltene Ausrüstung an (`equipGear` in `app/engine/lua/api.lua`). Ein Unique kommt nirgends vor: nicht im Build, nicht im Leitfaden, nicht in der Regel für das beste Build.
- PoB2 bringt die Uniques mit: rund 435 Stück in `src/Data/Uniques/*.lua` (Text je Stück: Name, Basis, Varianten, „Requires Level", Zeilen mit Wertebereichen). Die App lädt diese Dateien schon (sie stehen im Manifest).
- PoB2 rechnet eine Zeile nur, wenn sein Parser sie versteht. Was er nicht versteht, merkt er am Stück (`modLine.extra`). Gerade die Zeilen, die ein Build umdrehen, sind oft die, die er nicht rechnet.
- Ein geladener Build aus PoB2 mit Uniques wird schon richtig gerechnet (Vergleichsbuilds).

## Zielbild

Der Spieler erfährt, **welche Uniques seinem Build etwas bringen, ab wann und wie viel**, und er kann sagen **„das habe ich"**, worauf der Build damit gerechnet wird. Jede Zahl kommt aus der Engine. Die App behauptet nichts über eine Zeile, die PoB2 nicht rechnet, sondern nennt sie.

Grundsätze:

1. **Der Build bleibt ohne Unique spielbar.** Ein Unique ist ein Fund, kein Plan. Das beste Build einer Klasse und der Leitfaden rechnen weiter mit seltener Ausrüstung; Uniques stehen als gemessene Verbesserung daneben. Wer eines hat, zieht es an, und dann rechnet alles damit.
2. **Aus den Daten, nicht von Hand.** Die Liste entsteht zur Laufzeit aus den Dateien von PoB2. Zum Start von 1.0 kommen neue Uniques mit dem Datenstand, ohne Handarbeit. Kein Name und kein Text eines Uniques steht im Repository (wie bei den Skill-Beschreibungen).
3. **Fest und wiederholbar.** Wertebereiche: Mitte des Bereichs (PoB2s Vorgabe 0,5). Varianten: die aktuelle Variante, die PoB2 als Vorgabe wählt. Gleichstand: der Name, alphabetisch.
4. **Ehrlich über Grenzen.** Je Unique: wie viele Zeilen PoB2 nicht rechnet, und ihr Text (zur Laufzeit gelesen). Ein Unique, dessen Wirkung von einer Bedingung lebt (Ladungen, „recently"), wird mit PoB2s Vorgaben gerechnet; der Hinweis steht einmal im Block.

## Stufen

### U1 Messen (Engine)

Neuer Befehl `rankUniques` in `api.lua`, auf dem Build, den der Worker hält, ohne ihn zu ändern (`measureItem` auf PoB2s Zweitrechner, wie die Ausrüstungswahl).

- Kandidaten je Platz: Helm, Körper, Handschuhe, Stiefel, Amulett, Ring, Gürtel, Waffe, Nebenhand. Nur Stücke, deren Basis in den Platz passt; bei der Waffe nur Arten, mit denen der Hauptskill benutzbar ist, und nur dieselbe Handform wie jetzt (einhändig bleibt einhändig; ein Wechsel der Handform ist später). Juwelen, Fläschchen, Talismane: nicht in U1.
- Je Kandidat: Schadenszahl und Überleben (TotalEHP) mit dem Unique statt des jetzigen Stücks, als Änderung in Prozent gegen den Build; dazu Level-Anforderung, unerfüllte Attribut-Anforderung, Zahl und Text der nicht gerechneten Zeilen, ob das Unique einen Skill gewährt.
- Antwort: je Platz die Liste, nach Schadensgewinn geordnet; ein Feld, ob der Tausch Überleben kostet. Ringe: gemessen gegen Ring 1.
- Kosten messen (LuaJIT, WebAssembly): je Stück eine Rechnung. In Stücken auf einem Helfer mit Fortschritt wie `usableSkills`, Ergebnis gemerkt je Build-Schlüssel.
- Test auf der echten Engine: der Befehl ändert den Build nicht (Antwort von `getStats` vorher und nachher gleich); ein Unique anziehen (`setTree`-gleiche volle Rechnung) gibt dieselben Zahlen wie die Messung; zwei Läufe geben dieselbe Antwort.

### U2 Zeigen (Leitfaden, Bildschirm, Assistent)

- Leitfaden, neuer Block „Uniques worth looking for" nach der Ausrüstung: höchstens zwei je Platz, höchstens acht im Ganzen, nur Stücke, die den Schaden um mindestens 2 % heben und das Überleben um höchstens 5 % senken, oder umgekehrt. Je Zeile: Platz, Name, ab welchem Level, beide Zahlen, „PoB2 does not calculate N of its lines" mit dem Text. Darunter getrennt bis zu drei Stücke „viel Schaden, kostet Überleben". Ein Satz erklärt: der Build braucht keines davon.
- Bildschirm: im Ausrüstungsfeld je Platz „Uniques for this slot" mit derselben Liste.
- Assistent: `get_uniques` (die Liste), und der Leitfaden über `get_guide` enthält den Block. So kann der Assistent begründen, welches Unique er empfiehlt.
- `GUIDE_FORMAT` steigt.

### U3 „Das habe ich" (anziehen)

- Befehl `setUnique` (Platz, Name) und zurück: zieht das Unique an, rechnet die Resistenz-Stufe für die übrigen Stücke neu (das seltene Stück mit den Resistenzen fällt weg), Support Gems und Baum bleiben; Optimise rechnet danach mit dem Unique. Sichern und Laden behält es (PoB2s Build-Datei).
- Bildschirm: Tipp auf ein Unique der Liste, „Wear it"; rückgängig wie jede Änderung. Assistent: `set_unique`.
- Leitfaden: nennt das getragene Unique an seiner Stelle und sagt, ab welchem Level es getragen werden kann und was bis dahin angenommen ist.

### U4 Beste Builds mit Uniques (Regel)

- Zweite, benannte Fassung des besten Builds je Klasse: „mit Uniques". Fest: vom fertigen Build aus das Unique mit dem größten Gewinn anziehen, neu messen, wiederholen, höchstens vier Stücke; danach Optimise. Veröffentlicht neben der Fassung ohne Uniques, nie statt ihr.
- Das ist der Teil, der „Meta auf den Kopf" abbildet: ein Unique, das einen anderen Skill stark macht, zeigt sich erst, wenn die Regel Skill und Unique zusammen misst. Erste Fassung: nur am Sieger. Ob auch die nächsten Kandidaten mit Uniques gemessen werden, entscheidet die gemessene Rechenzeit.
- `BEST_RULE_VERSION` steigt.

## Reihenfolge und Termine

- U1 am 1. und 2. Dezember, U2 und U3 bis 4. Dezember, alles vor dem Einfrieren am 6. Dezember abends.
- U4 nur, wenn U1 bis U3 am 4. Dezember stehen; sonst nach dem Start (die Fassung ohne Uniques bleibt gültig).
- Starttag: neue Uniques kommen mit PoB2s Daten. Was PoB2 an Tag eins noch nicht rechnet, erscheint als „nicht gerechnete Zeile", nicht als falsche Zahl.

## Offen

- Uniques je Stufe des Leitfadens (Level-Uniques, die früh viel bringen und später abfallen): U2 misst am fertigen Build. Je Stufe messen kostet etwa das Achtfache; Entscheidung nach den Zeiten aus U1.
- Wechsel der Handform (Zweihänder statt Stab und Fokus), Juwelen, Fläschchen, Talismane.
- Ein Unique, das einen Skill gewährt: der Skill wird in U1 nur genannt, nicht als Hauptskill gemessen.
- Wie man an ein Unique kommt (Fundort, Tausch): keine Daten in PoB2; der Leitfaden sagt nur „Fund oder Handel".
