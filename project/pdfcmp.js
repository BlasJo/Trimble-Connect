/* Versionsvergleich für PDF-Pläne und -Listen – gemeinsame Hilfen.
   Das Werkzeug selbst läuft in einem eigenen Fenster (pdf.html / pdfwin.js). */
"use strict";
const PDFCMP = {
  /* Farben wie im Werkzeug «PlanVergleichKorrex»: entfernt orange, neu blau, unverändert hellgrau */
  COL: { alt: [235, 120, 0], neu: [0, 110, 220] }, TOL: 48,
  async lib() {
    if (!window.pdfjsLib) await new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "../vendor/pdf.min.js"; sc.onload = ok; sc.onerror = () => no(new Error("Die PDF-Anzeige konnte nicht geladen werden.")); document.head.appendChild(sc); });
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.js", location.href).href;
  },
  async versions(file) {
    let list = [];
    try { const res = await TC.rest("files/" + encodeURIComponent(file.id) + "/versions"); list = Array.isArray(res) ? res : (res && (res.versions || res.items)) || []; } catch (e) { list = []; }
    list = list.filter(v => v && v.versionId).sort((a, b) => String(b.modifiedOn || "").localeCompare(String(a.modifiedOn || "")) || (parseInt(b.revision, 10) || 0) - (parseInt(a.revision, 10) || 0));
    let cur = list.findIndex(v => v.versionId === file.versionId); if (cur < 0) cur = 0;
    return { cur: list[cur] || null, older: list.slice(cur + 1) };
  },
  label(v, fmt) { return (v.revision ? "Version " + v.revision + " · " : "") + (v.modifiedOn ? fmt(v.modifiedOn) : "Version " + String(v.versionId).slice(0, 8)) + (v.modifiedBy ? " · " + ((v.modifiedBy.firstName || "") + " " + (v.modifiedBy.lastName || "")).trim() : ""); },
  async doc(fileId, versionId) { return pdfjsLib.getDocument({ data: await TC.downloadBytes(fileId, versionId) }).promise; },
  /* Ausschnitt einer Seite zeichnen: x0/y0 in PDF-Punkten, k = Bildpunkte je Punkt. Fehlt die Seite, bleibt das Blatt weiss. */
  async region(doc, n, x0, y0, k, w, h) {
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    if (doc && n <= doc.numPages) { const p = await doc.getPage(n); await p.render({ canvasContext: g, viewport: p.getViewport({ scale: k, offsetX: -x0 * k, offsetY: -y0 * k }) }).promise; }
    return c;
  },
  /* Überlagerung zweier gleich grosser Bilder (a = alt, b = neu); gibt den Anteil veränderter Bildpunkte zurück */
  overlay(a, b) {
    const w = b.width, h = b.height, A = a.getContext("2d").getImageData(0, 0, w, h).data, gb = b.getContext("2d"), img = gb.getImageData(0, 0, w, h), B = img.data;
    const out = document.createElement("canvas"); out.width = w; out.height = h;
    const R = this.COL.alt, N = this.COL.neu, tol = this.TOL; let diff = 0;
    for (let i = 0; i < B.length; i += 4) {
      const go = (A[i] * 77 + A[i + 1] * 150 + A[i + 2] * 29) >> 8, gn = (B[i] * 77 + B[i + 1] * 150 + B[i + 2] * 29) >> 8, d = go - gn;
      if (d > tol) { const s = 0.35 + 0.65 * (255 - gn) / 255; B[i] = 255 - (255 - N[0]) * s; B[i + 1] = 255 - (255 - N[1]) * s; B[i + 2] = 255 - (255 - N[2]) * s; diff++; }
      else if (d < -tol) { const s = 0.35 + 0.65 * (255 - go) / 255; B[i] = 255 - (255 - R[0]) * s; B[i + 1] = 255 - (255 - R[1]) * s; B[i + 2] = 255 - (255 - R[2]) * s; diff++; }
      else { const g = 255 - (255 - gn) * 0.38; B[i] = B[i + 1] = B[i + 2] = g; }
      B[i + 3] = 255;
    }
    out.getContext("2d").putImageData(img, 0, 0);
    return { canvas: out, share: diff / (w * h) };
  },
  /* Eigenes, verschiebbares Fenster öffnen (muss direkt im Klick aufgerufen werden, sonst blockiert der Browser) */
  openWindow(file, as) {
    return TC.openPopout("pdf-" + String(file.id).replace(/[^A-Za-z0-9]/g, ""), "pdf.html", "file=" + encodeURIComponent(file.id) + "&ver=" + encodeURIComponent(file.versionId || "") + "&name=" + encodeURIComponent(file.name) + (as ? "&as=" + encodeURIComponent(as) : ""), "popup,width=1500,height=920");
  }
};
