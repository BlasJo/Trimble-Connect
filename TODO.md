# Offene Punkte (für später)

## Vergleich von Planrevisionen (PDF / DWG)

Stand: Schritt 1 ist seit Version 68 umgesetzt (project/pdfcmp.js), im echten Projekt noch nicht bestätigt. Schritt 2 ist offen.
Seit Version 70 läuft der Vergleich in einem eigenen Fenster (project/pdf.html, pdfwin.js): Überlagerung orange/blau wie im Werkzeug «PlanVergleichKorrex», Nebeneinander mit gemeinsamem Zoom, Prüfschritte am Rand. Die übrigen Funktionen von «PlanVergleichKorrex» (Korrekturliste aus PDF-Kommentaren, verschobene Ansichten, Status je Änderung, Runden usw.) stehen als spätere Ausbaustufen im Extension-Plan.

- Zuerst im echten Projekt prüfen, ob der 2D-Viewer von Trimble Connect einen Knopf «Vergleichen» für Dateiversionen hat.
  Falls ja: aus der Liste dorthin verlinken, statt selbst zu bauen.
- Schritt 1 – einfacher Überlagerungsvergleich in der Freigabe-Extension:
  Knopf «Mit Vorversion vergleichen» im Detailfenster eines Plans; alte und neue Version übereinander
  (entfernt rot, neu grün, unverändert grau), Schieber alt/neu, Zoom, BCF mit Bildausschnitt.
  Technik: pdf.js ist bereits eingebunden; die Dateien bleiben im Browser.
- Schritt 2 – verschobene, aber gleiche Details erkennen (nur für PDFs mit Linien und Text, nicht für Scans):
  Blöcke bilden, Fingerabdruck je Block unabhängig von der Position, Zuordnung alt/neu,
  Anzeige: unverändert grau, verschoben blau, geändert orange, neu grün, entfernt rot.
  Braucht zwei bis drei echte Planpaare (alt/neu) zum Abstimmen. Massstab und Drehung erst später.
- DWG: kein eigener Vergleich; verglichen wird das PDF, das DWG bleibt Begleitdatei.

## Weitere offene Entscheide

- Ersatzbegriff für «SmartView»: entschieden und gebaut (Version 45), «Farbansicht».

## Geplant ab 10.12.2026 (Stand Version 87, noch nichts davon gebaut)

Konzepte und Entscheide liegen als Seiten vor (Roadmap, Abgabe an den Unternehmer, Kollisionsprüfung,
Revisionsvergleich mit Geometrie, Projektstart). Reihenfolge der Umsetzung, je Paket eine Version:

1. Abgabe-Nachweis (unsere Revision → Datei und Version beim Empfänger), Prüfung des Schreibrechts im Zielordner
2. Abgeben in «Alle Dokumente»; der Reiter «Abgaben» entfällt
3. Kennungen: Abgabe an der Datei beim Empfänger (nur die letzte), «abgegeben: …» an unserer Datei
4. Abgabeliste.pdf zuoberst im Zielordner, mit Logo, Teile «Aktueller Stand» und «Verlauf»
5. Übersteuern (Direkt freigeben): Fall 1 prüft in einer Stufe (eine Warnmeldung), Fall 2 sonst im Projekt
   beteiligt (zwei Nachfragen, «in Vertretung von»); Z/ING allein zählen nicht als «im Prozess»;
   Wahl «nur aktuelle Stufe / bis Freigabe»; Rückfrage «Prüfung läuft weiter / abschliessen»; Gründe einstellbar
6. Links im Modell aus dem Dokumentnamen (CH_04_Dokumente, Dokument_{n}_Name/Link), nur beim Abgeben,
   je Empfänger eigene Links, Nachliefern von Hand – braucht ein Beispielmodell
   Fehlt das Link-Merkmal im IFC, ergänzt die Extension es im PropertySet (Entscheid 10.12.);
   PropertySet und Namen-Merkmal legt sie nicht an
7. Revisionsvergleich mit Geometrie (Toleranz 1 mm einstellbar; «unverändert, nur GUID neu», «geändert (Geometrie)»)
8. Kollisionsprüfung: Rechenkern aus dem IfcEditor, Matrix mit Regeln, Ergebnisliste und Darstellung
9. Kollisionsprüfung: Beurteilung, Pflicht-Stufe, Vorschläge, BCF je Bauteil-Gruppe, Excel-Bericht

Im echten Projekt weiterhin offen: Kommt beim Abgeben die ältere, vorgemerkte Version an?
