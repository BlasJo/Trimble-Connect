/* Freigabeprozess: Ereignisprotokoll in «00_BS-Extensions/Prüfung und Freigabe/Protokoll» und daraus berechneter Stand je Modell.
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
  /* Ergebnis einer Prüfung. Gespeichert werden ok / nok; «okb» gibt es nur noch in älteren Einträgen (zählt als akzeptiert). */
  VOTES: { ok: "akzeptiert", okb: "akzeptiert (mit Bemerkungen)", nok: "abgelehnt" },
  /* Wählbare Ergebnisse im Meldeformular */
  VOTE_WAHL: ["ok", "nok"],
  /* Wer muss in einer Stufe prüfen? (stage.modus; ohne Angabe: alle) */
  MODI: { "": "alle eingetragenen Personen", eine: "eine Person genügt" },
  eineStufe(st) { return !!st && st.modus === "eine"; },

  /* ---- Projektmitglieder ---- */
  members: [], isAdmin: false,
  async loadMembers() {
    try { this.members = await TC.rest("projects/" + TC.project.id + "/users", { headers: { Range: "items=0-499" } }) || []; } catch (e) { this.members = []; }
    TC.user = TC.user || {};
    try { const me = await TC.rest("projects/" + TC.project.id + "/users/me"); this.isAdmin = !!me && me.role === "ADMIN"; if (me && me.id) TC.user.id = me.id; } catch (e) { this.isAdmin = false; }
  },
  /* ---- Berechtigungen: Projekt-Admins dürfen immer alles; sonst gemäss Einstellung (alle / nur Admins / gewählte Gruppen und Personen) ---- */
  RIGHTS: { nutzen: ["Extension benutzen (Übersicht sehen, prüfen)", "alle"], verwalten: ["Prüfende zuweisen, Stufen vorzeitig abschliessen, IDS-Fehler akzeptieren", "admin"], kopieren: ["Abgaben: Versionen vormerken und Dokumente abgeben (in den Ordner der Abgabe kopieren)", "admin"], ansichten: ["Ansichten «Auswertung», «Termine» und «Personen» nutzen", "admin"], extra: ["Ablage-Hinweise «Nicht im Modellplan» sehen", "alle"], dup: ["Ablage-Hinweise «Doppelablagen» sehen", "alle"], loeschen: ["Doppelablagen löschen", "admin"], einstellungen: ["Reiter «Einstellungen» sehen und Einstellungen ändern", "admin"], kollision: ["Kollisionsregeln bearbeiten (Einstellungen › Kollisionsprüfung)", "admin"],
    superadmin: ["Super Admin: Stufen überspringen, Modell direkt freigeben, Prüfungen und Stufen rückgängig machen", "auswahl"] },
  groups: [], can: { nutzen: true, verwalten: false, kopieren: false, ansichten: false, extra: true, dup: true, loeschen: false, einstellungen: false, kollision: false, superadmin: false }, _groupUsers: {},
  rightOf(cfg, key) { const r = (cfg.rechte || {})[key] || {}; return { modus: r.modus || this.RIGHTS[key][1], gruppen: r.gruppen || [], personen: r.personen || [] }; },
  async loadGroups() { try { this.groups = await TC.rest("groups?projectId=" + encodeURIComponent(TC.project.id)) || []; } catch (e) { this.groups = []; } return this.groups; },
  async groupUsers(id) {
    if (!this._groupUsers[id]) { try { this._groupUsers[id] = (await TC.rest("groups/" + encodeURIComponent(id) + "/users") || []).map(u => u.id); } catch (e) { this._groupUsers[id] = []; } }
    return this._groupUsers[id];
  },
  /* ---- Testmodus: fiktive Personen aus den Einstellungen als Mitglieder führen; ein Super Admin kann in ihrem Namen handeln ---- */
  realId: null,
  isTest(id) { return /^T\d+$/.test(String(id)); },
  applyTest(cfg) {
    if (!this.realId) this.realId = TC.user.id;
    for (let i = this.members.length - 1; i >= 0; i--) if (this.members[i].test) this.members.splice(i, 1);
    const t = cfg.test || {}; if (t.an) for (const p of t.personen || []) this.members.push({ id: p.id, firstName: "", lastName: p.name + " (Test)", email: "", test: true });
    if (!t.an || !this.members.some(m => m.id === TC.user.id)) TC.user.id = this.realId; // Testperson gibt es nicht mehr: wieder als man selbst
  },
  actAs(id) { TC.user.id = id && this.isTest(id) && this.can.superadmin ? id : this.realId; },
  /* Auswahl «handeln als» (nur für Super Admins, nur bei eingeschaltetem Testmodus) */
  testBar(cfg) {
    const t = cfg.test || {}; if (!t.an || !this.can.superadmin || !(t.personen || []).length) return "";
    const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    return '<b>Testmodus</b> · handeln als <select id="actAs" aria-label="Handeln als"><option value="">ich selbst</option>' + t.personen.map(p => '<option value="' + esc(p.id) + '"' + (TC.user.id === p.id ? " selected" : "") + '>' + esc(p.name) + ' (Test)</option>').join("") + '</select> <span class="small">Aufgaben und BCF-Zuweisungen an Testpersonen entfallen.</span>';
  },
  /* ---- Einrichtungsmodus: cfg.zustand = "einrichtung" | "aktiv" (ohne Angabe: aktiv – bestehende Projekte laufen unverändert weiter; ein neues Projekt ohne config.json beginnt in der Einrichtung).
     In der Einrichtung sehen nur Administratoren (und die «Einrichtenden») die Extension, und nichts wirkt nach aussen: keine Aufgaben, Kommentare, Kennungen, Kopien und BCF-Themen.
     Die Sperre sitzt hier zentral: die Funktionen, die nach aussen schreiben, fragen aussen(); zusätzlich weist TC.rest und BCF.call jede schreibende Anfrage an Aufgaben,
     Kommentare, Kennungen und Kopien ab (Netz unter dem Netz). Protokolleinträge und Einstellungen werden weiter gespeichert. ---- */
  einrichtung: false, startTs: 0, EINR_AB: "ab Start möglich",
  zustandOf(cfg) { return cfg && cfg.zustand === "einrichtung" ? "einrichtung" : "aktiv"; },
  setZustand(cfg) {
    this.einrichtung = this.zustandOf(cfg) === "einrichtung"; const g = cfg && cfg.gestartet; this.startTs = (g && Date.parse(g.am)) || 0;
    if (typeof TC !== "undefined") TC.aussenSperre = this.einrichtung ? was => this.aussen(was) : null;
    if (typeof BCF !== "undefined") BCF.aussenSperre = TC.aussenSperre;
  },
  /* Darf jetzt nach aussen gewirkt werden? In der Einrichtung nein: festhalten (Konsole) und false */
  aussen(was) { if (!this.einrichtung) return true; console.info("Einrichtung – nicht ausgeführt: " + was + " (" + this.EINR_AB + ")"); return false; },
  einrFehler(was) { const e = new Error((was ? was + ": " : "") + "Die Extension ist noch in der Einrichtung – " + this.EINR_AB + "."); e.einr = true; return e; },
  /* Wer sieht die Extension in der Einrichtung? Projekt-Administratoren, Super Admins, wer die Einstellungen ändern darf, und die Einrichtenden */
  einrZugang(cfg) { const me = this.realId || (TC.user || {}).id; return !!(this.isAdmin || this.can.superadmin || this.can.einstellungen || ((cfg && cfg.einrichtende) || []).includes(me)); },
  /* Melden in der Einrichtung: nur im Namen einer Testperson (Testmodus) */
  einrMelden() { return !this.einrichtung || this.isTest((TC.user || {}).id); },
  /* Seite für alle ohne Zugang, solange die Extension eingerichtet wird (Projekt-Extension und Panel im 3D-Viewer) */
  einrSeite(titel) {
    const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), adm = this.einrAdmins();
    return '<h1>' + titel + '</h1><div class="einrpage" role="status"><p class="einrpic" aria-hidden="true">⚙</p><h2>Die Extension wird eingerichtet.</h2><p>Sobald sie startet, siehst du hier deine Prüfaufgaben.</p>' +
      (adm.length ? '<p class="mut small">Bei Fragen: ' + adm.slice(0, 6).map(esc).join(", ") + (adm.length > 6 ? " …" : "") + '</p>' : '<p class="mut small">Bei Fragen hilft die Projektadministration.</p>') + '</div>';
  },
  einrAdmins() { return this.members.filter(m => !m.test && (m.role === "ADMIN" || m.projectRole === "ADMIN")).map(m => this.nameOf(m.id)); },
  async loadRights(cfg) {
    this.applyTest(cfg);
    const me = this.realId;
    for (const key of Object.keys(this.RIGHTS)) {
      const r = this.rightOf(cfg, key); let ok = r.modus === "alle" || (this.isAdmin && (key !== "superadmin" || r.modus === "admin")); // Super Admin gilt nur für ausdrücklich Gewählte
      if (!ok && r.modus === "auswahl") { ok = r.personen.includes(me); for (const g of r.gruppen) if (!ok) ok = (await this.groupUsers(g)).includes(me); }
      this.can[key] = ok;
    }
    return this.can;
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

  /* Der Protokollordner wird je Sitzung nur einmal gesucht bzw. angelegt: Gleichzeitige Einträge (z. B. mehrere Dokumente als Bestand) warten auf denselben Vorgang,
     statt den Ordner mehrfach anzulegen (sonst «gibt es schon», HTTP 409). */
  async getFolder(create) {
    if (this.folder) return this.folder;
    const k = create ? "_gfC" : "_gfS";
    if (!this[k]) this[k] = (async () => { const data = await TC.getDataFolder(create); return data ? TC.ordnerIn(data.id, this.FOLDER, create) : null; })().finally(() => { this[k] = null; });
    const f = await this[k]; if (f && !this.folder) this.folder = f;
    return this.folder || null;
  },
  async load() {
    const f = await this.getFolder(false);
    let items = f ? await TC.items(f.id) || [] : [];
    /* Protokoll aus der früheren Ablage «00_Freigabe/Protokoll» weiterhin mitlesen (ändert sich nicht mehr, darum nur einmal je Sitzung gelesen) */
    if (!this._alt) { try { const o = await TC.oldFolder(), of = o && (await TC.items(o.id) || []).find(i => i.type === "FOLDER" && i.name === this.FOLDER); this._alt = of ? await TC.items(of.id) || [] : []; } catch (e) { console.warn("Altes Protokoll nicht lesbar", e); } }
    if (this._alt) items = items.concat(this._alt);
    const evs = items.map(i => this.parseName(i)).filter(Boolean), da = new Set(evs.map(e => e.name));
    /* Schon gelesene Inhalte bleiben erhalten (ein Eintrag ändert sich nie): sonst gingen sie bei jedem Neulesen verloren, und z. B. die Kollisionsprüfung gälte danach fälschlich als «veraltet» */
    { const alt = new Map(); for (const e of this.events) if (e.content && e.name) alt.set(e.name, e.content); if (alt.size) for (const e of evs) { const c = alt.get(e.name); if (c) e.content = c; } }
    /* Eben geschriebene Einträge, die Trimble Connect noch nicht auflistet, bleiben erhalten */
    for (const [n, e] of this._pend) { if (da.has(n) || (!e.pending && Date.now() - e.ts > 300000)) this._pend.delete(n); else evs.push(e); }
    /* Probe-Einträge von Testpersonen aus der Zeit vor dem Start (Einrichtung) zählen nicht: Der echte Ablauf beginnt beim Start sauber. Die Dateien bleiben im Protokoll. */
    this.events = evs.filter(e => !(this.startTs && e.ts < this.startTs && this.isTest(e.user))).sort((a, b) => a.ts - b.ts);
    return this.events;
  },
  /* Protokoll lesen, wenn der letzte Stand älter ist als maxAlter (ms): Ein eben begonnenes oder eben beendetes Lesen wird mitbenutzt. Damit kann das Lesen schon beim Klick
     beginnen (gleichzeitig mit den Rückfragen vor dem Melden), statt erst danach – ohne dass mit einem alten Stand gespeichert wird. */
  loadFrisch(maxAlter) {
    const l = this._lf; if (l && (l.laeuft || Date.now() - l.ts <= (maxAlter || 0))) return l.p;
    const x = { laeuft: true, ts: 0 }; x.p = this.load().then(r => { x.laeuft = false; x.ts = Date.now(); return r; }, e => { x.laeuft = false; if (this._lf === x) this._lf = null; throw e; });
    this._lf = x; return x.p;
  },
  /* ---- Arbeiten im Hintergrund: Der Klick ist bestätigt, sobald der Eintrag übertragen ist; Aufgaben, Kennungen und Listen folgen danach.
     Unten rechts steht, was noch läuft; Fehler bleiben stehen, bis sie geschlossen werden. ---- */
  _pend: new Map(), _bg: { n: 0, errs: [], wait: [] }, onBgIdle: null,
  bg(label, fn) {
    const b = this._bg; b.n++; this.bgShow();
    return Promise.resolve().then(fn).catch(e => { console.warn("Hintergrund: " + label, e); b.errs.push(label + ": " + String((e && e.message) || e).slice(0, 300)); })
      .then(() => { b.n--; this.bgShow(); if (!b.n) { for (const r of b.wait.splice(0)) r(); try { if (this.onBgIdle) this.onBgIdle(); } catch (e) { console.warn(e); } } });
  },
  bgIdle() { return this._bg.n ? new Promise(r => this._bg.wait.push(r)) : Promise.resolve(); },
  bgShow() {
    if (typeof document === "undefined" || !document.body) return; const b = this._bg;
    /* Solange etwas läuft oder ein Fehler steht, wird die Anzeige jede Sekunde nachgeführt: Schliesst ein Fenster oder wird eines entfernt, in dem die Meldung gerade stand,
       ginge sie sonst mit ihm verloren. */
    if ((b.n || b.errs.length) && !this._bgTick) this._bgTick = setInterval(() => { if (!this._bg.n && !this._bg.errs.length) { clearInterval(this._bgTick); this._bgTick = null; } this.bgShow(); }, 1000);
    let el = document.getElementById("bgInfo");
    if (!el) { el = document.createElement("div"); el.id = "bgInfo"; el.setAttribute("role", "status"); el.style.cssText = "position:fixed;right:10px;bottom:10px;z-index:2147483000;max-width:min(420px,92vw);font:13px/1.4 system-ui,sans-serif;display:flex;flex-direction:column;gap:6px;align-items:flex-end";
      (document.querySelector("dialog[open]") || document.body).appendChild(el);
      el.addEventListener("click", e => { if (e.target.closest("[data-bgx]")) { b.errs.length = 0; this.bgShow(); } });
      if (!this._bgUnload) { this._bgUnload = true; window.addEventListener("beforeunload", e => { if (this._bg.n) { e.preventDefault(); e.returnValue = ""; } }); } }
    /* über einem offenen Fenster sichtbar bleiben */
    const top = [...document.querySelectorAll("dialog[open]")].filter(d => d.isConnected).pop() || document.body; if (el.parentNode !== top) top.appendChild(el);
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const neu = (b.n ? '<div style="background:#1f2937;color:#fff;border-radius:6px;padding:6px 10px;box-shadow:0 2px 8px rgba(0,0,0,.25)">Wird im Hintergrund nachgeführt … (' + b.n + ')</div>' : "") +
      (b.errs.length ? '<div style="background:#fff;color:#7f1d1d;border:1px solid #b91c1c;border-radius:6px;padding:8px 10px;box-shadow:0 2px 8px rgba(0,0,0,.25)"><b>Im Hintergrund nicht gelungen</b><ul style="margin:4px 0;padding-left:18px">' + b.errs.map(x => "<li>" + esc(x) + "</li>").join("") + '</ul><button data-bgx="1">Schliessen</button></div>' : "");
    if (el._h !== neu) { el.innerHTML = neu; el._h = neu; }
    el.hidden = !b.n && !b.errs.length;
  },
  /* Eintrag ins Protokoll. Standard: zurück, sobald der Inhalt übertragen ist; die Bestätigung von Trimble Connect folgt im Hintergrund.
     opt.wait: erst zurück, wenn andere den Eintrag sehen (für die Sperre beim Abgeben).
     Sichere Einträge (SICHER: Abgeben, Übersteuern; oder opt.sicher): erst zurück, wenn Trimble Connect den Eintrag bestätigt hat UND die Datei im Protokollordner
     gelistet ist. Sonst wird einmal neu geschrieben; gelingt auch das nicht, gibt es einen Fehler – der Eintrag gilt dann als nicht gespeichert und erscheint nirgends.
     «Prüfung melden» (vote) wartet nur die Bestätigung ab (opt.wait): Das Nachsehen im Protokollordner läuft danach im Hintergrund (nachsehen); fehlt der Eintrag, wird er einmal
     neu geschrieben, und gelingt das nicht, erscheint eine bleibende rote Meldung mit dem Namen des Dokuments (onVerlust). */
  SICHER: new Set(["adone", "alink", "arest", "ovr"]), PRUEF_PAUSEN: [0, 700, 1500, 3000],
  /* Meldung, wenn ein schon bestätigter Eintrag im Hintergrund doch fehlt: onVerlust(text) zeigt sie an (Projekt-Extension: bleibende Meldung oben) und gibt true zurück; sonst steht sie unten rechts. */
  onVerlust: null,
  /* Ist die Datei im Protokollordner gelistet? Ein paar Versuche mit kurzer Pause (Trimble Connect listet neue Dateien manchmal erst nach einem Moment). */
  async gelistet(folderId, name, kurz) {
    for (const p of kurz ? this.PRUEF_PAUSEN.slice(0, 2) : this.PRUEF_PAUSEN) {
      if (p) await new Promise(r => setTimeout(r, p));
      try { if ((await TC.items(folderId) || []).some(x => x.name === name)) return true; } catch (e) { console.warn("Protokoll prüfen", e); }
    }
    return false;
  },
  /* Bestätigung abwarten und nachsehen; wenn nötig einmal neu schreiben. Ergebnis: Antwort von Trimble Connect. Wirft, wenn der Eintrag nicht ankommt. */
  async sichern(folderId, name, body, fertig, was) {
    let r = null, grund = "";
    try { r = await fertig; } catch (e) { grund = String((e && e.message) || e); }
    /* nach einer bestätigten Übertragung geduldig nachsehen; nach einem gemeldeten Fehler nur kurz, dann gleich neu schreiben */
    if (await this.gelistet(folderId, name, !!grund)) return r;
    console.warn("Protokoll: «" + name + "» ist nicht gelistet" + (grund ? " (" + grund + ")" : "") + " – wird neu geschrieben");
    try { r = await (await TC.uploadTextFast(folderId, name, body)).fertig; grund = ""; } catch (e) { grund = String((e && e.message) || e); }
    if (await this.gelistet(folderId, name, !!grund)) return r;
    throw new Error("Nicht gespeichert: Der Eintrag «" + was + "» ist in Trimble Connect nicht angekommen, auch nicht beim zweiten Versuch" + (grund ? " (" + grund.slice(0, 120) + ")" : " (die Datei erscheint nicht im Protokollordner)") + ". Bitte die Ansicht aktualisieren und den Schritt wiederholen.");
  },
  async write(ev, content, opt) {
    const f = await this.getFolder(true), now = new Date(), sicher = !!((opt && opt.sicher) || this.SICHER.has(ev.type));
    const name = [this.stamp(now), ev.fileId, ev.versionId, ev.stage, ev.type, ev.value || "x", TC.user.id, "json"].join(".");
    const body = JSON.stringify(Object.assign({ zeit: now.toISOString(), von: TC.user.email }, this.realId && TC.user.id !== this.realId ? { test: true, ausgefuehrtVon: this.nameOf(this.realId) } : {}, content || {}), null, 1), was = (content && content.datei ? content.datei + " · " : "") + (this.WAS[ev.type] || ev.type);
    let up; try { up = await TC.uploadTextFast(f.id, name, body); }
    catch (x) { if (TC.istStatus(x, 403)) throw new Error("Trimble Connect hat das Speichern im Ordner der Extension abgelehnt («" + TC.DATA_PATH + "/" + this.FOLDER + "», Ordner-ID " + f.id + ", Projekt «" + ((TC.project || {}).name || "?") + "», angemeldet als " + ((TC.user || {}).email || "?") + "). Es wurde nichts gespeichert. Meist fehlt dem Konto das Schreibrecht in diesem Ordner. (" + TC.uhr() + " Uhr)"); throw x; }
    const e = { ts: now.getTime(), fileId: ev.fileId, versionId: ev.versionId, stage: ev.stage, type: ev.type, value: ev.value || "x", user: TC.user.id, itemId: null, name, content: content || {}, pending: true };
    const idOf = r => (r && (r.fileId || (r.file && r.file.id))) || null;
    if (sicher) {
      /* Erst nach Bestätigung und Kontrolle gilt der Eintrag: vorher zeigt ihn die Oberfläche nicht */
      const r = await this.sichern(f.id, name, body, up.fertig, was);
      e.itemId = idOf(r); e.pending = false; this.events.push(e); this._pend.set(name, e);
      return e;
    }
    this.events.push(e); this._pend.set(name, e);
    /* Schneller Eintrag: Scheitert die Bestätigung, wird im Hintergrund nachgesehen und einmal neu geschrieben; erst danach gilt er als verloren (rote Meldung unten rechts) */
    const fin = up.fertig.then(r => { e.itemId = idOf(r); e.pending = false; this.nachsehen(f.id, { name, body, e, was }); },
      err => this.sichern(f.id, name, body, Promise.reject(err), was).then(r => { e.itemId = idOf(r); e.pending = false; },
        x => { this._pend.delete(name); const i = this.events.indexOf(e); if (i >= 0) this.events.splice(i, 1); throw x; }));
    if (opt && opt.wait) await fin; else this.bg("Protokoll", () => fin);
    return e;
  },
  /* Schnelle Einträge werden nachträglich still kontrolliert: Kurz nach dem Schreiben wird der Protokollordner einmal gelesen (für alle eben geschriebenen Einträge gemeinsam).
     Fehlt ein Eintrag, obwohl Trimble Connect ihn bestätigt hat, wird er einmal neu geschrieben; gelingt das nicht, erscheint unten rechts die rote Meldung und der Eintrag gilt nicht mehr. */
  _chk: [], _chkT: null, PRUEF_WARTEN: 2500,
  nachsehen(folderId, x) {
    this._chk.push(x); if (this._chkT) return;
    this._chkT = setTimeout(() => { this._chkT = null; const l = this._chk.splice(0); this._chkLauf = this.nachsehenLauf(folderId, l).catch(err => { console.warn("Protokoll prüfen", err); const text = String((err && err.message) || err).slice(0, 500); let gezeigt = false; try { gezeigt = !!(this.onVerlust && this.onVerlust(text)); } catch (e2) { console.warn(e2); }
      if (!gezeigt) { this._bg.errs.push("Protokoll: " + text.slice(0, 400)); this.bgShow(); } try { if (this.onBgIdle && !this._bg.n) this.onBgIdle(); } catch (e2) { console.warn(e2); } }); }, this.PRUEF_WARTEN);
  },
  async nachsehenLauf(folderId, l) {
    let fehlt = l;
    let gelesen = false;
    for (const p of this.PRUEF_PAUSEN) {
      if (!fehlt.length) break; if (p) await new Promise(r => setTimeout(r, p));
      try { const da = new Set((await TC.items(folderId) || []).map(x => x.name)); gelesen = true; fehlt = fehlt.filter(x => !da.has(x.name)); } catch (e) { console.warn("Protokoll prüfen", e); }
    }
    if (!gelesen) return; /* Ordner nicht lesbar: keine Aussage */
    const weg = [];
    for (const x of fehlt) {
      let ok = false; try { const r = await (await TC.uploadTextFast(folderId, x.name, x.body)).fertig; ok = await this.gelistet(folderId, x.name); if (ok && !x.e.itemId) x.e.itemId = (r && (r.fileId || (r.file && r.file.id))) || null; } catch (e) { console.warn("Protokoll neu schreiben", e); }
      if (!ok) { this._pend.delete(x.name); const i = this.events.indexOf(x.e); if (i >= 0) this.events.splice(i, 1); weg.push(x.was); }
    }
    if (weg.length) throw new Error("Nicht gespeichert: " + weg.map(w => "«" + w + "»").join(", ") + (weg.length === 1 ? " ist" : " sind") + " in Trimble Connect nicht angekommen, auch nicht beim zweiten Versuch (die Datei erscheint nicht im Protokollordner). Bitte die Ansicht aktualisieren und den Schritt wiederholen.");
  },
  /* Bezeichnung eines Eintrags in Fehlermeldungen */
  WAS: { adone: "Abgabe", alink: "Links nachliefern", arest: "Wiederherstellen", ovr: "Übersteuern", vote: "Prüfung melden", close: "Stufe abschliessen", undo: "Zurücksetzen", notify: "Benachrichtigung", arel: "Freigabe für die Abgabe", asub: "Einreichen", apin: "Vormerken", afor: "Abgabe wählen", askip: "Aus Paket nehmen", alock: "Abgeben beginnen", best: "Bestand", alauf: "Prüfung läuft für die Abgabe", aum: "Andere Abgabe", bcf: "BCF-Thema festhalten", bcfneu: "Neue Rückmeldung melden", bcfok: "Rückmeldung erledigt", bcfzu: "Aufgaben zur Rückmeldung schliessen", start: "Extension gestartet", pause: "Extension pausiert" },
  /* Inhalt eines Eintrags lesen (einmal, dann gemerkt). Ist die Datei im Moment nicht lesbar – Trimble Connect lehnt das Lesen frischer Dateien anfangs mit HTTP 403 ab –,
     wird NICHTS gemerkt: Das Ergebnis ist dann ein leerer Inhalt nur für diesen Aufruf, und später wird nochmals gelesen (frühestens nach einigen Sekunden, damit ein Fenster
     mit vielen Einträgen Trimble Connect nicht bestürmt). ohneInhalt(ev) sagt, ob die Einzelheiten noch fehlen. Nur «gibt es nicht» (404) und unlesbarer Inhalt gelten endgültig als leer. */
  LEER_PAUSE: 8000,
  async content(ev) {
    if (ev.content) return ev.content;
    if (ev._lade) return ev._lade;
    if (ev._leerBis && Date.now() < ev._leerBis) return {};
    ev._lade = (async () => {
      try {
        if (!ev.itemId) throw new Error("Eintrag ist noch nicht bestätigt");
        const r = await fetch(await TC.downloadUrl(ev.itemId));
        if (r.ok) { try { ev.content = await r.json(); } catch (e) { ev.content = {}; } ev._leer = 0; return ev.content; }
        if (r.status === 404) { ev.content = {}; return ev.content; }
        throw new Error("Inhalt nicht lesbar (HTTP " + r.status + ")");
      } catch (e) {
        if (TC.istStatus(e, 404)) { ev.content = {}; return ev.content; }
        ev._leer = (ev._leer || 0) + 1; ev._leerBis = Date.now() + Math.min(60000, this.LEER_PAUSE * ev._leer); return {};
      } finally { ev._lade = null; }
    })();
    return ev._lade;
  },
  ohneInhalt(ev) { return !!ev && !ev.content && !!ev._leer; },
  OHNE_INHALT: "Einzelheiten noch nicht verfügbar",

  /* Kürzel aus dem Modellplan: «Pira/Log», «(Fur)» -> ["Pira", "Log"], ["Fur"] */
  kuerzel(text) { return String(text || "").split(/[\/,;]+/).map(s => s.replace(/[()]/g, "").trim()).filter(s => /[A-Za-zÀ-ÿ]/.test(s)); },
  /* Stufen des Prozesses «Standard» (cfg.stufen). Für ein bestimmtes Dokument gelten die Stufen seines Prozesses: stagesFor / docStages */
  stages(cfg) { return cfg.stufen && cfg.stufen.length ? cfg.stufen : this.DEFAULT_STAGES; },
  /* ---- Mehrere Prüfprozesse ----
     cfg.prozesse = [{ key, name, regel: [{ spalte, op, wert }, …], stufen: [Stufen wie cfg.stufen] }]; cfg.stufen bleibt der Prozess «Standard».
     Die Prozesse werden der Reihe nach geprüft: Der erste, dessen Regel zutrifft (alle Bedingungen), gilt; trifft keiner zu, gilt «Standard».
     spalte: Titel einer Modellplan-Spalte · "@art" = Dokumentart · "@datei" = Dateiname; op: enthält | ist | beginnt mit (Gross-/Kleinschreibung egal).
     Eine Bedingung ohne Wert trifft nie zu (halb ausgefüllte Regel wirkt nicht). Ohne cfg.prozesse läuft alles wie bisher.
     Die Schlüssel der Stufen sind über alle Prozesse eindeutig (z. B. "p1s1"), damit jedes Ereignis im Protokoll genau einer Stufe gehört.
     Kommt ein Dokument später in einen anderen Prozess (Regel neu oder geändert), zählen seine bisherigen Meldungen nicht mehr – sie gehören zu
     Stufen des alten Prozesses: Die Prüfung beginnt im neuen Prozess bei dessen erster Stufe. Kommt es zurück, zählen die alten Meldungen wieder. */
  STD_PROZESS: "Standard",
  REGEL_OPS: ["enthält", "ist", "beginnt mit"],
  REGEL_SPALTEN: { "@art": "Dokumentart", "@datei": "Dateiname" },
  prozesse(cfg) { return (cfg && Array.isArray(cfg.prozesse) ? cfg.prozesse : []).filter(p => p && p.key && Array.isArray(p.stufen)); },
  regelOf(p) { const r = p && p.regel; return (Array.isArray(r) ? r : r ? [r] : []).filter(c => c && c.spalte); },
  regelWert(row, spalte) { return spalte === "@art" ? row.art || "Modell" : spalte === "@datei" ? String(row.datei || "") : String((row.raw || {})[spalte] ?? ""); },
  regelTrifft(p, row) {
    const l = this.regelOf(p); if (!l.length || !row) return false;
    return l.every(c => { const w = String(c.wert ?? "").trim().toLowerCase(); if (!w) return false; const v = this.regelWert(row, c.spalte).trim().toLowerCase();
      return c.op === "ist" ? v === w : c.op === "beginnt mit" ? v.startsWith(w) : v.includes(w); });
  },
  /* Prüfprozess eines Dokuments: { key, name, stufen, std } – «Standard» hat key "".
     Ein Prozess ohne Stufe für die Dokumentart des Dokuments gilt für dieses nicht (z. B. Prozess nur für Modelle: Pläne laufen im Standard). */
  procOf(cfg, row) { const art = (row && row.art) || "Modell"; for (const p of this.prozesse(cfg)) if (p.stufen.some(s => !s.arten || !s.arten.length || s.arten.includes(art)) && this.regelTrifft(p, row)) return p; return { key: "", name: this.STD_PROZESS, std: true, stufen: this.stages(cfg) }; },
  stagesFor(cfg, row) { return this.procOf(cfg, row).stufen; },
  /* Stufen, die ein Dokument durchläuft: Prozess des Dokuments, davon jene für seine Dokumentart */
  docStages(cfg, row) { return this.stagesFor(cfg, row).filter(s => !s.arten || !s.arten.length || s.arten.includes(row.art || "Modell")); },
  /* Alle Stufen aller Prozesse (Namen für Kennungen, Stufe zu einem Schlüssel im Verlauf) */
  allStages(cfg) { return this.stages(cfg).concat(...this.prozesse(cfg).map(p => p.stufen)); },
  stageByKey(cfg, key) { return this.allStages(cfg).find(s => s.key === key) || null; },
  /* Name einer Stufe; bei mehreren Prozessen mit dem Namen des Prozesses davor («Bewehrung › Fachprüfung») */
  stageLabel(cfg, st) { const pz = this.prozesse(cfg); if (!pz.length || !st) return st ? st.name : ""; const p = pz.find(x => x.stufen.includes(st)); return (p ? p.name || "Prozess" : this.STD_PROZESS) + " › " + st.name; },
  neuerStufenKey(cfg, prefix) { const all = this.allStages(cfg); let n = 1; while (all.some(s => s.key === (prefix || "s") + n)) n++; return (prefix || "s") + n; },

  /* Text der Modellplan-Spalte, aus der eine Stufe ihre Prüfenden nimmt ("" = keine Spalte, nur manuelle Zuweisung) */
  /* Je Dokumentart können eigene Personen gelten (stage.artP[Art] = { rolle, personen }); sonst der Standard der Stufe */
  stageFor(stage, art) { return (stage.artP || {})[art || "Modell"] || stage; },
  artenOf(stage) { return stage.arten && stage.arten.length ? stage.arten : ["Modell", "Plan", "Liste", "Dokument"]; },
  stageText(row, stage) {
    const r = this.stageFor(stage, row.art).rolle || "";
    if (r === "Z") return row.z; if (r === "ING") return row.ing;
    return r.startsWith("col:") ? ((row.raw || {})[r.slice(4)] || "") : "";
  },
  /* Manuell zugewiesene Prüfende: beliebig viele unabhängige Listen, jede mit beliebig vielen Ebenen (Modellplan-Spalten).
     cfg.zuw = [{ cols: [Spalte, …], map: { "Wert1": {Stufe: [Personen]}, "Wert1|Wert2": … } }, …]. Ältere Formen gelten weiter. */
  zuwLists(cfg) {
    const z = cfg.zuw; if (Array.isArray(z)) return z;
    return z ? [{ cols: [z.a, z.b].filter(Boolean), map: z.map || {} }] : [];
  },
  /* Prüfende je Objekt und Dokumentart: cfg.zuwArt[Art] = { cols: [Spalte, …], map: { "Wert": {Stufe: [Personen]}, "Wert|Wert2": … } }.
     Der tiefste Eintrag mit Personen gilt und ERSETZT die Grundeinstellung der Stufe. */
  zuwArtPersons(cfg, row, key) {
    const l = (cfg.zuwArt || {})[row.art || "Modell"]; if (!l) return [];
    let id = "", best = [];
    for (const c of l.cols || []) { const v = (row.raw || {})[c] || ""; if (!v) break; id = id ? id + "|" + v : v; const p = ((l.map || {})[id] || {})[key] || []; if (p.length) best = p; }
    return best;
  },
  /* Einstellungen in die Form «je Dokumentart» bringen (ältere Einstellungen werden übernommen). cols = Spaltentitel des Modellplans */
  norm(cfg, cols) {
    if (!cfg) return cfg;
    if (!cfg.stufen || !cfg.stufen.length) cfg.stufen = JSON.parse(JSON.stringify(this.DEFAULT_STAGES));
    if (!cfg.zuwArt) {
      let lists; const has = m => m && Object.keys(m).length, col = f => (cols || []).find(f) || "";
      if (cfg.zuw) lists = this.zuwLists(cfg);
      else if (has(cfg.objekt) || has(cfg.fach)) {
        if (!cols) return cfg; // ohne Modellplan lassen sich die alten Zuweisungen keiner Spalte zuordnen
        const ca = col(t => t.toLowerCase() === "objekt"), cb = col(t => t.toLowerCase().startsWith("fachbereich"));
        lists = [{ cols: [ca, ca ? cb : ""].filter(Boolean), map: Object.assign({}, cfg.objekt || {}, cfg.fach || {}) }];
      } else lists = [];
      const first = lists[0] || { cols: [], map: {} };
      cfg.zuwArt = {};
      for (const a of ["Modell", "Plan", "Liste", "Dokument"]) cfg.zuwArt[a] = JSON.parse(JSON.stringify({ cols: first.cols || [], map: first.map || {} }));
      cfg.zuw = lists.slice(1);
    }
    for (const p of Array.isArray(cfg.prozesse) ? cfg.prozesse : []) if (p && !Array.isArray(p.stufen)) p.stufen = [];
    for (const st of this.allStages(cfg)) { st.artP = st.artP || {}; for (const a of this.artenOf(st)) if (!st.artP[a]) st.artP[a] = { rolle: st.rolle || "", personen: (st.personen || []).slice() }; }
    return cfg;
  },
  zuwPersons(cfg, row, key) {
    const get = (m, id) => ((m || {})[id] || {})[key] || [];
    if (!cfg.zuw) return get(cfg.objekt, row.objekt).concat(get(cfg.fach, row.objekt + "|" + row.fach));
    const out = [];
    for (const l of this.zuwLists(cfg)) { let id = ""; for (const c of l.cols) { const v = (row.raw || {})[c] || ""; if (!v) break; id = id ? id + "|" + v : v; out.push(...get(l.map, id)); } }
    return out;
  },
  /* Zugewiesene Personen einer Stufe für ein Modell */
  persons(cfg, row, stage) {
    const over = ((cfg.modell || {})[row.datei.toLowerCase()] || {})[stage.key];
    if (over && over.length) return [...new Set(over)];
    const out = [], obj = this.zuwArtPersons(cfg, row, stage.key);
    if (obj.length) out.push(...obj); // eigens für dieses Objekt festgelegt: ersetzt die Grundeinstellung
    else { for (const k of this.kuerzel(this.stageText(row, stage))) { const id = (cfg.kuerzel || {})[k]; if (id) out.push(id); } out.push(...(this.stageFor(stage, row.art).personen || [])); }
    out.push(...this.zuwPersons(cfg, row, stage.key));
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
  /* Ergebnis einer Stufe als Farbe: g = akzeptiert, o = akzeptiert (mit Bemerkungen, ältere Einträge), r = zurückgewiesen, c = läuft, "" = offen */
  stageKind(st, isCur) {
    const vals = Object.values(st.votes).map(v => v.value);
    /* Bestand (vor Einführung übernommen): eigenes, graues Zeichen – nicht «geprüft» */
    if (st.bestand) return "b";
    /* Ohne eine einzige Prüfung abgeschlossen (übersteuert): eigenes Zeichen, damit es nicht wie «geprüft» aussieht */
    if (st.complete && st.closedBy && !vals.length) return "w";
    if (st.complete) return st.result === "nok" ? "r" : (vals.includes("okb") ? "o" : "g");
    return isCur ? "c" : "";
  },
  /* Bemerkung in einem kleinen Fenster zeigen */
  showNote(title, text) {
    const d = document.createElement("dialog"); d.className = "bcfdlg";
    d.innerHTML = '<h2 style="margin-top:0"></h2><p style="white-space:pre-wrap"></p><div class="btns"><button class="pri">Schliessen</button></div>';
    d.querySelector("h2").textContent = title; d.querySelector("p").textContent = text;
    d.querySelector("button").onclick = () => d.close(); d.onclose = () => d.remove();
    document.body.appendChild(d); d.showModal();
  },
  /* IDS-Prüfung, die zu dieser Stufe gehört: die letzte der Person vor ihrer Meldung in dieser Stufe (und nach ihrer Meldung in einer früheren Stufe).
     In der laufenden Stufe ohne Meldung nur eine Prüfung, die nach der letzten Meldung der Person entstand – nicht die aus einer früheren Stufe. */
  idsFuer(checks, p, st, u, laufend) {
    const meine = (checks || []).filter(c => c.user === u).sort((a, b) => a.ts - b.ts), v = st.votes[u];
    const andere = p.stages.filter(s => s !== st).map(s => s.votes[u]).filter(Boolean).map(x => x.ts);
    if (v) { const von = Math.max(0, ...andere.filter(t => t < v.ts)); return meine.filter(c => c.ts > von && c.ts <= v.ts).pop() || null; }
    if (!laufend) return null;
    const von = Math.max(0, ...andere); return meine.filter(c => c.ts > von).pop() || null;
  },
  /* Kompakte Stufenanzeige mit Kreisen; bei mehreren Personen je ein kleiner Kreis pro Person */
  stepsHtml(p, fmtDate, checks) {
    const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const sym = { g: "✓", o: "✓", r: "✕", w: "!" }, vk = { ok: "g", okb: "o", nok: "r" };
    return '<div class="steps">' + p.stages.map((st, i) => {
      const k = this.stageKind(st, i === p.index), n = Object.keys(st.votes).length;
      const durch = st.complete && st.durch ? " · erledigt durch " + this.shortName(st.durch) : "";
      const txt = st.bestand ? "vor Einführung – nicht in der Extension geprüft" : st.complete ? ({ g: "akzeptiert", o: "akzeptiert (mit Bemerkungen)", r: "abgelehnt – Überarbeitung", w: "übersteuert – nicht geprüft" }[k] || "abgeschlossen") + durch + (fmtDate && st.doneTs ? " · " + fmtDate(st.doneTs) : "") :
        (i === p.index ? (st.persons.length ? (st.eine ? "noch niemand geprüft" : n + " von " + st.persons.length + " geprüft") : "niemand zugewiesen") : "offen") + (st.eine ? " · eine genügt" : "");
      let h = '<div class="st" title="' + esc(st.name + ": " + txt) + '"><span class="ci ' + k + '">' + (sym[k] || (i + 1)) + '</span><div><b>' + esc(st.name) + '</b><span class="mut">' + esc(txt) + '</span>';
      /* Wer hat geprüft – mit Zugang zur Bemerkung und zum BCF */
      const who = (st.bestand ? [] : st.persons).map(u => {
        const v = st.votes[u], pk = v ? vk[v.value] || "" : "", c = v && v.content ? v.content : {}, ck = this.idsFuer(checks, p, st, u, i === p.index && p.status === "running");
        return '<span title="' + esc(this.nameOf(u) + ": " + (v ? this.VOTES[v.value] : st.complete && st.durch ? "nicht nötig – erledigt durch " + this.nameOf(st.durch) : st.complete ? "nicht geprüft" : "noch offen")) + '"><i class="ci s ' + pk + '">' + (sym[pk] || "") + '</i>' + esc(this.shortName(u)) +
          (c.kommentar ? ' <button class="lk" data-note="' + esc(c.kommentar) + '" data-who="' + esc(this.nameOf(u) + " · " + st.name) + '" title="Bemerkung anzeigen">Bemerkung</button>' : '') +
          (c.bcf && c.bcf.guid ? ' <button class="lk" data-bcf="' + esc(c.bcf.guid) + '" title="' + esc("BCF öffnen: " + (c.bcf.titel || "")) + '">BCF</button>' : '') +
          (ck ? ' <button class="lk" data-ids="' + ck.ts + '|' + esc(ck.user) + '" title="' + esc("IDS-Prüfung im 3D-Viewer ansehen: " + ck.pass + " bestanden, " + ck.fail + " nicht bestanden") + '">IDS</button>' : '') + '</span>';
      });
      if (st.closedBy) who.push('<span>' + (Object.keys(st.votes).length ? "abgeschlossen" : "übersteuert") + ' von ' + esc(this.shortName(st.closedBy)) + '</span>');
      if (who.length) h += '<div class="pp">' + who.join("") + '</div>';
      return h + '</div></div>';
    }).join("") + '</div>';
  },

  /* opt (nur mit Abgaben): { since, until } = Zeitfenster des Prüfdurchlaufs, stufen = geltende Stufen, abg = Abgabe dieses Durchlaufs */
  state(cfg, row, fassung, opt) {
    const res = { status: "none", index: -1, stages: [], versionId: fassung, abg: null };
    if (!row.file) return res;
    /* Bestand (Einführung im laufenden Projekt): «nicht übernehmen» – diese Fassung läuft nicht durch die Prüfung und zählt nirgends */
    const best = this.bestOf(row, fassung), bArt = this.bestArt(best);
    if (bArt === "nicht") { res.versionId = fassung || row.fassung; res.nicht = best; return res; }
    if (!opt && !fassung) { const ab = this.abgInfo(cfg, row); if (ab && ab.choose) { res.choose = ab.choose; return res; } if (ab && ab.cur) opt = { since: ab.cur.since, stufen: ab.cur.stufen, abg: ab.cur }; }
    const set = fassung ? [fassung] : row.fassungen;
    res.versionId = fassung || row.fassung; res.abg = (opt && opt.abg) || null;
    let evs = this.eventsOf(row).filter(e => set.includes(e.versionId));
    if (opt) evs = evs.filter(e => e.ts > (opt.since || 0) && e.ts < (opt.until || Infinity));
    /* Nur die Stufen des Prüfprozesses dieses Dokuments, die für seine Dokumentart gelten (ohne Angabe: alle).
       Stufen einer Abgabe (opt.stufen) gelten nur, wenn darunter Stufen dieses Prozesses sind – sonst alle Stufen des Prozesses */
    const own = this.docStages(cfg, row), sf = opt && opt.stufen && opt.stufen.length && opt.stufen.some(k => own.some(s => s.key === k)) ? opt.stufen : null;
    const stages = sf ? own.filter(s => sf.includes(s.key)) : own;
    if (!stages.length) return res;
    res.status = "released"; res.index = stages.length;
    /* Bestand «freigegeben» oder «abgegeben»: alle Stufen dieses Durchlaufs gelten als abgeschlossen – gekennzeichnet als Bestand, ohne Prüfungen.
       Gilt nur im Zeitfenster des Durchlaufs: Wird die Version später für eine weitere Abgabe eingereicht, läuft sie dafür normal. */
    if ((bArt === "frei" || bArt === "abg") && (!opt || (best.ts > (opt.since || 0) && best.ts < (opt.until || Infinity)))) {
      res.bestand = best;
      res.stages = stages.map(st => ({ key: st.key, name: st.name, frist: st.frist, eine: this.eineStufe(st), durch: null, persons: this.persons(cfg, row, st), votes: {}, complete: true, result: "ok", doneTs: best.ts, closedEarly: false, closedBy: null, bestand: true, notifies: [] }));
      return res;
    }
    for (let i = 0; i < stages.length; i++) {
      const st = stages[i], persons = this.persons(cfg, row, st);
      /* «undo»: Super Admin hat die Stufe (Wert x) oder die Prüfung einer Person (Wert = Benutzer) zurückgesetzt – Älteres zählt nicht mehr */
      const undo = evs.filter(e => e.stage === st.key && e.type === "undo"), cut = Math.max(0, ...undo.filter(u => u.value === "x").map(u => u.ts));
      const cutOf = u => Math.max(cut, ...undo.filter(x => x.value === u).map(x => x.ts));
      const votes = evs.filter(e => e.stage === st.key && e.type === "vote" && persons.includes(e.user) && e.ts > cutOf(e.user));
      const close = evs.find(e => e.stage === st.key && e.type === "close" && e.ts > cut);
      const first = persons.map(p => (votes.find(v => v.user === p) || {}).ts), eine = this.eineStufe(st);
      /* «eine Person genügt»: Die erste Meldung schliesst die Stufe ab; sonst, sobald alle gemeldet haben */
      let doneTs = eine ? (votes.length ? Math.min(...votes.map(v => v.ts)) : null) : persons.length && first.every(t => t !== undefined) ? Math.max(...first) : null;
      if (close && (doneTs === null || close.ts < doneTs)) doneTs = close.ts;
      const counted = {};
      for (const v of votes) if (doneTs === null || v.ts <= doneTs) counted[v.user] = v;
      const complete = doneTs !== null, result = Object.values(counted).some(v => v.value === "nok") ? "nok" : "ok";
      const closedBy = close && close.ts === doneTs ? close.user : null, durch = eine && complete && !closedBy ? (Object.values(counted).sort((a, b) => a.ts - b.ts)[0] || {}).user || null : null;
      res.stages.push({ key: st.key, name: st.name, frist: st.frist, eine, durch, persons, votes: counted, complete, result: complete ? result : null, doneTs, closedEarly: !!(close && close.ts === doneTs), closedBy, notify: evs.find(e => e.stage === st.key && e.type === "notify" && e.ts > cut), notifies: evs.filter(e => e.stage === st.key && e.type === "notify" && e.ts > cut) });
      if (!complete) { res.status = persons.length ? "running" : "unassigned"; res.index = i; break; }
      if (result === "nok") { res.status = "rejected"; res.index = i; break; }
    }
    for (let i = res.stages.length; i < stages.length; i++) res.stages.push({ key: stages[i].key, name: stages[i].name, frist: stages[i].frist, eine: this.eineStufe(stages[i]), durch: null, persons: this.persons(cfg, row, stages[i]), votes: {}, complete: false, result: null });
    /* Rückweisung gemeldet? Alle Meldungen dieser Version (rejNachholen prüft damit, wer schon eine Aufgabe hat) */
    res.rejectNotifies = evs.filter(e => e.stage === "rej" && e.type === "notify"); res.rejectNotify = res.rejectNotifies[0];
    return res;
  },
  /* ---- Abgaben: Prüfen und Abgeben sind getrennt. Eine freigegebene Version ist für ihre Abgabe vorgemerkt;
     abgegeben wird als Paket (gleiche Abgabe, gleicher Termin im Modellplan).
     Ereignisse (Stufe = Schlüssel der Abgabe): arel = Version für die Abgabe freigegeben · asub = Version für eine weitere Abgabe eingereicht ·
     apin = andere Version vorgemerkt · askip = aus dem Paket genommen (Wert 1/0) · adone = abgegeben (Wert d<JJJJMMTT> = Stichtag, seit V88 gefolgt von v<n> = Version der Kopie beim Empfänger;
     nach dem Stichtag können Merkmale stehen: o = ohne Termin abgegeben · e = Ersatz für dieselbe Abgabe · n = nachgetragen; siehe abgMerk) ·
     alauf = die Prüfung dieser Version läuft für die Abgabe (nur Merker, damit sie sichtbar bleibt, wenn der Termin im Modellplan verschwindet) ·
     aum = «andere Abgabe …»: die Version läuft für diese spätere Abgabe weiter, bisherige Prüfungen zählen ---- */
  abgaben(cfg) { return (cfg.abgaben || []).filter(a => a && a.key && a.col); },
  dayStamp(t) { const d = new Date(t); return isNaN(d) ? "0" : d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); },
  abgInfo(cfg, row) {
    const all = this.abgaben(cfg); if (!all.length) return null;
    if (row._abN === this.events.length && row._abC === cfg && row._abE === this.events) return row._ab;
    const done = v => { row._ab = v; row._abN = this.events.length; row._abC = cfg; row._abE = this.events; return v; };
    const cur = row.fassungen || [], isCur = f => cur.includes(f), evs = this.eventsOf(row).filter(e => /^(a(rel|sub|pin|skip|done|for|lauf|um)|ovr)$/.test(e.type));
    /* Hat das Dokument für keine Abgabe einen Termin, gilt es als «ohne Termin» (einzeln abgeben). Sonst bleibt eine Abgabe auch ohne Termin sichtbar, wenn für sie
       schon abgegeben wurde oder die Prüfung der aktuellen Version für sie läuft (Termin im Modellplan gelöscht): Merkmal terminFehlt. */
    const hatT = a => (row.dates || {})[a.col] != null, best0 = !row.file ? [] : this.bestList(row);
    const belegt = a => evs.some(e => e.stage === a.key && (e.type === "adone" || (isCur(e.versionId) && /^(arel|asub|afor|apin|alauf|aum|ovr)$/.test(e.type)))) || best0.some(e => e.stage === a.key && /^(abg|frei)$/.test(this.bestArt(e)));
    /* Fehlen ALLE Termine, bleiben erfolgte Abgaben und die laufende Prüfung trotzdem sichtbar («Termin fehlt im Modellplan»). «Ohne Termin» (einzeln abgeben) gilt nur,
       wenn noch keine Abgabe läuft oder festgehalten ist – oder wenn das Dokument bisher nur einzeln «ohne Termin» abgegeben wurde (Merkmal o: der fehlende Termin ist dort gewollt). */
    if (!all.some(hatT)) { const ohneT = e => e.type === "adone" && /^d\d{8}[a-z]*o/.test(String(e.value || ""));
      const fest = a => evs.some(e => e.stage === a.key && ((e.type === "adone" && !ohneT(e)) || (isCur(e.versionId) && /^(arel|asub|afor|apin|alauf|aum|ovr)$/.test(e.type)))) || best0.some(e => e.stage === a.key && /^(abg|frei)$/.test(this.bestArt(e)));
      if (!all.some(fest)) return done(null); }
    const list = all.filter(a => hatT(a) || belegt(a)).map(a => hatT(a) ? { key: a.key, name: a.name || "Abgabe", termin: row.dates[a.col], stufen: a.stufen || [], zielOrdnerId: a.zielOrdnerId || "" }
      : { key: a.key, name: a.name || "Abgabe", termin: null, terminFehlt: true, stufen: a.stufen || [], zielOrdnerId: a.zielOrdnerId || "" });
    if (!list.length) return done(null);
    const subsOf = f => evs.filter(e => (e.type === "asub" || e.type === "afor") && (isCur(f) ? isCur(e.versionId) : e.versionId === f));
    const win = (f, ts) => { const s = subsOf(f), st = s.filter(x => x.ts <= ts).pop(), en = s.find(x => x.ts > ts); return { since: st ? st.ts : 0, until: en ? en.ts : Infinity }; };
    /* Bestand: geltende Einträge dieses Dokuments. «freigegeben» zählt für die Vormerkung wie eine Freigabe, «abgegeben» wie eine Abgabe. */
    const bList = !row.file ? [] : this.bestList(row), bFrei = bList.filter(e => this.bestArt(e) === "frei"), bAbg = bList.filter(e => this.bestArt(e) === "abg" && list.some(a => a.key === e.stage));
    for (const a of list) {
      /* ovr mit Wert «weiter»: übersteuert für diese Abgabe freigegeben, die Prüfung läuft daneben weiter – zählt für die Vormerkung wie eine Freigabe */
      const ovr = !row.file ? [] : evs.filter(e => e.type === "ovr" && e.stage === a.key && e.value === "weiter").concat(bFrei.filter(e => e.stage === a.key));
      a.rels = !row.file ? [] : evs.filter(e => e.type === "arel" && e.stage === a.key).filter(e => { const w = win(e.versionId, e.ts); return this.state(cfg, row, isCur(e.versionId) ? null : e.versionId, { since: w.since, until: w.until, stufen: a.stufen }).status === "released"; });
      a.rels = a.rels.concat(ovr).sort((x, y) => x.ts - y.ts);
      a.skip = (evs.filter(e => e.type === "askip" && e.stage === a.key).pop() || {}).value === "1";
      a.dones = evs.filter(e => e.type === "adone" && e.stage === a.key); a.done = a.dones[a.dones.length - 1] || null;
      /* Einzeln «ohne Termin» abgegeben (Wert trägt nach dem Stichtag ein «o»): Der fehlende Termin ist dann gewollt, kein Vermerk */
      if (a.terminFehlt && a.done && /^d\d{8}[a-z]*o/.test(String(a.done.value || ""))) { a.terminFehlt = false; a.frei = true; }
      /* Bestand «abgegeben»: gilt wie abgegeben (Stichtag des Pakets = Termin im Modellplan), trägt aber das Merkmal bestand */
      const bd = bAbg.filter(e => e.stage === a.key).pop(); if (bd && (!a.done || bd.ts > a.done.ts)) a.done = Object.assign({}, bd, { value: "d" + this.dayStamp(a.termin), bestand: bd });
    }
    /* Frühere Abgaben eines als Bestand abgegebenen Dokuments gelten als erledigt (wie ausgelassen, Merkmal vorBest) */
    { const bMax = Math.max(-1, ...bAbg.map(e => list.findIndex(a => a.key === e.stage))); list.forEach((a, i) => { if (i < bMax && !a.done) { a.skip = true; a.vorBest = bAbg.find(e => e.stage === list[bMax].key); } }); }
    const allRel = list.flatMap(a => a.rels).sort((x, y) => x.ts - y.ts);
    /* Von Hand vormerken lässt sich nur, was für diese oder eine spätere Abgabe freigegeben wurde – nie eine Version, die erst für eine frühere Abgabe (z. B. Vorabzug) geprüft ist */
    const ord = k => list.findIndex(x => x.key === k);
    /* afor = «diese Version ist für Abgabe X» (ausdrückliche Wahl); je Version gilt die letzte Wahl */
    const aforBy = new Map(); for (const e of evs) if (e.type === "afor" && list.some(a => a.key === e.stage)) aforBy.set(isCur(e.versionId) ? "cur" : e.versionId, e);
    const afors = [...aforBy.values()], forCur = aforBy.get("cur") || null;
    for (const a of list) {
      /* Ausnahme: Ist die frühere Abgabe ausgelassen (aus dem Paket genommen, nicht abgegeben), zählt ihre Freigabe auch für diese Abgabe – sofern die Version alle Stufen dieser Abgabe durchlaufen hat */
      const ausgel = r => { const x = list.find(y => y.key === r.stage); return !!x && x.skip && !x.done && this.state(cfg, row, isCur(r.versionId) ? null : r.versionId, { stufen: a.stufen }).status === "released"; };
      a.cands = allRel.filter(r => ord(r.stage) >= ord(a.key) || (ord(r.stage) < ord(a.key) && ausgel(r)));
      const man = evs.filter(e => (e.type === "apin" || afors.includes(e)) && e.stage === a.key).pop(), mr = man && a.cands.filter(r => r.versionId === man.versionId || (isCur(r.versionId) && isCur(man.versionId))).pop();
      a.pin = mr ? { f: mr.versionId, ts: mr.ts, ev: mr, manual: man.type === "apin", gewaehlt: man.type === "afor" } : a.rels[0] ? { f: a.rels[0].versionId, ts: a.rels[0].ts, ev: a.rels[0] } : null;
      /* Die aktuelle Version wurde ausdrücklich für diese Abgabe gewählt und ist noch in Prüfung: die ältere Vormerkung ruht, damit kein veralteter Stand abgegeben wird */
      if (forCur && forCur.stage === a.key && a.pin && !isCur(a.pin.f) && !a.done) { a.ersetzt = a.pin; a.pin = null; }
    }
    /* Ersatz: Solange für das Dokument keine spätere Abgabe erfolgt ist, kann eine neuere freigegebene Version für dieselbe Abgabe nochmals abgegeben werden.
       a.ersatz = { f, ts, ev, eigen } – eigen: die Version wurde für genau diese Abgabe freigegeben (sonst für eine spätere, noch nicht abgegebene) */
    list.forEach((a, i) => {
      a.ersatz = null; if (!row.file || !a.done || a.done.bestand || a.skip || list.slice(i + 1).some(x => x.done)) return;
      const gleich = f => f === a.done.versionId || (isCur(f) && isCur(a.done.versionId));
      const e = a.cands.filter(r => r.ts > a.done.ts && !gleich(r.versionId) && r.type !== "best").pop(); if (!e) return;
      if (e.stage !== a.key && this.state(cfg, row, isCur(e.versionId) ? null : e.versionId, { stufen: a.stufen }).status !== "released") return;
      a.ersatz = { f: e.versionId, ts: e.ts, ev: e, eigen: e.stage === a.key };
    });
    let c = null, next = null, choose = null;
    if (row.file) {
      const sub = evs.filter(e => (e.type === "asub" || e === forCur) && isCur(e.versionId) && list.some(a => a.key === e.stage)).pop();
      /* aum = «andere Abgabe …»: Die aktuelle Version läuft für eine spätere Abgabe weiter (bisherige Prüfungen zählen). Gilt, solange diese Abgabe offen ist und nichts Neueres gewählt wurde. */
      const um = evs.filter(e => e.type === "aum" && isCur(e.versionId)).pop(), umA = um && (!sub || um.ts > sub.ts) ? list.find(a => a.key === um.stage && !a.skip && !a.done) : null;
      if (umA) c = Object.assign({}, umA, { since: sub ? sub.ts : 0, um: um });
      else if (sub) c = Object.assign({}, list.find(a => a.key === sub.stage), { since: sub.ts });
      else {
        const istOwn = e => (e.type === "arel" || (e.type === "ovr" && e.value === "weiter")) && isCur(e.versionId) && list.some(a => a.key === e.stage);
        /* nach «andere Abgabe …» bleibt die Version der dort gewählten Abgabe zugeordnet, auch wenn sie inzwischen abgegeben ist */
        const own = (um && (evs.find(e => istOwn(e) && e.stage === um.stage) || (list.some(a => a.key === um.stage && a.done && isCur(a.done.versionId)) ? um : null))) || evs.find(istOwn)
          || bFrei.concat(bAbg).find(e => isCur(e.versionId) && list.some(a => a.key === e.stage)); /* Bestand der aktuellen Version: bleibt ihrer Abgabe zugeordnet */
        const a = own ? list.find(x => x.key === own.stage) : (list.find(x => !x.skip && !x.pin && !x.done) || list.filter(x => !x.skip).pop() || list[list.length - 1]);
        c = Object.assign({}, a, { since: 0 });
        /* Neue Version, während für eine frühere Abgabe noch eine ältere vorgemerkt ist: nicht stillschweigend zuordnen, sondern fragen */
        if (!own) { const prev = list.filter(x => x.pin && !x.done && !x.skip && !isCur(x.pin.f)), nxt = list.find(x => !x.skip && !x.pin && !x.done); if (prev.length && nxt) choose = { opts: prev.concat([nxt]), prev }; }
      }
      const i = list.findIndex(a => a.key === c.key); next = list.slice(i + 1).find(x => !x.skip && !x.pin && !x.done) || null;
    }
    /* Wahl ändern: zur Auswahl stehen Abgaben mit älterer Vormerkung und die erste ohne – solange die aktuelle Version nicht abgegeben ist */
    let wahl = null;
    if (row.file && forCur && !list.some(a => a.done && isCur(a.done.versionId))) { const alt = x => !!(x.ersetzt || (x.pin && !isCur(x.pin.f))), open = list.filter(x => !x.done && !x.skip), prev = open.filter(alt), nxt = open.find(x => !alt(x)); const opts = prev.concat(nxt ? [nxt] : []); if (opts.length > 1) wahl = { opts, key: forCur.stage }; }
    /* Bestand «nicht übernehmen» für die aktuelle Version: keine Wahl der Abgabe, kein Durchlauf */
    const nicht = bList.some(e => this.bestArt(e) === "nicht" && isCur(e.versionId)); if (nicht) { choose = null; wahl = null; }
    return done({ list, cur: c, next, choose, forCur, wahl, nicht });
  },
  /* Ist die aktuelle Version für ihre Abgabe freigegeben, wird das festgehalten (damit die Zuordnung Version → Abgabe bleibt) */
  async markRel(cfg, row) {
    const ab = this.abgInfo(cfg, row); if (!ab || !ab.cur || !row.file || row.mit) return null;
    { const p = this.state(cfg, row); if (p.status !== "released" || p.bestand) return null; } /* Bestand braucht keinen Eintrag «freigegeben» */
    if (this.eventsOf(row).some(e => e.type === "arel" && e.stage === ab.cur.key && row.fassungen.includes(e.versionId) && e.ts > ab.cur.since)) return null;
    return this.write({ fileId: row.key, versionId: row.fassung, stage: ab.cur.key, type: "arel" }, { datei: row.datei, abgabe: ab.cur.name, termin: ab.cur.termin, tcFileId: row.file.id, tcVersionId: row.file.versionId, revision: typeof row.file.revision === "number" ? row.file.revision : null });
  },
  async syncReleases(cfg, rows) { let n = 0; if (!this.abgaben(cfg).length) return 0; for (const r of rows) { try { if (await this.markRel(cfg, r)) n++; } catch (e) { console.warn("Abgabe", e); } } return n; },
  /* Festhalten, für welche Abgabe die Prüfung der aktuellen Version läuft (Ereignis alauf, einmal je Version und Abgabe). Damit bleibt die laufende Prüfung sichtbar,
     auch wenn der Termin dieser Abgabe später aus dem Modellplan verschwindet. Ändert nichts am Ablauf. */
  markLauf(cfg, row) {
    try { const ab = this.abgInfo(cfg, row); if (!ab || ab.choose || !ab.cur || !row.file || row.mit) return;
      if (this.eventsOf(row).some(e => e.stage === ab.cur.key && row.fassungen.includes(e.versionId) && /^(alauf|arel|asub|afor|aum)$/.test(e.type) && e.ts >= (ab.cur.since || 0))) return;
      this.write({ fileId: row.key, versionId: row.fassung, stage: ab.cur.key, type: "alauf" }, { datei: row.datei, abgabe: ab.cur.name }).catch(e => console.warn("alauf", e)); } catch (e) { console.warn("alauf", e); }
  },
  /* «andere Abgabe …»: Die aktuelle Version läuft für eine spätere Abgabe weiter (Ereignis aum); die bisherigen Prüfungen zählen dafür mit */
  abgUm(row, key) { return this.write({ fileId: row.key, versionId: row.fassung, stage: key, type: "aum" }, { datei: row.datei }); },
  /* Offene Aufgaben der laufenden Stufe (Personen, die noch nicht gemeldet haben): { Benutzer: Aufgaben-ID } */
  async offeneTodos(cfg, row) { const p = this.state(cfg, row), st = p.status === "running" ? p.stages[p.index] : null; if (!st || !((st.notifies || []).length || st.notify)) return {}; const all = await this.stageTodos(st), out = {}; for (const u of st.persons) if (!st.votes[u] && all[u]) out[u] = all[u]; return out; },
  /* Kommentar in bestehende Aufgaben schreiben (z. B. «läuft jetzt für …»): Die Aufgabe behält in Trimble Connect ihren Titel, der Kommentar sagt, was neu gilt. Gibt die Anzahl zurück. */
  async todoHinweis(ids, text) { if (!this.aussen("Hinweis in Aufgaben")) return 0; let n = 0; await Promise.all(Object.values(ids || {}).map(async id => { try { await TC.rest("comments", { method: "POST", body: { objectId: id, objectType: "TODO", description: text } }); n++; } catch (e) { console.warn("Kommentar in der Aufgabe", e); } })); return n; },
  abgSubmit(row, key) { return this.write({ fileId: row.key, versionId: row.fassung, stage: key, type: "asub" }, { datei: row.datei }); },
  abgPin(row, key, fassung) { return this.write({ fileId: row.key, versionId: fassung, stage: key, type: "apin" }, { datei: row.datei }); },
  async abgFor(row, key) { const e = await this.write({ fileId: row.key, versionId: row.fassung, stage: key, type: "afor" }, { datei: row.datei }); this.bg("Aufgabe «Abgabe wählen» schliessen", () => this.wahlClose(row)); return e; },
  /* ---- Aufgabe (ToDo) «Abgabe wählen»: für alle, die in der ersten Stufe prüfen; einmal je Version (Ereignis notify, Stufe «wahl») ---- */
  wahlPersons(cfg, row) { const st = this.docStages(cfg, row)[0]; return st ? this.persons(cfg, row, st).filter(u => !this.isTest(u)) : []; },
  async wahlTodos(cfg, rows) {
    if (!this.aussen("Aufgaben «Abgabe wählen»")) return { sent: 0, errors: [] };
    let sent = 0, frisch = false; const errors = [];
    for (const row of rows) {
      if (!row.file || row.mit) continue; let ab = this.abgInfo(cfg, row); if (!ab || !ab.choose) continue;
      if (this.eventsOf(row).some(e => e.type === "notify" && e.stage === "wahl" && row.fassungen.includes(e.versionId))) continue;
      /* vor dem Anlegen den neusten Stand lesen: Hat ein anderes Fenster die Aufgabe eben angelegt, entsteht keine zweite */
      if (!frisch) { frisch = true; await this.load(); ab = this.abgInfo(cfg, row); if (!ab || !ab.choose || this.eventsOf(row).some(e => e.type === "notify" && e.stage === "wahl" && row.fassungen.includes(e.versionId))) continue; }
      const users = this.wahlPersons(cfg, row), todos = {}, pv = ab.choose.prev.map(a => "«" + a.name + "»").join(", ");
      for (const u of users) { try { const t = await this.todo("Abgabe wählen: " + row.datei, "Von «" + row.datei + "» liegt eine neue Version vor. Für " + pv + " ist noch eine ältere Version vorgemerkt, aber nicht abgegeben. Bitte in Trimble Connect unter «Prüfung & Freigabe» das Dokument öffnen und wählen, für welche Abgabe die neue Version gilt. Die Prüfung beginnt erst danach.", u, 3); todos[u] = t.id; sent++; } catch (e) { errors.push(this.nameOf(u) + " (" + row.datei + "): " + e.message); } }
      if (Object.keys(todos).length) await this.write({ fileId: row.key, versionId: row.fassung, stage: "wahl", type: "notify" }, { todos, datei: row.datei, wahl: true });
    }
    return { sent, errors };
  },
  async wahlClose(row) {
    if (!this.aussen("Aufgabe «Abgabe wählen» schliessen")) return;
    const evs = this.eventsOf(row), open = evs.filter(n => n.type === "notify" && n.stage === "wahl" && row.fassungen.includes(n.versionId) && !evs.some(m => m.type === "todos" && m.stage === "wahl" && m.versionId === n.versionId && m.ts >= n.ts));
    for (const n of open) { const c = await this.content(n); let cnt = 0;
      for (const id of Object.values(c.todos || {})) { try { await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); cnt++; } catch (e) { console.warn("ToDo nicht geschlossen", e); } }
      await this.write({ fileId: n.fileId, versionId: n.versionId, stage: "wahl", type: "todos", value: "n" + cnt }, { grund: "Abgabe gewählt – Aufgabe geschlossen", datei: row.datei }); }
  },
  abgSkip(row, key, on) { return this.write({ fileId: row.key, versionId: row.fassung || "x", stage: key, type: "askip", value: on ? "1" : "0" }, { datei: row.datei }); },
  /* Gleichzeitiges Abgeben verhindern: Jede Person meldet zuerst an, was sie abgeben will (Ereignis alock). Wer für dasselbe Dokument und dieselbe Abgabe
     in den letzten 3 Minuten früher angemeldet hat, hat Vorrang. Gibt die Liste zurück, die diese Person abgeben darf, und die Namen der anderen. */
  async abgSperre(list) {
    await Promise.all(list.map(x => this.write({ fileId: x.r.key, versionId: x.a.pin.f, stage: x.a.key, type: "alock" }, { datei: x.r.datei }, { wait: true })));
    await this.load(); const jetzt = Date.now(), frei = [], besetzt = [];
    for (const x of list) { const l = this.eventsOf(x.r).filter(e => e.type === "alock" && e.stage === x.a.key && e.versionId === x.a.pin.f && jetzt - e.ts < 180000), mine = l.filter(e => e.user === TC.user.id).pop();
      const vor = l.find(e => e.user !== TC.user.id && mine && (e.ts < mine.ts || (e.ts === mine.ts && e.user < TC.user.id)));
      vor ? besetzt.push({ x, von: vor.user }) : frei.push(x); }
    return { frei, besetzt };
  },
  /* Ein Dokument eines Pakets abgeben: vorgemerkte Version in den Zielordner der Abgabe kopieren (wenn einer gewählt ist) und festhalten */
  async abgeben(cfg, row, a) {
    if (!this.aussen("Abgabe von «" + row.datei + "»")) throw this.einrFehler("Abgeben");
    const pin = a.pin; if (!pin) throw new Error("Keine Version vorgemerkt.");
    if (a.terminFehlt && !a.ersatzFuer) throw new Error("Für «" + a.name + "» fehlt der Termin im Modellplan. Bitte den Termin wieder eintragen; danach lässt sich abgeben.");
    const c = pin.ev ? await this.content(pin.ev) : {}, cur = row.fassungen.includes(pin.f), ver = cur ? row.file.versionId : c.tcVersionId; let zielPfad = "", ziel = null, links = null;
    if (a.zielOrdnerId) {
      if (!ver) throw new Error("Die vorgemerkte Version ist in Trimble Connect nicht mehr auffindbar.");
      const z = { zielOrdnerId: a.zielOrdnerId, quellOrdnerId: "", zielMap: {} }, t = this.copyTarget(z, row.file.parentId, row.file.path); if (!t) throw new Error("Der Zielordner der Abgabe wurde nicht gefunden.");
      if (row.file.parentId === t.id) throw new Error("Quelle und Ziel sind derselbe Ordner.");
      if (!await this.zielRecht(a.zielOrdnerId)) throw new Error(this.NO_WRITE(t.path));
      const fid = t.id || await this.ensureFolder(z, t.path); let res;
      /* IFC mit Dokumentnamen: Links eintragen und das angepasste Modell hochladen; sonst die Version unverändert kopieren */
      if (this.linkOn(cfg) && /\.ifc$/i.test(row.file.name)) { const lc = await this.linkCopy(cfg, row, a.zielOrdnerId, fid, ver); if (lc) { links = lc.links; if (lc.up) res = { id: lc.up.fileId || (lc.up.file && lc.up.file.id) || null }; } }
      try { if (!res) res = await TC.rest("files", { method: "POST", body: { parentId: fid, parentType: "FOLDER", fromFileVersionId: ver, mergeExisting: true } }); }
      catch (e) { if (TC.istStatus(e, 403)) { this._zr[a.zielOrdnerId] = { ok: false, ts: Date.now() }; throw new Error(this.NO_WRITE(t.path)); } throw e; }
      zielPfad = t.path; ziel = await this.zielDatei(fid, row.file.name, res);
    }
    /* Begleitdateien (gleicher Plan in anderem Format, z. B. DWG zum PDF) gehen mit, wenn die aktuelle Version abgegeben wird */
    const begleit = [];
    if (a.zielOrdnerId && cur) for (const f of row.begleit || []) { try { const z2 = { zielOrdnerId: a.zielOrdnerId, quellOrdnerId: "", zielMap: {} }, bt = this.copyTarget(z2, f.parentId, f.path); if (!bt || f.parentId === bt.id) continue;
      const bf = bt.id || await this.ensureFolder(z2, bt.path), br = await TC.rest("files", { method: "POST", body: { parentId: bf, parentType: "FOLDER", fromFileVersionId: f.versionId, mergeExisting: true } }); begleit.push(f.name);
      /* Die Begleitdatei trägt dieselben Kennungen wie das Hauptdokument: beim Empfänger die Abgabe, bei uns «abgegeben: …» */
      if (cfg.tags) this.bg("Kennung der Begleitdatei «" + f.name + "»", async () => { const bz = await this.zielDatei(bf, f.name, br), andere = this.abgaben(cfg).map(x => x.name).filter(n => n && n !== a.name);
        await Promise.all([bz.id ? this.tagSet(a.name, bz.id) : null, bz.id ? this.tagUnset(andere.concat(this.TAG_FIX, this.allStages(cfg).map(x => x.name)), bz.id) : null, this.tagSet(this.TAG_ABG + a.name, f.id), this.tagUnset(andere.map(n => this.TAG_ABG + n), f.id)]); });
      } catch (e) { console.warn("Begleitdatei nicht kopiert", f.name, e); } }
    /* Kennungen sofort setzen: Abgabe an der Kopie beim Empfänger, «abgegeben: …» an unserer Datei. Frühere Kennungen räumt der nächste Abgleich auf. */
    if (cfg.tags) { const andere = this.abgaben(cfg).map(x => x.name).filter(n => n && n !== a.name);
      this.bg("Kennungen zu «" + row.datei + "»", () => Promise.all([
        ziel && ziel.id ? this.tagSet(a.name, ziel.id) : null, ziel && ziel.id ? this.tagUnset(andere.concat(this.TAG_FIX, this.allStages(cfg).map(x => x.name)), ziel.id) : null,
        this.tagSet(this.TAG_ABG + a.name, row.file.id), this.tagUnset(andere.map(n => this.TAG_ABG + n), row.file.id)])); }
    /* Ersatz für dieselbe Abgabe: festhalten, welche Version ersetzt wird (unsere Versionsnummer und die Version beim Empfänger) */
    const alt = a.ersatzFuer || null, altC = alt ? await this.content(alt) : null, ersetzt = alt ? { revision: (altC && altC.revision) || (row.revOf && row.revOf(alt.versionId)) || null, zielRevision: this.zielRev(this.zielStand(row, alt)) || (altC && altC.zielRevision) || null, abgegebenAm: alt.ts } : null;
    const rev = c.revision ?? (cur && typeof row.file.revision === "number" ? row.file.revision : null);
    /* Wert: d<Stichtag>, danach Merkmale (o = ohne Termin, e = Ersatz), dann v<Version beim Empfänger> und l<fehlende Links> */
    const tag = alt ? String(alt.value || "").slice(1, 9) : this.dayStamp(a.termin);
    try {
      return await this.write({ fileId: row.key, versionId: pin.f, stage: a.key, type: "adone", value: "d" + tag + (a.frei ? "o" : "") + (alt ? "e" : "") + (ziel && ziel.rev ? "v" + ziel.rev : "") + (links && links.fehlend.length ? "l" + links.fehlend.length : "") }, { datei: row.datei, abgabe: a.name, termin: a.termin, zielPfad, begleitdateien: begleit, links, linkText: [ersetzt ? this.ersatzText(ersetzt) : "", this.linkText(links)].filter(Boolean).join("; "), ersetzt, zielOrdnerId: ziel ? ziel.ordnerId : null, zielFileId: ziel ? ziel.id : null, zielVersionId: ziel ? ziel.versionId : null, zielRevision: ziel ? ziel.rev : null, tcVersionId: ver || null, revision: rev, ohneTermin: !!a.frei });
    } catch (e) {
      /* Die Kopie liegt schon beim Empfänger, der Eintrag fehlt: deutlich sagen, wie es weitergeht */
      if (ziel && /^Nicht gespeichert/.test(String(e && e.message))) throw new Error(e.message + " Achtung: Die Datei wurde bereits in den Ordner «" + zielPfad + "» kopiert, die Abgabe ist aber NICHT festgehalten. Nach «Aktualisieren» im Detailfenster «Abgabe nachtragen …» wählen oder nochmals abgeben.");
      throw e;
    }
  },
  ersatzText(x) { return "Ersatz: ersetzt Version " + VNR(x.revision || "?") + (x.zielRevision ? " (beim Empfänger V" + VNR(x.zielRevision) + ")" : ""); },
  /* ---- Abgabe nachtragen: Die Kopie liegt beim Empfänger, im Protokoll fehlt aber der Eintrag (z. B. weil er verloren ging) ----
     Fund: Datei mit gleichem Namen im Zielordner der Abgabe, deren Inhalt der vorgemerkten Version entspricht (gleicher Fingerabdruck). Bei Modellen mit eingetragenen Links
     ist der Inhalt anders; dann zählt eine Datei, die nach dem Beginn des Abgebens (Ereignis alock) geschrieben wurde. Ergebnis: { datei, art: "inhalt" | "zeit" } oder null. */
  abgNachtragFund(cfg, row, a) {
    if (!row.file || !a || a.done || a.skip || !a.pin || !a.zielOrdnerId) return null;
    const fo = (TC.folders || []).find(f => f.id === a.zielOrdnerId); if (!fo) return null;
    const cur = row.fassungen.includes(a.pin.f), k = (TC.lastFiles || []).filter(f => f.name.toLowerCase() === row.file.name.toLowerCase() && (f.path || "").startsWith(fo.path) && f.id !== row.file.id).sort((x, y) => String(y.modifiedOn).localeCompare(String(x.modifiedOn)));
    if (!k.length) return null;
    const hit = k.find(f => f.hash && (cur ? row.fassungen.includes(f.hash) || f.hash === row.file.hash : f.hash === a.pin.f)); if (hit) return { datei: hit, art: "inhalt" };
    /* Inhalt nicht vergleichbar (Modell mit eingetragenen Links, oder Trimble Connect liefert keinen Fingerabdruck): Dann zählt nur eine Datei, die seit dem Beginn dieses Abgebens neu geschrieben wurde */
    const lock = this.eventsOf(row).filter(e => e.type === "alock" && e.stage === a.key && e.versionId === a.pin.f).pop();
    if (lock && ((/\.ifc$/i.test(row.file.name) && this.linkOn(cfg)) || !row.file.hash)) { const z = k.find(f => Date.parse(f.modifiedOn) >= lock.ts - 60000); if (z) return { datei: z, art: "zeit" }; }
    return null;
  },
  /* Eintrag «abgegeben» schreiben, ohne nochmals zu kopieren. Im Verlauf als «nachgetragen» erkennbar (Wert trägt ein «n»). */
  async abgNachtrag(cfg, row, a) {
    await this.load(); const a2 = ((this.abgInfo(cfg, row) || {}).list || []).find(x => x.key === a.key), fund = a2 && this.abgNachtragFund(cfg, row, a2);
    if (!a2 || a2.done) throw new Error("Für «" + a.name + "» ist inzwischen eine Abgabe festgehalten.");
    if (!fund) throw new Error("Im Ordner des Empfängers wurde keine Kopie der vorgemerkten Version gefunden.");
    const pin = a2.pin, c = pin.ev ? await this.content(pin.ev) : {}, cur = row.fassungen.includes(pin.f), k = fund.datei, rev = this.revNum(k);
    if (cfg.tags) { const andere = this.abgaben(cfg).map(x => x.name).filter(n => n && n !== a2.name);
      this.bg("Kennungen zu «" + row.datei + "»", () => Promise.all([this.tagSet(a2.name, k.id), this.tagUnset(andere.concat(this.TAG_FIX, this.allStages(cfg).map(x => x.name)), k.id), this.tagSet(this.TAG_ABG + a2.name, row.file.id), this.tagUnset(andere.map(n => this.TAG_ABG + n), row.file.id)])); }
    return this.write({ fileId: row.key, versionId: pin.f, stage: a2.key, type: "adone", value: "d" + this.dayStamp(a2.termin) + "n" + (rev ? "v" + rev : "") }, { datei: row.datei, abgabe: a2.name, termin: a2.termin, zielPfad: k.path || "", begleitdateien: [], links: null, linkText: "nachgetragen (Kopie lag schon beim Empfänger" + (fund.art === "zeit" ? ", Modell mit Links" : ", gleicher Inhalt") + ")", nachgetragen: true, zielOrdnerId: k.parentId || null, zielFileId: k.id, zielVersionId: k.versionId || null, zielRevision: rev, tcVersionId: (cur ? row.file.versionId : c.tcVersionId) || null, revision: c.revision ?? (cur && typeof row.file.revision === "number" ? row.file.revision : null), ohneTermin: false });
  },
  /* Merkmale im Wert einer Abgabe (nach dem Stichtag): n = nachgetragen, e = Ersatz, o = ohne Termin */
  abgMerk(e) { const m = /^d\d{8}([a-z]*?)(?:v\d+)?(?:l\d+)?$/.exec(String((e && e.value) || "")); return m ? m[1] : ""; },
  /* ---- Einführung im laufenden Projekt: Bestand übernehmen ----
     Ereignis best (Stufe = Schlüssel der Abgabe oder «all»); Wert: abg = vor Einführung abgegeben · frei = vor Einführung freigegeben · nicht = nicht übernehmen · zur = Übernahme zurückgenommen;
     danach d<JJJJMMTT> = Stichtag und am Schluss k, wenn Kennungen gewünscht sind. Je Fassung gilt der letzte Eintrag; «zur» hebt ihn auf (gelöscht wird nichts).
     Für Bestand entstehen keine Aufgaben, es wird nichts kopiert und nichts am Zielordner verändert. */
  BEST: { abg: "abgegeben (Bestand)", frei: "freigegeben (Bestand)", pruef: "normal prüfen", nicht: "aus der Prüfung genommen" },
  /* Was «aus der Prüfung nehmen» bedeutet (steht überall, wo man es wählen kann) */
  BEST_NICHT: "Die Version erscheint grau, zählt in keiner Kennzahl und läuft nicht durch die Prüfung. Eine neue Version läuft normal.",
  bestArt(e) { const m = /^(abg|frei|nicht|zur)/.exec(String((e && e.value) || "")); return m ? m[1] : ""; },
  /* Stichtag eines Eintrags als Datum (TT.MM.JJJJ) */
  bestDatum(e) { const m = /d(\d{4})(\d\d)(\d\d)/.exec(String((e && e.value) || "")); return m ? m[3] + "." + m[2] + "." + m[1] : ""; },
  /* Geltende Bestand-Einträge eines Dokuments: je Fassung der letzte, ohne zurückgenommene (gemerkt, bis sich das Protokoll ändert) */
  bestList(row) {
    if (row._bN === this.events.length && row._bE === this.events) return row._b;
    const cur = row.fassungen || [], m = new Map();
    for (const e of this.eventsOf(row)) if (e.type === "best") m.set(cur.includes(e.versionId) ? "cur" : e.versionId, e);
    row._b = [...m.values()].filter(e => { const a = this.bestArt(e); return a && a !== "zur"; }).sort((x, y) => x.ts - y.ts); row._bN = this.events.length; row._bE = this.events;
    return row._b;
  },
  bestOf(row, fassung) { const l = this.bestList(row); if (!l.length) return null; const cur = row.fassungen || [], isCur = !fassung || cur.includes(fassung); return l.find(e => isCur ? cur.includes(e.versionId) : e.versionId === fassung) || null; },
  /* Anfangsstand festhalten. o: { art: abg | frei | nicht, abgKey, stichtag: JJJJ-MM-TT, bemerkung, kennung, fassung/tcVersionId/revision (für eine ältere Version), fund, sicherheit, lauf } */
  async bestWrite(cfg, row, o) {
    const alt = !!o.fassung && !row.fassungen.includes(o.fassung), a = o.art === "nicht" ? null : this.abgaben(cfg).find(x => x.key === o.abgKey), tag = String(o.stichtag || "").replace(/\D/g, "").slice(0, 8);
    if (o.art === "abg" && !a) throw new Error("Für «abgegeben (Bestand)» fehlt die Abgabe.");
    /* Lief die aktuelle Version schon in der Prüfung, sind ihre offenen Aufgaben nicht mehr nötig: mit Begründung schliessen (im Hintergrund) */
    let ids = {}; const p = alt ? null : this.state(cfg, row), st = p && p.status === "running" ? p.stages[p.index] : null;
    if (st && (st.notifies || []).length) { try { const all = await this.stageTodos(st); for (const u of st.persons) if (!st.votes[u] && all[u]) ids[u] = all[u]; } catch (e) { ids = {}; } }
    const n = Object.keys(ids).length;
    if (n && this.aussen("Aufgaben zu «" + row.datei + "» (Bestand) schliessen")) this.bg("Aufgaben zu «" + row.datei + "» (Bestand)", () => Promise.all(Object.values(ids).map(async id => {
      try { await TC.rest("comments", { method: "POST", body: { objectId: id, objectType: "TODO", description: "Diese Prüfung ist nicht mehr nötig: «" + row.datei + "» wurde bei der Einführung als Bestand übernommen (" + this.BEST[o.art] + ")." } }); } catch (e) { /* Kommentar ist nur eine Zusatzinformation */ }
      await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); })));
    return this.write({ fileId: row.key, versionId: alt ? o.fassung : row.fassung, stage: a ? a.key : "all", type: "best", value: o.art + (tag.length === 8 ? "d" + tag : "") + (o.kennung ? "k" : "") },
      Object.assign({ datei: row.datei, anfangsstand: this.BEST[o.art], abgabe: a ? a.name : null, stichtag: o.stichtag || null, bemerkung: o.bemerkung || "", tcFileId: row.file.id, tcVersionId: alt ? o.tcVersionId || null : row.file.versionId, revision: alt ? o.revision || null : (typeof row.file.revision === "number" ? row.file.revision : null), fund: o.fund || null, sicherheit: o.sicherheit || null, lauf: o.lauf || null, aufgabenGeschlossen: n }, o.pu ? { projektuebernahme: o.pu } : {}));
  },
  /* Übernahme zurücknehmen: je geltendem Eintrag ein weiterer Eintrag «zur»; danach steht das Dokument wie vorher */
  async bestUndo(cfg, row, bemerkung) {
    const l = this.bestList(row).slice(); let zu = 0; for (const e of l) { try { zu += (await this.content(e)).aufgabenGeschlossen || 0; } catch (x) { /* Eintrag nicht lesbar */ } }
    for (const e of l) await this.write({ fileId: row.key, versionId: e.versionId, stage: e.stage, type: "best", value: "zur" }, { datei: row.datei, bemerkung: bemerkung || "", zurueckgenommen: this.BEST[this.bestArt(e)] });
    /* Wurden beim Übernehmen Aufgaben geschlossen und läuft die Prüfung jetzt wieder: neue Aufgaben für die laufende Stufe (im Hintergrund) */
    if (zu) { const p = this.state(cfg, row), st = p.status === "running" ? p.stages[p.index] : null, users = st ? st.persons.filter(u => !st.votes[u] && !this.isTest(u)) : [];
      if (users.length) this.bg("Aufgaben zu «" + row.datei + "»", async () => { const r = await this.createTodos(cfg, [{ row, stage: st, users }], { neu: true }); if (r.errors.length) throw new Error(r.errors.join("; ")); }); }
    return l.length;
  },
  /* Vorschlag für den Anfangsstand eines Dokuments.
     o: { stichtag: Zeit (Beginn des Tages), ohneFund: frei | pruef, spalte: Titel der Spalte im Modellplan oder leer }, files: Dateiliste des Projekts, vers: Versionen unserer Datei [{ n, keys, date, versionId, size }] oder null
     Ergebnis: { lage, art, abgKey, alt: { fassung, rev, tcVersionId, date, abgKey } | null, sicher: true | false | null, abgAbgeleitet, fund: Text, fundDatei, hinweis }
     Zwei getrennte Angaben: sicher = der INHALT ist sicher erkannt (z. B. gleicher Fingerabdruck wie unsere Version); abgAbgeleitet = die ABGABE ist nur aus dem Termin abgeleitet
     (mehrere Abgaben teilen sich den Zielordner) – dann «Abgabe nach Termin – bitte prüfen», auch wenn der Inhalt sicher ist. */
  bestVorschlag(cfg, row, o, files, vers) {
    const res = { lage: "", art: "pruef", abgKey: "", alt: null, sicher: null, abgAbgeleitet: false, fund: "–", fundDatei: null, hinweis: "", brauchtVersionen: false };
    if (!row.file) { res.lage = "fehlt"; res.art = ""; res.fund = "–"; return res; }
    const f = row.file, ab = this.abgInfo(cfg, row), list = ab ? ab.list : [], tF = Date.parse(f.modifiedOn), nach = isFinite(tF) && tF >= o.stichtag /* am Stichtag oder später hochgeladen */, low = s => String(s || "").trim().toLowerCase();
    const vorTermin = l => l.filter(a => a.termin && a.termin <= o.stichtag + 864e5 - 1).pop() || l[0] || null;
    res.abgKey = ab && ab.cur ? ab.cur.key : "";
    /* 1. Spalte im Modellplan, falls gewählt */
    const zelle = o.spalte ? String((row.raw || {})[o.spalte] || "").trim() : "";
    if (zelle) {
      const a = list.find(x => low(x.name) === low(zelle));
      if (a) { res.lage = "spalte"; res.art = "abg"; res.abgKey = a.key; res.sicher = true; res.fund = "gemäss Modellplan: «" + zelle + "»"; return res; }
      if (/^freigegeben/i.test(zelle)) { res.lage = "spalte"; res.art = "frei"; res.sicher = true; res.fund = "gemäss Modellplan: «" + zelle + "»"; return res; }
      if (/^pr(ü|ue)f/i.test(zelle)) { res.lage = "spalte"; res.art = "pruef"; res.sicher = true; res.fund = "gemäss Modellplan: «" + zelle + "»"; return res; }
      if (/^(nicht|-|–|—)/i.test(zelle)) { res.lage = "spalte"; res.art = "nicht"; res.sicher = true; res.fund = "gemäss Modellplan: «" + zelle + "»"; return res; }
      res.hinweis = "Im Modellplan steht «" + zelle + "» – das passt zu keiner Abgabe" + (this.abgaben(cfg).some(x => low(x.name) === low(zelle)) ? " mit Termin für dieses Dokument" : "") + ". ";
    }
    const hSpalte = !!res.hinweis; /* Spalte im Modellplan passt zu nichts: dann ist auch der Inhalt nicht sicher */
    /* 2. Kopie im Zielordner einer Abgabe (gleicher Dateiname, auch in Unterordnern) */
    const ziel = list.filter(a => a.zielOrdnerId).map(a => ({ a, fo: (TC.folders || []).find(x => x.id === a.zielOrdnerId) })).filter(x => x.fo);
    const kopien = (files || []).filter(x => low(x.name) === low(f.name) && x.id !== f.id && ziel.some(z => (x.path || "").startsWith(z.fo.path))).sort((x, y) => String(y.modifiedOn).localeCompare(String(x.modifiedOn)));
    const gleich = (x, y) => x.hash && y.hash ? x.hash === y.hash : null; /* null = kein Fingerabdruck: dann Grösse vergleichen */
    if (kopien.length) {
      const k = kopien.find(x => gleich(x, f) === true) || kopien[0], abs = ziel.filter(z => (k.path || "").startsWith(z.fo.path)).map(z => z.a), a = abs.length > 1 ? vorTermin(abs) : abs[0];
      const g = gleich(k, f), ohneFp = g === null, same = ohneFp ? (k.size != null && k.size === f.size) : g, dK = this.bestTT(k.modifiedOn);
      res.abgKey = a.key; res.abgAbgeleitet = abs.length > 1; res.fundDatei = { id: k.id, versionId: k.versionId, pfad: k.path, revision: this.revNum(k), geaendert: k.modifiedOn || null };
      if (kopien.length > 1 && new Set(kopien.map(x => x.path)).size > 1) res.hinweis += "Mehrere Kopien in den Zielordnern gefunden. ";
      if (abs.length > 1 && !abs.some(x => x.termin && x.termin <= o.stichtag + 864e5 - 1)) res.hinweis += "Mehrere Abgaben teilen sich diesen Ordner, keine hat einen Termin vor dem Stichtag. ";
      if (same) { res.lage = "gleich"; res.art = "abg"; res.sicher = !ohneFp && !nach && !hSpalte; res.fund = (ohneFp ? "gleiche Grösse wie unsere Version " : "gleicher Inhalt wie unsere Version ") + VNR(this.revNum(f) || 1) + (ohneFp ? " (kein Fingerabdruck)" : ""); if (nach) res.hinweis += "Unsere Datei wurde nach dem Stichtag geändert. "; return res; }
      /* anderer Inhalt: passt er zu einer unserer älteren Versionen? */
      if (!vers) { res.brauchtVersionen = true; }
      const alte = (vers || []).filter(v => !v.keys.some(x => row.fassungen.includes(x))), tr = alte.find(v => k.hash ? v.keys.includes(k.hash) : (v.size != null && v.size === k.size));
      if (tr) { res.lage = "aelter"; res.alt = { fassung: tr.keys[0], rev: tr.n, tcVersionId: tr.versionId || null, date: tr.date, abgKey: a.key }; res.art = nach ? "pruef" : o.ohneFund; res.sicher = nach && !!k.hash && !hSpalte;
        res.abgKey = (list[list.findIndex(x => x.key === a.key) + 1] || a).key; res.fund = "anderer Inhalt: entspricht unserer Version " + VNR(tr.n) + (dK ? " (dort vom " + dK + ")" : ""); return res; }
      /* passt zu keiner unserer Versionen (z. B. beim Empfänger verändert): abgegeben, Version unbekannt */
      const vor = alte.filter(v => v.date && Date.parse(v.date) < o.stichtag).sort((x, y) => y.n - x.n)[0];
      res.lage = "unbekannt"; res.sicher = false; res.fund = "anderer Inhalt" + (dK ? " (dort vom " + dK + ")" : "") + " – passt zu keiner unserer Versionen";
      if (nach && vor) { res.alt = { fassung: vor.keys[0], rev: vor.n, tcVersionId: vor.versionId || null, date: vor.date, abgKey: a.key, unbekannt: true }; res.art = "pruef"; res.abgKey = (list[list.findIndex(x => x.key === a.key) + 1] || a).key; }
      else if (nach) { res.art = "pruef"; res.hinweis += "Unsere Datei wurde nach dem Stichtag geändert; welche Version abgegeben wurde, ist nicht bekannt. "; }
      else res.art = "abg";
      return res;
    }
    /* 3. Keine Kopie: nach dem Stichtag geliefert → normal prüfen; sonst gemäss Vorgabe */
    if (nach) { res.lage = "nach"; res.art = "pruef"; res.sicher = !res.hinweis; res.fund = "nicht gefunden"; res.hinweis += "nach dem Stichtag geändert"; return res; }
    res.lage = "ohne"; res.art = o.ohneFund === "pruef" ? "pruef" : "frei"; res.sicher = false; res.fund = "nicht gefunden"; return res;
  },
  bestTT(t) { const d = new Date(t); return isNaN(d) ? "" : String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear(); },

  /* ---- Übersteuern (Direkt freigeben): bewusste Ausnahme, immer mit Grund und Bemerkung im Protokoll ----
     Ereignis ovr (Stufe = Abgabe oder «all»), Wert: stufe = nur die laufende Stufe abgeschlossen · schluss = alle Stufen abgeschlossen · weiter = abgegeben, Prüfung läuft weiter */
  OVR_GRUENDE: ["Dringlichkeit", "Abwesenheit (Ferien, Krankheit)", "Kleine Änderung", "Anderes"],
  ovrGruende(cfg) { const l = (cfg.ovrGruende || []).map(s => String(s).trim()).filter(Boolean); return l.length ? l : this.OVR_GRUENDE; },
  /* Steht die Person bei diesem Dokument in einer Stufe? (Z/ING aus dem Modellplan zählen nur, wenn sie dadurch einer Stufe zugewiesen sind) */
  inDocProcess(cfg, row, user) { return this.docStages(cfg, row).some(s => this.persons(cfg, row, s).includes(user)); },
  docPersons(cfg, row) { return [...new Set(this.docStages(cfg, row).flatMap(s => this.persons(cfg, row, s)))]; },
  /* Prüft die Person irgendwo im Projekt? (Voraussetzung für «in Vertretung») */
  inAnyProcess(cfg, rows, user) { return rows.some(r => !r.mit && this.inDocProcess(cfg, r, user)); },
  ovrOf(row, fassung) { return this.eventsOf(row).filter(e => e.type === "ovr" && (fassung ? e.versionId === fassung : row.fassungen.includes(e.versionId))); },
  async override(cfg, row, o) {
    if (!this.einrMelden()) throw this.einrFehler("Übersteuern");
    const p = this.state(cfg, row), ab = this.abgInfo(cfg, row), abg = ab && !ab.choose ? ab.cur : null, nm = id => this.nameOf(id);
    const offen = p.status === "released" || p.index < 0 ? [] : p.stages.slice(p.index, o.umfang === "stufe" ? p.index + 1 : undefined);
    const wert = o.umfang === "stufe" ? "stufe" : o.pruefung === "weiter" ? "weiter" : "schluss";
    const uebersprungen = offen.map(st => ({ stufe: st.name, offen: st.persons.filter(u => !st.votes[u]).map(nm), stimmen: Object.values(st.votes).map(v => nm(v.user) + ": " + this.VOTES[v.value]) }));
    const text = "Übersteuert durch " + nm(TC.user.id) + (o.vertretung ? " in Vertretung von " + nm(o.vertretung) : "") + " · Grund: " + o.grund + " · " + o.bemerkung;
    /* Aufgaben der übersteuerten Stufen: Kommentar und Abschluss folgen im Hintergrund */
    if (this.aussen("Aufgaben übersteuerter Stufen")) this.bg("Aufgaben zu «" + row.datei + "» (übersteuert)", async () => { for (const st of offen) {
      const ids = (st.notifies || []).length || st.notify ? await this.stageTodos(st) : {};
      await Promise.all(st.persons.filter(x => !st.votes[x]).map(async u => { const id = ids[u]; if (!id) return;
        try { await TC.rest("comments", { method: "POST", body: { objectId: id, objectType: "TODO", description: (wert === "weiter" ? "Das Dokument wurde abgegeben, bevor die Prüfung abgeschlossen ist. Deine Prüfung bleibt offen. " : "Diese Prüfung ist nicht mehr nötig. ") + text } }); } catch (e) { console.warn("Kommentar im ToDo beim Übersteuern", e); }
        if (wert !== "weiter") await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); })); } });
    for (const [i, st] of offen.entries()) {
      if (wert === "weiter") continue;
      /* Zurückgewiesene oder mit «abgelehnt» belastete Stufe: zuerst zurücksetzen, sonst bliebe das Dokument zurückgewiesen */
      if (i === 0 && (p.status === "rejected" || st.complete || Object.values(st.votes).some(v => v.value === "nok"))) await this.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "undo" }, { datei: row.datei, grund: "Übersteuert" }, { sicher: true });
      await this.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "close" }, { datei: row.datei, grund: "Übersteuert: " + o.grund }, { sicher: true });
    }
    /* Vertretung (Fall 2): die vertretene Person und die Prüfenden der ersten Stufe (in der Regel die Zeichnerin) erhalten eine Aufgabe zur Kenntnis */
    const info = {};
    if (o.fall === 2) { const st1 = this.docStages(cfg, row)[0], an = [...new Set([o.vertretung].concat(st1 ? this.persons(cfg, row, st1) : []))].filter(u => u && u !== TC.user.id && !this.isTest(u));
      await Promise.all(an.map(async u => { try { const t = await this.todo("Zur Kenntnis – übersteuert: " + row.datei, "Das Dokument «" + row.datei + "» wurde übersteuert, ohne dass du daran beteiligt warst. " + text + (abg ? " · Abgabe «" + abg.name + "»" : "") + ". Diese Aufgabe dient nur der Information; du kannst sie schliessen, wenn du es gesehen hast.", u, 7); info[u] = t.id; } catch (e) { console.warn("Meldung zur Vertretung", e); } })); }
    return this.write({ fileId: row.key, versionId: row.fassung, stage: abg ? abg.key : "all", type: "ovr", value: wert }, { datei: row.datei, infoTodos: info, informiert: Object.keys(info).map(nm), grund: o.grund, bemerkung: o.bemerkung, fall: o.fall, vertretung: o.vertretung ? nm(o.vertretung) : null, vertretungId: o.vertretung || null, uebersprungen, standVorher: p.status, abgabe: abg ? abg.name : null, termin: abg ? abg.termin : null, tcFileId: row.file.id, tcVersionId: row.file.versionId, revision: typeof row.file.revision === "number" ? row.file.revision : null });
  },
  /* ---- Abgabe-Nachweis: welche Datei und Version ist beim Empfänger entstanden? ---- */
  NO_WRITE: p => "Kein Schreibrecht im Zielordner «" + p + "». Es wurde nichts kopiert. Bitte das Schreibrecht in Trimble Connect durch die Projektadministration einrichten lassen.",
  _zr: {},
  /* Schreibrecht im Zielordner, soweit Trimble Connect es am Ordner ausweist (2 Minuten gemerkt). Unbekannt gilt als erlaubt; ein «403» beim Kopieren wird zusätzlich abgefangen. */
  async zielRecht(folderId) {
    const c = this._zr[folderId]; if (c && Date.now() - c.ts < 120000) return c.ok;
    let ok = true;
    try { const f = await TC.rest("folders/" + encodeURIComponent(folderId)), p = String((f && (f.permission || f.access || f.accessLevel)) || "").toUpperCase(); if (p && !/WRITE|FULL|EDIT|ADMIN|OWNER/.test(p)) ok = false; }
    catch (e) { if (TC.istStatus(e, 403)) ok = false; }
    this._zr[folderId] = { ok, ts: Date.now() }; return ok;
  },
  revNum(o) { const n = o && (typeof o.revision === "number" ? o.revision : parseInt(o.revision, 10)); return n > 0 ? n : null; },
  /* Die Kopie im Zielordner: aus der Antwort von Trimble Connect, sonst über den Dateinamen im Ordner. Scheitert das, bleibt der Nachweis ohne Versionsnummer – die Abgabe gilt trotzdem. */
  async zielDatei(folderId, name, res) {
    let o = Array.isArray(res) ? res[0] : res; if (o && o.file) o = o.file;
    try { if (!(o && o.id && o.versionId && this.revNum(o))) { const it = (await TC.items(folderId) || []).find(i => i.type === "FILE" && i.name === name); if (it) o = it; } } catch (e) { console.warn("Abgabe-Nachweis", e); }
    return { ordnerId: folderId, id: (o && o.id) || null, versionId: (o && o.versionId) || null, rev: this.revNum(o) };
  },
  /* Version beim Empfänger aus dem Ereignis (steht im Dateinamen des Protokolls, darum ohne Nachladen lesbar) */
  zielRev(e) { const m = /v(\d+)/.exec(String((e && e.value) || "")); return m ? +m[1] : null; },
  /* Letzter Stand einer Abgabe beim Empfänger: die Abgabe selbst oder ein späterer «Nachtrag Links» (alink) */
  zielStand(row, done) { if (!done) return null; return this.eventsOf(row).filter(e => (e.type === "alink" || e.type === "arest") && e.stage === done.stage && e.versionId === done.versionId && e.ts > done.ts).pop() || done; },
  linkFehl(row, done) { const m = /l(\d+)$/.exec(String((this.zielStand(row, done) || {}).value || "")); return m ? +m[1] : 0; },

  /* ---- Links im Modell: beim Abgeben eines IFC die Verweise auf Dokumente eintragen (PropertySet mit Name und Link je Dokument) ---- */
  LINK_STD: { an: true, pset: "CH_04_Dokumente", name: "Dokument_{n}_Name", link: "Dokument_{n}_Link", form: "https://web.connect.trimble.com/projects/{projekt}/viewer/2D?id={datei}" },
  linkCfg(cfg) { return Object.assign({}, this.LINK_STD, cfg.links || {}); },
  linkOn(cfg) { return !!this.linkCfg(cfg).an && typeof IFCLINKS !== "undefined"; },
  async bytes(fileId, versionId) { const r = await fetch(await TC.downloadUrl(fileId, versionId)); if (!r.ok) throw new Error("Datei nicht lesbar (HTTP " + r.status + ")"); return new Uint8Array(await r.arrayBuffer()); },
  /* IFC verlustfrei lesen und gleich wieder schreiben: UTF-8, sonst Byte für Byte (latin1) */
  ifcText(b) { try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(b), enc: "utf8" }; } catch (e) { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return { text: s, enc: "latin1" }; } },
  ifcBytes(text, enc) { if (enc === "utf8") return new TextEncoder().encode(text); const b = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) b[i] = text.charCodeAt(i) & 255; return b; },
  /* Wo liegt ein Dokument beim Empfänger? Der Name führt zur Zeile im Modellplan, der Link zeigt auf die abgegebene Kopie im selben Zielordner */
  async linkLookup(cfg, zielOrdnerId, names) {
    const L = this.linkCfg(cfg), keys = this.abgaben(cfg).filter(a => a.zielOrdnerId === zielOrdnerId).map(a => a.key), out = new Map(), by = new Map();
    for (const r of this.planRows || []) for (const n of [r.datei].concat(r.namen || [])) if (n && !by.has(n.toLowerCase())) by.set(n.toLowerCase(), r.mit || r);
    for (const n of names) { const r = by.get(String(n).toLowerCase()); if (!r) { out.set(n, { fehlt: "unbekannt" }); continue; }
      let id = null, ver = null;
      for (const e of this.eventsOf(r).filter(e => (e.type === "adone" || e.type === "alink" || e.type === "arest") && keys.includes(e.stage)).reverse()) { const c = await this.content(e); if (c.zielFileId) { id = c.zielFileId; ver = c.zielVersionId; break; } }
      out.set(n, id ? { link: L.form.split("{projekt}").join(TC.project.id).split("{datei}").join(id).split("{version}").join(ver || "") } : { fehlt: "nichtAbgegeben" }); }
    return out;
  },
  linkText(b, nach) { if (!b) return ""; const f = b.fehlend.length, n = b.gesetzt; return (nach ? "Nachtrag Links: " : "") + n + (n === 1 ? " Link" : " Links") + " eingetragen" + (b.ergaenzt ? " (" + b.ergaenzt + (b.ergaenzt === 1 ? " Merkmal" : " Merkmale") + " ergänzt)" : "") + (f ? ", " + f + (f === 1 ? " fehlt" : " fehlen") + " noch" : ""); },
  /* Modell mit eingetragenen Links in den Zielordner schreiben. Gibt null zurück, wenn im Modell keine Dokumentnamen stehen oder kein Link einzutragen ist (dann wird wie üblich kopiert). */
  /* Zuletzt gelesene Modelle merken: die Vorschau vor dem Abgeben und das Abgeben selbst lesen dieselbe Datei */
  _ifc: new Map(),
  async ifcOf(row, versionId) { const k = row.file.id + "|" + versionId; if (this._ifc.has(k)) return this._ifc.get(k); const t = this.ifcText(await this.bytes(row.file.id, versionId)); this._ifc.set(k, t);
    /* Das Modell ist ohnehin gelesen: GUID-Liste für die Zuordnung von BCF-Themen ablegen (im Hintergrund, Fehler still) */
    if (TC.guidListSave && this.can && this.can.nutzen) setTimeout(() => { try { TC.guidListSave(row.file.id, versionId, TC.ifcGuids(t.text), row.file.name); } catch (e) { /* still */ } }, 0); while (this._ifc.size > 12) this._ifc.delete(this._ifc.keys().next().value); return t; },
  /* Vor dem Abgeben: Welche Links würden in diesem Modell fehlen? «gleich» = Dateinamen, die im selben Durchgang mit abgegeben werden */
  async linkVorschau(cfg, row, a, gleich) {
    /* Läuft auch, wenn das Eintragen der Links ausgeschaltet ist: Die Warnung «Dokumente zum Modell noch nicht abgegeben» gilt unabhängig davon */
    if (typeof IFCLINKS === "undefined" || !a.zielOrdnerId || !a.pin || !/\.ifc$/i.test(row.file.name)) return null;
    const c = a.pin.ev ? await this.content(a.pin.ev) : {}, ver = row.fassungen.includes(a.pin.f) ? row.file.versionId : c.tcVersionId; if (!ver) return null;
    const sc = IFCLINKS.scan((await this.ifcOf(row, ver)).text, this.linkCfg(cfg)); if (!sc.namen.length) return null;
    const lk = await this.linkLookup(cfg, a.zielOrdnerId, sc.namen), mit = new Set((gleich || []).map(n => String(n).toLowerCase()));
    /* Stand des fehlenden Dokuments in Worten, damit klar ist, was noch zu tun ist */
    const by = new Map(); for (const r of this.planRows || []) for (const n of [r.datei].concat(r.namen || [])) if (n && !by.has(n.toLowerCase())) by.set(n.toLowerCase(), r.mit || r);
    const stand = n => { const r = by.get(n.toLowerCase()); if (!r) return "nicht im Modellplan"; if (!r.file) return "noch nicht geliefert"; const st = (r.proc || this.state(cfg, r)).status; return st === "released" ? "freigegeben, aber noch nicht abgegeben" : st === "rejected" ? "zurückgewiesen" : st === "running" || st === "unassigned" ? "noch in Prüfung" : "noch nicht geprüft"; };
    return { gesamt: sc.namen.length, fehlend: sc.namen.filter(n => !lk.get(n).link && !mit.has(n.toLowerCase())).map(n => ({ name: n, grund: lk.get(n).fehlt, stand: stand(n), row: by.get(n.toLowerCase()) || null })) };
  },
  async linkCopy(cfg, row, zielOrdnerId, folderId, versionId) {
    const L = this.linkCfg(cfg), t = await this.ifcOf(row, versionId), sc = IFCLINKS.scan(t.text, L);
    if (!sc.namen.length) return null;
    const lk = await this.linkLookup(cfg, zielOrdnerId, sc.namen), res = IFCLINKS.apply(t.text, L, n => lk.get(n)), b = res.bericht;
    const links = { gesetzt: b.gesetzt, ersetzt: b.ersetzt, ergaenzt: b.ergaenzt, fehlend: b.fehlend.map(f => ({ name: f.name, grund: f.grund })), namen: sc.namen.slice(0, 400) /* alle Dokumente, die das Modell nennt (für «Link zeigt auf eine ersetzte Datei») */ };
    if (!b.gesetzt) return { links, up: null };
    const v = IFCLINKS.verify(t.text, res.text, L);
    if (!v.ok) throw new Error("Die Kontrolle nach dem Eintragen der Links ist fehlgeschlagen (ausser den Links hätte sich etwas geändert). Es wurde nichts abgegeben.");
    return { links, up: await TC.uploadText(folderId, row.file.name, this.ifcBytes(res.text, t.enc)) };
  },
  /* Links nachliefern: dieselbe abgegebene Version nochmals mit den heute bekannten Links schreiben – neue Version beim Empfänger, unsere Version bleibt */
  async linksNach(cfg, row, a) {
    if (!this.aussen("Links nachliefern")) throw this.einrFehler("Links nachliefern");
    const done = a.done; if (!done) throw new Error("Noch nicht abgegeben.");
    { const u = this.abgUeberholt(cfg, row, done); if (u) throw new Error("Diese Abgabe ist überholt durch «" + u.name + "». Links lassen sich nur bei der neusten Abgabe nachliefern – sonst läge beim Empfänger die alte Version zuoberst."); }
    const st = this.zielStand(row, done), c = await this.content(st), c0 = await this.content(done), ver = row.fassungen.includes(done.versionId) ? row.file.versionId : c0.tcVersionId;
    if (!ver || !c.zielOrdnerId) throw new Error("Die abgegebene Version oder ihr Zielordner ist nicht mehr auffindbar.");
    if (!await this.zielRecht(a.zielOrdnerId)) throw new Error(this.NO_WRITE(c.zielPfad || ""));
    const r = await this.linkCopy(cfg, row, a.zielOrdnerId, c.zielOrdnerId, ver);
    if (!r || !r.up) return { nichts: true, links: r && r.links };
    const ziel = await this.zielDatei(c.zielOrdnerId, row.file.name, { id: r.up && (r.up.fileId || (r.up.file && r.up.file.id)) });
    if (!ziel.versionId) ziel.id = c.zielFileId || ziel.id; /* Version nicht ermittelbar: bei der bekannten Datei bleiben */
    await this.write({ fileId: row.key, versionId: done.versionId, stage: a.key, type: "alink", value: (ziel.rev ? "v" + ziel.rev : "") + (r.links.fehlend.length ? "l" + r.links.fehlend.length : "") || "x" }, { datei: row.datei, abgabe: a.name, zielPfad: c.zielPfad, zielOrdnerId: c.zielOrdnerId, zielFileId: ziel.id || c.zielFileId, zielVersionId: ziel.versionId, zielRevision: ziel.rev, revision: c0.revision ?? null, links: r.links, linkText: this.linkText(r.links, true) });
    return { links: r.links };
  },
  /* Abgegebene Datei beim Empfänger wiederherstellen (gelöscht oder verschoben): dieselbe Version nochmals in denselben Ordner legen, bei Modellen mit den heute bekannten Links */
  async abgRestore(cfg, row, a) {
    if (!this.aussen("Wiederherstellen")) throw this.einrFehler("Wiederherstellen");
    const done = a.done; if (!done) throw new Error("Noch nicht abgegeben.");
    { const u = this.abgUeberholt(cfg, row, done); if (u) throw new Error("Diese Abgabe ist überholt durch «" + u.name + "». Wiederherstellen lässt sich nur die neuste Abgabe – sonst läge beim Empfänger die alte Version zuoberst."); }
    const c0 = await this.content(done), cS = await this.content(this.zielStand(row, done)), ver = row.fassungen.includes(done.versionId) ? row.file.versionId : c0.tcVersionId;
    if (!ver) throw new Error("Die abgegebene Version ist in Trimble Connect nicht mehr auffindbar.");
    if (!a.zielOrdnerId) throw new Error("Für diese Abgabe ist kein Zielordner gewählt.");
    if (!await this.zielRecht(a.zielOrdnerId)) throw new Error(this.NO_WRITE(c0.zielPfad || ""));
    const z = { zielOrdnerId: a.zielOrdnerId, quellOrdnerId: "", zielMap: {} }, t = this.copyTarget(z, row.file.parentId, row.file.path); if (!t) throw new Error("Der Zielordner der Abgabe wurde nicht gefunden.");
    const fid = t.id || await this.ensureFolder(z, t.path); let res = null, links = null;
    if (this.linkOn(cfg) && /\.ifc$/i.test(row.file.name)) { const lc = await this.linkCopy(cfg, row, a.zielOrdnerId, fid, ver); if (lc) { links = lc.links; if (lc.up) res = { id: lc.up.fileId || (lc.up.file && lc.up.file.id) || null }; } }
    if (!res) res = await TC.rest("files", { method: "POST", body: { parentId: fid, parentType: "FOLDER", fromFileVersionId: ver, mergeExisting: true } });
    const ziel = await this.zielDatei(fid, row.file.name, res);
    if (cfg.tags && ziel.id) { try { await this.tagSet(a.name, ziel.id); } catch (e) { console.warn("Kennung der Abgabe nicht gesetzt", e); } }
    return this.write({ fileId: row.key, versionId: done.versionId, stage: a.key, type: "arest", value: (ziel.rev ? "v" + ziel.rev : "") + (links && links.fehlend.length ? "l" + links.fehlend.length : "") || "x" }, { datei: row.datei, abgabe: a.name, zielPfad: t.path, zielOrdnerId: fid, zielFileId: ziel.id, zielVersionId: ziel.versionId, zielRevision: ziel.rev, revision: c0.revision ?? null, links, linkText: ["wiederhergestellt", this.linkText(links)].filter(Boolean).join("; "), altFileId: cS.zielFileId || c0.zielFileId || null, neueDatei: !!(ziel.id && ziel.id !== (cS.zielFileId || c0.zielFileId)) });
  },
  /* Ist eine Abgabe überholt? Ja, wenn dasselbe Dokument später für eine andere Abgabe in denselben Ordner des Empfängers abgegeben wurde (dort ist es dieselbe Datei).
     Ergebnis: { key, name, ev } der neusten späteren Abgabe – oder null. «Links nachliefern» und «Wiederherstellen» gibt es nur bei der neusten Abgabe. */
  abgUeberholt(cfg, row, done) {
    if (!done) return null; const ab = this.abgaben(cfg), a0 = ab.find(x => x.key === done.stage); if (!a0 || !a0.zielOrdnerId) return null;
    const sp = this.eventsOf(row).filter(e => e.type === "adone" && e.ts > done.ts && e.stage !== done.stage && ab.some(x => x.key === e.stage && x.zielOrdnerId === a0.zielOrdnerId)).pop();
    return sp ? { key: sp.stage, name: (ab.find(x => x.key === sp.stage) || {}).name || "Abgabe", ev: sp } : null;
  },
  /* Höchste Version, die wir je in den Ordner dieses Empfängers geschrieben haben (über alle Abgaben des Dokuments) */
  zielRevMax(cfg, row, zielOrdnerId) { const ab = this.abgaben(cfg); return Math.max(0, ...this.eventsOf(row).filter(e => /^(adone|alink|arest)$/.test(e.type) && ab.some(x => x.key === e.stage && x.zielOrdnerId === zielOrdnerId)).map(e => this.zielRev(e) || 0)); },
  /* Dokumente, deren Kopie beim Empfänger nach dem Stand des Modells neu angelegt wurde («Wiederherstellen» nach dem Löschen): Der Link im abgegebenen Modell zeigt dann auf die
     gelöschte Datei. Liefert die Namen der betroffenen Dokumente, die das Modell nennt. Ohne Wiederherstellung seit dem Stand des Modells wird nichts gelesen. */
  async linkVeraltet(cfg, row, a, st, c) {
    if (!/\.ifc$/i.test((row.file || {}).name || "")) return [];
    const keys = this.abgaben(cfg).filter(x => x.zielOrdnerId === a.zielOrdnerId).map(x => x.key), re = this.events.filter(e => e.type === "arest" && e.ts > st.ts && keys.includes(e.stage) && !row.keys.includes(e.fileId));
    if (!re.length) return [];
    let namen = (c.links || {}).namen;
    if (!namen) { try { const c0 = await this.content(a.done), ver = row.fassungen.includes(a.done.versionId) ? row.file.versionId : c0.tcVersionId; namen = ver && typeof IFCLINKS !== "undefined" ? IFCLINKS.scan((await this.ifcOf(row, ver)).text, this.linkCfg(cfg)).namen : []; } catch (e) { console.warn("Links: Modell nicht lesbar", e); namen = []; } }
    const out = [];
    for (const e of re) { const r = (this.planRows || []).find(x => !x.mit && x.keys.includes(e.fileId)); if (!r) continue; const ce = await this.content(e); if (ce.neueDatei === false) continue;
      const hit = namen.find(n => [r.datei].concat(r.namen || []).some(x => String(x).toLowerCase() === String(n).toLowerCase())); if (hit && !out.includes(hit)) out.push(hit); }
    return out;
  },
  /* Abgegebene Modelle (neuste Abgabe je Empfänger), deren Link auf dieses Dokument nach dem Wiederherstellen nicht mehr stimmt */
  async linkBetroffen(cfg, row, a) {
    const out = [];
    for (const r of this.planRows || []) { if (r.mit || !r.file || r === row || !/\.ifc$/i.test(r.file.name)) continue;
      for (const x of ((this.abgInfo(cfg, r) || {}).list || [])) { if (!x.done || x.done.bestand || x.zielOrdnerId !== a.zielOrdnerId || this.abgUeberholt(cfg, r, x.done)) continue;
        try { const st = this.zielStand(r, x.done), alt = await this.linkVeraltet(cfg, r, x, st, await this.content(st)); if (alt.some(n => [row.datei].concat(row.namen || []).some(y => String(y).toLowerCase() === String(n).toLowerCase()))) out.push({ row: r, a: x }); } catch (e) { console.warn("Betroffene Modelle", e); } } }
    return out;
  },
  /* Für ein abgegebenes Modell: Welche fehlenden Links lassen sich heute nachliefern (Dokument liegt inzwischen beim Empfänger), welche fehlen weiter? */
  async linksStand(cfg, row, a) {
    if (!a.done || a.done.bestand || this.abgUeberholt(cfg, row, a.done)) return null; /* überholte Abgaben: nichts nachzuliefern */
    const st0 = this.zielStand(row, a.done), fehl = this.linkFehl(row, a.done), nachRest = this.events.some(e => e.type === "arest" && e.ts > st0.ts && !row.keys.includes(e.fileId));
    if (!fehl && !nachRest) return null;
    const c = await this.content(st0), alt = nachRest ? await this.linkVeraltet(cfg, row, a, st0, c) : [], miss = (fehl ? (c.links || {}).fehlend || [] : []).map(f => f.name); if (!miss.length && !alt.length) return null;
    const lk = await this.linkLookup(cfg, a.zielOrdnerId, miss), by = new Map(); for (const r of this.planRows || []) for (const n of [r.datei].concat(r.namen || [])) if (n && !by.has(n.toLowerCase())) by.set(n.toLowerCase(), r.mit || r);
    const stand = n => { const r = by.get(n.toLowerCase()); if (!r) return "nicht im Modellplan"; if (!r.file) return "noch nicht geliefert"; const st = (r.proc || this.state(cfg, r)).status; return st === "released" ? "freigegeben, aber noch nicht abgegeben" : st === "rejected" ? "zurückgewiesen" : st === "running" || st === "unassigned" ? "noch in Prüfung" : "noch nicht geprüft"; };
    return { jetzt: miss.filter(n => lk.get(n).link).concat(alt.filter(n => !miss.includes(n))), weiter: miss.filter(n => !lk.get(n).link).map(n => ({ name: n, stand: stand(n) })), ersetzt: alt };
  },
  /* Welche abgegebenen Modelle warten auf einen Link zu einem Dokument, das inzwischen beim Empfänger liegt? */
  async linksMoeglich(cfg, rows) {
    const out = [];
    for (const row of rows) { if (row.mit || !row.file) continue; const ab = this.abgInfo(cfg, row);
      for (const a of (ab ? ab.list : [])) { let st = null; try { st = await this.linksStand(cfg, row, a); } catch (e) { console.warn("Links nachliefern", e); } if (st && st.jetzt.length) out.push({ row, a, jetzt: st.jetzt, weiter: st.weiter }); } }
    return out;
  },
  /* Alle Abgaben eines Dokuments mit Nachweis, neuste zuerst; prüft zusätzlich, ob beim Empfänger inzwischen eine Version ohne Abgabe liegt */
  async nachweis(row) {
    const bAbg = this.bestList(row).filter(e => this.bestArt(e) === "abg");
    const evs = this.eventsOf(row).filter(e => e.type === "adone" || e.type === "alink" || e.type === "arest").concat(bAbg).sort((x, y) => y.ts - x.ts), out = [];
    for (const e of evs) { const c = await this.content(e); out.push({ ev: e, c, rev: this.zielRev(e) || c.zielRevision || null }); }
    /* Geprüft wird je Ordner des Empfängers nur der neuste Eintrag: Ältere Einträge (z. B. die gelöschte Datei vor dem Wiederherstellen) sind damit erledigt */
    const seen = new Set(), ort = new Set();
    for (const n of out) { const id = n.c.zielFileId; if (!id || seen.has(id)) continue; seen.add(id);
      const o = n.c.zielPfad || n.c.zielOrdnerId || ""; if (ort.has(o)) continue; ort.add(o); n.neuste = true;
      try { const f = await TC.rest("files/" + encodeURIComponent(id)); n.jetzt = this.revNum(f); n.fremd = !!(f && f.versionId && n.c.zielVersionId && f.versionId !== n.c.zielVersionId); }
      catch (e) { n.fehlt = TC.istStatus(e, 404) && !(TC.lastFiles || []).some(x => x.id === id); /* nur melden, wenn die Datei auch in der Dateiliste fehlt */ } }
    return out;
  },
  /* ---- Abgabeliste.pdf: liegt zuoberst im Zielordner des Empfängers und wird nach jeder Abgabe als neue Version derselben Datei geschrieben ----
     Layout wie das HTML-Tool «Modelllieferliste»: ALLE Dokumente des Modellplans mit einer Abgabe an diesen Zielordner (Termin im Modellplan oder schon abgegeben),
     gegliedert nach Objekt (neue Seite je Objekt), darin nach Art. Mitte je Abgabe der Termin («<Abgabe> an <Kürzel> bis»), rechts das Datum der Lieferung
     («<Abgabe> ausgeliefert am»: neuste Abgabe, also bei Ersatz/Nachtrag das neuste Datum; Bestand als «vor <Stichtag>»).
     Gelb = aktuelle Lieferung: Dokumente mit einer Abgabe in diesen Ordner am Kalendertag der neusten Abgabe in diesen Ordner. Begründung: Die Liste wird
     nach dem Abgeben im Hintergrund geschrieben und auch nach «Links nachliefern» oder «Wiederherstellen» neu erstellt; der Liefertag ergibt sich allein aus
     dem Protokoll, bleibt also bei jedem Neuschreiben gleich, und ein Paket, das in mehreren Schritten (Dokumente, dann Modelle, Ersatz) am selben Tag
     abgegeben wird, gilt als eine Lieferung – wie im Tool, wo eine Lieferung ein Datum ist. Bestand zählt nie als aktuelle Lieferung. */
  LISTE: "Abgabeliste.pdf",
  LISTE_GRUPPEN: [["Modelle", ["Modell"]], ["Pläne", ["Plan"]], ["Listen und Dokumente", ["Liste", "Dokument"]]],
  /* Empfänger einer Abgabe (wie im Reiter Abgaben: ohne Angabe der erste der Liste, «-» = keiner) */
  abgEmpfaenger(cfg, a) { const l = cfg.empfaenger || []; if (a.empfaenger === "-") return null; return l.find(e => e.key === a.empfaenger) || (a.empfaenger ? null : l[0]) || null; },
  /* Dateiname in der Liste: Hauptdatei mit den Begleitformaten des Modellplans, z. B. «P_001.pdf / .dwg / .abs» */
  listeDatei(row, rows) {
    const namen = (row.namen && row.namen.length ? row.namen : [row.datei]).slice(); for (const r of rows) if (r.mit === row && !namen.some(n => n.toLowerCase() === r.datei.toLowerCase())) namen.push(r.datei);
    const haupt = row.datei, stamm = haupt.replace(/\.[a-z0-9]{1,6}$/i, "").toLowerCase();
    return [haupt].concat(namen.filter(n => n.toLowerCase() !== haupt.toLowerCase()).map(n => n.replace(/\.[a-z0-9]{1,6}$/i, "").toLowerCase() === stamm ? n.slice(n.lastIndexOf(".")) : n)).join(" / ");
  },
  /* Spalte des Modellplans nach Titel (ohne Gross-/Kleinschreibung), z. B. «Beschrieb» oder «Objektname» */
  planWert(row, re) { const k = Object.keys(row.raw || {}).find(t => re.test(t.trim())); return k ? String(row.raw[k] || "").trim() : ""; },
  async abgabelisteDaten(cfg, rows, zielOrdnerId) {
    const root = (TC.folders || []).find(f => f.id === zielOrdnerId), ab = this.abgaben(cfg).filter(a => a.zielOrdnerId === zielOrdnerId);
    const ziel = this.ziele(cfg).find(z => z.zielOrdnerId === zielOrdnerId), empf = String((ziel && ziel.name) || (root ? root.path.replace(/\/$/, "").split("/").pop() : "") || "Empfänger").trim();
    const projekt = (TC.project && TC.project.name) || "", tt = t => this.bestTT(t), keys = ab.map(a => a.key);
    /* je Dokument: Termine und Lieferungen je Abgabe */
    const liste = []; let letzte = 0;
    for (const row of rows) { if (row.mit) continue;
      const evs = this.eventsOf(row).filter(e => e.type === "adone" && keys.includes(e.stage)), best = row.file ? this.bestList(row).filter(e => this.bestArt(e) === "abg" && keys.includes(e.stage)) : [];
      const termine = [], geliefert = []; let hat = false;
      for (const a of ab) {
        const t = (row.dates || {})[a.col], d = evs.filter(e => e.stage === a.key).sort((x, y) => x.ts - y.ts).pop(), b = best.filter(e => e.stage === a.key).pop();
        termine.push(t != null ? tt(t) : "");
        geliefert.push(d && (!b || d.ts > b.ts) ? tt(d.ts) : b ? "vor " + (this.bestDatum(b) || "Einführung") : "");
        if (t != null || d || b) hat = true;
      }
      if (!hat) continue;
      for (const e of evs) if (e.ts > letzte) letzte = e.ts;
      liste.push({ row, evs, termine, geliefert });
    }
    const tag = letzte ? this.dayStamp(letzte) : null, art = r => this.LISTE_GRUPPEN.findIndex(g => g[1].includes(r.art || "Modell"));
    /* Objekt (Reihenfolge wie im Modellplan), darin Art */
    const objekte = [];
    for (const x of liste) { const r = x.row, k = String(r.objekt || "").trim() || "Ohne Objekt";
      let o = objekte.find(y => y.k === k); if (!o) { const nm = this.planWert(r, /^objekt[\s_-]*(name|bezeichnung)/i); o = { k, titel: k + (nm && nm !== k ? " – " + nm : ""), gruppen: this.LISTE_GRUPPEN.map(g => ({ titel: g[0], zeilen: [] })) }; objekte.push(o); }
      const gi = art(r); o.gruppen[gi < 0 ? 2 : gi].zeilen.push({ datei: this.listeDatei(r, rows), beschrieb: this.planWert(r, /^beschrieb/i) || r.modell || r.bauteil || "", buero: r.buero || "",
        gelb: !!tag && x.evs.some(e => this.dayStamp(e.ts) === tag), termine: x.termine, geliefert: x.geliefert }); }
    for (const o of objekte) o.gruppen = o.gruppen.filter(g => g.zeilen.length);
    const kz = a => { const e = this.abgEmpfaenger(cfg, a); return (e && e.kuerzel) || "UN"; }, heute = tt(Date.now());
    return { projekt, titel: projekt || "Abgabeliste", untertitel: "Inhaltsverzeichnis Abgaben an " + empf + " – Stand " + heute, kopf1: projekt, kopf2: ab.map(a => a.name || "Abgabe").join(" / "),
      boxMitte: "Externe Termine", boxRechts: "Daten Lieferungen", fussFett: projekt, fussText: "erstellt mit «Prüfung & Freigabe»", fussDatei: cfg.planName || ((TC.lastFiles || []).find(f => f.id === cfg.planFileId) || {}).name || "", stand: Date.now(),
      empfaenger: empf, spalten: ab.map(a => ({ termin: (a.name || "Abgabe") + " an " + kz(a) + " bis", geliefert: (a.name || "Abgabe") + " ausgeliefert am" })), objekte,
      anzahl: liste.length, geliefert: liste.filter(x => x.geliefert.some(Boolean)).length, liefertag: letzte ? tt(letzte) : "" };
  },
  async abgabeliste(cfg, rows, zielOrdnerId, logo) {
    const d = await this.abgabelisteDaten(cfg, rows, zielOrdnerId); d.logo = logo || null;
    if (!d.geliefert) return null;
    await TC.uploadText(zielOrdnerId, this.LISTE, ABGLISTE.build(d)); return d;
  },
  /* Frühere Versionen mit Ereignissen */
  otherVersions(row) {
    if (!row.file) return [];
    return [...new Set(this.eventsOf(row).filter(e => (e.type === "vote" || e.type === "close") && !row.fassungen.includes(e.versionId)).map(e => e.versionId))];
  },

  /* ---- Benachrichtigung über Trimble-ToDos ---- */
  dueDate(days) { return new Date(Date.now() + (days || 7) * 864e5).toISOString().slice(0, 19) + "+0000"; },
  async todo(title, description, userId, days) {
    if (!this.aussen("Aufgabe «" + title + "»")) throw this.einrFehler("Aufgabe");
    return TC.rest("todos", { method: "POST", body: { projectId: TC.project.id, title, description, priority: "NORMAL", dueDate: this.dueDate(days), assignees: [{ id: userId, type: "USER" }] } });
  },
  /* Nach einer Prüfung oder einem Abschluss: nächste Stufe bzw. Rückweisung melden (einmal je Version) */
  async notifyNext(cfg, row) {
    if (!this.aussen("Benachrichtigung zu «" + row.datei + "»")) return { sent: 0, errors: [] };
    const nameOf = id => this.nameOf(id);
    /* Zuerst das Protokoll neu lesen: Gibt es inzwischen einen passenden Eintrag (anderes Fenster, andere Person), wird keine zweite Aufgabe angelegt */
    try { await this.load(); } catch (e) { console.warn("Protokoll vor dem Benachrichtigen", e); }
    const st = this.state(cfg, row), fileId = row.key, versionId = row.fassung, errors = [], todos = {};
    let stage = null, targets = [], title = "", text = "", days = 7;
    if (st.status === "running" && !st.stages[st.index].notify) {
      const s = st.stages[st.index]; stage = s.key; targets = s.persons.filter(u => !s.votes[u]); days = s.frist;
      title = s.name + (st.abg ? " (" + st.abg.name + ")" : "") + ": " + row.datei;
      text = "Das Dokument «" + row.datei + "» wartet auf deine Prüfung (Stufe «" + s.name + "»" + (st.abg ? ", Abgabe «" + st.abg.name + "»" : "") + "). Bitte in Trimble Connect unter «Prüfung & Freigabe» das Dokument öffnen, prüfen und das Ergebnis melden." + (s.eine && targets.length > 1 ? " In dieser Stufe genügt eine Person: Wer zuerst meldet, erledigt die Stufe für alle." : "");
    } else if (st.status === "rejected" && !st.rejectNotify) {
      const s = st.stages[st.index], lines = [];
      for (const v of Object.values(s.votes)) { const c = await this.content(v); lines.push("- " + nameOf(v.user) + ": " + this.VOTES[v.value] + (c.kommentar ? " – " + c.kommentar : "")); }
      stage = "rej"; targets = st.stages[0].persons; days = 7;
      title = "Zurückgewiesen: " + row.datei;
      text = "Das Modell «" + row.datei + "» wurde in der Stufe «" + s.name + "» zurückgewiesen. Bitte überarbeiten und als neue Version hochladen; die Prüfung beginnt dann wieder bei der ersten Stufe.\n\nPrüfungen:\n" + lines.join("\n");
    }
    if (!stage) return { sent: 0, errors };
    if (stage !== "rej") this.markLauf(cfg, row);
    const echte = targets.filter(u => !this.isTest(u));
    await Promise.all(echte.map(async u => { try { const t = await this.todo(title, text, u, days); todos[u] = t.id; } catch (e) { errors.push(nameOf(u) + ": " + e.message); } }));
    /* Konnte keine einzige Aufgabe angelegt werden (z. B. Störung bei Trimble Connect), wird nichts festgehalten: Beim nächsten Öffnen wird es nachgeholt */
    if (echte.length && !Object.keys(todos).length) return { sent: 0, errors, stage };
    await this.write({ fileId, versionId, stage, type: "notify" }, { todos, datei: row.datei });
    return { sent: Object.keys(todos).length, errors, stage };
  },
  /* Beim Öffnen: fehlende Aufgaben «Zurückgewiesen» nachholen. Wer in der ersten Stufe steht und noch keine Aufgabe zur geltenden Rückweisung hat, erhält eine. Ohne Doppel:
     Das Protokoll wird vor dem Anlegen neu gelesen. */
  async rejNachholen(cfg, rows) {
    if (!this.aussen("Aufgaben «Zurückgewiesen» nachholen")) return { sent: 0, errors: [] };
    let sent = 0, frisch = false; const errors = [];
    const fehlt = async row => { const p = this.state(cfg, row); if (p.status !== "rejected" || p.bestand) return null;
      const an = (p.stages[0].persons || []).filter(u => !this.isTest(u)); if (!an.length) return null;
      const have = {}; for (const n of p.rejectNotifies || []) { try { Object.assign(have, (await this.content(n)).todos || {}); } catch (e) { /* Eintrag nicht lesbar */ } }
      const users = an.filter(u => !have[u]); return users.length ? { p, users } : null; };
    for (const row of rows) {
      if (!row.file || row.mit) continue; let x = await fehlt(row); if (!x) continue;
      if (!frisch) { frisch = true; await this.load(); x = await fehlt(row); if (!x) continue; }
      const s = x.p.stages[x.p.index], lines = [], todos = {};
      for (const v of Object.values(s.votes)) { const c = await this.content(v); lines.push("- " + this.nameOf(v.user) + ": " + this.VOTES[v.value] + (c.kommentar ? " – " + c.kommentar : "")); }
      for (const u of x.users) { try { const t = await this.todo("Zurückgewiesen: " + row.datei, "Das Dokument «" + row.datei + "» wurde in der Stufe «" + s.name + "» zurückgewiesen. Bitte überarbeiten und als neue Version hochladen; die Prüfung beginnt dann wieder bei der ersten Stufe.\n\nPrüfungen:\n" + lines.join("\n"), u, 7); todos[u] = t.id; sent++; } catch (e) { errors.push(this.nameOf(u) + " (" + row.datei + "): " + e.message); } }
      if (Object.keys(todos).length) await this.write({ fileId: row.key, versionId: row.fassung, stage: "rej", type: "notify" }, { todos, datei: row.datei, nachtrag: true });
    }
    return { sent, errors };
  },
  /* Beim Öffnen: Aufgaben zu erledigten Stufen schliessen. Betrifft Stufen, die ohne alle Prüfungen abgeschlossen wurden (vorzeitig, übersteuert) oder zu denen es mehrere
     Benachrichtigungen gibt (z. B. doppelt angelegt aus zwei Fenstern). Einmal je Stufe: festgehalten als Ereignis «todos» mit Wert e<Anzahl>.
     all = auch Aufgaben, die andere angelegt haben (für Berechtigte); sonst nur die eigenen. Höchstens 30 Stufen je Aufruf. */
  async closeDoneTodos(cfg, rows, all) {
    if (!this.aussen("Aufgaben erledigter Stufen schliessen")) return { closed: 0, errors: [] };
    let closed = 0, n = 0; const errors = [];
    for (const row of rows) {
      if (!row.file || row.mit || n >= 30) continue; const p = this.state(cfg, row); if (p.bestand || p.nicht || p.choose) continue;
      const evs = this.eventsOf(row);
      for (const st of p.stages) {
        if (!st.complete || st.bestand) continue; const ns = (st.notifies || []).filter(x => all || x.user === TC.user.id); if (!ns.length) continue;
        /* normaler Abschluss mit einer Benachrichtigung: Jede Person hat ihre Aufgabe beim Melden selbst geschlossen. Ausnahme «eine Person genügt»: Die Übrigen haben nicht gemeldet. */
        if (!st.closedBy && (st.notifies || []).length < 2 && !(st.durch && st.persons.some(u => !st.votes[u]))) continue;
        const seit = Math.max(st.doneTs || 0, ...ns.map(x => x.ts));
        if (evs.some(m => m.type === "todos" && m.stage === st.key && row.fassungen.includes(m.versionId) && /^e\d+$/.test(m.value) && m.ts >= seit)) continue;
        n++; let cnt = 0, ok = true; const ids = new Set();
        for (const x of ns) { try { for (const id of Object.values((await this.content(x)).todos || {})) ids.add(id); } catch (e) { /* Eintrag nicht lesbar */ } }
        for (const id of ids) { try { await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); cnt++; } catch (e) { ok = false; errors.push(row.datei + ": " + e.message); } }
        closed += cnt;
        if (ok) await this.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "todos", value: "e" + cnt }, { grund: "Stufe abgeschlossen – offene Aufgaben geschlossen", datei: row.datei });
      }
    }
    return { closed, errors };
  },
  /* Neue Version geliefert, bevor die alte fertig geprüft war: offene ToDos der alten Version schliessen (einmal je Version) */
  async closeOldTodos(rows, all) {
    if (!this.aussen("Aufgaben früherer Versionen schliessen")) return { closed: 0, errors: [] };
    let closed = 0; const errors = [];
    for (const row of rows) {
      if (!row.file) continue;
      const evs = this.eventsOf(row), old = evs.filter(e => e.type === "notify" && !row.fassungen.includes(e.versionId));
      const open = old.filter(n => !evs.some(m => m.type === "todos" && m.fileId === n.fileId && m.versionId === n.versionId && m.ts >= n.ts) && (all || n.user === TC.user.id));
      const done = {};
      for (const n of open) {
        const c = await this.content(n), k = n.fileId + "." + n.versionId; let ok = true, cnt = 0;
        for (const id of Object.values(c.todos || {})) {
          /* Die Prüfenden erfahren den Grund: Kommentar in der Aufgabe, bevor sie geschlossen wird */
          try { await TC.rest("comments", { method: "POST", body: { objectId: id, objectType: "TODO", description: "Von «" + row.datei + "» wurde eine neue Version geliefert. Diese Prüfung ist nicht mehr nötig; die neue Version beginnt wieder bei der ersten Stufe." } }); } catch (e) { /* Kommentar ist nur eine Zusatzinformation */ }
          try { await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); cnt++; } catch (e) { ok = false; errors.push(row.datei + ": " + e.message); }
        }
        closed += cnt; done[k] = done[k] || { n, ok: true, cnt: 0 }; done[k].ok = done[k].ok && ok; done[k].cnt += cnt;
      }
      for (const d of Object.values(done)) if (d.ok) await this.write({ fileId: d.n.fileId, versionId: d.n.versionId, stage: "alt", type: "todos", value: "n" + d.cnt }, { grund: "Neue Version geliefert – offene Aufgaben der früheren Version geschlossen", datei: row.datei });
    }
    return { closed, errors };
  },
  /* Alle ToDos einer Stufe: aus sämtlichen Benachrichtigungen der laufenden Runde (auch nachträglich erstellte) */
  async stageTodos(st) { const out = {}; for (const e of st.notifies || (st.notify ? [st.notify] : [])) { try { Object.assign(out, (await this.content(e)).todos || {}); } catch (x) { /* Eintrag nicht lesbar */ } } return out; },
  /* Wo fehlt eine Aufgabe? Jede Person, die in einer laufenden Stufe noch prüfen muss, braucht ein ToDo –
     auch wenn sie erst später zugewiesen wurde oder das Erstellen einmal fehlschlug. */
  async missingTodos(cfg, rows) {
    const list = [];
    for (const row of rows) {
      if (!row.file) continue; const p = this.state(cfg, row); if (p.status !== "running") continue;
      const st = p.stages[p.index], open = st.persons.filter(u => !st.votes[u] && !this.isTest(u)); if (!open.length) continue;
      const have = (st.notifies || []).length ? await this.stageTodos(st) : {}, users = open.filter(u => !have[u]);
      if (users.length) list.push({ row, stage: st, users });
    }
    return list;
  },
  async createTodos(cfg, list, opt) {
    if (!this.aussen("Aufgaben erstellen (" + list.length + " Dokumente)")) return { sent: 0, errors: [] };
    let sent = 0; const errors = [];
    /* Vor dem Anlegen den neusten Stand lesen und nur anlegen, was dann noch fehlt (kein Doppel aus zwei Fenstern) */
    /* opt.neu: Aufgaben werden bewusst neu angelegt (die früheren wurden geschlossen) – dann ohne diesen Abgleich */
    if (list.length && !(opt && opt.neu)) { try { await this.load(); list = (await this.missingTodos(cfg, list.map(x => x.row))).map(x => { const w = list.find(y => y.row === x.row); x.users = x.users.filter(u => w.users.includes(u)); return x; }).filter(x => x.users.length); } catch (e) { console.warn("Aufgaben: Stand nicht lesbar", e); } }
    for (const { row, stage: s, users } of list) {
      this.markLauf(cfg, row);
      const ag = (this.abgInfo(cfg, row) || {}).cur, todos = {}, title = s.name + (ag ? " (" + ag.name + ")" : "") + ": " + row.datei, text = "Das Dokument «" + row.datei + "» wartet auf deine Prüfung (Stufe «" + s.name + "»" + (ag ? ", Abgabe «" + ag.name + "»" : "") + "). Bitte in Trimble Connect unter «Prüfung & Freigabe» das Dokument öffnen, prüfen und das Ergebnis melden." + (s.eine && s.persons && s.persons.length > 1 ? " In dieser Stufe genügt eine Person: Wer zuerst meldet, erledigt die Stufe für alle." : "");
      for (const u of users) { try { const t = await this.todo(title, text, u, s.frist); todos[u] = t.id; sent++; } catch (e) { errors.push(this.nameOf(u) + " (" + row.datei + "): " + e.message); } }
      if (Object.keys(todos).length) await this.write({ fileId: row.key, versionId: row.fassung, stage: s.key, type: "notify" }, { todos, datei: row.datei, nachtrag: true });
    }
    return { sent, errors };
  },
  /* Erste Stufe: nur wenn in den Einstellungen eingeschaltet, und nur für Lieferungen nach dem Einschalten (sonst entstünden ToDos für alles, was schon im Projekt liegt) */
  firstWanted(cfg, row) { const ab = Date.parse(cfg.notifyFirst || ""); return isFinite(ab) && !!row.file && Date.parse(row.file.modifiedOn) >= ab; },
  async notifyFirstAll(cfg, rows) {
    if (!this.aussen("Aufgaben der ersten Stufe")) return { sent: 0, errors: [] };
    let sent = 0; const errors = [];
    for (const row of rows) {
      const p = row.proc; if (!row.file || !p || p.status !== "running" || p.index !== 0 || p.stages[0].notify || !this.firstWanted(cfg, row)) continue;
      try { const n = await this.notifyNext(cfg, row); sent += n.sent; errors.push(...n.errors); row.proc = this.state(cfg, row); } catch (e) { errors.push(row.datei + ": " + e.message); }
    }
    return { sent, errors };
  },
  /* Erinnerung: Kommentar in die bestehende Aufgabe der Personen, die in der laufenden Stufe noch nicht geprüft haben. Es wird nie ein neues ToDo angelegt. */
  async remind(cfg, row, by, only) {
    const p = this.state(cfg, row), out = { sent: 0, ohne: [], errors: [] };
    if (!this.aussen("Erinnerung zu «" + row.datei + "»")) { out.errors.push(this.einrFehler().message); return out; }
    if (p.status !== "running") return out;
    const st = p.stages[p.index], c = { todos: await this.stageTodos(st) }, an = [];
    const text = "Erinnerung: Das Modell «" + row.datei + "» wartet auf deine Prüfung (Stufe «" + st.name + "»)." + (by ? " Erinnert von " + by + "." : "");
    for (const u of st.persons) {
      if (st.votes[u] || this.isTest(u) || (only && !only.has(u))) continue;
      const id = c.todos && c.todos[u]; if (!id) { out.ohne.push(this.nameOf(u)); continue; }
      try { await TC.rest("comments", { method: "POST", body: { objectId: id, objectType: "TODO", description: text } }); out.sent++; an.push(u); } catch (e) { out.errors.push(this.nameOf(u) + ": " + e.message); }
    }
    if (out.sent) await this.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "remind", value: "n" + out.sent }, { an, datei: row.datei });
    return out;
  },
  remindText(r) { return (r.sent ? PLUR(r.sent + " Erinnerung(en) in die bestehende Aufgabe geschrieben.") : "Keine Erinnerung geschrieben.") + (r.ohne.length ? " Keine Aufgabe vorhanden für: " + r.ohne.join(", ") + "." : "") + (r.errors.length ? " Fehler: " + r.errors.join("; ") : ""); },
  notifyText(n) {
    let t = "";
    if (n.sent) t += n.stage === "rej" ? " Die Erstellenden wurden mit einer Aufgabe über die Rückweisung informiert." : " " + PLUR(n.sent + " Aufgabe(n) für die nächste Stufe angelegt.");
    if (n.errors && n.errors.length) t += " Nicht benachrichtigt: " + n.errors.join("; ");
    return t;
  },

  /* Prüfung melden: Ergebnis speichern, eigenes ToDo schliessen, nächste Stufe benachrichtigen.
     Ergebnis «akzeptiert» (ok) oder «abgelehnt» (nok). Bei «abgelehnt» ist eine Bemerkung Pflicht. Ein BCF-Thema an die Erstellenden ist freiwillig:
     nur mit opt.bcf (Ankreuzfeld «BCF-Thema an die Erstellenden schreiben») öffnet opt.askBcf(vorschlag) das Fenster zum Ausarbeiten und liefert das erstellte
     Thema – oder null bei Abbruch (dann wird nichts gespeichert). Ein älteres Ergebnis «okb» wird als «akzeptiert» gespeichert. */
  async vote(cfg, row, val, comment, opt) {
    opt = opt || {};
    /* Dieselbe Meldung läuft schon (Doppelklick): nicht ein zweites Mal speichern */
    const lk = row.key + "|" + row.fassung + "|" + TC.user.id; this._voting = this._voting || new Set();
    if (this._voting.has(lk)) return { saved: false, cancelled: true, doppelt: true, message: "Deine Prüfung wird gerade gespeichert …" };
    this._voting.add(lk);
    try { return await this.vote1(cfg, row, val, comment, opt); } finally { this._voting.delete(lk); }
  },
  async vote1(cfg, row, val, comment, opt) {
    if (!this.einrMelden()) return { saved: false, cancelled: true, message: "Melden ist " + this.EINR_AB + ". Zum Ausprobieren im Testmodus als Testperson handeln." };
    if (val === "okb") val = "ok";
    const fehlt = this.voteFehlt(val, comment); if (fehlt) return { saved: false, cancelled: true, message: fehlt };
    await this.loadFrisch(3000); // neuesten Stand holen, bevor geschrieben wird (höchstens 3 Sekunden alt: das Lesen beginnt schon beim Klick)
    const before = this.state(cfg, row), st = before.stages[before.index], me = TC.user.id;
    /* Eigene, eben gespeicherte Meldung erkennen (gleiche Version, gleiches Ergebnis, gleiche Bemerkung, in den letzten zwei Minuten): Sie ist gespeichert – nicht «nicht gespeichert» melden */
    const eben = this.eventsOf(row).filter(e => e.type === "vote" && e.user === me && row.fassungen.includes(e.versionId)).pop(), schon = !!eben && eben.value === val && Date.now() - eben.ts < 120000 && String(((await this.content(eben)).kommentar) || "") === String(comment || "");
    /* opt.stufe: die Stufe, die das Fenster beim Melden zeigte. Läuft inzwischen eine andere Stufe (z. B. in einem zweiten Fenster gemeldet), gilt die Meldung nicht für diese. */
    if (before.status !== "running" || !st.persons.includes(me) || (opt.stufe && st.key !== opt.stufe)) return schon ? { saved: true, schon: true, notified: true, message: "Deine Prüfung ist gespeichert." } : { saved: false, message: "Der Stand hat sich in der Zwischenzeit geändert; deine Prüfung wurde nicht gespeichert." };
    if (schon && st.votes[me] === eben) return { saved: true, schon: true, notified: true, message: "Deine Prüfung ist gespeichert." };
    const content = { kommentar: comment, datei: row.datei, stufe: st.name }, prev = st.votes[me];
    if (opt.extra) Object.assign(content, opt.extra);
    let msg = "Deine Prüfung ist gespeichert.";
    if (val === "nok") {
      const old = prev && (await this.content(prev)).bcf;
      if (old) { content.bcf = old; msg += " Das bestehende BCF-Thema bleibt bestehen."; }
      else if (opt.bcf) {
        if (!opt.askBcf) return { saved: false, message: "Das BCF-Fenster ist hier nicht verfügbar." };
        const t = await opt.askBcf({
          title: "Abgelehnt: " + row.datei + " (" + st.name + ")",
          description: comment,
          assignedTo: this.emailOf(before.stages[0].persons[0]), dueDays: 7,
          intro: "Das Dokument wird zurückgewiesen. Deine Bemerkung geht als BCF-Thema an die Erstellenden. Bitte prüfen und bei Bedarf ergänzen."
        });
        if (!t) return { saved: false, cancelled: true, message: "Abgebrochen – es wurde nichts gespeichert." };
        content.bcf = { guid: t.guid, titel: t.title };
        msg += " Das BCF-Thema wurde erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + ".";
      }
    }
    this.markLauf(cfg, row);
    /* Fertig, sobald Trimble Connect den Eintrag bestätigt hat; ob er im Protokollordner erscheint, wird danach im Hintergrund nachgesehen (siehe write) */
    await this.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "vote", value: val }, content, { wait: true });
    /* Gespeichert ist die Prüfung mit dem Eintrag. Eigene Aufgabe schliessen, nächste Stufe benachrichtigen und Kennungen folgen gleichzeitig im Hintergrund. */
    this.bg("Aufgaben und Kennungen zu «" + row.datei + "»", async () => {
      const rs = await Promise.allSettled([st.eine ? this.closeStageTodos(row, st, me) : this.closeOwnTodo(st), (async () => { try { await this.markRel(cfg, row); } catch (e) { console.warn("Abgabe", e); } return this.notifyNext(cfg, row); })(), this.syncTags(cfg, [row])]);
      const f = []; if (rs[1].status === "rejected") f.push("Benachrichtigung: " + rs[1].reason.message); else if (rs[1].value.errors.length) f.push("Nicht benachrichtigt: " + rs[1].value.errors.join("; "));
      if (rs[2].status === "fulfilled" && rs[2].value) f.push(rs[2].value.trim()); if (f.length) throw new Error(f.join(" "));
    });
    return { saved: true, message: msg + " Aufgaben und Kennungen werden im Hintergrund nachgeführt.", notified: true };
  },
  /* Fehlt etwas im Meldeformular? Text der Meldung oder "" */
  voteFehlt(val, comment) {
    if (!val || !this.VOTES[val]) return "Bitte ein Ergebnis wählen.";
    if (val === "nok" && !String(comment || "").trim()) return "Bei «abgelehnt» braucht es eine Bemerkung: Schreib kurz, was nicht stimmt.";
    return "";
  },
  /* Meldeformular (Viewer, Detailfenster, Planfenster): Auswahl der zwei Ergebnisse und das Ankreuzfeld für ein BCF-Thema (nur bei «abgelehnt» sichtbar).
     id: Vorsilbe der Elemente (z. B. "j" → #jVBcf, #jVBcfRow). Ein älteres «okb» gilt als «akzeptiert». */
  BEM_PLATZ: "Bemerkung (Pflicht bei «abgelehnt», sonst freiwillig)",
  voteWahlHtml(mine, id) {
    const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const cur = mine ? (mine.value === "nok" ? "nok" : "ok") : "";
    return this.VOTE_WAHL.map(k => '<label><input type="radio" name="vote" value="' + k + '"' + (cur === k ? " checked" : "") + '> ' + esc(this.VOTES[k]) + '</label>').join("") +
      '<label class="vbcf" id="' + id + 'VBcfRow" style="display:block;margin-top:4px"' + (cur === "nok" ? "" : " hidden") + ' title="Freiwillig. Probleme lassen sich auch mit den Farbansichten zeigen."><input type="checkbox" id="' + id + 'VBcf"> BCF-Thema an die Erstellenden schreiben</label>';
  },
  /* Formular verdrahten: Hinweis und Ankreuzfeld folgen der Wahl. box: Element mit dem Formular; hint: Element für den Hinweis (oder null) */
  voteWahlWire(box, p, id, hint) {
    const row = box.querySelector("#" + id + "VBcfRow"), cb = box.querySelector("#" + id + "VBcf");
    const nach = () => { const v = (box.querySelector("input[name=vote]:checked") || {}).value; if (row) row.hidden = v !== "nok"; if (hint) hint.textContent = this.voteHint(p, v, !!(cb && cb.checked && v === "nok")); };
    box.querySelectorAll("input[name=vote]").forEach(r => r.addEventListener("change", nach)); if (cb) cb.addEventListener("change", nach);
    return nach;
  },
  /* Hat jemand anders eine Stufe «eine Person genügt» erledigt, in der ich eingetragen bin (und nicht gemeldet habe)? Die letzte solche Stufe oder null */
  erledigtDurch(p, u) { return (p && p.stages || []).filter(st => st.durch && st.durch !== u && st.persons.includes(u) && !st.votes[u]).pop() || null; },
  erledigtText(st) { return "«" + st.name + "» ist erledigt durch " + this.nameOf(st.durch) + " (eine Person genügt). Du musst hier nichts mehr melden."; },
  /* Stufe «eine Person genügt» ist mit der eigenen Meldung erledigt: die Aufgaben aller Personen dieser Stufe schliessen (mit Kommentar für die Übrigen).
     Gelingt alles, wird es festgehalten (Ereignis «todos», wie beim Schliessen beim Öffnen), sonst holt closeDoneTodos es beim nächsten Öffnen nach. */
  async closeStageTodos(row, stageState, me) {
    if (!this.aussen("Aufgaben der Stufe schliessen")) return;
    const ids = new Map();
    for (const e of stageState.notifies || []) { try { for (const [u, id] of Object.entries((await this.content(e)).todos || {})) ids.set(id, u); } catch (x) { /* Eintrag nicht lesbar */ } }
    if (!ids.size) return;
    let ok = true, cnt = 0;
    for (const [id, u] of ids) {
      if (u !== me) { try { await TC.rest("comments", { method: "POST", body: { objectId: id, objectType: "TODO", description: "«" + stageState.name + "» ist erledigt durch " + this.nameOf(me) + " (eine Person genügt). Du musst nichts mehr melden." } }); } catch (e) { /* Kommentar ist nur eine Zusatzinformation */ } }
      try { await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); cnt++; } catch (e) { ok = false; console.warn("ToDo nicht geschlossen", e); }
    }
    if (ok) await this.write({ fileId: row.key, versionId: row.fassung, stage: stageState.key, type: "todos", value: "e" + cnt }, { grund: "Stufe erledigt (eine Person genügt) – offene Aufgaben geschlossen", datei: row.datei });
  },
  /* Personen zur Auswahl im BCF-Fenster */
  people() { return this.members.filter(m => m.email).map(m => ({ email: m.email, name: this.nameOf(m.id) })); },

  /* Eigenes ToDo nach der Prüfung abschliessen (wenn eines angelegt wurde) */
  async closeOwnTodo(stageState) {
    if (!this.aussen("eigene Aufgabe schliessen")) return;
    if (!stageState.notify) return;
    /* alle eigenen Aufgaben dieser Stufe schliessen – auch eine doppelt angelegte */
    const ids = new Set(); for (const e of stageState.notifies || [stageState.notify]) { try { const id = ((await this.content(e)).todos || {})[TC.user.id]; if (id) ids.add(id); } catch (x) { /* Eintrag nicht lesbar */ } }
    for (const id of ids) { try { await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); } catch (e) { console.warn("ToDo nicht geschlossen", e); } }
  },

  /* ---- Prüfstatus als Tag an der Datei (sichtbar im Explorer von Trimble Connect, Spalte «Tags») ---- */
  /* Kurze Kennungen, damit sie im Explorer ausgeschrieben werden: Bezeichnung der Stufe aus den Einstellungen, «Freigegeben», «Abgelehnt».
     Trimble Connect lässt nicht jede Schreibweise zu; darum gibt es je Status mehrere, und es gilt die erste, die angenommen wird. */
  TAG_FIX: ["Freigegeben", "Abgelehnt"], TAG_OLD: /^((Prüfstatus|Pruefstatus|PS)[:_ -]|Stufe[ _-]?\d+$)/i, TAG_NOTE: "Gesetzt durch die Freigabe-Extension", tagStyle: 0,
  /* Schreibweisen einer Kennung, falls Trimble Connect Leerzeichen oder Umlaute ablehnt */
  tagVariants(text) {
    const t = String(text).trim().replace(/\s+/g, " ").slice(0, 40), a = t.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").replace(/ß/g, "ss").replace(/[^\w .-]/g, "");
    return [...new Set([t, t.replace(/ /g, "_"), a, a.replace(/ /g, "_")])];
  },
  /* Kennungen, die zur Extension gehören: an der Beschreibung erkannt, sonst am Namen (Stufenbezeichnungen aus den Einstellungen) */
  tagOurs(cfg, t) {
    const l = String(t.label), names = this.tagNames(cfg).flatMap(n => this.tagVariants(n));
    return t.description === this.TAG_NOTE || names.includes(l) || this.TAG_OLD.test(l);
  },
  /* Alle Bezeichnungen, die die Extension als Kennung setzt: Status (Stufen, Freigegeben, Abgelehnt), je Abgabe ihr Name (an der Kopie beim Empfänger) und «abgegeben: …» (an unserer Datei) */
  TAG_ABG: "abgegeben: ",
  tagNames(cfg) { const ab = this.abgaben(cfg).map(a => a.name).filter(Boolean); return this.TAG_FIX.concat(this.allStages(cfg).map(x => x.name), ab, ab.map(n => this.TAG_ABG + n)); },
  /* Ordner der Empfänger (Zielordner der Abgaben) als Pfade */
  zielPfade(cfg) { return this.abgaben(cfg).map(a => a.zielOrdnerId && (TC.folders || []).find(f => f.id === a.zielOrdnerId)).filter(Boolean).map(f => f.path); },
  tagText(cfg, row) {
    /* Begleitdateien (eigene Zeile im Modellplan) tragen den Stand ihres Hauptdokuments */
    const q = row.mit && row.mit.file ? row.mit : row, p = this.state(cfg, q); if (!row.file || p.status === "none") return null;
    if (p.status === "released") return "Freigegeben";
    if (p.status === "rejected") return "Abgelehnt";
    return (p.stages[p.index] || {}).name || null;
  },
  /* Eine Kennung an einer Datei setzen (legt die Kennung an, wenn es sie noch nicht gibt) */
  async tagSet(text, id) { if (!this.aussen("Kennung «" + text + "» setzen")) return null; const t = await this.tagEnsure(text); return this.tagObjs(t.id, "POST", [id]); },
  /* Kennung zu einer Bezeichnung liefern und – wenn es sie noch nicht gibt – EINMAL anlegen. Je Bezeichnung läuft nur ein Anlegen aufs Mal (Warteschlange): Werden PDF, DWG und ABS
     gleichzeitig abgegeben, legt die erste Datei die Kennung an, die anderen nehmen dieselbe. Früher legten alle gleichzeitig an; nur die erste Anlage gelang, die anderen wichen
     auf eine andere Schreibweise aus («Index A» und «Index_A»).
     Die Schreibweisen werden immer in derselben Reihenfolge versucht (wie eingestellt, dann ohne Leerzeichen, dann ohne Umlaute und Sonderzeichen). Lehnt Trimble Connect das Anlegen ab,
     wird zuerst nachgesehen, ob es die Kennung inzwischen gibt (anderes Fenster, andere Person) – erst dann folgt die nächste Schreibweise. bekannt: schon gelesene Liste (optional). */
  _tagQ: new Map(),
  tagEnsure(text, bekannt) {
    const vars = this.tagVariants(text), k = vars[0].toLowerCase(), pid = TC.project.id;
    const lauf = async () => {
      const find = l => vars.map(v => (l || []).find(x => x.label === v)).find(Boolean) || null;
      let t = find(bekannt) || find(await this.tagList()), err = null, frisch = false; if (t) return t;
      const lesen = async () => { const all = await TC.rest("tags?projectId=" + encodeURIComponent(pid)) || []; this._tagL = { all, ts: Date.now() }; return find(all); };
      for (const v of vars) {
        try { t = await TC.rest("tags", { method: "POST", body: { label: v, projectId: pid, description: this.TAG_NOTE } }); if (this._tagL) this._tagL.all.push(t); return t; }
        catch (e) { err = e; if (!frisch || e.status === 409) { frisch = true; try { t = await lesen(); if (t) return t; } catch (e2) { console.warn("Kennungen lesen", e2); } } }
      }
      throw err || new Error("Kennung konnte nicht angelegt werden");
    };
    const p = (this._tagQ.get(k) || Promise.resolve()).catch(() => {}).then(lauf); this._tagQ.set(k, p); p.catch(() => {}).then(() => { if (this._tagQ.get(k) === p) this._tagQ.delete(k); });
    return p;
  },
  /* Kennungen mit diesen Bezeichnungen von einer Datei entfernen (was nicht gesetzt ist, wird übergangen) */
  async tagUnset(texts, id) {
    if (!this.aussen("Kennungen entfernen")) return null;
    const all = await this.tagList(), vars = texts.flatMap(t => this.tagVariants(t));
    await Promise.all(all.filter(t => vars.includes(String(t.label))).map(async t => { try { await TC.rest("tags/" + encodeURIComponent(t.id) + "/objects", { method: "DELETE", body: [{ id, objectType: "FILE" }] }); } catch (e) { /* war nicht gesetzt */ } }));
  },
  /* Liste der Kennungen im Projekt, zwei Minuten gemerkt (spart beim Abgeben vieler Dateien je Datei mehrere Abfragen) */
  async tagList() { const c = this._tagL; if (c && Date.now() - c.ts < 120000) return c.all; const all = await TC.rest("tags?projectId=" + encodeURIComponent(TC.project.id)) || []; this._tagL = { all, ts: Date.now() }; return all; },
  /* Kennung an Dateien setzen oder entfernen. Dateien, die es in Trimble Connect nicht mehr gibt (gelöscht und z. B. neu hochgeladen), werden übersprungen und gemerkt, statt den ganzen Abgleich scheitern zu lassen. */
  _tagDead: new Set(),
  async tagObjs(tid, method, ids) {
    ids = ids.filter(id => !this._tagDead.has(id)); if (!ids.length) return 0;
    const send = l => TC.rest("tags/" + encodeURIComponent(tid) + "/objects", { method, body: l.map(id => ({ id, objectType: "FILE" })) }), gone = e => TC.istStatus(e, 404) || /FILE_DELETED|already been deleted/i.test(String(e.code || "") + " " + String(e.roh || "") + " " + String(e.message || ""));
    try { await send(ids); return ids.length; } catch (e) { if (!gone(e)) throw e; }
    let n = 0;
    for (const id of ids) { try { await send([id]); n++; } catch (e) { if (!gone(e)) throw e; this._tagDead.add(id); } }
    return n;
  },
  /* Doppelte Schreibweisen derselben Bezeichnung zusammenführen (z. B. «Index A» und «Index_A», entstanden durch gleichzeitiges Anlegen): Alle Dateien erhalten die erste
     vorhandene Schreibweise, die doppelte Kennung wird entfernt. Nur soweit gefahrlos: Die doppelte Kennung muss von der Extension stammen (Beschreibung), ihre Schreibweise darf
     zu keiner anderen Bezeichnung gehören, und sie wird erst entfernt, wenn alle ihre Dateien die bleibende Kennung tragen. all, has: Stand des Abgleichs (werden nachgeführt). */
  async tagMerge(cfg, all, has) {
    let n = 0; const names = this.tagNames(cfg), varsOf = new Map(names.map(x => [x, this.tagVariants(x)]));
    for (const name of names) {
      const vars = varsOf.get(name), l = vars.map(v => all.find(t => t.label === v)).filter(Boolean); if (l.length < 2) continue;
      const keep = l[0];
      for (const t of l.slice(1)) {
        if (t.description !== this.TAG_NOTE || names.some(x => x !== name && varsOf.get(x).includes(t.label))) continue;
        try {
          const ids = [...has].filter(([, ts]) => ts.some(x => x.id === t.id)).map(([id]) => id), neu = ids.filter(id => !has.get(id).some(x => x.id === keep.id));
          if (neu.length && await this.tagObjs(keep.id, "POST", neu) !== neu.filter(id => !this._tagDead.has(id)).length) continue;
          await TC.rest("tags/" + encodeURIComponent(t.id), { method: "DELETE" });
          for (const id of ids) has.set(id, has.get(id).filter(x => x.id !== t.id).concat(neu.includes(id) ? [keep] : []));
          const i = all.indexOf(t); if (i >= 0) all.splice(i, 1); if (this._tagL) this._tagL.all = this._tagL.all.filter(x => x.id !== t.id);
          n += ids.length; console.info("Kennungen: «" + t.label + "» mit «" + keep.label + "» zusammengeführt (" + ids.length + " Dateien)");
        } catch (e) { console.warn("Kennungen zusammenführen", e); }
      }
    }
    return n;
  },
  /* Gleicht die Kennungen der übergebenen Modelle ab. Gibt einen kurzen Hinweistext zurück (leer, wenn alles in Ordnung oder ausgeschaltet). */
  async syncTags(cfg, rows) {
    if (!this.aussen("Kennungen abgleichen (" + rows.length + " Dokumente) – werden beim Start gesetzt")) return "";
    if (!cfg.tags) return "";
    this.tagChanges = 0; this.tagError = ""; let gemerkt = false;
    try {
      /* Einzelne Dokumente: mit dem gemerkten Stand des letzten vollen Abgleichs arbeiten (keine Abfragen); sonst alles neu lesen, je Kennung gleichzeitig */
      const kurz = rows.length <= 5 && this._tagC && Date.now() - this._tagC.ts < 600000; gemerkt = kurz;
      const pid = TC.project.id, all = kurz ? this._tagC.all : (await TC.rest("tags?projectId=" + encodeURIComponent(pid)) || []).filter(t => this.tagOurs(cfg, t));
      const live = this.tagNames(cfg).flatMap(x => this.tagVariants(x));
      /* Kopien beim Empfänger tragen den Namen der zuletzt abgegebenen Abgabe statt des Prüfstatus; unsere Datei trägt zusätzlich «abgegeben: …» */
      const ziel = this.zielPfade(cfg), pathOf = new Map((TC.lastFiles || []).map(f => [f.id, f.path || ""])), inZiel = id => ziel.some(p => (pathOf.get(id) || "\u0000").startsWith(p));
      const abName = k => (this.abgaben(cfg).find(a => a.key === k) || {}).name || "";
      const has = kurz ? this._tagC.has : new Map(); // Datei-ID -> [Tag]
      if (!kurz) { await Promise.all(all.map(async t => { for (const o of (await TC.rest("tags/" + encodeURIComponent(t.id) + "/objects") || [])) { const id = o.id || (o.object && o.object.id); if (id) (has.get(id) || has.set(id, []).get(id)).push(t); } })); this._tagC = { all, has, ts: Date.now() }; }
      const add = new Map(), del = new Map(), fertig = new Set(); let n = 0;
      if (!kurz) n += await this.tagMerge(cfg, all, has);
      for (const row of rows) {
        if (!row.file) continue;
        /* Begleitdateien (z. B. ABS oder DWG zum PDF) übernehmen die Abgaben ihres Hauptdokuments */
        /* Bestand: Kennungen nur, wenn sie beim Übernehmen gewünscht wurden (Wert endet auf «k»); sonst bleibt die Datei, wie sie ist */
        const bl = this.bestList(row.mit || row), bCur = bl.find(e => (row.mit || row).fassungen.includes(e.versionId)); if (bCur && !/k$/.test(bCur.value)) continue;
        const text = this.tagText(cfg, row), dones = this.eventsOf(row.mit || row).filter(e => e.type === "adone" && abName(e.stage)).concat(bl.filter(e => this.bestArt(e) === "abg" && /k$/.test(e.value) && abName(e.stage))).sort((x, y) => x.ts - y.ts), last = dones[dones.length - 1];
        /* Begleitdateien, die im Modellplan keine eigene Zeile haben (z. B. «Plan.pdf / .dwg»): dieselben Kennungen wie das Hauptdokument – unsere Datei und die Kopien beim Empfänger */
        const begl = new Map(); if (!row.mit) for (const f of row.begleit || []) { const nm = f.name.toLowerCase(); begl.set(f.id, f.id); for (const x of TC.lastFiles || []) if (x.name.toLowerCase() === nm && inZiel(x.id)) begl.set(x.id, f.id); }
        for (const k of row.keys.slice(1)) begl.delete(k);
        for (const id of row.keys.slice(1).concat([...begl.keys()])) {
          if (fertig.has(id)) continue; fertig.add(id);
          /* Gewünschte Kennungen dieser Datei */
          const want = [], bg = begl.has(id);
          if (bg && !inZiel(id)) { if (text) want.push(text); if (last) want.push(this.TAG_ABG + abName(last.stage)); }
          else if (inZiel(id)) { const p = pathOf.get(id), d = dones.filter(e => { const a = this.abgaben(cfg).find(x => x.key === e.stage), f = a && (TC.folders || []).find(x => x.id === a.zielOrdnerId); return f && p.startsWith(f.path); }).pop(); if (d) want.push(abName(d.stage)); }
          else { if (text && row.sameIds.includes(id)) want.push(text); /* andere Fassungen tragen keinen Status */ if (last && id === row.file.id) want.push(this.TAG_ABG + abName(last.stage)); }
          const vars = want.map(w => this.tagVariants(w)), all2 = vars.flat();
          for (const t of has.get(id) || []) if (!all2.includes(t.label)) (del.get(t.id) || del.set(t.id, []).get(t.id)).push(id);
          want.forEach((w, i) => { if (!(has.get(id) || []).some(t => vars[i].includes(t.label))) (add.get(w) || add.set(w, []).get(w)).push(id); });
        }
      }
      await Promise.all([...del].map(async ([tid, ids]) => { n += await this.tagObjs(tid, "DELETE", ids); for (const id of ids) has.set(id, (has.get(id) || []).filter(t => t.id !== tid)); }));
      for (const [text, ids] of add) {
        const t = await this.tagEnsure(text, all); if (!all.some(x => x.id === t.id)) all.push(t);
        n += await this.tagObjs(t.id, "POST", ids); for (const id of ids) (has.get(id) || has.set(id, []).get(id)).push(t);
      }
      if (!kurz) for (const t of all) if (!live.includes(String(t.label))) { try { /* frühere Bezeichnungen (z. B. «Stufe 1» oder umbenannte Stufen) aufräumen */ await TC.rest("tags/" + encodeURIComponent(t.id), { method: "DELETE" }); } catch (e) { /* alte lange Kennung bleibt ungenutzt stehen */ } }
      this.tagChanges = n;
      return "";
    } catch (e) { if (gemerkt) { this._tagC = null; return this.syncTags(cfg, rows); /* gemerkter Stand war überholt: einmal mit frischem Stand wiederholen */ } this.tagError = String((e && e.message) || e); return " Der Status konnte nicht als Kennung an die Datei gesetzt werden (" + this.tagError.slice(0, 140) + ")."; }
  },

  /* ---- Freigegebene Modelle in den Zielordner kopieren ---- */
  /* Zielablage eines Quellordners: ausdrücklich zugeordnet oder – als Vorgabe – dieselbe Ordnerstruktur unter dem Zielordner.
     Ergebnis: { path, id (falls der Ordner schon besteht), fest (ausdrücklich zugeordnet) } */
  /* Bereitstellungen: für wen freigegebene Dokumente kopiert werden (je Empfänger ein Zielordner). Ältere Einstellungen kennen nur einen Zielordner. */
  ziele(cfg) {
    if (Array.isArray(cfg.ziele)) return cfg.ziele;
    return cfg.zielOrdnerId ? [{ key: "copy", name: "Unternehmer", zielOrdnerId: cfg.zielOrdnerId, quellOrdnerId: cfg.quellOrdnerId || "", zielMap: cfg.zielMap || {} }] : [];
  },
  copyTarget(cfg, srcFolderId, srcPath) {
    const fo = TC.folders || [], ziel = fo.find(f => f.id === cfg.zielOrdnerId), map = (cfg.zielMap || {})[srcFolderId];
    const fix = map && fo.find(f => f.id === map);
    if (fix) return { path: fix.path, id: fix.id, fest: true };
    if (!ziel) return null;
    const base = (fo.find(f => f.id === cfg.quellOrdnerId) || {}).path || "", p = srcPath || "";
    const path = ziel.path + (base && p.startsWith(base) ? p.slice(base.length) : p), hit = fo.find(f => f.path === path);
    return { path, id: hit ? hit.id : null, fest: false };
  },
  /* Ordner zu einem Pfad liefern; fehlende Unterordner werden unter dem Zielordner angelegt */
  /* nacheinander, damit gleichzeitiges Abgeben denselben Unterordner nicht doppelt anlegt */
  ensureFolder(cfg, path) { const p = (this._ef || Promise.resolve()).then(() => this.ensureFolder1(cfg, path)); this._ef = p.catch(() => {}); return p; },
  async ensureFolder1(cfg, path) {
    const fo = TC.folders, hit = fo.find(f => f.path === path); if (hit) return hit.id;
    const ziel = fo.find(f => f.id === cfg.zielOrdnerId);
    if (!ziel || !path.startsWith(ziel.path)) throw new Error("Der Ordner «" + path + "» liegt nicht im Zielordner.");
    let cur = ziel;
    for (const name of path.slice(ziel.path.length).split("/").filter(Boolean)) {
      let next = fo.find(f => f.path === cur.path + name + "/");
      if (!next) {
        const made = await TC.ordnerIn(cur.id, name, true); /* gibt es ihn inzwischen (409 «gibt es schon»), wird der vorhandene genommen */
        next = { id: made.id, path: cur.path + name + "/" }; fo.push(next);
      }
      cur = next;
    }
    return cur.id;
  },
  async copyRow(cfg, row) {
    if (!this.aussen("Kopie von «" + row.datei + "»")) throw this.einrFehler("Bereitstellen");
    const t = this.copyTarget(cfg, row.file.parentId, row.file.path); if (!t) throw new Error("Kein Zielordner gewählt.");
    if (row.file.parentId === t.id) throw new Error("Quelle und Ziel sind derselbe Ordner.");
    const parentId = t.id || await this.ensureFolder(cfg, t.path);
    const r = await TC.rest("files", { method: "POST", body: { parentId, parentType: "FOLDER", fromFileVersionId: row.file.versionId, mergeExisting: true } });
    /* Begleitdateien (gleicher Plan in anderem Format) gehen mit */
    const mit = [];
    for (const f of row.begleit || []) {
      const bt = this.copyTarget(cfg, f.parentId, f.path); if (!bt || f.parentId === bt.id) continue;
      await TC.rest("files", { method: "POST", body: { parentId: bt.id || await this.ensureFolder(cfg, bt.path), parentType: "FOLDER", fromFileVersionId: f.versionId, mergeExisting: true } }); mit.push(f.name);
    }
    await this.write({ fileId: row.key, versionId: row.fassung, stage: cfg.key || "copy", type: "copy" }, { datei: row.datei, fuer: cfg.name || "", ziel: parentId, zielPfad: t.path, kopie: r && (r.id || (r[0] && r[0].id)), begleitdateien: mit });
    return r;
  },
  /* Verspätet: die laufende Stufe dauert länger als ihre Frist (Beginn = Abschluss der vorherigen Stufe bzw. Hochladen der Datei) */
  /* Was nach dem Melden geschieht – ein Satz je Ergebnis (steht direkt beim Meldeformular) */
  voteHint(p, val, bcf) {
    const st = p.stages[p.index] || {}, next = p.stages[p.index + 1], wann = st.eine ? "sobald du meldest (in dieser Stufe genügt eine Person)." : "sobald alle in dieser Stufe gemeldet haben.";
    const weiter = next ? "Geht weiter an «" + next.name + "», " + wann : "Das Dokument ist freigegeben, " + wann;
    if (val === "ok" || val === "okb") return weiter;
    if (val === "nok") return "Das Dokument wird zurückgewiesen. Nach einer neuen Version beginnt die Prüfung wieder bei Stufe 1. " + (bcf ? "Nach dem Melden öffnet sich das BCF-Fenster für das Thema an die Erstellenden." : "Deine Bemerkung steht im Verlauf. Ein BCF-Thema ist freiwillig.");
    return "Wähle ein Ergebnis – darunter steht jeweils, was danach geschieht.";
  },
  /* Bis wann die laufende Stufe geprüft sein soll (Zeitstempel) – null, wenn nichts läuft */
  stageDue(row) {
    const p = row.proc; if (!p || p.status !== "running" || !row.file) return null;
    if (this.einrichtung) return null; /* in der Einrichtung laufen keine Fristen */
    /* Fristen laufen frühestens ab dem Start der Extension (cfg.gestartet): wer beim Start schon wartet, hat ab dann die volle Frist */
    const st = p.stages[p.index], begin = Math.max(p.index > 0 ? p.stages[p.index - 1].doneTs : Math.max(Date.parse(row.file.modifiedOn), (p.abg && p.abg.since) || 0), this.startTs || 0);
    return isFinite(begin) ? begin + (st.frist || 7) * 864e5 : null;
  },
  isLate(row) { const d = this.stageDue(row); return d !== null && Date.now() > d; },
  lastCopy(row, key) { const evs = this.events.filter(e => e.type === "copy" && (!key || e.stage === key) && row.keys.includes(e.fileId) && row.fassungen.includes(e.versionId)); return evs[evs.length - 1] || null; },

  /* ---- Prüfergebnisse (IDS) im Protokoll ---- */
  async saveCheck(key, fassung, summary, content) {
    return this.write({ fileId: key, versionId: fassung, stage: "ids", type: "ids", value: "p" + summary.pass + "f" + summary.fail + "n" + summary.na }, content);
  },
  /* Letztes gespeichertes Prüfergebnis einer Fassung: { ts, user, pass, fail, na, event } */
  lastCheck(keys, fassungen) { return this.checksOf(keys, fassungen).pop() || null; },
  /* Alle abgeschlossenen IDS-Prüfungen einer Fassung, älteste zuerst */
  checksOf(keys, fassungen) {
    return this.events.filter(e => e.type === "ids" && keys.includes(e.fileId) && fassungen.includes(e.versionId)).map(e => {
      const m = /^p(\d+)f(\d+)n(\d+)$/.exec(e.value);
      return m ? { ts: e.ts, user: e.user, pass: +m[1], fail: +m[2], na: +m[3], event: e } : null;
    }).filter(Boolean);
  },
  /* Farbprüfung («Alle auswerten») als Zwischenstand festhalten: o = vollständig, b = mit fehlenden Werten, n = betrifft kein Bauteil */
  async saveSv(key, fassung, sum, content) {
    return this.write({ fileId: key, versionId: fassung, stage: "sv", type: "sv", value: "o" + sum.ok + "b" + sum.bad + "n" + sum.none }, content);
  },
  svChecksOf(keys, fassungen) {
    return this.events.filter(e => e.type === "sv" && keys.includes(e.fileId) && fassungen.includes(e.versionId)).map(e => {
      const m = /^o(\d+)b(\d+)n(\d+)$/.exec(e.value);
      return m ? { ts: e.ts, user: e.user, ok: +m[1], bad: +m[2], none: +m[3], event: e } : null;
    }).filter(Boolean);
  },
  /* Eigener Prüfstand einer Fassung: letzte Farbprüfung und letzte abgeschlossene IDS-Prüfung der Person */
  myChecks(keys, fassungen, user) {
    return { sv: this.svChecksOf(keys, fassungen).filter(c => c.user === user).pop() || null, ids: this.checksOf(keys, fassungen).filter(c => c.user === user).pop() || null };
  },
  /* Vor dem Melden nachfragen, wenn Farb- oder IDS-Prüfung fehlen. Ergebnis: Liste der bewusst ausgelassenen Prüfungen, oder null bei Abbruch */
  /* Prüfmöglichkeiten im 3D-Viewer (Farben sv, IDS ids, Vergleich rev, Dokumente docs, Kollisionen clash): je Projekt ein- oder ausgeschaltet; Vorgabe ein */
  VIEWER: { sv: "Farben (Farbansichten)", ids: "IDS-Prüfung", rev: "Vergleich mit älterer Version", docs: "Dokumente im Modell", clash: "Kollisionsprüfung" },
  viewerOn(cfg, key) { return !(cfg && cfg.viewer && cfg.viewer[key] === false); },
  /* Welche freiwilligen Prüfungen im 3D-Viewer hat die Person für diese Version nicht gemacht? Liste von Texten (für «Gemeldet ohne …»).
     Farbansichten zählen nur, wenn in den Einstellungen Farbansicht-Dateien hinterlegt sind; beides nur, wenn die Prüfmöglichkeit eingeschaltet ist. */
  fehlendePruefungen(keys, fassungen, user, cfg) {
    const m = this.myChecks(keys, fassungen, user), svDa = !!cfg && ((cfg.svFileIds || []).length > 0 || !!cfg.svFileId);
    return [m.sv || !this.viewerOn(cfg, "sv") || !svDa ? null : "Prüfung der Farbansichten", m.ids || !this.viewerOn(cfg, "ids") ? null : "IDS-Prüfung"].filter(Boolean);
  },
  async askSkipped(keys, fassungen, user, cfg) {
    const m = this.myChecks(keys, fassungen, user), miss = this.fehlendePruefungen(keys, fassungen, user, cfg);
    if (!miss.length) return [];
    const esc = TC.esc, both = miss.length === 2;
    return new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg";
      d.innerHTML = '<h2 style="margin-top:0">Ohne ' + esc(miss.join(" und ")) + ' melden?</h2><p>Du hast für diese Modellversion <b>keine ' + esc(miss.join(" und keine ")) + '</b> gemacht' + (both ? '' : ' (die ' + (m.sv ? "Prüfung der Farbansichten" : "IDS-Prüfung") + ' ist vorhanden)') + '.</p>' +
        '<p class="small mut">Beide Prüfungen sind freiwillig. Wenn du ohne sie meldest, wird das bei deiner Prüfung im Verlauf vermerkt. Die Prüfungen machst du im 3D-Viewer in der Extension «Prüfung».</p>' +
        '<div class="btns"><button class="pri" id="skOk">Ja, ohne ' + esc(miss.join(" und ")) + ' melden</button><button id="skNo">Abbrechen</button></div>';
      document.body.appendChild(d);
      const done = v => { d.close(); d.remove(); res(v); };
      d.querySelector("#skOk").onclick = () => done(miss); d.querySelector("#skNo").onclick = () => done(null);
      d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
      d.showModal(); d.querySelector("#skNo").focus();
    });
  },
  /* Versionsvergleich eines PDF festhalten (wer hat wann gegen welche Version verglichen) */
  async saveCmp(row, info) { return this.write({ fileId: row.key, versionId: row.fassung, stage: "cmp", type: "cmp", value: "d" + info.mitUnterschied + "p" + info.seiten }, { datei: row.datei, verglichenMit: info.text || "", versionId: info.versionId, seiten: info.seiten, seitenMitUnterschied: info.mitUnterschied }); },
  cmpsOf(keys, fassungen) {
    return this.events.filter(e => e.type === "cmp" && keys.includes(e.fileId) && fassungen.includes(e.versionId)).map(e => { const m = /^d(\d+)p(\d+)$/.exec(e.value); return m ? { ts: e.ts, user: e.user, diff: +m[1], pages: +m[2], event: e } : null; }).filter(Boolean);
  },
  /* Nachfrage vor dem Melden eines PDF ohne Versionsvergleich (nur wenn es eine ältere Version gibt) */
  askNoCompare() {
    return new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg";
      d.innerHTML = '<h2 style="margin-top:0">Ohne Versionsvergleich melden?</h2><p>Von diesem Dokument gibt es eine ältere Version, du hast aber <b>keinen Versionsvergleich</b> gemacht.</p><p class="small mut">Der Vergleich ist freiwillig. Wenn du ohne ihn meldest, wird das bei deiner Prüfung im Verlauf vermerkt.</p><div class="btns"><button class="pri" id="skOk">Ja, ohne Versionsvergleich melden</button><button id="skNo">Abbrechen</button></div>';
      document.body.appendChild(d);
      const done = v => { d.close(); d.remove(); res(v); };
      d.querySelector("#skOk").onclick = () => done(true); d.querySelector("#skNo").onclick = () => done(false);
      d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
      d.showModal(); d.querySelector("#skNo").focus();
    });
  },
  /* Je Person die letzte abgeschlossene IDS-Prüfung */
  checksByUser(keys, fassungen) { const m = new Map(); for (const c of this.checksOf(keys, fassungen)) m.set(c.user, c); return [...m.values()]; }
};
