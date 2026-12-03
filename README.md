# Freigabe-Extension für Trimble Connect

Geführter Freigabeprozess für IFC-Modelle und Modellprüfung (IDS, BIMcollab SmartViews) als Extension für Trimble Connect für Browser.

## Installation in Trimble Connect

Projekt öffnen → Einstellungen → Apps und Funktionen → Benutzerdefiniert hinzufügen → Manifest-Adresse einfügen:

| Extension | Manifest | Wo sie erscheint |
|---|---|---|
| Freigabe | `https://blasjo.github.io/Trimble-Connect/manifest-project.json` | Navigation des Projekts |
| Prüfung | `https://blasjo.github.io/Trimble-Connect/manifest-viewer.json` | Seitenpanel im 3D-Viewer |

## Was die Extensions tun

**Freigabe (Projekt)**
- Übersicht aller Modelle aus dem Modellplan (Excel) mit Lieferstand, Termin und Freigabestand
- Prüfstufen mit zugewiesenen Personen; eine Stufe ist erst abgeschlossen, wenn alle abgestimmt haben
- «nicht i.O.» erzeugt ein BCF-Thema, weist das Modell zurück und informiert die Modellierenden per ToDo
- Identische Kopien in anderen Ordnern übernehmen Stimmen und Stand; neue Fassungen beginnen bei Stufe 1
- «i.O. mit Bemerkungen» und «nicht i.O.» öffnen das BCF-Fenster; das Thema geht an die Modellierenden
- Übersicht je Phase (anklickbar als Filter), Doppelablagen löschen, freigegebene Modelle in einen Zielordner kopieren
- Optional: Prüfstatus als Tag an der Datei (im Explorer in der Spalte «Tags» sichtbar)
- Einstellungen: Modellplan, Prüfstufen, Kürzel, Prüfende je Objekt, Prüfdateien, Zielordner, Berechtigungen

**Prüfung (3D-Viewer)**
- *Auftrag*: Freigabestand des geöffneten Modells und Stimmabgabe direkt im Viewer (BCF-Thema mit Ansicht)
- *SmartViews*: `.bcsv`-Datei laden, Modell einfärben, Legende mit Anzahl, fehlende Werte erkennen
- *IDS-Prüfung*: `.ids`-Datei laden, Modell prüfen, fehlerhafte Bauteile zeigen, BCF-Thema, Excel-Bericht

## Wo die Daten liegen

Alles liegt im Projekt selbst, im Ordner `00_Freigabe`:
`config.json` (Einstellungen), `ids-ausnahmen.json` (zugelassene IDS-Fehler), `Protokoll/` (je Stimme, Abschluss, Benachrichtigung und Prüfergebnis eine Datei), `Berichte/` (Excel-Berichte).
Es gibt keinen eigenen Server.

## Aufbau

- `project/` – Projekt-Extension (`app.html`, `app.js`), Freigabelogik (`process.js`), Verbindungstest (`test.html`)
- `viewer/` – Prüf-Panel (`app.html`, `app.js`), Verbindungstest (`test.html`)
- `shared/` – Trimble Connect (`tc.js`), BCF (`bcf.js`), Modellplan (`plan.js`), IFC auswerten (`model.js`), SmartViews (`smartviews.js`), IDS (`ids.js`), Gestaltung (`style.css`)
- `vendor/` – Trimble Connect Workspace API 0.3.40, web-ifc 0.0.66, SheetJS 0.18.5

Reine statische Seiten ohne Build-Schritt; Hosting über GitHub Pages (Branch `main`, Stammordner).
