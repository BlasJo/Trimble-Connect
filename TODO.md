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

## Stand 10.12.2026 (Version 102)

Alle neun Pakete der Roadmap sind gebaut (Versionen 88 bis 102): Abgabe-Nachweis, Abgeben in «Alle Dokumente»,
Kennungen, Abgabeliste (PDF), Übersteuern, Links im Modell, Revisionsvergleich mit Geometrie, Kollisionsprüfung.
Dazu: eine Zeile je Version, eine Spalte je Abgabe, Rückfrage «Für welche Abgabe ist diese Version?»,
Reiter «Dokumente» im 3D-Viewer, Auswertung der Übersteuerungen, Zustand «veraltet» und Spalte «Kollisionen».
Geprüft ist alles nur gegen Test-Attrappen.

Offen:
- Test im echten Projekt nach der Testliste (96 Schritte). Unsicher: Form der Dokument-Links, Hochladen des
  angepassten Modells als neue Version, Anzeige der Kollisionen im Viewer (Partnermodell einblenden, Kamera,
  Markierung), Versionsnummer der Kopie beim Empfänger, Recht am Zielordner, Rechenzeit bei echten Modellen.
- Kollisionsprüfung: Mindestabstand (bewusst erst nach dem Test).
- Vorschläge bei neuer GUID nur für Kollisionen; für IDS nicht nötig, für BCF nicht sicher machbar.
- Bedienung: nicht gelieferte Zeilen per Tastatur erreichbar machen; «ToDo» und «Aufgabe» vereinheitlichen.
- Früher gemeldet: gleichzeitiges Abgeben derselben Abgabe durch zwei Personen kopiert doppelt;
  beim ersten Laden erschienen einmal die Einstellungen statt «Meine Aufgaben».
