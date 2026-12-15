/* IDS (Information Delivery Specification 1.0) lesen und ein gelesenes IFC-Modell (MODEL) dagegen prüfen */
"use strict";
const IDS = {
  TEXT_TYPES: new Set(["IFCLABEL", "IFCTEXT", "IFCIDENTIFIER", "IFCDESCRIPTIVEMEASURE"]),

  parse(text) {
    const doc = new DOMParser().parseFromString(String(text).replace(/^﻿/, ""), "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("Die IDS-Datei ist kein gültiges XML.");
    const kids = (n, name) => (n ? [...n.children].filter(c => !name || c.localName === name) : []);
    const kid = (n, name) => kids(n, name)[0] || null, txt = n => (n ? n.textContent.trim() : "");
    const root = doc.documentElement;
    if (!root || root.localName !== "ids") throw new Error("Die Datei ist keine IDS-Datei (Wurzelelement «ids» fehlt).");
    const info = kid(root, "info"), out = { title: txt(kid(info, "title")), author: txt(kid(info, "author")), date: txt(kid(info, "date")), version: txt(kid(info, "version")), specs: [], warnings: [] };

    /* Wert-Vorgabe: einfacher Wert oder Einschränkung (Liste, Muster, Grenzen, Länge) */
    const constraint = n => {
      if (!n) return null;
      const sv = kid(n, "simpleValue"); if (sv) return { simple: txt(sv) };
      const r = kid(n, "restriction"); if (!r) return null;
      const c = { base: (r.getAttribute("base") || "").replace(/^.*:/, ""), en: null, patterns: [], text: "" };
      const parts = [];
      for (const f of kids(r)) {
        const v = f.getAttribute("value");
        switch (f.localName) {
          case "enumeration": (c.en = c.en || new Set()).add(v); break;
          case "pattern": try { c.patterns.push(new RegExp("^(?:" + v + ")$", "u")); } catch (e) { try { c.patterns.push(new RegExp("^(?:" + v + ")$")); } catch (e2) { out.warnings.push("Muster «" + v + "» konnte nicht gelesen werden."); } } parts.push("Muster " + v); break;
          case "minInclusive": c.minI = parseFloat(v); parts.push("≥ " + v); break;
          case "minExclusive": c.minE = parseFloat(v); parts.push("> " + v); break;
          case "maxInclusive": c.maxI = parseFloat(v); parts.push("≤ " + v); break;
          case "maxExclusive": c.maxE = parseFloat(v); parts.push("< " + v); break;
          case "length": c.len = parseInt(v, 10); parts.push("Länge " + v); break;
          case "minLength": c.minLen = parseInt(v, 10); parts.push("Länge ≥ " + v); break;
          case "maxLength": c.maxLen = parseInt(v, 10); parts.push("Länge ≤ " + v); break;
        }
      }
      if (c.en) { c.enNum = [...c.en].map(Number).filter(isFinite); c.enLow = new Set([...c.en].map(x => String(x).toLowerCase())); const a = [...c.en]; parts.unshift(a.length <= 6 ? "einer von: " + a.join(", ") : "einer von " + a.length + " erlaubten Werten (z. B. " + a.slice(0, 3).join(", ") + ")"); }
      c.text = parts.join(", ");
      return c;
    };
    const facet = n => {
      const f = { kind: n.localName, cardinality: n.getAttribute("cardinality") || "required", dataType: (n.getAttribute("dataType") || "").toUpperCase(), instructions: n.getAttribute("instructions") || "" };
      for (const k of ["name", "predefinedType", "value", "propertySet", "baseName", "system", "entity"]) {
        const c = kid(n, k);
        if (k === "entity" && c) { f.entity = constraint(kid(c, "name")); f.entityType = constraint(kid(c, "predefinedType")); }
        else f[k] = constraint(c);
      }
      f.relation = (n.getAttribute("relation") || "").toUpperCase();
      return f;
    };
    for (const s of kids(kid(root, "specifications"), "specification")) {
      const ap = kid(s, "applicability"), rq = kid(s, "requirements");
      const min = ap && ap.hasAttribute("minOccurs") ? parseInt(ap.getAttribute("minOccurs"), 10) : 1, maxRaw = ap ? ap.getAttribute("maxOccurs") : null;
      out.specs.push({
        name: s.getAttribute("name") || "(ohne Name)", description: s.getAttribute("description") || "", instructions: s.getAttribute("instructions") || "",
        identifier: s.getAttribute("identifier") || "", ifcVersion: (s.getAttribute("ifcVersion") || "").split(/\s+/).filter(Boolean),
        minOccurs: isFinite(min) ? min : 1, maxOccurs: maxRaw === null || maxRaw === "unbounded" ? Infinity : parseInt(maxRaw, 10),
        applicability: kids(ap).map(facet), requirements: kids(rq).map(facet)
      });
    }
    if (!out.specs.length) throw new Error("In der IDS-Datei wurden keine Anforderungen (specifications) gefunden.");
    return out;
  },

  _NO: { found: false, ok: false, why: "" }, _YES: { found: true, ok: true },
  show(v) { return typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v); },
  describe(c) { return !c ? "beliebig" : c.simple !== undefined ? "«" + c.simple + "»" : c.text || "beliebig"; },

  /* Wert gegen eine Vorgabe prüfen */
  match(c, v, ci) {
    if (!c) return true;
    if (v === null || v === undefined) return false;
    const isNum = typeof v === "number", isBool = typeof v === "boolean", s = isBool ? (v ? "true" : "false") : String(v);
    const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
    if (c.simple !== undefined) {
      if (isBool) return s === c.simple.toLowerCase();
      if (isNum) { const n = Number(c.simple); return isFinite(n) && c.simple.trim() !== "" ? near(v, n) : s === c.simple; }
      return ci ? s.toLowerCase() === c.simple.toLowerCase() : s === c.simple;
    }
    if (c.en) {
      let ok = c.en.has(s) || (ci && c.enLow.has(s.toLowerCase()));
      if (!ok && isBool) ok = c.enLow.has(s);
      if (!ok && isNum) ok = c.enNum.some(n => near(v, n));
      if (!ok) return false;
    }
    if (c.patterns.length && !c.patterns.some(p => p.test(s))) return false;
    const n = isNum ? v : Number(s), hasBound = c.minI !== undefined || c.minE !== undefined || c.maxI !== undefined || c.maxE !== undefined;
    if (hasBound) {
      if (!isFinite(n) || s.trim() === "") return false;
      if (c.minI !== undefined && !(n >= c.minI || near(n, c.minI))) return false;
      if (c.minE !== undefined && !(n > c.minE && !near(n, c.minE))) return false;
      if (c.maxI !== undefined && !(n <= c.maxI || near(n, c.maxI))) return false;
      if (c.maxE !== undefined && !(n < c.maxE && !near(n, c.maxE))) return false;
    }
    if (c.len !== undefined && s.length !== c.len) return false;
    if (c.minLen !== undefined && s.length < c.minLen) return false;
    if (c.maxLen !== undefined && s.length > c.maxLen) return false;
    return true;
  },
  typeOk(want, have, opt) {
    if (!want || !have || want === have) return true;
    if (opt.strictTypes) return false;
    if (this.TEXT_TYPES.has(want) && this.TEXT_TYPES.has(have)) return true;
    const num = t => /MEASURE$|^IFCREAL$|^IFCINTEGER$|^IFCNUMBER$|^IFCCOUNT/.test(t);
    return num(want) && num(have);
  },

  /* Ein Kriterium (Facet) für ein Bauteil auswerten.
     Ergebnis: { found: gibt es das Geforderte überhaupt, ok: erfüllt es die Vorgabe, why: Begründung falls nicht } */
  check(f, el, opt, quiet) {
    const NO = IDS._NO;
    switch (f.kind) {
      case "entity": {
        const nameOk = this.match(f.name, el.cls, true);
        if (!nameOk) return quiet ? NO : { found: false, ok: false, why: "Klasse ist " + el.cls + ", verlangt ist " + this.describe(f.name) };
        if (f.predefinedType) {
          let pt = el.attrs.PredefinedType; if (pt === "USERDEFINED" && el.attrs.ObjectType) pt = el.attrs.ObjectType;
          if (!this.match(f.predefinedType, pt ?? null)) return { found: false, ok: false, why: "PredefinedType ist " + (pt ? "«" + pt + "»" : "nicht gesetzt") + ", verlangt ist " + this.describe(f.predefinedType) };
        }
        return { found: true, ok: true };
      }
      case "attribute": {
        const keys = f.name && f.name.simple !== undefined ? (f.name.simple in el.attrs ? [f.name.simple] : []) : Object.keys(el.attrs).filter(k => this.match(f.name, k));
        if (quiet) return keys.length && (!f.value || keys.some(k => this.match(f.value, el.attrs[k]))) ? IDS._YES : NO;
        const label = "Attribut " + (f.name && f.name.simple !== undefined ? f.name.simple : this.describe(f.name));
        if (!keys.length) return { found: false, ok: false, why: label + " fehlt oder ist leer" };
        if (!f.value) return { found: true, ok: true };
        for (const k of keys) if (this.match(f.value, el.attrs[k])) return { found: true, ok: true };
        return { found: true, ok: false, why: label + ": Wert «" + this.show(el.attrs[keys[0]]) + "» nicht erlaubt (verlangt: " + this.describe(f.value) + ")" };
      }
      case "property": {
        const all = MODEL.psets(el), sets = [];
        if (f.propertySet && f.propertySet.simple !== undefined) { const g = all.get(f.propertySet.simple); if (g) sets.push([f.propertySet.simple, g]); }
        else for (const [n, g] of all) if (this.match(f.propertySet, n)) sets.push([n, g]);
        if (quiet && !sets.length) return NO;
        const label = quiet ? "" : (f.propertySet && f.propertySet.simple !== undefined ? f.propertySet.simple : this.describe(f.propertySet)) + "." + (f.baseName && f.baseName.simple !== undefined ? f.baseName.simple : this.describe(f.baseName));
        const cands = [];
        for (const [, g] of sets) {
          if (f.baseName && f.baseName.simple !== undefined) { const p = g.get(f.baseName.simple); if (p) cands.push(p); }
          else for (const [n, p] of g) if (this.match(f.baseName, n)) cands.push(p);
        }
        const filled = cands.filter(p => p.v !== null && p.v !== undefined && p.v !== "");
        if (!filled.length) return quiet ? NO : { found: false, ok: false, why: "Merkmal " + label + (cands.length ? " ist leer" : " fehlt") };
        let why = "";
        for (const p of filled) {
          if (quiet) { /* Anwendbarkeit immer tolerant: der Haken «Datentyp genau» verschärft nur die Anforderungen */ if (this.typeOk(f.dataType, p.t, {}) && (!f.value || (p.list && p.list.length ? p.list : [p.v]).some(v => this.match(f.value, v)))) return IDS._YES; continue; }
          if (!this.typeOk(f.dataType, p.t, opt)) { why = why || "Merkmal " + label + ": Datentyp ist " + p.t + ", verlangt ist " + f.dataType; continue; }
          if (!f.value) return { found: true, ok: true };
          const vals = p.list && p.list.length ? p.list : [p.v];
          if (vals.some(v => this.match(f.value, v))) return { found: true, ok: true };
          why = "Merkmal " + label + ": Wert «" + this.show(p.v) + "» nicht erlaubt (verlangt: " + this.describe(f.value) + ")";
        }
        return { found: true, ok: false, why };
      }
      case "classification": {
        const list = MODEL.classifications(el).filter(c => this.match(f.system, c.system));
        if (!list.length) return { found: false, ok: false, why: "Klassifikation" + (f.system ? " im System " + this.describe(f.system) : "") + " fehlt" };
        if (!f.value || list.some(c => this.match(f.value, c.code) || this.match(f.value, c.name))) return { found: true, ok: true };
        return { found: true, ok: false, why: "Klassifikation «" + (list[0].code || list[0].name) + "» nicht erlaubt (verlangt: " + this.describe(f.value) + ")" };
      }
      case "material": {
        const list = MODEL.materials(el);
        if (!list.length) return { found: false, ok: false, why: "Material fehlt" };
        if (!f.value || list.some(m => this.match(f.value, m))) return { found: true, ok: true };
        return { found: true, ok: false, why: "Material «" + list.join(", ") + "» nicht erlaubt (verlangt: " + this.describe(f.value) + ")" };
      }
      case "partOf": {
        const list = MODEL.parents(el).filter(p => !f.relation || f.relation.split(/\s+/).includes(p.rel));
        const hit = list.some(p => this.match(f.entity, p.cls, true) && (!f.entityType || this.match(f.entityType, p.predefinedType)));
        return hit ? { found: true, ok: true } : { found: false, ok: false, why: "Bauteil ist nicht Teil von " + this.describe(f.entity) };
      }
      default: return { found: false, ok: false, why: "Kriterium «" + f.kind + "» wird nicht unterstützt" };
    }
  },
  /* Anforderung unter Berücksichtigung von required / optional / prohibited: null = erfüllt, sonst Begründung */
  require(f, el, opt) {
    const r = this.check(f, el, opt);
    if (f.cardinality === "prohibited") return r.found && r.ok ? "Nicht erlaubt, aber vorhanden: " + this.facetText(f) : null;
    if (f.cardinality === "optional") return !r.found ? null : (r.ok ? null : r.why);
    return r.ok ? null : r.why;
  },
  facetText(f) {
    const d = c => this.describe(c);
    switch (f.kind) {
      case "entity": return "Klasse " + d(f.name) + (f.predefinedType ? " mit Typ " + d(f.predefinedType) : "");
      case "attribute": return "Attribut " + d(f.name) + (f.value ? " = " + d(f.value) : " vorhanden");
      case "property": return "Merkmal " + d(f.propertySet) + "." + d(f.baseName) + (f.value ? " = " + d(f.value) : " vorhanden") + (f.dataType ? " [" + f.dataType + "]" : "");
      case "classification": return "Klassifikation " + (f.system ? d(f.system) + " " : "") + (f.value ? d(f.value) : "vorhanden");
      case "material": return "Material " + (f.value ? d(f.value) : "vorhanden");
      case "partOf": return "Teil von " + d(f.entity);
      default: return f.kind;
    }
  },

  /* Ganze Prüfung. opt: { strict, strictTypes, onProgress(done, total) }
     Ergebnis je Anforderung: status pass | fail | na, applicable, failEls (Bauteil-Index), failWhy (Index in reasons), reasons[] */
  async run(ids, elements, opt) {
    opt = opt || {};
    const results = [], t0 = performance.now(); let last = t0;
    const schema = String(MODEL.schema || "").toUpperCase();
    for (let si = 0; si < ids.specs.length; si++) {
      const sp = ids.specs[si], r = { spec: sp, status: "pass", applicable: 0, failEls: [], failWhy: [], reasons: [], note: "" };
      const versionOk = !sp.ifcVersion.length || !schema || sp.ifcVersion.some(v => schema.startsWith(v.toUpperCase()) || v.toUpperCase().startsWith(schema));
      if (!versionOk) { r.status = "na"; r.note = "gilt nicht für " + schema; results.push(r); continue; }
      const prohibited = sp.maxOccurs === 0, reasonIdx = new Map();
      const addFail = (el, why) => { let i = reasonIdx.get(why); if (i === undefined) { i = r.reasons.length; r.reasons.push(why); reasonIdx.set(why, i); } r.failEls.push(el.i); r.failWhy.push(i); };
      for (const el of elements) {
        let app = true;
        for (const f of sp.applicability) if (!this.check(f, el, opt, true).ok) { app = false; break; }
        if (!app) continue;
        r.applicable++;
        if (prohibited) { addFail(el, "Bauteil dieser Art ist nicht erlaubt"); continue; }
        const whys = [];
        for (const f of sp.requirements) { const w = this.require(f, el, opt); if (w) whys.push(w); }
        if (whys.length) addFail(el, whys.join(" · "));
      }
      if (r.failEls.length) r.status = "fail";
      else if (r.applicable === 0) {
        if (sp.minOccurs > 0 && opt.strict) { r.status = "fail"; r.note = "Kein passendes Bauteil im Modell, obwohl mindestens eines verlangt ist"; }
        else { r.status = "na"; r.note = "kein passendes Bauteil im Modell"; }
      }
      results.push(r);
      const now = performance.now();
      if (now - last > 80) { last = now; if (opt.onProgress) opt.onProgress(si + 1, ids.specs.length); await new Promise(res => setTimeout(res, 0)); }
    }
    const failedEls = new Set(); for (const r of results) for (const i of r.failEls) failedEls.add(i);
    return {
      results, ms: Math.round(performance.now() - t0), elements: elements.length, failedElements: failedEls.size, failedSet: failedEls,
      pass: results.filter(r => r.status === "pass").length, fail: results.filter(r => r.status === "fail").length, na: results.filter(r => r.status === "na").length
    };
  }
};
