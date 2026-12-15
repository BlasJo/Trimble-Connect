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

  async call(url, opt = {}) {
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
  }
};
