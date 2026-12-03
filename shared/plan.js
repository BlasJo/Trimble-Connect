/* Modellplan (Excel) lesen und mit den Dateien im Projekt abgleichen – gemeinsam für Projekt- und Viewer-Extension */
"use strict";
const PLAN = {
  DAY: 864e5, SOON_DAYS: 14,
  norm(h) { return String(h ?? "").split("\n")[0].trim().toLowerCase(); },
  isIfc(f) { return /\.ifc$/i.test(f.name) && !f.path.startsWith(TC.DATA_FOLDER + "/"); },

  parse(wb, sheetName) {
    const ws = wb.Sheets[sheetName]; if (!ws) throw new Error("Tabellenblatt «" + sheetName + "» fehlt im Modellplan.");
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }), norm = this.norm;
    const hi = rows.findIndex(r => r && r.some(c => norm(c).startsWith("dateiname modell")));
    if (hi < 0) throw new Error("Im Blatt «" + sheetName + "» wurde keine Spalte «Dateiname Modell» gefunden.");
    const head = rows[hi].map(norm), col = pred => head.findIndex(pred);
    const c = {
      objekt: col(h => h === "objekt"), fach: col(h => h.startsWith("fachbereich")), modell: col(h => h.startsWith("fachmodell")),
      bauteil: col(h => h === "bauteil"), datei: col(h => h.startsWith("dateiname modell")), buero: col(h => h === "büro" || h === "buero"),
      z: col(h => h === "z"), ing: col(h => h === "ing")
    };
    const data = rows.slice(hi + 1).filter(r => r && typeof r[c.datei] === "string" && r[c.datei].trim().length > 5 && r[c.objekt]);
    const dateCols = head.map((h, i) => ({ i, title: String(rows[hi][i] ?? "").replace(/\s+/g, " ").trim() }))
      .filter(x => x.title && data.some(r => r[x.i] instanceof Date));
    /* Alle Spalten mit Text: daraus lassen sich in den Einstellungen die Prüfenden je Stufe ableiten */
    const cols = head.map((h, i) => ({ i, title: String(rows[hi][i] ?? "").split(/[\r\n]/)[0].replace(/\s+/g, " ").trim() }))
      .filter(x => x.title && x.i !== c.datei && data.some(r => typeof r[x.i] === "string" && r[x.i].trim()));
    return {
      dateCols, cols: cols.map(x => x.title),
      items: data.map((r, n) => ({
        n, objekt: String(r[c.objekt] ?? ""), fach: String(r[c.fach] ?? ""), modell: String(r[c.modell] ?? ""), bauteil: String(r[c.bauteil] ?? ""),
        datei: r[c.datei].trim(), buero: String(r[c.buero] ?? ""), z: String(r[c.z] ?? ""), ing: String(r[c.ing] ?? ""),
        raw: Object.fromEntries(cols.map(x => [x.title, typeof r[x.i] === "string" || typeof r[x.i] === "number" ? String(r[x.i]) : ""])),
        dates: Object.fromEntries(dateCols.map(d => [d.title, r[d.i] instanceof Date ? r[d.i].getTime() : null]))
      }))
    };
  },
  sheets(wb) { return wb.SheetNames.filter(n => { try { this.parse(wb, n); return true; } catch (e) { return false; } }); },
  defaultDue(plan) { return (plan.dateCols.find(d => /geplante modellauslieferung/i.test(d.title)) || plan.dateCols[0] || {}).title || ""; },

  /* Abgleich: je Modell des Plans die massgebende Datei, identische Kopien, andere Fassungen und der Freigabestand */
  match(plan, files, cfg) {
    const ifc = files.filter(f => this.isIfc(f)), byName = new Map();
    for (const f of ifc) { const k = f.name.toLowerCase(); byName.has(k) ? byName.get(k).push(f) : byName.set(k, [f]); }
    const planned = new Set(), today = new Date().setHours(0, 0, 0, 0), due = cfg.dueCol;
    const rows = plan.items.map(it => {
      const k = it.datei.toLowerCase(), hits = (byName.get(k) || []).slice().sort((a, b) => String(b.modifiedOn).localeCompare(String(a.modifiedOn)));
      planned.add(k);
      const t = it.dates[due] ?? null, f = hits[0] || null;
      const same = f ? hits.filter(h => h === f || (f.hash && h.hash === f.hash)) : [], other = hits.filter(h => !same.includes(h));
      const key = PROC.nameKey(it.datei), fassung = f ? (f.hash || f.versionId) : null;
      let status = "offen";
      if (f) status = "geliefert"; else if (t !== null && t < today) status = "ueberfaellig"; else if (t !== null && t - today <= this.SOON_DAYS * this.DAY) status = "bald";
      return Object.assign({}, it, { due: t, file: f, copies: hits.length, identical: Math.max(0, same.length - 1), others: other.length, status,
        key, keys: [key].concat(hits.map(h => h.id)), sameIds: same.map(h => h.id), fassung, fassungen: f ? [...new Set([fassung].concat(same.map(h => h.versionId)))] : [] });
    });
    for (const row of rows) row.proc = PROC.state(cfg, row);
    const byHash = new Map();
    for (const f of ifc) if (f.hash) byHash.has(f.hash) ? byHash.get(f.hash).push(f) : byHash.set(f.hash, [f]);
    return {
      rows,
      extra: ifc.filter(f => !planned.has(f.name.toLowerCase())),
      dups: [...byName.values()].filter(v => v.length > 1).map(v => v.slice().sort((a, b) => String(b.modifiedOn).localeCompare(String(a.modifiedOn)))),
      sameContent: [...byHash.values()].map(v => v.filter((f, i) => v.findIndex(x => x.name.toLowerCase() === f.name.toLowerCase()) === i)).filter(v => v.length > 1),
      noHash: ifc.length > 0 && ifc.every(f => !f.hash)
    };
  },

  /* Alles laden, was der Freigabestand braucht (für das Viewer-Panel) */
  async loadContext(onStep) {
    const step = t => onStep && onStep(t);
    step("Lese Dateien im Projekt…"); const files = await TC.listAllFiles();
    step("Lese Einstellungen…"); const cfg = await TC.readJson("config.json") || {};
    await PROC.loadMembers(); await PROC.load();
    let plan = null, rows = [];
    const pf = cfg.planFileId && files.find(f => f.id === cfg.planFileId);
    if (pf) {
      step("Lese Modellplan…");
      const wb = XLSX.read(await TC.downloadBytes(pf.id), { type: "array", cellDates: true });
      plan = this.parse(wb, cfg.sheet && wb.Sheets[cfg.sheet] ? cfg.sheet : this.sheets(wb)[0]);
      rows = this.match(plan, files, cfg).rows;
    }
    return { files, cfg, plan, rows };
  }
};
