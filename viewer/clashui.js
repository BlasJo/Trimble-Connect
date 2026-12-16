/* Panel «Prüfung», Reiter «Kollisionen»: Partnermodelle wählen, Lauf, Ergebnisliste, Anzeige im Viewer,
   Beurteilung (Einschätzung / Entscheid mit Vorschlägen), Abschliessen ins Protokoll, BCF je Bauteil, Excel-Bericht.
   Braucht: shared/clash.worker.js, shared/clashrules.js, shared/clash.js, shared/clashstate.js, project/process.js, shared/tc.js.
   viewer/app.js ruft CLASHUI.init({ V, status, bar, fail, … }) – siehe dort am Ende. */
"use strict";
const CLASHUI = {
  P: null,
  C: { sig: "", partner: [], cache: new Map(), res: null, stand: new Map(), mine: new Map(), bcf: new Map(), sel: null, filter: { status: "", regel: "", neu: false }, running: false, abort: null, dirty: false, shown: [], marks: [], note: "", prev: undefined },
  BLAU: { r: 47, g: 111, b: 214, a: 255 }, ROT: { r: 214, g: 60, b: 50, a: 255 }, GRAU: { r: 200, g: 200, b: 200, a: 60 },
  $(id) { return document.getElementById(id); },
  esc(s) { return TC.esc(s); },
  init(p) {
    this.P = p; const t = this.$("tab-clash"); if (!t) return;
    t.addEventListener("click", e => this.onClick(e).catch(x => this.fehler(x)));
    t.addEventListener("change", e => this.onChange(e));
    TC.on(ev => { if (ev === "viewer.onModelStateChanged") setTimeout(() => this.sync(), 400); });
  },
  fehler(x) { if (x && x.name === "AbortError") return; this.P.fail(x); },
  get cfg() { return (this.P.V.ctx && this.P.V.ctx.cfg) || {}; },
  get regelnAlle() { return CLASHSTATE.cfg(this.cfg).regeln; },
  keys() { const V = this.P.V; return V.row ? V.row.keys : [V.key]; },
  fassungen() { const V = this.P.V; return V.row ? V.row.fassungen.concat(V.fassung) : [V.fassung]; },
  fach() { return this.P.V.row ? CLASHSTATE.fachOf(this.P.V.row) : ""; },
  regeln() { return CLASHSTATE.regelnFuer(this.regelnAlle, this.fach()); },
  istPartner(m) { return this.C.shown.some(s => s.fileId === m.id && (!m.versionId || m.versionId === s.versionId) || (m.versionId && m.versionId === s.versionId)); },

  /* Gehört ein Modell im Viewer als Partner zum offenen Lauf? (z. B. von Hand dazugeladen, damit Bauteil B sichtbar wird) */
  zumLauf(m) { const R = this.C.res; return !!(R && m && (R.versionen || []).some(v => !v.eigen && (v.fileId === m.id || (m.versionId && v.versionId === m.versionId)))); },

  /* ---- Abgleich mit dem gewählten Modell: bei einem anderen Modell beginnt alles neu ---- */
  async sync() {
    const V = this.P.V, C = this.C, sig = [V.model && V.model.id, V.key, V.fassung, !!V.ctx, TC.user && TC.user.id].join("|");
    if (sig === C.sig) return false;
    C.sig = sig; C.entwurf = null; C.res = null; C.mine = new Map(); C.bcf = new Map(); C.sel = null; C.dirty = false; C.note = ""; C.prev = undefined; C.partner = []; C.stand = new Map(); C.filter = { status: "", regel: "", neu: false };
    if (V.model && V.ctx && V.key) {
      C.role = CLASHSTATE.rolle(this.cfg, V.row, TC.user.id);
      if (V.row) C.partner = CLASHSTATE.partner(V.ctx.rows, V.row).map(r => { const f = CLASHSTATE.fachOf(r), rn = CLASHSTATE.regelnPaar(this.regelnAlle, this.fach(), f); return { row: r, fach: f, regeln: rn, on: rn.length > 0, stand: "neuste", rel: undefined }; });
      this.render();
      try { C.stand = await CLASHSTATE.stand(this.keys().concat(...C.partner.map(p => p.row.keys))); } catch (e) { console.warn("Kollisionen: Stand nicht lesbar", e); }
      await this.standLaden();
      for (const p of C.partner) this.freigegeben(p).then(() => { if (C.sig === sig) this.renderSetup(); });
      this.entwurfPruefen();
    }
    this.render(); return true;
  },
  show() { this.sync().then(ch => { if (!ch) this.render(); }).catch(x => this.fehler(x)); },
  /* Letzte freigegebene Version eines Partnermodells (E14): aktuelle Version, sonst die neuste frühere mit Freigabe */
  async freigegeben(p) {
    const r = p.row; p.rel = null;
    if (r.proc && r.proc.status === "released") { p.rel = { versionId: r.file.versionId, revision: r.file.revision, fassung: r.fassung, gleich: true }; return; }
    try {
      const res = await TC.rest("files/" + encodeURIComponent(r.file.id) + "/versions"), list = (Array.isArray(res) ? res : (res && (res.versions || res.items)) || []).filter(v => v && v.versionId)
        .sort((a, b) => String(b.modifiedOn || "").localeCompare(String(a.modifiedOn || "")));
      for (const v of list) for (const f of [v.hash, v.md5, v.versionId].filter(Boolean)) if (PROC.state(this.cfg, r, f).status === "released") { p.rel = { versionId: v.versionId, revision: parseInt(v.revision, 10) || null, fassung: f }; return; }
    } catch (e) { /* ohne Versionsliste: nur die neuste Version wählbar */ }
  },

  /* ---- Zeichnen ---- */
  render() { this.renderSetup(); this.renderOut(); },
  renderSetup() {
    const V = this.P.V, C = this.C, esc = this.esc, role = this.$("clRole"), box = this.$("clPartner"), run = this.$("clRun");
    if (!role) return;
    const R = V.ctx ? this.regeln() : [], aktivAlle = this.regelnAlle.filter(r => r.active !== false).length;
    run.disabled = true; this.$("clLast").hidden = true; this.$("clAlt").hidden = true; this.$("clDraft").hidden = true;
    if (!V.model) { role.className = "small mut"; role.textContent = "Kein IFC-Modell eingeblendet."; box.innerHTML = ""; return; }
    if (!V.ctx) { role.className = "small mut"; role.textContent = "Lade Freigabestand…"; box.innerHTML = ""; return; }
    const ro = C.role || { entscheid: true }, P = ro.pflicht;
    role.className = "hint small";
    role.innerHTML = !aktivAlle ? 'Es sind noch keine Kollisionsregeln eingerichtet (Extension «Prüfung &amp; Freigabe» › Einstellungen › Kollisionsprüfung).'
      : ro.entscheid ? (P ? '<b>Du entscheidest.</b> Du prüfst in der Pflicht-Stufe «' + esc(P.name) + '»: Deine Beurteilung ist verbindlich.' : '<b>Deine Beurteilung ist verbindlich.</b> Es ist keine Pflicht-Stufe festgelegt; es gilt jeweils die letzte Beurteilung.')
      : '<b>Du schätzt ein.</b> Deine Beurteilung geht als Vorschlag an die Stufe «' + esc(P.name) + '». Entschieden wird dort.' + (ro.stufe ? '' : ' Du bist bei diesem Modell in keiner Stufe eingetragen.');
    const selbst = R.filter(r => (r.modelle[1].includes(this.fach()) || !r.modelle[1].length) && (r.modelle[2].includes(this.fach()) || !r.modelle[2].length)).length;
    let h = '<div class="clp own"><span class="n"><b>' + esc(this.fach() || "Dieses Modell") + '</b> ' + esc(V.model.name) + '</span><span class="c">' + (V.row ? "" : "nicht im Modellplan · ") + R.length + (R.length === 1 ? " Regel" : " Regeln") + (selbst ? ", davon " + selbst + " auch innerhalb des Modells" : "") + '</span></div>';
    const lab = (rev, t) => (rev ? "V" + VNR(rev) + " · " : "") + (t ? this.P.fmtDate(t) : "");
    for (let i = 0; i < C.partner.length; i++) {
      const p = C.partner[i], r = p.row, ps = CLASHSTATE.pruefstand(r), dis = C.running ? " disabled" : "";
      h += '<div class="clp' + (p.on ? "" : " off") + '"><label class="n"><input type="checkbox" data-pon="' + i + '"' + (p.on ? " checked" : "") + dis + '> <b>× ' + esc(p.fach || "?") + '</b> ' + esc(r.datei) + '</label>' +
        '<span class="c"><span class="pill ' + ps[1] + '">' + esc(ps[0]) + '</span> ' + (p.regeln.length ? p.regeln.length + (p.regeln.length === 1 ? " Regel" : " Regeln") : '<span class="mut">keine Regel für dieses Paar</span>') + '</span>' +
        '<select data-pst="' + i + '" aria-label="Version von ' + esc(r.datei) + '"' + dis + (p.on ? "" : " hidden") + '><option value="neuste"' + (p.stand === "neuste" ? " selected" : "") + '>neuste gelieferte Version (' + esc(lab(r.file.revision, r.file.modifiedOn)) + ')</option>' +
        '<option value="freigegeben"' + (p.stand === "freigegeben" ? " selected" : "") + (p.rel ? "" : " disabled") + '>' + (p.rel === undefined ? "letzte freigegebene Version (wird gesucht…)" : p.rel ? "letzte freigegebene Version (" + (p.rel.gleich ? "ist die neuste" : p.rel.revision ? "V" + VNR(p.rel.revision) : "frühere") + ")" : "keine freigegebene Version vorhanden") + '</option></select></div>';
    }
    if (V.row && !C.partner.length) h += '<div class="small mut" style="padding:4px 0">Im Objekt «' + esc(V.row.objekt) + '» ist kein weiteres Modell geliefert. Geprüft wird nur innerhalb dieses Modells.</div>';
    const fehlt = V.row ? V.ctx.rows.filter(r => r !== V.row && (r.art || "Modell") === "Modell" && r.objekt === V.row.objekt && !r.file) : [];
    if (fehlt.length) h += '<div class="small mut" style="padding:4px 0">Noch nicht geliefert (nicht prüfbar): ' + esc(fehlt.map(r => CLASHSTATE.fachOf(r) || r.datei).join(", ")) + '</div>';
    box.innerHTML = h;
    this.$("clSetupSum").textContent = "· " + C.partner.filter(p => p.on).length + " von " + C.partner.length + " gewählt";
    run.disabled = C.running || !R.length; run.textContent = C.res ? "Erneut prüfen" : "Kollisionsprüfung starten";
    this.$("clStop").hidden = !C.running; this.$("clDone").hidden = !C.res || C.running; this.$("clDone").disabled = !C.dirty; this.$("clMenu").hidden = !C.res || C.running;
    /* Gespeichertes Ergebnis derselben Versionen übernehmen (statt neu zu rechnen) */
    const last = !C.res && !C.running && CLASHSTATE.lastCheck(this.keys(), this.fassungen());
    if (last) { const b = this.$("clLast"); b.hidden = false; b.dataset.ts = last.ts; b.textContent = (this.istZwischenstand(last) ? "Gespeicherten Zwischenstand laden (" : "Gespeichertes Ergebnis laden (") + PROC.shortName(last.user) + ", " + this.P.fmtTime(last.ts) + ")"; }
    /* Veraltet: seit dem gespeicherten Ergebnis liegt ein Partnermodell (oder das Modell selbst) in neuer Version vor */
    const z = this.zustand();
    if (z && z.art === "veraltet" && !C.running && (!C.res || C.res.geladen)) { const a = this.$("clAlt"); a.hidden = false; a.textContent = "Das gespeicherte Ergebnis ist veraltet: " + CLASHSTATE.veraltetText(z) + " – bitte erneut prüfen."; }
    /* Zwischenstand aus dem Browser (noch nicht abgeschlossen) */
    const e = C.entwurf;
    if (e && !C.res && !C.running) { const d = this.$("clDraft"), n = (e.mine || []).length; d.hidden = false;
      d.innerHTML = '<b>Zwischenstand der Kollisionsprüfung vom ' + this.P.fmtTime(e.t) + '</b> (' + [e.res ? e.res.kollisionen.length + (e.res.kollisionen.length === 1 ? " Kollision" : " Kollisionen") : "ohne Lauf", n + (n === 1 ? " Beurteilung" : " Beurteilungen") + " noch nicht abgeschlossen"].join(", ") + '). <button class="lk" id="clDraftGo">Wiederherstellen</button> · <button class="lk" id="clDraftNo">Verwerfen</button>'; }
  },
  /* Zustand der gespeicherten Kollisionsprüfung (nur wenn die geöffnete Version die aktuelle des Modellplans ist) */
  zustand() { const V = this.P.V; return V.row && V.ctx && V.row.fassungen.includes(V.fassung) ? CLASHSTATE.zustand(this.cfg, V.row, V.ctx.rows) : null; },

  /* ---- Zwischenstand im Browser dieses Computers: je Projekt, Modell, Version und Person (wie der Entwurf unter «Meine Prüfung») ----
     Gesichert werden die noch nicht abgeschlossenen Beurteilungen und BCF-Vermerke; der letzte Lauf nur, wenn er klein genug ist. */
  ENTWURF_MAX: 1500000,
  entwurfKey() { const V = this.P.V; return "bs-pf-clash-entwurf|" + TC.project.id + "|" + V.key + "|" + V.fassung + "|" + TC.user.id; },
  entwurfLesen() { try { const d = JSON.parse(localStorage.getItem(this.entwurfKey()) || "null"); return d && d.t && (Array.isArray(d.mine) || d.res) ? d : null; } catch (e) { return null; } },
  entwurfWeg() { this.C.entwurf = null; try { localStorage.removeItem(this.entwurfKey()); } catch (e) { /* ohne Speicher */ } },
  entwurfSichern() {
    const C = this.C, V = this.P.V; if (!V.key || !C.res && !C.mine.size) return false;
    const d = { t: Date.now(), mine: [...C.mine.values()], bcf: [...C.bcf.entries()], res: null };
    try {
      if (C.res && !C.res.geladen) { const r = JSON.stringify(C.res); if (r.length <= this.ENTWURF_MAX) d.res = JSON.parse(r); }
      if (!d.res && !d.mine.length && !d.bcf.length) return false;
      localStorage.setItem(this.entwurfKey(), JSON.stringify(d)); return true;
    } catch (e) { try { d.res = null; if (d.mine.length || d.bcf.length) { localStorage.setItem(this.entwurfKey(), JSON.stringify(d)); return true; } } catch (x) { /* Speicher voll oder gesperrt */ } return false; }
  },
  /* Beim Öffnen: Zwischenstand anbieten – ausser er ist älter als die letzte eigene abgeschlossene Kollisionsprüfung */
  entwurfPruefen() {
    const C = this.C, d = this.entwurfLesen(); C.entwurf = null; if (!d) return;
    const mine = CLASHSTATE.checksOf(this.keys(), this.fassungen()).filter(c => c.user === TC.user.id).pop();
    if (mine && mine.ts >= d.t) return this.entwurfWeg();
    C.entwurf = d;
  },
  entwurfLaden() {
    const C = this.C, d = C.entwurf; if (!d) return;
    C.mine = new Map((d.mine || []).filter(b => b && b.id).map(b => [b.id, b])); C.bcf = new Map(d.bcf || []); C.entwurf = null;
    if (d.res) { C.res = Object.assign(d.res, { entwurf: d.t }); C.dirty = true; C.sel = null; this.$("clSetup").open = false; }
    this.render(); this.P.renderJob();
    this.P.status("Zwischenstand vom " + this.P.fmtTime(d.t) + " wiederhergestellt" + (d.res ? "" : " (ohne Lauf: Bitte die Kollisionsprüfung erneut starten; deine " + C.mine.size + " Beurteilungen bleiben erhalten)") + ". Verbindlich wird er mit «Kollisionsprüfung abschliessen».");
  },
  /* Wirksamer Stand einer Kollision */
  info(k) {
    const C = this.C, me = TC.user.id, s = C.stand.get(k.id) || { entscheid: null, vorschlaege: [] }, m = C.mine.get(k.id) || null, ents = C.role && C.role.entscheid;
    let ent = s.entscheid, frueher = null;
    if (ent && ent.status !== "offen" && CLASHSTATE.anders(k, ent)) { frueher = ent; ent = null; }
    const bind = ents ? (m || ent) : ent, eigene = ents ? null : (m || s.vorschlaege.find(v => v.user === me) || null);
    const vor = s.vorschlaege.filter(v => ents || v.user !== me).concat(ents && !ent ? this.guidVorschlaege(k) : []);
    return { status: bind ? bind.status : "", bind, ent, mine: m, eigene, vor, frueher, auto: frueher ? "wiederda" : k.auto || "", bcf: C.bcf.get(k.id) || (s.bcf || null) };
  },
  /* Vorschlag bei neuer GUID: nur wenn der Revisionsvergleich eine Zuordnung alt → neu geliefert hat. Nie automatisch übernommen. */
  guidVorschlaege(k) {
    const V = this.P.V, gm = V.rev && V.rev.guidMap, C = this.C; if (!gm || !gm.length) return [];
    const out = [], own = V.key;
    for (const seite of ["a", "b"]) {
      if (k[seite].modell !== own) continue;
      for (const z of gm) if (z.neu === k[seite].guid) {
        const a = seite === "a" ? { modell: own, guid: z.alt } : { modell: k.a.modell, guid: k.a.guid }, b = seite === "b" ? { modell: own, guid: z.alt } : { modell: k.b.modell, guid: k.b.guid };
        const s = C.stand.get(CLASH.kennung(k.regel, a, b)); if (!s) continue;
        for (const v of (s.entscheid ? [s.entscheid] : []).concat(s.vorschlaege)) out.push(Object.assign({}, v, { ausGuid: z.alt }));
      }
    }
    return out;
  },
  zahlen() {
    const C = this.C, z = { gesamt: 0, offen: 0, akzeptiert: 0, fehlalarm: 0, unbeurteilt: 0, neu: 0, wiederDa: 0, behoben: 0, eingeschaetzt: 0, mitVorschlag: 0 };
    if (!C.res) return z;
    for (const k of C.res.kollisionen) { const i = this.info(k); z.gesamt++; z[i.status || "unbeurteilt"]++; if (i.auto === "neu") z.neu++; if (i.auto === "wiederda") z.wiederDa++; if (i.eigene) z.eingeschaetzt++; if (!i.status && i.vor.length) z.mitVorschlag++; }
    z.behoben = (C.res.behoben || []).filter(k => k.frisch).length;
    return z;
  },
  mass(k) {
    if (k.typ === "duplikat") return "deckungsgleich";
    const n = (v, d) => v.toLocaleString("de-CH", { maximumFractionDigits: d }), t = k.tiefeMax, v = k.volumenMax;
    return "höchstens " + n(t, t < 10 ? 1 : 0) + " mm" + (Number.isFinite(v) ? " / " + (v < 0.001 ? n(v * 1000, 2) + " Liter" : n(v, v < 1 ? 3 : 1) + " m³") : "");
  },
  pill(i) {
    const S = CLASHSTATE.STATUS;
    if (i.status) return '<span class="pill ' + ({ offen: "p-bad", akzeptiert: "p-ok", fehlalarm: "p-n" })[i.status] + '">' + S[i.status] + '</span>';
    return i.auto === "wiederda" ? '<span class="pill p-bad">wieder da</span>' : i.auto === "neu" ? '<span class="pill p-wait">neu</span>' : '<span class="pill p-wait">zu beurteilen</span>';
  },
  fachVon(key) { const v = this.C.res && this.C.res.versionen.find(x => x.key === key); return v ? (v.fach || v.datei) : "?"; },
  wer(v) { const kurz = PROC.shortName(v.user), ini = (kurz.replace(/^.*\s/, "").slice(0, 2) || "?").toUpperCase(); return { kurz: v.user === TC.user.id ? "du" : kurz, ini }; },
  sichtbar(k, i) {
    const f = this.C.filter;
    if (f.regel && k.regel !== f.regel) return false;
    if (f.neu && !(i.auto === "neu" || i.auto === "wiederda")) return false;
    if (f.status === "zu") return !i.status; if (f.status) return i.status === f.status;
    return true;
  },
  renderOut() {
    const C = this.C, out = this.$("clOut"), esc = this.esc; if (!out) return;
    this.$("clMsg").textContent = C.note || ""; this.$("clMsg").hidden = !C.note;
    if (!C.res) { out.hidden = true; out.innerHTML = ""; return; }
    const R = C.res, z = this.zahlen(), ents = C.role && C.role.entscheid, S = CLASHSTATE.STATUS;
    let h = "";
    for (const t of R.hinweise || []) h += '<div class="warn small">' + esc(t) + '</div>';
    h += '<div class="small mut">' + esc(R.geladen ? "Gespeichertes Ergebnis vom " + this.P.fmtTime(R.zeit) : "Lauf vom " + this.P.fmtTime(R.zeit) + (R.entwurf ? " (wiederhergestellter Zwischenstand)" : "")) + ' · ' + esc(R.versionen.map(v => (v.fach || v.datei) + (v.revision ? " V" + VNR(v.revision) : "") + (v.stand === "freigegeben" ? " (freigegeben)" : "")).join(" × ")) + '</div>';
    const kpi = (f, n, t) => '<button class="kpi' + (C.filter.status === f ? " on" : "") + '" data-kf="' + f + '"><b>' + n + '</b>' + t + '</button>';
    h += '<div class="kpis s" id="clKpi">' + kpi("", z.gesamt, "Kollisionen") + kpi("zu", z.unbeurteilt, "zu beurteilen") + kpi("offen", z.offen, "offen") + kpi("akzeptiert", z.akzeptiert, "akzeptiert") + kpi("fehlalarm", z.fehlalarm, "Fehlalarm") + '</div>';
    const seit = [z.neu ? z.neu + " neu" : "", z.wiederDa ? z.wiederDa + " wieder da" : "", z.behoben ? z.behoben + " behoben" : ""].filter(Boolean).join(", ");
    if (R.mitVorlauf) h += '<div class="small">Seit dem letzten gespeicherten Lauf: ' + (seit || "keine Veränderung") + '.' + (!ents && z.eingeschaetzt ? ' Du hast ' + z.eingeschaetzt + ' eingeschätzt.' : '') + '</div>';
    /* Sammelknopf: alle Kollisionen, deren Vorschläge gleich lauten */
    if (ents) { const ein = this.eindeutige(); if (ein.length) h += '<div class="clsam"><span>' + (ein.length === 1 ? "1 Vorschlag ist eindeutig" : ein.length + " Vorschläge sind eindeutig") + ' <span class="mut">(alle Einschätzungen lauten gleich)</span></span><button class="sm pri" id="clSam">' + (ein.length === 1 ? "Eindeutigen Vorschlag übernehmen …" : "Alle " + ein.length + " eindeutigen Vorschläge übernehmen …") + '</button></div>'; }
    const regeln = [...new Set(R.kollisionen.map(k => k.regel))];
    h += '<div class="filters"><select id="clFS" aria-label="Status"><option value="">alle Status</option><option value="zu">zu beurteilen</option><option value="offen">offen</option><option value="akzeptiert">akzeptiert</option><option value="fehlalarm">Fehlalarm</option></select>' +
      '<select id="clFR" aria-label="Regel"><option value="">alle Regeln</option>' + regeln.map(r => '<option' + (r === C.filter.regel ? " selected" : "") + '>' + esc(r) + '</option>').join("") + '</select>' +
      '<label class="chk small" style="padding:0"><input type="checkbox" id="clFN"' + (C.filter.neu ? " checked" : "") + '> nur neue</label></div>';
    const rang = i => (!i.status ? 0 : i.status === "offen" ? 1 : 2);
    let n = 0;
    for (const r of regeln) {
      const l = R.kollisionen.filter(k => k.regel === r).map(k => [k, this.info(k)]).filter(x => this.sichtbar(x[0], x[1])).sort((a, b) => rang(a[1]) - rang(b[1]) || b[0].tiefeMax - a[0].tiefeMax);
      if (!l.length) continue; n += l.length;
      h += '<div class="clg"><span>' + esc(r) + '</span><span class="c">' + l.length + '</span></div><div class="lst">';
      for (const [k, i] of l.slice(0, 400)) {
        const on = C.sel === k.id, fb = k.a.modell === k.b.modell ? "gleiches Modell" : this.fachVon(k.a.modell) + " × " + this.fachVon(k.b.modell);
        h += '<button class="cli' + (on ? " on" : "") + '" data-k="' + k.id + '"><span class="n"><i class="a"></i>' + esc(k.a.name || "(ohne Name)") + ' <span class="mut">' + esc(k.a.klasse) + '</span> × <i class="b"></i>' + esc(k.b.name || "(ohne Name)") + ' <span class="mut">' + esc(k.b.klasse) + '</span></span>' +
          '<span class="s">' + esc(this.mass(k)) + ' · ' + esc(fb) + '</span><span class="p">' + (k.typ === "duplikat" ? '<span class="pill p-n">Duplikat</span> ' : '<span class="pill p-n">hart</span> ') + this.pill(i) + (i.status && i.auto === "wiederda" ? ' <span class="pill p-bad">wieder da</span>' : '') + (!ents && i.eigene && !i.status ? ' <span class="pill p-n">eingeschätzt</span>' : '') + '</span></button>';
        if (on) h += this.detail(k, i);
      }
      if (l.length > 400) h += '<div class="small mut" style="padding:6px 8px">… ' + (l.length - 400) + ' weitere (Filter benutzen)</div>';
      h += '</div>';
    }
    if (!n) h += '<p class="small mut">' + (R.kollisionen.length ? "Kein Eintrag passt zum Filter." : "Keine Kollision gefunden.") + '</p>';
    const beh = (R.behoben || []).filter(k => k.frisch);
    if (beh.length) h += '<details class="fold"><summary>Behoben seit dem letzten Lauf <span class="mut small">· ' + beh.length + '</span></summary><div class="lst">' + beh.map(k => '<div class="cli ro"><span class="n">' + esc(k.a.name || "?") + ' × ' + esc(k.b.name || "?") + '</span><span class="s">' + esc(k.regel) + '</span><span class="p"><span class="pill p-ok">behoben</span></span></div>').join("") + '</div></details>';
    out.hidden = false; out.innerHTML = h; this.$("clFS").value = C.filter.status;
  },
  vorschlagHtml(v, titel) {
    const esc = this.esc, w = this.wer(v), S = CLASHSTATE.STATUS;
    return '<div class="clv"><span class="av">' + esc(w.ini) + '</span><div><div>' + titel + ' <span class="pill ' + ({ offen: "p-bad", akzeptiert: "p-ok", fehlalarm: "p-n" })[v.status] + '">' + S[v.status] + '</span> · <b>' + esc(w.kurz) + '</b>' + (v.stufe ? ", " + esc(v.stufe) : "") + ', ' + this.P.fmtDate(v.ts) + '</div>' +
      (v.bemerkung ? '<div class="mut">«' + esc(v.bemerkung) + '»</div>' : '') + (v.ausGuid ? '<div class="mut">Beurteilung zum selben Bauteil mit der früheren GUID ' + esc(v.ausGuid) + ' (aus dem Revisionsvergleich).</div>' : '') + '</div></div>';
  },
  detail(k, i) {
    const C = this.C, esc = this.esc, ents = C.role.entscheid, S = CLASHSTATE.STATUS, P = C.role.pflicht;
    const seite = (s, c, t) => '<div class="sd"><i class="' + c + '"></i><div><b>' + t + ': ' + esc(s.name || "(ohne Name)") + '</b> · ' + esc(s.klasse) + '<br><span class="mut">' + esc(this.fachVon(s.modell)) + ' · ' + esc(s.modellName || "") + ' · GUID ' + esc(s.guid) + '</span></div></div>';
    let h = '<div class="cld">' + seite(k.a, "a", "Bauteil A") + seite(k.b, "b", "Bauteil B") +
      '<div class="mut">' + esc(this.mass(k)) + (k.enthalten ? " · ein Bauteil liegt ganz im anderen" : "") + ' · Kollisionspunkt E ' + k.punkt[0].toFixed(2) + ' / N ' + k.punkt[1].toFixed(2) + ' / H ' + k.punkt[2].toFixed(2) + '</div>';
    h += '<div class="hint clload"' + (C.viewLaedt === k.id ? "" : " hidden") + '>Wird geladen …</div>';
    if (C.viewErsetzt && C.viewFor === k.id && C.viewLaedt !== k.id) h += '<div class="hint small">' + esc(C.viewErsetzt) + '</div>';
    if (C.viewNote && C.viewFor === k.id && C.viewLaedt !== k.id) {
      h += '<div class="warn">' + esc(C.viewNote) + (C.viewBox ? ' <b>' + esc(C.viewBox) + '</b>' : '') + '</div>';
      if (C.viewFehlt && C.viewFehlt.ersetzt) h += '<div class="hint clfehlt"><div class="btns" style="margin:0 0 4px"><button class="sm" data-both="' + k.id + '">Geprüfte Version im Viewer laden</button></div>' +
        'Die geprüfte Version von «' + esc(C.viewFehlt.datei) + '» ersetzt dann im Viewer die Version, die jetzt geladen ist. «Farben zurücksetzen» lädt diese wieder.</div>';
      else if (C.viewFehlt) h += '<div class="hint clfehlt"><div class="btns" style="margin:0 0 4px"><button class="sm" data-both="' + k.id + '">Beide Modelle im Viewer öffnen</button></div>' +
        'Geht das nicht, blendest du das zweite Modell selbst ein: In Trimble Connect links die Liste «Modelle» öffnen und bei «' + esc(C.viewFehlt.datei) + '» das Auge anklicken' + (C.viewFehlt.neuste ? '' : ' (geprüft wurde eine ältere Version: Sie lässt sich über die Versionen der Datei wählen)') + '. Danach die Kollision hier nochmals anklicken.</div>';
    }
    const st = new Set(i.vor.map(v => v.status)), gleich = i.vor.length > 0 && st.size === 1;
    if (ents) {
      if (i.frueher) h += this.vorschlagHtml(i.frueher, "Früherer Entscheid:") + '<div class="mut">Die Überschneidung hat sich seither verändert (damals höchstens ' + Math.round(i.frueher.tiefeMax) + ' mm). Bitte neu entscheiden.</div>';
      for (const v of i.vor) h += this.vorschlagHtml(v, "Vorschlag:");
      if (i.bind) { const b = i.bind, ue = b.uebernommen && b.uebernommen.length ? " · Vorschlag von " + b.uebernommen.map(u => PROC.shortName(u)).join(", ") + (b.gesammelt ? " gesammelt" : "") + " übernommen" : "";
        h += '<div class="cle">' + this.pill(i) + ' entschieden von ' + esc(i.mine ? "dir" : PROC.shortName(b.user)) + (i.mine ? " (noch nicht gespeichert)" : ", " + this.P.fmtDate(b.ts)) + esc(ue) + (b.bemerkung ? ' · «' + esc(b.bemerkung) + '»' : '') + '</div>'; }
      if (!i.mine && gleich) h += '<div class="btns"><button class="sm pri" data-ue="' + k.id + '">Vorschlag übernehmen</button><button class="sm" data-and="' + k.id + '">Anders entscheiden ▾</button></div>';
      else if (!i.mine && st.size > 1 && !i.bind) h += '<div class="mut">Verschiedene Vorschläge: kein «Übernehmen», bitte selbst entscheiden.</div>';
    } else {
      if (i.ent) h += '<div class="cle">' + this.pill(i) + ' entschieden von ' + esc(PROC.shortName(i.ent.user)) + ', ' + this.P.fmtDate(i.ent.ts) + (i.ent.uebernommen && i.ent.uebernommen.includes(TC.user.id) ? " · dein Vorschlag wurde übernommen" : "") + (i.ent.bemerkung ? ' · «' + esc(i.ent.bemerkung) + '»' : '') + '</div>';
      if (i.eigene) h += this.vorschlagHtml(Object.assign({ user: TC.user.id, ts: Date.now(), stufe: "" }, i.eigene), "Deine Einschätzung:") + (i.ent ? '' : '<div class="mut">Noch nicht entschieden' + (i.mine ? " · noch nicht gespeichert" : "") + '.</div>');
      for (const v of i.vor) h += this.vorschlagHtml(v, "Einschätzung:");
    }
    const zeig = !(ents && !i.mine && gleich) || C.anders === k.id;
    if (zeig) h += '<div class="btns">' + ["offen", "akzeptiert", "fehlalarm"].map(s => '<button class="sm' + ((ents ? i.status : i.eigene && i.eigene.status) === s ? " cur" : "") + '" data-set="' + s + '|' + k.id + '">' + ({ offen: "Offen", akzeptiert: "Akzeptieren …", fehlalarm: "Fehlalarm …" })[s] + '</button>').join("") + '</div>';
    if (!ents && P) h += '<div class="mut">Deine Wahl geht als Vorschlag an «' + esc(P.name) + '». Entschieden wird dort.</div>';
    h += '<div class="btns"><button class="sm" data-bcf="' + k.id + '" title="Ein BCF-Thema für alle noch nicht erledigten Kollisionen von Bauteil A">BCF-Thema zu Bauteil A …</button>' + (i.bcf ? '<span class="mut">BCF: ' + esc(i.bcf.titel || i.bcf.guid) + '</span>' : '') + '</div>';
    return h + '</div>';
  },
  eindeutige() {
    const out = []; if (!this.C.res) return out;
    for (const k of this.C.res.kollisionen) { const i = this.info(k); if (i.bind || !i.vor.length || i.vor.some(v => v.ausGuid)) continue; if (new Set(i.vor.map(v => v.status)).size === 1) out.push([k, i]); }
    return out;
  },

  /* ---- Bedienung ---- */
  onChange(e) {
    const t = e.target, C = this.C;
    if (t.dataset.pon !== undefined) { C.partner[+t.dataset.pon].on = t.checked; return this.renderSetup(); }
    if (t.dataset.pst !== undefined) { C.partner[+t.dataset.pst].stand = t.value; return; }
    if (t.id === "clFS") { C.filter.status = t.value; return this.renderOut(); }
    if (t.id === "clFR") { C.filter.regel = t.value; return this.renderOut(); }
    if (t.id === "clFN") { C.filter.neu = t.checked; return this.renderOut(); }
  },
  async onClick(e) {
    const t = e.target.closest("button"); if (!t) return; const C = this.C, d = t.dataset;
    if (t.id === "clRun") return this.run();
    if (t.id === "clStop") { if (C.abort) C.abort.abort(); return; }
    if (t.id === "clLast") return this.ladeLetztes(+d.ts);
    if (t.id === "clDraftGo") return this.entwurfLaden();
    if (t.id === "clDraftNo") { this.entwurfWeg(); this.renderSetup(); return this.P.status("Zwischenstand verworfen."); }
    if (t.id === "clDone") return this.finalize(true);
    if (t.id === "clReset") { this.$("clMenu").open = false; return this.zurueck(); }
    if (t.id === "clXls") { this.$("clMenu").open = false; const w = this.workbook(); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([w.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); a.download = w.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return this.P.status("Excel-Bericht «" + w.name + "» heruntergeladen."); }
    if (t.id === "clXlsUp") { this.$("clMenu").open = false; const w = this.workbook(), f = await this.P.subFolder("Berichte"); await TC.uploadText(f.id, w.name, w.bytes); return this.P.status("Excel-Bericht abgelegt: " + TC.DATA_PATH + "/Berichte/" + w.name); }
    if (t.id === "clBcfAll") { this.$("clMenu").open = false; return this.bcfAlle(); }
    if (t.id === "clSam") return this.sammel();
    if (d.kf !== undefined) { C.filter.status = d.kf; return this.renderOut(); }
    if (d.ue) return this.uebernehmen(d.ue);
    if (d.and) { C.anders = C.anders === d.and ? null : d.and; return this.renderOut(); }
    if (d.set) { const [s, id] = d.set.split("|"); return this.beurteile(id, s); }
    if (d.bcf) return this.bcf(d.bcf);
    if (d.both) return this.beide(d.both);
    if (d.k) { const k = C.res.kollisionen.find(x => x.id === d.k); C.sel = C.sel === d.k ? null : d.k; C.anders = null; this.renderOut(); if (C.sel && k) { C.viewLaedt = k.id; this.renderOut(); this.P.status("Wird geladen …"); await this.zeigen(k); this.renderOut(); } const el = this.$("clOut").querySelector(".cli.on"); if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" }); return; }
  },
  kollision(id) { return this.C.res.kollisionen.find(x => x.id === id); },
  setze(k, status, bemerkung, mehr) {
    const C = this.C;
    C.mine.set(k.id, Object.assign({ id: k.id, status, bemerkung: bemerkung || "", art: C.role.entscheid ? "entscheid" : "einschaetzung", zeit: new Date().toISOString(), regel: k.regel,
      a: { modell: k.a.modell, guid: k.a.guid, name: k.a.name, klasse: k.a.klasse }, b: { modell: k.b.modell, guid: k.b.guid, name: k.b.name, klasse: k.b.klasse }, tiefeMax: k.tiefeMax, volumenMax: k.volumenMax }, mehr || {}));
    C.dirty = true; C.anders = null; this.entwurfSichern();
  },
  /* Bemerkung erfragen (Pflicht bei «akzeptiert» und «Fehlalarm») */
  frage(titel, text, vor, pflicht) {
    return new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg";
      d.innerHTML = '<h2 style="margin-top:0">' + this.esc(titel) + '</h2><p class="small">' + this.esc(text) + '</p><label class="f">Bemerkung' + (pflicht ? " (Pflicht)" : " (freiwillig)") + '<textarea id="cfT" rows="3"></textarea></label><div class="btns"><button class="pri" id="cfOk">Übernehmen</button><button id="cfNo">Abbrechen</button><span class="mut small" id="cfM"></span></div>';
      document.body.appendChild(d); d.querySelector("#cfT").value = vor || "";
      const done = v => { d.close(); d.remove(); res(v); };
      d.querySelector("#cfOk").onclick = () => { const v = d.querySelector("#cfT").value.trim(); if (pflicht && !v) { PFLICHT(d.querySelector("#cfM"), "Bitte eine Bemerkung eintragen.", d.querySelector("#cfT")); return; } done(v); };
      d.querySelector("#cfNo").onclick = () => done(null);
      d.addEventListener("cancel", ev => { ev.preventDefault(); done(null); });
      d.showModal(); d.querySelector("#cfT").focus();
    });
  },
  async beurteile(id, status) {
    const k = this.kollision(id), i = this.info(k), ents = this.C.role.entscheid, name = (k.a.name || "?") + " × " + (k.b.name || "?");
    /* Begründung vorschlagen nur, wenn sie zum gewählten Urteil gehört: die eigene, sonst die eines gleich lautenden Vorschlags. Weicht das Urteil ab, bleibt das Feld leer. */
    const vor = (i.mine && i.mine.status === status && i.mine.bemerkung) || (i.vor.find(v => v.status === status && v.bemerkung) || {}).bemerkung || "";
    const txt = { offen: "Echte Kollision, die behoben werden muss.", akzeptiert: "Echte Kollision, die bewusst belassen wird. Bitte begründen.", fehlalarm: "Keine wirkliche Kollision (z. B. Modellierungsdetail). Bitte begründen." }[status];
    const b = await this.frage((ents ? "Entscheid: " : "Einschätzung: ") + CLASHSTATE.STATUS[status] + " · " + name, txt, vor, status !== "offen");
    if (b === null) return;
    this.setze(k, status, b, i.vor.length && ents ? { geaendert: i.vor.some(v => v.status !== status), vorschlagVon: [...new Set(i.vor.map(v => v.user))] } : null);
    this.render(); this.P.renderJob();
  },
  uebernehmen(id) {
    const k = this.kollision(id), i = this.info(k), v = i.vor[0]; if (!v) return;
    this.setze(k, v.status, v.bemerkung || "", { uebernommen: [...new Set(i.vor.map(x => x.user))] });
    this.render(); this.P.renderJob(); this.P.status("Vorschlag übernommen: " + CLASHSTATE.STATUS[v.status] + ". Verbindlich wird es mit «Kollisionsprüfung abschliessen».");
  },
  /* Sammelknopf: Liste zur Bestätigung, danach je Kollision ein eigener Entscheid mit dem Vermerk «gesammelt übernommen» */
  async sammel() {
    const l = this.eindeutige(), esc = this.esc; if (!l.length) return;
    const ok = await new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg";
      d.innerHTML = '<h2 style="margin-top:0">' + l.length + (l.length === 1 ? " eindeutigen Vorschlag" : " eindeutige Vorschläge") + ' übernehmen?</h2><p class="small">Bei diesen Kollisionen lauten alle Einschätzungen gleich. Mit der Bestätigung wird jede einzeln so entschieden; im Protokoll steht der Vermerk «gesammelt übernommen». Widersprüchliche Vorschläge bleiben einzeln.</p>' +
        '<div class="tblwrap" style="max-height:46vh;min-height:0"><table class="plain"><tr><th>Kollision</th><th>Vorschlag</th><th>von</th></tr>' + l.map(([k, i]) => '<tr><td>' + esc((k.a.name || "?") + " × " + (k.b.name || "?")) + '<br><span class="mut small">' + esc(k.regel) + '</span></td><td>' + this.pill({ status: i.vor[0].status }) + (i.vor[0].bemerkung ? '<br><span class="mut small">«' + esc(i.vor[0].bemerkung) + '»</span>' : '') + '</td><td class="small">' + esc(i.vor.map(v => PROC.shortName(v.user) + (v.stufe ? " (" + v.stufe + ")" : "")).join(", ")) + '</td></tr>').join("") + '</table></div>' +
        '<div class="btns"><button class="pri" id="smOk">Alle ' + l.length + ' übernehmen</button><button id="smNo">Abbrechen</button></div>';
      document.body.appendChild(d);
      const done = v => { d.close(); d.remove(); res(v); };
      d.querySelector("#smOk").onclick = () => done(true); d.querySelector("#smNo").onclick = () => done(false);
      d.addEventListener("cancel", ev => { ev.preventDefault(); done(false); });
      d.showModal();
    });
    if (!ok) return;
    for (const [k, i] of l) this.setze(k, i.vor[0].status, i.vor[0].bemerkung || "", { uebernommen: [...new Set(i.vor.map(x => x.user))], gesammelt: true });
    this.render(); this.P.renderJob(); this.P.status(l.length + " Vorschläge gesammelt übernommen. Verbindlich wird es mit «Kollisionsprüfung abschliessen».");
  },

  /* ---- Lauf ---- */
  async bytes(fileId, versionId, cands) {
    let err = null;
    for (const [f, v] of cands || [[fileId, versionId]]) { try { return await TC.downloadBytes(f, v || undefined); } catch (e) { err = e; } }
    throw err || new Error("Die Datei wurde nicht gefunden.");
  },
  async modell(o, ursprung, fort) {
    const C = this.C, ck = o.key + "|" + o.versionId + "|" + (ursprung ? ursprung.join(",") : "");
    if (C.cache.has(ck)) return C.cache.get(ck);
    fort(0, o.name + " wird heruntergeladen…");
    const b = await this.bytes(o.fileId, o.versionId, o.cands);
    const m = await CLASH.ausIfc(b, { id: o.key, kennung: o.key, name: o.name, fach: o.fach, ursprung: ursprung || undefined, signal: C.abort.signal, onProgress: (p, t) => fort(p, o.name + ": " + t) });
    if (C.cache.size > 6) C.cache.clear();
    C.cache.set(ck, m); if (!ursprung) C.cache.set(o.key + "|" + o.versionId + "|" + m.ursprung.join(","), m);
    return m;
  },
  async vorlauf() {
    const C = this.C; if (C.prev !== undefined) return C.prev;
    C.prev = null;
    const last = CLASHSTATE.lastCheck(this.keys());
    if (last) { try { const c = await PROC.content(last.event); if (c.ergebnisId) C.prev = JSON.parse(new TextDecoder().decode(await TC.downloadBytes(c.ergebnisId))); } catch (e) { console.warn("Kollisionen: letzter Lauf nicht lesbar", e); } }
    return C.prev;
  },
  async run() {
    await this.sync();
    const C = this.C, V = this.P.V, P = this.P, regeln = this.regeln(); if (!V.model || !regeln.length || C.running) return;
    if (C.dirty && !await P.askOk("Erneut prüfen?", "Deine noch nicht gespeicherten Beurteilungen bleiben erhalten, soweit die Kollisionen wieder gefunden werden.", "Erneut prüfen")) return;
    C.running = true; C.abort = new AbortController(); C.note = ""; P.clearErr(); this.renderSetup();
    const wahl = C.partner.filter(p => p.on), n = wahl.length + 1, t0 = performance.now();
    try {
      const fort = i => (p, t) => { P.bar(0.6 * (i + p) / n); P.status(t); };
      const own = await this.modell({ key: V.key, name: V.model.name, fach: this.fach(), versionId: V.versionId, cands: V.cand }, null, fort(0));
      const versionen = [{ key: V.key, datei: V.model.name, fach: this.fach(), fileId: V.fileId, versionId: V.versionId, fassung: V.fassung, revision: (V.row && V.row.file && V.row.file.versionId === V.versionId && V.row.file.revision) || null, stand: "geöffnet", eigen: true }];
      const modelle = [own];
      for (let i = 0; i < wahl.length; i++) {
        const p = wahl[i], r = p.row, rel = p.stand === "freigegeben" && p.rel, vid = rel ? rel.versionId : r.file.versionId;
        modelle.push(await this.modell({ key: r.key, name: r.datei, fach: p.fach, fileId: r.file.id, versionId: vid }, own.ursprung, fort(i + 1)));
        versionen.push({ key: r.key, datei: r.datei, fach: p.fach, fileId: r.file.id, versionId: vid, fassung: rel ? rel.fassung : r.fassung, revision: rel ? rel.revision : r.file.revision, stand: rel ? "freigegeben" : "neuste", pruefstand: CLASHSTATE.pruefstand(r)[0] });
      }
      const erg = await CLASH.run(modelle, regeln, { signal: C.abort.signal, onProgress: o => { P.bar(0.6 + 0.4 * o.anteil); P.status(o.text); } });
      /* nur Kollisionen, an denen das geöffnete Modell beteiligt ist */
      const koll = erg.kollisionen.filter(k => k.a.modell === V.key || k.b.modell === V.key);
      const prev = await this.vorlauf(), namen = new Set(regeln.map(r => r.name)), dabei = new Set(versionen.map(v => v.key));
      const ab = CLASHSTATE.abgleich(prev, koll, k => namen.has(k.regel) && dabei.has(k.a.modell) && dabei.has(k.b.modell), id => { const s = C.stand.get(id); return C.mine.has(id) || !!(s && (s.entscheid || s.vorschlaege.length)); });
      const hinweise = (erg.statistik.hinweise || []).filter(h => !/hat keine Einschlussbedingung/.test(h));
      if (wahl.length && !erg.statistik.regeln.some(r => r.kandidaten > 0) && !koll.length) hinweise.push("Kein einziges Bauteilpaar liegt nahe beieinander. Bitte prüfen, ob die Modelle am gleichen Ort liegen.");
      for (const id of [...C.mine.keys()]) if (!koll.some(k => k.id === id)) C.mine.delete(id);
      C.res = { kollisionen: koll, statistik: erg.statistik, versionen, regeln: this.regelnAlle.filter(r => namen.has(r.name)), behoben: ab.behoben, ruhend: ab.ruhend, hinweise, zeit: new Date().toISOString(), mitVorlauf: !!prev };
      C.dirty = true; C.sel = null; C.entwurf = null; this.$("clSetup").open = false; this.entwurfSichern();
      const z = this.zahlen();
      P.status("Kollisionsprüfung: " + koll.length + (koll.length === 1 ? " Kollision" : " Kollisionen") + " in " + ((performance.now() - t0) / 1000).toFixed(1) + " s · " + erg.statistik.geprueft + " Bauteilpaare geprüft" + (z.behoben ? " · " + z.behoben + " behoben" : "") + ".");
    } catch (e) {
      if (e && e.name === "AbortError") { C.note = "Die Kollisionsprüfung wurde abgebrochen."; P.status("Abgebrochen."); } else P.fail(e);
    } finally { C.running = false; C.abort = null; P.bar(null); this.render(); P.renderJob(); }
  },
  /* Gespeichertes Ergebnis derselben Modellversion laden: nichts wird neu gerechnet, nur noch beurteilt */
  async ladeLetztes(ts) {
    const C = this.C, ev = CLASHSTATE.checksOf(this.keys(), this.fassungen()).find(c => c.ts === ts); if (!ev) return;
    this.P.status("Lade gespeichertes Ergebnis…");
    const c = await PROC.content(ev.event); if (!c.ergebnisId) throw new Error("Zu dieser Kollisionsprüfung ist keine Ergebnisdatei abgelegt.");
    const d = JSON.parse(new TextDecoder().decode(await TC.downloadBytes(c.ergebnisId)));
    const alt = (d.versionen || []).filter(v => !v.eigen).filter(v => { const p = C.partner.find(x => x.row.key === v.key); return p && p.row.file.versionId !== v.versionId; });
    C.prev = d;
    C.res = { kollisionen: d.kollisionen || [], statistik: d.statistik || {}, versionen: d.versionen || [], regeln: d.regeln || [], behoben: (d.behoben || []).map(k => Object.assign({}, k, { frisch: false })), ruhend: d.ruhend || [], zeit: d.zeit, geladen: true, mitVorlauf: false,
      hinweise: alt.length ? ["Veraltet: " + alt.map(v => { const p = C.partner.find(x => x.row.key === v.key), n = CLASHSTATE.revNr(p.row); return (v.fach || v.datei) + " liegt in " + (n ? "Version " + VNR(n) : "einer neuen Version") + " vor, geprüft wurde gegen " + (v.revision ? "Version " + VNR(v.revision) : "eine frühere Version"); }).join("; ") + " – bitte erneut prüfen."] : [] };
    C.sel = null; C.dirty = false; this.$("clSetup").open = false; this.render(); this.P.renderJob();
    this.P.status("Gespeichertes Ergebnis geladen: " + C.res.kollisionen.length + " Kollisionen. Du kannst sie beurteilen, ohne neu zu rechnen.");
  },

  /* ---- Anzeige im Viewer: A blau, B rot, Rest grau und halbtransparent, Kamera auf die Stelle, Punkt markiert ---- */
  async rt(modelId, guids) {
    const v = TC.api.viewer;
    for (const f of [g => g, g => this.P.toUuid(g) || g]) { try { const ids = ((await v.convertToObjectRuntimeIds(modelId, guids.map(f))) || []).filter(x => x !== undefined && x !== null); if (ids.length) return ids; } catch (e) { /* nächste Schreibweise */ } }
    return [];
  },
  /* Ist das die Datei des geöffneten Modells? Von ihr wird NIE eine andere Version geladen: Der Viewer zeigt von einer Datei nur eine Version,
     toggleModelVersion würde das geöffnete Modell ersetzen (Testbericht Runde 2, F56). */
  eigeneDatei(fileId) { const V = this.P.V; return !!fileId && !!V.model && (fileId === V.model.id || fileId === V.fileId || (V.cand || []).some(c => c[0] === fileId)); },
  /* Ein weiteres Modell (eine bestimmte Version) in den Viewer laden und warten, bis der Viewer es meldet.
     Nur für Partnermodelle (andere Datei als das geöffnete Modell). Ist von der Datei schon eine andere Version geladen, ersetzt der Viewer sie.
     o = { fileId, versionId, name, neuste }. Ergebnis: { m: Modell im Viewer } oder { grund: Text }.
     Workspace-API: toggleModelVersion({ id, versionId }, laden, einpassen) und toggleModel(id, laden, einpassen).
     «id» ist die Datei-ID; «modelId» wird zusätzlich mitgegeben, weil frühere Fassungen dieser Extension es so nannten. */
  async ladeModell(o, warten) {
    const v = TC.api.viewer;
    const such = async () => { try { const l = (await v.getModels("loaded")) || []; return l.find(m => m.versionId && m.versionId === o.versionId) || l.find(m => m.id === o.fileId && !m.versionId) || (o.neuste ? l.find(m => m.id === o.fileId && m.isLatestVersion === true) : null) || null; } catch (e) { return null; } };
    let m = await such(); if (m) return { m };
    if (this.eigeneDatei(o.fileId)) return { grund: "es ist eine andere Version des geöffneten Modells; der Viewer zeigt von einer Datei nur eine Version" };
    if (this.P.eigen) this.P.eigen(); // dem Panel sagen, dass gleich ein eigener Ladebefehl folgt (Sicherung in viewer/app.js)
    const warte = async n => { for (let t = 0; t < n && !m; t++) { await new Promise(r => setTimeout(r, 500)); m = await such(); } return m; };
    let fehler = "", versucht = false;
    /* Die neuste Version zuerst ohne Versionsangabe laden: toggleModel ist im echten Viewer bestätigt (Testbericht Runde 2, N19); toggleModelVersion nur für ältere Versionen oder als Ersatz */
    let schonDa = false; try { schonDa = ((await v.getModels("loaded")) || []).some(x => x.id === o.fileId); } catch (e) { /* egal */ } // eine andere Version ist geladen: toggleModel änderte nichts
    const perDatei = async n => { if (m || schonDa || !o.neuste || typeof v.toggleModel !== "function") return; try { await v.toggleModel(o.fileId, true, false); versucht = true; fehler = ""; await warte(n); } catch (x) { fehler = fehler || (x && x.message) || String(x); } };
    await perDatei(warten || 12);
    if (!m && typeof v.toggleModelVersion === "function" && o.versionId) { try { await v.toggleModelVersion({ id: o.fileId, modelId: o.fileId, versionId: o.versionId }, true, false); versucht = true; fehler = ""; await warte(warten ? Math.ceil(warten / 2) : 8); } catch (x) { fehler = fehler || (x && x.message) || String(x); } }
    if (m) return { m };
    return { grund: fehler || (versucht ? "der Viewer hat es nicht als Modell gemeldet" : "der Viewer kann kein weiteres Modell einblenden") };
  },
  /* Viewer-Modell zu einer Seite der Kollision; Partnermodell (andere Datei) bei Bedarf einblenden.
     Schlägt das Einblenden fehl, wird es für diese Version nicht bei jedem Klick neu versucht (sonst wartet man jedes Mal) – nur über den Knopf «Beide Modelle im Viewer öffnen». */
  async viewerModell(s, erneut) {
    const V = this.P.V, v = TC.api.viewer, C = this.C;
    if (s.modell === V.key) return { id: V.model.id };
    const seite = s === this.kollision(C.viewFor).a ? "A" : "B";
    const ver = C.res.versionen.find(x => x.key === s.modell); if (!ver) return { note: "Bauteil " + seite + " liegt in einem Modell, das nicht zu diesem Lauf gehört." };
    const nicht = grund => ({ fehlt: ver, note: "Bauteil " + seite + " liegt im Modell «" + ver.datei + "» und ist im Viewer nicht geladen" + (grund ? " (" + grund + ")" : "") + "." });
    const o = { fileId: ver.fileId, versionId: ver.versionId, name: ver.datei, neuste: ver.stand === "neuste" }, kennung = ver.fileId + "|" + ver.versionId;
    let m = null, andere = null; try { const l = (await v.getModels("loaded")) || []; m = l.find(x => x.versionId && x.versionId === ver.versionId) || l.find(x => x.id === ver.fileId && !x.versionId) || (o.neuste ? l.find(x => x.id === ver.fileId && x.isLatestVersion === true) : null) || null;
      if (!m) andere = l.find(x => x.id === ver.fileId && x.versionId && x.versionId !== ver.versionId) || null; } catch (e) { m = null; }
    if (!m) {
      /* Der Viewer zeigt von einer Datei nur eine Version. Geprüft wurde eine andere Version, als geladen ist:
         nie beim geöffneten Modell laden, und eine von Hand geladene Version nur auf ausdrücklichen Wunsch (Knopf) ersetzen. */
      if (this.eigeneDatei(ver.fileId)) return { note: "Bauteil " + seite + " liegt in einer anderen Version des geöffneten Modells «" + ver.datei + "». Der Viewer zeigt von einer Datei nur eine Version." };
      if (andere && !erneut) return { fehlt: Object.assign({}, ver, { ersetzt: true }), note: "Bauteil " + seite + " liegt im Modell «" + ver.datei + "». Im Viewer ist davon eine andere Version geladen, als geprüft wurde" + (ver.revision ? " (geprüft: Version " + VNR(ver.revision) + ")" : "") + ". Der Viewer zeigt von einer Datei nur eine Version." };
      if (!this.$("clShow").checked && !erneut) return nicht("Einblenden ist ausgeschaltet");
      C.nichtLadbar = C.nichtLadbar || new Map();
      if (C.nichtLadbar.has(kennung) && !erneut) return nicht(C.nichtLadbar.get(kennung));
      this.P.status("«" + ver.datei + "» wird in den Viewer geladen …");
      const e = { fileId: ver.fileId, versionId: ver.versionId, vorher: andere ? andere.versionId : null }; C.shown.push(e);
      const r = await this.ladeModell(o);
      if (!r.m) { C.shown = C.shown.filter(y => y !== e); C.nichtLadbar.set(kennung, r.grund); return nicht(r.grund); }
      m = r.m; e.modelId = m.id; C.nichtLadbar.delete(kennung);
      if (andere) C.viewErsetzt = "Im Viewer ist jetzt die geprüfte Version von «" + ver.datei + "» geladen" + (ver.revision ? " (Version " + VNR(ver.revision) + ")" : "") + "; sie ersetzt die Version, die vorher geladen war. «Farben zurücksetzen» lädt diese wieder.";
    }
    if (m.id === V.model.id && m.versionId && V.versionId && m.versionId !== V.versionId) return nicht("der Viewer unterscheidet die Versionen nicht");
    return { id: m.id };
  },
  /* Hüllquader einer Seite (Weltkoordinaten in Metern): aus dem Lauf; bei älteren gespeicherten Ergebnissen nur der Bereich der Überschneidung */
  quader(k, s) { const b = s.box || null; return b && b.min && b.max ? { box: b, ganz: true } : k.ueberlappung && k.ueberlappung.min ? { box: k.ueberlappung, ganz: false } : null; },
  async zeigen(k, erneut) {
    const v = TC.api.viewer, C = this.C, P = this.P; C.viewFor = k.id; C.viewNote = ""; C.viewFehlt = null; C.viewBox = ""; C.viewErsetzt = "";
    /* Sofort zeigen, dass der Klick angekommen ist: Das Einblenden des Partnermodells kann einige Sekunden dauern */
    C.viewLaedt = k.id; P.status("Wird geladen …"); { const el = this.$("clOut").querySelector(".cld .clload"); if (el) el.hidden = false; }
    try {
      const seiten = [], ersatz = [];
      for (const [s, farbe] of [[k.a, this.BLAU], [k.b, this.ROT]]) {
        const m = await this.viewerModell(s, erneut); let ids = [];
        if (m.note) { C.viewNote = (C.viewNote ? C.viewNote + " " : "") + m.note; if (m.fehlt) C.viewFehlt = { fileId: m.fehlt.fileId, versionId: m.fehlt.versionId, datei: m.fehlt.datei, neuste: m.fehlt.stand === "neuste", ersetzt: !!m.fehlt.ersetzt }; }
        else { ids = await this.rt(m.id, [s.guid]); if (!ids.length) C.viewNote = (C.viewNote ? C.viewNote + " " : "") + "«" + (s.name || s.guid) + "» hat im Viewer keine Darstellung."; }
        if (ids.length) seiten.push({ modelId: m.id, objectRuntimeIds: ids, farbe }); else { const q = this.quader(k, s); if (q) ersatz.push(Object.assign(q, { seite: s === k.a ? "A" : "B", farbe })); }
      }
      if (C.viewFor !== k.id) return;
      await v.setObjectState(undefined, { color: "reset", visible: "reset" });
      await v.setObjectState(undefined, { color: this.GRAU });
      /* bei gleichem Modell und gleicher Viewer-ID (gleiche GUID) gewinnt Rot nicht: A zuerst, dann B */
      for (const s of seiten) await v.setObjectState({ modelObjectIds: [{ modelId: s.modelId, objectRuntimeIds: s.objectRuntimeIds }] }, { color: s.farbe, visible: true });
      P.painted();
      if (seiten.length) {
        const sel = { modelObjectIds: seiten.map(s => ({ modelId: s.modelId, objectRuntimeIds: s.objectRuntimeIds })) };
        try { await v.setSelection({ modelObjectIds: [] }, "set"); } catch (e) { /* Auswahl bleibt */ }
        try { await v.setCamera(sel, { animationTime: 300 }); } catch (e) { try { await v.setSelection(sel, "set"); } catch (x) { /* ohne Kamera */ } }
      }
      const gez = await this.markiere(k, ersatz);
      if (gez.length) C.viewBox = gez.map(q => "Bauteil " + q.seite + " ist als " + (q.seite === "A" ? "blauer" : "roter") + " Rahmen eingezeichnet (" + (q.ganz ? "Umriss aus der Kollisionsberechnung" : "nur der Bereich der Überschneidung") + ").").join(" ");
      P.status("Kollision gezeigt: A blau, B rot, übrige Bauteile grau." + (C.viewErsetzt ? " " + C.viewErsetzt : "") + (C.viewBox ? " " + C.viewBox : "") + (C.viewNote ? " " + C.viewNote : ""));
    } catch (e) { P.fail(e); }
    finally { if (C.viewLaedt === k.id) C.viewLaedt = null; }
  },
  /* Zwölf Kanten eines Quaders als Linien für die Workspace-API «markup» (Koordinaten in mm) */
  kanten(box, farbe) {
    const a = box.min, b = box.max, P = (x, y, z) => ({ positionX: x * 1000, positionY: y * 1000, positionZ: z * 1000 }), E = [];
    const c = [[a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]];
    for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) E.push({ start: P(...c[i]), end: P(...c[j]), color: farbe });
    return E;
  },
  /* Kollisionspunkt als Markierung (Workspace-API «markup», Koordinaten in mm). Geht das nicht, bleibt der Punkt als Text im Panel.
     ersatz: Bauteile, die der Viewer nicht zeigt (Partnermodell nicht geladen) – sie werden als Rahmen (Hüllquader) eingezeichnet. Rückgabe: die gezeichneten Rahmen. */
  async markiere(k, ersatz) {
    const mk = TC.api.markup, C = this.C, gez = []; if (!mk) return gez;
    try { if (C.marks.length && mk.removeMarkups) await mk.removeMarkups(C.marks); } catch (e) { /* egal */ } C.marks = [];
    if (!k) return gez;
    const ids = r => (r || []).map(x => x && x.id).filter(x => x !== undefined && x !== null);
    if (typeof mk.addTextMarkup === "function") try {
      const p = { positionX: k.punkt[0] * 1000, positionY: k.punkt[1] * 1000, positionZ: k.punkt[2] * 1000 }, q = { positionX: p.positionX, positionY: p.positionY, positionZ: p.positionZ + 800 };
      C.marks.push(...ids(await mk.addTextMarkup([{ start: p, end: q, text: "Kollision", color: { r: 214, g: 60, b: 50, a: 255 } }])));
    } catch (e) { console.warn("Kollisionspunkt nicht markiert", e); }
    if (typeof mk.addLineMarkups === "function") for (const q of ersatz || []) {
      try { C.marks.push(...ids(await mk.addLineMarkups(this.kanten(q.box, q.farbe)))); gez.push(q); } catch (e) { console.warn("Rahmen nicht gezeichnet", e); }
    }
    return gez;
  },
  /* Knopf «Beide Modelle im Viewer öffnen»: das fehlende Modell nochmals laden (auch wenn das Einblenden ausgeschaltet ist) und die Kollision neu zeigen */
  async beide(id) {
    const k = this.kollision(id), C = this.C; if (!k) return;
    C.sel = k.id; await this.zeigen(k, true); this.renderOut();
    if (C.viewFehlt) this.P.status("Das zweite Modell liess sich nicht laden. Bitte von Hand einblenden (siehe Hinweis bei der Kollision).");
  },
  async zurueck() {
    const C = this.C, v = TC.api.viewer;
    await this.markiere(null);
    /* selbst geladene Partnermodelle wieder entfernen; war vorher eine andere Version derselben Datei geladen, kommt diese zurück. Nie für die Datei des geöffneten Modells. */
    for (const s of C.shown.splice(0)) {
      if (this.eigeneDatei(s.fileId)) continue;
      if (this.P.eigen) this.P.eigen();
      if (s.vorher) { try { await v.toggleModelVersion({ id: s.fileId, modelId: s.fileId, versionId: s.vorher }, true, false); continue; } catch (e) { /* dann nur entfernen */ } }
      try { await v.toggleModelVersion({ id: s.fileId, modelId: s.fileId, versionId: s.versionId }, false); } catch (e) { try { await v.toggleModel(s.fileId, false); } catch (x) { /* war nicht eingeblendet */ } }
    }
    await this.P.resetColors(); C.sel = null; C.viewNote = ""; C.viewFehlt = null; C.viewBox = ""; C.viewErsetzt = ""; this.renderOut(); this.P.status("Farben zurückgesetzt.");
  },

  /* ---- Abschliessen: Ergebnisdatei, Excel-Bericht, Ereignis im Protokoll (wie die IDS-Prüfung) ---- */
  bewertung(k) { const i = this.info(k); return i.status ? CLASHSTATE.STATUS[i.status] : i.eigene ? "nicht entschieden (Einschätzung: " + CLASHSTATE.STATUS[i.eigene.status] + ")" : "nicht beurteilt"; },
  /* Zeitstempel für Dateinamen in Ortszeit (nicht Weltzeit): «20261215_1340», mit Sekunden «20261215T134005» */
  stempel(sek, d) { d = d || new Date(); const z = n => String(n).padStart(2, "0"), tag = d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()), zeit = z(d.getHours()) + z(d.getMinutes()); return sek ? tag + "T" + zeit + z(d.getSeconds()) : tag + "_" + zeit; },
  basis() { return String(this.P.V.model.name).replace(/\.ifc$/i, "").replace(/[^\wäöüÄÖÜ .-]+/g, "_"); },
  workbook() {
    const C = this.C, R = C.res, wb = XLSX.read(CLASH.bericht({ kollisionen: R.kollisionen }, k => this.bewertung(k)), { type: "array" });
    const rows = [["Regel", "Nr", "Bauteil A", "Bauteil B", "Status", "Art", "Bemerkung", "Von", "Stufe", "Datum", "Seit letztem Lauf", "BCF", "Kennung"]];
    for (const k of R.kollisionen) { const i = this.info(k), b = i.bind || i.eigene; rows.push([k.regel, String(k.nr || ""), k.a.name, k.b.name, this.bewertung(k), b ? (b.art === "entscheid" ? "Entscheid" : "Einschätzung") + (b.gesammelt ? ", gesammelt übernommen" : b.uebernommen && b.uebernommen.length ? ", Vorschlag übernommen" : "") : "", b ? b.bemerkung || "" : "", b ? PROC.nameOf(b.user || TC.user.id) : "", b ? b.stufe || (C.role.stufe ? C.role.stufe.name : "") : "", b ? this.P.fmtDate(b.ts || b.zeit) : "", CLASHSTATE.AUTO[i.auto] || "", i.bcf ? i.bcf.titel || i.bcf.guid : "", k.id]); }
    for (const k of (R.behoben || []).filter(x => x.frisch)) rows.push([k.regel, String(k.nr || ""), k.a.name, k.b.name, "behoben", "", "", "", "", "", "behoben", "", k.id]);
    const ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = [28, 6, 26, 26, 16, 24, 50, 22, 18, 12, 16, 30, 20].map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, "Beurteilungen");
    const z = this.zahlen(), ws2 = XLSX.utils.aoa_to_sheet([["Kollisionsprüfung"], ["Modell", this.P.V.model.name], ["Datum", new Date(R.zeit).toLocaleString("de-CH")], ["Geprüft von", PROC.nameOf(TC.user.id)], ["Stufe", C.role.stufe ? C.role.stufe.name : "–"], ["Art", C.role.entscheid ? "Entscheid" : "Einschätzung"],
      ["Kollisionen", z.gesamt], ["nicht beurteilt", z.unbeurteilt], ["offen", z.offen], ["akzeptiert", z.akzeptiert], ["Fehlalarm", z.fehlalarm], ["behoben seit letztem Lauf", z.behoben], [], ["Geprüfte Versionen"], ["Fachmodell", "Datei", "Version", "Stand"]].concat(R.versionen.map(v => [v.fach, v.datei, v.revision ? "V" + VNR(v.revision) : v.versionId, v.eigen ? "geöffnetes Modell" : v.stand === "freigegeben" ? "letzte freigegebene" : "neuste gelieferte"]), [[], ["Regeln"]], (R.regeln || []).map(r => [r.name])));
    ws2["!cols"] = [{ wch: 28 }, { wch: 44 }, { wch: 14 }, { wch: 22 }]; XLSX.utils.book_append_sheet(wb, ws2, "Lauf");
    const stamp = this.stempel(false);
    return { bytes: XLSX.write(wb, { bookType: "xlsx", type: "array" }), name: "Kollisionen_" + this.basis() + "_" + stamp + ".xlsx" };
  },
  async finalize(ask) {
    const C = this.C, V = this.P.V, P = this.P, R = C.res; if (!R || !C.dirty) return false;
    if (!V.key) throw new Error("Das Modell konnte keiner Datei im Projekt zugeordnet werden.");
    const z = this.zahlen(), ents = C.role.entscheid, b = [...C.mine.values()], zuTun = this.zuBeurteilen(), zw = zuTun > 0;
    if (ask && !await P.askOk(zw ? "Zwischenstand speichern" : "Kollisionsprüfung abschliessen", (zw ? (zuTun === 1 ? "1 Kollision ist" : zuTun + " Kollisionen sind") + " noch zu beurteilen. Der Lauf wird darum als Zwischenstand zum Modell gespeichert; im Verlauf steht «Zwischenstand gespeichert». Abgeschlossen ist die Kollisionsprüfung, sobald alles beurteilt ist.\n\nStand: " : "Der Lauf wird zum Modell gespeichert: ") + this.zahlenText(z) + ".\n\n" + (b.length ? b.length + (b.length === 1 ? " Beurteilung wird" : " Beurteilungen werden") + " als " + (ents ? "Entscheid" : "Einschätzung (Vorschlag für «" + C.role.pflicht.name + "»)") + " festgehalten." : "Du hast keine Kollision beurteilt.") + "\n\nDas Ergebnis steht danach im Verlauf des Modells. Weiter beurteilen und erneut " + (zw ? "speichern" : "abschliessen") + " ist möglich.", zw ? "Zwischenstand speichern" : "Abschliessen")) return false;
    P.status("Speichere Kollisionsprüfung…"); this.$("clDone").disabled = true;
    const stamp = this.stempel(true), dName = "Kollision-Ergebnis_" + this.basis() + "_" + stamp + ".json";
    const detail = { art: "kollision", modell: V.model.name, key: V.key, version: V.fassung, zeit: R.zeit, gespeichert: new Date().toISOString(), von: TC.user && TC.user.email, stufe: C.role.stufe ? C.role.stufe.name : "", entscheid: ents, zwischenstand: zw, zuBeurteilen: zuTun, versionen: R.versionen, regeln: R.regeln, statistik: R.statistik, zahlen: z,
      kollisionen: R.kollisionen.map(k => { const i = this.info(k), x = i.bind || i.eigene; return Object.assign({}, k, { auto: i.auto, status: i.status, bewertung: this.bewertung(k), bemerkung: x ? x.bemerkung || "" : "" }); }), behoben: R.behoben || [], ruhend: R.ruhend || [],
      hinweis: "id = Kennung der Kollision (Regel + Modelle + GlobalIds, gleich über alle Versionen). a/b.modell = Schlüssel des Modells. punkt/bbox: Weltkoordinaten in Metern." };
    const ef = await P.subFolder("Ergebnisse"), up = await TC.uploadText(ef.id, dName, JSON.stringify(detail));
    let xName = "";
    try { const w = this.workbook(), bf = await P.subFolder("Berichte"); await TC.uploadText(bf.id, w.name, w.bytes); xName = w.name; } catch (x) { console.warn("Excel-Bericht nicht abgelegt", x); }
    const themen = [...new Map([...C.bcf.entries()].map(([id, t]) => [t.guid, t])).values()].map(t => ({ guid: t.guid, titel: t.titel, ids: [...C.bcf.entries()].filter(e => e[1].guid === t.guid).map(e => e[0]) }));
    await PROC.write({ fileId: V.key, versionId: V.fassung, stage: C.role.stufe ? C.role.stufe.key : "clash", type: CLASHSTATE.TYPE, value: CLASHSTATE.value(z) }, {
      datei: V.model.name, stufe: C.role.stufe ? C.role.stufe.name : "", art: ents ? "entscheid" : "einschaetzung", pflichtStufe: C.role.pflicht ? C.role.pflicht.key : "", abgeschlossen: !zw,
      /* zwischenstand: Es war noch etwas zu beurteilen (zuBeurteilen = Anzahl) – der Verlauf schreibt dann «Zwischenstand gespeichert» statt «Kollisionsprüfung abgeschlossen» */
      zwischenstand: zw, zuBeurteilen: zuTun,
      versionen: R.versionen, regeln: (R.regeln || []).map(r => r.name), zahlen: z, beurteilungen: b, bcfThemen: themen, lauf: R.zeit,
      ergebnisId: (up && (up.fileId || (up.file && up.file.id) || up.id)) || "", ergebnisDatei: TC.DATA_PATH + "/Ergebnisse/" + dName, bericht: xName ? TC.DATA_PATH + "/Berichte/" + xName : "" });
    C.stand = await CLASHSTATE.stand(this.keys().concat(...C.partner.map(p => p.row.keys)));
    C.mine = new Map(); C.dirty = false; C.prev = detail; this.entwurfWeg();
    if (P.revLog) await P.revLog(); // ausgeführten Revisionsvergleich im Verlauf festhalten
    this.render(); P.renderJob();
    P.status("Kollisionsprüfung gespeichert" + (zw ? " (Zwischenstand: noch " + zuTun + " zu beurteilen)" : "") + ": " + this.zahlenText(z) + (xName ? " · Excel-Bericht in «Berichte»" : " · Excel-Bericht konnte nicht abgelegt werden") + ".");
    return true;
  },

  /* ---- BCF: ein Thema je Gruppe; gruppiert wird nach gleichem Bauteil A (E9) ---- */
  gruppe(k) { return this.C.res.kollisionen.filter(x => x.a.modell === k.a.modell && x.a.guid === k.a.guid && !["akzeptiert", "fehlalarm"].includes(this.info(x).status)); },
  async bcf(id, still) {
    const k = this.kollision(id), C = this.C, P = this.P; let g = this.gruppe(k); if (!g.includes(k)) g = [k].concat(g);
    C.sel = k.id; this.renderOut(); await this.zeigen(k);
    const zeilen = g.slice(0, 40).map(x => "- " + (x.b.name || x.b.guid) + " (" + x.b.klasse + ", " + this.fachVon(x.b.modell) + "): " + this.mass(x) + (this.info(x).status ? "" : " – noch nicht beurteilt"));
    const text = "Kollisionsprüfung des Modells «" + P.V.model.name + "»: Bauteil «" + (k.a.name || k.a.guid) + "» (" + k.a.klasse + ", " + this.fachVon(k.a.modell) + ") kollidiert mit " + g.length + (g.length === 1 ? " Bauteil" : " Bauteilen") + ".\n\nRegel: " + [...new Set(g.map(x => x.regel))].join(", ") + "\nGeprüft am: " + new Date(C.res.zeit).toLocaleString("de-CH") + "\nGeprüfte Versionen: " + C.res.versionen.map(v => (v.fach || v.datei) + (v.revision ? " V" + VNR(v.revision) : "")).join(", ") +
      "\n\nKollisionen:\n" + zeilen.join("\n") + (g.length > 40 ? "\n… und " + (g.length - 40) + " weitere" : "") + "\n\nKollisionspunkt (E / N / H): " + k.punkt.map(x => x.toFixed(2)).join(" / ") + "\nGlobalId Bauteil A: " + k.a.guid;
    const guids = [k.a.guid].concat(g.map(x => x.b.guid));
    const t = await P.askBcf({ title: "Kollision: " + (k.a.name || k.a.klasse) + " × " + (g.length === 1 ? (g[0].b.name || g[0].b.klasse) : g.length + " Bauteile") + " – " + this.fachVon(k.a.modell) + (k.a.modell !== g[0].b.modell ? " × " + this.fachVon(g[0].b.modell) : ""), description: text, assignedTo: P.modellierer(), intro: "Ein Thema für alle noch nicht erledigten Kollisionen von Bauteil A (" + g.length + "). Angehängt werden die aktuelle Ansicht und die beteiligten Bauteile. Vorgewählt ist, wer das geöffnete Modell bearbeitet; muss das andere Fachmodell ausweichen, unter «Zugewiesen an» die zuständige Person wählen." }, guids);
    if (!t) { if (!still) P.status("Abgebrochen – kein Thema erstellt."); return null; }
    for (const x of g) C.bcf.set(x.id, { guid: t.guid, titel: t.title }); C.dirty = true; this.entwurfSichern();
    this.render(); P.status("BCF-Thema erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + ". Es wird mit «Kollisionsprüfung abschliessen» bei den Kollisionen vermerkt.");
    return t;
  },
  async bcfAlle() {
    const C = this.C, seen = new Set(), l = [];
    for (const k of C.res.kollisionen) { const i = this.info(k), key = k.a.modell + "|" + k.a.guid; if (i.status !== "offen" || i.bcf || seen.has(key)) continue; seen.add(key); l.push(k); }
    if (!l.length) return this.P.status("Es gibt keine offene Kollision ohne BCF-Thema. BCF-Themen entstehen für Kollisionen mit dem Status «offen».");
    if (!await this.P.askOk("BCF-Themen je Bauteil", l.length + (l.length === 1 ? " Bauteil hat" : " Bauteile haben") + " offene Kollisionen ohne BCF-Thema. Für jedes Bauteil öffnet sich das BCF-Fenster zum Prüfen; «Abbrechen» dort beendet die Reihe.", "Starten")) return;
    let n = 0; for (const k of l) { if (!await this.bcf(k.id, true)) break; n++; }
    this.P.status(n + " von " + l.length + " BCF-Themen erstellt.");
  },

  /* ---- Anbindung an «Meine Prüfung» ---- */
  /* Inhalt der letzten gespeicherten Läufe nachladen (für «Zwischenstand» in den Texten) */
  async standLaden() {
    const V = this.P.V; if (!V.ctx || !V.key) return;
    const alle = CLASHSTATE.checksOf(this.keys(), this.fassungen());
    for (const c of [alle[alle.length - 1], alle.filter(c => c.user === TC.user.id).pop()]) if (c && !c.event.content) { try { await PROC.content(c.event); } catch (e) { /* ohne Inhalt: gilt als abgeschlossen */ } }
  },
  /* Zeile im eigenen Prüfstand – nur wenn die Kollisionsprüfung in den Einstellungen eingeschaltet ist (Testbericht Runde 2, F59) */
  standZeile() {
    const V = this.P.V; if (!V.ctx || !V.key || !PROC.viewerOn(this.cfg, "clash")) return "";
    const C = this.C, mine = CLASHSTATE.checksOf(this.keys(), this.fassungen()).filter(c => c.user === TC.user.id).pop(), P = CLASHSTATE.pflicht(this.cfg, V.row);
    if (!mine && !C.res && !this.regelnAlle.some(r => r.active !== false)) return "";
    const offen = z => z.offen + z.unbeurteilt, txt = z => (offen(z) ? '<b style="color:var(--bad)">' + this.esc(this.zahlenText(z)) + '</b>' : this.esc(this.zahlenText(z)));
    const live = C.res && C.dirty ? this.zahlen() : null, zu = this.zustand(), alt = zu && zu.art === "veraltet" && zu.last ? zu : null;
    return '<li class="' + (mine || live ? "y" : "n") + '">Kollisionen: ' + (live ? txt(live) + ' <span class="mut">(noch nicht abgeschlossen)</span>' : mine ? txt(mine) + ' <span class="mut">(' + (this.istZwischenstand(mine) ? "Zwischenstand, gespeichert " : "gespeichert ") + this.P.fmtTime(mine.ts) + ')</span>' + (alt ? ' <span class="pill p-wait" title="' + this.esc(CLASHSTATE.veraltetText(alt)) + '">veraltet</span>' : '') : 'noch nicht geprüft' + (P ? ' <span class="mut">(Pflicht in «' + this.esc(P.name) + '»)</span>' : '')) + ' <button class="lk" data-go="clash">ansehen</button></li>';
  },
  /* Was hat diese Person noch zu beurteilen? Kollisionen ohne Entscheid und ohne eigene Einschätzung.
     Solange es welche gibt, ist ein gespeicherter Lauf ein «Zwischenstand», keine abgeschlossene Kollisionsprüfung (Testbericht Runde 2, U58). */
  zuBeurteilen() { const R = this.C.res; return R ? R.kollisionen.filter(k => { const i = this.info(k); return !i.status && !i.eigene; }).length : 0; },
  istZwischenstand(c) { return !!(c && c.event && c.event.content && c.event.content.zwischenstand); },
  /* Zahlen als Text. Getrennt gezählt: «zu beurteilen» = noch nicht beurteilt, «offen» = als Fehler beurteilt und nicht behoben */
  zahlenText(z) {
    if (!z) return "";
    if (!(z.offen + z.akzeptiert + z.fehlalarm + z.unbeurteilt)) return "keine Kollision";
    return [z.unbeurteilt ? z.unbeurteilt + " zu beurteilen" : "", z.offen + " offen", z.akzeptiert + " akzeptiert", z.fehlalarm + " Fehlalarm"].filter(Boolean).join(" · ");
  },
  /* Stand der Pflicht-Stufe für das Fenster «Vor dem Melden». mitLauf: ein noch nicht abgeschlossener Lauf zählt so, als wäre er schon gespeichert.
     Ergebnis: { punkte: [{ text, detail }], ohne: [Text für «Gemeldet ohne …»], extra: { kollisionen: {...} } | null } */
  async vmStand(mitLauf) {
    const V = this.P.V, C = this.C, cfg = this.cfg, row = V.row, leer = { punkte: [], ohne: [], extra: null }, P = row && CLASHSTATE.pflicht(cfg, row);
    if (!P || (row.art || "Modell") !== "Modell" || !this.regelnAlle.some(r => r.active !== false)) return leer;
    const p = PROC.state(cfg, row), cur = p.stages[Math.min(Math.max(p.index, 0), p.stages.length - 1)];
    if (p.status !== "running" || !cur || cur.key !== P.key) return leer;
    const l0 = CLASHSTATE.lastCheck(row.keys, row.fassungen); if (l0) await PROC.content(l0.event);
    const z = CLASHSTATE.zustand(cfg, row, V.ctx && V.ctx.rows), live = !!(mitLauf && C.res && C.dirty);
    let last = z.last, alt = z.art === "veraltet";
    if (live) { const n = this.zahlen(); last = { offen: n.offen, unbeurteilt: n.unbeurteilt, user: TC.user.id, ts: Date.now() }; alt = !!(C.res.geladen && alt && z.last); }
    if (last && !(last.offen + last.unbeurteilt) && !alt) return leer;
    const wer = c => PROC.shortName(c.user) + ", " + new Date(c.ts).toLocaleDateString("de-CH"), pfl = "In der Stufe «" + P.name + "» ist die Kollisionsprüfung Pflicht.", n = (k, ein, mehr) => k + " " + (k === 1 ? ein : mehr);
    const punkte = [];
    if (alt && last) punkte.push({ text: "Die Kollisionsprüfung ist veraltet", detail: CLASHSTATE.veraltetText(z) + ". Bitte erneut prüfen. " + pfl });
    else if (alt) punkte.push({ text: "Keine abgeschlossene Kollisionsprüfung für diese Modellversion", detail: "Geprüft wurde eine frühere Version (" + wer(z.alt) + "); dieses Ergebnis ist veraltet. " + pfl });
    else if (last) {
      const von = live ? "Stand deines Laufs; er wird mit der Meldung gespeichert. " : (this.istZwischenstand(last) ? "Letzter Zwischenstand der Kollisionsprüfung: " : "Letzte Kollisionsprüfung: ") + wer(last) + ". ";
      if (last.unbeurteilt) punkte.push({ text: n(last.unbeurteilt, "Kollision ist", "Kollisionen sind") + " noch nicht beurteilt", detail: von + pfl });
      if (last.offen) punkte.push({ text: n(last.offen, "offene Kollision", "offene Kollisionen") + " (als Fehler beurteilt, noch nicht behoben)", detail: von + pfl });
    } else punkte.push({ text: "Keine abgeschlossene Kollisionsprüfung", detail: "Für diese Modellversion liegt keine abgeschlossene Kollisionsprüfung vor. " + pfl + " Du machst sie im Reiter «Kollisionen»." });
    /* veraltet zählt wie «fehlt»: Vermerk «Gemeldet ohne aktuelle Kollisionsprüfung» */
    if (alt) return { punkte, ohne: [last ? "aktuelle Kollisionsprüfung" : "abgeschlossene Kollisionsprüfung"], extra: last ? { kollisionen: { veraltet: CLASHSTATE.veraltetText(z) } } : null };
    return last ? { punkte, ohne: [], extra: { kollisionen: { offen: last.offen, unbeurteilt: last.unbeurteilt } } } : { punkte, ohne: ["abgeschlossene Kollisionsprüfung"], extra: null };
  },
  /* Vor «Prüfung melden»: offene Punkte als Liste. Gespeichert wird hier noch nichts.
     abschliessen() schliesst nach der Bestätigung einen offenen Lauf ab und liefert { ohne, extra } nach dem gespeicherten Stand. */
  async vorMeldenPunkte() {
    const s = await this.vmStand(true);
    return Object.assign(s, { abschliessen: async () => { if (this.C.res && this.C.dirty) await this.finalize(false); const e = await this.vmStand(false); return { ohne: e.ohne, extra: e.extra }; } });
  }
};
