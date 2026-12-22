/* BCF-Themen in Trimble Connect anlegen (BCF-API). Die Adresse der Schnittstelle wird zur Laufzeit ermittelt. */
"use strict";
const BCF = {
  base: null, ext: null, trace: [],
  FALLBACK: { europe: "open21", northamerica: "open11", asia: "open31", australia: "open32" },

  STOERUNG: "Trimble Connect antwortet im Moment nicht. Bitte später nochmals versuchen.",
  stoerung(status, text) { console.warn("Trimble Connect: HTTP " + status + " " + String(text || "").slice(0, 400)); const e = new Error(this.STOERUNG); e.status = status; e.stoerung = true; return e; },
  /* Deutsche Bezeichnungen für Art, Status und Priorität – nur für die Anzeige. An Trimble geht immer der Wert aus dem Projekt. */
  DE: { issue: "Problem", request: "Anfrage", fault: "Fehler", error: "Fehler", clash: "Kollision", remark: "Bemerkung", comment: "Kommentar", inquiry: "Rückfrage", solution: "Lösung", info: "Information", information: "Information", warning: "Warnung", undefined: "Unbestimmt", unknown: "Unbekannt",
    new: "Neu", open: "Offen", "in progress": "In Arbeit", inprogress: "In Arbeit", active: "Aktiv", assigned: "Zugewiesen", pending: "Wartet", waiting: "Wartet", done: "Erledigt", closed: "Geschlossen", resolved: "Gelöst", reopened: "Wieder geöffnet",
    low: "Tief", normal: "Normal", medium: "Mittel", high: "Hoch", critical: "Kritisch", major: "Wichtig", minor: "Gering", "on hold": "Zurückgestellt" },
  label(x) { const k = String(x === undefined || x === null ? "" : x).trim().toLowerCase().replace(/[_-]+/g, " "); return this.DE[k] || this.DE[k.replace(/\s+/g, "")] || String(x); },

  aussenSperre: null, /* in der Einrichtung gesetzt (PROC.setZustand): keine BCF-Themen, Kommentare oder Ansichten anlegen */
  async call(url, opt = {}) {
    if (this.aussenSperre && (opt.method || "GET") !== "GET" && !this.aussenSperre("BCF " + (opt.method || "") + " " + String(url).replace(/^.*\/projects\/[^/]+\//, ""))) { const e = new Error("BCF-Themen werden erst erstellt, wenn die Extension gestartet ist (Einrichtung)."); e.einr = true; throw e; }
    let res;
    try { res = await fetch(url, { method: opt.method || "GET", headers: Object.assign({ Authorization: "Bearer " + await TC.getToken() }, opt.body ? { "Content-Type": "application/json" } : {}), body: opt.body ? JSON.stringify(opt.body) : undefined }); }
    catch (e) { if (e && e.name === "TypeError") throw this.stoerung(0, (e && e.message) || ""); throw e; } // keine Verbindung
    const text = await res.text();
    /* Störung bei Trimble (HTTP 5xx): verständliche Meldung statt des rohen Technik-Texts; dieser steht in der Konsole */
    if (res.status >= 500) throw this.stoerung(res.status, text);
    if (!res.ok) throw new Error("HTTP " + res.status + " " + text.slice(0, 200));
    try { return text ? JSON.parse(text) : null; } catch (e) { return text; }
  },
  /* Mögliche Stammadressen: aus der Regionenliste von Trimble, sonst die bekannte Namensregel */
  async roots() {
    const loc = String((TC.project || await TC.getProject()).location || "").toLowerCase(), out = [];
    try {
      const regs = await (await fetch("https://app.connect.trimble.com/tc/api/2.0/regions")).json();
      const hit = (regs || []).find(x => String(x.location).toLowerCase() === loc);
      const t = hit && (hit["topic-api"] || hit.topicApi);
      if (t) out.push(String(t).replace(/^\/\//, "https://").replace(/\/+$/, ""));
      this.trace.push("Regionenliste: topic-api = " + (t || "nicht vorhanden"));
    } catch (e) { this.trace.push("Regionenliste nicht lesbar: " + e.message); }
    const fb = "https://" + (this.FALLBACK[loc] || "open21") + ".connect.trimble.com";
    if (!out.includes(fb)) out.push(fb);
    return out;
  },
  async getBase() {
    if (this.base) return this.base;
    const pid = TC.project.id, cands = [];
    for (const r of await this.roots()) { if (/\/bcf\/\d/.test(r)) cands.push(r); cands.push(r + "/bcf/3.0", r + "/bcf/2.1", r); }
    let stoer = null;
    for (const c of cands) {
      try { await this.call(c + "/projects/" + encodeURIComponent(pid) + "/extensions"); this.trace.push("OK " + c); return (this.base = c); }
      catch (e) { if (e && e.stoerung) stoer = e; this.trace.push("nein " + c + " (" + e.message.slice(0, 80) + ")"); }
    }
    if (stoer) throw stoer; // Störung bei Trimble: nicht als «Schnittstelle nicht gefunden» melden
    throw new Error("BCF-Schnittstelle nicht gefunden. Versucht: " + this.trace.join(" | "));
  },
  async extensions() {
    if (this.ext) return this.ext;
    return (this.ext = await this.call(await this.getBase() + "/projects/" + encodeURIComponent(TC.project.id) + "/extensions") || {});
  },
  pick(list, re) { list = list || []; return list.find(x => re.test(x)) || list[0]; },

  /* Thema anlegen; Typ und Status werden aus den im Projekt erlaubten Werten gewählt */
  async createTopic({ title, description, assignedTo, dueDate, labels, topicType, topicStatus, priority }) {
    const base = await this.getBase(), ext = await this.extensions(), body = { title, description };
    const type = this.pick(ext.topic_type, /issue|fehler|fault|problem|mangel/i), status = this.pick(ext.topic_status, /^(open|offen|new|neu)/i), prio = this.pick(ext.priority, /normal|mittel|medium/i);
    if (topicType || type) body.topic_type = topicType || type; if (topicStatus || status) body.topic_status = topicStatus || status; if (priority !== undefined ? priority : prio) body.priority = priority !== undefined ? priority : prio;
    if (assignedTo) body.assigned_to = assignedTo;
    if (dueDate) body.due_date = dueDate;
    if (labels && labels.length && ext.topic_label && ext.topic_label.length) body.labels = labels.filter(l => ext.topic_label.includes(l));
    if (body.labels && !body.labels.length) delete body.labels;
    try { return await this.call(base + "/projects/" + encodeURIComponent(TC.project.id) + "/topics", { method: "POST", body }); }
    catch (e) {
      if (e && e.stoerung) throw e; // Störung bei Trimble: nicht ohne Zuweisung nochmals versuchen
      if (!body.assigned_to && !body.due_date) throw e;
      delete body.assigned_to; delete body.due_date; // zweiter Versuch ohne die heikleren Felder
      const t = await this.call(base + "/projects/" + encodeURIComponent(TC.project.id) + "/topics", { method: "POST", body });
      t._hinweis = "ohne Zuweisung/Frist angelegt (" + e.message.slice(0, 120) + ")";
      return t;
    }
  },

  /* Ansicht (Kamera, ausgewählte Bauteile, Bild) an ein Thema hängen. Es wird schrittweise mit weniger Inhalt versucht. */
  async addViewpoint(topicGuid, { camera, guids, snapshot }) {
    if (!camera && !snapshot && !(guids && guids.length)) throw new Error("keine Angaben vorhanden");
    const base = await this.getBase(), url = base + "/projects/" + encodeURIComponent(TC.project.id) + "/topics/" + encodeURIComponent(topicGuid) + "/viewpoints";
    const full = {}, v = o => (o && isFinite(o.x) && isFinite(o.y) && isFinite(o.z) ? { x: o.x, y: o.y, z: o.z } : null);
    if (camera) {
      const pos = v(camera.position), look = v(camera.lookAt), up = v(camera.upDirection) || { x: 0, y: 0, z: 1 };
      if (pos && look) {
        const d = { x: look.x - pos.x, y: look.y - pos.y, z: look.z - pos.z }, len = Math.hypot(d.x, d.y, d.z) || 1;
        full.perspective_camera = { camera_view_point: pos, camera_direction: { x: d.x / len, y: d.y / len, z: d.z / len }, camera_up_vector: up, field_of_view: camera.fieldOfView || 60, aspect_ratio: 1.5 };
      }
    }
    if (guids && guids.length) full.components = { selection: guids.slice(0, 1000).map(g => ({ ifc_guid: g })), visibility: { default_visibility: true, exceptions: [] } };
    const m = /^data:image\/(png|jpe?g);base64,(.+)$/.exec(snapshot || "");
    if (m) full.snapshot = { snapshot_type: m[1] === "png" ? "png" : "jpg", snapshot_data: m[2] };
    const tries = [full];
    if (full.perspective_camera) { const t = Object.assign({}, full); delete t.perspective_camera; tries.push(t); }
    if (full.snapshot) tries.push({ snapshot: full.snapshot });
    if (full.components) tries.push({ components: full.components });
    let err = null;
    for (const body of tries) { if (!Object.keys(body).length) continue; try { return await this.call(url, { method: "POST", body }); } catch (e) { err = e; } }
    throw err || new Error("Keine Angaben für eine Ansicht vorhanden.");
  },

  /* ---- Lesen (Spalte «BCF», Rückmeldungen): nur GET, alle Felder defensiv ---- */
  /* Erledigt? Status wie in Trimble Connect (englisch oder deutsch); unbekannte Werte gelten als offen */
  ERLEDIGT: /^(closed?|resolved|done|fixed|complete(d)?|finished|archived|erledigt|geschlossen|gel(ö|oe)st|abgeschlossen|behoben|ferm[ée]|clos|risolto|chiuso)$/i,
  erledigt(status) { const s = String(status === undefined || status === null ? "" : status).trim().replace(/[_-]+/g, " "); return !!s && (this.ERLEDIGT.test(s) || this.ERLEDIGT.test(s.replace(/\s+/g, "")) || /^(Erledigt|Geschlossen|Gelöst)$/.test(this.label(s))); },
  /* Wie call, liefert aber auch den Link-Header (Seiten): { data, next } */
  async callH(url) {
    let res;
    try { res = await fetch(url, { headers: { Authorization: "Bearer " + await TC.getToken() } }); }
    catch (e) { if (e && e.name === "TypeError") throw this.stoerung(0, (e && e.message) || ""); throw e; }
    const text = await res.text();
    if (res.status >= 500) throw this.stoerung(res.status, text);
    if (!res.ok) { const e = new Error("HTTP " + res.status + " " + text.slice(0, 200)); e.status = res.status; throw e; }
    let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    const l = res.headers.get("link") || res.headers.get("Link") || "", m = /<([^>]+)>\s*;\s*rel="?next"?/i.exec(l);
    return { data, next: m ? new URL(m[1], url).href : null };
  },
  listOf(d, keys) { if (Array.isArray(d)) return d; for (const k of keys || []) if (d && Array.isArray(d[k])) return d[k]; return []; },
  /* Alle Themen des Projekts, seitenweise ($top/$skip bzw. Link-Header). Schlägt die Anfrage mit Seiten fehl, wird einmal ohne Seiten gelesen.
     onPage(n): Zahl der bisher gelesenen Themen. Ergebnis: [Thema] (wie von Trimble Connect geliefert) */
  TOP: 500,
  async topicsAll(onPage) {
    const url0 = await this.getBase() + "/projects/" + encodeURIComponent(TC.project.id) + "/topics", out = new Map();
    let url = url0 + "?$top=" + this.TOP + "&$skip=0", skip = 0, paged = true;
    for (let i = 0; i < 2000 && url; i++) {
      let r;
      try { r = await this.callH(url); }
      catch (e) { if (e && e.stoerung) throw e; if (!paged || out.size) throw e; paged = false; r = await this.callH(url0); }
      const list = this.listOf(r.data, ["topics", "items", "value", "data"]); let neu = 0;
      for (const t of list) if (t && t.guid && !out.has(t.guid)) { out.set(t.guid, t); neu++; }
      if (onPage) try { onPage(out.size); } catch (e) { /* Anzeige */ }
      if (!neu) break; /* nichts Neues: Schnittstelle kennt keine Seiten */
      if (r.next) { url = r.next; continue; }
      if (!paged || list.length < this.TOP) break;
      skip += list.length; url = url0 + "?$top=" + this.TOP + "&$skip=" + skip;
    }
    return [...out.values()];
  },
  /* Teile eines Themas; fehlt die Schnittstelle (404/400/405), ist das Ergebnis leer */
  async topicPart(guid, part) {
    try { return await this.call(await this.getBase() + "/projects/" + encodeURIComponent(TC.project.id) + "/topics/" + encodeURIComponent(guid) + "/" + part); }
    catch (e) { if (e && e.stoerung) throw e; if (/^HTTP (400|404|405|501)\b/.test(String(e && e.message))) return null; throw e; }
  },
  async topicFiles(guid) { return this.listOf(await this.topicPart(guid, "files"), ["files"]); },
  async topicDocRefs(guid) { return this.listOf(await this.topicPart(guid, "document_references"), ["document_references", "documents"]); },
  async topicComments(guid) { return this.listOf(await this.topicPart(guid, "comments"), ["comments"]); },
  /* Ansichten mit den gewählten Bauteilen (IFC-GUID). BCF 2.1 liefert die Bauteile getrennt («…/selection»): nur dann nachgelesen, wenn die Ansicht keine enthält. max: höchstens so viele Ansichten */
  async topicViewpoints(guid, max) {
    const vps = this.listOf(await this.topicPart(guid, "viewpoints"), ["viewpoints"]).slice(0, max || 3);
    for (const v of vps) {
      if (!v || !v.guid) continue; const c = v.components || {};
      if ((c.selection && c.selection.length) || (v.selection && v.selection.length)) continue;
      try { const s = await this.topicPart(guid, "viewpoints/" + encodeURIComponent(v.guid) + "/selection"); v._selection = this.listOf(s, ["selection", "components"]); } catch (e) { if (e && e.stoerung) throw e; }
    }
    return vps;
  },
  /* IFC-GUIDs aus Ansichten (alle bekannten Formen) */
  guidsOf(vps) {
    const out = new Set(), add = l => { for (const x of l || []) { const g = x && (x.ifc_guid || x.ifcGuid || x.IfcGuid); if (g) out.add(String(g)); } };
    for (const v of vps || []) { if (!v) continue; const c = v.components || {}; add(c.selection); add(v.selection); add(v._selection); add((c.visibility || {}).exceptions); for (const k of c.coloring || []) add(k && k.components); }
    return [...out];
  }
};
