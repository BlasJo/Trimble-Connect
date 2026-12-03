/* Freigabeprozess: Ereignisprotokoll in «00_Freigabe/Protokoll» und daraus berechneter Stand je Modell.
   Jede Aktion ist eine eigene Datei; der Dateiname trägt alle Angaben, die für die Übersicht nötig sind:
   <Zeit>.<Datei-ID>.<Versions-ID>.<Stufe>.<Art>.<Wert>.<Benutzer-ID>.json  (Art: vote | close | notify) */
"use strict";
const PROC = {
  FOLDER: "Protokoll", folder: null, events: [],
  DEFAULT_STAGES: [
    { key: "s1", name: "Eigenprüfung", rolle: "Z", personen: [], frist: 5 },
    { key: "s2", name: "Fachprüfung", rolle: "ING", personen: [], frist: 10 },
    { key: "s3", name: "Koordination", rolle: "", personen: [], frist: 5 },
    { key: "s4", name: "Freigabe", rolle: "", personen: [], frist: 5 }
  ],
  VOTES: { ok: "i.O.", okb: "i.O. mit Bemerkungen", nok: "nicht i.O." },

  /* ---- Projektmitglieder ---- */
  members: [], isAdmin: false,
  async loadMembers() {
    try { this.members = await TC.rest("projects/" + TC.project.id + "/users", { headers: { Range: "items=0-499" } }) || []; } catch (e) { this.members = []; }
    TC.user = TC.user || {};
    try { const me = await TC.rest("projects/" + TC.project.id + "/users/me"); this.isAdmin = !!me && me.role === "ADMIN"; if (me && me.id) TC.user.id = me.id; } catch (e) { this.isAdmin = false; }
  },
  nameOf(id) { const m = this.members.find(x => x.id === id); return m ? ([m.firstName, m.lastName].filter(Boolean).join(" ") || m.email || id) : "Unbekannt (" + id + ")"; },
  shortName(id) { const m = this.members.find(x => x.id === id); return m && m.lastName ? ((m.firstName ? m.firstName[0] + ". " : "") + m.lastName) : this.nameOf(id); },
  emailOf(id) { return (this.members.find(x => x.id === id) || {}).email || ""; },

  stamp(d) { return (d || new Date()).toISOString().replace(/[-:.]/g, ""); },
  parseName(item) {
    const p = String(item.name).split(".");
    if (p.length !== 8 || p[7] !== "json") return null;
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z$/.exec(p[0]); if (!m) return null;
    return { ts: Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]), fileId: p[1], versionId: p[2], stage: p[3], type: p[4], value: p[5], user: p[6], itemId: item.id, name: item.name };
  },

  async getFolder(create) {
    if (this.folder) return this.folder;
    const data = await TC.getDataFolder(create); if (!data) return null;
    let f = (await TC.items(data.id)).find(i => i.type === "FOLDER" && i.name === this.FOLDER);
    if (!f && create) f = await TC.rest("folders", { method: "POST", body: { name: this.FOLDER, parentId: data.id } });
    return (this.folder = f || null);
  },
  async load() {
    const f = await this.getFolder(false);
    this.events = f ? (await TC.items(f.id) || []).map(i => this.parseName(i)).filter(Boolean).sort((a, b) => a.ts - b.ts) : [];
    return this.events;
  },
  async write(ev, content) {
    const f = await this.getFolder(true), now = new Date();
    const name = [this.stamp(now), ev.fileId, ev.versionId, ev.stage, ev.type, ev.value || "x", TC.user.id, "json"].join(".");
    const up = await TC.uploadText(f.id, name, JSON.stringify(Object.assign({ zeit: now.toISOString(), von: TC.user.email }, content || {}), null, 1));
    const e = { ts: now.getTime(), fileId: ev.fileId, versionId: ev.versionId, stage: ev.stage, type: ev.type, value: ev.value || "x", user: TC.user.id, itemId: up && (up.fileId || (up.file && up.file.id)), name, content: content || {} };
    this.events.push(e);
    return e;
  },
  async content(ev) {
    if (ev.content) return ev.content;
    try { const r = await fetch(await TC.downloadUrl(ev.itemId)); ev.content = r.ok ? await r.json() : {}; } catch (e) { ev.content = {}; }
    return ev.content;
  },

  /* Kürzel aus dem Modellplan: «Pira/Log», «(Fur)» -> ["Pira", "Log"], ["Fur"] */
  kuerzel(text) { return String(text || "").split(/[\/,;]+/).map(s => s.replace(/[()]/g, "").trim()).filter(s => /[A-Za-zÀ-ÿ]/.test(s)); },
  stages(cfg) { return cfg.stufen && cfg.stufen.length ? cfg.stufen : this.DEFAULT_STAGES; },

  /* Zugewiesene Personen einer Stufe für ein Modell */
  persons(cfg, row, stage) {
    const over = ((cfg.modell || {})[row.datei.toLowerCase()] || {})[stage.key];
    if (over && over.length) return [...new Set(over)];
    const out = [];
    if (stage.rolle === "Z" || stage.rolle === "ING") for (const k of this.kuerzel(stage.rolle === "Z" ? row.z : row.ing)) { const id = (cfg.kuerzel || {})[k]; if (id) out.push(id); }
    out.push(...(stage.personen || []), ...((((cfg.objekt || {})[row.objekt]) || {})[stage.key] || []));
    return [...new Set(out)];
  },

  /* Schlüssel eines Modells (aus dem Dateinamen) – unabhängig von Ordner und Datei-ID */
  nameKey(name) {
    let a = 0x811c9dc5, b = 0x01000193;
    for (const ch of String(name).toLowerCase()) { const c = ch.codePointAt(0); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b + c, 0x85ebca6b) >>> 0; b ^= b >>> 13; }
    return "n" + a.toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
  },
  /* Ereignisse eines Modells: neuer Schlüssel (Name) oder frühere Schreibweise (Datei-ID) */
  eventsOf(row) { return this.events.filter(e => row.keys.includes(e.fileId)); },

  /* Stand eines Modells für eine Fassung (Fassung = Fingerabdruck des Inhalts; ohne Fingerabdruck die Versions-ID) */
  state(cfg, row, fassung) {
    const res = { status: "none", index: -1, stages: [], versionId: fassung };
    if (!row.file) return res;
    const set = fassung ? [fassung] : row.fassungen;
    res.versionId = fassung || row.fassung;
    const evs = this.eventsOf(row).filter(e => set.includes(e.versionId));
    const stages = this.stages(cfg);
    res.status = "released"; res.index = stages.length;
    for (let i = 0; i < stages.length; i++) {
      const st = stages[i], persons = this.persons(cfg, row, st);
      const votes = evs.filter(e => e.stage === st.key && e.type === "vote" && persons.includes(e.user));
      const close = evs.find(e => e.stage === st.key && e.type === "close");
      const first = persons.map(p => (votes.find(v => v.user === p) || {}).ts);
      let doneTs = persons.length && first.every(t => t !== undefined) ? Math.max(...first) : null;
      if (close && (doneTs === null || close.ts < doneTs)) doneTs = close.ts;
      const counted = {};
      for (const v of votes) if (doneTs === null || v.ts <= doneTs) counted[v.user] = v;
      const complete = doneTs !== null, result = Object.values(counted).some(v => v.value === "nok") ? "nok" : "ok";
      res.stages.push({ key: st.key, name: st.name, frist: st.frist, persons, votes: counted, complete, result: complete ? result : null, doneTs, closedEarly: !!(close && close.ts === doneTs), notify: evs.find(e => e.stage === st.key && e.type === "notify") });
      if (!complete) { res.status = persons.length ? "running" : "unassigned"; res.index = i; break; }
      if (result === "nok") { res.status = "rejected"; res.index = i; break; }
    }
    for (let i = res.stages.length; i < stages.length; i++) res.stages.push({ key: stages[i].key, name: stages[i].name, frist: stages[i].frist, persons: this.persons(cfg, row, stages[i]), votes: {}, complete: false, result: null });
    res.rejectNotify = evs.find(e => e.stage === "rej" && e.type === "notify");
    return res;
  },
  /* Frühere Versionen mit Ereignissen */
  otherVersions(row) {
    if (!row.file) return [];
    return [...new Set(this.eventsOf(row).filter(e => (e.type === "vote" || e.type === "close") && !row.fassungen.includes(e.versionId)).map(e => e.versionId))];
  },

  /* ---- Benachrichtigung über Trimble-ToDos ---- */
  dueDate(days) { return new Date(Date.now() + (days || 7) * 864e5).toISOString().slice(0, 19) + "+0000"; },
  async todo(title, description, userId, days) {
    return TC.rest("todos", { method: "POST", body: { projectId: TC.project.id, title, description, priority: "NORMAL", dueDate: this.dueDate(days), assignees: [{ id: userId, type: "USER" }] } });
  },
  /* Nach einer Stimmabgabe oder einem Abschluss: nächste Stufe bzw. Rückweisung melden (einmal je Version) */
  async notifyNext(cfg, row) {
    const nameOf = id => this.nameOf(id);
    const st = this.state(cfg, row), fileId = row.key, versionId = row.fassung, errors = [], todos = {};
    let stage = null, targets = [], title = "", text = "", days = 7;
    if (st.status === "running" && st.index > 0 && !st.stages[st.index].notify) {
      const s = st.stages[st.index]; stage = s.key; targets = s.persons; days = s.frist;
      title = s.name + ": " + row.datei;
      text = "Das Modell «" + row.datei + "» wartet auf deine Prüfung (Stufe «" + s.name + "»). Bitte in Trimble Connect unter «Freigabe» das Modell öffnen, prüfen und dein Votum abgeben.";
    } else if (st.status === "rejected" && !st.rejectNotify) {
      const s = st.stages[st.index], lines = [];
      for (const v of Object.values(s.votes)) { const c = await this.content(v); lines.push("- " + nameOf(v.user) + ": " + this.VOTES[v.value] + (c.kommentar ? " – " + c.kommentar : "")); }
      stage = "rej"; targets = st.stages[0].persons; days = 7;
      title = "Zurückgewiesen: " + row.datei;
      text = "Das Modell «" + row.datei + "» wurde in der Stufe «" + s.name + "» zurückgewiesen. Bitte überarbeiten und als neue Version hochladen; die Prüfung beginnt dann wieder bei der ersten Stufe.\n\nVoten:\n" + lines.join("\n");
    }
    if (!stage) return { sent: 0, errors };
    for (const u of targets) { try { const t = await this.todo(title, text, u, days); todos[u] = t.id; } catch (e) { errors.push(nameOf(u) + ": " + e.message); } }
    await this.write({ fileId, versionId, stage, type: "notify" }, { todos, datei: row.datei });
    return { sent: Object.keys(todos).length, errors, stage };
  },
  notifyText(n) {
    let t = "";
    if (n.sent) t += n.stage === "rej" ? " Die Modellierenden wurden per ToDo über die Rückweisung informiert." : " " + n.sent + " ToDo(s) für die nächste Stufe angelegt.";
    if (n.errors && n.errors.length) t += " Nicht benachrichtigt: " + n.errors.join("; ");
    return t;
  },

  /* Stimmabgabe: Votum speichern, bei «nicht i.O.» ein BCF-Thema anlegen, eigenes ToDo schliessen, nächste Stufe benachrichtigen.
     opt.viewpoint: optionale Funktion, die nach dem Anlegen des Themas eine Ansicht (Kamera, Bauteile) anhängt. */
  async vote(cfg, row, val, comment, opt) {
    opt = opt || {};
    await this.load(); // neuesten Stand holen, bevor geschrieben wird
    const before = this.state(cfg, row), st = before.stages[before.index], me = TC.user.id;
    if (before.status !== "running" || !st.persons.includes(me)) return { saved: false, message: "Der Stand hat sich in der Zwischenzeit geändert; dein Votum wurde nicht gespeichert." };
    const content = { kommentar: comment, datei: row.datei, stufe: st.name }, prev = st.votes[me];
    if (opt.extra) Object.assign(content, opt.extra);
    let msg = "Dein Votum ist gespeichert.";
    if (val === "nok") {
      const old = prev && (await this.content(prev)).bcf;
      if (old) { content.bcf = old; msg += " Das bestehende BCF-Thema bleibt bestehen."; }
      else try {
        const t = await BCF.createTopic({ title: "Nicht i.O.: " + row.datei + " (" + st.name + ")",
          description: comment + "\n\nModell: " + row.datei + "\nStufe: " + st.name + "\nGeprüft von: " + this.nameOf(me) + "\nErstellt durch die Freigabe-Extension.",
          assignedTo: this.emailOf(before.stages[0].persons[0]), dueDate: new Date(Date.now() + 7 * 864e5).toISOString() });
        content.bcf = { guid: t.guid, titel: t.title };
        msg += " Ein BCF-Thema wurde erstellt" + (t._hinweis ? " (" + t._hinweis + ")" : "");
        if (opt.viewpoint) { try { await opt.viewpoint(t.guid); msg += " (mit Ansicht aus dem Viewer)"; } catch (e) { msg += " (ohne Ansicht: " + e.message.slice(0, 80) + ")"; } }
        msg += ".";
      } catch (err) { msg += " Das BCF-Thema konnte nicht erstellt werden: " + ((err && err.message) || err); }
    }
    await this.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "vote", value: val }, content);
    await this.closeOwnTodo(st);
    const n = await this.notifyNext(cfg, row);
    return { saved: true, message: msg + this.notifyText(n), notified: true };
  },

  /* Eigenes ToDo nach der Stimmabgabe abschliessen (wenn eines angelegt wurde) */
  async closeOwnTodo(stageState) {
    if (!stageState.notify) return;
    try { const c = await this.content(stageState.notify), id = c.todos && c.todos[TC.user.id]; if (id) await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); } catch (e) { console.warn("ToDo nicht geschlossen", e); }
  },

  /* ---- Prüfergebnisse (IDS) im Protokoll ---- */
  async saveCheck(key, fassung, summary, content) {
    return this.write({ fileId: key, versionId: fassung, stage: "ids", type: "ids", value: "p" + summary.pass + "f" + summary.fail + "n" + summary.na }, content);
  },
  /* Letztes gespeichertes Prüfergebnis einer Fassung: { ts, user, pass, fail, na, event } */
  lastCheck(keys, fassungen) {
    const evs = this.events.filter(e => e.type === "ids" && keys.includes(e.fileId) && fassungen.includes(e.versionId));
    const e = evs[evs.length - 1], m = e && /^p(\d+)f(\d+)n(\d+)$/.exec(e.value);
    return m ? { ts: e.ts, user: e.user, pass: +m[1], fail: +m[2], na: +m[3], event: e } : null;
  }
};
