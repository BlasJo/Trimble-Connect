#!/bin/bash
# Stellt den stabilen Kanal auf eine archivierte Version zurück:  tools/zurueck.sh 124
set -e
cd "$(dirname "$0")/.."
[ -d "archiv/v$1" ] || { echo "archiv/v$1 gibt es nicht. Vorhanden: $(ls archiv 2>/dev/null | tr '\n' ' ')"; exit 1; }
rm -rf stabil; cp -r "archiv/v$1" stabil; rm -f stabil/manifest-project.json stabil/manifest-viewer.json
echo "Stabiler Kanal steht wieder auf Version $1 (noch committen und pushen)."
