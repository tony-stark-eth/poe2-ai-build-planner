# Leitfaden im Baum zeigen (Plan vom 1. Dezember)

## Warum

Der Leitfaden nennt die Knoten einer Stufe mit Namen („Take: Curse Effect (3 nodes) …“) und schickt den Spieler in die Suche. Bei über 5.000 Knoten ist das der Punkt, an dem ein Casual-Spieler am Telefon aussteigt. Gute handgeschriebene Guides zeigen je Abschnitt ein Bild des Baums. Die App hat den Baum schon: sie muss ihn nur für die Stufe einfärben. Das ist die Lücke zwischen „Text, der stimmt“ und „Plan, dem man folgt“, und sie gehört zum ersten Ziel (gute Bedienung trotz der Größe des Baums). Selbst gefunden beim Blick auf den Bildschirm des Leitfadens, nicht vom Auftraggeber gemeldet.

## Zielbild

Jede Stufe des Leitfadens hat den Knopf „Show on the tree“. Ein Tipp schließt den Leitfaden und zeigt den Baum in der **Stufen-Ansicht**:

- Knoten früherer Stufen sehen aus wie genommen.
- Knoten dieser Stufe leuchten (Passive und Ascendancy).
- Alles andere ist abgedunkelt, auch die Knoten späterer Stufen.
- Die Kamera zeigt die Knoten der Stufe mit Rand.
- Eine Leiste nennt die Stufe und die Zahl ihrer Punkte und bietet: vorige Stufe, nächste Stufe, zurück zum Leitfaden (öffnet ihn an dieser Stufe), schließen.
- Die Ansicht ist nur Anzeige: ein Tipp auf einen Knoten zeigt seine Beschreibung, ändert aber den Build nicht.

Mit eingetragenem Level („Where you are“) hat auch dieser Block den Knopf, für die Stufe, in der der Spieler steht.

## Regeln

- Keine neue Rechnung, kein neuer Eingang: die Ansicht liest die Knotenlisten der Stufen aus dem fertigen Leitfaden (`passiveNodes`, `ascendancyNodes`). `GUIDE_FORMAT` bleibt, Text und PDF behalten ihre Bytes.
- Die Ansicht endet, wenn der Leitfaden nicht mehr zum Build passt (der Build ändert sich), ein anderer Dialog sie ablöst oder der Spieler sie schließt. Der Build wird nie geändert.
- Die Einfärbung nutzt, was der Baum für die Suche schon hat (abdunkeln, hervorheben); kein zweiter Zeichenweg.
- Telefonbreite 390 px: die Leiste passt ohne Scrollen zur Seite.
- Der Assistent braucht nichts Neues: `get_guide` nennt die Knoten je Stufe schon.

## Prüfung

- Unit: die reine Aufteilung „davor, jetzt, später“ je Stufe; erste und letzte Stufe; eine Stufe ohne Knoten.
- Fester Browser-Test mit dem Beispiel-Leitfaden: Knopf, Leiste, hervorgehobene Knoten gleich den Knoten der Stufe, vor und zurück, zurück zum Leitfaden öffnet dieselbe Stufe, ein Tipp auf einen Knoten ändert den Build nicht.
- Live im Telefon-Ablauf: nach dem echten Leitfaden die markierte Stufe im Baum zeigen; die Leiste nennt die Überschrift der Stufe, die Zahl der hervorgehobenen Knoten ist die der Stufe, zurück zum Leitfaden.

## Nicht in dieser Fassung

- Reihenfolge-Nummern an den Knoten der Stufe (erst, wenn die einfache Ansicht am Telefon geprüft ist).
- Bilder des Baums im PDF.

## Stand (1. Dezember, gebaut)

Gebaut wie geplant, mit drei Änderungen aus der Prüfung am Telefon-Bild: Knoten früherer Stufen sind gedämpft statt voll „genommen“ (sonst hebt sich die Stufe nicht ab); bei schmaler Breite weichen die Ausrüstungszeilen und die Zeile „Node value“ der Ansicht; Vor und Zurück überspringen Stufen ohne Knoten. Die Lage der Knoten prüft der Test als Rechteck zwischen Leiste und Knöpfen (`window.__plannerStepView().box`). Gemessen im Telefon-Ablauf: Stufe „End of Act 3“, 20 Punkte, 40 frühere.
