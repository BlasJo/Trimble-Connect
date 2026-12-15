# Freigabe-Extension für Trimble Connect

Geführter Freigabeprozess für IFC-Modelle und Modellprüfung (IDS, BIMcollab SmartViews) als Extension für Trimble Connect für Browser.

## Installation in Trimble Connect

Projekt öffnen → Einstellungen → Apps und Funktionen → Benutzerdefiniert hinzufügen → Manifest-Adresse einfügen:

| Extension | Manifest | Wo sie erscheint |
|---|---|---|
| Freigabe | `https://blasjo.github.io/Trimble-Connect/manifest-project.json` | Navigation des Projekts |
| Prüfung | `https://blasjo.github.io/Trimble-Connect/manifest-viewer.json` | Seitenpanel im 3D-Viewer |

### Kanäle

| Kanal | Manifeste | Liegt in | Für |
|---|---|---|---|
| stabil | `manifest-project.json`, `manifest-viewer.json` | `stabil/` | echte Projekte |
| test | `manifest-project-test.json`, `manifest-viewer-test.json` | Wurzel (`project/`, `viewer/`, `shared/`) | Entwicklung und Testprojekt |
| Archiv | `archiv/v<Nr>/manifest-project.json`, `…/manifest-viewer.json` | `archiv/v<Nr>/` | Zurückstellen, feste Version |

Entwickelt wird nur in der Wurzel. `tools/freigeben.sh` kopiert den geprüften Stand nach `stabil/` und `archiv/v<Nr>/` (die letzten 5 bleiben). `tools/zurueck.sh <Nr>` stellt den stabilen Kanal auf eine archivierte Version zurück. Versionsnummern: `Haupt.Stand.Korrektur`, z. B. `0.125.0`. Bis zum ersten echten Projekt bleibt die Hauptnummer 0; mit dem Start wird es `1.0.0`. Jeder neue Stand im Testkanal erhöht die mittlere Zahl, eine reine Fehlerkorrektur an der stabilen Version die letzte. In `stabil/` und `archiv/` nie von Hand ändern. Den Testkanal nie in einem echten Projekt verwenden: beide Kanäle lesen dieselben Daten im Projekt.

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

Alles liegt im Projekt selbst, im Ordner `00_BS-Extensions/Prüfung und Freigabe`:
`Einstellungen/` (`config.json`, `ids-ausnahmen.json` für zugelassene IDS-Fehler), `Protokoll/` (je Stimme, Abschluss, Benachrichtigung, Prüfergebnis und Bereitstellung eine Datei), `Prüfdateien/IDS` und `Prüfdateien/Farbansichten` (in den Einstellungen hochgeladene oder erstellte Prüfdateien), `Berichte/` (Excel-Berichte), `Bemerkungen/` (Bemerkungen auf PDF-Plänen, je Dokument und Fassung eine Datei – nie in der PDF selbst), `Modellplan/` (nur, wenn der Modellplan über die Einstellungen hochgeladen wird).
Die frühere Ablage `00_Freigabe` wird weiterhin gelesen (Einstellungen und Protokoll), geschrieben wird nur noch in die neue.
Es gibt keinen eigenen Server.

## Aufbau

- `project/` – Projekt-Extension (`app.html`, `app.js`), Freigabelogik (`process.js`), Verbindungstest (`test.html`)
- `viewer/` – Prüf-Panel (`app.html`, `app.js`), Verbindungstest (`test.html`)
- `shared/` – Trimble Connect (`tc.js`), BCF (`bcf.js`), Modellplan (`plan.js`), IFC auswerten (`model.js`), SmartViews (`smartviews.js`), IDS (`ids.js`), Gestaltung (`style.css`)
- `vendor/` – Trimble Connect Workspace API 0.3.40, web-ifc 0.0.66, SheetJS 0.18.5

Reine statische Seiten ohne Build-Schritt; Hosting über GitHub Pages (Branch `main`, Stammordner).
