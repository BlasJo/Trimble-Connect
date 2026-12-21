#!/bin/bash
# Baut das eigenständige Werkzeug Projektuebernahme.html (eine Datei, offline) aus quelle.html:
# eingebettet werden SheetJS (vendor/xlsx.full.min.js), die Modellplan-Logik der Extension (shared/plan.js), die Prüfsummen (hash.js) und der ZIP-Schreiber (zip.js).
# Aufruf: bash tools/migration/build.sh
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
import io
def lies(p):
    s = io.open(p, encoding="utf-8").read()
    # In einem <script> dürfen «</script» und «<!--» nicht vorkommen
    return s.replace("</script", "<\\/script").replace("<!--", "<\\!--")
q = io.open("quelle.html", encoding="utf-8").read()
for marke, datei in [("/*@@XLSX@@*/", "../../vendor/xlsx.full.min.js"), ("/*@@PLAN@@*/", "../../shared/plan.js"), ("/*@@HASH@@*/", "hash.js"), ("/*@@ZIP@@*/", "zip.js")]:
    assert q.count(marke) == 1, marke
    q = q.replace(marke, lies(datei))
q = q.replace("<!-- Quelle des Werkzeugs «Projektübernahme». Nicht direkt öffnen: tools/migration/build.sh baut daraus die eigenständige Datei Projektuebernahme.html\n     (SheetJS aus vendor/, Modellplan-Logik aus shared/plan.js, die Prüfsummen aus hash.js und der ZIP-Schreiber aus zip.js werden eingebettet). -->\n",
              "<!-- Projektübernahme für «Prüfung & Freigabe» – gebaut aus tools/migration/quelle.html (bash tools/migration/build.sh). Nicht von Hand ändern. -->\n")
io.open("Projektuebernahme.html", "w", encoding="utf-8", newline="\n").write(q)
PY
echo "Projektuebernahme.html: $(wc -c < Projektuebernahme.html) Bytes"
