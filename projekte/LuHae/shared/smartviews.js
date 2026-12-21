/* BIMcollab SmartViews (.bcsv) lesen – in der Oberfläche «Farbansichten» genannt und auf ein gelesenes IFC-Modell (MODEL) anwenden */
"use strict";
const SV = {
  PALETTE: ["#1F77B4", "#FF7F0E", "#2CA02C", "#D62728", "#9467BD", "#8C564B", "#E377C2", "#17BECF", "#BCBD22", "#393B79", "#AD494A", "#637939", "#7B4173", "#E6550D", "#3182BD", "#31A354", "#756BB1", "#DE9ED6", "#843C39", "#5254A3"],
  TRANSPARENT_ALPHA: 70,

  /* Die Datei hat zwei Wurzelelemente; darum wird sie für den XML-Leser in ein gemeinsames Element gepackt. */
  parse(text) {
    const body = String(text).replace(/^﻿/, "").replace(/<\?xml[^?]*\?>/g, "");
    const doc = new DOMParser().parseFromString("<root>" + body + "</root>", "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("Die Farbansicht-Datei ist kein gültiges XML.");
    const kids = (n, tag) => [...n.children].filter(c => c.tagName.toUpperCase() === tag);
    const txt = (n, tag) => { const c = n && kids(n, tag)[0]; return c ? c.textContent.trim() : ""; };
    const sets = [];
    for (const s of doc.querySelectorAll("SMARTVIEWSET")) {
      const set = { title: txt(s, "TITLE") || "Farbansichten", description: txt(s, "DESCRIPTION"), views: [] };
      for (const v of s.querySelectorAll("SMARTVIEW")) {
        const view = { title: txt(v, "TITLE") || "(ohne Titel)", description: txt(v, "DESCRIPTION"), rules: [] };
        for (const r of v.querySelectorAll("RULE")) {
          const p = kids(r, "PROPERTY")[0], c = kids(r, "CONDITION")[0], a = kids(r, "ACTION")[0];
          const num = t => { const x = parseFloat(txt(a, t)); return isFinite(x) ? x : null; };
          view.rules.push({
            ifcType: txt(r, "IFCTYPE") || "Any",
            prop: { name: txt(p, "NAME"), pset: txt(p, "PROPERTYSETNAME"), type: txt(p, "TYPE"), valueType: txt(p, "VALUETYPE") },
            cond: { type: txt(c, "TYPE"), value: txt(c, "VALUE") },
            action: { type: txt(a, "TYPE"), r: num("R"), g: num("G"), b: num("B"), a: num("A") }
          });
        }
        set.views.push(view);
      }
      sets.push(set);
    }
    if (!sets.length || !sets.some(s => s.views.length)) throw new Error("In der Datei wurden keine Farbansichten gefunden.");
    return sets;
  },

  /* Wert(e) eines Bauteils für eine Regel: Liste von Werten (leer = nicht vorhanden) */
  values(el, prop) {
    const type = prop.type.toLowerCase(), name = prop.name, n = name.toLowerCase(), one = v => (v === null || v === undefined || v === "" ? [] : [v]);
    if (type === "summary" || type === "general" || type === "") {
      if (n === "guid" || n === "globalid") return one(el.guid);
      if (n === "type" || n === "ifctype" || n === "ifc type" || n === "entity" || n === "ifc entity") return one(el.cls);
      if (n === "material") return MODEL.materials(el);
      const key = Object.keys(el.attrs).find(k => k.toLowerCase() === n.replace(/\s+/g, ""));
      if (key) return one(el.attrs[key]);
      if (type === "summary") return [];
    }
    if (type === "material") return MODEL.materials(el);
    if (type === "classification") return MODEL.classifications(el).filter(c => !prop.pset || c.system === prop.pset || !c.system).map(c => c.code || c.name).filter(Boolean);
    const p = MODEL.prop(el, prop.pset, name);
    if (p) return p.list ? p.list.filter(v => v !== null && v !== "") : one(p.v);
    if (!prop.pset || prop.pset.toLowerCase() === "any") {
      for (const g of MODEL.psets(el).values()) { const q = g.get(name); if (q) return q.list ? q.list : one(q.v); }
    }
    return [];
  },

  /* Bedingung auswerten. Gibt null zurück, wenn die Bedingung unbekannt ist. */
  test(cond, vals) {
    const raw = cond.type.toLowerCase(), t = raw.replace(/^(string|numeric|number|integer|double|bool|boolean|value|date|text)/, ""), want = cond.value;
    const s = v => (typeof v === "boolean" ? (v ? "true" : "false") : String(v)).trim().toLowerCase(), w = String(want).trim().toLowerCase();
    const numW = parseFloat(String(want).replace(",", ".")), nums = vals.map(v => (typeof v === "number" ? v : parseFloat(String(v).replace(",", ".")))).filter(isFinite);
    const any = f => vals.some(f), numAny = f => isFinite(numW) && nums.some(f);
    const eq = v => (typeof v === "number" && isFinite(numW) ? Math.abs(v - numW) <= 1e-6 * Math.max(1, Math.abs(numW)) : s(v) === w);
    switch (t) {
      case "isdefined": case "defined": case "exists": return vals.length > 0;
      case "isnotdefined": case "notdefined": case "isundefined": case "undefined": case "doesnotexist": return vals.length === 0;
      case "is": case "equals": case "equal": case "isequal": case "isequalto": return any(eq);
      case "isnot": case "notequals": case "notequal": case "isnotequal": case "isnotequalto": case "doesnotequal": return vals.length > 0 && !any(eq);
      case "contains": return any(v => s(v).includes(w));
      case "doesnotcontain": case "notcontains": case "containsnot": return vals.length > 0 && !any(v => s(v).includes(w));
      case "startswith": case "beginswith": return any(v => s(v).startsWith(w));
      case "doesnotstartwith": case "notstartswith": return vals.length > 0 && !any(v => s(v).startsWith(w));
      case "endswith": return any(v => s(v).endsWith(w));
      case "doesnotendwith": case "notendswith": return vals.length > 0 && !any(v => s(v).endsWith(w));
      case "less": case "lessthan": case "islessthan": case "smaller": case "smallerthan": return numAny(v => v < numW);
      case "lessorequal": case "lessthanorequal": case "islessthanorequalto": case "smallerorequal": return numAny(v => v <= numW);
      case "greater": case "greaterthan": case "isgreaterthan": case "larger": case "largerthan": return numAny(v => v > numW);
      case "greaterorequal": case "greaterthanorequal": case "isgreaterthanorequalto": case "largerorequal": return numAny(v => v >= numW);
      case "true": case "istrue": return any(v => s(v) === "true" || s(v) === "1" || s(v) === "yes" || s(v) === "ja");
      case "false": case "isfalse": return any(v => s(v) === "false" || s(v) === "0" || s(v) === "no" || s(v) === "nein");
      default: return null;
    }
  },
  typeMatch(el, ifcType) {
    const t = String(ifcType || "Any").toUpperCase();
    return t === "ANY" || t === "" || el.cls === t || el.cls === t + "STANDARDCASE" || el.cls === t + "ELEMENTEDCASE";
  },
  hex(c) { const h = n => Math.max(0, Math.min(255, Math.round(n ?? 0))).toString(16).padStart(2, "0"); return "#" + h(c.r) + h(c.g) + h(c.b); },
  rgb(hex, a) { return { r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16), a: a ?? 255 }; },

  /* Farbansicht auswerten.
     Ergebnis: shown (Set der Bauteile), groups [{label, color{r,g,b,a}, els[], kind}], unsupported [Texte] */
  evaluate(view, elements) {
    const shown = new Set(), color = new Map(), label = new Map(), transparent = new Set(), unsupported = new Set(), missing = new Set();
    const hasAdd = view.rules.some(r => /^add$/i.test(r.action.type));
    if (!hasAdd) for (const el of elements) shown.add(el);
    let autoIdx = 0; const autoColor = new Map();
    for (const rule of view.rules) {
      const act = rule.action.type.toLowerCase(), pool = act === "add" ? elements : [...shown];
      const hits = [];
      for (const el of pool) {
        if (!this.typeMatch(el, rule.ifcType)) continue;
        const vals = this.values(el, rule.prop), ok = this.test(rule.cond, vals);
        if (ok === null) { unsupported.add("Bedingung «" + rule.cond.type + "»"); break; }
        if (ok) hits.push([el, vals]);
      }
      if (act === "add") for (const [el] of hits) shown.add(el);
      else if (act === "remove") for (const [el] of hits) { shown.delete(el); color.delete(el); label.delete(el); transparent.delete(el); missing.delete(el); }
      else if (act === "setcolored") {
        const c = { r: rule.action.r ?? 128, g: rule.action.g ?? 128, b: rule.action.b ?? 128, a: rule.action.a ?? 255 };
        const cond = rule.cond.type.toLowerCase(), miss = /notdefined|undefined|doesnotexist/.test(cond);
        const text = miss ? "kein Wert" : (rule.cond.value || (/defined|exists/.test(cond) ? "Wert vorhanden" : rule.cond.type));
        for (const [el] of hits) { color.set(el, c); label.set(el, text); miss ? missing.add(el) : missing.delete(el); }
      } else if (act === "setautocolored") {
        for (const [el, vals] of hits) {
          const key = vals.length ? vals.map(v => (typeof v === "boolean" ? (v ? "Ja" : "Nein") : String(v))).join(", ") : "(kein Wert)";
          if (!autoColor.has(key)) autoColor.set(key, this.rgb(this.PALETTE[autoIdx % this.PALETTE.length], 255)), autoIdx++;
          color.set(el, autoColor.get(key)); label.set(el, key); missing.delete(el);
        }
      } else if (act === "settransparent") for (const [el] of hits) transparent.add(el);
      else if (act === "setopaque" || act === "setnottransparent") for (const [el] of hits) transparent.delete(el);
      else unsupported.add("Aktion «" + rule.action.type + "»");
    }
    /* Bei vielen verschiedenen Werten die Farben gleichmässig über den Farbkreis verteilen */
    if (autoColor.size > this.PALETTE.length) {
      let i = 0; const n = autoColor.size;
      for (const c of autoColor.values()) { Object.assign(c, this.hsl((i * 360 / n + (i % 2) * 180) % 360, 65, i % 3 === 0 ? 45 : i % 3 === 1 ? 58 : 36)); i++; }
    }
    const groups = new Map();
    for (const el of shown) {
      const c = color.get(el), tr = transparent.has(el), l = label.get(el) || (tr ? "transparent" : "ohne Farbregel"), ms = missing.has(el);
      const key = l + "|" + (c ? this.hex(c) : "") + "|" + tr + "|" + ms;
      let g = groups.get(key);
      if (!g) groups.set(key, g = { label: l, color: c ? { r: c.r, g: c.g, b: c.b, a: tr ? this.TRANSPARENT_ALPHA : c.a } : (tr ? { r: 200, g: 200, b: 200, a: this.TRANSPARENT_ALPHA } : null), els: [], missing: ms });
      g.els.push(el);
    }
    const list = [...groups.values()].sort((a, b) => (a.missing - b.missing) || a.label.localeCompare(b.label, "de", { numeric: true }));
    return { shown, groups: list, unsupported: [...unsupported], missing: list.filter(g => g.missing).reduce((n, g) => n + g.els.length, 0) };
  },
  hsl(h, s, l) {
    s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return { r: f(0), g: f(8), b: f(4), a: 255 };
  }
};
