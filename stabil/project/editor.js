/* Prüfdateien ansehen und bearbeiten: Farbansichten (.bcsv) und IDS (.ids) als Tabellen-Editor.
   Gearbeitet wird direkt auf dem XML der Datei; was der Editor nicht kennt, bleibt beim Speichern unverändert erhalten. */
"use strict";
const EDIT = {
  XS: "http://www.w3.org/2001/XMLSchema",
  PTYPES: ["None", "Summary", "Location", "Material", "File", "Project", "PropertySet"],
  VTYPES: ["StringValue", "DoubleValue", "BoolValue", "LogicalValue"],
  OPS: {
    StringValue: [["Is", "ist"], ["IsNot", "ist nicht"], ["Contains", "enthält"], ["DoesNotContain", "enthält nicht"], ["StartsWith", "beginnt mit"], ["EndsWith", "endet mit"], ["Or", "ist einer von"], ["Nor", "ist keiner von"], ["StringIsDefined", "ist definiert"], ["StringIsNotDefined", "ist nicht definiert"]],
    DoubleValue: [["Equals", "="], ["NotEquals", "≠"], ["Less", "<"], ["Greater", ">"], ["LessEqual", "≤"], ["GreaterEqual", "≥"], ["NumericIsDefined", "ist definiert"], ["NumericIsNotDefined", "ist nicht definiert"]],
    BoolValue: [["BooleanTrue", "ist wahr"], ["BooleanFalse", "ist falsch"], ["BooleanIsDefined", "ist definiert"], ["BooleanIsNotDefined", "ist nicht definiert"]],
    LogicalValue: [["LogicalTrue", "ist wahr"], ["LogicalFalse", "ist falsch"], ["LogicalUnknown", "ist unbekannt"], ["LogicalIsDefined", "ist definiert"], ["LogicalIsNotDefined", "ist nicht definiert"]]
  },
  ACTS: [["Add", "Hinzufügen"], ["Remove", "Entfernen"], ["RemoveOthers", "Andere entfernen"], ["SetColored", "Einfärben"], ["SetTransparent", "Transparent"], ["SetOpaque", "Undurchsichtig"], ["SetAutoColored", "Auto-Farbe"], ["AddSetColored", "Hinzufügen + einfärben"], ["AddSetTransparent", "Hinzufügen + transparent"], ["And", "UND mit nächster Regel"]],
  COLORED: ["SetColored", "AddSetColored", "SetAutoColored"],
  FACETS: [["entity", "Klasse"], ["partOf", "Teil von"], ["classification", "Klassifikation"], ["attribute", "Attribut"], ["property", "Merkmal"], ["material", "Material"]],
  CHILD: { entity: ["name", "predefinedType"], attribute: ["name", "value"], property: ["propertySet", "baseName", "value"], classification: ["value", "system"], material: ["value"] },
  NEW_SV: '<?xml version="1.0"?>\n<bimcollabsmartviewfile>\n    <version>8</version>\n    <applicationversion>Freigabe-Extension</applicationversion>\n</bimcollabsmartviewfile>\n\n<SMARTVIEWSETS>\n</SMARTVIEWSETS>\n',
  NEW_IDS: '<?xml version="1.0" encoding="UTF-8"?>\n<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://standards.buildingsmart.org/IDS http://standards.buildingsmart.org/IDS/1.0/ids.xsd">\n  <ids:info>\n    <ids:title>Neue Prüfvorgabe</ids:title>\n  </ids:info>\n  <ids:specifications>\n  </ids:specifications>\n</ids:ids>\n',
  esc: t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
  kids: (n, tag) => n ? [...n.children].filter(c => c.localName === tag) : [],
  now: () => new Date().toISOString().slice(0, 19),

  /* opt: { kind: "sv"|"ids", name, text, canSave, user, save(name, text) -> Promise } */
  open(opt) {
    this.o = opt; this.kind = opt.kind; this.dirty = false; this.sel = 0; this.selSet = 0; this.find = "";
    if (opt.kind === "sv") {
      const body = String(opt.text).replace(/^﻿/, "").replace(/<\?xml[^?]*\?>/g, "");
      this.doc = new DOMParser().parseFromString("<root>" + body + "</root>", "application/xml");
    } else this.doc = new DOMParser().parseFromString(String(opt.text).replace(/^﻿/, ""), "application/xml");
    if (this.doc.querySelector("parsererror")) throw new Error("«" + opt.name + "» ist kein gültiges XML und kann nicht geöffnet werden.");
    if (opt.kind === "sv" && !this.doc.querySelector("SMARTVIEWSETS")) throw new Error("In «" + opt.name + "» wurden keine Sets gefunden.");
    if (opt.kind === "ids" && !this.specsRoot()) throw new Error("In «" + opt.name + "» wurde kein Abschnitt «specifications» gefunden.");
    let d = document.getElementById("edDlg"); if (d) d.remove();
    d = document.createElement("dialog"); d.id = "edDlg"; d.className = "eddlg";
    d.innerHTML = '<div class="edh"><b id="edTitle"></b><span class="pill p-n" id="edInfo"></span><span class="pill p-wait" id="edDirty" hidden>Änderungen nicht gespeichert</span><span class="sp" id="edTop"></span></div>' +
      '<div class="edb"><div class="eds" id="edSide"></div><div class="edm" id="edMain"></div></div>' +
      '<div class="edf"><span id="edFootL"></span><span class="mut small" id="edMsg" style="margin-left:auto"></span><label class="small mut">Dateiname <input class="txt" id="edName" style="width:300px"></label><button class="pri" id="edSave">Speichern</button><button id="edClose">Schliessen</button></div>';
    document.body.appendChild(d);
    d.querySelector("#edName").value = opt.name; d.querySelector("#edSave").disabled = !opt.canSave;
    d.addEventListener("cancel", e => { e.preventDefault(); this.close(); });
    d.addEventListener("click", e => this.onClick(e)); d.addEventListener("input", e => this.onInput(e)); d.addEventListener("change", e => this.onChange(e));
    this.d = d; this.render(); d.showModal();
  },
  $(id) { return this.d.querySelector("#" + id); },
  touch() { this.dirty = true; this.$("edDirty").hidden = false; this.$("edMsg").textContent = ""; },
  close() {
    if (this.dirty && !this.askedClose) { this.askedClose = true; this.$("edMsg").textContent = "Es gibt ungespeicherte Änderungen. Nochmals «Schliessen» verwirft sie."; setTimeout(() => { this.askedClose = false; }, 6000); return; }
    this.d.close(); this.d.remove();
  },
  render() {
    this.$("edTitle").textContent = this.$("edName").value;
    if (this.kind === "sv") this.svRender(); else this.idsRender();
  },
  text() {
    if (this.kind === "ids") { const x = new XMLSerializer().serializeToString(this.doc); return /^<\?xml/.test(x) ? x : '<?xml version="1.0" encoding="UTF-8"?>\n' + x; }
    return '<?xml version="1.0"?>\n' + [...this.doc.documentElement.children].map(c => new XMLSerializer().serializeToString(c)).join("\n\n") + "\n";
  },
  async save() {
    const name = this.$("edName").value.trim(), ext = this.kind === "sv" ? ".bcsv" : ".ids", msg = this.$("edMsg");
    if (!name.toLowerCase().endsWith(ext) || name.length <= ext.length) { msg.textContent = "Der Dateiname muss auf «" + ext + "» enden."; return; }
    if (this.kind === "sv") for (const v of this.changedViews || []) { this.setT(v, "MODIFICATIONDATE", this.now()); if (this.o.user) this.setT(v, "MODIFIER", this.o.user); }
    this.$("edSave").disabled = true; msg.textContent = "Speichere…";
    try {
      const info = await this.o.save(name, this.text());
      this.dirty = false; this.changedViews = new Set(); this.$("edDirty").hidden = true; this.$("edTitle").textContent = name;
      msg.textContent = info || "Gespeichert.";
    } catch (e) { msg.textContent = "Speichern fehlgeschlagen: " + ((e && e.message) || e); }
    this.$("edSave").disabled = !this.o.canSave;
  },

  /* ---------- Farbansichten ---------- */
  path(el, p, create) {
    let cur = el;
    for (const tag of p.split("/")) { let n = this.kids(cur, tag)[0]; if (!n) { if (!create) return null; n = this.doc.createElement(tag); cur.appendChild(n); } cur = n; }
    return cur;
  },
  getT(el, p) { const n = this.path(el, p); return n ? n.textContent.trim() : ""; },
  setT(el, p, v) { this.path(el, p, true).textContent = v; },
  sets() { return [...this.doc.querySelectorAll("SMARTVIEWSET")]; },
  views(set) { return set ? [...set.querySelectorAll("SMARTVIEW")] : []; },
  curView() { const s = this.sets()[this.selSet]; return this.views(s)[this.sel] || null; },
  rules(v) { return v ? [...v.querySelectorAll("RULE")] : []; },
  isAnd(r) { return /^and/i.test(this.getT(r, "ACTION/TYPE")); },
  andWord() { return (parseInt((this.doc.querySelector("bimcollabsmartviewfile > version") || {}).textContent, 10) || 8) >= 6 ? "And..." : "And"; },
  hex(r) { const c = t => Math.max(0, Math.min(255, parseInt(this.getT(r, "ACTION/" + t), 10) || 0)).toString(16).padStart(2, "0"); return "#" + c("R") + c("G") + c("B"); },
  newRule(act) {
    const r = this.doc.createElement("RULE");
    this.setT(r, "IFCTYPE", "Any"); this.setT(r, "PROPERTY/NAME", "GUID"); this.setT(r, "PROPERTY/PROPERTYSETNAME", "Summary"); this.setT(r, "PROPERTY/TYPE", "Summary");
    this.setT(r, "PROPERTY/VALUETYPE", "StringValue"); this.setT(r, "PROPERTY/UNIT", "None"); this.setT(r, "CONDITION/TYPE", "StringIsDefined"); this.setT(r, "CONDITION/VALUE", ""); this.setT(r, "ACTION/TYPE", act || "Add");
    return r;
  },
  newView(title) {
    const v = this.doc.createElement("SMARTVIEW"), who = this.o.user || "Freigabe-Extension";
    this.setT(v, "TITLE", title); this.setT(v, "DESCRIPTION", ""); this.setT(v, "CREATOR", who); this.setT(v, "CREATIONDATE", this.now()); this.setT(v, "MODIFIER", who); this.setT(v, "MODIFICATIONDATE", this.now());
    this.setT(v, "GUID", crypto.randomUUID()); this.path(v, "RULES", true).appendChild(this.newRule("Add"));
    this.setT(v, "INFORMATIONTAKEOFF/PROPERTYSETNAME", "None"); this.setT(v, "INFORMATIONTAKEOFF/PROPERTYNAME", "None"); this.setT(v, "INFORMATIONTAKEOFF/OPERATION", "0"); this.setT(v, "EXPLODEMODE", "KeepParentsAndChildren");
    return v;
  },
  newSet(title) {
    const s = this.doc.createElement("SMARTVIEWSET");
    this.setT(s, "TITLE", title); this.setT(s, "DESCRIPTION", ""); this.setT(s, "GUID", crypto.randomUUID()); this.setT(s, "MODIFICATIONDATE", this.now()); this.path(s, "SMARTVIEWS", true);
    return s;
  },
  svTouch() { const v = this.curView(); (this.changedViews = this.changedViews || new Set()); if (v) this.changedViews.add(v); this.touch(); },
  svRender() {
    const esc = this.esc, sets = this.sets(), q = this.find.toLowerCase();
    if (this.selSet >= sets.length) this.selSet = Math.max(0, sets.length - 1);
    this.$("edInfo").textContent = sets.length + (sets.length === 1 ? " Set · " : " Sets · ") + sets.reduce((n, s) => n + this.views(s).length, 0) + " Ansichten";
    this.$("edTop").innerHTML = '<button class="sm" data-a="addSet">+ Set</button><button class="sm" data-a="addView"' + (sets.length ? "" : " disabled") + '>+ Ansicht</button>';
    this.$("edSide").innerHTML = '<input class="txt" id="edFind" placeholder="Suchen…" value="' + esc(this.find) + '" aria-label="Suchen">' + (sets.map((s, si) => {
      const vs = this.views(s).map((v, vi) => [v, vi]).filter(x => !q || this.getT(x[0], "TITLE").toLowerCase().includes(q));
      if (q && !vs.length) return "";
      return '<div class="edg"><span>' + esc(this.getT(s, "TITLE") || "(ohne Titel)") + '</span></div>' + (vs.map(x => '<button class="edi' + (si === this.selSet && x[1] === this.sel ? " on" : "") + '" data-set="' + si + '" data-view="' + x[1] + '"><span>' + esc(this.getT(x[0], "TITLE") || "(ohne Titel)") + '</span><small>' + PLUR(this.rules(x[0]).length + ' Regeln') + '</small></button>').join("") || '<div class="mut small" style="padding:4px 8px">noch keine Ansicht</div>');
    }).join("") || '<p class="mut small">Noch kein Set. Mit «+ Set» beginnen.</p>');
    this.svMain();
  },
  svMain() {
    const esc = this.esc, set = this.sets()[this.selSet], v = this.curView(), m = this.$("edMain");
    this.$("edFootL").innerHTML = v ? '<button class="sm" data-a="addRule">+ Regel</button>' : "";
    if (!set) { m.innerHTML = '<p class="mut">Die Datei enthält noch kein Set.</p>'; return; }
    let h = '<div class="edrow"><label>Set<input class="txt" data-s="TITLE" value="' + esc(this.getT(set, "TITLE")) + '" style="width:300px"></label><label style="flex:1">Beschreibung des Sets<input class="txt" data-s="DESCRIPTION" value="' + esc(this.getT(set, "DESCRIPTION")) + '"></label><button class="sm" data-a="delSet" title="Set mit allen Ansichten entfernen">Set entfernen</button></div>';
    if (!v) { m.innerHTML = h + '<p class="mut">Dieses Set hat noch keine Ansicht. Mit «+ Ansicht» eine anlegen.</p>'; return; }
    h += '<div class="edrow"><label>Ansicht<input class="txt" data-v="TITLE" value="' + esc(this.getT(v, "TITLE")) + '" style="width:300px"></label><label style="flex:1">Beschreibung<input class="txt" data-v="DESCRIPTION" value="' + esc(this.getT(v, "DESCRIPTION")) + '"></label><button class="sm" data-a="dupView">Ansicht duplizieren</button><button class="sm" data-a="delView">Ansicht entfernen</button></div>';
    const psets = new Set(), props = new Set();
    for (const r of this.doc.querySelectorAll("RULE")) { psets.add(this.getT(r, "PROPERTY/PROPERTYSETNAME")); props.add(this.getT(r, "PROPERTY/NAME")); }
    const opt = (list, cur) => (list.some(x => x[0] === cur) ? list : list.concat([[cur, cur]])).map(x => '<option value="' + esc(x[0]) + '"' + (x[0] === cur ? " selected" : "") + '>' + esc(x[1]) + '</option>').join("");
    h += '<table class="edt"><tr><th></th><th>Elementtyp</th><th>Eigenschaft</th><th>PropertySet</th><th>Property / Attribut</th><th>Werttyp</th><th>Operator</th><th>Wert</th><th>Aktion</th><th>Farbe</th><th></th></tr>';
    let nr = 0, inAnd = false;
    this.rules(v).forEach((r, i) => {
      const pt = this.getT(r, "PROPERTY/TYPE") || "None", vt = this.getT(r, "PROPERTY/VALUETYPE") || "StringValue", op = this.getT(r, "CONDITION/TYPE"), and = this.isAnd(r), act = and ? "And" : (this.getT(r, "ACTION/TYPE") || "Add");
      const none = pt === "None", noVal = /Defined$|True$|False$|Unknown$/.test(op), first = !inAnd; if (first) nr++;
      h += '<tr data-r="' + i + '" class="' + (and || inAnd ? "and" : "") + '"><td class="nr">' + (first ? nr : "") + '</td><td><input class="txt" data-f="ifc" value="' + esc(this.getT(r, "IFCTYPE") || "Any") + '" placeholder="Any / IfcWall"></td>' +
        '<td><select data-f="ptype">' + opt(this.PTYPES.map(x => [x, x]), pt) + '</select></td>' +
        '<td><input class="txt" data-f="pset" list="edPsets" value="' + esc(this.getT(r, "PROPERTY/PROPERTYSETNAME")) + '"' + (pt === "PropertySet" ? "" : " disabled") + '></td>' +
        '<td><input class="txt" data-f="prop" list="edProps" value="' + esc(this.getT(r, "PROPERTY/NAME")) + '"' + (none ? " disabled" : "") + '></td>' +
        '<td><select data-f="vtype"' + (none ? " disabled" : "") + '>' + opt(this.VTYPES.map(x => [x, x.replace("Value", "")]), vt) + '</select></td>' +
        '<td><select data-f="op"' + (none ? " disabled" : "") + '>' + opt(this.OPS[vt] || this.OPS.StringValue, op) + '</select></td>' +
        '<td><input class="txt" data-f="val" value="' + esc(this.getT(r, "CONDITION/VALUE")) + '"' + (none || noVal ? " disabled" : "") + '></td>' +
        '<td><select data-f="act">' + opt(this.ACTS, act) + '</select></td><td>' + (this.COLORED.includes(act) ? '<input type="color" data-f="col" value="' + this.hex(r) + '" aria-label="Farbe">' : '') + '</td>' +
        '<td class="nw"><button class="x" data-a="up" title="nach oben" aria-label="nach oben">↑</button><button class="x" data-a="down" title="nach unten" aria-label="nach unten">↓</button><button class="x" data-a="dupRule" title="Regel duplizieren" aria-label="Regel duplizieren">⧉</button><button class="x" data-a="delRule" title="Regel entfernen" aria-label="Regel entfernen">✕</button></td></tr>';
      inAnd = and;
    });
    h += '</table><datalist id="edPsets">' + [...psets].filter(Boolean).sort().map(x => '<option value="' + esc(x) + '">').join("") + '</datalist><datalist id="edProps">' + [...props].filter(Boolean).sort().map(x => '<option value="' + esc(x) + '">').join("") + '</datalist>' +
      '<p class="mut small"><span class="andmark"></span> oranger Strich = mit «UND mit nächster Regel» verknüpft. Die Regeln laufen von oben nach unten; die erste nimmt üblicherweise Bauteile mit «Hinzufügen» in die leere Ansicht auf. Die Vorschlagslisten für PropertySet und Property stammen aus dieser Datei.</p>';
    m.innerHTML = h;
  },
  svSet(r, f, val) {
    if (f === "ifc") this.setT(r, "IFCTYPE", val.trim() || "Any");
    else if (f === "ptype") { this.setT(r, "PROPERTY/TYPE", val); if (val === "None") { this.setT(r, "PROPERTY/NAME", "None"); this.setT(r, "PROPERTY/PROPERTYSETNAME", "None"); } else if (val !== "PropertySet") this.setT(r, "PROPERTY/PROPERTYSETNAME", val); else if (this.PTYPES.includes(this.getT(r, "PROPERTY/PROPERTYSETNAME"))) this.setT(r, "PROPERTY/PROPERTYSETNAME", ""); }
    else if (f === "pset") this.setT(r, "PROPERTY/PROPERTYSETNAME", val);
    else if (f === "prop") this.setT(r, "PROPERTY/NAME", val);
    else if (f === "vtype") { this.setT(r, "PROPERTY/VALUETYPE", val); if (!(this.OPS[val] || []).some(x => x[0] === this.getT(r, "CONDITION/TYPE"))) this.setT(r, "CONDITION/TYPE", this.OPS[val][0][0]); }
    else if (f === "op") this.setT(r, "CONDITION/TYPE", val);
    else if (f === "val") this.setT(r, "CONDITION/VALUE", val);
    else if (f === "act") {
      this.setT(r, "ACTION/TYPE", val === "And" ? this.andWord() : val);
      if (this.COLORED.includes(val) && !this.path(r, "ACTION/R")) { this.setT(r, "ACTION/R", "255"); this.setT(r, "ACTION/G", "0"); this.setT(r, "ACTION/B", "0"); this.setT(r, "ACTION/A", "255"); }
    }
    else if (f === "col") { const n = parseInt(val.slice(1), 16); this.setT(r, "ACTION/R", String(n >> 16 & 255)); this.setT(r, "ACTION/G", String(n >> 8 & 255)); this.setT(r, "ACTION/B", String(n & 255)); if (!this.path(r, "ACTION/A")) this.setT(r, "ACTION/A", "255"); }
  },

  /* ---------- IDS ---------- */
  specsRoot() { return [...this.doc.getElementsByTagName("*")].find(e => e.localName === "specifications") || null; },
  specs() { return this.kids(this.specsRoot(), "specification"); },
  mk(tag) { const root = this.doc.documentElement, ns = root.namespaceURI, pre = root.prefix; return ns ? this.doc.createElementNS(ns, (pre ? pre + ":" : "") + tag) : this.doc.createElement(tag); },
  part(spec, tag, create) { let p = this.kids(spec, tag)[0]; if (!p && create) { p = this.mk(tag); if (tag === "applicability") spec.insertBefore(p, spec.firstElementChild); else spec.appendChild(p); } return p || null; },
  /* Wert eines Feldes als Text: leer = nur vorhanden, A|B = Auswahl, ~Muster; anderes (Bereiche, Längen) ist nicht bearbeitbar */
  readVal(facet, tag) {
    const n = this.kids(facet, tag)[0]; if (!n) return { text: "", ok: true };
    const sv = this.kids(n, "simpleValue")[0]; if (sv) return { text: sv.textContent, ok: true };
    const r = this.kids(n, "restriction")[0]; if (!r) return { text: "", ok: true };
    const k = [...r.children], en = k.filter(c => c.localName === "enumeration"), pa = k.filter(c => c.localName === "pattern");
    if (en.length && en.length === k.length) return { text: en.map(e => e.getAttribute("value")).join("|"), ok: true };
    if (pa.length === 1 && k.length === 1) return { text: "~" + pa[0].getAttribute("value"), ok: true };
    return { text: k.map(c => c.localName + " " + c.getAttribute("value")).join(", "), ok: false };
  },
  writeVal(facet, tag, text, keepEmpty) {
    const old = this.kids(facet, tag)[0]; if (old) old.remove();
    if (text === "" && !keepEmpty) return;
    const n = this.mk(tag), order = this.CHILD[facet.localName] || [], after = order.slice(order.indexOf(tag) + 1);
    facet.insertBefore(n, [...facet.children].find(c => after.includes(c.localName)) || null);
    if (text.startsWith("~") || text.includes("|")) {
      const r = this.doc.createElementNS(this.XS, "xs:restriction"); r.setAttribute("base", "xs:string"); n.appendChild(r);
      for (const v of text.startsWith("~") ? [text.slice(1)] : text.split("|").map(x => x.trim()).filter(Boolean)) { const e = this.doc.createElementNS(this.XS, text.startsWith("~") ? "xs:pattern" : "xs:enumeration"); e.setAttribute("value", v); r.appendChild(e); }
    } else { const s = this.mk("simpleValue"); s.textContent = text; n.appendChild(s); }
  },
  newFacet(kind, req) {
    const f = this.mk(kind);
    if (kind === "entity") this.writeVal(f, "name", "IFCBUILDINGELEMENT", true);
    else if (kind === "attribute") this.writeVal(f, "name", "Name", true);
    else if (kind === "property") { this.writeVal(f, "propertySet", "", true); this.writeVal(f, "baseName", "", true); }
    else if (kind === "classification") this.writeVal(f, "system", "", true);
    if (req && kind !== "entity") f.setAttribute("cardinality", "required");
    return f;
  },
  putFacet(parent, f) { const order = this.FACETS.map(x => x[0]), after = order.slice(order.indexOf(f.localName) + 1); parent.insertBefore(f, [...parent.children].find(c => after.includes(c.localName)) || null); },
  specLabel(sp) { const a = this.part(sp, "applicability"), e = this.kids(a, "entity")[0]; return (e ? this.readVal(e, "name").text.split("|")[0] : "alle") + " · " + (this.part(sp, "requirements") ? this.part(sp, "requirements").children.length : 0); },
  idsRender() {
    const esc = this.esc, specs = this.specs(), q = this.find.toLowerCase(), info = [...this.doc.getElementsByTagName("*")].find(e => e.localName === "info");
    if (this.sel >= specs.length) this.sel = Math.max(0, specs.length - 1);
    this.$("edInfo").textContent = PLUR(specs.length + " Anforderungen") + (info && this.kids(info, "date")[0] ? " · Stand " + this.kids(info, "date")[0].textContent : "");
    this.$("edTop").innerHTML = '<button class="sm" data-a="addSpec">+ Spezifikation</button>';
    const hit = specs.map((s, i) => [s, i]).filter(x => !q || x[0].textContent.toLowerCase().includes(q) || (x[0].getAttribute("name") || "").toLowerCase().includes(q)), MAX = 300;
    this.$("edSide").innerHTML = '<input class="txt" id="edFind" placeholder="Suchen (Name, Klasse, Merkmal)…" value="' + esc(this.find) + '" aria-label="Suchen">' +
      (hit.slice(0, MAX).map(x => '<button class="edi' + (x[1] === this.sel ? " on" : "") + '" data-spec="' + x[1] + '"><span>' + esc(x[0].getAttribute("name") || "(ohne Name)") + '</span><small>' + esc(this.specLabel(x[0])) + '</small></button>').join("") || '<p class="mut small">Keine Spezifikation gefunden.</p>') +
      (hit.length > MAX ? '<div class="mut small" style="padding:6px 8px">… ' + (hit.length - MAX) + ' weitere – bitte Suche eingrenzen</div>' : '');
    this.idsMain();
  },
  facetRows(part, req) {
    const esc = this.esc;
    return [...(part ? part.children : [])].map((f, i) => {
      const k = f.localName, known = !!this.CHILD[k], cell = (fld, tag, on) => { if (!on) return '<td><input class="txt" disabled></td>'; const v = this.readVal(f, tag); return '<td><input class="txt" data-f="' + fld + '" data-tag="' + tag + '" value="' + esc(v.text) + '"' + (v.ok ? "" : ' disabled title="Diese Einschränkung (Bereich, Länge) ist hier nicht bearbeitbar und bleibt unverändert."') + '></td>'; };
      let h = '<tr data-p="' + (req ? "r" : "a") + '" data-i="' + i + '"><td><select data-f="art"' + (known ? "" : " disabled") + '>' + this.FACETS.filter(x => known ? x[0] !== "partOf" : true).map(x => '<option value="' + x[0] + '"' + (x[0] === k ? " selected" : "") + '>' + x[1] + '</option>').join("") + '</select></td>';
      if (!known) return h + '<td colspan="4" class="mut small">«' + esc(k) + '» wird hier nur angezeigt und bleibt beim Speichern unverändert.</td><td></td><td><button class="x" data-a="delFacet" aria-label="entfernen">✕</button></td></tr>';
      h += cell("grp", k === "property" ? "propertySet" : "system", k === "property" || k === "classification");
      h += cell("name", k === "property" ? "baseName" : "name", k === "property" || k === "attribute" || k === "entity");
      h += k === "property" ? '<td><input class="txt" data-f="dt" value="' + esc(f.getAttribute("dataType") || "") + '" placeholder="z. B. IFCLABEL"></td>' : cell("pdt", "predefinedType", k === "entity");
      h += cell("val", "value", k !== "entity");
      h += '<td>' + (req && k !== "entity" ? '<select data-f="card">' + [["required", "Pflicht"], ["optional", "optional"], ["prohibited", "verboten"]].map(x => '<option value="' + x[0] + '"' + ((f.getAttribute("cardinality") || "required") === x[0] ? " selected" : "") + '>' + x[1] + '</option>').join("") + '</select>' : '') + '</td>';
      return h + '<td><button class="x" data-a="delFacet" aria-label="entfernen">✕</button></td></tr>';
    }).join("") || '<tr><td colspan="7" class="mut small">' + (req ? "Noch keine Anforderung." : "Keine Bedingung: gilt für alle Bauteile.") + '</td></tr>';
  },
  idsMain() {
    const esc = this.esc, sp = this.specs()[this.sel], m = this.$("edMain"); this.$("edFootL").innerHTML = "";
    if (!sp) { m.innerHTML = '<p class="mut">Die Datei enthält noch keine Spezifikation. Mit «+ Spezifikation» beginnen.</p>'; return; }
    const a = this.part(sp, "applicability"), occ = a ? (a.getAttribute("maxOccurs") === "0" ? "prohibited" : (a.getAttribute("minOccurs") || "0") === "0" ? "optional" : "required") : "optional";
    const head = t => '<tr><th style="width:130px">Art</th><th>Gruppe / System</th><th>' + t + '</th><th style="width:150px">Datentyp / PredefinedType</th><th>Wert (leer = nur vorhanden; A|B = Auswahl; ~Muster)</th><th style="width:105px">' + (t === "Merkmal / Attribut" ? "Pflicht" : "") + '</th><th></th></tr>';
    m.innerHTML = '<div class="edrow"><label style="flex:2">Name<input class="txt" data-sp="name" value="' + esc(sp.getAttribute("name") || "") + '"></label><label style="flex:1">Schema (IFC-Versionen)<input class="txt" data-sp="ifcVersion" value="' + esc(sp.getAttribute("ifcVersion") || "") + '"></label>' +
      '<label>Vorkommen im Modell<select data-sp="occ">' + [["optional", "beliebig (auch keines)"], ["required", "mindestens eines"], ["prohibited", "keines erlaubt"]].map(x => '<option value="' + x[0] + '"' + (x[0] === occ ? " selected" : "") + '>' + x[1] + '</option>').join("") + '</select></label>' +
      '<button class="sm" data-a="dupSpec">duplizieren</button><button class="sm" data-a="delSpec">entfernen</button></div>' +
      '<div class="edrow"><label style="flex:1">Beschreibung<input class="txt" data-sp="description" value="' + esc(sp.getAttribute("description") || "") + '"></label><label style="flex:1">Anweisung<input class="txt" data-sp="instructions" value="' + esc(sp.getAttribute("instructions") || "") + '"></label></div>' +
      '<b>Gilt für (Anwendbarkeit)</b><table class="edt">' + head("Merkmal / Attribut / Klasse") + this.facetRows(a, false) + '</table><button class="sm" data-a="addA" style="margin:6px 0 14px">+ Bedingung</button><br>' +
      '<b>Muss erfüllen (Anforderungen)</b><table class="edt">' + head("Merkmal / Attribut") + this.facetRows(this.part(sp, "requirements"), true) + '</table><button class="sm" data-a="addR" style="margin-top:6px">+ Anforderung</button>' +
      '<p class="mut small">Gespeichert wird im gleichen Format wie die Originaldatei (IDS). Klassen gelten ohne Vererbung, in Grossbuchstaben (z. B. IFCWALL). Mehrere Werte mit | trennen, ein Muster (regulärer Ausdruck) mit ~ beginnen.</p>';
  },

  /* ---------- Ereignisse ---------- */
  onInput(e) {
    const t = e.target;
    if (t.id === "edFind") { this.find = t.value; const pos = t.selectionStart; this.render(); const n = this.$("edFind"); n.focus(); n.setSelectionRange(pos, pos); return; }
    if (t.id === "edName") return;
    if (this.kind === "sv") {
      const set = this.sets()[this.selSet], v = this.curView(), tr = t.closest("tr[data-r]");
      if (t.dataset.s && set) { this.setT(set, t.dataset.s, t.value); this.touch(); }
      else if (t.dataset.v && v) { this.setT(v, t.dataset.v, t.value); this.svTouch(); const b = this.d.querySelector(".edi.on span"); if (b && t.dataset.v === "TITLE") b.textContent = t.value; }
      else if (tr && v && t.tagName === "INPUT") { this.svSet(this.rules(v)[+tr.dataset.r], t.dataset.f, t.value); this.svTouch(); }
    } else {
      const sp = this.specs()[this.sel], tr = t.closest("tr[data-p]"); if (!sp || t.tagName !== "INPUT") return;
      if (t.dataset.sp) { if (t.value === "" && t.dataset.sp !== "name") sp.removeAttribute(t.dataset.sp); else sp.setAttribute(t.dataset.sp, t.value); this.touch(); const b = this.d.querySelector(".edi.on span"); if (b && t.dataset.sp === "name") b.textContent = t.value; }
      else if (tr) {
        const f = this.part(sp, tr.dataset.p === "r" ? "requirements" : "applicability").children[+tr.dataset.i];
        if (t.dataset.f === "dt") { if (t.value.trim()) f.setAttribute("dataType", t.value.trim().toUpperCase()); else f.removeAttribute("dataType"); }
        else this.writeVal(f, t.dataset.tag, t.value, ["name", "propertySet", "baseName", "system"].includes(t.dataset.tag));
        this.touch();
      }
    }
  },
  onChange(e) {
    const t = e.target; if (t.tagName !== "SELECT") return;
    if (this.kind === "sv") { const v = this.curView(), tr = t.closest("tr[data-r]"); if (tr && v) { this.svSet(this.rules(v)[+tr.dataset.r], t.dataset.f, t.value); this.svTouch(); this.svMain(); } return; }
    const sp = this.specs()[this.sel], tr = t.closest("tr[data-p]"); if (!sp) return;
    if (t.dataset.sp === "occ") { const a = this.part(sp, "applicability", true); a.setAttribute("minOccurs", t.value === "required" ? "1" : "0"); a.setAttribute("maxOccurs", t.value === "prohibited" ? "0" : "unbounded"); this.touch(); return; }
    if (!tr) return;
    const req = tr.dataset.p === "r", part = this.part(sp, req ? "requirements" : "applicability"), f = part.children[+tr.dataset.i];
    if (t.dataset.f === "card") f.setAttribute("cardinality", t.value);
    else if (t.dataset.f === "art") { f.remove(); this.putFacet(part, this.newFacet(t.value, req)); }
    this.touch(); this.idsRender();
  },
  onClick(e) {
    const t = e.target.closest("button"); if (!t) return;
    if (t.id === "edClose") return this.close();
    if (t.id === "edSave") return this.save();
    if (t.dataset.view !== undefined) { this.selSet = +t.dataset.set; this.sel = +t.dataset.view; return this.svRender(); }
    if (t.dataset.spec !== undefined) { this.sel = +t.dataset.spec; return this.idsRender(); }
    const a = t.dataset.a; if (!a) return;
    if (this.kind === "sv") {
      const root = this.doc.querySelector("SMARTVIEWSETS"), set = this.sets()[this.selSet], v = this.curView(), tr = t.closest("tr[data-r]"), rs = this.rules(v), r = tr ? rs[+tr.dataset.r] : null;
      if (a === "addSet") { root.appendChild(this.newSet("Neues Set")); this.selSet = this.sets().length - 1; this.sel = 0; }
      else if (a === "delSet" && set) { set.remove(); this.selSet = 0; this.sel = 0; }
      else if (a === "addView" && set) { this.path(set, "SMARTVIEWS", true).appendChild(this.newView("Neue Ansicht")); this.sel = this.views(set).length - 1; }
      else if (a === "dupView" && v) { const c = v.cloneNode(true); this.setT(c, "TITLE", this.getT(v, "TITLE") + " (Kopie)"); this.setT(c, "GUID", crypto.randomUUID()); v.after(c); this.sel++; }
      else if (a === "delView" && v) { v.remove(); this.sel = Math.max(0, this.sel - 1); }
      else if (a === "addRule" && v) this.path(v, "RULES", true).appendChild(this.newRule("Add"));
      else if (a === "dupRule" && r) r.after(r.cloneNode(true));
      else if (a === "delRule" && r) r.remove();
      else if (a === "up" && r && r.previousElementSibling) r.previousElementSibling.before(r);
      else if (a === "down" && r && r.nextElementSibling) r.nextElementSibling.after(r);
      else return;
      this.svTouch(); return this.svRender();
    }
    const sp = this.specs()[this.sel], tr = t.closest("tr[data-p]");
    if (a === "addSpec") { const n = this.mk("specification"); n.setAttribute("name", "Neue Spezifikation"); n.setAttribute("ifcVersion", (sp && sp.getAttribute("ifcVersion")) || "IFC4"); const ap = this.mk("applicability"); ap.setAttribute("minOccurs", "0"); ap.setAttribute("maxOccurs", "unbounded"); ap.appendChild(this.newFacet("entity")); n.appendChild(ap); n.appendChild(this.mk("requirements")); this.specsRoot().appendChild(n); this.sel = this.specs().length - 1; this.find = ""; }
    else if (a === "dupSpec" && sp) { const c = sp.cloneNode(true); c.setAttribute("name", (sp.getAttribute("name") || "") + " (Kopie)"); sp.after(c); this.sel++; }
    else if (a === "delSpec" && sp) { sp.remove(); this.sel = Math.max(0, this.sel - 1); }
    else if (a === "addA" && sp) this.putFacet(this.part(sp, "applicability", true), this.newFacet("property"));
    else if (a === "addR" && sp) this.putFacet(this.part(sp, "requirements", true), this.newFacet("property", true));
    else if (a === "delFacet" && tr) this.part(sp, tr.dataset.p === "r" ? "requirements" : "applicability").children[+tr.dataset.i].remove();
    else return;
    this.touch(); this.idsRender();
  }
};
