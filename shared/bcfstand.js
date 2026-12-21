/* BCF-Themen des Projekts lesen und den Dokumenten des Modellplans zuordnen (Spalte «BCF», Spalten «Rückmeldung …», Abschnitt «BCF-Themen» im Detailfenster).
   Nur lesend: Die Extension ändert hier nie ein Thema.
   Zuordnung eines Themas zu einem Dokument – der erste Weg, der greift, gilt; festgehalten in z.weg:
     extension – von der Extension erstellt (Protokoll: «Prüfung melden» mit bcf.guid, Kollisionsprüfung mit bcfThemen, Planfenster «bcf»)
     hand      – von Hand zugewiesen (Einstellungen/bcf-zuordnung.json)
     datei     – Datei- oder Versions-ID in einem Feld des Themas, seiner Dateiverweise («files»), Dokumentverweise oder Ansichten
     kopie     – wie «datei», aber die abgegebene Kopie beim Empfänger (über den Abgabe-Nachweis zurück zu unserem Dokument und zur Abgabe)
     bauteile  – IFC-GUIDs der Ansicht gegen die GUID-Listen der Modelle («…/Guids/<Datei>.<Version>.json»)
     name      – Dateiname im Titel oder in der Beschreibung (unsicher: «bitte prüfen»)
     ohne      – nichts davon: «Ablage-Hinweise › BCF ohne Zuordnung»
   Herkunft eines Themas nach seinem Ersteller (creation_author), festgehalten in z.kl – jedes Thema steht in genau einer Spalte:
     intern – Mitglied des internen Teams (Einstellungen: cfg.bcfIntern = { gruppen, personen }) → Spalte «BCF <Gruppe>»
     emp    – Mitglied eines Empfängers (cfg.empfaenger[].gruppen/personen) → Spalte «Rückmeldung <Kürzel>» (z.emp)
     andere – weder noch (z. B. Fachplaner, Bauherr) → Spalte «BCF andere»
   Reihenfolge, wenn jemand in mehreren Gruppen ist: intern vor Empfänger vor andere. Ohne internes Team gilt alles, was nicht von Empfängern stammt, als «intern»
   (Spalte heisst dann «BCF»). Von der Extension erstellte Themen ohne Ersteller gelten als intern. */
"use strict";
const BCFSTAND = {
  WEG: { extension: "von der Extension erstellt", hand: "von Hand zugewiesen", datei: "Datei im Thema", kopie: "Kopie beim Empfänger", bauteile: "Bauteile im Modell", name: "Dateiname im Titel – bitte prüfen", ohne: "ohne Zuordnung" },
  HERKUNFT: { pruefung: "Prüfung", kollision: "Kollision", planfenster: "Planfenster", team: "Team" },
  HAND_DATEI: "bcf-zuordnung.json",
  KL: ["intern", "emp", "andere"],
  topics: new Map(), det: new Map(), zu: new Map(), stand: "leer", fehler: "", schritt: "", ts: 0, hand: {}, ignoriert: {}, kommentare: [], kommentarApi: null, empIdx: new Map(), internIdx: new Set(), internAn: false,
  _gl: null, _gIdx: null, _lauf: null,

  /* ---- Empfänger (Einstellungen › Abgaben › Empfänger) ---- */
  empf(cfg) { return ((cfg && cfg.empfaenger) || []).filter(e => e && e.key); },
  /* Empfänger einer Abgabe: Feld «empfaenger» der Abgabe; ohne Angabe der erste Empfänger; «-» = ausdrücklich keiner */
  empfFuer(cfg, abgKey) {
    const a = ((cfg && cfg.abgaben) || []).find(x => x && x.key === abgKey), l = this.empf(cfg); if (!a) return null;
    if (a.empfaenger === "-") return null; if (a.empfaenger) return l.find(e => e.key === a.empfaenger) || null; return l[0] || null;
  },
  /* Empfänger, die mindestens einer Abgabe zugeordnet sind (je eine Spalte «Rückmeldung …») */
  empfAktiv(cfg) { const l = this.empf(cfg); return l.filter(e => ((cfg && cfg.abgaben) || []).some(a => a && a.key && a.col && (this.empfFuer(cfg, a.key) || {}).key === e.key)); },
  kurz(e) { return String((e && (e.kuerzel || e.name)) || "Empfänger").trim(); },
  /* Internes Team (Einstellungen › Abgaben › Empfänger und Rückmeldungen): Gruppen und Personen */
  intern(cfg) { const b = (cfg && cfg.bcfIntern) || {}; return { gruppen: (b.gruppen || []).filter(Boolean), personen: (b.personen || []).filter(Boolean) }; },
  internAktiv(cfg) { const b = this.intern(cfg); return !!(b.gruppen.length || b.personen.length); },
  /* E-Mail (klein) → Empfänger-Schlüssel, aus den Gruppen und Personen der Empfänger; dazu die E-Mails des internen Teams */
  async empfMitglieder(cfg) {
    const ii = new Set(), b = this.intern(cfg), addI = mail => { mail = String(mail || "").trim().toLowerCase(); if (mail) ii.add(mail); };
    for (const g of b.gruppen) for (const u of await PROC.groupUsers(g)) addI(PROC.emailOf(u));
    for (const u of b.personen) addI(PROC.emailOf(u));
    this.internIdx = ii; this.internAn = !!(b.gruppen.length || b.personen.length);
    const m = new Map(), add = (mail, k) => { mail = String(mail || "").trim().toLowerCase(); if (!mail) return; if (!m.has(mail)) m.set(mail, []); if (!m.get(mail).includes(k)) m.get(mail).push(k); };
    for (const e of this.empf(cfg)) {
      for (const g of e.gruppen || []) for (const u of await PROC.groupUsers(g)) add(PROC.emailOf(u), e.key);
      for (const u of e.personen || []) add(PROC.emailOf(u), e.key);
      for (const x of e.mails || []) add(x, e.key);
    }
    return (this.empIdx = m);
  },
  /* Empfänger einer Person; wer zum internen Team gehört, ist nie Empfänger (intern vor Empfänger) */
  istIntern(mail) { return this.internIdx.has(String(mail || "").trim().toLowerCase()); },
  empfVon(mail) { const k = String(mail || "").trim().toLowerCase(); if (this.internIdx.has(k)) return null; const l = this.empIdx.get(k); return l && l.length ? l[0] : null; },
  /* Herkunft nach dem Ersteller: intern | emp | andere (siehe oben) */
  klasse(author, eigen) {
    if (this.istIntern(author)) return "intern";
    if (this.empfVon(author)) return "emp";
    if (!this.internAn || (eigen && !String(author || "").trim())) return "intern";
    return "andere";
  },

  /* ---- Thema in eine einheitliche Form bringen (Felder defensiv) ---- */
  mail(x) { if (!x) return ""; if (typeof x === "string") return x; return String(x.email || x.mail || x.id || ""); },
  norm(t) {
    const s = x => x === undefined || x === null ? "" : String(x), st = t.topic_status || t.status || t.topicStatus;
    const cr = t.creation_date || t.creationDate || t.created_at || t.createdOn, md = t.modified_date || t.modifiedDate || t.modified_at || t.modifiedOn || cr;
    return { guid: String(t.guid), title: s(t.title).trim() || "(ohne Titel)", status: s(st), erledigt: BCF.erledigt(st), typ: s(t.topic_type || t.topicType), prio: s(t.priority),
      assigned: this.mail(t.assigned_to || t.assignedTo), due: Date.parse(t.due_date || t.dueDate || "") || null, author: this.mail(t.creation_author || t.creationAuthor || t.created_by || t.createdBy),
      created: Date.parse(cr || "") || null, modified: Date.parse(md || "") || null, modAt: s(md), modBy: this.mail(t.modified_author || t.modifiedAuthor), desc: s(t.description), labels: Array.isArray(t.labels) ? t.labels : [], raw: t };
  },
  ueberfaellig(t) { if (!t.due || t.erledigt) return false; const d = new Date(); d.setHours(0, 0, 0, 0); return t.due < d.getTime(); },
  mir(t) { const me = String((TC.user && TC.user.email) || "").toLowerCase(); return !!me && String(t.assigned || "").toLowerCase() === me; },

  /* ---- Hilfen ---- */
  async pool(list, n, fn) { const q = list.slice(); await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) { const x = q.shift(); try { await fn(x); } catch (e) { console.warn("BCF", e); } } })); },
  /* Alle Wörter aus allen Texten eines Objekts (ohne Bilddaten), für die Suche nach Datei- und Versions-IDs */
  woerter(obj, out) {
    out = out || new Set(); const seen = new Set();
    const walk = (x, k) => {
      if (x === null || x === undefined) return;
      if (typeof x === "string") { if (x.length > 4000 || /^(snapshot_data|bitmap_data|data)$/i.test(k || "")) return; out.add(x); for (const w of x.split(/[^A-Za-z0-9_-]+/)) if (w.length >= 2) out.add(w); return; }
      if (typeof x !== "object" || seen.has(x)) return; seen.add(x);
      if (Array.isArray(x)) { for (const y of x.slice(0, 2000)) walk(y, k); return; }
      for (const kk of Object.keys(x)) if (!/^(snapshot|bitmaps?|_selection)$/i.test(kk) || kk === "_selection") walk(x[kk], kk);
    };
    walk(obj, ""); return out;
  },

  /* ---- Laden: alle Themen, dann zuordnen. ctx: { rows, revList, cfg, onStep(text) }. Gleichzeitige Aufrufe warten auf denselben Lauf. ---- */
  laden(ctx) {
    if (this._lauf) return this._lauf;
    const step = t => { this.schritt = t || ""; try { if (ctx.onStep) ctx.onStep(this.schritt); } catch (e) { console.warn(e); } };
    this._lauf = (async () => {
      this.stand = this.ts ? "nach" : "laedt"; this.fehler = ""; step("BCF wird geladen …");
      try {
        const list = await BCF.topicsAll(n => step("BCF wird geladen … " + n));
        const neu = new Map(); for (const raw of list) { const t = this.norm(raw); neu.set(t.guid, t); }
        this.topics = neu;
        for (const [g, d] of this.det) { const t = neu.get(g); if (!t || t.modAt !== d.mod) this.det.delete(g); } /* nur Geändertes neu lesen */
        try { const h = await TC.readJson(this.HAND_DATEI); this.hand = (h && h.themen) || {}; this.ignoriert = (h && h.ignoriert) || {}; } catch (e) { console.warn("Zuordnung von Hand nicht lesbar", e); }
        try { await this.empfMitglieder(ctx.cfg); } catch (e) { console.warn("Empfänger", e); }
        await this.zuordnen(ctx, step);
        try { await this.kommentareLaden(ctx, step); } catch (e) { console.warn("Kommentare", e); }
        this.stand = "ok"; this.ts = Date.now(); step("");
      } catch (e) {
        console.warn("BCF-Themen", e); this.stand = this.ts ? "ok" : "fehler"; this.fehler = String((e && e.message) || e); step("");
      }
    })().finally(() => { this._lauf = null; });
    return this._lauf;
  },

  /* ---- Zuordnung ---- */
  async zuordnen(ctx, step) {
    const rows = (ctx.rows || []).filter(r => r.file), evs = PROC.events, rev = ctx.revList || {};
    const need = evs.filter(e => (e.type === "vote" && e.value !== "ok") || e.type === "clash" || e.type === "bcf" || /^(adone|alink|arest|arel|best)$/.test(e.type));
    await this.pool(need.filter(e => !e.content), 6, e => PROC.content(e));
    const byKey = new Map(); for (const r of rows) for (const k of r.keys || []) if (!byKey.has(k)) byKey.set(k, r.mit || r);
    /* 1: von der Extension erstellt */
    const eigen = new Map();
    for (const e of evs) { const c = e.content || {}, r = byKey.get(e.fileId); if (!r) continue;
      if (e.type === "vote" && c.bcf && c.bcf.guid) eigen.set(String(c.bcf.guid), { row: r, fass: e.versionId, herkunft: "pruefung" });
      if (e.type === "clash") for (const t of c.bcfThemen || []) if (t && t.guid) eigen.set(String(t.guid), { row: r, fass: e.versionId, herkunft: "kollision" });
      if (e.type === "bcf" && c.bcf && c.bcf.guid) eigen.set(String(c.bcf.guid), { row: r, fass: e.versionId, ver: c.tcVersionId || null, herkunft: c.herkunft || "planfenster" }); }
    /* 2: bekannte Datei- und Versions-IDs */
    const idx = new Map(), add = (id, x) => { id = String(id || ""); if (id.length >= 2 && !idx.has(id)) idx.set(id, x); };
    for (const r0 of rows) { const r = r0.mit || r0, f = r0.file;
      add(f.id, { row: r, datei: f.id }); add(f.versionId, { row: r, datei: f.id, ver: f.versionId, cur: r === r0 });
      for (const v of rev[f.id] || []) for (const k of v.keys || []) add(k, { row: r, datei: f.id, ver: v.keys[v.keys.length - 1], rev: r === r0 ? v.n : null }); }
    for (const e of evs) { if (!/^(adone|alink|arest|arel|best)$/.test(e.type)) continue; const c = e.content || {}, r = byKey.get(e.fileId); if (!r) continue;
      if (c.zielFileId) { const x = { row: r, datei: c.zielFileId, kopie: e.stage, fass: e.versionId, ver: null }; add(c.zielFileId, x); add(c.zielVersionId, x); }
      if (c.tcVersionId) add(c.tcVersionId, { row: r, datei: c.tcFileId || (r.file || {}).id, ver: c.tcVersionId, fass: e.versionId }); }
    for (const r0 of rows) for (const k of (r0.keys || []).slice(1)) add(k, { row: r0.mit || r0, datei: k, kopieName: !(r0.sameIds || []).includes(k) && k !== r0.file.id });
    const X = { ctx, rows, eigen, idx, byKey };
    this._gIdx = null; this._X = X;
    const zu = new Map(), list = [...this.topics.values()]; let n = 0;
    await this.pool(list, 4, async t => { zu.set(t.guid, await this.zuThema(t, X)); n++; if (n % 20 === 0) step("BCF wird zugeordnet … " + n + " von " + list.length); });
    this.zu = zu;
  },
  /* Nach einer Zuordnung von Hand oder neuem Protokoll: neu zuordnen, ohne die Themen nochmals zu lesen (Einzelheiten sind gemerkt) */
  async neuZuordnen(ctx) { if (this._lauf) await this._lauf; if (this.stand !== "ok") return; await this.zuordnen(ctx, () => {}); },
  detail(t) { let d = this.det.get(t.guid); if (!d) { d = { mod: t.modAt, fd: false, vp: false, files: [], docs: [], vps: [], guids: [], fehler: "" }; this.det.set(t.guid, d); } return d; },
  async zuThema(t, X) {
    const e = X.eigen.get(t.guid); if (e) return this.fertig(t, Object.assign({ weg: "extension" }, e), X);
    const h = this.hand[t.guid]; if (h && h.key) { const r = X.byKey.get(h.key); if (r) return this.fertig(t, { weg: "hand", row: r, von: h.von, am: h.am }, X); }
    const d = this.detail(t);
    let z = this.idTreffer(this.woerter(t.raw), X); if (z) return this.fertig(t, z, X);
    try {
      if (!d.fd) { d.files = await BCF.topicFiles(t.guid); d.docs = await BCF.topicDocRefs(t.guid); d.fd = true; }
      z = this.idTreffer(this.woerter([d.files, d.docs]), X); if (z) return this.fertig(t, z, X);
      if (!d.vp) { d.vps = await BCF.topicViewpoints(t.guid, 3); d.guids = BCF.guidsOf(d.vps); d.vp = true; }
      z = this.idTreffer(this.woerter(d.vps.map(v => Object.assign({}, v, { snapshot: null }))), X); if (z) return this.fertig(t, z, X);
    } catch (x) { d.fehler = String((x && x.message) || x).slice(0, 200); }
    if (d.guids.length) { z = await this.guidTreffer(d.guids, X); if (z && z.row) return this.fertig(t, z, X); if (z && z.mehrdeutig) return { weg: "ohne", hinweis: "Bauteile in mehreren Modellen: " + z.mehrdeutig.join(", ") }; }
    z = this.nameTreffer(t, X); if (z) return this.fertig(t, z, X);
    return { weg: "ohne", hinweis: d.fehler ? "Einzelheiten nicht lesbar: " + d.fehler : d.guids.length ? PLUR(d.guids.length + " Bauteile, in keinem bekannten Modell") : "" };
  },
  idTreffer(woerter, X) {
    const hits = []; for (const w of woerter) { const x = X.idx.get(w); if (x) hits.push(x); }
    if (!hits.length) return null;
    const cnt = new Map(); for (const h of hits) cnt.set(h.row, (cnt.get(h.row) || 0) + 1);
    const row = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0], mine = hits.filter(h => h.row === row);
    const k = mine.find(h => h.kopie), v = mine.find(h => h.ver || h.fass) || mine[0];
    return { weg: k ? "kopie" : "datei", row, kopie: k ? k.kopie : null, fass: (k && k.fass) || v.fass || null, ver: v.ver || null, rev: v.rev || null, datei: (k || v).datei };
  },
  /* GUID-Listen: je Datei eine Liste (bevorzugt die der aktuellen Version), nur gelesen, wenn ein Thema Bauteile hat und sonst nicht zuzuordnen ist */
  async guidIndex(X) {
    if (this._gIdx) return this._gIdx;
    if (!this._gl) { try { this._gl = await TC.guidLists(); } catch (e) { console.warn("GUID-Listen", e); this._gl = []; } }
    const byFile = new Map(); for (const g of this._gl) { if (!byFile.has(g.fileKey)) byFile.set(g.fileKey, []); byFile.get(g.fileKey).push(g); }
    const safe = x => String(x || "").replace(/[^A-Za-z0-9_-]/g, "_"), idx = new Map(), rowOf = new Map();
    this._gCache = this._gCache || new Map();
    const jobs = [];
    for (const r0 of X.rows) { if (!/\.ifc$/i.test(r0.file.name)) continue; const l = byFile.get(safe(r0.file.id)); if (!l) continue;
      const g = l.find(x => x.versionKey === safe(r0.file.versionId)) || l[l.length - 1]; rowOf.set(g.fileKey, r0.mit || r0); jobs.push(g); }
    await this.pool(jobs, 4, async g => { let s = this._gCache.get(g.itemId); if (!s) { s = (await TC.guidListRead(g.itemId)).guids; this._gCache.set(g.itemId, s); }
      for (const id of s) { const o = idx.get(id); if (!o) idx.set(id, g.fileKey); else if (o !== g.fileKey) idx.set(id, Array.isArray(o) ? o.concat(o.includes(g.fileKey) ? [] : [g.fileKey]) : [o, g.fileKey]); } });
    return (this._gIdx = { idx, rowOf });
  },
  async guidTreffer(guids, X) {
    const G = await this.guidIndex(X); if (!G.idx.size) return null;
    const cnt = new Map(); for (const g of guids) { const o = G.idx.get(g); if (!o) continue; for (const k of [].concat(o)) cnt.set(k, (cnt.get(k) || 0) + 1); }
    if (!cnt.size) return null;
    const l = [...cnt.entries()].sort((a, b) => b[1] - a[1]), best = l[0], gleich = l.filter(x => x[1] === best[1]).map(x => G.rowOf.get(x[0])).filter(Boolean), rows = [...new Set(gleich)];
    if (rows.length > 1) return { mehrdeutig: rows.map(r => r.datei) };
    return rows[0] ? { weg: "bauteile", row: rows[0], anteil: best[1] + " von " + guids.length } : null;
  },
  nameTreffer(t, X) {
    const text = (t.title + "\n" + t.desc).toLowerCase(); let best = null;
    for (const r0 of X.rows) { const r = r0.mit || r0;
      for (const n0 of [r0.file.name, String(r0.datei || "").split(" / ")[0]]) { const n = String(n0 || "").toLowerCase().trim(); if (!n) continue;
        for (const v of [n, n.replace(/\.[a-z0-9]{1,5}$/, "")]) if (v.length >= 6 && text.includes(v) && (!best || v.length > best.len)) best = { row: r, len: v.length, datei: r0.file.id }; } }
    return best ? { weg: "name", row: best.row, datei: best.datei } : null;
  },
  /* Version, Datei und Abgabe ergänzen */
  fertig(t, z, X) {
    const r = z.row, f = r.file || {}, rl = (X.ctx.revList || {})[f.id] || [], cr = t.created || 0;
    let rev = z.rev || null;
    if (!rev && z.fass) rev = (r.fassungen || []).includes(z.fass) ? r.rev : (r.revOf ? r.revOf(z.fass) : null);
    if (!rev && z.ver) { if (z.ver === f.versionId) rev = r.rev; else { const v = rl.find(x => (x.keys || []).includes(z.ver)); if (v) rev = v.n; } }
    if (!rev && cr) { if (cr >= (Date.parse(f.modifiedOn) || 0)) rev = r.rev; else { const v = rl.filter(x => x.date && Date.parse(x.date) <= cr).sort((a, b) => b.n - a.n)[0]; if (v) rev = v.n; } }
    z.key = r.key; z.rev = rev || null; z.cur = !!rev && rev === r.rev;
    if (!z.cur && !rev && z.fass && (r.fassungen || []).includes(z.fass)) z.cur = true;
    z.fileId = z.kopie ? z.datei : f.id; z.versionId = z.kopie ? null : (z.ver || (z.cur ? f.versionId : null));
    if (!z.herkunft) z.herkunft = "team";
    const emp = this.empfVon(t.author); if (emp) z.emp = emp; else delete z.emp;
    z.kl = this.klasse(t.author, z.weg === "extension");
    if (emp) z.abg = this.abgFuer(r, emp, z, cr, X.ctx.cfg);
    return z;
  },
  /* Zu welcher Abgabe gehört eine Rückmeldung? Auf der Kopie: diese Abgabe; sonst die letzte Abgabe an diesen Empfänger vor dem Erstellen */
  abgFuer(row, empKey, z, cr, cfg) {
    if (z && z.kopie) return z.kopie;
    const l = PROC.eventsOf(row).filter(e => e.type === "adone" && (this.empfFuer(cfg, e.stage) || {}).key === empKey && (!cr || e.ts <= cr)).sort((a, b) => a.ts - b.ts);
    return l.length ? l[l.length - 1].stage : null;
  },

  /* ---- Kommentare an den abgegebenen Kopien (Rückmeldungen ohne BCF) ---- */
  okId(id) { return "k" + String(id || "").replace(/[^A-Za-z0-9_-]/g, "_"); },
  async kommentareLaden(ctx, step) {
    const cfg = ctx.cfg, out = []; if (!this.empfAktiv(cfg).length || this.kommentarApi === false) { this.kommentare = []; return; }
    const ziele = new Map();
    for (const e of PROC.events) { if (e.type !== "adone") continue; const c = e.content || {}, emp = this.empfFuer(cfg, e.stage); if (!c.zielFileId || !emp) continue;
      const r = (ctx.rows || []).find(x => x.keys.includes(e.fileId)); if (!r) continue; ziele.set(c.zielFileId, { row: r.mit || r, key: (r.mit || r).key, stage: e.stage, emp: emp.key }); }
    if (!ziele.size) { this.kommentare = []; return; }
    step("Rückmeldungen werden gelesen …");
    let api = this.kommentarApi;
    await this.pool([...ziele.entries()], 4, async ([id, z]) => {
      if (api === false) return;
      let l = null; try { l = await TC.commentsOf(id, "FILE"); } catch (e) { console.warn("Kommentare", e); return; }
      if (l === null) { if (api !== true) api = false; return; } api = true;
      for (const c of l) {
        const by = c.createdBy || c.author || c.creator || c.owner, mail = (by && typeof by === "object" ? by.email || PROC.emailOf(by.id) : PROC.emailOf(by) || (/@/.test(String(by || "")) ? by : "")) || c.createdByEmail || c.authorEmail || "";
        const emp = this.empfVon(mail); if (!emp || emp !== z.emp) continue;
        const kid = String(c.id || c.commentId || ""); if (!kid) continue;
        out.push({ kind: "kommentar", id: kid, okId: this.okId(kid), text: String(c.description || c.text || c.body || c.comment || ""), author: mail, created: Date.parse(c.createdOn || c.created || c.createdAt || c.creationDate || "") || null, key: z.key, datei: z.row.datei, abg: z.stage, emp, fileId: id });
      }
    });
    this.kommentarApi = api; this.kommentare = out;
  },
  kommentarErledigt(k) { return PROC.events.find(e => e.type === "bcfok" && e.fileId === k.key && e.versionId === k.okId) || null; },

  /* ---- Abfragen für die Oberfläche ---- */
  /* Themen eines Dokuments (neuste zuerst); je Zuordnung einmal gerechnet */
  fuer(row) {
    if (!row) return [];
    if (this._byFor !== this.zu) { const m = new Map(); for (const [g, z] of this.zu) { const t = this.topics.get(g); if (!t || !z.key) continue; if (!m.has(z.key)) m.set(z.key, []); m.get(z.key).push({ t, z }); }
      for (const l of m.values()) l.sort((a, b) => (b.t.created || 0) - (a.t.created || 0)); this._by = m; this._byFor = this.zu; }
    return (this._by.get(row.key) || []).slice();
  },
  /* Themen eines Dokuments einer Herkunft (intern | emp | andere) */
  fuerKl(row, kl) { return this.fuer(row).filter(x => (x.z.kl || "intern") === kl); },
  ohne() { const out = []; for (const [g, z] of this.zu) if (!z.key) { const t = this.topics.get(g); if (t) out.push({ t, z }); } return out.sort((a, b) => (b.t.created || 0) - (a.t.created || 0)); },
  /* Rückmeldungen eines Empfängers zu einem Dokument: BCF-Themen und Kommentare an der Kopie */
  rueck(row, empKey) {
    const l = this.fuer(row).filter(x => x.z.emp === empKey).map(x => ({ kind: "bcf", id: x.t.guid, t: x.t, z: x.z, titel: x.t.title, erledigt: x.t.erledigt, created: x.t.created, abg: x.z.abg, emp: empKey, row }));
    for (const k of this.kommentare) if (k.key === row.key && k.emp === empKey) l.push(Object.assign({}, k, { titel: "Kommentar: " + (k.text.length > 80 ? k.text.slice(0, 80) + " …" : k.text), erledigt: !!this.kommentarErledigt(k) }));
    return l.sort((a, b) => (b.created || 0) - (a.created || 0));
  },
  /* Rohdaten für die Diagnose (ohne Bilddaten) */
  roh(t) { const d = this.det.get(t.guid) || {}, strip = o => JSON.parse(JSON.stringify(o || null, (k, v) => /^(snapshot_data|bitmap_data)$/.test(k) || (typeof v === "string" && v.length > 2000) ? "(weggelassen)" : v));
    return { thema: strip(t.raw), dateien: strip(d.files), dokumentverweise: strip(d.docs), ansichten: strip(d.vps), bauteile: (d.guids || []).length }; }
};
