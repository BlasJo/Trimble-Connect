# Freigabe-Extension für Trimble Connect

Geführter Freigabeprozess für IFC-Modelle und Modellprüfung (IDS, BIMcollab SmartViews) als Extension für Trimble Connect für Browser.

**Stand: Etappe 1 (Verbindungstest).** Die beiden Extensions prüfen, ob die technischen Grundlagen im Projekt funktionieren.

## Installation in Trimble Connect

Projekt öffnen → Einstellungen → Extensions → Manifest-Adresse einfügen:

| Extension | Manifest |
|---|---|
| Freigabe (Projekt) | `https://blasjo.github.io/Trimble-Connect/manifest-project.json` |
| Prüfung (3D-Viewer) | `https://blasjo.github.io/Trimble-Connect/manifest-viewer.json` |

## Aufbau

- `project/` – Projekt-Extension (Übersicht, Aufgaben, Einstellungen)
- `viewer/` – 3D-Viewer-Extension (Prüfung im Seitenpanel)
- `popout.html` – eigenes Fenster, spricht über den Trimble-Tab mit dem Projekt
- `shared/` – Verbindung zu Trimble Connect (`tc.js`), IFC lesen (`ifc.js`), Gestaltung
- `vendor/` – Trimble Connect Workspace API 0.3.40, web-ifc 0.0.66

Reine statische Seiten ohne Build-Schritt; Hosting über GitHub Pages (Branch `main`, Stammordner).
