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

#### U4 im Detail (Plan vom 1. Dezember)

- Voraussetzung: Optimise wählt vorhandene Attribut-Knoten um, wenn eine Anforderung offen ist (eigener Schritt, siehe „Fehlende Attribute"). Ohne das bleiben die meisten nützlichen Uniques „attributes"-Zeilen und die Fassung mit Uniques wäre fast immer leer.
- Ablauf je Klasse, nur am Sieger der Regel und erst nach der Fassung ohne Uniques: Uniques messen; die Zeile mit dem größten Schadensgewinn anziehen, deren Urteil `better` ist oder deren Urteil `attributes` ist und deren Anforderung Optimise danach erfüllt; neu messen; höchstens drei Stücke; am Ende einmal Optimise. Bei Gleichstand entscheidet die Reihenfolge der Engine (Platz, dann Name).
- Gültig ist die Fassung nur, wenn alle Anforderungen erfüllt sind, die Überlebensschwelle der Regel (0,75 × Median der letzten Runde) hält und der Schaden über der Fassung ohne Uniques liegt. Sonst wird keine zweite Fassung veröffentlicht.
- Veröffentlichte Datei: zweiter Eintrag `withUniques` (getragene Stücke mit Platz und Name, Schaden, Überleben, Build-Code). Der Eintrag ohne Uniques bleibt Byte für Byte, wie ihn die Regel heute schreibt.
- Bildschirm: unter dem besten Build eine Zeile „With unique items: …" mit den Stücken, dem Gewinn in Prozent und „Take over this version". Assistent: `best_build` nennt beide Fassungen.
- Rechenzeit: je Runde etwa 60 Sekunden Messen plus Anziehen (10 Sekunden), also höchstens rund fünf Minuten je Klasse zusätzlich.
- `BEST_RULE_VERSION` 12.
- Nicht in dieser Fassung: andere Skills als der Sieger mit Uniques messen; Uniques je Stufe des Leitfadens.

#### Stand U4 (1. Dezember, gebaut)

- Gebaut wie geplant, mit drei Abweichungen: (1) Die Stufe kostet auf dem Entwicklungsrechner rund 14 Minuten statt fünf (828 Sekunden bei der Witch): jede Messung rechnet bis zu zwölf ganze Builds, dazu kommt je `attributes`-Zeile ein Optimise und eines am Ende. (2) Das Ergebnis wird einmal gespeichert, nach der Stufe, damit ein Abbruch in der Stufe sie neu rechnet; die gemerkten Schritte machen die Wahl ohne Uniques beim nächsten Start sofort. (3) Höchstens sechs Versuche für drei Stücke (`UNIQUES_ATTEMPTS`), damit die Stufe sicher endet.
- Ergebnis Witch (Comet, Infernalist): zwei Stücke (Körperrüstung und Gürtel), 653.532 statt 457.985 Schaden (+43 %), 19.906 statt 13.548 effektive Lebenspunkte (+47 %). Der Teil ohne Uniques ist gleich der veröffentlichten Datei der Regelversion 11, bis auf Zeiten und die Eintragsnummer.
- Übernahme in frischem Profil: die zweite Fassung öffnet in rund 15 Sekunden, der Kopf zeigt die veröffentlichte Zahl, „Assumed gear“ nennt beide Stücke.
- Offen: Wer ohne veröffentlichte Datei selbst rechnet, sieht den Sieger erst nach der Stufe; die anderen sieben Klassen rechnet der Arbeitsablauf; andere Skills als der Sieger werden nicht mit Uniques gemessen.

## Stand U1 (1. Dezember) und was daraus folgt

Gebaut: `listUniques` und `rankUniques` (`api.lua`), in Stücken über den Pool. 443 Uniques in PoB2s Liste, rund 290 je Build als Kandidaten. Die ganze Messung kostet 2 Sekunden in WebAssembly (0,5 mit LuaJIT). Messung und echtes Anziehen stimmen bis auf die letzte Stelle, außer wenn der Tausch einen Skill bringt (Zepter mit Aura). 124 von 299 Kandidaten haben Zeilen, die PoB2 nicht rechnet.

Befund: fast jedes Unique kostet in der Einzelmessung 15 bis 40 % Überleben. Der Grund ist nicht das Unique, sondern das seltene Stück, das es ersetzt: es trägt Resistenzen und Leben. Wer ein Unique anzieht, holt die Resistenzen auf den anderen Stücken nach. Die Einzelmessung ist also zu streng. Entscheidungen:

1. **Ein Unique ist ein Eingang der einen Rechnung** (`docs/plan/M6-ein-build.md`): die Anfrage von `createBuild` und `checkpoint` bekommt `uniques` (Platz und Name). Die Engine zieht es an, bevor sie die übrigen Stücke wählt; die Resistenz-Stufe verteilt neu; Support Gems, Begleit-Skills und Quest-Belohnungen folgen wie immer. Unter der Level-Anforderung des Uniques bleibt das seltene Stück (so sagt der Leitfaden von selbst „ab Level N").
2. **Zwei Zahlen je Unique**: die schnelle Einzelmessung ordnet vor; für die besten Kandidaten misst die Engine „getragen": Unique an, Resistenz-Stufe neu, volle Rechnung, zurück. Leitfaden und Bildschirm zeigen die getragene Zahl.
3. Ein Kandidat, der einen Skill gewährt, wird voll gerechnet statt auf dem Zweitrechner.
4. Nebenhand: nur die Art, die der Build hält. Liga-Uniques bleiben in der Liste.

## Stand U3-Engine (1. Dezember) und die Zahl, die gezeigt wird

Gebaut: `uniques` als Eingang von `createBuild` und `checkpoint`, `session.setUnique`, `measureWorn`. Ein getragenes Unique trägt PoB2s eigenes Feld `Unique ID: planner-unique`; so erkennt die Engine den Build nach Sichern und Laden als ihren.

Gemessen an 20 Fällen: die Schätzung `measureWorn` (Unique an, nur die Resistenz-Stufe neu) trifft das Überleben auf etwa 0,1 genau, den Schaden aber nicht: bis 35 Punkte daneben, in beide Richtungen. Der Grund ist gut: die eine Rechnung wählt die Werte der übrigen Stücke und die Support Gems um das Unique herum neu und findet dabei Zusammenspiel (Handschuhe mit Krit: Schätzung +1 %, wirklich +26 %). Entscheidung:

- **Gezeigt wird nur die Zahl der einen Rechnung.** Je Kandidat ein `checkpoint` mit dem Unique als Eingang. Dieselbe Anfrage stellt „Wear it"; die angekündigte Zahl ist also die, die danach im Kopf steht.
- Das kostet 6 bis 7 Sekunden je Kandidat. Darum drei Stufen: Einzelmessung aller (ordnet nach Schaden), Schätzung für das Überleben, dann die echte Rechnung für höchstens 12 Kandidaten: je Platz die zwei besten nach Schaden der Einzelmessung (ab 2 %) und der beste nach Überleben der Schätzung (ab 5 %), geordnet nach der größeren Zahl, Gleichstand nach Name.
- **Eigener Lauf „Unique items"** mit Fortschritt und Abbruch, gemerkt je Build (Fingerabdruck), wie die Rangliste der Skills. Er weicht Optimise, Leitfaden, Rangliste, Regel und schreibenden Tools (Stand vom 1. Dezember, siehe unten); zuerst war gegenseitiges Blockieren geplant. Der Leitfaden wartet nicht auf ihn: der Block „Uniques worth looking for" ist eine Angabe zur Darstellung wie das Level des Spielers und erscheint, sobald das Ergebnis zum Build da ist; der Lauf startet von selbst, wenn ein Leitfaden fertig ist.
- Urteil je Kandidat aus der echten Rechnung: „besser" (Schaden ab +2 % und Überleben nicht unter −5 %, oder Überleben ab +2 % und Schaden nicht unter −2 %), „Tausch" (Schaden ab +10 %, kostet mehr als 5 % Überleben), sonst nicht gezeigt.

## Stand U2 und U3 (1. Dezember): gebaut

- Lauf `uniqueSession`, Tools `get_uniques` und `set_unique`, Block im Leitfaden, Abschnitt in „Assumed gear“ (vor den Stücken), getragenes Unique im Gear-Block und in den Schritten ab seinem Level.
- Viertes Urteil „attributes“: Das Stück wäre „besser“ oder „Tausch“, aber dem Build fehlen Attribute; die Zeile sagt, wie viel fehlt. Ohne dieses Urteil stand im ersten echten Lauf ein Stück als „besser“, das der Charakter nicht tragen kann.
- Der Lauf weicht: Optimise, Leitfaden, Rangliste, Regel und schreibende Tools beenden ihn, statt abgewiesen zu werden. Grund: Der Leitfaden-Dialog startet ihn ohne Tipp. Die erste Messung bleibt im Pool, ein zweiter Lauf rechnet nur die echten Rechnungen neu.
- Gemessen: ganzer Lauf 60 s (Stufe 90, volle Geschwindigkeit), 57 to 64 s mit zwei Kernen (Stufe 60); Anziehen 10 s und 12 s; aus dem Speicher sofort, auch nach Neustart.
- Beobachtet in den echten Läufen: Oft steht kein Stück unter „besser“, aber mehrere unter „fehlende Attribute“ (einmal fehlten nur 5 Stärke). Ein Weg dorthin (Attribut-Knoten oder Werte auf den seltenen Stücken, von der einen Rechnung gewählt) wäre der nächste Hebel; steht unter „Offen“.

## Reihenfolge und Termine

- U1 am 1. und 2. Dezember, U2 und U3 bis 4. Dezember, alles vor dem Einfrieren am 6. Dezember abends.
- U4 nur, wenn U1 bis U3 am 4. Dezember stehen; sonst nach dem Start (die Fassung ohne Uniques bleibt gültig).
- Starttag: neue Uniques kommen mit PoB2s Daten. Was PoB2 an Tag eins noch nicht rechnet, erscheint als „nicht gerechnete Zeile", nicht als falsche Zahl.

## Offen

- Fehlende Attribute für ein Unique: gebaut am 1. Dezember. Optimise wählt vorhandene Attribut-Knoten vom Attribut mit Überschuss auf das fehlende um (kein Punkt, höchstens acht Schritte, je eine ganze Rechnung von rund zehn Sekunden; nur für einen Build, der ein Unique trägt). Die Zeile der Liste sagt: anziehen, dann Optimise. Offen bleibt, das beim Anziehen selbst zu tun.
- Uniques je Stufe des Leitfadens (Level-Uniques, die früh viel bringen und später abfallen): U2 misst am fertigen Build. Je Stufe messen kostet etwa das Achtfache; Entscheidung nach den Zeiten aus U1.
- Wechsel der Handform (Zweihänder statt Stab und Fokus), Juwelen, Fläschchen, Talismane.
- Ein Unique, das einen Skill gewährt: der Skill wird in U1 nur genannt, nicht als Hauptskill gemessen.
- Wie man an ein Unique kommt (Fundort, Tausch): keine Daten in PoB2; der Leitfaden sagt nur „Fund oder Handel".
