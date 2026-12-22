/* Reiter «Dokumente» im Panel «Prüfung»: Welche Dokumente nennt das Modell (PropertySet mit Dokumentnamen), und stehen sie im Modellplan?
   Grundlage ist dasselbe Muster wie für die Links beim Abgeben (Einstellungen › Abgaben › Links im Modell). */
const DOCSUI = {
  P: null, list: null, forModel: null,
  init(P) {
    this.P = P; const box = document.getElementById("tab-docs");
    box.addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b) return;
      try {
        if (b.dataset.dsel !== undefined) { const d = this.list[+b.dataset.dsel], n = await P.select(d.els); P.status(n + " Bauteile ausgewählt: " + d.name); }
        if (b.id === "dcBcf") await this.bcf();
        if (b.id === "dcRe") { this.list = null; await this.show(); }
      } catch (err) { P.fail(err); }
    });
  },
  muster() { const L = PROC.linkCfg(this.P.V.ctx.cfg || {}), esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return { L, re: new RegExp("^" + esc(L.name).replace("\\{n\\}", "(\\d+)") + "$") }; },
  /* Dokumentnamen aus dem geladenen Modell lesen */
  scan() {
    const { L, re } = this.muster(), by = new Map(); let mitSet = 0;
    for (const el of MODEL.elements) { const ps = MODEL.psets(el).get(L.pset); if (!ps) continue; mitSet++;
      for (const [k, w] of ps) { const m = re.exec(k); if (!m) continue; const name = String(w && w.v !== undefined ? w.v : w || "").trim(); if (!name) continue;
        const lk = ps.get(L.link.replace("{n}", m[1])), hat = !!(lk && String(lk.v !== undefined ? lk.v : lk || "").trim());
        let d = by.get(name.toLowerCase()); if (!d) by.set(name.toLowerCase(), d = { name, els: [], mitLink: 0 }); d.els.push(el); if (hat) d.mitLink++; } }
    const rows = (this.P.V.ctx.rows || []), find = n => rows.find(r => [r.datei].concat(r.namen || []).some(x => String(x).toLowerCase() === n));
    const list = [...by.values()].map(d => { const r = find(d.name.toLowerCase()), q = r && (r.mit || r), p = q && q.proc;
      const st = !r ? ["x", "nicht im Modellplan"] : !q.file ? ["w", "im Modellplan · nicht geliefert"] : !p || p.status === "none" ? ["o", "im Modellplan · geliefert"] : p.status === "released" ? ["o", "im Modellplan · freigegeben"] : p.status === "rejected" ? ["w", "im Modellplan · zurückgewiesen"] : ["o", "im Modellplan · in Prüfung"];
      return Object.assign(d, { art: st[0], stand: st[1] }); }).sort((a, b) => "xwo".indexOf(a.art) - "xwo".indexOf(b.art) || a.name.localeCompare(b.name, "de"));
    return { list, mitSet, L };
  },
  async show() {
    const P = this.P, V = P.V, out = document.getElementById("dcOut");
    if (!V.model) { out.innerHTML = '<p class="mut small">Zuerst ein Modell wählen (Reiter «Meine Prüfung»).</p>'; return; }
    if (!V.read) { out.innerHTML = '<p class="mut small">Das Modell wird gelesen …</p>'; try { await P.ensureModel(); } catch (e) { out.innerHTML = ""; P.fail(e); return; } }
    if (!this.list || this.forModel !== V.read) { const s = this.scan(); this.list = s.list; this.mitSet = s.mitSet; this.L = s.L; this.forModel = V.read; }
    const l = this.list, x = l.filter(d => d.art === "x"), w = l.filter(d => d.art === "w"), sym = { x: "✕", w: "!", o: "✓" };
    if (!l.length) { out.innerHTML = '<div class="hint small">Im Modell stehen keine Dokumentnamen' + (this.mitSet ? ' (PropertySet «' + this.esc(this.L.pset) + '» ist vorhanden, aber ohne ausgefüllte Namen).' : ': Kein Bauteil hat das PropertySet «' + this.esc(this.L.pset) + '».') + '</div>'; return; }
    out.innerHTML = '<p class="small" style="margin:0 0 6px"><b>' + l.length + (l.length === 1 ? " Dokument" : " Dokumente") + '</b> im Modell genannt' + (x.length ? ' · <span class="dcx">' + x.length + ' nicht im Modellplan</span>' : ' · alle im Modellplan') + (w.length ? ' · ' + w.length + ' noch nicht geliefert oder zurückgewiesen' : '') + '</p>' +
      '<div class="lst">' + l.map((d, i) => '<button class="dcrow ' + d.art + '" data-dsel="' + i + '" title="Bauteile im Viewer auswählen"><span class="dci">' + sym[d.art] + '</span><span class="dcn"><b>' + this.esc(d.name) + '</b><br><span class="small">' + this.esc(d.stand) + (d.mitLink < d.els.length ? ' · Link fehlt bei ' + (d.els.length - d.mitLink) : '') + '</span></span><span class="small mut">' + d.els.length + (d.els.length === 1 ? ' Bauteil' : ' Bauteile') + '</span></button>').join("") + '</div>' +
      '<div class="btns">' + (x.length ? '<button id="dcBcf">BCF-Thema zu den fehlenden Namen …</button>' : '') + '<button id="dcRe" class="sm">Neu lesen</button><span class="small" id="dcMsg" role="status" style="color:var(--ok)"></span></div>' +
      '<p class="small mut">Ein Name muss dem Dateinamen im Modellplan genau entsprechen (mit Endung). Fehlt er dort, kann beim Abgeben kein Link eingetragen werden. Ein fehlender Link ist kein Fehler: Er wird beim Abgeben eingetragen.</p>';
  },
  /* Kurzangabe für «Zu prüfen» in «Meine Prüfung»: { was, stand, fertig, warn }. Liest das Modell nicht selbst – ist es noch nicht gelesen, steht «offen». */
  auftrag() {
    const V = this.P.V, was = "Stehen die im Modell genannten Pläne und Dokumente im Modellplan?";
    if (!V.model || !V.read || typeof MODEL === "undefined" || !MODEL.elements.length) return { was, stand: "offen", fertig: false, warn: false };
    if (!this.list || this.forModel !== V.read) { try { const s = this.scan(); this.list = s.list; this.mitSet = s.mitSet; this.L = s.L; this.forModel = V.read; } catch (e) { return { was, stand: "offen", fertig: false, warn: false }; } }
    const l = this.list, x = l.filter(d => d.art === "x").length;
    if (!l.length) return { was, stand: "erledigt: keine Dokumentnamen im Modell", fertig: true, warn: false };
    return { was, stand: "erledigt: " + l.length + (l.length === 1 ? " Dokument genannt" : " Dokumente genannt") + (x ? ", " + x + " nicht im Modellplan" : ", alle im Modellplan"), fertig: true, warn: x > 0 };
  },
  esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); },
  async bcf() {
    const P = this.P, x = this.list.filter(d => d.art === "x"), els = x.flatMap(d => d.els);
    await P.select(els);
    const t = await P.askBcf({ title: "Dokumentnamen nicht im Modellplan: " + P.V.model.name, description: "Im Modell «" + P.V.model.name + "» stehen im PropertySet «" + this.L.pset + "» Dokumentnamen, die nicht im Modellplan vorkommen. Bitte den Namen im Modell korrigieren oder das Dokument in den Modellplan aufnehmen.\n\n" + x.map(d => "- " + d.name + " (" + d.els.length + (d.els.length === 1 ? " Bauteil)" : " Bauteile)")).join("\n"), assignedTo: P.modellierer(), intro: "Ein Thema für alle Dokumentnamen, die nicht im Modellplan stehen. Angehängt werden die aktuelle Ansicht und die betroffenen Bauteile." }, els.slice(0, 1000).map(e => e.guid));
    if (t) { P.status("BCF-Thema erstellt."); const m = document.getElementById("dcMsg"); if (m) m.textContent = "BCF-Thema erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "."; } // Meldung auch beim Knopf
  },
  /* Vor dem «Prüfung melden»: Dokumentnamen, die nicht im Modellplan stehen, als Punkt für das Fenster «Vor dem Melden».
     Ergebnis: { punkte: [{ text, detail }], ohne: [Text für «Gemeldet ohne …»] } – gefragt wird einmal in viewer/app.js. */
  async vorMeldenPunkte() {
    const leer = { punkte: [], ohne: [] }, V = this.P.V; if (!V.model) return leer;
    if (!V.read) { try { await this.P.ensureModel(); } catch (e) { console.warn("Dokumentnamen: Modell nicht lesbar", e); return leer; } }
    if (!MODEL.elements.length) return leer;
    let l; try { l = this.scan().list; } catch (e) { console.warn("Dokumentnamen", e); return leer; }
    const x = l.filter(d => d.art === "x"); if (!x.length) return leer;
    return { punkte: [{ text: x.length + (x.length === 1 ? " Dokumentname im Modell steht" : " Dokumentnamen im Modell stehen") + " nicht im Modellplan", detail: x.slice(0, 8).map(d => "– " + d.name).join("\n") + (x.length > 8 ? "\n…" : "") + "\nBeim Abgeben kann dafür kein Link eingetragen werden." }],
      ohne: ["bereinigte Dokumentnamen (" + x.length + " nicht im Modellplan)"] };
  }
};
