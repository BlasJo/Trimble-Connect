#!/bin/bash
# Gibt den aktuellen Stand (Testkanal = Wurzel des Repositorys) als stabile Version frei.
#   tools/freigeben.sh            -> Version aus project/app.html
# Nummern: Haupt.Stand.Korrektur. Vor dem ersten echten Projekt 0.x.y; mit dem Start 1.0.0. Neuer Stand im Testkanal: Stand + 1; Korrektur nur am stabilen Stand: Korrektur + 1.
# Ergebnis: stabil/ (stabiler Kanal, darauf zeigen manifest-project.json und manifest-viewer.json)
#           archiv/v<Nr>/ (feste Kopie zum Zurückstellen, mit eigenen Manifesten); es bleiben die letzten 5.
# Danach committen und pushen. Die Wurzel bleibt der Testkanal (manifest-project-test.json, manifest-viewer-test.json).
set -e
cd "$(dirname "$0")/.."
NR=$(grep -o 'id="ver">Version [0-9.]*[0-9]' project/app.html | grep -o '[0-9.]*$')
[ -n "$NR" ] || { echo "Versionsnummer nicht gefunden"; exit 1; }
BASIS="https://blasjo.github.io/Trimble-Connect"
TEILE="project viewer shared vendor popout.html icon.png icon-freigabe.png icon-pruefung.png logo.png"
kopie() { # $1 = Zielordner
  rm -rf "$1"; mkdir -p "$1"; cp -r $TEILE "$1/"
  rm -f "$1"/project/*.test.js "$1"/shared/*.test.js
  printf '{ "version": "%s", "freigegeben": "%s" }\n' "$NR" "$(TZ=Europe/Zurich date +"%d.%m.%Y %H:%M")" > "$1/freigabe.json"
}
manifeste() { # $1 = Ordner mit den Manifesten, $2 = Pfad der Extension, $3 = Zusatz im Titel
  sed -e "s#\"url\": \".*\"#\"url\": \"$BASIS/$2project/index.html\"#" -e "s#\"icon\": \".*\"#\"icon\": \"$BASIS/$2icon-freigabe.png\"#" -e "s#\"title\": \"Prüfung & Freigabe.*\"#\"title\": \"Prüfung \& Freigabe$3\"#" manifest-project-test.json > "$1/manifest-project.json"
  sed -e "s#\"url\": \".*\"#\"url\": \"$BASIS/$2viewer/index.html\"#" -e "s#\"icon\": \".*\"#\"icon\": \"$BASIS/$2icon-pruefung.png\"#" -e "s#\"title\": \"Prüfung.*\"#\"title\": \"Prüfung$3\"#" manifest-viewer-test.json > "$1/manifest-viewer.json"
}
kopie stabil
kopie "archiv/v$NR"
manifeste . "stabil/" ""
manifeste "archiv/v$NR" "archiv/v$NR/" " (Version $NR)"
# nur die letzten 5 archivierten Versionen behalten
ls -d archiv/v* 2>/dev/null | sort -V | head -n -5 | xargs -r rm -rf
echo "Version $NR freigegeben: stabil/ und archiv/v$NR/"
