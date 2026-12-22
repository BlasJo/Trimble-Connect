/* Modellplan (Excel) lesen und mit den Dateien im Projekt abgleichen – gemeinsam für Projekt- und Viewer-Extension */
"use strict";
const PLAN = {
  DAY: 864e5, SOON_DAYS: 14,
  norm(h) { return String(h ?? "").split("\n")[0].trim().toLowerCase(); },
  isIfc(f) { return /\.ifc$/i.test(f.name) && !TC.inData(f.path); },
  /* Dokumentart aus der Dateiendung: Modelle (IFC), Pläne (2D), Listen, übrige Dokumente */
  ARTEN: ["Modell", "Plan", "Liste", "Dokument"],
  ext(name) { const m = /\.([a-z0-9]{1,6})$/i.exec(String(name || "")); return m ? m[1].toLowerCase() : ""; },
  base(name) { return String(name || "").replace(/\.[a-z0-9]{1,6}$/i, "").toLowerCase(); },
  /* Eine Zelle kann mehrere Formate derselben Datei nennen: «Name.pdf / .abs» oder «Name.pdf / Name.abs» → [Name.pdf, Name.abs] */
  names(cell) {
    /* Getrennt wird nur nach einer echten Dateiendung (mit Buchstabe): «VF 1.1;1.3.ifc» ist ein einziger Name */
    const raw = String(cell || "").split(/(\s*[\/;|]\s*|\s*\n\s*)/), parts = [], isExt = x => /\.(?=[a-z0-9]{1,6}$)[0-9]*[a-z][a-z0-9]*$/i.test(x.trim());
    for (let i = 0; i < raw.length; i += 2) { if (parts.length && !isExt(parts[parts.length - 1])) parts[parts.length - 1] += raw[i - 1] + raw[i]; else parts.push(raw[i]); }
    for (let i = 0; i < parts.length; i++) parts[i] = parts[i].trim();
    while (parts.length && !parts[parts.length - 1]) parts.pop();
    const first = parts[0] || "", stem = first.replace(/\.[a-z0-9]{1,6}$/i, "");
    const out = []; for (const p of parts) { const n = /^\.[a-z0-9]{1,6}$/i.test(p) ? stem + p : p; if (/\.[a-z0-9]{1,6}$/i.test(n) && !out.some(x => x.toLowerCase() === n.toLowerCase())) out.push(n); }
    return out.length ? out : [first];
  },
  /* Massgebende Datei einer Zeile: IFC, sonst PDF, sonst die erstgenannte */
  mainName(cell) { const l = this.names(cell); return l.find(n => this.ext(n) === "ifc") || l.find(n => this.ext(n) === "pdf") || l[0]; },
  artOf(name) { const e = this.ext(name); return e === "ifc" ? "Modell" : ["pdf", "dwg", "dxf", "dgn", "tif", "tiff", "png", "jpg", "jpeg"].includes(e) ? "Plan" : ["xlsx", "xls", "xlsm", "csv", "docx", "doc"].includes(e) ? "Liste" : "Dokument"; },
  /* Modellplan aus dem Hauptblatt und den weiteren Blättern (z. B. Planliste) zusammenführen */
  load(wb, cfg) {
    const names = [cfg.sheet].concat((cfg.sheets || []).filter(n => n !== cfg.sheet && wb.Sheets[n]));
    const plan = this.parse(wb, names[0], cfg);
    for (const n of names.slice(1)) {
      let q; try { q = this.parse(wb, n, cfg); } catch (e) { continue; }
      for (const d of q.dateCols) if (!plan.dateCols.some(x => x.title === d.title)) plan.dateCols.push(d);
      for (const c of q.cols) if (!plan.cols.includes(c)) plan.cols.push(c);
      for (const it of q.items) { it.n = plan.items.length; plan.items.push(it); }
      plan.unlesbar.n += q.unlesbar.n; for (const b of q.unlesbar.beispiele) if (plan.unlesbar.beispiele.length < 6) plan.unlesbar.beispiele.push(b);
    }
    return plan;
  },
  /* Termin aus einer Zelle lesen: Datum, Excel-Seriennummer (als Zahl oder Text) oder Text «18.12.2026», «18.12.26», «2026-12-18».
     Ergebnis: Zeit (Beginn des Tages, Ortszeit) · null = leer (auch «-», «–», «x») · NaN = nicht als Datum lesbar */
  datum(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date) return isNaN(v) ? NaN : v.getTime();
    const tag = (y, m, d) => { const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d && y >= 1990 && y <= 2100 ? t.getTime() : NaN; };
    const seriell = n => { if (!(n > 20000 && n < 80000)) return NaN; const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5); return tag(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
    if (typeof v === "number") return seriell(v);
    const s = String(v).trim(); let m;
    if (!s || /^[-–—x\/.]+$/i.test(s)) return null;
    if ((m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4}|\d{2})$/.exec(s))) return tag(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s))) return tag(+m[1], +m[2], +m[3]);
    if (/^\d{5}(\.\d+)?$/.test(s)) return seriell(parseFloat(s));
    return NaN;
  },

  parse(wb, sheetName, cfg) {
    const ws = wb.Sheets[sheetName]; if (!ws) throw new Error("Tabellenblatt «" + sheetName + "» fehlt im Modellplan.");
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }), norm = this.norm;
    const hi = rows.findIndex(r => r && r.some(c => norm(c).startsWith("dateiname")));
    if (hi < 0) throw new Error("Im Blatt «" + sheetName + "» wurde keine Spalte «Dateiname …» gefunden.");
    const head = rows[hi].map(norm), col = pred => head.findIndex(pred);
    /* Spalten «Z» und «ING»: in den Einstellungen wählbar, sonst die Spalte mit genau diesem Titel */
    const pick = (want, std) => { const w = String(want || "").replace(/\s+/g, " ").trim().toLowerCase(), i = w ? col(h => h.replace(/\s+/g, " ") === w) : -1; return i >= 0 ? i : col(h => h === std); };
    const c = {
      objekt: col(h => h === "objekt"), fach: col(h => h.startsWith("fachbereich")), modell: col(h => h.startsWith("fachmodell")),
      bauteil: col(h => h === "bauteil"), datei: col(h => h.startsWith("dateiname")), buero: col(h => h === "büro" || h === "buero"),
      z: pick(cfg && cfg.colZ, "z"), ing: pick(cfg && cfg.colIng, "ing")
    };
    const data = rows.slice(hi + 1).filter(r => r && typeof r[c.datei] === "string" && r[c.datei].trim().length > 5 && /\.[a-z0-9]{1,6}$/i.test(r[c.datei].trim()) && (c.objekt < 0 || r[c.objekt]));
    /* Termin-Spalten: mit mindestens einem Datum, Index-Spalten (auch noch ohne Termin) und die in den Einstellungen gewählten Spalten (Abgaben, Termin).
       Termine dürfen als Zahl oder Text stehen (siehe datum); nicht Lesbares wird gezählt und oben gemeldet. */
    const gewaehlt = new Set([cfg && cfg.dueCol].concat((cfg && cfg.dueCols) || [], ((cfg && cfg.abgaben) || []).map(a => a && a.col)).filter(Boolean).map(t => String(t).replace(/\s+/g, " ").trim()));
    const dateCols = head.map((h, i) => ({ i, title: String(rows[hi][i] ?? "").replace(/\s+/g, " ").trim() }))
      .filter(x => x.title && (data.some(r => r[x.i] instanceof Date) || /[Ii]ndex[\s_.-]*[A-Z]{1,2}(?![A-Za-zÄÖÜäöü])/.test(x.title) || gewaehlt.has(x.title) ||
        (/(^|\s)(bis|termin|datum)(\s|$)/i.test(x.title) && data.some(r => { const t = this.datum(r[x.i]); return t != null && !isNaN(t); })))); /* Index-Spalten zählen auch, solange noch kein Termin eingetragen ist */
    const unlesbar = { n: 0, beispiele: [] }, termin = (r, d) => { const t = this.datum(r[d.i]); if (t === null) return null; if (isNaN(t)) { unlesbar.n++; if (unlesbar.beispiele.length < 6) unlesbar.beispiele.push({ blatt: sheetName, spalte: d.title, wert: String(r[d.i]).slice(0, 40), datei: String(r[c.datei] || "").trim() }); return null; } return t; };
    /* Alle Spalten mit Text: daraus lassen sich in den Einstellungen die Prüfenden je Stufe ableiten */
    const cols = head.map((h, i) => ({ i, title: String(rows[hi][i] ?? "").split(/[\r\n]/)[0].replace(/\s+/g, " ").trim() }))
      .filter(x => x.title && x.i !== c.datei && data.some(r => typeof r[x.i] === "string" && r[x.i].trim()));
    return {
      dateCols, cols: cols.map(x => x.title), unlesbar,
      items: data.map((r, n) => ({
        n, blatt: sheetName, art: this.artOf(this.mainName(r[c.datei].trim())), /* massgebend ist die Hauptdatei: «Plan.pdf / .abs» ist ein Plan, kein Dokument */ objekt: c.objekt < 0 ? sheetName : String(r[c.objekt] ?? ""), fach: String(r[c.fach] ?? ""), modell: String(r[c.modell] ?? ""), bauteil: String(r[c.bauteil] ?? ""),
        datei: this.mainName(r[c.datei].trim()), dateiText: r[c.datei].trim(), namen: this.names(r[c.datei].trim()), buero: String(r[c.buero] ?? ""), z: String(r[c.z] ?? ""), ing: String(r[c.ing] ?? ""),
        raw: Object.fromEntries(cols.map(x => [x.title, typeof r[x.i] === "string" || typeof r[x.i] === "number" ? String(r[x.i]) : ""])),
        dates: Object.fromEntries(dateCols.map(d => [d.title, termin(r, d)]))
      }))
    };
  },
  sheets(wb) { return wb.SheetNames.filter(n => { try { this.parse(wb, n); return true; } catch (e) { return false; } }); },
  defaultDue(plan) { return (plan.dateCols.find(d => /geplante modellauslieferung/i.test(d.title)) || plan.dateCols[0] || {}).title || ""; },

  /* Abgleich: je Modell des Plans die massgebende Datei, identische Kopien, andere Fassungen und der Freigabestand */
  match(plan, files, cfg) {
    /* Abgeglichen werden alle Dateitypen, die im Plan vorkommen (IFC immer) */
    const exts = new Set(["ifc"].concat(...plan.items.map(it => (it.namen || [it.datei]).map(n => this.ext(n)))));
    /* Dateien in den Zielordnern der Abgaben sind Kopien beim Empfänger: Sie zählen nicht als Lieferung, Doppelablage oder andere Fassung (ihre Kennungen werden aber weiter gepflegt) */
    const zp = typeof PROC !== "undefined" && PROC.zielPfade ? PROC.zielPfade(cfg) : [], inZ = f => zp.some(p => (f.path || "").startsWith(p)), zielBy = new Map();
    const pool = files.filter(f => exts.has(this.ext(f.name)) && !TC.inData(f.path) && !f.ausser && f.id !== cfg.planFileId), ifc = pool.filter(f => !inZ(f)), byName = new Map(); /* ausser: ausserhalb der gewählten Ordner (Einstellungen › Ordner) */
    for (const f of pool) if (inZ(f)) { const k = f.name.toLowerCase(); zielBy.has(k) ? zielBy.get(k).push(f) : zielBy.set(k, [f]); }
    for (const f of ifc) { const k = f.name.toLowerCase(); byName.has(k) ? byName.get(k).push(f) : byName.set(k, [f]); }
    const planned = new Set(), today = new Date().setHours(0, 0, 0, 0), due = cfg.dueCol;
    const rows = plan.items.map(it => {
      const k = it.datei.toLowerCase(), hits = (byName.get(k) || []).slice().sort((a, b) => String(b.modifiedOn).localeCompare(String(a.modifiedOn)));
      for (const n of it.namen || []) planned.add(n.toLowerCase());
      planned.add(k);
      const t = it.dates[due] ?? null, f = hits[0] || null;
      const same = f ? hits.filter(h => h === f || (f.hash && h.hash === f.hash)) : [], other = hits.filter(h => !same.includes(h));
      const key = PROC.nameKey(it.datei), fassung = f ? (f.hash || f.versionId) : null;
      let status = "offen";
      if (f) status = "geliefert"; else if (t !== null && t < today) status = "ueberfaellig"; else if (t !== null && t - today <= this.SOON_DAYS * this.DAY) status = "bald";
      return Object.assign({}, it, { due: t, file: f, copies: hits.length, identical: Math.max(0, same.length - 1), others: other.length, status,
        key, keys: [key].concat(hits.map(h => h.id), (zielBy.get(k) || []).map(h => h.id)), sameIds: same.map(h => h.id), fassung, fassungen: f ? [...new Set([fassung].concat(same.map(h => h.versionId)))] : [] });
    });
    /* Gleicher Plan in mehreren Formaten: geprüft wird eine Datei (PDF vor allen anderen), die übrigen sind Begleitdateien */
    const byBase = new Map();
    for (const row of rows) if (row.art !== "Modell") { const b = this.base(row.datei); byBase.has(b) ? byBase.get(b).push(row) : byBase.set(b, [row]); }
    const begleitNames = new Set();
    for (const [b, grp] of byBase) {
      const lead = grp.find(r => this.ext(r.datei) === "pdf") || grp[0];
      for (const r of grp) if (r !== lead) r.mit = lead;
      const seen = new Set([lead.datei.toLowerCase()]);
      /* Kopien in den Zielordnern der Abgaben zählen nicht als Begleitdatei: Sonst gälte nach der ersten Abgabe die Kopie beim Empfänger als «unsere» Begleitdatei
         (sie ist die zuletzt geänderte) – und die nächste Abgabe legte sie in einen Ordner «Ziel/Ziel/…», während am richtigen Ort die alte Datei bliebe */
      lead.begleit = files.filter(f => this.base(f.name) === b && this.ext(f.name) !== "ifc" && !TC.inData(f.path) && !f.ausser && !inZ(f)).sort((x, y) => String(y.modifiedOn).localeCompare(String(x.modifiedOn)))
        .filter(f => { const k = f.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); begleitNames.add(k); return true; });
    }
    for (const row of rows) row.proc = PROC.state(cfg, row);
    this.linkProc(rows);
    const byHash = new Map();
    for (const f of ifc) if (f.hash) byHash.has(f.hash) ? byHash.get(f.hash).push(f) : byHash.set(f.hash, [f]);
    return {
      rows,
      extra: ifc.filter(f => !planned.has(f.name.toLowerCase()) && !begleitNames.has(f.name.toLowerCase())),
      dups: [...byName.values()].filter(v => v.length > 1).map(v => v.slice().sort((a, b) => String(b.modifiedOn).localeCompare(String(a.modifiedOn)))),
      sameContent: [...byHash.values()].map(v => v.filter((f, i) => v.findIndex(x => x.name.toLowerCase() === f.name.toLowerCase()) === i)).filter(v => v.length > 1),
      noHash: ifc.length > 0 && ifc.every(f => !f.hash)
    };
  },

  /* Begleitdateien übernehmen den Stand der geprüften Datei */
  linkProc(rows) {
    for (const r of rows) if (r.mit) r.proc = r.file && r.mit.file ? Object.assign({}, r.mit.proc, { mit: true }) : { status: "none", index: -1, stages: [], mit: true };
  },

  /* Alles laden, was der Freigabestand braucht (für das Viewer-Panel) */
  async loadContext(onStep) {
    const step = t => onStep && onStep(t);
    step("Lese Einstellungen…"); const roh = await TC.readJson("config.json"), cfg = roh || { zustand: "einrichtung" }; /* neues Projekt ohne Einstellungen: in der Einrichtung */
    if (typeof PROC !== "undefined" && PROC.setZustand) PROC.setZustand(cfg); /* vor dem Lesen des Protokolls: Probe-Einträge vor dem Start zählen nicht */
    step("Lese Dateien im Projekt…"); const files = await TC.listAllFiles(null, cfg); /* nur die gewählten Ordner (Einstellungen › Ordner) */
    await PROC.loadMembers(); await PROC.load();
    let plan = null, rows = [];
    const pf = cfg.planFileId && files.find(f => f.id === cfg.planFileId);
    if (pf) {
      step("Lese Modellplan…");
      const wb = XLSX.read(await TC.downloadBytes(pf.id), { type: "array", cellDates: true });
      plan = this.load(wb, Object.assign({}, cfg, { sheet: cfg.sheet && wb.Sheets[cfg.sheet] ? cfg.sheet : this.sheets(wb)[0] }));
      PROC.norm(cfg, plan.cols);
      rows = this.match(plan, files, cfg).rows;
    }
    return { files, cfg, plan, rows };
  }
};
