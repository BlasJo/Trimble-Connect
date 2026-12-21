/* Kollisionsregeln: Aufbau wie im IfcEditor (Gruppe 1 gegen Gruppe 2, beide über Bedingungen bestimmt).
   - Regeln als JSON halten, prüfen (deutsche Meldungen), aus einer Excel-Regeldatei des IfcEditors lesen
     und wieder nach Excel schreiben (gleiche Spalten).
   - Matrix: Übersicht «Fachmodell gegen Fachmodell» aus den Regeln ableiten.
   Kein Zugriff auf die Seite (DOM). Für Excel braucht es vendor/xlsx.full.min.js (globales XLSX).

   Eine Regel:
   { name, active, volumeTol (m³), volumeRaw, volumeUnit ("Liter"|"m³"), depthTol (m), depthRaw (mm),
     duplicates, within,
     groups: { 1: { include: [Bedingung], exclude: [Bedingung] }, 2: { … } },
     modelle: { 1: ["TW"], 2: ["EL"] }     ← Ergänzung für die Matrix, freiwillig (fehlt = alle Modelle)
   }
   Eine Bedingung: { logic: "UND"|"ODER", source: "attribut"|"merkmal", pset, field, op, value }
   op: exists, missing, true, false, eq, neq, gt, ge, lt, le, "..", contains, notcontains */
"use strict";
const CLASHRULES = {
  KOPF: ["Regelname", "Aktiv", "Mindest-Kollisionsvolumen", "Volumeneinheit", "Max. zulässige Überschneidung_mm",
    "Duplikate prüfen", "Innerhalb Gruppen prüfen", "Gruppe", "Filterwirkung", "Logik",
    "Attribut / Pset.Property", "Vergleich", "Vergleichswert", "Kommentar / Beschreibung"],
  /* Zwei Zusatzspalten für die Matrix. Der IfcEditor überliest unbekannte Spalten. */
  KOPF_FACH: ["Fachmodell Gruppe 1", "Fachmodell Gruppe 2"],
  BLATT: "Kollisionsregeln",
  ATTRIBUTE: ["IFCCLASS", "GLOBALID", "PREDEFINEDTYPE", "OBJECTTYPE", "NAME", "DESCRIPTION", "TAG"],
  ATTRIBUT_NAMEN: { IFCCLASS: "IfcClass", GLOBALID: "GlobalId", PREDEFINEDTYPE: "PredefinedType", OBJECTTYPE: "ObjectType", NAME: "Name", DESCRIPTION: "Description", TAG: "Tag" },

  _norm(s) { return String(s == null ? "" : s).trim(); },
  _key(s) { return this._norm(s).toLowerCase().replace(/[ä]/g, "ae").replace(/[ö]/g, "oe").replace(/[ü]/g, "ue").replace(/[ß]/g, "ss").replace(/[\s_.()\[\]\/\\-]+/g, ""); },
  _num(v) { if (typeof v === "number") return Number.isFinite(v) ? v : null; const n = Number(this._norm(v).replace(",", ".")); return Number.isFinite(n) ? n : null; },

  /* ───────── Vergleiche (aus dem IfcEditor übernommen: «FilterVergleich») ───────── */
  vergleich: {
    OPS: {
      boolean: [["exists", "vorhanden"], ["missing", "nicht vorhanden"], ["true", "True"], ["false", "False"]],
      number: [["exists", "vorhanden"], ["missing", "nicht vorhanden"], ["eq", "gleich"], ["neq", "ungleich"], ["gt", "grösser"], ["ge", "grösser gleich"], ["lt", "kleiner"], ["le", "kleiner gleich"], ["..", "Bereich ≥ / ≤"]],
      text: [["exists", "vorhanden"], ["missing", "nicht vorhanden"], ["contains", "enthält"], ["notcontains", "enthält nicht"], ["eq", "ist"], ["neq", "ist nicht"]]
    },
    normalisiere(op) {
      const r = String(op == null ? "" : op).trim();
      const s = r.toLowerCase().replace(/ae/g, "ä");
      const map = {
        "vorhanden": "exists", "nicht vorhanden": "missing", "exists": "exists", "missing": "missing",
        "true": "true", "wahr": "true", "false": "false", "falsch": "false",
        ">": "gt", "grösser": "gt", "groesser": "gt", "gt": "gt",
        "≥": "ge", ">=": "ge", "grösser gleich": "ge", "groesser gleich": "ge", "ge": "ge",
        "<": "lt", "kleiner": "lt", "lt": "lt",
        "≤": "le", "<=": "le", "kleiner gleich": "le", "le": "le", "..": "..", "bereich": "..", "range": "..", "zwischen": "..", "bereich ≥ / ≤": "..",
        "~": "contains", "enthält": "contains", "enthaelt": "contains", "contains": "contains",
        "enthält nicht": "notcontains", "enthaelt nicht": "notcontains", "notcontains": "notcontains",
        "=": "eq", "ist": "eq", "eq": "eq", "≠": "neq", "!=": "neq", "ist nicht": "neq", "neq": "neq",
        "gleich": "eq", "ungleich": "neq"
      };
      return map[s] || map[r] || r;
    },
    /* Beschriftung eines Vergleichs; kind = "text" | "number" | "boolean" (fehlt: erste passende) */
    label(op, kind) {
      const n = this.normalisiere(op);
      for (const k of (kind ? [kind] : []).concat(Object.keys(this.OPS))) for (const p of this.OPS[k] || []) if (p[0] === n) return p[1];
      return String(op == null ? "" : op);
    },
    bekannt(op) { const n = this.normalisiere(op); return Object.values(this.OPS).some(l => l.some(p => p[0] === n)); },
    erlaubt(kind, op) { const n = this.normalisiere(op); return (this.OPS[kind] || this.OPS.text).some(p => p[0] === n); },
    brauchtWert(op) { return !["exists", "missing", "true", "false"].includes(this.normalisiere(op)); },
    kind(dt, value) {
      const d = String(dt || "").toUpperCase();
      if (d.includes("BOOLEAN")) return "boolean";
      if (/REAL|INTEGER|NUMBER|MEASURE|COUNT|RATIO/.test(d) || (typeof value === "number" && Number.isFinite(value))) return "number";
      return "text";
    },
    zahl(v) { if (typeof v === "number") return Number.isFinite(v) ? v : null; const n = Number(String(v == null ? "" : v).trim().replace(",", ".")); return Number.isFinite(n) ? n : null; },
    bool(v) {
      if (v === true || v === 1) return true; if (v === false || v === 0) return false;
      const s = String(v == null ? "" : v).trim().toUpperCase();
      if (["TRUE", "WAHR", "T", ".T.", "1", "YES", "JA"].includes(s)) return true;
      if (["FALSE", "FALSCH", "F", ".F.", "0", "NO", "NEIN"].includes(s)) return false;
      return null;
    },
    _re(s, ganz) {
      const escRe = x => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      const src = String(s == null ? "" : s).split("*").map(escRe).join(".*");
      return new RegExp((ganz ? "^" : "") + src + (ganz ? "$" : ""), "i");
    },
    _texte(actual) { return (Array.isArray(actual) ? actual : [actual]).map(v => String(v == null ? "" : v)); },
    _soll(expected) {
      const a = Array.isArray(expected) ? expected : String(expected == null ? "" : expected).split(";");
      return a.map(v => String(v).trim()).filter(v => v !== "");
    },
    match(actual, present, op, expected, kind) {
      const n = this.normalisiere(op), k = kind || "text";
      if (n === "exists") return !!present;
      if (n === "missing") return !present;
      if (!present) return false;
      if (k === "boolean") { const b = this.bool(actual); if (n === "true") return b === true; if (n === "false") return b === false; if (n === "eq" || n === "neq") { const e = this.bool(Array.isArray(expected) ? expected[0] : expected); if (e === null || b === null) return false; return n === "eq" ? b === e : b !== e; } return false; }
      if (k === "number") {
        const a = this.zahl(actual); if (a === null) return false;
        if (n === "..") {
          const ar = Array.isArray(expected) ? expected : String(expected == null ? "" : expected).split(";");
          const lo = this.zahl(ar[0]), hi = this.zahl(ar[1]);
          return lo !== null && hi !== null && lo <= hi && a >= lo && a <= hi;
        }
        const b = this.zahl(Array.isArray(expected) ? expected[0] : expected);
        if (b === null) return false;
        return n === "gt" ? a > b : n === "ge" ? a >= b : n === "lt" ? a < b : n === "le" ? a <= b : n === "eq" ? a === b : n === "neq" ? a !== b : false;
      }
      const av = this._texte(actual), ev = this._soll(expected);
      if (!ev.length) return false;
      const one = (a, b) => {
        if (n === "eq" || n === "neq") return b.includes("*") ? this._re(b, true).test(a) : a.toLocaleUpperCase("de-CH") === b.toLocaleUpperCase("de-CH");
        if (n === "contains" || n === "notcontains") return b.includes("*") ? this._re(b, false).test(a) : a.toLocaleUpperCase("de-CH").includes(b.toLocaleUpperCase("de-CH"));
        return false;
      };
      const hit = av.some(a => ev.some(b => one(a, b)));
      return (n === "neq" || n === "notcontains") ? !hit : hit;
    }
  },

  /* ───────── Regeln anlegen und prüfen ───────── */
  /* Leere Regel mit den Voreinstellungen der IfcEditor-Vorlage (1 Liter, 2 mm) */
  neu(name) {
    return { name: name || "Neue Regel", active: true, volumeTol: 0.001, volumeRaw: 1, volumeUnit: "Liter", depthTol: 0.002, depthRaw: 2,
      duplicates: false, within: false, groups: { 1: { include: [], exclude: [] }, 2: { include: [], exclude: [] } }, modelle: { 1: [], 2: [] } };
  },
  /* ───────── Freie Prüfung (ohne eingerichtete Regeln) ─────────
     alleRegel: Regel «alle Bauteile mit Geometrie gegen alle» für ein Modellpaar (m1, m2 = Kennung des Modells wie modell.id in CLASH.run;
     m1 === m2 → innerhalb des Modells). o = { tolMm (Vorgabe 10), duplikate (Vorgabe true) }. Öffnungen werden mitgeprüft (oeffnungen: true). */
  alleRegel(name, m1, m2, o) {
    const x = o || {}, r = this.neu(name), alle = () => ({ logic: "UND", source: "attribut", pset: "", field: "IFCCLASS", op: "exists", value: "" });
    const tol = Number.isFinite(+x.tolMm) && +x.tolMm >= 0 ? +x.tolMm : 10;
    return Object.assign(r, { volumeTol: 0, volumeRaw: 0, depthRaw: tol, depthTol: tol / 1000, duplicates: x.duplikate !== false, within: false, oeffnungen: true,
      groups: { 1: { include: [alle()], exclude: [] }, 2: { include: [alle()], exclude: [] } }, modelle: { 1: [String(m1)], 2: [String(m2)] }, frei: true });
  },
  /* Regel aus IFC-Klassen (Vorlage aus der freien Prüfung): Gruppe 1 = eine der klassen1, Gruppe 2 = eine der klassen2. fach1/fach2: Fachmodelle (Liste oder Text).
     o = { tolMm, duplikate, aktiv (Vorgabe false: als Vorlage ausgeschaltet), kommentar } */
  klassenRegel(name, klassen1, klassen2, fach1, fach2, o) {
    const x = o || {}, r = this.neu(name), bed = l => [{ logic: "UND", source: "attribut", pset: "", field: "IfcClass", op: "eq", value: [...new Set(l)].join(";") }];
    const tol = Number.isFinite(+x.tolMm) && +x.tolMm >= 0 ? +x.tolMm : 10;
    return Object.assign(r, { active: !!x.aktiv, volumeTol: 0, volumeRaw: 0, depthRaw: tol, depthTol: tol / 1000, duplicates: x.duplikate !== false, within: false,
      groups: { 1: { include: bed(klassen1), exclude: [] }, 2: { include: bed(klassen2), exclude: [] } }, modelle: { 1: this._liste(fach1), 2: this._liste(fach2) } }, x.kommentar ? { kommentar: x.kommentar } : {});
  },
  /* Freier Name neben bestehenden Regeln: «Name», sonst «Name (2)», «Name (3)» … */
  freierName(name, vorhanden) { const n = new Set((vorhanden || []).map(r => this._norm(r && r.name !== undefined ? r.name : r))); let x = this._norm(name), i = 2; while (n.has(x)) x = this._norm(name) + " (" + i++ + ")"; return x; },

  /* Datenquelle aus dem Feld: bekanntes IFC-Attribut oder sonst Pset.Property */
  quelleVon(feld) { return this.ATTRIBUTE.includes(this._norm(feld).toUpperCase()) ? "attribut" : "merkmal"; },
  /* «Pset.Property» zerlegen: der erste Punkt trennt */
  splitPsetProp(adr) {
    const a = this._norm(adr), d = a.indexOf(".");
    return d > 0 && d < a.length - 1 ? [a.slice(0, d), a.slice(d + 1)] : null;
  },
  _liste(x) { return (Array.isArray(x) ? x : x === undefined || x === null || x === "" ? [] : String(x).split(/[;,]/)).map(v => this._norm(v)).filter(Boolean); },

  /* Regeln in die feste Form bringen (fehlende Felder ergänzen, Toleranzen umrechnen). Ändert die Eingabe nicht. */
  normalisiere(regeln) {
    return (regeln || []).map(r => {
      const o = Object.assign({}, r);
      o.name = this._norm(r.name);
      o.active = r.active !== false;
      o.volumeUnit = this._norm(r.volumeUnit) || "Liter";
      const liter = ["liter", "l"].includes(this._key(o.volumeUnit));
      if (r.volumeRaw !== undefined && r.volumeRaw !== null && r.volumeRaw !== "") { o.volumeRaw = this._num(r.volumeRaw); o.volumeTol = o.volumeRaw === null ? NaN : liter ? o.volumeRaw / 1000 : o.volumeRaw; }
      else { o.volumeTol = this._num(r.volumeTol === undefined ? 0 : r.volumeTol); if (o.volumeTol === null) o.volumeTol = NaN; o.volumeRaw = liter ? o.volumeTol * 1000 : o.volumeTol; }
      if (r.depthRaw !== undefined && r.depthRaw !== null && r.depthRaw !== "") { o.depthRaw = this._num(r.depthRaw); o.depthTol = o.depthRaw === null ? NaN : o.depthRaw / 1000; }
      else { o.depthTol = this._num(r.depthTol === undefined ? 0 : r.depthTol); if (o.depthTol === null) o.depthTol = NaN; o.depthRaw = o.depthTol * 1000; }
      o.duplicates = !!r.duplicates; o.within = !!r.within;
      const gr = r.groups || {}, bed = l => (l || []).map(c => {
        const b = { logic: this._key(c.logic) === "oder" ? "ODER" : "UND", source: this._key(c.source), pset: this._norm(c.pset), field: this._norm(c.field), op: this.vergleich.normalisiere(c.op), value: c.value === undefined || c.value === null ? "" : c.value };
        if (b.source !== "attribut" && b.source !== "merkmal") b.source = b.pset ? "merkmal" : this.quelleVon(b.field);
        if (b.source === "merkmal" && !b.pset) { const t = this.splitPsetProp(b.field); if (t) { b.pset = t[0]; b.field = t[1]; } }
        if (b.source === "attribut") b.pset = "";
        return b;
      });
      o.groups = { 1: { include: bed(gr[1] && gr[1].include), exclude: bed(gr[1] && gr[1].exclude) }, 2: { include: bed(gr[2] && gr[2].include), exclude: bed(gr[2] && gr[2].exclude) } };
      const mo = r.modelle || {};
      o.modelle = { 1: this._liste(mo[1]), 2: this._liste(mo[2]) };
      return o;
    });
  },

  /* Regeln prüfen. Rückgabe { ok, fehler: [Text], hinweise: [Text] } */
  pruefe(regeln) {
    const fehler = [], hinweise = [], V = this.vergleich, namen = new Set();
    if (!Array.isArray(regeln)) return { ok: false, fehler: ["Die Regeln müssen eine Liste sein."], hinweise };
    if (!regeln.length) hinweise.push("Es ist keine Regel vorhanden.");
    const N = this.normalisiere(regeln);
    N.forEach((r, i) => {
      const wo = "Regel " + (i + 1) + (r.name ? " «" + r.name + "»" : "");
      if (!r.name) fehler.push(wo + ": Der Regelname fehlt.");
      else if (namen.has(r.name)) fehler.push(wo + ": Der Regelname kommt mehrfach vor. Jede Regel braucht einen eigenen Namen.");
      namen.add(r.name);
      if (!Number.isFinite(r.volumeTol) || r.volumeTol < 0) fehler.push(wo + ": Das Mindest-Kollisionsvolumen muss eine Zahl ab 0 sein.");
      if (!Number.isFinite(r.depthTol) || r.depthTol < 0) fehler.push(wo + ": Die zulässige Überschneidung muss eine Zahl ab 0 mm sein.");
      if (!["liter", "l", "m3", "m³"].includes(this._key(r.volumeUnit))) fehler.push(wo + ": Die Volumeneinheit muss «Liter» oder «m³» sein.");
      for (const g of [1, 2]) {
        for (const art of ["include", "exclude"]) r.groups[g][art].forEach((c, k) => {
          const stelle = wo + ", Gruppe " + g + ", " + (art === "include" ? "Einschluss" : "Ausschluss") + " " + (k + 1);
          if (!c.field) { fehler.push(stelle + ": Das Attribut oder Merkmal fehlt."); return; }
          if (c.source === "attribut" && !this.ATTRIBUTE.includes(c.field.toUpperCase())) fehler.push(stelle + ": Das IFC-Attribut «" + c.field + "» wird nicht unterstützt. Möglich sind IfcClass, GlobalId, PredefinedType, ObjectType, Name, Description und Tag.");
          if (c.source === "merkmal" && !c.pset) fehler.push(stelle + ": Das Merkmal «" + c.field + "» muss als Pset.Property angegeben werden, zum Beispiel Pset_WallCommon.IsExternal.");
          if (!V.bekannt(c.op)) fehler.push(stelle + ": Der Vergleich «" + c.op + "» ist nicht bekannt.");
          else if (c.source === "attribut" && !V.erlaubt("text", c.op)) fehler.push(stelle + ": Der Vergleich «" + V.label(c.op) + "» ist für ein IFC-Attribut (Text) nicht möglich.");
          else if (V.brauchtWert(c.op) && this._norm(c.value) === "") fehler.push(stelle + ": Der Vergleichswert fehlt.");
          else if (c.op === "..") {
            const vv = String(c.value || "").split(";").map(x => x.trim()), lo = V.zahl(vv[0]), hi = V.zahl(vv[1]);
            if (vv.length < 2 || lo === null || hi === null || lo > hi) fehler.push(stelle + ": Der Bereich braucht zwei Zahlen in der Form «Untergrenze;Obergrenze».");
          }
        });
        if (!r.groups[g].include.length) hinweise.push("Regel «" + r.name + "»: Gruppe " + g + " hat keine Einschlussbedingung und erfasst damit keine Bauteile.");
      }
      if (r.active && r.depthTol === 0 && r.volumeTol === 0) hinweise.push("Regel «" + r.name + "»: Beide Toleranzen sind 0. Auch Bauteile, die sich nur berühren, werden als Kollision gemeldet.");
    });
    if (N.length && !N.some(r => r.active)) hinweise.push("Keine Regel ist aktiv.");
    return { ok: !fehler.length, fehler, hinweise };
  },

  /* ───────── Excel-Regeldatei des IfcEditors ───────── */
  _headerMap(head) {
    const m = new Map();
    (head || []).forEach((v, i) => { const k = this._key(v); if (k && !m.has(k)) m.set(k, i); });
    const find = (...names) => { for (const n of names) { const k = this._key(n); if (m.has(k)) return m.get(k); } return -1; };
    return {
      rule: find("Regel", "Regelname"), active: find("Aktiv"),
      vol: find("Mindest-Kollisionsvolumen", "Volumentoleranz", "Volumen"), unit: find("Volumeneinheit", "Einheit"),
      depth: find("Max. zulässige Überschneidung_mm", "Max zulässige Überschneidung mm", "Überschneidungstiefe_mm", "Maximale Überschneidungstiefe mm", "Ueberschneidungstiefe_mm"),
      dup: find("Duplikate_prüfen", "Duplikate prüfen"), within: find("Innerhalb_Gruppe_prüfen", "Innerhalb Gruppe prüfen", "Innerhalb Gruppen prüfen"),
      group: find("Gruppe"), action: find("Filterwirkung", "Auswahl", "Einschluss Ausschluss"), logic: find("Verknüpfung", "Logik"),
      source: find("Datenquelle", "Quelle"), pset: find("Merkmalsgruppe / PSet", "Merkmalsgruppe", "Pset"),
      field: find("Attribut / Pset.Property", "Pset.Property", "Attribut / Merkmal", "Feld", "Attribut", "Merkmal"), op: find("Vergleich", "Operator"), value: find("Vergleichswert", "Wert"),
      fach1: find("Fachmodell Gruppe 1"), fach2: find("Fachmodell Gruppe 2")
    };
  },

  /* Zeilen einer Tabelle (Liste von Zeilen, je eine Liste von Zellwerten) als Regeln lesen.
     Ablauf wie im IfcEditor: Kopfzeile in den ersten zehn Zeilen; eine Zeile ohne Regelname erbt die Angaben der Regel
     darüber; eine ganz leere Zeile oder eine Zeile mit «#» trennt Regeln. Rückgabe { regeln, fehler, hinweise } */
  ausZeilen(rows) {
    const errors = [], warnings = [], V = this.vergleich;
    if (!rows || !rows.length) return { regeln: [], fehler: ["Die Tabelle enthält keine Zeilen."], hinweise: warnings };
    let hi = -1, H = null;
    /* nur die 15 Spalten des IfcEditors zählen, damit die beiden Zusatzspalten die Erkennung nicht verändern */
    const anzahl = h => Object.keys(h).filter(k => k !== "fach1" && k !== "fach2" && h[k] >= 0).length;
    for (let i = 0; i < Math.min(10, rows.length); i++) { const h = this._headerMap(rows[i]); if (h.rule >= 0 && h.group >= 0 && h.field >= 0 && anzahl(h) >= 10) { hi = i; H = h; break; } }
    if (hi < 0) return { regeln: [], fehler: ["Keine gültige Kopfzeile gefunden. Erwartet werden unter anderem die Spalten «Regelname», «Gruppe» und «Attribut / Pset.Property»."], hinweise: warnings };
    const pflicht = { rule: "Regelname", active: "Aktiv", vol: "Mindest-Kollisionsvolumen", unit: "Volumeneinheit",
      depth: "Max. zulässige Überschneidung_mm", dup: "Duplikate prüfen", within: "Innerhalb Gruppen prüfen", group: "Gruppe",
      action: "Filterwirkung", logic: "Logik", field: "Attribut / Pset.Property", op: "Vergleich", value: "Vergleichswert" };
    for (const k of Object.keys(pflicht)) if (H[k] < 0) errors.push("Pflichtspalte fehlt: " + pflicht[k]);
    if (errors.length) return { regeln: [], fehler: errors, hinweise: warnings };
    const by = new Map();
    const cell = (r, k) => H[k] >= 0 ? r[H[k]] : undefined;
    let carry = null;
    for (let ri = hi + 1; ri < rows.length; ri++) {
      const r = rows[ri] || [], Z = "Zeile " + (ri + 1) + ": ";
      const rawName = this._norm(cell(r, "rule"));
      if (rawName.startsWith("#")) { carry = null; continue; }
      const hasCond = ["group", "action", "source", "field", "op", "value", "pset"].some(k => this._norm(cell(r, k)) !== "");
      if (!rawName && !hasCond) { carry = null; continue; }
      const geerbt = !rawName && !!carry;
      const pcell = k => geerbt ? carry[k] : cell(r, k);
      const name = rawName || (carry ? carry.rule : "");
      if (!name) { errors.push(Z + "Der Regelname fehlt."); continue; }
      if (rawName) carry = { rule: rawName, active: cell(r, "active"), vol: cell(r, "vol"), unit: cell(r, "unit"), depth: cell(r, "depth"), dup: cell(r, "dup"), within: cell(r, "within"), fach1: cell(r, "fach1"), fach2: cell(r, "fach2") };
      let rule = by.get(name);
      const rawVol = this._norm(pcell("vol")), rawDepth = this._norm(pcell("depth"));
      const vol = rawVol === "" ? 0 : this._num(pcell("vol")), depth = rawDepth === "" ? 0 : this._num(pcell("depth"));
      if (vol === null || vol < 0) { errors.push(Z + "Das Mindest-Kollisionsvolumen muss eine Zahl ab 0 sein."); continue; }
      if (depth === null || depth < 0) { errors.push(Z + "Die zulässige Überschneidung muss eine Zahl ab 0 mm sein."); continue; }
      const unit = this._norm(pcell("unit")) || "Liter", uk = this._key(unit);
      let volM3;
      if (uk === "liter" || uk === "l") volM3 = vol / 1000;
      else if (uk === "m3" || uk === "m³") volM3 = vol;
      else { errors.push(Z + "Die Volumeneinheit muss «Liter», «m3» oder «m³» sein."); continue; }
      const boolVal = (k, label) => { const z = this._key(this._norm(pcell(k))); if (["ja", "j", "true", "wahr", "1", "x"].includes(z)) return true; if (["nein", "n", "false", "falsch", "0"].includes(z)) return false; errors.push(Z + "«" + label + "» muss JA oder NEIN sein."); return null; };
      const active = boolVal("active", "Aktiv"), duplicates = boolVal("dup", "Duplikate prüfen"), within = boolVal("within", "Innerhalb Gruppen prüfen");
      if (active === null || duplicates === null || within === null) continue;
      const settings = { active, volumeTol: volM3, volumeRaw: vol, volumeUnit: unit, depthTol: depth / 1000, depthRaw: depth, duplicates, within };
      if (!rule) {
        rule = Object.assign({ name }, settings, { groups: { 1: { include: [], exclude: [] }, 2: { include: [], exclude: [] } }, modelle: { 1: this._liste(pcell("fach1")), 2: this._liste(pcell("fach2")) } });
        by.set(name, rule);
      } else {
        const lab = { active: "Aktiv", duplicates: "Duplikate prüfen", within: "Innerhalb Gruppen prüfen" };
        for (const k of ["active", "duplicates", "within"]) if (rule[k] !== settings[k]) errors.push(Z + "«" + name + "» hat widersprüchliche Angaben bei «" + lab[k] + "».");
        if (Math.abs(rule.volumeTol - settings.volumeTol) > 1e-12) errors.push(Z + "«" + name + "» hat unterschiedliche Mindest-Kollisionsvolumen.");
        if (Math.abs(rule.depthTol - settings.depthTol) > 1e-12) errors.push(Z + "«" + name + "» hat unterschiedliche zulässige Überschneidungen.");
      }
      if (!hasCond) continue;
      const g = +this._norm(cell(r, "group"));
      if (g !== 1 && g !== 2) { errors.push(Z + "Die Gruppe muss 1 oder 2 sein."); continue; }
      const act = this._key(cell(r, "action"));
      const target = act.startsWith("einsch") ? "include" : act.startsWith("aussch") ? "exclude" : null;
      if (!target) { errors.push(Z + "Die Filterwirkung muss «Einschliessen» oder «Ausschliessen» sein."); continue; }
      let source = this._key(cell(r, "source"));
      if (!source) source = this.quelleVon(cell(r, "field"));
      if (source !== "attribut" && source !== "merkmal") { errors.push(Z + "Die Datenquelle muss «Attribut» oder «Merkmal» sein."); continue; }
      let field = this._norm(cell(r, "field")), pset = this._norm(cell(r, "pset"));
      if (!field) { errors.push(Z + "Das Attribut oder Merkmal fehlt."); continue; }
      if (source === "attribut" && !this.ATTRIBUTE.includes(field.toUpperCase())) { errors.push(Z + "Das IFC-Attribut «" + field + "» wird nicht unterstützt."); continue; }
      if (source === "merkmal" && !pset) { const t = this.splitPsetProp(field); if (!t) { errors.push(Z + "Das Merkmal «" + field + "» muss als Pset.Property angegeben werden."); continue; } pset = t[0]; field = t[1]; }
      if (source === "attribut") pset = "";
      const op = V.normalisiere(cell(r, "op"));
      /* Der Datentyp eines Merkmals ist beim Einlesen noch nicht bekannt (kein Modell geladen): alle bekannten Vergleiche gelten. */
      const erlaubt = source === "attribut" ? V.erlaubt("text", op) : V.bekannt(op);
      if (!erlaubt) { errors.push(Z + "Der Vergleich «" + this._norm(cell(r, "op")) + "» ist " + (source === "attribut" ? "für ein IFC-Attribut (Text) nicht möglich." : "nicht bekannt.")); continue; }
      const lk = this._key(cell(r, "logic"));
      if (lk && lk !== "und" && lk !== "oder") { errors.push(Z + "Die Logik muss UND oder ODER sein."); continue; }
      const logic = lk === "oder" ? "ODER" : "UND";
      let value = cell(r, "value"); if (value === undefined || value === null) value = "";
      if (V.brauchtWert(op) && this._norm(value) === "") { errors.push(Z + "Der Vergleichswert fehlt für den Vergleich «" + V.label(op) + "»."); continue; }
      if (op === "..") {
        const vv = String(value || "").split(";").map(x => x.trim()), lo = V.zahl(vv[0]), hi2 = V.zahl(vv[1]);
        if (lo === null || hi2 === null || lo > hi2) { errors.push(Z + "Der Bereich braucht zwei Zahlen in der Form «Untergrenze;Obergrenze»."); continue; }
      }
      rule.groups[g][target].push({ logic, source, pset, field, op, value });
    }
    for (const rule of by.values()) for (const g of [1, 2])
      if (!rule.groups[g].include.length) warnings.push("Regel «" + rule.name + "»: Gruppe " + g + " hat keine Einschlussbedingung und erfasst damit keine Bauteile.");
    return { regeln: [...by.values()], fehler: errors, hinweise: warnings };
  },

  _xlsx() { if (typeof XLSX === "undefined") throw new Error("Die Excel-Bibliothek fehlt (vendor/xlsx.full.min.js)."); return XLSX; },
  /* Excel-Datei (ArrayBuffer) lesen. Genommen wird das Blatt «Kollisionsregeln», sonst das erste Blatt. */
  ausExcel(buffer) {
    let wb;
    try { wb = this._xlsx().read(buffer, { type: "array" }); }
    catch (e) { return { regeln: [], fehler: ["Die Datei lässt sich nicht als Excel-Datei lesen: " + (e && e.message || e)], hinweise: [] }; }
    const name = wb.SheetNames.find(n => this._key(n) === this._key(this.BLATT)) || wb.SheetNames[0];
    if (!name) return { regeln: [], fehler: ["Die Excel-Datei enthält kein Tabellenblatt."], hinweise: [] };
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true });
    return this.ausZeilen(rows);
  },

  /* Regeln als Tabellenzeilen im Aufbau des IfcEditors (erste Zeile = Kopf, eine Zeile je Bedingung) */
  zeilen(regeln) {
    const V = this.vergleich, N = this.normalisiere(regeln);
    const mitFach = N.some(r => r.modelle[1].length || r.modelle[2].length);
    const rows = [this.KOPF.concat(mitFach ? this.KOPF_FACH : [])];
    const jn = b => b ? "JA" : "NEIN";
    for (const r of N) {
      const kopf = [r.name, jn(r.active), r.volumeRaw, r.volumeUnit, r.depthRaw, jn(r.duplicates), jn(r.within)];
      const fach = mitFach ? [r.modelle[1].join("; "), r.modelle[2].join("; ")] : [];
      let n = 0;
      for (const g of [1, 2]) for (const art of ["include", "exclude"]) for (const c of r.groups[g][art]) {
        const feld = c.source === "attribut" ? (this.ATTRIBUT_NAMEN[c.field.toUpperCase()] || c.field) : c.pset + "." + c.field;
        rows.push(kopf.concat([g, art === "include" ? "Einschliessen" : "Ausschliessen", c.logic, feld, V.label(c.op, c.source === "attribut" ? "text" : null), V.brauchtWert(c.op) ? c.value : "", ""], fach));
        n++;
      }
      if (!n) rows.push(kopf.concat(["", "", "", "", "", "", ""], fach));
    }
    return rows;
  },
  _blatt(rows, breiten) {
    const X = this._xlsx(), ws = X.utils.aoa_to_sheet(rows);
    ws["!cols"] = breiten.map(w => ({ wch: w }));
    if (rows.length && rows[0].length) ws["!autofilter"] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: rows[0].length - 1 } }) };
    return ws;
  },
  BREITEN: [31, 11, 22, 18, 28, 18, 23, 10, 18, 14, 40, 20, 28, 44, 22, 22],
  /* Regeln als Excel-Datei (ArrayBuffer). Der IfcEditor kann die Datei wieder einlesen. */
  nachExcel(regeln) {
    const X = this._xlsx(), wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, this._blatt(this.zeilen(regeln), this.BREITEN), this.BLATT);
    return X.write(wb, { type: "array", bookType: "xlsx" });
  },
  /* Beispielregel der IfcEditor-Vorlage (Zeilen 2 bis 7), als Tabellenzeilen */
  vorlageZeilen() {
    const base = ["BEISPIELREGEL – direkt überschreiben", "NEIN", 1, "Liter", 2, "NEIN", "NEIN"];
    return [this.KOPF.slice(),
      [...base, 1, "Einschliessen", "UND", "GlobalId", "vorhanden", "", "G1: Ausgangsmenge = alle Bauteile mit GlobalId. Diese Beispielzeile darf überschrieben werden."],
      [...base, 1, "Ausschliessen", "UND", "IfcClass", "ist", "IfcWall", "G1: IfcWall aus der Ausgangsmenge entfernen."],
      [...base, 2, "Einschliessen", "UND", "IfcClass", "enthält", "PIPE", "G2: IFC-Klassen mit PIPE einschliessen."],
      [...base, 2, "Einschliessen", "ODER", "IfcClass", "enthält", "CABLE", "G2: ODER zusätzlich IFC-Klassen mit CABLE einschliessen."],
      [...base, 2, "Ausschliessen", "UND", "Pset_Beispiel.Status", "ist", "Bestand", "G2 Ausschluss, Teil 1: Pset.Property durch Projektwerte ersetzen."],
      [...base, 2, "Ausschliessen", "UND", "Pset_Beispiel.Freigabe", "nicht vorhanden", "", "G2 Ausschluss, Teil 2: UND Freigabe fehlt."]];
  },
  vorlageExcel() {
    const X = this._xlsx(), wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, this._blatt(this.vorlageZeilen(), this.BREITEN), this.BLATT);
    return X.write(wb, { type: "array", bookType: "xlsx" });
  },

  /* ───────── Matrix ───────── */
  /* Übersicht «Fachmodell gegen Fachmodell» aus den Regeln.
     fachmodelle (freiwillig): feste Reihenfolge der Kürzel; fehlt sie, werden die Kürzel aus den Regeln genommen.
     Eine Regel ohne Angabe in «modelle» gilt für alle Fachmodelle (Kürzel «*»).
     Rückgabe { fachmodelle: [Kürzel], felder: Map("A|B" → [Regelname]), zeilen: [{ fach, zellen: [{ a, b, regeln: [Regelname], aktiv, selbst }] }] }
     Das Feld A|B und das Feld B|A zeigen dieselben Regeln (die Prüfung ist nicht gerichtet). */
  feldSchluessel(a, b) { return a <= b ? a + "|" + b : b + "|" + a; },
  matrix(regeln, fachmodelle) {
    const N = this.normalisiere(regeln), reihen = (fachmodelle || []).slice(), felder = new Map();
    const kennt = k => { if (!reihen.includes(k)) reihen.push(k); };
    const alle = [];
    for (const r of N) {
      const g1 = r.modelle[1].length ? r.modelle[1] : ["*"], g2 = r.modelle[2].length ? r.modelle[2] : ["*"];
      if (g1[0] === "*" || g2[0] === "*") alle.push(r);
      for (const a of g1) for (const b of g2) {
        if (a !== "*") kennt(a); if (b !== "*") kennt(b);
        const paare = [[a, b]];
        /* «Innerhalb Gruppen prüfen» prüft zusätzlich jede Gruppe gegen sich selbst */
        if (r.within) { paare.push([a, a], [b, b]); }
        for (const [x, y] of paare) {
          const k = this.feldSchluessel(x, y);
          if (!felder.has(k)) felder.set(k, []);
          if (!felder.get(k).includes(r.name)) felder.get(k).push(r.name);
        }
      }
    }
    const passt = (r, a, b) => {
      const in1 = x => !r.modelle[1].length || r.modelle[1].includes(x), in2 = x => !r.modelle[2].length || r.modelle[2].includes(x);
      if (a === b) return (in1(a) && in2(a)) || (r.within && (in1(a) || in2(a)));
      return (in1(a) && in2(b)) || (in1(b) && in2(a));
    };
    const zeilen = reihen.map(a => ({ fach: a, zellen: reihen.map(b => {
      const rs = N.filter(r => passt(r, a, b));
      return { a, b, regeln: rs.map(r => r.name), aktiv: rs.some(r => r.active), selbst: a === b };
    }) }));
    return { fachmodelle: reihen, felder, zeilen, fuerAlle: alle.map(r => r.name) };
  },
  /* Regeln, die für ein Paar von Fachmodellen gelten (für das Feld der Matrix) */
  regelnFuer(regeln, a, b) {
    const m = this.matrix(regeln, [a, b]);
    const z = m.zeilen.find(x => x.fach === a), c = z && z.zellen.find(x => x.b === b);
    return c ? c.regeln : [];
  }
};
