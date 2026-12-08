/* Versionsvergleich für PDF-Pläne und -Listen: alte und neue Version übereinander.
   neu = grün, entfernt = rot, unverändert = grau. Die Dateien bleiben im Browser. */
"use strict";
const PDFCMP = {
  COL: { neu: [58, 163, 90], alt: [214, 60, 50], gleich: [150, 150, 150] },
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
  label(v, fmt) { return (v.revision ? "Rev. " + v.revision + " · " : "") + (v.modifiedOn ? fmt(v.modifiedOn) : "Version " + String(v.versionId).slice(0, 8)) + (v.modifiedBy ? " · " + ((v.modifiedBy.firstName || "") + " " + (v.modifiedBy.lastName || "")).trim() : ""); },
  async doc(fileId, versionId) { return pdfjsLib.getDocument({ data: await TC.downloadBytes(fileId, versionId) }).promise; },
  /* Seite auf eine Leinwand zeichnen (weisser Grund); fehlt die Seite, bleibt sie weiss */
  async page(doc, n, w, h, scale) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    if (doc && n <= doc.numPages) { const p = await doc.getPage(n); await p.render({ canvasContext: g, viewport: p.getViewport({ scale }) }).promise; }
    return c;
  },
  /* Überlagerung zweier gleich grosser Bilder; gibt den Anteil veränderter Bildpunkte zurück */
  blend(out, a, b) {
    const w = out.width, h = out.height, A = a.getContext("2d").getImageData(0, 0, w, h).data, B = b.getContext("2d").getImageData(0, 0, w, h).data;
    const g = out.getContext("2d"), img = g.createImageData(w, h), O = img.data, C = this.COL; let diff = 0;
    for (let i = 0; i < O.length; i += 4) {
      const da = 1 - (A[i] * .299 + A[i + 1] * .587 + A[i + 2] * .114) / 255, db = 1 - (B[i] * .299 + B[i + 1] * .587 + B[i + 2] * .114) / 255;
      const s = Math.min(da, db), oa = da - s, ob = db - s;
      if (oa > .25 || ob > .25) diff++;
      for (let k = 0; k < 3; k++) O[i + k] = Math.max(0, 255 - s * (255 - C.gleich[k]) - ob * (255 - C.neu[k]) * 1.15 - oa * (255 - C.alt[k]) * 1.15);
      O[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return diff / (w * h);
  },
  /* Fenster öffnen. o: { file, title, fmtTime, people, assignedTo, onCompared(info) } */
  async open(o) {
    const esc = TC.esc, d = document.createElement("dialog"); d.className = "eddlg pdfcmp";
    d.innerHTML = '<div class="pc-top"><b class="pc-t">' + esc(o.title || o.file.name) + '</b>' +
      '<label>Vergleichen mit <select id="pcOld"><option value="">Lade Versionen…</option></select></label>' +
      '<span class="seg" id="pcMode"><button data-m="diff" class="on" title="Beide Versionen übereinander">Überlagert</button><button data-m="neu" title="Nur die aktuelle Version">Nur neu</button><button data-m="alt" title="Nur die ältere Version">Nur alt</button></span>' +
      '<span class="pc-nav"><button class="sm" id="pcPrev" title="Vorherige Seite">‹</button><span id="pcPage">–</span><button class="sm" id="pcNext" title="Nächste Seite">›</button></span>' +
      '<span class="pc-nav"><button class="sm" id="pcOut" title="Verkleinern">−</button><span id="pcZoom">100 %</span><button class="sm" id="pcIn" title="Vergrössern">+</button><button class="sm" id="pcFit">Einpassen</button></span>' +
      '<span class="pc-r"><button class="sm" id="pcBcf">BCF mit Bildausschnitt…</button><button class="sm" id="pcClose">Schliessen</button></span></div>' +
      '<div class="pc-info"><span class="legend small"><span><i style="background:rgb(58,163,90)"></i>neu</span><span><i style="background:rgb(150,150,150)"></i>unverändert</span><span><i style="background:rgb(214,60,50)"></i>entfernt</span></span><span class="small" id="pcMsg">Lade…</span><span class="small" id="pcPages"></span></div>' +
      '<div class="pc-view" id="pcView"><canvas id="pcCanvas"></canvas></div>';
    document.body.appendChild(d); d.showModal();
    const q = id => d.querySelector("#" + id), S = { n: 1, zoom: 1, mode: "diff", neu: null, alt: null, old: null, busy: 0, pages: {}, base: 1 };
    const msg = t => { q("pcMsg").textContent = t; };
    const close = () => { S.closed = true; d.close(); d.remove(); };
    q("pcClose").onclick = close; d.addEventListener("cancel", e => { e.preventDefault(); close(); });
    const count = () => Math.max(S.neu ? S.neu.numPages : 0, S.alt ? S.alt.numPages : 0);
    const draw = async () => {
      const my = ++S.busy; if (!S.neu) return;
      const ref = S.n <= S.neu.numPages ? await S.neu.getPage(S.n) : await S.alt.getPage(S.n), v1 = ref.getViewport({ scale: 1 });
      S.base = Math.max(.1, (q("pcView").clientWidth - 24) / v1.width);
      let scale = S.base * S.zoom; const maxPx = 16e6; if (v1.width * v1.height * scale * scale > maxPx) scale = Math.sqrt(maxPx / (v1.width * v1.height));
      const w = Math.round(v1.width * scale), h = Math.round(v1.height * scale), cv = q("pcCanvas");
      msg("Seite wird gezeichnet…");
      const mode = S.alt ? S.mode : "neu";
      const a = mode !== "neu" ? await this.page(S.alt, S.n, w, h, scale) : null, b = mode !== "alt" ? await this.page(S.neu, S.n, w, h, scale) : null;
      if (my !== S.busy || S.closed) return;
      cv.width = w; cv.height = h;
      if (mode === "diff") { const share = this.blend(cv, a, b); S.pages[S.n] = share > 0.00002; msg(S.pages[S.n] ? "Diese Seite hat Unterschiede (" + (share * 100 < 0.1 ? "< 0,1" : (share * 100).toFixed(1).replace(".", ",")) + " % der Fläche)." : "Auf dieser Seite gibt es keine Unterschiede."); }
      else { cv.getContext("2d").drawImage(mode === "neu" ? b : a, 0, 0); msg(!S.alt ? "Es gibt keine ältere Version – angezeigt wird die aktuelle." : mode === "neu" ? "Aktuelle Version." : "Ältere Version."); }
      q("pcPage").textContent = "Seite " + S.n + " / " + count(); q("pcZoom").textContent = Math.round(S.zoom * 100) + " %";
      q("pcPrev").disabled = S.n <= 1; q("pcNext").disabled = S.n >= count();
      pagesInfo();
    };
    const pagesInfo = () => { const l = Object.keys(S.pages).filter(k => S.pages[k]).map(Number).sort((x, y) => x - y); q("pcPages").innerHTML = S.scanned ? (l.length ? "Seiten mit Unterschieden: " + l.map(n => '<button class="lk" data-go="' + n + '">' + n + '</button>').join(" ") : "Keine Seite hat Unterschiede.") : ""; };
    /* Alle Seiten klein vergleichen, damit man die betroffenen Seiten direkt anspringen kann */
    const scan = async () => {
      S.scanned = false; S.pages = {}; const n = count(), key = S.old; if (!S.alt) return;
      for (let i = 1; i <= Math.min(n, 60); i++) {
        if (S.closed || key !== S.old) return;
        const ref = i <= S.neu.numPages ? await S.neu.getPage(i) : await S.alt.getPage(i), v1 = ref.getViewport({ scale: 1 }), sc = Math.min(1, 700 / v1.width), w = Math.round(v1.width * sc), h = Math.round(v1.height * sc);
        const a = await this.page(S.alt, i, w, h, sc), b = await this.page(S.neu, i, w, h, sc), out = document.createElement("canvas"); out.width = w; out.height = h;
        S.pages[i] = this.blend(out, a, b) > 0.00005;
      }
      S.scanned = true; pagesInfo();
      const l = Object.keys(S.pages).filter(k => S.pages[k]);
      if (o.onCompared) { try { await o.onCompared({ versionId: S.old, seiten: n, mitUnterschied: l.length }); } catch (e) { console.warn(e); } }
    };
    const loadOld = async () => {
      S.old = q("pcOld").value || null; S.alt = null;
      if (S.old) { msg("Ältere Version wird geladen…"); try { S.alt = await this.doc(o.file.id, S.old); } catch (e) { msg("Die ältere Version konnte nicht geladen werden: " + e.message); } }
      q("pcMode").hidden = !S.alt; S.n = Math.min(S.n, count() || 1);
      await draw(); scan().catch(e => console.warn(e));
    };
    q("pcOld").onchange = () => loadOld().catch(e => msg("Fehler: " + e.message));
    q("pcMode").onclick = e => { const b = e.target.closest("button[data-m]"); if (!b) return; S.mode = b.dataset.m; for (const x of q("pcMode").children) x.classList.toggle("on", x === b); draw(); };
    q("pcPrev").onclick = () => { if (S.n > 1) { S.n--; draw(); } }; q("pcNext").onclick = () => { if (S.n < count()) { S.n++; draw(); } };
    q("pcIn").onclick = () => { S.zoom = Math.min(8, S.zoom * 1.4); draw(); }; q("pcOut").onclick = () => { S.zoom = Math.max(.25, S.zoom / 1.4); draw(); }; q("pcFit").onclick = () => { S.zoom = 1; draw(); };
    q("pcPages").onclick = e => { const b = e.target.closest("[data-go]"); if (b) { S.n = +b.dataset.go; draw(); } };
    /* Ziehen mit der Maus verschiebt den Ausschnitt */
    { const v = q("pcView"); let drag = null; v.addEventListener("pointerdown", e => { drag = [e.clientX, e.clientY, v.scrollLeft, v.scrollTop]; v.setPointerCapture(e.pointerId); }); v.addEventListener("pointermove", e => { if (drag && v.hasPointerCapture(e.pointerId)) { v.scrollLeft = drag[2] - (e.clientX - drag[0]); v.scrollTop = drag[3] - (e.clientY - drag[1]); } }); v.addEventListener("pointerup", () => { drag = null; }); }
    /* BCF mit dem sichtbaren Bildausschnitt */
    q("pcBcf").onclick = async () => {
      const v = q("pcView"), cv = q("pcCanvas"), w = Math.min(cv.width, v.clientWidth), h = Math.min(cv.height, v.clientHeight), cut = document.createElement("canvas"), k = Math.min(1, 1600 / w);
      cut.width = Math.round(w * k); cut.height = Math.round(h * k); cut.getContext("2d").drawImage(cv, v.scrollLeft, v.scrollTop, w, h, 0, 0, cut.width, cut.height);
      const snap = cut.toDataURL("image/jpeg", .85), old = S.old && (S.versions.older.find(x => x.versionId === S.old));
      const t = await BCFUI.open({ title: "Planvergleich: " + o.file.name + " (Seite " + S.n + ")", description: "Befund aus dem Versionsvergleich von «" + o.file.name + "», Seite " + S.n + "." + (old ? "\nVerglichen mit: " + this.label(old, o.fmtTime) : "") + "\n\nIm Bild: grün = neu, rot = entfernt, grau = unverändert.\n\nBefund: ", assignedTo: o.assignedTo || "", people: o.people || [],
        intro: "Das Thema bekommt den aktuell sichtbaren Bildausschnitt des Vergleichs angehängt.", view: { bild: true, attach: guid => BCF.addViewpoint(guid, { camera: null, guids: [], snapshot: snap }) } });
      msg(t ? "BCF-Thema erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "." : "Abgebrochen – kein Thema erstellt.");
    };
    try {
      await this.lib(); msg("Aktuelle Version wird geladen…");
      const [neu, vs] = await Promise.all([this.doc(o.file.id, o.file.versionId), this.versions(o.file)]);
      S.neu = neu; S.versions = vs;
      q("pcOld").innerHTML = vs.older.length ? vs.older.map((v, i) => '<option value="' + esc(v.versionId) + '">' + esc(this.label(v, o.fmtTime)) + (i === 0 ? " (vorherige Version)" : "") + '</option>').join("") : '<option value="">Keine ältere Version vorhanden</option>';
      q("pcOld").disabled = !vs.older.length;
      await loadOld();
    } catch (e) { msg("Fehler: " + e.message); }
    return d;
  }
};
