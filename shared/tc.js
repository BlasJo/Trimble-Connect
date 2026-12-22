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
        if (e.data.event === "extension.accessToken" && e.data.data && e.data.data !== "pending" && e.data.data !== "denied") { this.token = e.data.data; this.tokenWaiters.splice(0).forEach(r => r(e.data.data)); }
        this.handlers.forEach(h => { try { h(e.data.event, e.data.data); } catch (err) { console.error(err); } });
        return;
      }
      const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id);
      e.data.ok ? p.res(e.data.result) : p.rej(new Error(e.data.error));
    });
    const ns = name => new Proxy({}, { get: (_, fn) => (...args) => call(name + "." + fn, args) });
    this.api = { project: ns("project"), user: ns("user"), viewer: ns("viewer"), extension: ns("extension"), ui: { setMenu: async m => m, setActiveMenuItem: async () => true } };
    this._call = call;
    await this.api.project.getProject(); // prüft die Verbindung
    return this.api;
  },

  /* Auf den Zugriff warten, den Trimble Connect als Ereignis nachliefert. Die Meldung «Keine Freigabe …» entsteht nur, wenn in dieser Zeit wirklich kein Zugriff kommt. */
  _wartenAufToken(ms, ausser) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => { const i = this.tokenWaiters.indexOf(w); if (i >= 0) this.tokenWaiters.splice(i, 1); rej(new Error("Keine Freigabe des Zugriffs innert " + (ms >= 120000 ? "2 Minuten" : Math.round(ms / 1000) + " Sekunden") + ".")); }, ms);
      const w = tok => { if (ausser && tok === ausser) { this.tokenWaiters.push(w); return; } clearTimeout(t); res(tok); };
      this.tokenWaiters.push(w);
    });
  },
  async getToken() {
    if (this.token) return this.token;
    const r = await this.api.extension.requestPermission("accesstoken");
    if (r === "denied") throw new Error("Zugriff wurde abgelehnt.");
    if (r && r !== "pending") { this.token = r; return r; }
    if (this.token) return this.token; /* inzwischen als Ereignis eingetroffen */
    return this._wartenAufToken(120000);
  },
  /* Zugriff neu holen, nachdem Trimble Connect ihn abgelehnt hat (HTTP 401, Sitzung abgelaufen). alt = der abgelehnte Zugriff.
     Hauptfenster: über die Workspace API neu anfordern. Eigenes Fenster und Planfenster: beim öffnenden Tab holen (nur dort; ist er nicht mehr da, bleibt
     die Meldung «Verbindung zu Trimble getrennt …»). Mehrere Anfragen gleichzeitig holen nur einmal. */
  NEU_WARTEN: 10000,
  neuerZugriff(alt) {
    if (this.token && alt && this.token !== alt) return Promise.resolve(this.token); /* schon erneuert (Ereignis von Trimble Connect) */
    if (!this._neuZ) this._neuZ = this._neuerZugriff(alt).finally(() => { this._neuZ = null; });
    return this._neuZ;
  },
  async _neuerZugriff(alt) {
    const gut = r => !!r && r !== "pending" && r !== "denied" && r !== alt;
    if (this.isPopout) {
      let r = null;
      if (this._call && window.opener && !window.opener.closed) { try { r = await Promise.race([this._call("extension.requestPermission", ["accesstoken", { abgelehnt: alt }]), new Promise(res => setTimeout(() => res(null), this.NEU_WARTEN))]); } catch (e) { console.warn("Zugriff beim öffnenden Tab neu holen", e); } }
      if (!gut(r)) throw new Error("kein neuer Zugriff");
      this.token = r; return r;
    }
    const r = await this.api.extension.requestPermission("accesstoken");
    if (r === "denied") throw new Error("Zugriff wurde abgelehnt.");
    if (gut(r)) { this.token = r; return r; }
    if (gut(this.token)) return this.token;
    this.token = await this._wartenAufToken(this.NEU_WARTEN, alt); return this.token;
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

  /* ---- Fehler von Trimble Connect: EINE Stelle übersetzt sie in Alltagssprache (mit Uhrzeit); der rohe Text steht in der Konsole.
     Das Fehlerobjekt trägt: status (HTTP-Status, 0 = keine Verbindung), code (Fehlercode von Trimble Connect, z. B. DUPLICATE_NAME, INVALID_SESSION; NETZ = keine Verbindung),
     roh (Antwort im Wortlaut), methode, pfad. Abfragen im Code gehen über TC.istStatus(e, 403) bzw. e.code – nie über den Text der Meldung. ---- */
  uhr() { return new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", second: "2-digit" }); },
  GETRENNT: "Verbindung zu Trimble getrennt. Bitte das Fenster aus der Extension heraus neu öffnen.",
  fehlerText(status, code) {
    if (status === 401) return this.isPopout ? this.GETRENNT : "Die Anmeldung bei Trimble Connect ist abgelaufen. Bitte die Seite neu laden (Taste F5) und den Schritt wiederholen.";
    if (status === 403) return "Trimble Connect hat den Zugriff abgelehnt. Meist fehlt dem Konto die Berechtigung dafür (z. B. das Schreibrecht im Ordner). Es wurde nichts geändert.";
    if (status === 404) return "Trimble Connect findet die Datei oder den Ordner nicht (gelöscht oder verschoben?). Bitte «Aktualisieren» und nochmals versuchen.";
    if (status === 409) return code === "DUPLICATE_NAME" ? "In Trimble Connect gibt es an dieser Stelle schon etwas mit diesem Namen. Bitte «Aktualisieren» und nochmals versuchen." : "Trimble Connect meldet einen Konflikt: Das wurde gleichzeitig von anderer Stelle geändert. Bitte «Aktualisieren» und nochmals versuchen.";
    if (status === 429) return "Trimble Connect nimmt im Moment keine weiteren Anfragen an (zu viele auf einmal). Bitte kurz warten und nochmals versuchen.";
    if (status >= 500) return "Trimble Connect antwortet im Moment nicht. Bitte später nochmals versuchen.";
    if (!status) return "Keine Verbindung zu Trimble Connect. Bitte die Internetverbindung prüfen und nochmals versuchen.";
    return "Trimble Connect hat die Anfrage abgelehnt (Fehler " + status + "). Bitte «Aktualisieren» und nochmals versuchen.";
  },
  fehler(status, methode, pfad, roh) {
    let code = ""; try { const j = JSON.parse(roh || "null"); code = String((j && (j.errorcode || j.errorCode || j.code)) || ""); } catch (e) { /* kein JSON */ }
    if (!status) code = "NETZ";
    const e = new Error(this.fehlerText(status, code) + " (" + this.uhr() + " Uhr)");
    e.status = status; e.code = code; e.roh = String(roh || "").slice(0, 600); e.methode = methode; e.pfad = pfad; e.tc = true;
    console.warn("Trimble Connect: " + (status ? "HTTP " + status : "keine Verbindung") + " bei " + methode + " " + pfad + (e.roh ? ": " + e.roh : ""));
    return e;
  },
  /* Hat der Fehler diesen HTTP-Status? (ältere Fehlertexte «HTTP 403 …» zählen weiterhin) */
  istStatus(e, status) { return !!e && (e.status === status || new RegExp("^HTTP " + status + "\\b").test(String(e.message || ""))); },
  /* fetch mit übersetztem Fehler, wenn gar keine Verbindung zustande kommt */
  async _fetch(url, init, methode, pfad) { try { return await fetch(url, init); } catch (e) { throw this.fehler(0, methode, pfad, String((e && e.message) || e)); } },
  /* Einrichtungsmodus (PROC.setZustand): schreibende Anfragen an Aufgaben, Kommentare, Kennungen und Kopien werden abgewiesen. Protokoll und Einstellungen (Upload) bleiben frei. */
  aussenSperre: null, AUSSEN: /^(todos|comments|tags)(\/|\?|$)|^files(\?|$)/,
  async rest(path, opt = {}) {
    const base = await this.getBase(), methode = opt.method || "GET";
    if (this.aussenSperre && methode !== "GET" && this.AUSSEN.test(String(path).replace(/^\//, "")) && !this.aussenSperre(methode + " " + path)) { const e = new Error("Die Extension ist noch in der Einrichtung – ab Start möglich."); e.einr = true; throw e; }
    const einmal = async token => {
      const headers = Object.assign({ Authorization: "Bearer " + token }, opt.body ? { "Content-Type": "application/json" } : {}, opt.headers || {});
      const res = await this._fetch(base + path.replace(/^\//, ""), { method: methode, headers, body: opt.body ? JSON.stringify(opt.body) : undefined }, methode, path);
      return { res, text: await res.text() };
    };
    let token = await this.getToken(), a = await einmal(token);
    /* Zugriff abgelaufen: neu holen und die Anfrage wiederholen. Im eigenen Fenster kann der Zugriff des öffnenden Tabs ebenfalls abgelaufen sein, ohne dass er es schon
       bemerkt hat: Dann wird dort mit dem zweiten abgelehnten Zugriff nochmals neu geholt (höchstens zwei neue Zugriffe je Anfrage). */
    for (let i = 0; i < (this.isPopout ? 2 : 1) && a.res.status === 401; i++) {
      let neu = null; try { neu = await this.neuerZugriff(token); } catch (e) { console.warn("Zugriff neu holen", e); }
      if (!neu || neu === token) break;
      token = neu; a = await einmal(neu);
    }
    if (!a.res.ok) throw this.fehler(a.res.status, methode, path, a.text);
    try { return a.text ? JSON.parse(a.text) : null; } catch (e) { return a.text; }
  },

  /* Kleine Textdatei in einen Ordner schreiben (3 Schritte gemäss REST-API) */
  async uploadText(folderId, name, content) { return (await this.uploadTextFast(folderId, name, content)).fertig; },
  /* Wie uploadText, wartet aber nicht, bis Trimble Connect die Datei verarbeitet hat: «fertig» liefert das Ergebnis später.
     Der Inhalt ist nach dem PUT übertragen; die Abfrage danach bestätigt nur noch die Verarbeitung. */
  async uploadTextFast(folderId, name, content) {
    const up = await this.rest("files/fs/upload?parentId=" + encodeURIComponent(folderId) + "&parentType=FOLDER", { method: "POST", body: { name } });
    const url = up && up.contents && up.contents[0] && up.contents[0].url;
    if (!url) throw new Error("Keine Upload-Adresse erhalten: " + JSON.stringify(up).slice(0, 300));
    const put = await this._fetch(url, { method: "PUT", body: new Blob([content]) }, "PUT", "Upload «" + name + "»");
    if (!put.ok) throw this.fehler(put.status, "PUT", "Upload «" + name + "»", "");
    return { fertig: this.rest("files/fs/upload?uploadId=" + encodeURIComponent(up.uploadId) + "&wait=true") };
  },

  async downloadUrl(fileId, versionId) {
    const r = await this.rest("files/fs/" + encodeURIComponent(fileId) + "/downloadurl" + (versionId ? "?versionId=" + encodeURIComponent(versionId) : ""));
    return r.url;
  },

  /* ---- Projektdateien und Ablage «00_BS-Extensions/Prüfung und Freigabe» ----
     Einstellungen/ (config.json, ids-ausnahmen.json) · Protokoll/ · Prüfdateien/IDS, …/Farbansichten · Berichte/ · Modellplan/ (nur bei Upload aus den Einstellungen) */
  DATA_FOLDER: "00_BS-Extensions", EXT_FOLDER: "Prüfung und Freigabe", OLD_FOLDER: "00_Freigabe", rootId: null, /* DATA_PATH: aktueller Ort des Datenordners (siehe dataRoot) */

  async getRootId() {
    if (!this.rootId) this.rootId = (await this.rest("projects/" + (this.project || await this.getProject()).id)).rootId;
    return this.rootId;
  },
  items(folderId) { return this.rest("folders/" + encodeURIComponent(folderId) + "/items"); },

  /* Alle Dateien des Projekts: [{id, versionId, name, path, size, modifiedOn, modifiedBy, parentId}]
     cfg (Einstellungen): Ist «Unsere Dokumente» auf Ordner eingegrenzt (Einstellungen › Ordner), werden nur diese Ordner gelesen, dazu die Zielordner der Abgaben,
     der Datenordner und die Ordner für Modellplan, Prüfdateien und Kürzelliste – nicht das ganze Projekt. Pfade bleiben voll (ab Projektwurzel).
     Dateien ausserhalb von «Unsere Dokumente», Zielordnern und Datenordner tragen «ausser: true»: Sie stehen zur Auswahl (Modellplan, Prüfdateien), zählen aber nicht als Lieferung. */
  async listAllFiles(onProgress, cfg) {
    const sc = cfg && this.eingegrenzt(cfg) ? await this.scopeStart(cfg) : null;
    const files = [], queue = sc ? sc.start.slice() : [{ id: await this.getRootId(), path: "" }]; let done = 0, fehler = null;
    this.folders = sc ? sc.folders : [];
    const one = async f => {
      let items = [];
      try { items = await this.items(f.id) || []; } catch (e) { if (!f.path || e.status === 401 || e.status === 0) { queue.length = 0; if (!fehler) fehler = e; return; } console.warn(e); }
      for (const i of items) {
        if (i.type === "FOLDER") { if (!f.flach) queue.push({ id: i.id, path: f.path + i.name + "/" }); if (!this.folders.some(x => x.id === i.id)) this.folders.push({ id: i.id, path: f.path + i.name + "/" }); }
        else files.push(this._file(i, f));
      }
      if (onProgress) onProgress(++done, files.length);
    };
    await this._lauf(queue, one);
    if (fehler) throw fehler; /* oberster Ordner nicht lesbar, Zugriff abgelaufen oder keine Verbindung: melden statt eine leere Liste zeigen */
    if (sc) await this.scopeEnde(cfg, sc, files);
    else this.scope = null;
    this.lastFiles = files; return files;
  },
  _file(i, f) { return { id: i.id, versionId: i.versionId, name: i.name, path: f.path, size: i.size, hash: i.hash || i.md5 || "", revision: typeof i.revision === "number" ? i.revision : (parseInt(i.revision, 10) || null), modifiedOn: i.modifiedOn, modifiedBy: i.modifiedBy, parentId: f.id }; },
  /* Warteschlange abarbeiten, höchstens 5 Abfragen gleichzeitig */
  _lauf(queue, one) {
    return new Promise(res => {
      let active = 0;
      const next = () => {
        if (!queue.length && !active) return res();
        while (active < 5 && queue.length) { active++; one(queue.shift()).finally(() => { active--; next(); }); }
      };
      next();
    });
  },

  /* ---- Ordner-Angaben (Einstellungen › Ordner). Gespeichert wird je Ordner die ID, dazu der Pfad zur Anzeige:
     cfg.ordner = { docs: [{id, path}] (Unsere Dokumente: suchen in; leer = ganzes Projekt), plan, pruef, pruefAb, kuerzel: {id, path} | null } ---- */
  ordnerCfg(cfg) { const o = (cfg && cfg.ordner) || {}, one = x => x && x.id ? x : null; return { docs: (o.docs || []).filter(x => x && x.id), plan: one(o.plan), pruef: one(o.pruef), pruefAb: one(o.pruefAb), kuerzel: one(o.kuerzel) }; },
  eingegrenzt(cfg) { return this.ordnerCfg(cfg).docs.length > 0; },
  /* Zielordner aller Abgaben (und früherer Bereitstellungen): werden immer gelesen, zählen aber nie als «unsere» Dokumente */
  zielIds(cfg) { const l = ((cfg && cfg.abgaben) || []).map(a => a && a.zielOrdnerId).concat(((cfg && cfg.ziele) || []).map(z => z && z.zielOrdnerId)); if (cfg && cfg.zielOrdnerId) l.push(cfg.zielOrdnerId); return [...new Set(l.filter(Boolean))]; },
  /* Aktueller Pfad eines gewählten Ordners (nach Umbenennen/Verschieben der gelesene, sonst der gespeicherte) */
  ordPfad(x) { if (!x) return ""; const f = (this.folders || []).find(f => f.id === x.id); return f ? f.path : (x.path || ""); },
  /* Liegt die Datei im Ordner x (samt Unterordnern)? x leer = ganzes Projekt */
  imOrdner(f, x) { return !x || String((f && f.path) || "").startsWith(this.ordPfad(x)); },
  /* Ablage beim Hochladen von Prüfdateien: eigener Ordner (Einstellungen › Ordner) oder Datenordner «…/Prüfdateien» */
  pruefAblage(cfg) { const o = this.ordnerCfg(cfg).pruefAb; return o ? this.ordPfad(o) : this.DATA_PATH + "/Prüfdateien/"; },
  /* Einen Ordner samt Unterordnern lesen (Nachladen bei eingegrenztem Lesen) */
  async leseBaum(id, path) {
    const files = [], queue = [{ id, path }]; this.folders = this.folders || [];
    await this._lauf(queue, async f => {
      let items = []; try { items = await this.items(f.id) || []; } catch (e) { console.warn(e); return; }
      for (const i of items) { if (i.type === "FOLDER") { queue.push({ id: i.id, path: f.path + i.name + "/" }); if (!this.folders.some(x => x.id === i.id)) this.folders.push({ id: i.id, path: f.path + i.name + "/" }); } else files.push(this._file(i, f)); }
    });
    return files;
  },
  _fo: {},
  /* Angaben zu einem Ordner (Name, übergeordneter Ordner); je Sitzung einmal gelesen */
  folderInfo(id) { if (!this._fo[id]) this._fo[id] = this.rest("folders/" + encodeURIComponent(id) + "?fields=path").catch(e => { delete this._fo[id]; throw e; }); return this._fo[id]; },
  /* Voller Pfad eines Ordners ab Projektwurzel («A/B/»), über die übergeordneten Ordner ermittelt.
     null: Trimble Connect liefert keinen übergeordneten Ordner (dann gilt der gespeicherte Pfad). Fehler 403/404: Ordner gelöscht oder nicht lesbar. */
  async folderPath(id) {
    const root = await this.getRootId(); if (id === root) return "";
    const known = (this.folders || []).find(f => f.id === id); if (known) return known.path;
    let path = "", cur = id;
    for (let i = 0; i < 40; i++) {
      if (cur === root) return path;
      const k = (this.folders || []).find(f => f.id === cur); if (k) return k.path + path;
      const info = await this.folderInfo(cur); if (!info || !info.name) return null;
      if (info.deleted || info.isDeleted) { const e = this.fehler(404, "GET", "folders/" + id, "gelöscht"); throw e; }
      /* Trimble Connect liefert mit «fields=path» die übergeordneten Ordner ab der Wurzel: dann genügt eine Abfrage */
      if (Array.isArray(info.path) && info.path.length && info.path.some(x => x && x.id === root)) return info.path.filter(x => x && x.id !== root && x.id !== cur).map(x => x.name + "/").join("") + info.name + "/" + path;
      path = info.name + "/" + path; cur = info.parentId || (info.parent && info.parent.id); if (!cur) return null;
    }
    return null;
  },
  /* Ordner auflösen: { id, path, fehlt } – fehlt: «gelöscht oder nicht lesbar» (der gespeicherte Pfad bleibt zur Anzeige) */
  async ordnerAufloesen(x) {
    try { const p = await this.folderPath(x.id); return { id: x.id, path: p == null ? (x.path || "") : p, fehlt: false }; }
    catch (e) { if (this.istStatus(e, 404) || this.istStatus(e, 403) || this.istStatus(e, 410) || this.istStatus(e, 400)) return { id: x.id, path: x.path || "", fehlt: true }; throw e; }
  },
  /* Inhalt eines Ordners für den Ordner-Wähler (je Sitzung einmal gelesen) */
  _kinder: {},
  async ordnerKinder(id, path) {
    if (!this._kinder[id]) this._kinder[id] = this.items(id).then(l => (l || []).filter(i => i.type === "FOLDER").map(i => ({ id: i.id, name: i.name, path: path + i.name + "/" })).sort((a, b) => a.name.localeCompare(b.name, "de"))).catch(e => { delete this._kinder[id]; throw e; });
    const l = await this._kinder[id]; this.folders = this.folders || []; for (const f of l) if (!this.folders.some(x => x.id === f.id)) this.folders.push({ id: f.id, path: f.path }); return l;
  },
  /* Eingegrenztes Lesen vorbereiten: oberste Ebene (nur Ordner), gewählte Ordner, Zielordner, Datenordner, Ordner für Modellplan/Prüfdateien/Kürzelliste */
  async scopeStart(cfg) {
    const root = await this.getRootId(), o = this.ordnerCfg(cfg), folders = []; this._fo = {}; this._kinder = {}; /* Umbenennen/Verschieben seit dem letzten Lesen: Pfade neu ermitteln */
    const top = await this.items(root) || []; /* oberste Ebene: nur die Ordner (Dateien direkt in der Wurzel gehören nicht zur Auswahl) */
    for (const i of top) if (i.type === "FOLDER") folders.push({ id: i.id, path: i.name + "/" });
    this.folders = folders;
    const res = async x => { const r = await this.ordnerAufloesen(x); if (!r.fehlt && !folders.some(f => f.id === r.id)) folders.push({ id: r.id, path: r.path }); return r; };
    const docs = await Promise.all(o.docs.map(res)), ziel = await Promise.all(this.zielIds(cfg).map(id => res({ id, path: "" }).catch(() => ({ id, fehlt: true }))));
    const neben = await Promise.all(["plan", "pruef", "pruefAb", "kuerzel"].filter(k => o[k]).map(k => res(o[k]).then(r => Object.assign(r, { k })).catch(() => ({ id: o[k].id, path: o[k].path, fehlt: true, k }))));
    const data = top.filter(i => i.type === "FOLDER" && (i.name === this.DATA_FOLDER || i.name === this.OLD_FOLDER)).map(i => ({ id: i.id, path: i.name + "/", fehlt: false }));
    const dr = await this.dataRoot(false).catch(() => null); if (dr && !data.some(x => dr.path.startsWith(x.path))) data.push({ id: dr.id, path: dr.path, fehlt: false }); /* verschobener Datenordner */
    /* Doppeltes weglassen: ein Ordner innerhalb eines anderen gewählten wird mit diesem gelesen */
    const all = docs.concat(ziel, neben, data).filter(x => !x.fehlt && x.path != null), start = [];
    for (const x of all.slice().sort((a, b) => a.path.length - b.path.length)) if (!start.some(s => x.path.startsWith(s.path))) start.push({ id: x.id, path: x.path });
    return { start, folders, docs, ziel: ziel.filter(x => !x.fehlt && x.path), neben, data };
  },
  /* Nach dem eingegrenzten Lesen: Dateien ausserhalb markieren; gewählte Dateien (Modellplan, Prüfdateien), die anderswo liegen, einzeln nachlesen */
  async scopeEnde(cfg, sc, files) {
    const docsP = sc.docs.filter(x => !x.fehlt).map(x => x.path), zielP = sc.ziel.map(x => x.path);
    const drin = p => docsP.some(d => p.startsWith(d)) || zielP.some(d => p.startsWith(d)) || this.inData(p);
    const want = [cfg.planFileId].concat(cfg.idsFileIds || [], cfg.svFileIds || [], cfg.idsFileId || [], cfg.svFileId || []).filter(id => id && !files.some(f => f.id === id));
    const seen = new Set();
    for (const id of want) {
      try { const fi = await this.rest("files/" + encodeURIComponent(id)), pid = fi && fi.parentId; if (!pid || seen.has(pid)) continue; seen.add(pid);
        const path = await this.folderPath(pid); if (path == null) continue;
        for (const i of await this.items(pid) || []) if (i.type !== "FOLDER" && !files.some(f => f.id === i.id)) files.push(this._file(i, { id: pid, path }));
      } catch (e) { console.warn("Datei nachlesen", id, e); }
    }
    for (const f of files) if (!drin(f.path || "")) f.ausser = true;
    this.scope = { start: sc.start, docs: sc.docs, neben: sc.neben, fehlt: sc.docs.concat(sc.neben).filter(x => x.fehlt), ordner: this.folders.length };
  },
  /* Ganzes Projekt lesen, ohne die geladene Dateiliste zu ersetzen (täglicher Lückencheck): liefert { files, folders } */
  async scanAll(onProgress) {
    const files = [], folders = [], queue = [{ id: await this.getRootId(), path: "" }]; let done = 0;
    await this._lauf(queue, async f => {
      let items = []; try { items = await this.items(f.id) || []; } catch (e) { if (!f.path) throw e; console.warn(e); }
      for (const i of items) { if (i.type === "FOLDER") { queue.push({ id: i.id, path: f.path + i.name + "/" }); folders.push({ id: i.id, path: f.path + i.name + "/" }); } else files.push(this._file(i, f)); }
      if (onProgress) onProgress(++done, files.length);
    });
    return { files, folders };
  },

  /* Ordner unter «00_BS-Extensions/Prüfung und Freigabe/…» suchen oder anlegen (names: Unterordner in dieser Reihenfolge) */
  _sub: {}, _subQ: {},
  /* Ordner in einem Ordner suchen oder anlegen. Meldet Trimble Connect beim Anlegen «gibt es schon» (409 DUPLICATE_NAME: ein anderes Fenster oder eine andere Person war schneller),
     wird der vorhandene Ordner genommen. */
  async ordnerIn(parentId, name, create) {
    const such = async () => (await this.items(parentId) || []).find(i => i.type === "FOLDER" && i.name === name) || null;
    let f = await such(); if (f || !create) return f;
    try { return await this.rest("folders", { method: "POST", body: { name, parentId } }); }
    catch (e) { if (e && (e.status === 409 || e.code === "DUPLICATE_NAME")) { for (const p of [0, 600, 1500]) { if (p) await new Promise(r => setTimeout(r, p)); f = await such(); if (f) return f; } } throw e; }
  },
  /* Jeder Ordner wird je Sitzung nur einmal gesucht bzw. angelegt: Gleichzeitige Aufrufe warten auf denselben Vorgang (keine doppelten Ordner, kein «gibt es schon»).
     names: Unterordner im Datenordner (dieser liegt am Standardort oder dort, wohin er in den Einstellungen verschoben wurde). */
  async dataSub(names, create) {
    let cur = await this.dataRoot(create), key = ""; if (!cur) return null;
    for (const name of names || []) {
      key += "/" + name;
      if (!this._sub[key]) {
        const k = key + (create ? "|c" : "|s"), parent = cur.id;
        if (!this._subQ[k]) this._subQ[k] = this.ordnerIn(parent, name, create).finally(() => { delete this._subQ[k]; });
        const f = await this._subQ[k];
        if (!f) return null;
        this._sub[key] = f;
      }
      cur = this._sub[key];
    }
    return cur;
  },
  /* Ordner der Extension: «00_BS-Extensions/Prüfung und Freigabe» oder wohin er verschoben wurde */
  getDataFolder(create) { return this.dataSub([], create); },

  /* ---- Datenordner einstellbar (Einstellungen › Ordner › Datenordner). Er wird über eine Markierungsdatei erkannt, nicht über einen Verweis an festem Ort:
     1) zuletzt bekannter Ordner (je Projekt im Browser gemerkt), sofern die Markierung dort liegt; 2) Standardort; 3) Suche nach der Markierung im Projekt;
     4) nichts gefunden: Standardort (wird beim ersten Schreiben angelegt). ---- */
  MARK: "pruefung-freigabe.datenordner.json", _dr: null, _drFind: null, _drMake: null, _dataPath: "",
  get DATA_STD() { return this.DATA_FOLDER + "/" + this.EXT_FOLDER; },
  get DATA_PATH() { return this._dataPath || this.DATA_STD; },
  _lsKey() { return "pf.daten." + ((this.project && this.project.id) || ""); },
  async dataRoot(create) {
    if (this._dr) return this._dr;
    if (!this._drFind) this._drFind = this.datenFinden();
    let f; try { f = await this._drFind; } catch (e) { this._drFind = null; throw e; }
    if (f) return this._datenSetzen(f);
    if (!create) { this._drFind = null; return null; } /* später nochmals suchen: inzwischen angelegt? */
    if (!this._drMake) this._drMake = (async () => { const a = await this.ordnerIn(await this.getRootId(), this.DATA_FOLDER, true), b = await this.ordnerIn(a.id, this.EXT_FOLDER, true); return { id: b.id, name: b.name || this.EXT_FOLDER, path: this.DATA_STD + "/" }; })().finally(() => { this._drMake = null; });
    return this._datenSetzen(await this._drMake);
  },
  _datenSetzen(f) { if (!this._dr || this._dr.id !== f.id) { this._dr = f; this._sub = Object.assign({}, this._subVor || {}); } this._subVor = null; this._dataPath = String(f.path || this.DATA_STD + "/").replace(/\/+$/, ""); return f; },
  async datenFinden() {
    const root = await this.getRootId(); this.datenHinweis = "";
    /* 1) zuletzt bekannter Ort (nur nach einem Verschieben gemerkt) */
    let ls = null; try { ls = JSON.parse(localStorage.getItem(this._lsKey()) || "null"); } catch (e) { /* ohne Merker */ }
    if (ls && ls.id) {
      try { if ((await this.items(ls.id) || []).some(i => i.type !== "FOLDER" && i.name === this.MARK)) { const p = await this.folderPath(ls.id); return { id: ls.id, path: p == null ? ls.path : p }; } }
      catch (e) { if (e && (e.status === 401 || e.status === 0)) throw e; }
      try { localStorage.removeItem(this._lsKey()); } catch (e) { /* egal */ }
    }
    /* 2) Standardort: gilt, wenn dort die Markierung oder Einstellungen liegen */
    const a = await this.ordnerIn(root, this.DATA_FOLDER, false), b = a && await this.ordnerIn(a.id, this.EXT_FOLDER, false);
    const std = b && { id: b.id, name: b.name, path: this.DATA_STD + "/" };
    if (b) { const kids = await this.items(b.id) || [], e = kids.find(i => i.type === "FOLDER" && i.name === "Einstellungen");
      if (e || kids.some(i => i.type !== "FOLDER" && i.name === this.MARK)) { if (e) this._subVor = { "/Einstellungen": e }; return std; } }
    /* 3) Markierung im Projekt suchen (Ebene für Ebene; nach dem ersten Fund wird nur noch die Ebene fertig gelesen) */
    const heute = new Date().toISOString().slice(0, 10); if (ls && ls.keinFund === heute) return std || null; /* heute schon vergeblich gesucht */
    const hits = await this.datenSuchen(root);
    if (hits.length) {
      let best = hits[0];
      if (hits.length > 1) {
        const stand = async h => { try { const e = (await this.items(h.id) || []).find(i => i.type === "FOLDER" && i.name === "Einstellungen"), c = e && (await this.items(e.id) || []).find(i => i.name === "config.json"); return String((c && c.modifiedOn) || ""); } catch (x) { return ""; } };
        for (const h of hits) h.stand = await stand(h);
        best = hits.slice().sort((x, y) => y.stand.localeCompare(x.stand))[0];
        this.datenHinweis = "Im Projekt gibt es " + hits.length + " Datenordner der Extension: " + hits.map(h => "«" + h.path.replace(/\/$/, "") + "»").join(", ") + ". Verwendet wird «" + best.path.replace(/\/$/, "") + "» (neueste Einstellungen). Bitte die übrigen prüfen und entfernen.";
      }
      try { localStorage.setItem(this._lsKey(), JSON.stringify({ id: best.id, path: best.path })); } catch (e) { /* egal */ }
      return { id: best.id, path: best.path };
    }
    try { localStorage.setItem(this._lsKey(), JSON.stringify({ keinFund: heute })); } catch (e) { /* egal */ }
    return std || null;
  },
  async datenSuchen(root) {
    let ebene = [{ id: root, path: "" }], n = 0; const hits = [];
    while (ebene.length && !hits.length) {
      const next = [];
      await this._lauf(ebene.slice(), async f => {
        let items = []; try { items = await this.items(f.id) || []; } catch (e) { if (!f.path) throw e; return; }
        if (f.path && items.some(i => i.type !== "FOLDER" && i.name === this.MARK)) hits.push({ id: f.id, path: f.path });
        for (const i of items) if (i.type === "FOLDER") next.push({ id: i.id, path: f.path + i.name + "/" });
        n++; if (this.onDatenSuche) try { this.onDatenSuche(n); } catch (e) { /* nur Anzeige */ }
      });
      ebene = next;
    }
    return hits;
  },
  /* Datenordner verschieben (Trimble Connect: PATCH folders/{id} mit neuem parentId – die IDs aller Dateien und Ordner bleiben gleich).
     Vorher wird die Markierung abgelegt, damit andere Browser den Ordner am neuen Ort finden. */
  async datenVerschieben(zielId) {
    const d = await this.dataRoot(true), zielPfad = await this.folderPath(zielId);
    if (zielPfad == null) throw new Error("Der Pfad des gewählten Ordners konnte nicht ermittelt werden.");
    if ((zielPfad).startsWith(d.path)) throw new Error("Der Datenordner kann nicht in sich selbst verschoben werden.");
    if ((await this.items(zielId) || []).some(i => i.type === "FOLDER" && i.name === (d.name || this.EXT_FOLDER) && i.id !== d.id)) throw new Error("Im gewählten Ordner gibt es schon einen Ordner «" + (d.name || this.EXT_FOLDER) + "».");
    await this.uploadText(d.id, this.MARK, JSON.stringify({ projekt: (this.project || {}).id || "", version: this.appVersionText ? this.appVersionText() : "", am: new Date().toISOString(), von: (this.user && this.user.email) || "" }, null, 1));
    await this.rest("folders/" + encodeURIComponent(d.id), { method: "PATCH", body: { parentId: zielId } });
    const path = zielPfad + (d.name || this.EXT_FOLDER) + "/";
    this._fo = {}; this._kinder = {}; this._datenSetzen({ id: d.id, name: d.name, path });
    try { localStorage.setItem(this._lsKey(), JSON.stringify({ id: d.id, path })); } catch (e) { /* egal */ }
    return path;
  },
  /* Frühere Ablage «00_Freigabe» (wird nur noch gelesen) */
  async oldFolder() {
    if (this._old === undefined) { try { this._old = (await this.items(await this.getRootId()) || []).find(i => i.type === "FOLDER" && i.name === this.OLD_FOLDER) || null; } catch (e) { this._old = null; } }
    return this._old;
  },
  inData(path) { const p = String(path || ""); return p.startsWith(this.DATA_FOLDER + "/") || p.startsWith(this.OLD_FOLDER + "/") || (!!this._dataPath && p.startsWith(this._dataPath + "/")); },
  /* Einstellungsdateien liegen in «…/Einstellungen»; fehlt die Datei dort, wird die frühere Ablage gelesen */
  async readJson(name) { const r = await this.readJson1(name); if (name === "config.json" && r) this.verBuchst = false; /* Buchstaben sind bei uns Indexe (Abgaben nach der Ausführung), keine Versionen */ return r; },
  async readJson1(name) {
    let hit = null; const f = await this.dataSub(["Einstellungen"], false);
    if (f) hit = (await this.items(f.id)).find(i => i.type !== "FOLDER" && i.name === name);
    if (!hit) { const o = await this.oldFolder(); if (o) hit = (await this.items(o.id)).find(i => i.type !== "FOLDER" && i.name === name); }
    if (!hit) return null;
    const res = await this._fetch(await this.downloadUrl(hit.id), undefined, "GET", "Download «" + name + "»"); if (!res.ok) throw this.fehler(res.status, "GET", "Download «" + name + "»", "");
    return res.json();
  },
  async writeJson(name, obj) {
    const f = await this.dataSub(["Einstellungen"], true);
    return this.uploadText(f.id, name, JSON.stringify(obj, null, 1));
  },
  /* ---- GUID-Listen der Modelle (für die Zuordnung von BCF-Themen über die Bauteile): «…/Guids/<Datei>.<Version>.json», je Datei und Version einmal.
     Geschrieben im Hintergrund, wenn ein Modell ohnehin gelesen wurde (3D-Viewer, Links beim Abgeben). Fehler bleiben still. ---- */
  GUID_DIR: "Guids",
  guidName(fileId, versionId) { const s = x => String(x || "").replace(/[^A-Za-z0-9_-]/g, "_"); return s(fileId) + "." + s(versionId) + ".json"; },
  async guidListSave(fileId, versionId, guids, name) {
    try {
      if (!fileId || !versionId || !guids || !guids.length) return false;
      const n = this.guidName(fileId, versionId); this._guidDone = this._guidDone || new Set(); if (this._guidDone.has(n)) return false; this._guidDone.add(n);
      const f = await this.dataSub([this.GUID_DIR], true); if ((await this.items(f.id) || []).some(i => i.name === n)) return false;
      await this.uploadText(f.id, n, JSON.stringify({ fileId, versionId, name: name || "", zeit: new Date().toISOString(), n: new Set(guids).size, guids: [...new Set(guids.map(String))].join(",") }));
      return true;
    } catch (e) { console.warn("GUID-Liste nicht gespeichert", e); return false; }
  },
  /* Vorhandene Listen: [{ name, itemId, fileKey, versionKey }] (Schlüssel wie guidName) */
  async guidLists() {
    const f = await this.dataSub([this.GUID_DIR], false); if (!f) return [];
    return (await this.items(f.id) || []).map(i => { const m = /^([^.]+)\.([^.]+)\.json$/.exec(i.name || ""); return m && i.type !== "FOLDER" ? { name: i.name, itemId: i.id, fileKey: m[1], versionKey: m[2] } : null; }).filter(Boolean);
  },
  async guidListRead(itemId) {
    const r = await this._fetch(await this.downloadUrl(itemId), undefined, "GET", "GUID-Liste"); if (!r.ok) throw this.fehler(r.status, "GET", "GUID-Liste", "");
    const j = await r.json(); return { fileId: j.fileId, versionId: j.versionId, name: j.name || "", guids: String(j.guids || "").split(",").filter(Boolean) };
  },
  /* GUIDs aus dem Text einer IFC-Datei (Bauteile; Beziehungen, Merkmale und Mengen weggelassen) */
  ifcGuids(text) {
    const out = [], re = /#\d+\s*=\s*(IFC[A-Z0-9_]+)\s*\(\s*'([0-9A-Za-z_$]{22})'/g; let m;
    while ((m = re.exec(text))) if (!/^IFC(REL|PROPERTYSET|ELEMENTQUANTITY|OWNERHISTORY|PROJECT$|SITE$|BUILDING$|BUILDINGSTOREY$|PRESENTATION|STYLEDITEM)/.test(m[1])) out.push(m[2]);
    return out;
  },
  /* Kommentare an einem Objekt (Datei) lesen. null: Schnittstelle nicht vorhanden oder abgelehnt (still überspringen) */
  async commentsOf(objectId, objectType) {
    for (const q of ["comments?objectId=" + encodeURIComponent(objectId) + "&objectType=" + encodeURIComponent(objectType || "FILE"), "comments?objectId=" + encodeURIComponent(objectId)]) {
      try { const r = await this.rest(q); return Array.isArray(r) ? r : (r && (r.items || r.comments || r.data)) || []; }
      catch (e) { if (e && (e.status === 0 || e.status === 401)) throw e; if (![400, 403, 404, 405, 501].some(n => this.istStatus(e, n))) throw e; }
    }
    return null;
  },
  async downloadBytes(fileId, versionId) {
    const res = await this._fetch(await this.downloadUrl(fileId, versionId), undefined, "GET", "Download " + fileId); if (!res.ok) throw this.fehler(res.status, "GET", "Download " + fileId, "");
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
        /* Das Fenster meldet, welcher Zugriff abgelehnt wurde: Ist es auch unserer, wird er neu geholt – sonst genügt unser (neuerer) Zugriff */
        if (path === "extension.requestPermission") { const ab = args && args[1] && args[1].abgelehnt; return reply({ ok: true, result: ab ? await this.neuerZugriff(ab) : await this.getToken() }); }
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
/* tools/projekt.sh ersetzt in Projektkopien diese und die nächste Zeile (Text muss gleich bleiben) */
TC.kanal = /\/stabil\//.test(location.pathname) ? "stabil" : /\/archiv\/v[\d.]+\//.test(location.pathname) ? "archiv" : "test";
TC.kanalText = { stabil: "Stabile Version", test: "Testversion", archiv: "Archivierte Version" }[TC.kanal];
/* Name im Menü von Trimble Connect: Im Testkanal mit «(Test)», damit sich die Kanäle unterscheiden lassen, wenn beide eingebunden sind */
TC.menuTitel = t => t + (TC.kanal === "test" ? " (Test)" : TC.kanal === "archiv" ? " (Archiv)" : "");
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
  Vorschläge: ["Vorschlag", "m"], Einträge: ["Eintrag", "m"], Links: ["Link", "m"], Befunde: ["Befund", "m"], Punkte: ["Punkt", "m"], Rückmeldungen: ["Rückmeldung", "f"], Themen: ["Thema", "n"], "BCF-Themen": ["BCF-Thema", "n"], Kommentare: ["Kommentar", "m"] };
PLUR.verb = { sind: "ist", haben: "hat", werden: "wird", bleiben: "bleibt", betreffen: "betrifft", erfüllen: "erfüllt", waren: "war", liegen: "liegt", fehlen: "fehlt", wurden: "wurde", lassen: "lässt", stehen: "steht", können: "kann" };
PLUR.re = new RegExp("(^|[^\\d.,:/-])1 ((?:[a-zäöü]+ )?)(" + Object.keys(PLUR.eins).join("|") + ")(?![A-Za-zÄÖÜäöüß-])(?: (" + Object.keys(PLUR.verb).join("|") + ")(?![A-Za-zÄÖÜäöüß]))?", "g");
