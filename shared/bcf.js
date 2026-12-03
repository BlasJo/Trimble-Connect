/* BCF-Themen in Trimble Connect anlegen (BCF-API). Die Adresse der Schnittstelle wird zur Laufzeit ermittelt. */
"use strict";
const BCF = {
  base: null, ext: null, trace: [],
  FALLBACK: { europe: "open21", northamerica: "open11", asia: "open31", australia: "open32" },

  async call(url, opt = {}) {
    const res = await fetch(url, { method: opt.method || "GET", headers: Object.assign({ Authorization: "Bearer " + await TC.getToken() }, opt.body ? { "Content-Type": "application/json" } : {}), body: opt.body ? JSON.stringify(opt.body) : undefined });
    const text = await res.text();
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
    for (const c of cands) {
      try { await this.call(c + "/projects/" + encodeURIComponent(pid) + "/extensions"); this.trace.push("OK " + c); return (this.base = c); }
      catch (e) { this.trace.push("nein " + c + " (" + e.message.slice(0, 80) + ")"); }
    }
    throw new Error("BCF-Schnittstelle nicht gefunden. Versucht: " + this.trace.join(" | "));
  },
  async extensions() {
    if (this.ext) return this.ext;
    return (this.ext = await this.call(await this.getBase() + "/projects/" + encodeURIComponent(TC.project.id) + "/extensions") || {});
  },
  pick(list, re) { list = list || []; return list.find(x => re.test(x)) || list[0]; },

  /* Thema anlegen; Typ und Status werden aus den im Projekt erlaubten Werten gewählt */
  async createTopic({ title, description, assignedTo, dueDate, labels }) {
    const base = await this.getBase(), ext = await this.extensions(), body = { title, description };
    const type = this.pick(ext.topic_type, /issue|fehler|fault|problem|mangel/i), status = this.pick(ext.topic_status, /^(open|offen|new|neu)/i), prio = this.pick(ext.priority, /normal|mittel|medium/i);
    if (type) body.topic_type = type; if (status) body.topic_status = status; if (prio) body.priority = prio;
    if (assignedTo) body.assigned_to = assignedTo;
    if (dueDate) body.due_date = dueDate;
    if (labels && labels.length && ext.topic_label && ext.topic_label.length) body.labels = labels.filter(l => ext.topic_label.includes(l));
    if (body.labels && !body.labels.length) delete body.labels;
    try { return await this.call(base + "/projects/" + encodeURIComponent(TC.project.id) + "/topics", { method: "POST", body }); }
    catch (e) {
      if (!body.assigned_to && !body.due_date) throw e;
      delete body.assigned_to; delete body.due_date; // zweiter Versuch ohne die heikleren Felder
      const t = await this.call(base + "/projects/" + encodeURIComponent(TC.project.id) + "/topics", { method: "POST", body });
      t._hinweis = "ohne Zuweisung/Frist angelegt (" + e.message.slice(0, 120) + ")";
      return t;
    }
  }
};
