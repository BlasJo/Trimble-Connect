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
| Projekt | `projekte/<Projekt>/manifest-project.json`, `…/manifest-viewer.json` | `projekte/<Projekt>/` | eigene, feste Version für ein Projekt (z. B. `projekte/LuHae/` = LuHä) |

Entwickelt wird nur in der Wurzel. `tools/freigeben.sh` kopiert den geprüften Stand nach `stabil/` und `archiv/v<Nr>/` (die letzten 5 bleiben). `tools/zurueck.sh <Nr>` stellt den stabilen Kanal auf eine archivierte Version zurück. Versionsnummern: `Haupt.Stand.Korrektur`, z. B. `0.125.0`. Bis zum ersten echten Projekt bleibt die Hauptnummer 0; mit dem Start wird es `1.0.0`. Jeder neue Stand im Testkanal erhöht die mittlere Zahl, eine reine Fehlerkorrektur an der stabilen Version die letzte. In `stabil/`, `archiv/` und `projekte/` nie von Hand ändern.

**Projektversionen:** `tools/projekt.sh <Ordner> "<Name>" [stabil|<Nr>|test]` legt `projekte/<Ordner>/` als feste Kopie an (Standard: aktuelle stabile Version) bzw. stellt sie um, z. B. `tools/projekt.sh LuHae "LuHä" 0.135.0`. Die Projektversion verhält sich wie die stabile (kein Testbalken), zeigt aber «Projektversion <Name>» und ändert sich bei `tools/freigeben.sh` nicht mit. Braucht ein Projekt eine gezielte Anpassung, wird sie im Testkanal gebaut, freigegeben bzw. archiviert und dann nur diesem Projekt zugewiesen. `freigabe.json` im Projektordner zeigt Version, Quelle und Vorversion. Den Testkanal nie in einem echten Projekt verwenden: beide Kanäle lesen dieselben Daten im Projekt.

## Was die Extensions tun

**Freigabe (Projekt)**
- Übersicht aller Modelle aus dem Modellplan (Excel) mit Lieferstand, Termin und Freigabestand
- Prüfstufen mit zugewiesenen Personen; je Stufe einstellbar: alle eingetragenen Personen müssen melden, oder eine Person genügt (die erste Meldung schliesst die Stufe ab)
- Ergebnis «akzeptiert» oder «abgelehnt»; «abgelehnt» braucht eine Bemerkung, weist das Dokument zurück und informiert die Erstellenden per ToDo
- Identische Kopien in anderen Ordnern übernehmen Stimmen und Stand; neue Fassungen beginnen bei Stufe 1
- Bei «abgelehnt» kann ein BCF-Thema an die Erstellenden geschrieben werden (Ankreuzfeld, freiwillig); ältere Meldungen «i.O. mit Bemerkungen» gelten als «akzeptiert (mit Bemerkungen)»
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
- `tools/migration/` – Werkzeug **Projektübernahme** für laufende Projekte: `Projektuebernahme.html` (eine Datei, offline per Doppelklick; nichts verlässt den PC) liest Modellplan, Arbeitsstand-Ordner und den lokal geholten Vorabzug-Ordner, findet je Dokument die aktuellste Datei (gleicher Inhalt per SHA-256 = gleiche Fassung, sonst neustes Änderungsdatum) und gleicht mit dem Vorabzug ab. Ergebnis: Übersicht (Excel/CSV), Hochladeliste, Importdatei (`pf-projektuebernahme`, Version 1) für den Assistenten «Bestand übernehmen» und auf Wunsch der **Bearbeitungsordner als ZIP** (jede Datei in der aktuellsten Fassung, in der Ordnerstruktur der Abgabe ohne Stufen-Ordner, mit Protokoll-CSV; Chrome/Edge schreiben direkt auf die Festplatte, ZIP64 für grosse Mengen). Gebaut aus `quelle.html`, `hash.js`, `zip.js`, `shared/plan.js` und SheetJS mit `bash tools/migration/build.sh` – nach Änderungen an `shared/plan.js` neu bauen.

Reine statische Seiten ohne Build-Schritt; Hosting über GitHub Pages (Branch `main`, Stammordner).
