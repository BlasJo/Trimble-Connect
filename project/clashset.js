/* Einstellungen › Kollisionsprüfung: Pflicht-Stufe, Regeln (Aufbau wie im IfcEditor), Kollisionsmatrix.
   Gespeichert wird in den bestehenden Einstellungen: cfg.clash = { pflichtStufe, regeln }.
   Braucht: shared/clashrules.js (CLASHRULES), shared/clashstate.js (CLASHSTATE), vendor/xlsx.full.min.js.
   project/app.js ruft CLASHSET.init({ S, toast, confirmDlg, changed }) und bei jedem Zeichnen der Einstellungen CLASHSET.render(). */
"use strict";
const CLASHSET = {
  H: null,
  OPS: [["exists", "vorhanden"], ["missing", "nicht vorhanden"], ["eq", "ist / gleich"], ["neq", "ist nicht / ungleich"], ["contains", "enthält"], ["notcontains", "enthält nicht"],
    ["gt", "grösser"], ["ge", "grösser gleich"], ["lt", "kleiner"], ["le", "kleiner gleich"], ["..", "Bereich (von;bis)"], ["true", "ist wahr"], ["false", "ist falsch"]],
  $(id) { return document.getElementById(id); },
  esc(s) { return TC.esc(s); },
  init(h) {
    this.H = h;
    const b = this.$("clBody"); if (!b) return;
    b.addEventListener("click", e => this.onClick(e).catch(x => this.msg("Fehler: " + ((x && x.message) || x), true)));
    b.addEventListener("change", e => this.onChange(e));
    const f = this.$("clXlsFile"); if (f) f.onchange = () => this.einlesen(f).catch(x => this.msg("Fehler: " + ((x && x.message) || x), true));
  },
  get cfg() { const S = this.H.S; if (!S.cfg.clash || typeof S.cfg.clash !== "object") S.cfg.clash = { pflichtStufe: "", regeln: [] }; if (!Array.isArray(S.cfg.clash.regeln)) S.cfg.clash.regeln = []; return S.cfg.clash; },
  /* Für cfgForSave: nur die festgelegten Felder, Regeln in fester Form */
  forSave(cfg) { const c = CLASHSTATE.cfg(cfg); return { pflichtStufe: c.pflichtStufe, regeln: this.fest(c.regeln) }; },
  fest(regeln) {
    return CLASHRULES.normalisiere(regeln).map(r => ({ name: r.name, active: r.active, volumeRaw: r.volumeRaw, volumeUnit: r.volumeUnit, depthRaw: r.depthRaw, duplicates: r.duplicates, within: r.within,
      groups: { 1: r.groups[1], 2: r.groups[2] }, modelle: { 1: r.modelle[1], 2: r.modelle[2] } }));
  },
  /* Bearbeiten darf, wer das Recht «Kollisionsregeln bearbeiten» hat (Voreinstellung: Projekt-Administratoren) */
  kann() { return !!this.H.S.can.kollision; },
  /* Nur dieses Recht, nicht aber «Einstellungen ändern»: eigene Speicherleiste. Gespeichert wird die gemeinsame config.json –
     frisch gelesen und nur im Teil «clash» ersetzt. Andere Einstellungen lassen sich so nicht ändern. */
  eigen() { const c = this.H.S.can; return !!c.kollision && !c.einstellungen; },
  stand0() { try { return JSON.stringify(JSON.parse(this.H.S.cfgSaved || "{}").clash || { pflichtStufe: "", regeln: [] }); } catch (e) { return ""; } },
  leiste() {
    let b = this.$("clSaveBar");
    if (!this.eigen()) { if (b) b.remove(); return; }
    if (!b) { this.$("clBody").insertAdjacentHTML("beforeend", '<div class="savebar" id="clSaveBar" hidden><b>● Ungespeicherte Änderungen</b><span class="small" id="clSaveMsg">Gespeichert werden nur die Einstellungen der Kollisionsprüfung.</span><span class="sp"></span><button id="clDiscard">Verwerfen</button><button id="clSave" class="pri">Speichern</button></div>'); b = this.$("clSaveBar"); }
    b.hidden = JSON.stringify(this.forSave(this.H.S.cfg)) === this.stand0();
  },
  async sichern() {
    const S = this.H.S, m = this.$("clSaveMsg"), neu = this.forSave(S.cfg);
    if (!this.eigen()) return;
    m.textContent = "Speichere…";
    const alt = await TC.readJson("config.json");
    if (!alt || typeof alt !== "object" || !alt.planFileId) { m.textContent = ""; throw new Error("Die gespeicherten Einstellungen konnten nicht gelesen werden. Es wurde nichts gespeichert."); }
    await TC.writeJson("config.json", Object.assign(alt, { clash: neu, geaendertVon: TC.user && TC.user.email, geaendertAm: new Date().toISOString() }));
    try { const c = JSON.parse(S.cfgSaved); c.clash = neu; S.cfgSaved = JSON.stringify(c); } catch (e) { /* Vergleichsstand bleibt */ }
    m.textContent = "Gespeichert werden nur die Einstellungen der Kollisionsprüfung."; this.render(); this.H.changed(); this.H.toast("Einstellungen der Kollisionsprüfung gespeichert.");
  },
  verwerfen() { try { this.H.S.cfg.clash = JSON.parse(this.stand0()); } catch (e) { /* bleibt */ } this.msg(""); this.render(); this.H.changed(); this.H.toast("Änderungen verworfen."); },
  geaendert() { this.render(); this.H.changed(); },
  msg(t, bad) { const m = this.$("clMsg"); if (!m) return; m.hidden = !t; m.className = (bad ? "warn" : "hint") + " small"; m.style.whiteSpace = "pre-line"; m.textContent = t || ""; },
  fach() { const l = CLASHSTATE.fachmodelle((this.H.S.plan && this.H.S.plan.items) || []), k = new Set(l.map(x => x.k)); for (const r of CLASHRULES.normalisiere(this.cfg.regeln)) for (const g of [1, 2]) for (const m of r.modelle[g]) if (!k.has(m)) { k.add(m); l.push({ k: m, name: "", n: 0 }); } return l; },
  /* Wirksam ist eine Regel, wenn sie eingeschaltet ist und beide Gruppen mindestens eine Einschlussbedingung haben (sonst erfasst sie keine Bauteile) */
  wirksam(r) { return !!(r && r.active !== false && r.groups && [1, 2].every(g => r.groups[g] && (r.groups[g].include || []).length > 0)); },
  /* Kurzinfo für die Kapitelliste */
  kapitel() {
    const c = CLASHSTATE.cfg(this.H.S.cfg), n = c.regeln.length, a = c.regeln.filter(r => r.active !== false).length, st = PROC.allStages(this.H.S.cfg).find(s => s.key === c.pflichtStufe);
    let ok = true; try { ok = CLASHRULES.pruefe(c.regeln).ok; } catch (e) { ok = false; }
    return [ok, (n ? a + " von " + n + (n === 1 ? " Regel aktiv" : " Regeln aktiv") : "keine Regel") + " · " + (st ? "Pflicht in «" + st.name + "»" : "keine Pflicht")];
  },

  render() {
    if (!this.H || !this.$("clBody")) return;
    this.leiste();
    const esc = this.esc, c = this.cfg, dis = this.kann() ? "" : " disabled", stages = PROC.allStages(this.H.S.cfg), N = CLASHRULES.normalisiere(c.regeln);
    /* Pflicht-Stufe; bei mehreren Prüfprozessen je Prozess eine Gruppe (die Pflicht gilt nur für Dokumente dieses Prozesses) */
    const sel = this.$("clPflicht"), opts = l => l.map((s, i) => '<option value="' + esc(s.key) + '"' + (s.key === c.pflichtStufe ? " selected" : "") + '>Stufe ' + (i + 1) + ' · ' + esc(s.name) + '</option>').join(""), pz = PROC.prozesse(this.H.S.cfg);
    sel.innerHTML = '<option value="">– keine Pflicht –</option>' + (pz.length ? [{ name: PROC.STD_PROZESS, stufen: PROC.stages(this.H.S.cfg) }].concat(pz).map(p => '<optgroup label="Prozess «' + esc(p.name || "?") + '»">' + opts(p.stufen) + '</optgroup>').join("") : opts(stages));
    sel.disabled = !this.kann();
    const P = stages.find(s => s.key === c.pflichtStufe);
    if (c.pflichtStufe && !P) sel.insertAdjacentHTML("beforeend", '<option value="' + esc(c.pflichtStufe) + '" selected>(Stufe nicht mehr vorhanden)</option>');
    this.set("stClPflicht", c.pflichtStufe && !P ? "miss" : "mut2", P ? "Pflicht in «" + P.name + "»" : c.pflichtStufe ? "! Stufe fehlt" : "keine Pflicht");
    this.$("clPflichtH").textContent = P ? "Wer in «" + P.name + "» prüft, entscheidet verbindlich über die Kollisionen und wird vor dem Melden gefragt, wenn die Kollisionsprüfung fehlt oder Kollisionen offen sind. In allen anderen Stufen ist die Prüfung freiwillig; Beurteilungen von dort gelten als Einschätzung (Vorschlag)."
      : "Ohne Pflicht-Stufe ist die Kollisionsprüfung in jeder Stufe freiwillig. Jede Beurteilung gilt dann als Entscheid; es gilt die letzte.";
    /* Regeln */
    const pr = CLASHRULES.pruefe(c.regeln), akt = N.filter(r => r.active).length;
    this.set("stClRegeln", !pr.ok ? "miss" : N.length ? "ok" : "mut2", !pr.ok ? "! " + pr.fehler.length + (pr.fehler.length === 1 ? " Fehler" : " Fehler") : N.length ? "✓ " + akt + " von " + N.length + " aktiv" : "keine Regel");
    const jn = (v, key, i, t) => '<input type="checkbox" data-cl="' + key + '" data-i="' + i + '"' + (v ? " checked" : "") + dis + ' title="' + t + '" aria-label="' + t + '">';
    const paar = r => { const a = r.modelle[1].join(", ") || "alle", b = r.modelle[2].join(", ") || "alle"; return esc(a) + ' × ' + esc(b); };
    const bed = r => [1, 2].map(g => { const n = r.groups[g].include.length, x = r.groups[g].exclude.length; return 'G' + g + ': ' + (n ? n + (x ? " + " + x + " aus" : "") : '<span class="miss">keine</span>'); }).join(" · ");
    this.$("clRegeln").innerHTML = N.length ? '<table class="plain clr"><tr><th>Regel</th><th title="Regel wird geprüft">Aktiv</th><th title="Mindest-Kollisionsvolumen: kleinere Überschneidungen gelten nicht als Kollision">Toleranz Volumen</th><th title="Max. zulässige Überschneidung in mm">Überschneidung</th><th title="Deckungsgleiche Bauteile melden">Duplikate</th><th title="Auch Bauteile derselben Gruppe gegeneinander prüfen (z. B. innerhalb eines Modells)">Innerhalb</th><th>Fachmodell-Paar</th><th>Bedingungen</th><th></th></tr>' +
      N.map((r, i) => '<tr' + (r.active ? "" : ' class="off"') + '><td><button class="lk" data-cledit="' + i + '" title="Regel öffnen">' + esc(r.name || "(ohne Name)") + '</button></td><td>' + jn(r.active, "active", i, "Regel aktiv") + '</td>' +
        '<td class="nw">' + esc(String(+(+r.volumeRaw || 0).toFixed(6))) + ' ' + esc(r.volumeUnit) + '</td><td class="nw">' + esc(String(+(+r.depthRaw || 0).toFixed(3))) + ' mm</td><td>' + jn(r.duplicates, "duplicates", i, "Duplikate prüfen") + '</td><td>' + jn(r.within, "within", i, "Innerhalb der Gruppen prüfen") + '</td>' +
        '<td>' + paar(r) + '</td><td class="small">' + bed(r) + '</td><td class="nw"><button class="sm" data-cledit="' + i + '">' + (this.kann() ? "Bearbeiten …" : "Ansehen …") + '</button> <button class="sm" data-cldel="' + i + '"' + dis + ' title="Regel entfernen" aria-label="Regel entfernen">✕</button></td></tr>').join("") + '</table>'
      : '<div class="empty">Noch keine Regel. Lies eine Excel-Regeldatei aus dem IfcEditor ein, füge eine Regel hinzu oder klicke in der Matrix auf ein Feld.</div>';
    for (const id of ["clAdd", "clXls"]) this.$(id).disabled = !this.kann();
    this.$("clXlsOut").disabled = !N.length;
    const lines = pr.fehler.map(f => "✕ " + f).concat(pr.hinweise.filter(h => !/keine Regel vorhanden/.test(h)).map(h => "ⓘ " + h));
    const box = this.$("clPruef"); box.hidden = !lines.length; box.className = (pr.ok ? "hint" : "warn") + " small"; box.textContent = lines.join("\n");
    /* Matrix */
    const F = this.fach(), M = CLASHRULES.matrix(c.regeln, F.map(f => f.k)), wirkt = r => this.wirksam(r), fuerAlle = N.filter(r => wirkt(r) && !r.modelle[1].length && !r.modelle[2].length).length;
    let felder = 0;
    const zelle = (z, i, j) => {
      if (j < i) return '<td class="lo"></td>';
      /* Gezählt werden nur wirksame Regeln: eingeschaltet und mit Bedingungen in beiden Gruppen. Eine leere Regel erfasst keine Bauteile und prüft darum nichts. */
      /* Grün und gezählt wird nur ein Paar VERSCHIEDENER Fachmodelle mit mindestens einer wirksamen Regel. Die Diagonale (z. B. BET × BET: innerhalb desselben Fachmodells)
         bleibt neutral – sie zeigt nicht, dass zwei Fachbereiche gegeneinander geprüft werden. */
      const rs = N.filter(r => z.regeln.includes(r.name)), a = rs.filter(wirkt).length, leer = rs.filter(r => r.active && !wirkt(r)).length, dg = z.a === z.b; if (a && !dg) felder++;
      const t = (dg ? "Innerhalb desselben Fachmodells – zählt nicht als geprüftes Paar.\n" : "") + (rs.length ? rs.map(r => (!r.active ? "(aus) " : wirkt(r) ? "" : "(leer, prüft nichts) ") + r.name).join("\n") + "\n\nKlick: Regel öffnen" : "Keine Regel. Klick: Regel für dieses Paar erstellen");
      return '<td><button class="mx' + (a && !dg ? " on" : a && dg ? " dg" : rs.length ? " aus" : "") + '" data-clmx="' + esc(z.a) + '|' + esc(z.b) + '" title="' + esc(t) + '">' + (a ? a + (a === 1 ? " Regel" : " Regeln") : leer ? "leer" : rs.length ? "aus" : "–") + '</button></td>';
    };
    this.$("clMatrix").innerHTML = F.length ? '<div class="clmxw"><table class="clmx"><tr><th></th>' + F.map(f => '<th title="' + esc(f.name) + '">' + esc(f.k) + '</th>').join("") + '</tr>' +
      M.zeilen.filter(z => F.some(f => f.k === z.fach)).map((z, i) => '<tr><th title="' + esc(F[i].name) + '">' + esc(z.fach) + (F[i].name ? ' <span class="mut">' + esc(F[i].name) + '</span>' : '') + '</th>' + z.zellen.filter(x => F.some(f => f.k === x.b)).map((x, j) => zelle(x, i, j)).join("") + '</tr>').join("") + '</table></div>' +
      '<p class="small mut" style="margin:6px 0 0">Feld = Anzahl wirksamer Regeln für dieses Paar von Fachmodellen (eingeschaltet und mit Bedingungen in beiden Gruppen; «leer» = Regel ohne Bedingungen, sie prüft nichts). Die Diagonale steht für die Prüfung innerhalb eines Fachmodells; sie ist nie grün und zählt nicht als geprüftes Paar. Grün sind nur Paare zweier Fachmodelle mit wirksamer Regel. Klick auf ein Feld öffnet die Regel oder erstellt eine neue.' + (fuerAlle ? ' ' + fuerAlle + (fuerAlle === 1 ? " Regel gilt" : " Regeln gelten") + ' für alle Fachmodelle und zählt in jedem Feld mit.' : '') + '</p>'
      : '<div class="empty">Der Modellplan enthält noch keine Fachmodelle (Spalte «Fachmodell …»). Regeln ohne Fachmodell-Paar gelten für alle Modelle.</div>';
    this.set("stClMatrix", "mut2", F.length ? F.length + " Fachmodelle · " + felder + (felder === 1 ? " Feld" : " Felder") + " mit Prüfung" : "kein Fachmodell");
  },
  set(id, cls, t) { const e = this.$(id); if (e) { e.className = "st " + cls; e.textContent = t; } },

  onChange(e) {
    const t = e.target, c = this.cfg;
    if (t.id === "clPflicht") { c.pflichtStufe = t.value; return this.geaendert(); }
    if (t.dataset.cl) { const N = this.fest(c.regeln); N[+t.dataset.i][t.dataset.cl] = t.checked; c.regeln = N; return this.geaendert(); }
  },
  async onClick(e) {
    const t = e.target.closest("button"); if (!t) return; const c = this.cfg;
    if (t.id === "clSave") return this.sichern();
    if (t.id === "clDiscard") return this.verwerfen();
    if (t.id === "clAdd") { let n = "Neue Regel", k = 1; while (c.regeln.some(r => r.name === n)) n = "Neue Regel " + (++k); return this.editor(-1, CLASHRULES.neu(n)); }
    if (t.id === "clXls") return this.$("clXlsFile").click();
    if (t.id === "clXlsOut") return this.speichern();
    if (t.id === "clVorlage") return this.laden(CLASHRULES.vorlageExcel(), "Kollisionsregeln_Vorlage.xlsx");
    if (t.dataset.cledit !== undefined) return this.editor(+t.dataset.cledit);
    if (t.dataset.cldel !== undefined) { const r = c.regeln[+t.dataset.cldel]; if (!await this.H.confirmDlg("Regel entfernen?", "<p>Die Regel «" + this.esc(r.name) + "» wird entfernt. Bereits gespeicherte Ergebnisse und Beurteilungen bleiben im Protokoll. Wirksam wird es mit «Speichern».</p>", "Entfernen")) return; c.regeln.splice(+t.dataset.cldel, 1); return this.geaendert(); }
    if (t.dataset.clmx) return this.feld.apply(this, t.dataset.clmx.split("|"));
  },
  /* Klick in die Matrix: eigene Regel des Paars öffnen, bei mehreren wählen lassen, sonst eine neue anlegen */
  async feld(a, b) {
    const N = CLASHRULES.normalisiere(this.cfg.regeln), hat = (r, x, y) => r.modelle[1].includes(x) && r.modelle[2].includes(y);
    const eigen = N.map((r, i) => i).filter(i => a === b ? (N[i].modelle[1].includes(a) || N[i].modelle[2].includes(a)) && (N[i].within || hat(N[i], a, a)) : hat(N[i], a, b) || hat(N[i], b, a));
    if (eigen.length === 1) return this.editor(eigen[0]);
    if (eigen.length > 1) { const i = await this.waehle(a, b, eigen.map(i => [i, N[i].name])); if (i === null) return; if (i >= 0) return this.editor(i); }
    if (!this.kann()) return this.H.toast("Für dieses Paar gibt es keine eigene Regel.");
    let n = a === b ? a + " innerhalb" : a + " × " + b, k = 1; const basis = n; while (N.some(r => r.name === n)) n = basis + " " + (++k);
    const r = CLASHRULES.neu(n); r.modelle = { 1: [a], 2: [b] }; if (a === b) r.within = true;
    return this.editor(-1, r);
  },
  waehle(a, b, liste) {
    return new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg";
      d.innerHTML = '<h2 style="margin-top:0">Regeln für ' + this.esc(a) + ' × ' + this.esc(b) + '</h2><div class="lst">' + liste.map(l => '<button class="it" data-i="' + l[0] + '" style="display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 10px">' + this.esc(l[1]) + '</button>').join("") + '</div><div class="btns">' + (this.kann() ? '<button data-i="-1">+ Neue Regel für dieses Paar</button>' : '') + '<button id="wNo">Abbrechen</button></div>';
      document.body.appendChild(d);
      const done = v => { d.close(); d.remove(); res(v); };
      d.addEventListener("click", e => { const t = e.target.closest("button"); if (!t) return; done(t.id === "wNo" ? null : +t.dataset.i); });
      d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
      d.showModal();
    });
  },

  /* ---- Excel: Regeldatei des IfcEditors einlesen und speichern ---- */
  async einlesen(inp) {
    const f = inp.files[0]; inp.value = ""; if (!f) return;
    const r = CLASHRULES.ausExcel(await f.arrayBuffer());
    if (r.fehler.length || !r.regeln.length) return this.msg("«" + f.name + "» wurde nicht übernommen:\n" + (r.fehler.length ? r.fehler.map(x => "✕ " + x).join("\n") : "✕ Die Datei enthält keine Regel.") + (r.hinweise.length ? "\n" + r.hinweise.map(x => "ⓘ " + x).join("\n") : ""), true);
    const pr = CLASHRULES.pruefe(r.regeln);
    if (!pr.ok) return this.msg("«" + f.name + "» wurde nicht übernommen:\n" + pr.fehler.map(x => "✕ " + x).join("\n"), true);
    const c = this.cfg, neu = this.fest(r.regeln), namen = new Set(neu.map(x => x.name)), gleich = c.regeln.filter(x => namen.has(x.name)).length;
    let ersetzen = false;
    if (c.regeln.length) {
      const w = await this.wahl3("Excel-Regeln einlesen", "<p>«" + this.esc(f.name) + "» enthält <b>" + neu.length + (neu.length === 1 ? " Regel" : " Regeln") + "</b>. In den Einstellungen stehen bereits " + c.regeln.length + (gleich ? ", davon " + gleich + " mit gleichem Namen" : "") + ".</p>", "Bestehende Regeln ersetzen", "Hinzufügen (gleiche Namen überschreiben)");
      if (!w) return; ersetzen = w === 1;
    }
    c.regeln = ersetzen ? neu : c.regeln.filter(x => !namen.has(x.name)).concat(neu);
    this.geaendert();
    this.msg(neu.length + (neu.length === 1 ? " Regel" : " Regeln") + " aus «" + f.name + "» eingelesen" + (ersetzen ? " (bestehende ersetzt)" : gleich ? " (" + gleich + " überschrieben)" : "") + ". Wirksam wird es mit «Speichern»." + (r.hinweise.length ? "\n" + r.hinweise.map(x => "ⓘ " + x).join("\n") : ""));
  },
  wahl3(titel, html, a, b) {
    return new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg";
      d.innerHTML = '<h2 style="margin-top:0">' + this.esc(titel) + '</h2>' + html + '<div class="btns"><button class="pri" data-v="1">' + this.esc(a) + '</button><button data-v="2">' + this.esc(b) + '</button><button data-v="0">Abbrechen</button></div>';
      document.body.appendChild(d);
      const done = v => { d.close(); d.remove(); res(v); };
      d.addEventListener("click", e => { const t = e.target.closest("button[data-v]"); if (t) done(+t.dataset.v); });
      d.addEventListener("cancel", e => { e.preventDefault(); done(0); });
      d.showModal();
    });
  },
  laden(bytes, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  speichern() { this.laden(CLASHRULES.nachExcel(this.cfg.regeln), "Kollisionsregeln.xlsx"); this.msg("«Kollisionsregeln.xlsx» heruntergeladen. Die Datei hat den Aufbau des IfcEditors und lässt sich hier wieder einlesen."); },

  /* ---- Regel bearbeiten: Kopf, Fachmodell-Paar, Bedingungen je Gruppe ---- */
  editor(i, neu) {
    const esc = this.esc, kann = this.kann(), dis = kann ? "" : " disabled";
    const r = neu ? CLASHRULES.normalisiere([neu])[0] : CLASHRULES.normalisiere([this.cfg.regeln[i]])[0], F = this.fach();
    const feld = c => (c.source === "attribut" ? (CLASHRULES.ATTRIBUT_NAMEN[String(c.field).toUpperCase()] || c.field) : (c.pset ? c.pset + "." : "") + c.field);
    /* Zeilen des Editors: Einschluss und Ausschluss in einer Liste, mit Spalte «Wirkung» */
    const Z = { 1: [], 2: [] };
    for (const g of [1, 2]) for (const art of ["include", "exclude"]) for (const c of r.groups[g][art]) Z[g].push({ logic: c.logic, feld: feld(c), op: c.op, value: c.value, art });
    const d = document.createElement("dialog"); d.className = "bcfdlg cled";
    const zeile = (g, z, n) => '<tr><td><select data-z="' + g + '|' + n + '|logic"' + dis + (n === 0 || (z.art === "exclude" && !Z[g].slice(0, n).some(x => x.art === "exclude")) ? ' title="Bei der ersten Zeile ohne Wirkung"' : "") + '><option' + (z.logic === "UND" ? " selected" : "") + '>UND</option><option' + (z.logic === "ODER" ? " selected" : "") + '>ODER</option></select></td>' +
      '<td><input class="txt" list="clAttr" data-z="' + g + '|' + n + '|feld" value="' + esc(z.feld) + '" placeholder="IfcClass oder Pset.Merkmal"' + dis + '></td>' +
      '<td><select data-z="' + g + '|' + n + '|op"' + dis + '>' + this.OPS.map(o => '<option value="' + o[0] + '"' + (o[0] === z.op ? " selected" : "") + '>' + o[1] + '</option>').join("") + '</select></td>' +
      '<td><input class="txt" data-z="' + g + '|' + n + '|value" value="' + esc(z.value) + '"' + (CLASHRULES.vergleich.brauchtWert(z.op) ? "" : " disabled placeholder=\"–\"") + dis + '></td>' +
      '<td><select data-z="' + g + '|' + n + '|art"' + dis + '><option value="include"' + (z.art === "include" ? " selected" : "") + '>einschliessen</option><option value="exclude"' + (z.art === "exclude" ? " selected" : "") + '>ausschliessen</option></select></td>' +
      '<td><button type="button" class="sm" data-zdel="' + g + '|' + n + '"' + dis + ' title="Zeile entfernen" aria-label="Zeile entfernen">✕</button></td></tr>';
    const gruppe = g => '<h3 class="g' + g + '"><i></i>Gruppe ' + g + ' <span class="mut small">' + (g === 1 ? "im Viewer blau" : "im Viewer rot") + '</span></h3>' +
      '<label class="f">Fachmodelle der Gruppe ' + g + ' <span class="mut small">(nichts angekreuzt = alle Fachmodelle)</span><span class="clfach">' + (F.length ? F.map(f => '<label title="' + esc(f.name) + '"><input type="checkbox" data-fm="' + g + '" value="' + esc(f.k) + '"' + (r.modelle[g].includes(f.k) ? " checked" : "") + dis + '> ' + esc(f.k) + '</label>').join("") : '<span class="mut small">Im Modellplan stehen keine Fachmodelle.</span>') + '</span></label>' +
      '<table class="edt clbed"><tr><th>Verknüpfung</th><th>Attribut oder Pset.Merkmal</th><th>Vergleich</th><th>Wert</th><th>Wirkung</th><th></th></tr>' + (Z[g].map((z, n) => zeile(g, z, n)).join("") || '<tr><td colspan="6" class="mut small">Noch keine Bedingung: Die Gruppe erfasst so keine Bauteile.</td></tr>') + '</table>' +
      '<div class="btns" style="margin-top:4px"><button type="button" class="sm" data-zadd="' + g + '"' + dis + '>+ Bedingung</button><button type="button" class="sm" data-zall="' + g + '"' + dis + ' title="Alle Bauteile mit GlobalId einschliessen">+ alle Bauteile</button></div>';
    const zeichne = () => {
      const q = id => d.querySelector("#" + id), halt = d.querySelector("#ceName") ? { name: q("ceName").value, vol: q("ceVol").value, unit: q("ceUnit").value, dep: q("ceDep").value, act: q("ceAct").checked, dup: q("ceDup").checked, wit: q("ceWit").checked } : null;
      d.innerHTML = '<h2 style="margin-top:0">Kollisionsregel</h2>' +
        '<div class="grid2"><label class="f">Regelname<input class="txt" id="ceName"' + dis + '></label>' +
        '<label class="f">Mindest-Kollisionsvolumen<span class="line2"><input class="txt" id="ceVol" inputmode="decimal"' + dis + '><select id="ceUnit"' + dis + '><option>Liter</option><option>m³</option></select></span></label>' +
        '<label class="f">Max. zulässige Überschneidung (mm)<input class="txt" id="ceDep" inputmode="decimal"' + dis + '></label></div>' +
        '<div class="clopts"><label><input type="checkbox" id="ceAct"' + dis + '> Regel aktiv</label><label title="Deckungsgleiche Bauteile werden als Duplikat gemeldet"><input type="checkbox" id="ceDup"' + dis + '> Duplikate prüfen</label><label title="Auch Bauteile derselben Gruppe gegeneinander prüfen, z. B. innerhalb eines Modells"><input type="checkbox" id="ceWit"' + dis + '> Innerhalb der Gruppen prüfen</label></div>' +
        '<p class="small mut" style="margin:2px 0 0">Eine Kollision wird gemeldet, wenn sich ein Bauteil der Gruppe 1 und ein Bauteil der Gruppe 2 um mehr als die Toleranzen überschneiden. Bedingungen: zuerst alle «einschliessen» (mit UND/ODER verknüpft), davon wird abgezogen, was die Zeilen «ausschliessen» trifft.</p>' +
        gruppe(1) + gruppe(2) +
        '<datalist id="clAttr">' + Object.values(CLASHRULES.ATTRIBUT_NAMEN).map(a => '<option value="' + a + '">').join("") + '</datalist>' +
        '<div class="warn small" id="ceErr" hidden style="white-space:pre-line"></div>' +
        '<div class="btns"><button type="button" class="pri" id="ceOk"' + dis + '>Übernehmen</button><button type="button" id="ceNo">' + (kann ? "Abbrechen" : "Schliessen") + '</button></div>';
      const h = halt || { name: r.name, vol: String(+(+r.volumeRaw || 0).toFixed(6)), unit: /^(m3|m³)$/i.test(r.volumeUnit) ? "m³" : "Liter", dep: String(+(+r.depthRaw || 0).toFixed(3)), act: r.active, dup: r.duplicates, wit: r.within };
      q("ceName").value = h.name; q("ceVol").value = h.vol; q("ceUnit").value = h.unit; q("ceDep").value = h.dep; q("ceAct").checked = h.act; q("ceDup").checked = h.dup; q("ceWit").checked = h.wit;
    };
    const lies = () => {
      const q = id => d.querySelector("#" + id), o = { name: q("ceName").value.trim(), active: q("ceAct").checked, volumeRaw: q("ceVol").value.trim() === "" ? 0 : q("ceVol").value, volumeUnit: q("ceUnit").value, depthRaw: q("ceDep").value.trim() === "" ? 0 : q("ceDep").value,
        duplicates: q("ceDup").checked, within: q("ceWit").checked, groups: { 1: { include: [], exclude: [] }, 2: { include: [], exclude: [] } }, modelle: { 1: r.modelle[1].slice(), 2: r.modelle[2].slice() } };
      for (const g of [1, 2]) for (const z of Z[g]) o.groups[g][z.art].push({ logic: z.logic, field: z.feld.trim(), op: z.op, value: z.value });
      return o;
    };
    d.addEventListener("change", e => {
      const t = e.target;
      if (t.dataset.fm) { const g = +t.dataset.fm; r.modelle[g] = [...d.querySelectorAll('input[data-fm="' + g + '"]:checked')].map(x => x.value); return; }
      if (t.dataset.z) { const [g, n, k] = t.dataset.z.split("|"); Z[g][+n][k] = t.value; if (k === "op" || k === "art") zeichne(); }
    });
    d.addEventListener("input", e => { const t = e.target; if (t.dataset.z) { const [g, n, k] = t.dataset.z.split("|"); Z[g][+n][k] = t.value; } });
    d.addEventListener("click", e => {
      const t = e.target.closest("button"); if (!t) return;
      if (t.dataset.zadd) { Z[t.dataset.zadd].push({ logic: "UND", feld: "IfcClass", op: "eq", value: "", art: "include" }); return zeichne(); }
      if (t.dataset.zall) { Z[t.dataset.zall].push({ logic: Z[t.dataset.zall].length ? "ODER" : "UND", feld: "GlobalId", op: "exists", value: "", art: "include" }); return zeichne(); }
      if (t.dataset.zdel) { const [g, n] = t.dataset.zdel.split("|"); Z[g].splice(+n, 1); return zeichne(); }
      if (t.id === "ceNo") { d.close(); d.remove(); return; }
      if (t.id === "ceOk") {
        const o = lies(), andere = this.cfg.regeln.filter((x, k) => k !== i), pr = CLASHRULES.pruefe(andere.concat([o])), nr = "Regel " + (andere.length + 1);
        const fehler = pr.fehler.filter(f => f.startsWith(nr + " ") || f.startsWith(nr + ":")).map(f => f.replace(/^Regel \d+( «[^»]*»)?:? ?,? ?/, ""));
        if (fehler.length) { const b = d.querySelector("#ceErr"); b.hidden = false; b.textContent = fehler.map(f => "✕ " + f).join("\n"); return; }
        const fest = this.fest([o])[0];
        if (i >= 0) this.cfg.regeln[i] = fest; else this.cfg.regeln.push(fest);
        d.close(); d.remove(); this.geaendert();
      }
    });
    d.addEventListener("cancel", e => { e.preventDefault(); d.close(); d.remove(); });
    document.body.appendChild(d); zeichne(); d.showModal();
  }
};
