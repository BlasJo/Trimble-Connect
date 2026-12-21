#!/bin/bash
# Legt für ein Projekt eine eigene, feste Version an oder stellt sie um:
#   tools/projekt.sh <Ordner> "<Anzeigename>" [Quelle]
#     Ordner      Name in der Adresse, nur Buchstaben/Ziffern/-/_ (z. B. LuHae)
#     Anzeigename steht neben der Versionsnummer (z. B. "LuHä")
#     Quelle      stabil (Standard) · <Nr> aus archiv/v<Nr> (z. B. 0.125.0) · test (aktueller Testkanal)
# Ergebnis: projekte/<Ordner>/ mit eigener Kopie und eigenen Manifesten:
#   https://blasjo.github.io/Trimble-Connect/projekte/<Ordner>/manifest-project.json
#   https://blasjo.github.io/Trimble-Connect/projekte/<Ordner>/manifest-viewer.json
# Die Projektversion verhält sich wie die stabile (kein Testbalken, Titel ohne Zusatz) und zeigt «Projektversion <Anzeigename>».
# Sie ändert sich nur, wenn dieses Skript für das Projekt erneut läuft – nicht bei tools/freigeben.sh.
# Danach committen und pushen.
set -e
cd "$(dirname "$0")/.."
P="$1"; NAME="$2"; Q="${3:-stabil}"
[[ "$P" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Ordnername fehlt oder enthält unerlaubte Zeichen: '$P'"; exit 1; }
[ -n "$NAME" ] || { echo "Anzeigename fehlt"; exit 1; }
BASIS="https://blasjo.github.io/Trimble-Connect"
TEILE="project viewer shared vendor popout.html icon.png icon-freigabe.png icon-pruefung.png logo.png"
case "$Q" in
  stabil) QV="stabil" ;;
  test)   QV="." ;;
  *)      QV="archiv/v$Q"; [ -d "$QV" ] || { echo "$QV gibt es nicht. Vorhanden: $(ls archiv 2>/dev/null | tr '\n' ' ')"; exit 1; } ;;
esac
NR=$(grep -o 'id="ver">Version [0-9.]*[0-9]' "$QV/project/app.html" | grep -o '[0-9.]*$')
[ -n "$NR" ] || { echo "Versionsnummer in $QV nicht gefunden"; exit 1; }
Z="projekte/$P"; NEU="$Z.neu"
rm -rf "$NEU"; mkdir -p "$NEU"
for t in $TEILE; do cp -r "$QV/$t" "$NEU/"; done
rm -f "$NEU"/project/*.test.js "$NEU"/shared/*.test.js
# Kanal: wie «stabil» behandeln, aber als Projektversion beschriften
TCJS="$NEU/shared/tc.js"
grep -q 'TC.kanal = /\\/stabil\\//.test(location.pathname)' "$TCJS" || { echo "Kanal-Zeile in tc.js nicht gefunden – Skript anpassen"; rm -rf "$NEU"; exit 1; }
grep -q 'stabil: "Stabile Version"' "$TCJS" || { echo "Kanal-Text in tc.js nicht gefunden – Skript anpassen"; rm -rf "$NEU"; exit 1; }
NAMEJS=$(printf '%s' "$NAME" | sed 's/[\\"&/]/\\&/g')
sed -i -e 's#TC.kanal = /\\/stabil\\//.test(location.pathname)#TC.kanal = /\\/(stabil|projekte\\/[^/]+)\\//.test(location.pathname)#' \
       -e "s#stabil: \"Stabile Version\"#stabil: \"Projektversion $NAMEJS\"#" "$TCJS"
# Manifeste (Titel wie stabil, ohne Zusatz)
sed -e "s#\"url\": \".*\"#\"url\": \"$BASIS/$Z/project/index.html\"#" -e "s#\"icon\": \".*\"#\"icon\": \"$BASIS/$Z/icon-freigabe.png\"#" -e "s#\"title\": \"Prüfung & Freigabe.*\"#\"title\": \"Prüfung \& Freigabe\"#" manifest-project-test.json > "$NEU/manifest-project.json"
sed -e "s#\"url\": \".*\"#\"url\": \"$BASIS/$Z/viewer/index.html\"#" -e "s#\"icon\": \".*\"#\"icon\": \"$BASIS/$Z/icon-pruefung.png\"#" -e "s#\"title\": \"Prüfung.*\"#\"title\": \"Prüfung\"#" manifest-viewer-test.json > "$NEU/manifest-viewer.json"
JETZT=$(TZ=Europe/Zurich date +"%d.%m.%Y %H:%M")
VOR=""; [ -f "$Z/freigabe.json" ] && VOR=$(grep -o '"version": "[^"]*"' "$Z/freigabe.json" | grep -o '[0-9.]*[0-9]' || true)
printf '{ "projekt": "%s", "name": "%s", "version": "%s", "quelle": "%s", "gesetzt": "%s", "vorher": "%s" }\n' "$P" "$NAME" "$NR" "$Q" "$JETZT" "$VOR" > "$NEU/freigabe.json"
rm -rf "$Z"; mv "$NEU" "$Z"
echo "Projekt $NAME ($Z) steht auf Version $NR (Quelle: $Q)${VOR:+, vorher $VOR}."
echo "Manifeste: $BASIS/$Z/manifest-project.json  und  $BASIS/$Z/manifest-viewer.json"
