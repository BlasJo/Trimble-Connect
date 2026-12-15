/* Gemeinsame Basis: Verbindung zu Trimble Connect, Token, REST, Testprotokoll, Fenster-Relais */
"use strict";
const TC = {
  api: null, token: null, project: null, user: null, base: null,
  handlers: [], tokenWaiters: [], log: [],
  REGIONS: { northamerica: "app", europe: "app21", asia: "app31", australia: "app32" },

  esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); },
  on(fn) { this.handlers.push(fn); },

  isPopout: new URLSearchParams(location.search).get("popout") === "1",
  async connect() {
    if (this.isPopout) return this.connectViaOpener();
    if (window.parent === window && !window.opener) throw new Error("Diese Seite läuft nicht in Trimble Connect. Bitte als Extension im Projekt öffnen.");
    this.api = await TrimbleConnectWorkspace.connect(window.parent, (event, args) => {
      const data = args && args.data;
      if (event === "extension.accessToken" && data && data !== "pending" && data !== "denied") {
        this.token = data; this.tokenWaiters.splice(0).forEach(r => r(data));
      }
      this.handlers.forEach(h => { try { h(event, data); } catch (e) { console.error(e); } });
    }, 30000);
    return this.api;
  },

  /* Im eigenen Fenster: Aufrufe laufen über postMessage an die Extension im Trimble-Tab */
  async connectViaOpener() {
    if (!window.opener || window.opener.closed) throw new Error("Verbindung zu Trimble getrennt. Bitte das Fenster aus der Extension heraus neu öffnen.");
    const pending = new Map(); let n = 0;
    const call = (path, args) => new Promise((res, rej) => {
      if (!window.opener || window.opener.closed) return rej(new Error("Verbindung zu Trimble getrennt (Tab geschlossen?)."));
      const id = ++n; pending.set(id, { res, rej });
      window.opener.postMessage({ src: "freigabe-popout", id, path, args }, location.origin);
      setTimeout(() => { if (pending.delete(id)) rej(new Error("Keine Antwort vom Trimble-Tab.")); }, 130000);
    });
    window.addEventListener("message", e => {
      if (e.origin !== location.origin || !e.data || e.data.src !== "freigabe-host") return;
      if (e.data.event) {
        if (e.data.event === "extension.accessToken" && e.data.data && e.data.data !== "pending" && e.data.data !== "denied") this.token = e.data.data;
        this.handlers.forEach(h => { try { h(e.data.event, e.data.data); } catch (err) { console.error(err); } });
        return;
      }
      const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id);
      e.data.ok ? p.res(e.data.result) : p.rej(new Error(e.data.error));
    });
    const ns = name => new Proxy({}, { get: (_, fn) => (...args) => call(name + "." + fn, args) });
    this.api = { project: ns("project"), user: ns("user"), viewer: ns("viewer"), extension: ns("extension"), ui: { setMenu: async m => m, setActiveMenuItem: async () => true } };
    await this.api.project.getProject(); // prüft die Verbindung
    return this.api;
  },

  async getToken() {
    if (this.token) return this.token;
    const waiter = new Promise((res, rej) => { this.tokenWaiters.push(res); setTimeout(() => rej(new Error("Keine Freigabe des Zugriffs innert 2 Minuten.")), 120000); });
    const r = await this.api.extension.requestPermission("accesstoken");
    if (r === "denied") throw new Error("Zugriff wurde abgelehnt.");
    if (r && r !== "pending") { this.token = r; return r; }
    return waiter;
  },

  async getProject() {
    const p = this.api.project;
    this.project = await (p.getProject ? p.getProject() : p.getCurrentProject());
    return this.project;
  },

  async getBase() {
    if (this.base) return this.base;
    const loc = String((this.project || await this.getProject()).location || "").toLowerCase();
    let host = this.REGIONS[loc];
    if (!host) {
      try {
        const regs = await (await fetch("https://app.connect.trimble.com/tc/api/2.0/regions")).json();
        const hit = regs.find(x => String(x.location).toLowerCase() === loc);
        if (hit && hit["tc-api"]) { this.base = String(hit["tc-api"]).replace(/^\/\//, "https://").replace(/\/?$/, "/"); return this.base; }
      } catch (e) { /* unten Standard */ }
      host = "app21";
    }
    this.base = "https://" + host + ".connect.trimble.com/tc/api/2.0/";
    return this.base;
  },

  async rest(path, opt = {}) {
    const token = await this.getToken(), base = await this.getBase();
    const headers = Object.assign({ Authorization: "Bearer " + token }, opt.body ? { "Content-Type": "application/json" } : {}, opt.headers || {});
    const res = await fetch(base + path.replace(/^\//, ""), { method: opt.method || "GET", headers, body: opt.body ? JSON.stringify(opt.body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error("HTTP " + res.status + " bei " + (opt.method || "GET") + " " + path + ": " + text.slice(0, 300));
    try { return text ? JSON.parse(text) : null; } catch (e) { return text; }
  },

  /* Kleine Textdatei in einen Ordner schreiben (3 Schritte gemäss REST-API) */
  async uploadText(folderId, name, content) { return (await this.uploadTextFast(folderId, name, content)).fertig; },
  /* Wie uploadText, wartet aber nicht, bis Trimble Connect die Datei verarbeitet hat: «fertig» liefert das Ergebnis später.
     Der Inhalt ist nach dem PUT übertragen; die Abfrage danach bestätigt nur noch die Verarbeitung. */
  async uploadTextFast(folderId, name, content) {
    const up = await this.rest("files/fs/upload?parentId=" + encodeURIComponent(folderId) + "&parentType=FOLDER", { method: "POST", body: { name } });
    const url = up && up.contents && up.contents[0] && up.contents[0].url;
    if (!url) throw new Error("Keine Upload-Adresse erhalten: " + JSON.stringify(up).slice(0, 300));
    const put = await fetch(url, { method: "PUT", body: new Blob([content]) });
    if (!put.ok) throw new Error("Upload HTTP " + put.status);
    return { fertig: this.rest("files/fs/upload?uploadId=" + encodeURIComponent(up.uploadId) + "&wait=true") };
  },

  async downloadUrl(fileId, versionId) {
    const r = await this.rest("files/fs/" + encodeURIComponent(fileId) + "/downloadurl" + (versionId ? "?versionId=" + encodeURIComponent(versionId) : ""));
    return r.url;
  },

  /* ---- Projektdateien und Ablage «00_BS-Extensions/Prüfung und Freigabe» ----
     Einstellungen/ (config.json, ids-ausnahmen.json) · Protokoll/ · Prüfdateien/IDS, …/Farbansichten · Berichte/ · Modellplan/ (nur bei Upload aus den Einstellungen) */
  DATA_FOLDER: "00_BS-Extensions", EXT_FOLDER: "Prüfung und Freigabe", OLD_FOLDER: "00_Freigabe", DATA_PATH: "00_BS-Extensions/Prüfung und Freigabe", rootId: null,

  async getRootId() {
    if (!this.rootId) this.rootId = (await this.rest("projects/" + (this.project || await this.getProject()).id)).rootId;
    return this.rootId;
  },
  items(folderId) { return this.rest("folders/" + encodeURIComponent(folderId) + "/items"); },

  /* Alle Dateien des Projekts: [{id, versionId, name, path, size, modifiedOn, modifiedBy, parentId}] */
  async listAllFiles(onProgress) {
    const files = [], queue = [{ id: await this.getRootId(), path: "" }]; let done = 0;
    this.folders = [];
    const one = async f => {
      let items = [];
      try { items = await this.items(f.id) || []; } catch (e) { console.warn(e); }
      for (const i of items) {
        if (i.type === "FOLDER") { queue.push({ id: i.id, path: f.path + i.name + "/" }); this.folders.push({ id: i.id, path: f.path + i.name + "/" }); }
        else files.push({ id: i.id, versionId: i.versionId, name: i.name, path: f.path, size: i.size, hash: i.hash || i.md5 || "", revision: typeof i.revision === "number" ? i.revision : (parseInt(i.revision, 10) || null), modifiedOn: i.modifiedOn, modifiedBy: i.modifiedBy, parentId: f.id });
      }
      if (onProgress) onProgress(++done, files.length);
    };
    await new Promise(res => {
      let active = 0;
      const next = () => {
        if (!queue.length && !active) return res();
        while (active < 5 && queue.length) { active++; one(queue.shift()).finally(() => { active--; next(); }); }
      };
      next();
    });
    this.lastFiles = files; return files;
  },

  /* Ordner unter «00_BS-Extensions/Prüfung und Freigabe/…» suchen oder anlegen (names: Unterordner in dieser Reihenfolge) */
  _sub: {},
  async dataSub(names, create) {
    const path = [this.DATA_FOLDER, this.EXT_FOLDER].concat(names || []); let cur = { id: await this.getRootId() }, key = "";
    for (const name of path) {
      key += "/" + name;
      if (!this._sub[key]) {
        let f = (await this.items(cur.id) || []).find(i => i.type === "FOLDER" && i.name === name);
        if (!f && create) f = await this.rest("folders", { method: "POST", body: { name, parentId: cur.id } });
        if (!f) return null;
        this._sub[key] = f;
      }
      cur = this._sub[key];
    }
    return cur;
  },
  /* Ordner der Extension: «00_BS-Extensions/Prüfung und Freigabe» */
  getDataFolder(create) { return this.dataSub([], create); },
  /* Frühere Ablage «00_Freigabe» (wird nur noch gelesen) */
  async oldFolder() {
    if (this._old === undefined) { try { this._old = (await this.items(await this.getRootId()) || []).find(i => i.type === "FOLDER" && i.name === this.OLD_FOLDER) || null; } catch (e) { this._old = null; } }
    return this._old;
  },
  inData(path) { const p = String(path || ""); return p.startsWith(this.DATA_FOLDER + "/") || p.startsWith(this.OLD_FOLDER + "/"); },
  /* Einstellungsdateien liegen in «…/Einstellungen»; fehlt die Datei dort, wird die frühere Ablage gelesen */
  async readJson(name) { const r = await this.readJson1(name); if (name === "config.json" && r) this.verBuchst = false; /* Buchstaben sind bei uns Indexe (Abgaben nach der Ausführung), keine Versionen */ return r; },
  async readJson1(name) {
    let hit = null; const f = await this.dataSub(["Einstellungen"], false);
    if (f) hit = (await this.items(f.id)).find(i => i.type !== "FOLDER" && i.name === name);
    if (!hit) { const o = await this.oldFolder(); if (o) hit = (await this.items(o.id)).find(i => i.type !== "FOLDER" && i.name === name); }
    if (!hit) return null;
    const res = await fetch(await this.downloadUrl(hit.id)); if (!res.ok) throw new Error("Download HTTP " + res.status);
    return res.json();
  },
  async writeJson(name, obj) {
    const f = await this.dataSub(["Einstellungen"], true);
    return this.uploadText(f.id, name, JSON.stringify(obj, null, 1));
  },
  async downloadBytes(fileId, versionId) {
    const res = await fetch(await this.downloadUrl(fileId, versionId)); if (!res.ok) throw new Error("Download HTTP " + res.status);
    return new Uint8Array(await res.arrayBuffer());
  },

  /* ---- Testzeilen ---- */
  row(list, id, title) {
    let el = document.getElementById("t-" + id);
    if (!el) {
      el = document.createElement("div"); el.id = "t-" + id; el.className = "row";
      el.innerHTML = '<span class="dot"></span><b></b><span class="det"></span>';
      list.appendChild(el);
    }
    el.querySelector("b").textContent = title;
    return el;
  },
  async test(list, id, title, fn) {
    const el = this.row(list, id, title), det = el.querySelector(".det");
    el.className = "row run"; det.textContent = "läuft…";
    try {
      const out = await fn();
      el.className = "row ok"; det.textContent = out == null ? "" : String(out);
      this.log.push("OK     " + title + (out ? " | " + String(out).replace(/\n/g, " / ") : ""));
      return true;
    } catch (e) {
      el.className = "row bad"; det.textContent = (e && e.message) || String(e);
      this.log.push("FEHLER " + title + " | " + ((e && e.message) || e));
      return false;
    }
  },
  report() {
    return ["Freigabe-Extension Testbericht", (document.getElementById("ver") || {}).textContent || "Version unbekannt", new Date().toLocaleString("de-CH"), location.pathname, navigator.userAgent, ""].concat(this.log).join("\n");
  },
  async copyReport(btn) {
    const txt = this.report();
    try { await navigator.clipboard.writeText(txt); btn.textContent = "Kopiert"; }
    catch (e) { const ta = document.getElementById("reportText"); ta.hidden = false; ta.value = txt; ta.select(); btn.textContent = "Text unten markieren und kopieren"; }
  },

  /* ---- Eigenes Fenster: das Fenster ruft über postMessage Funktionen der Workspace API auf ---- */
  popout: null,
  openPopout(kind, page, query, features) {
    const url = new URL(page ? page + "?popout=1&v=" + Date.now() + (query ? "&" + query : "") : "../popout.html?kind=" + kind + "&v=" + Date.now(), location.href).href;
    this.popout = window.open(url, "freigabe-" + kind, features || (page ? "popup,width=1280,height=860" : "popup,width=560,height=720"));
    if (this.popout) { this.popouts = (this.popouts || []).filter(w => w && !w.closed && w !== this.popout); this.popouts.push(this.popout); }
    return !!this.popout;
  },
  servePopout() {
    window.addEventListener("message", async ev => {
      if (ev.origin !== location.origin || !ev.data || ev.data.src !== "freigabe-popout") return;
      const { id, path, args } = ev.data, reply = m => ev.source.postMessage(Object.assign({ src: "freigabe-host", id }, m), location.origin);
      try {
        const parts = String(path).split("."); let obj = this.api;
        if (parts.length !== 2 || !["project", "user", "viewer", "extension"].includes(parts[0])) throw new Error("Nicht erlaubt: " + path);
        if (path === "extension.requestPermission") return reply({ ok: true, result: await this.getToken() });
        obj = obj[parts[0]];
        reply({ ok: true, result: await obj[parts[1]].apply(obj, args || []) });
      } catch (e) { reply({ ok: false, error: (e && e.message) || String(e) }); }
    });
    this.on((event, data) => { for (const w of this.popouts || []) if (w && !w.closed) w.postMessage({ src: "freigabe-host", event, data }, location.origin); });
  },

  /* Eigenes Logo aus den Einstellungen anzeigen (sonst bleibt das Standard-Logo) */
  applyLogo(cfg) { for (const im of document.querySelectorAll("img.logo")) im.src = (cfg && cfg.logo) || im.dataset.std || (im.dataset.std = im.getAttribute("src")); }
};

/* Mehrzahl in Meldungen: «1 Aufgabe(n)» → «1 Aufgabe», «3 Aufgabe(n)» → «3 Aufgaben»; «1 freigegebene(s) Dokument(e)» → «1 freigegebenes Dokument» */
/* ---- Kanal: «stabil» (für echte Projekte), «test» (Entwicklung, Wurzel der Seite) oder eine archivierte Version. Abgeleitet aus der Adresse.
   Zeigt den Kanal neben der Versionsnummer und im Testkanal einen schmalen Balken. ---- */
TC.kanal = /\/stabil\//.test(location.pathname) ? "stabil" : /\/archiv\/v[\d.]+\//.test(location.pathname) ? "archiv" : "test";
TC.kanalText = { stabil: "Stabile Version", test: "Testversion", archiv: "Archivierte Version" }[TC.kanal];
/* Versionsnummer «Haupt.Stand.Korrektur» (z. B. 0.125.0; vor der Umstellung nur der Stand, z. B. 124). Als Zahl vergleichbar: Haupt × 1 000 000 + Stand × 1000 + Korrektur. */
TC.appVersionText = () => { const m = /Version ([\d.]+\d)/.exec((document.getElementById("ver") || {}).textContent || ""); return m ? m[1] : ""; };
TC.verZahl = t => { const p = String(t || "").split(".").map(x => parseInt(x, 10) || 0); return p.length === 1 ? p[0] * 1000 : p[0] * 1e6 + (p[1] || 0) * 1000 + (p[2] || 0); };
TC.appVersion = () => TC.verZahl(TC.appVersionText());
document.addEventListener("DOMContentLoaded", () => { const v = document.getElementById("ver"); if (!v) return;
  v.textContent += " · " + TC.kanalText;
  if (TC.kanal !== "stabil" && !/[?&]popout=1/.test(location.search)) { const b = document.createElement("div"); b.id = "kanalBand"; b.setAttribute("role", "note");
    b.style.cssText = "background:#ffe600;color:#111;font:600 12px/1.3 system-ui,sans-serif;padding:3px 10px;text-align:center";
    b.textContent = TC.kanal === "test" ? "Testversion – für die Entwicklung. Echte Projekte verwenden die stabile Version." : "Archivierte Version – wird nicht mehr aktualisiert.";
    document.body.insertBefore(b, document.body.firstChild); } });
/* Versionen in der Anzeige: als Zahl oder – wenn in den Einstellungen gewählt – als Buchstabe (1 = A, 26 = Z, 27 = AA). Was keine ganze Zahl ist, bleibt unverändert. */
function VNR(n) { const z = parseInt(n, 10); if (!(z > 0) || String(n).trim() !== String(z) || !TC.verBuchst) return n; let s = ""; for (let k = z; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + (k - 1) % 26) + s; return s; }
/* Pflichtfeld nicht ausgefüllt: Feld rot umranden und die Meldung rot zeigen. PFLICHT(meldung, text, feld1, feld2 …) markiert, PFLICHT(meldung) nimmt alles zurück.
   Die Markierung verschwindet, sobald im Feld etwas eingegeben oder gewählt wird. Gibt immer false zurück. */
function PFLICHT(msg, text, ...felder) {
  const wurzel = (msg && msg.closest && (msg.closest("dialog") || msg.closest(".form"))) || document;
  wurzel.querySelectorAll(".pfl-bad").forEach(e => { e.classList.remove("pfl-bad"); e.removeAttribute("aria-invalid"); });
  if (msg) { msg.textContent = text || ""; msg.classList.toggle("pfl-err", !!text); if (text) { msg.hidden = false; msg.setAttribute("role", "alert"); } else msg.removeAttribute("role"); }
  const l = felder.flat().filter(Boolean); if (!text || !l.length) return false;
  const weg = () => { for (const f of l) { f.classList.remove("pfl-bad"); f.removeAttribute("aria-invalid"); f.removeEventListener("input", weg); f.removeEventListener("change", weg); } if (msg && msg.classList.contains("pfl-err") && msg.textContent === text) { msg.textContent = ""; msg.classList.remove("pfl-err"); msg.removeAttribute("role"); } };
  for (const f of l) { f.classList.add("pfl-bad"); f.setAttribute("aria-invalid", "true"); f.addEventListener("input", weg); f.addEventListener("change", weg); }
  const erst = l[0].matches("input, textarea, select") ? l[0] : l[0].querySelector("input, textarea, select"); if (erst) { try { erst.focus(); } catch (e) { /* nicht fokussierbar */ } }
  return false;
}
/* Vermerk «Gemeldet ohne …»: ein Punkt in einem Satz, mehrere als Aufzählung (je Punkt eine Zeile; die Stelle zeigt Zeilenumbrüche an) */
function OHNE(l) { l = (l || []).filter(Boolean); return !l.length ? "" : l.length === 1 ? "Gemeldet ohne " + l[0] : "Gemeldet ohne:\n" + l.map(x => "– " + x).join("\n"); }
function PLUR(t) {
  return String(t).replace(/(^|[^\d.])(\d+) ((?:[A-Za-zÄÖÜäöü]+(?:\((?:s|r|m)\))? )?)([A-Za-zÄÖÜäöü-]+)\((n|e|s|en|er)\)/g, (m, vor, n, adj, w, suf) => {
    const eins = n === "1"; if (adj) { const a = /^(.*)\((s|r|m)\) $/.exec(adj); if (a) adj = a[1] + (eins ? a[2] : "") + " "; }
    return vor + n + " " + (adj || "") + w + (eins ? "" : suf); }).replace(PLUR.re, (m, vor, adj, w, verb) => {
    /* Einzahl nach «1»: «1 Dokumente haben» → «1 Dokument hat», «1 gelöschte Bauteile» → «1 gelöschtes Bauteil», «1 Vorschläge» → «1 Vorschlag».
       Eigenschaftswörter auf -en (z. B. «mit 1 offenen Kollision») bleiben, wie sie sind. */
    const e = PLUR.eins[w]; if (adj && /e $/.test(adj) && !/^(von|ohne|alle|die|keine|eine|meine|deine|ihre|diese|jede) $/i.test(adj)) adj = adj.slice(0, -1) + (e[1] === "n" ? "s " : e[1] === "m" ? "r " : " ");
    return vor + "1 " + (adj || "") + e[0] + (verb ? " " + PLUR.verb[verb] : ""); });
}
PLUR.eins = { Bauteile: ["Bauteil", "n"], Bauteilen: ["Bauteil", "n"], Dokumente: ["Dokument", "n"], Dokumenten: ["Dokument", "n"], Modelle: ["Modell", "n"], Modellen: ["Modell", "n"], Dateien: ["Datei", "f"], Kollisionen: ["Kollision", "f"], Aufgaben: ["Aufgabe", "f"], Prüfungen: ["Prüfung", "f"], Seiten: ["Seite", "f"], Regeln: ["Regel", "f"], Stufen: ["Stufe", "f"],
  Bemerkungen: ["Bemerkung", "f"], Farbansichten: ["Farbansicht", "f"], Anforderungen: ["Anforderung", "f"], Beurteilungen: ["Beurteilung", "f"], Abgaben: ["Abgabe", "f"], Zeilen: ["Zeile", "f"], Personen: ["Person", "f"], "IDS-Dateien": ["IDS-Datei", "f"], Übersteuerungen: ["Übersteuerung", "f"],
  Vorschläge: ["Vorschlag", "m"], Einträge: ["Eintrag", "m"], Links: ["Link", "m"], Befunde: ["Befund", "m"], Punkte: ["Punkt", "m"] };
PLUR.verb = { sind: "ist", haben: "hat", werden: "wird", bleiben: "bleibt", betreffen: "betrifft", erfüllen: "erfüllt", waren: "war", liegen: "liegt", fehlen: "fehlt", wurden: "wurde", lassen: "lässt", stehen: "steht", können: "kann" };
PLUR.re = new RegExp("(^|[^\\d.,:/-])1 ((?:[a-zäöü]+ )?)(" + Object.keys(PLUR.eins).join("|") + ")(?![A-Za-zÄÖÜäöüß-])(?: (" + Object.keys(PLUR.verb).join("|") + ")(?![A-Za-zÄÖÜäöüß]))?", "g");
