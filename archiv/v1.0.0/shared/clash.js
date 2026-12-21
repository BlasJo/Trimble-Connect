/* Kollisionsprüfung: Modelle gegeneinander prüfen. Rechenkern aus dem IfcEditor (V2.62.870) übernommen.
   Braucht: shared/clash.worker.js (CLASHKERN, vorher laden), shared/clashrules.js (CLASHRULES),
   für IFC-Dateien vendor/web-ifc-api-iife.js, für den Excel-Bericht vendor/xlsx.full.min.js.
   Kein Zugriff auf die Seite (DOM).

   Ablauf je Regel wie im IfcEditor:
   1. Gruppe 1 und Gruppe 2 aus den Bedingungen bilden (Öffnungen und Bauteile ohne Geometrie fallen weg)
   2. Vorauswahl über Hüllquader (Sweep-and-Prune auf der günstigsten Achse), Toleranzen schon hier
   3. Feinprüfung je Paar: Duplikat? → Dreiecke schneiden sich (Suchbaum + Trennachsen)? → sonst: liegt eines im anderen?
      → bei Mindestvolumen: Überschneidungsvolumen eingrenzen
   Die Feinprüfung läuft in bis zu 4 Web Workern; ohne Worker rechnet die Seite selbst (gleiches Ergebnis).

   Ein Modell:  { id, name, fach?, kennung?, ursprung?: [x,y,z], yOben?: true, einheitBekannt?, elemente: [Bauteil] }
   Ein Bauteil: { guid, klasse, name, beschreibung?, objekttyp?, tag?, vordefinierterTyp?, expressId?, oeffnung?,
                  props: { "Pset": { "Merkmal": Wert | { v: Wert, t: "IFCLABEL" } } }   (oder sets, siehe ausIfc)
                  geom: { positions: Float32Array, indices: Uint32Array } | () => geom | Promise<geom>,
                  bbox?: { min:[x,y,z], max:[x,y,z] }   (nur nötig, wenn geom erst später geladen wird) }
   Masse in Metern. Alle Modelle müssen im gleichen Raum liegen (gleicher «ursprung»; sonst wird umgerechnet). */
"use strict";
const CLASH = {
  MAX_CANDIDATES: 500000,   // Obergrenze Kandidatenpaare je Regel (wie IfcEditor)
  EPS: 1e-7,
  PARALLEL: true,           // Worker benutzen, wenn möglich
  PARALLEL_AB: 48,          // erst ab so vielen Kandidatenpaaren lohnen sich Worker
  /* Adresse der Worker-Datei: liegt neben dieser Datei */
  workerUrl: (() => { try { const s = document.currentScript && document.currentScript.src; return s ? new URL("clash.worker.js", s).href : "shared/clash.worker.js"; } catch (e) { return "shared/clash.worker.js"; } })(),
  api: null, laeuft: false,

  _norm(s) { return String(s == null ? "" : s).trim(); },
  _abbruchFehler() { const e = new Error("Die Kollisionsprüfung wurde abgebrochen."); e.name = "AbortError"; return e; },
  _luft() { return new Promise(r => { if (typeof MessageChannel === "function") { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); } else setTimeout(r, 0); }); },

  /* ═════════ IFC lesen: Bauteile, Merkmale und Geometrie ═════════ */
  async init() {
    if (this.api) return this.api;
    if (typeof MODEL !== "undefined" && MODEL.api) return (this.api = MODEL.api);
    const a = new WebIFC.IfcAPI();
    a.SetWasmPath(new URL("../vendor/", this.workerUrl).href, true);
    await a.Init();
    return (this.api = a);
  },
  _raw(x) { if (x === null || x === undefined) return null; if (typeof x === "object" && "value" in x) return x.value; return x; },
  _rawType(x) { if (x && typeof x === "object") { const n = typeof x.name === "string" && x.name ? x.name : typeof x.label === "string" ? x.label : ""; if (n) return n.toUpperCase(); } return null; },
  _fmt(v) { if (v === null || v === undefined) return "—"; if (typeof v === "boolean") return v ? "TRUE" : "FALSE"; if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(+v.toFixed(6)); return String(v); },
  /* Eine Merkmalsgruppe lesen, Werte in derselben Form wie im IfcEditor: { name, props: Map(Merkmal → { value, dataType }) } */
  _liesSet(a, mid, id) {
    let l; try { l = a.GetLine(mid, id); } catch (e) { return null; }
    if (!l) return null;
    const out = { name: this._raw(l.Name) || "(unbenannt)", props: new Map() }, R = x => this._raw(x), T = x => this._rawType(x);
    const push = (nm, value, dataType) => { if (nm != null) out.props.set(String(nm), { value, dataType }); };
    const klasse = p => String(a.GetNameFromTypeCode(p.type) || "").toUpperCase();
    for (const h of l.HasProperties || []) {
      let p; try { p = a.GetLine(mid, h.value); } catch (e) { continue; } if (!p) continue;
      const pn = R(p.Name), k = klasse(p);
      if (k === "IFCPROPERTYSINGLEVALUE") push(pn, R(p.NominalValue), T(p.NominalValue));
      else if (k === "IFCPROPERTYENUMERATEDVALUE") { const vs = p.EnumerationValues || [], vv = vs.map(R); push(pn, vv.length === 1 ? vv[0] : vv.map(this._fmt).join(", "), vs.length ? T(vs[0]) : null); }
      else if (k === "IFCPROPERTYLISTVALUE") { const vs = p.ListValues || [], vv = vs.map(R); push(pn, vv.map(this._fmt).join(", "), vs.length ? T(vs[0]) : null); }
      else if (k === "IFCPROPERTYBOUNDEDVALUE") {
        const lo = R(p.LowerBoundValue), hi = R(p.UpperBoundValue), sp = R(p.SetPointValue);
        push(pn, (lo !== null && lo !== undefined) || (hi !== null && hi !== undefined) ? "[" + this._fmt(lo) + " .. " + this._fmt(hi) + "]" : this._fmt(sp), T(p.UpperBoundValue) || T(p.LowerBoundValue) || T(p.SetPointValue));
      }
      else if (k === "IFCPROPERTYREFERENCEVALUE") push(pn, "(Referenz)", null);
      else if (k === "IFCCOMPLEXPROPERTY") push(pn, "(komplex)", null);
      else push(pn, R(p.NominalValue), T(p.NominalValue));
    }
    for (const h of l.Quantities || []) {
      let q; try { q = a.GetLine(mid, h.value); } catch (e) { continue; } if (!q) continue;
      const cell = q.LengthValue ?? q.AreaValue ?? q.VolumeValue ?? q.CountValue ?? q.WeightValue ?? q.TimeValue ?? q.PerimeterValue ?? q.NumberValue ?? null;
      push(this._raw(q.Name), this._raw(cell), this._rawType(cell));
    }
    return out;
  },

  /* IFC-Datei (ArrayBuffer oder Uint8Array) lesen → Modell für CLASH.run.
     o: { id, name, fach, kennung, ursprung, onProgress(anteil 0..1, text), signal, ohneGeometrie }
     Geometrie: Dreiecksnetz je Bauteil in Metern, Y nach oben (wie web-ifc), verschoben um «ursprung».
     «ursprung» hält die Zahlen klein (Landeskoordinaten haben in 32-Bit-Zahlen sonst nur Dezimeter-Genauigkeit).
     Für das erste Modell wird er selbst bestimmt; für alle weiteren Modelle den Ursprung des ersten mitgeben:
       const a = await CLASH.ausIfc(bufA, { id: "A" });  const b = await CLASH.ausIfc(bufB, { id: "B", ursprung: a.ursprung });
     Merkmale: am Bauteil als «sets» (Typ-Merkmale zuerst, Merkmale am Bauteil gehen vor). */
  async ausIfc(bytes, o = {}) {
    const a = await this.init(), W = WebIFC;
    const fort = async (p, t) => { if (o.signal && o.signal.aborted) throw this._abbruchFehler(); if (o.onProgress) o.onProgress(p, t); await this._luft(); };
    const ids = (mid, type, sub) => { const v = a.GetLineIDsWithType(mid, type, !!sub), out = []; for (let i = 0, n = v.size(); i < n; i++) out.push(v.get(i)); return out; };
    const refs = x => (Array.isArray(x) ? x : x ? [x] : []).map(h => h && h.value).filter(v => typeof v === "number");
    await fort(0, "IFC wird geöffnet…");
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    /* gleiche Einstellungen wie der IfcEditor, damit die Dreiecke dieselben sind */
    const mid = a.OpenModel(u8, { COORDINATE_TO_ORIGIN: false, CIRCLE_SEGMENTS: 16 });
    const modell = { id: o.id !== undefined ? o.id : (o.name || "Modell"), name: o.name || String(o.id || "Modell"), fach: o.fach || "", kennung: o.kennung, yOben: true,
      ursprung: o.ursprung ? Array.from(o.ursprung) : null, einheitBekannt: false, schema: "", elemente: [] };
    try {
      modell.schema = a.GetModelSchema(mid) || "";
      /* Längeneinheit: ohne sie wären mm- und Liter-Toleranzen nicht belastbar (der IfcEditor sperrt dann die Prüfung) */
      try {
        const pid = ids(mid, W.IFCPROJECT, false)[0], pr = pid && a.GetLine(mid, pid), ua = pr && pr.UnitsInContext && a.GetLine(mid, pr.UnitsInContext.value);
        for (const h of (ua && ua.Units) || []) { const u = a.GetLine(mid, h.value); if (u && String(this._raw(u.UnitType) || "").toUpperCase() === "LENGTHUNIT") modell.einheitBekannt = true; }
      } catch (e) { /* bleibt unbekannt */ }

      await fort(0.02, "Bauteile werden gelesen…");
      const pids = ids(mid, W.IFCPRODUCT, true), byId = new Map();
      const offen = new Set(W.IFCFEATUREELEMENTSUBTRACTION !== undefined ? ids(mid, W.IFCFEATUREELEMENTSUBTRACTION, true) : []);
      for (let i = 0; i < pids.length; i++) {
        let l; try { l = a.GetLine(mid, pids[i]); } catch (e) { continue; } if (!l) continue;
        const R = x => this._raw(x);
        const el = { guid: R(l.GlobalId) || "", klasse: a.GetNameFromTypeCode(l.type) || "", name: R(l.Name) || "", beschreibung: R(l.Description), objekttyp: R(l.ObjectType), tag: R(l.Tag),
          vordefinierterTyp: R(l.PredefinedType), expressId: pids[i], oeffnung: offen.has(pids[i]), hatDarstellung: !!l.Representation, sets: [], geom: null };
        modell.elemente.push(el); byId.set(pids[i], el);
        if (i % 2000 === 1999) await fort(0.02 + 0.18 * i / pids.length, "Bauteile werden gelesen… " + (i + 1) + " / " + pids.length);
      }

      await fort(0.2, "Merkmale werden gelesen…");
      const defs = new Map(), def = id => { if (!defs.has(id)) defs.set(id, this._liesSet(a, mid, id)); return defs.get(id); };
      const eigene = new Map(), typVon = new Map();
      const rels = ids(mid, W.IFCRELDEFINESBYPROPERTIES, false);
      for (let i = 0; i < rels.length; i++) {
        let r; try { r = a.GetLine(mid, rels[i]); } catch (e) { continue; }
        const d = r && r.RelatingPropertyDefinition && r.RelatingPropertyDefinition.value; if (!d) continue;
        for (const oid of refs(r.RelatedObjects)) if (byId.has(oid)) { const l = eigene.get(oid); l ? l.push(d) : eigene.set(oid, [d]); }
        if (i % 4000 === 3999) await fort(0.2 + 0.1 * i / rels.length, "Merkmale werden gelesen…");
      }
      for (const id of ids(mid, W.IFCRELDEFINESBYTYPE, false)) {
        let r; try { r = a.GetLine(mid, id); } catch (e) { continue; }
        const t = r && r.RelatingType && r.RelatingType.value; if (!t) continue;
        for (const oid of refs(r.RelatedObjects)) if (byId.has(oid)) typVon.set(oid, t);
      }
      const typSets = new Map();
      let n = 0;
      for (const [id, el] of byId) {
        const liste = [];
        const t = typVon.get(id);
        if (t !== undefined) {
          if (!typSets.has(t)) { let tl = null; try { tl = a.GetLine(mid, t); } catch (e) { /* ohne Typ */ } typSets.set(t, tl ? refs(tl.HasPropertySets) : []); }
          for (const d of typSets.get(t)) liste.push(d);
        }
        for (const d of eigene.get(id) || []) liste.push(d);
        for (const d of liste) { const s = def(d); if (s) el.sets.push(s); }
        if (++n % 2000 === 0) await fort(0.3 + 0.2 * n / byId.size, "Merkmale werden gelesen… " + n + " / " + byId.size);
      }

      if (!o.ohneGeometrie) {
        await fort(0.5, "Geometrie wird berechnet…");
        const teile = new Map();   // expressId → { p: [Float32Array], i: [Uint32Array], nv }
        const verarbeite = flat => {
          const geos = flat.geometries;
          for (let gi = 0, gn = geos.size(); gi < gn; gi++) {
            try {
              const pg = geos.get(gi), m = pg.flatTransformation;
              if (!modell.ursprung) modell.ursprung = [m[12], m[13], m[14]];
              const g = a.GetGeometry(mid, pg.geometryExpressID);
              const verts = a.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
              const inds = a.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
              const nv = verts.length / 6;
              if (!nv || !inds.length) { if (g.delete) g.delete(); continue; }
              let t = teile.get(flat.expressID); if (!t) teile.set(flat.expressID, t = { p: [], i: [], nv: 0, ni: 0 });
              const ox = modell.ursprung[0], oy = modell.ursprung[1], oz = modell.ursprung[2];
              const pos = new Float32Array(nv * 3);
              /* dieselbe Rechnung wie im IfcEditor (Matrix anwenden, Ursprung abziehen, als 32-Bit-Zahl ablegen) */
              for (let k = 0, vp = 0; k < nv; k++, vp += 3) {
                const q = k * 6, x = verts[q], y = verts[q + 1], z = verts[q + 2];
                const w = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
                pos[vp] = (m[0] * x + m[4] * y + m[8] * z + m[12]) * w - ox;
                pos[vp + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) * w - oy;
                pos[vp + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) * w - oz;
              }
              const idx = new Uint32Array(inds.length - inds.length % 3);
              for (let k = 0; k < idx.length; k++) idx[k] = inds[k] + t.nv;
              t.p.push(pos); t.i.push(idx); t.nv += nv; t.ni += idx.length;
              if (g.delete) g.delete();
            } catch (e) { /* eine einzelne fehlerhafte Geometrie überspringen */ }
          }
        };
        const mitGeo = pids.filter(id => byId.has(id) && byId.get(id).hatDarstellung), PAKET = 400;
        for (let i = 0; i < mitGeo.length; i += PAKET) {
          const teil = mitGeo.slice(i, i + PAKET);
          try { a.StreamMeshes(mid, teil, verarbeite); }
          catch (e) { for (const id of teil) { try { a.StreamMeshes(mid, [id], verarbeite); } catch (e2) { /* dieses Bauteil hat keine brauchbare Geometrie */ } } }
          await fort(0.5 + 0.48 * Math.min(1, (i + PAKET) / mitGeo.length), "Geometrie wird berechnet… " + Math.min(mitGeo.length, i + PAKET) + " / " + mitGeo.length);
        }
        for (const [id, t] of teile) {
          const el = byId.get(id); if (!el) continue;
          let positions, indices;
          if (t.p.length === 1) { positions = t.p[0]; indices = t.i[0]; }
          else { positions = new Float32Array(t.nv * 3); indices = new Uint32Array(t.ni); let po = 0, io = 0; for (const p of t.p) { positions.set(p, po); po += p.length; } for (const x of t.i) { indices.set(x, io); io += x.length; } }
          el.geom = { positions, indices };
        }
      }
      if (!modell.ursprung) modell.ursprung = [0, 0, 0];
      for (const el of modell.elemente) delete el.hatDarstellung;
    } finally { try { a.CloseModel(mid); } catch (e) { /* egal */ } }
    if (o.onProgress) o.onProgress(1, "Modell gelesen");
    return modell;
  },

  /* ═════════ Gruppen bilden (Bedingungen auswerten) ═════════ */
  _attr(el, field) {
    const k = String(field || "").toUpperCase();
    return k === "IFCCLASS" ? el.klasse : k === "GLOBALID" ? el.guid : k === "PREDEFINEDTYPE" ? el.vordefinierterTyp : k === "OBJECTTYPE" ? el.objekttyp : k === "NAME" ? el.name : k === "DESCRIPTION" ? el.beschreibung : k === "TAG" ? el.tag : undefined;
  },
  /* Merkmalsgruppe eines Bauteils: Map(Merkmal → { value, dataType }) oder null. Spätere Angaben (am Bauteil) gehen vor. */
  _psetOf(el, name) {
    let c = el._ps; if (!c) Object.defineProperty(el, "_ps", { value: c = new Map(), enumerable: false, writable: true });
    if (c.has(name)) return c.get(name);
    let out = null;
    const eintrag = x => (x && typeof x === "object" && !Array.isArray(x) && ("v" in x || "value" in x)) ? { value: "v" in x ? x.v : x.value, dataType: x.t || x.dataType || null } : { value: x, dataType: null };
    if (Array.isArray(el.sets)) {
      for (const s of el.sets) {
        if (!s || s.name !== name) continue;
        if (!out) out = new Map();
        if (s.props instanceof Map) for (const [k, v] of s.props) out.set(k, v);
        else for (const k of Object.keys(s.props || {})) out.set(k, eintrag(s.props[k]));
      }
    }
    const P = el.props;
    if (P && typeof P === "object") {
      const g = P instanceof Map ? P.get(name) : P[name];
      if (g && typeof g === "object") {
        if (!out) out = new Map();
        if (g instanceof Map) for (const [k, v] of g) out.set(k, eintrag(v)); else for (const k of Object.keys(g)) out.set(k, eintrag(g[k]));
      }
    }
    c.set(name, out);
    return out;
  },
  /* Datentyp eines Merkmals in einem Modell: "text" | "number" | "boolean". Bei gemischten Typen gilt Text (wie IfcEditor). */
  _kindOf(model, pset, prop) {
    let c = model._kinds; if (!c) Object.defineProperty(model, "_kinds", { value: c = new Map(), enumerable: false, writable: true });
    const key = pset + "\u0000" + prop;
    if (c.has(key)) return c.get(key);
    let art = null; const V = CLASHRULES.vergleich, gesehen = new Set();
    const nimm = p => { if (!p) return false; const k = V.kind(p.dataType, p.value); if (art && art !== k) { art = "text"; return true; } art = k; return false; };
    suche: for (const el of model.elemente) {
      if (Array.isArray(el.sets) && !el.props) {
        /* Merkmalsgruppen aus ausIfc werden von vielen Bauteilen geteilt: jede nur einmal ansehen */
        for (const s of el.sets) { if (!s || s.name !== pset || gesehen.has(s)) continue; gesehen.add(s); if (nimm(s.props instanceof Map ? s.props.get(prop) : null)) break suche; }
      } else { const ps = this._psetOf(el, pset); if (nimm(ps && ps.get(prop))) break; }
    }
    if (!art) art = "text";
    c.set(key, art);
    return art;
  },
  _cond(model, el, c) {
    let v, present, kind = "text";
    if (c.source === "attribut") { v = this._attr(el, c.field); present = v !== undefined && v !== null && String(v) !== ""; }
    else { const ps = this._psetOf(el, c.pset), pp = ps && ps.get(c.field); present = !!pp; v = pp ? pp.value : undefined; kind = this._kindOf(model, c.pset, c.field); }
    return CLASHRULES.vergleich.match(v, present, c.op, c.value, kind);
  },
  _chain(model, el, list) {
    if (!list.length) return false; let v = this._cond(model, el, list[0]);
    for (let i = 1; i < list.length; i++) v = list[i].logic === "ODER" ? (v || this._cond(model, el, list[i])) : (v && this._cond(model, el, list[i]));
    return v;
  },
  /* Gehört ein Bauteil zur Gruppe? (für Vorschau und Tests) */
  passt(model, el, gruppe) { return this._chain(model, el, gruppe.include) && !(gruppe.exclude.length && this._chain(model, el, gruppe.exclude)); },
  _modellPasst(model, liste) { return !liste || !liste.length || liste.some(x => x === model.id || String(x) === String(model.id) || (model.fach && x === model.fach) || x === model.name); },

  /* ═════════ Geometrie eines Bauteils ═════════ */
  async _geom(ref, ctx) {
    if (ref.geo !== undefined) return ref.geo;
    let g = ref.el.geom;
    if (typeof g === "function") g = g.call(ref.el, ref.el, ref.model);
    if (g && typeof g.then === "function") g = await g;
    if (!g || !g.positions || !g.indices || g.indices.length < 3 || g.positions.length < 9) return (ref.geo = null);
    let pos = g.positions;
    const d = ctx.verschiebung.get(ref.model);
    if (d) { const p2 = new Float32Array(pos.length); for (let i = 0; i < pos.length; i += 3) { p2[i] = pos[i] + d[0]; p2[i + 1] = pos[i + 1] + d[1]; p2[i + 2] = pos[i + 2] + d[2]; } pos = p2; }
    return (ref.geo = { positions: pos, indices: g.indices });
  },
  /* Hüllquader: aus el.bbox (falls mitgegeben), sonst aus allen Eckpunkten */
  async _bb(ref, ctx) {
    if (ref.bb !== undefined) return ref.bb;
    const b = ref.el.bbox, d = ctx.verschiebung.get(ref.model);
    if (b && b.min && b.max && typeof ref.el.geom === "function") {
      const f = Math.fround; ref.bb = d ? { min: [f(b.min[0] + d[0]), f(b.min[1] + d[1]), f(b.min[2] + d[2])], max: [f(b.max[0] + d[0]), f(b.max[1] + d[1]), f(b.max[2] + d[2])] } : { min: Array.from(b.min), max: Array.from(b.max) };
      return ref.bb;
    }
    const g = await this._geom(ref, ctx); if (!g) return (ref.bb = null);
    const p = g.positions, mn = [1e30, 1e30, 1e30], mx = [-1e30, -1e30, -1e30];
    for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) { const v = p[i + a]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
    return (ref.bb = { min: mn, max: mx });
  },
  /* Dreiecksdaten für den Rechenkern: { n, tris (9 Zahlen je Dreieck), tb (Hüllquader je Dreieck), tc (Schwerpunkt je Dreieck) } */
  async _daten(ref, ctx) {
    if (ref.daten) return ref.daten;
    const g = await this._geom(ref, ctx); if (!g) throw new Error("Geometrie fehlt: " + ref.key);
    const pos = g.positions, idx = g.indices, n = Math.floor(idx.length / 3);
    const tris = new Float32Array(n * 9), tb = new Float32Array(n * 6), tc = new Float32Array(n * 3);
    for (let t = 0, k = 0; t < n; t++, k += 3) {
      const ia = idx[k] * 3, ib = idx[k + 1] * 3, ic = idx[k + 2] * 3;
      const ax = pos[ia], ay = pos[ia + 1], az = pos[ia + 2], bx = pos[ib], by = pos[ib + 1], bz = pos[ib + 2], cx = pos[ic], cy = pos[ic + 1], cz = pos[ic + 2];
      const q = t * 9; tris[q] = ax; tris[q + 1] = ay; tris[q + 2] = az; tris[q + 3] = bx; tris[q + 4] = by; tris[q + 5] = bz; tris[q + 6] = cx; tris[q + 7] = cy; tris[q + 8] = cz;
      const o = t * 6; tb[o] = Math.min(ax, bx, cx); tb[o + 1] = Math.min(ay, by, cy); tb[o + 2] = Math.min(az, bz, cz); tb[o + 3] = Math.max(ax, bx, cx); tb[o + 4] = Math.max(ay, by, cy); tb[o + 5] = Math.max(az, bz, cz);
      const c3 = t * 3; tc[c3] = (ax + bx + cx) / 3; tc[c3 + 1] = (ay + by + cy) / 3; tc[c3 + 2] = (az + bz + cz) / 3;
    }
    return (ref.daten = { n, tris, tb, tc });
  },

  async _collect(rule, gno, ctx) {
    const out = []; let noGeo = 0, subtractive = 0; const G = rule.groups[gno];
    for (const M of ctx.modelle) {
      if (!this._modellPasst(M.model, rule.modelle && rule.modelle[gno])) continue;
      for (const ref of M.refs) {
        const el = ref.el;
        if (!this._chain(M.model, el, G.include) || (G.exclude.length && this._chain(M.model, el, G.exclude))) continue;
        /* Öffnungen sind Abzugskörper und keine Bauteile, die kollidieren können – ausser die Regel verlangt sie ausdrücklich (rule.oeffnungen, freie Prüfung) */
        if (el.oeffnung && !rule.oeffnungen) { subtractive++; continue; }
        const bb = await this._bb(ref, ctx);
        if (!bb) { noGeo++; continue; }
        out.push(ref);
      }
    }
    return { refs: out, noGeo, subtractive };
  },

  /* ═════════ Vorauswahl (aus dem IfcEditor übernommen) ═════════ */
  _box(a, b) {
    const mn = [Math.max(a.min[0], b.min[0]), Math.max(a.min[1], b.min[1]), Math.max(a.min[2], b.min[2])];
    const mx = [Math.min(a.max[0], b.max[0]), Math.min(a.max[1], b.max[1]), Math.min(a.max[2], b.max[2])];
    const d = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]]; if (d[0] <= this.EPS || d[1] <= this.EPS || d[2] <= this.EPS) return null;
    return { min: mn, max: mx, d, volume: d[0] * d[1] * d[2], depth: Math.min(d[0], d[1], d[2]) };
  },
  _otherOverlap(a, b, axis) {
    const p = (axis + 1) % 3, q = (axis + 2) % 3;
    return a.bb.max[p] > b.bb.min[p] + this.EPS && b.bb.max[p] > a.bb.min[p] + this.EPS
        && a.bb.max[q] > b.bb.min[q] + this.EPS && b.bb.max[q] > a.bb.min[q] + this.EPS;
  },
  /* Achse mit der besten Trennung: Gesamtspanne geteilt durch mittlere Quaderlänge */
  _sweepAxis(A, B) {
    const all = A.concat(B); if (!all.length) return 0; let best = 0, bq = -Infinity;
    for (let ax = 0; ax < 3; ax++) { let mn = Infinity, mx = -Infinity, sum = 0;
      for (const r of all) { mn = Math.min(mn, r.bb.min[ax]); mx = Math.max(mx, r.bb.max[ax]); sum += Math.max(this.EPS, r.bb.max[ax] - r.bb.min[ax]); }
      const q = (mx - mn) / (sum / all.length + this.EPS); if (q > bq) { bq = q; best = ax; }
    } return best;
  },
  _candidatePairs(rule, A, B, max) {
    const out = [], seen = new Set(), axis = this._sweepAxis(A, B); let tolSkip = 0;
    const add = (a, b) => { if (!a || !b || a.gid === b.gid || !this._otherOverlap(a, b, axis)) return;
      const x = a.gid < b.gid ? a : b, y = a.gid < b.gid ? b : a, k = x.gid + ":" + y.gid; if (seen.has(k)) return; seen.add(k);
      const box = this._box(x.bb, y.bb); if (!box) return;
      /* Was schon am gemeinsamen Hüllquader sicher unter der Toleranz liegt, kommt nicht in die Feinprüfung */
      if (rule.depthTol > 0 && box.depth <= rule.depthTol + this.EPS) { tolSkip++; return; }
      if (rule.volumeTol > 0 && box.volume <= rule.volumeTol + 1e-15) { tolSkip++; return; }
      out.push([x, y]);
      if (out.length > max) { const e = new Error("Mehr als " + max.toLocaleString("de-CH") + " räumliche Kandidaten in der Regel «" + rule.name + "». Bitte die Regel enger fassen."); e.name = "ObergrenzeFehler"; throw e; }
    };
    const sweepCross = (X, Y) => {
      const ev = []; for (const r of X) { ev.push([r.bb.min[axis], 0, 1, r]); ev.push([r.bb.max[axis], 1, 1, r]); } for (const r of Y) { ev.push([r.bb.min[axis], 0, 2, r]); ev.push([r.bb.max[axis], 1, 2, r]); }
      ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const a1 = new Map(), a2 = new Map();
      for (const e of ev) { const [, end, side, r] = e, me = side === 1 ? a1 : a2, ot = side === 1 ? a2 : a1; if (!end) { for (const q of ot.values()) add(r, q); me.set(r.gid, r); } else me.delete(r.gid); }
    };
    const sweepSame = (X) => {
      const ev = []; for (const r of X) { ev.push([r.bb.min[axis], 0, r]); ev.push([r.bb.max[axis], 1, r]); } ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const ac = new Map();
      for (const [, end, r] of ev) { if (!end) { for (const q of ac.values()) add(r, q); ac.set(r.gid, r); } else ac.delete(r.gid); }
    };
    sweepCross(A, B); if (rule.within) { sweepSame(A); sweepSame(B); } return { pairs: out, axis, tolSkip };
  },

  /* ═════════ Duplikate (aus dem IfcEditor übernommen) ═════════ */
  /* Kennzahl der Geometrie: unabhängig von der Reihenfolge der Dreiecke, auf 0,1 mm gerundet */
  _sig(ref) {
    if (ref.sig) return ref.sig;
    let n = 0, sum = 0, xor = 0, sum2 = 0; const q = 1e4, s = ref.daten.tris;
    const fnv = vals => { let h = 2166136261 >>> 0; for (const v of vals) { let x = v | 0; for (let k = 0; k < 4; k++) { h ^= (x >>> (k * 8)) & 255; h = Math.imul(h, 16777619) >>> 0; } } return h >>> 0; };
    for (let t = 0; t < ref.daten.n; t++) {
      const o = t * 9, vs = [[Math.round(s[o] * q), Math.round(s[o + 1] * q), Math.round(s[o + 2] * q)], [Math.round(s[o + 3] * q), Math.round(s[o + 4] * q), Math.round(s[o + 5] * q)], [Math.round(s[o + 6] * q), Math.round(s[o + 7] * q), Math.round(s[o + 8] * q)]];
      vs.sort((u, v) => u[0] - v[0] || u[1] - v[1] || u[2] - v[2]);
      const h = fnv(vs.flat()); sum = (sum + h) >>> 0; xor = (xor ^ h) >>> 0; sum2 = (sum2 + Math.imul(h, h)) >>> 0; n++;
    }
    return (ref.sig = { n, sum, xor, sum2 });
  },
  async _duplicate(a, b, ctx) {
    if (a.el.guid && b.el.guid && a.el.guid === b.el.guid) return true;
    for (let i = 0; i < 3; i++) if (Math.abs(a.bb.min[i] - b.bb.min[i]) > 1e-4 || Math.abs(a.bb.max[i] - b.bb.max[i]) > 1e-4) return false;
    await this._daten(a, ctx); await this._daten(b, ctx);
    const A = this._sig(a), B = this._sig(b); return A.n === B.n && A.sum === B.sum && A.xor === B.xor && A.sum2 === B.sum2;
  },
  /* Volumen und Geschlossenheit eines Bauteils (für Duplikate mit Mindestvolumen), Rechnung wie «Measure.of» im IfcEditor */
  _mass(ref) {
    if (ref.mass !== undefined) return ref.mass;
    const s = ref.daten.tris, n = ref.daten.n, q = v => Math.round(v * 1e4), edges = new Map(), seen = new Set();
    const mn = [1e30, 1e30, 1e30], mx = [-1e30, -1e30, -1e30], uniq = [];
    for (let t = 0; t < n; t++) {
      const o = t * 9, P = [0, 3, 6].map(j => q(s[o + j]) + "," + q(s[o + j + 1]) + "," + q(s[o + j + 2]));
      if (P[0] !== P[1] && P[1] !== P[2] && P[2] !== P[0]) for (const [x, y] of [[P[0], P[1]], [P[1], P[2]], [P[2], P[0]]]) { const k = x < y ? x + "|" + y : y + "|" + x; edges.set(k, (edges.get(k) || 0) + 1); }
      const tk = P.slice().sort().join("|"); if (seen.has(tk)) continue; seen.add(tk); uniq.push(t);
      for (let j = 0; j < 9; j++) { const a = j % 3, v = s[o + j]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
    }
    if (!n) return (ref.mass = null);
    let open = 0; for (const c of edges.values()) if (c % 2) open++;
    const rx = (mn[0] + mx[0]) / 2, ry = (mn[1] + mx[1]) / 2, rz = (mn[2] + mx[2]) / 2; let vol = 0;
    for (const t of uniq) {
      const o = t * 9, ax = s[o] - rx, ay = s[o + 1] - ry, az = s[o + 2] - rz, bx = s[o + 3] - rx, by = s[o + 4] - ry, bz = s[o + 5] - rz, gx = s[o + 6] - rx, gy = s[o + 7] - ry, gz = s[o + 8] - rz;
      vol += (ax * (by * gz - gy * bz) - ay * (bx * gz - gx * bz) + az * (bx * gy - gx * by)) / 6;
    }
    return (ref.mass = { closed: open === 0, volume: Math.abs(vol) });
  },

  /* ═════════ Feinprüfung eines Paars ═════════ */
  /* Rückgabe wie im IfcEditor: { duplicate, contain, box, volume } oder null; dazu «ort» (Quader um die Schnittstellen) */
  async _testPair(a, b, rule, ctx, nurDuplikat) {
    const box = this._box(a.bb, b.bb); if (!box) return null;
    if (rule.depthTol > 0 && box.depth <= rule.depthTol + this.EPS) return null;
    if (rule.volumeTol > 0 && box.volume <= rule.volumeTol + 1e-15) return null;
    const dup = await this._duplicate(a, b, ctx);
    if (dup && !rule.duplicates) return null;
    const result = (vi, contain, ort) => ({ a, b, duplicate: dup, contain: !!contain, box, volume: vi, ort });
    if (dup) {
      const ort = null;
      if (rule.volumeTol > 0) {
        await this._daten(a, ctx);
        const m = this._mass(a);
        if (m && m.closed) { const vi = { lower: m.volume, upper: m.volume, cells: 0, limited: false }; return m.volume <= rule.volumeTol + 1e-15 ? null : result(vi, false, ort); }
        return result({ lower: 0, upper: box.volume, cells: 0, limited: true, open: true }, false, ort);
      }
      return result(null, false, ort);
    }
    if (nurDuplikat) return undefined;   // kein Duplikat: die Feinprüfung übernimmt ein Worker
    const K = CLASHKERN;
    for (const r of [a, b]) if (!K.daten.has(r.key)) K.daten.set(r.key, await this._daten(r, ctx));
    const r = await K.pruefeMitOrt(a.key, b.key, box, rule.volumeTol > 0 ? rule.volumeTol : 0);
    return r ? result(r.volume, r.contain, r.ort) : null;
  },

  _threads() { const hc = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2; return Math.max(1, Math.min(4, hc - 1)); },
  /* Paare parallel prüfen. Rückgabe: Liste (Ergebnis oder null je Paar) – oder null, wenn es ohne Worker gehen muss. */
  async _pruefeParallel(rule, pairs, ctx, onFort) {
    if (!this.PARALLEL || ctx.ohneWorker || typeof Worker !== "function" || pairs.length < this.PARALLEL_AB) return null;
    const out = new Array(pairs.length).fill(null), offen = [];
    /* Duplikate bleiben in der Seite */
    for (let i = 0; i < pairs.length; i++) {
      const z = await this._testPair(pairs[i][0], pairs[i][1], rule, ctx, true);
      if (z === undefined) offen.push(i); else out[i] = z;
      if ((i & 255) === 0) ctx.pruefeAbbruch();
    }
    if (!offen.length) return out;
    let workers = [];
    const aufraeumen = () => { for (const w of workers) try { w.terminate(); } catch (e) { /* egal */ } workers = []; };
    try {
      const n = Math.min(ctx.threads || this._threads(), Math.max(1, Math.ceil(offen.length / 16)));
      for (let w = 0; w < n; w++) workers.push(new Worker(this.workerUrl));
    } catch (e) { console.warn("Kollisionsprüfung: Worker nicht verfügbar, die Seite rechnet selbst.", e); aufraeumen(); return null; }
    const gesendet = workers.map(() => new Set());
    const PAKET = 8; let pos = 0, fertig = 0, jobNr = 0;
    /* Geometrie der nächsten Pakete bereitstellen (kann bei nachgeladener Geometrie warten) */
    const bereit = async idx => { for (const i of idx) for (const r of pairs[i]) await this._daten(r, ctx); };
    try {
      await new Promise((resolve, reject) => {
        let aus = false; const ende = fehler => { if (aus) return; aus = true; if (ctx.signal) ctx.signal.removeEventListener("abort", beiAbbruch); fehler ? reject(fehler) : resolve(); };
        const beiAbbruch = () => ende(this._abbruchFehler());
        if (ctx.signal) { if (ctx.signal.aborted) { beiAbbruch(); return; } ctx.signal.addEventListener("abort", beiAbbruch); }
        const senden = async w => {
          if (pos >= offen.length) return false;
          const idx = offen.slice(pos, pos + PAKET); pos += idx.length;
          try { await bereit(idx); } catch (e) { ende(e); return true; }
          if (aus) return true;
          const mitgeben = [], paare = [];
          for (const i of idx) { const [a, b] = pairs[i]; for (const r of [a, b]) { if (!gesendet[w].has(r.key)) { gesendet[w].add(r.key); mitgeben.push([r.key, r.daten]); } } paare.push([i, a.key, b.key, this._box(a.bb, b.bb)]); }
          workers[w].postMessage({ typ: "job", job: ++jobNr, tol: rule.volumeTol > 0 ? rule.volumeTol : 0, daten: mitgeben, paare }); return true;
        };
        workers.forEach((wk, w) => {
          wk.onmessage = e => { const m = e.data;
            if (m.typ === "fehler") { ende(new Error(m.msg)); return; }
            for (const [i, r] of m.res) { if (r) { const [a, b] = pairs[i]; out[i] = { a, b, duplicate: false, contain: r.contain, box: this._box(a.bb, b.bb), volume: r.volume, ort: r.ort }; } fertig++; }
            if (onFort) onFort(fertig, offen.length);
            senden(w).then(gesandt => { if (!gesandt && fertig >= offen.length) ende(); });
          };
          wk.onerror = ev => { if (ev.preventDefault) ev.preventDefault(); ende(new Error("Worker: " + (ev.message || "Fehler"))); };
          wk.onmessageerror = () => ende(new Error("Worker: Nachricht nicht lesbar"));
          senden(w);
        });
      });
    } catch (e) { aufraeumen(); if (e && e.name === "AbortError") throw e; console.warn("Kollisionsprüfung: Der parallele Lauf ist fehlgeschlagen, die Seite rechnet selbst.", e); return null; }
    aufraeumen();
    return out;
  },

  /* ═════════ Ergebnis ═════════ */
  /* Stabile Kennung einer Kollision: Regelname und die beiden Bauteile (sortiert). Gleich über mehrere Läufe hinweg,
     solange Regelname, Modell-Kennung und GlobalIds gleich bleiben. Als Modell-Kennung gilt modell.kennung, sonst modell.id
     (für den Abgleich über Versionen hinweg also eine Kennung mitgeben, die nicht an der Version hängt). */
  kennung(regelName, a, b) {
    const x = String(a.modell) + "\u0001" + a.guid, y = String(b.modell) + "\u0001" + b.guid;
    const s = regelName + "\u0002" + (x <= y ? x + "\u0002" + y : y + "\u0002" + x);
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return "K" + (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  },
  /* Punkt aus dem Rechenraum in Weltkoordinaten des IFC (Meter, Z nach oben) */
  _welt(p, ctx) {
    const x = p[0] + ctx.ursprung[0], y = p[1] + ctx.ursprung[1], z = p[2] + ctx.ursprung[2];
    return ctx.yOben ? [x, -z, y] : [x, y, z];
  },
  _weltBox(b, ctx) {
    const p = this._welt(b.min, ctx), q = this._welt(b.max, ctx);
    return { min: [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])], max: [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])] };
  },
  _eintrag(hit, rule, nr, ctx) {
    /* box: Hüllquader des Bauteils in Weltkoordinaten (Meter, auf mm gerundet) – damit lässt sich ein Bauteil als Rahmen zeigen, wenn sein Modell im Viewer nicht geladen ist */
    const rund = b => ({ min: b.min.map(x => Math.round(x * 1000) / 1000), max: b.max.map(x => Math.round(x * 1000) / 1000) });
    const seite = r => ({ modell: r.model.id, modellName: r.model.name || String(r.model.id), guid: r.el.guid || "", klasse: r.el.klasse || "", name: r.el.name || "", expressId: r.el.expressId !== undefined ? r.el.expressId : null, box: r.bb && r.bb.min && r.bb.max ? rund(this._weltBox(r.bb, ctx)) : null });
    const a = seite(hit.a), b = seite(hit.b), v = hit.volume || null;
    /* Ort: Quader um die Schnittstellen, auf den gemeinsamen Hüllquader begrenzt. Ohne Flächenkontakt (Duplikat, oder ein
       Bauteil liegt ganz im anderen) gilt der gemeinsame Hüllquader. */
    let ort = hit.box;
    if (hit.ort && hit.ort.n > 0) ort = { min: [0, 1, 2].map(i => Math.min(Math.max(hit.ort.min[i], hit.box.min[i]), hit.box.max[i])), max: [0, 1, 2].map(i => Math.max(Math.min(hit.ort.max[i], hit.box.max[i]), hit.box.min[i])) };
    const mitte = [(ort.min[0] + ort.max[0]) / 2, (ort.min[1] + ort.max[1]) / 2, (ort.min[2] + ort.max[2]) / 2];
    const ka = hit.a.model.kennung !== undefined && hit.a.model.kennung !== null ? hit.a.model.kennung : hit.a.model.id, kb = hit.b.model.kennung !== undefined && hit.b.model.kennung !== null ? hit.b.model.kennung : hit.b.model.id;
    return {
      id: this.kennung(rule.name, { modell: ka, guid: a.guid }, { modell: kb, guid: b.guid }),
      regel: rule.name, nr, a, b,
      typ: hit.duplicate ? "duplikat" : "hart",
      enthalten: !!hit.contain,                                   // ein Bauteil liegt ganz im anderen
      tiefeMax: hit.box.depth * 1000,                             // mm, höchstens (kleinste Kante des gemeinsamen Hüllquaders)
      volumenMax: v && Number.isFinite(v.upper) ? v.upper : hit.box.volume,   // m³, höchstens
      volumenMin: v && Number.isFinite(v.lower) ? v.lower : null, // m³, mindestens (nur wenn gemessen)
      volumenGemessen: !!v,
      aabbVolumen: hit.box.volume,                                // m³, gemeinsamer Hüllquader
      punkt: this._welt(mitte, ctx),                              // Kollisionspunkt, Weltkoordinaten
      bbox: this._weltBox(ort, ctx),                              // Quader um die Schnittstellen
      ueberlappung: this._weltBox(hit.box, ctx)                   // gemeinsamer Hüllquader der beiden Bauteile
    };
  },

  /* ═════════ Lauf ═════════ */
  /* Rechenraum für einen Lauf: Bauteile je Modell mit fortlaufender Nummer (gid), Verschiebung bei anderem Ursprung */
  _ctx(modelle, o) {
    const basis = modelle.find(m => Array.isArray(m.ursprung));
    const ctx = { signal: o.signal || null, ohneWorker: !!o.ohneWorker, threads: o.threads || 0, modelle: [], verschiebung: new Map(),
      ursprung: basis ? basis.ursprung.slice() : [0, 0, 0], yOben: !!modelle[0].yOben,
      pruefeAbbruch: () => { if (o.signal && o.signal.aborted) throw this._abbruchFehler(); } };
    let gid = 0;
    modelle.forEach((model, mi) => {
      const u = Array.isArray(model.ursprung) ? model.ursprung : ctx.ursprung, d = [u[0] - ctx.ursprung[0], u[1] - ctx.ursprung[1], u[2] - ctx.ursprung[2]];
      if (d[0] || d[1] || d[2]) ctx.verschiebung.set(model, d);
      ctx.modelle.push({ model, refs: (model.elemente || []).map((el, ei) => ({ gid: ++gid, key: mi + ":" + ei, model, el, bb: undefined, geo: undefined, daten: null })) });
    });
    return ctx;
  },
  /* Grösse eines Laufs schätzen, ohne zu prüfen (freie Prüfung: Warnung vor sehr grossen Läufen).
     CLASH.schaetzen(modelle, regeln, { maxPaare, signal }) → { bauteile, paare, ueber, regeln: [{ regel, gruppe1, gruppe2, paare, ueber }] }
     bauteile: Bauteile mit Geometrie, die in mindestens einer Regel vorkommen · paare: räumliche Kandidatenpaare aller Regeln
     (nach der Vorauswahl über Hüllquader und Toleranz) · ueber: mehr als maxPaare (dann wird nicht weiter gezählt). */
  async schaetzen(modelle, regeln, o = {}) {
    const alle = CLASHRULES.normalisiere(regeln).filter(r => r.active), ctx = this._ctx(modelle, o), max = o.maxPaare || 2000000;
    const out = { bauteile: 0, paare: 0, ueber: false, regeln: [] }, dabei = new Set();
    for (const rule of alle) {
      ctx.pruefeAbbruch();
      const A = await this._collect(rule, 1, ctx), B = await this._collect(rule, 2, ctx), rs = { regel: rule.name, gruppe1: A.refs.length, gruppe2: B.refs.length, paare: 0, ueber: false };
      for (const r of A.refs.concat(B.refs)) dabei.add(r.gid);
      out.regeln.push(rs);
      if (out.ueber) continue;
      try { rs.paare = this._candidatePairs(rule, A.refs, B.refs, max - out.paare).pairs.length; }
      catch (e) { if (e.name !== "ObergrenzeFehler") throw e; rs.ueber = true; out.ueber = true; rs.paare = max - out.paare; }
      out.paare += rs.paare; await this._luft();
    }
    out.bauteile = dabei.size;
    return out;
  },
  /* CLASH.run(modelle, regeln, { onProgress, signal, ohneWorker, threads, maxKandidaten, ohneEinheitPruefung })
     onProgress({ anteil 0..1, text, regel, regelNr, regelAnzahl, fertig, gesamt, treffer })
     → Promise<{ kollisionen: [...], statistik: {...} }>; bei Abbruch über signal: Fehler mit name "AbortError". */
  async run(modelle, regeln, o = {}) {
    if (this.laeuft) throw new Error("Es läuft bereits eine Kollisionsprüfung.");
    if (typeof CLASHKERN === "undefined") throw new Error("Der Rechenkern fehlt (shared/clash.worker.js vor shared/clash.js laden).");
    if (!Array.isArray(modelle) || !modelle.length) throw new Error("Es ist kein Modell geladen.");
    const pr = CLASHRULES.pruefe(regeln);
    if (!pr.ok) throw new Error("Die Regeln enthalten Fehler:\n• " + pr.fehler.join("\n• "));
    const alle = CLASHRULES.normalisiere(regeln), active = alle.filter(r => r.active);
    if (!active.length) throw new Error("Keine aktive Kollisionsregel vorhanden.");
    if (!o.ohneEinheitPruefung) {
      const schlecht = modelle.filter(m => m.einheitBekannt === false);
      if (schlecht.length) throw new Error("Die Kollisionsprüfung ist gesperrt: Die Längeneinheit ist nicht lesbar in " + schlecht.map(m => m.name || m.id).join(", ") + ". Toleranzen in mm und Litern wären nicht belastbar.");
    }
    const K = CLASHKERN, t0 = performance.now(), max = o.maxKandidaten || this.MAX_CANDIDATES;
    const ctx = this._ctx(modelle, o);
    const stat = { kandidaten: 0, geprueft: 0, verworfenToleranz: 0, ohneGeometrie: 0, oeffnungen: 0, dauerMs: 0, abgebrochenWegenObergrenze: false,
      parallel: false, threads: 0, regeln: [], hinweise: pr.hinweise.slice() };
    const kollisionen = []; let takt = performance.now();
    const melde = (ri, f, text, extra) => { if (o.onProgress) o.onProgress(Object.assign({ anteil: Math.max(0, Math.min(1, (ri + f) / active.length)), text, regel: active[Math.min(ri, active.length - 1)].name, regelNr: Math.min(ri + 1, active.length), regelAnzahl: active.length, treffer: kollisionen.length }, extra || {})); };
    this.laeuft = true; K.leeren();
    K.haken.abbruch = ctx.pruefeAbbruch; K.haken.abgeben = () => this._luft();
    try {
      for (let ri = 0; ri < active.length; ri++) {
        ctx.pruefeAbbruch();
        const rule = active[ri], rs = { regel: rule.name, gruppe1: 0, gruppe2: 0, kandidaten: 0, verworfenToleranz: 0, treffer: 0, achse: "", abgebrochen: false, dauerMs: 0 }, tr = performance.now();
        stat.regeln.push(rs);
        melde(ri, 0, "Regel " + (ri + 1) + "/" + active.length + " · " + rule.name + " · Gruppen werden gebildet…"); await this._luft();
        const A = await this._collect(rule, 1, ctx), B = await this._collect(rule, 2, ctx);
        rs.gruppe1 = A.refs.length; rs.gruppe2 = B.refs.length;
        stat.ohneGeometrie += A.noGeo + B.noGeo; stat.oeffnungen += A.subtractive + B.subtractive;
        melde(ri, 0, "Regel " + (ri + 1) + "/" + active.length + " · Gruppe 1: " + A.refs.length + " Bauteile · Gruppe 2: " + B.refs.length + " Bauteile · räumliche Vorauswahl…"); await this._luft();
        let broad;
        try { broad = this._candidatePairs(rule, A.refs, B.refs, max); }
        catch (e) {
          if (e.name !== "ObergrenzeFehler") throw e;
          /* Der IfcEditor bricht hier den ganzen Lauf mit einer Fehlermeldung ab. Hier wird nur diese Regel ausgelassen und vermerkt. */
          stat.abgebrochenWegenObergrenze = true; rs.abgebrochen = true; rs.kandidaten = max; stat.hinweise.push(e.message); rs.dauerMs = performance.now() - tr; continue;
        }
        const pairs = broad.pairs; rs.kandidaten = pairs.length; rs.verworfenToleranz = broad.tolSkip; rs.achse = ["X", "Y", "Z"][broad.axis];
        stat.kandidaten += pairs.length; stat.verworfenToleranz += broad.tolSkip;
        if (!pairs.length) { rs.dauerMs = performance.now() - tr; continue; }
        let ruleHit = 0;
        const nimm = hit => { if (hit) { kollisionen.push(this._eintrag(hit, rule, ++ruleHit, ctx)); } };
        const par = await this._pruefeParallel(rule, pairs, ctx, (f, n) => melde(ri, f / Math.max(1, n), "Regel " + (ri + 1) + "/" + active.length + " · Kandidatenpaar " + f + "/" + n + " · parallel", { fertig: f, gesamt: n }));
        if (par) {
          stat.parallel = true; stat.threads = Math.max(stat.threads, Math.min(ctx.threads || this._threads(), Math.max(1, Math.ceil(pairs.length / 16))));
          for (let i = 0; i < par.length; i++) nimm(par[i]);
        } else {
          for (let i = 0; i < pairs.length; i++) {
            ctx.pruefeAbbruch();
            nimm(await this._testPair(pairs[i][0], pairs[i][1], rule, ctx, false));
            if ((i & 31) === 0) { const jetzt = performance.now(); if (jetzt - takt >= 40) { takt = jetzt; melde(ri, i / pairs.length, "Regel " + (ri + 1) + "/" + active.length + " · Kandidatenpaar " + (i + 1) + "/" + pairs.length + " · Treffer " + kollisionen.length, { fertig: i + 1, gesamt: pairs.length }); await this._luft(); } }
          }
        }
        stat.geprueft += pairs.length; rs.treffer = ruleHit; rs.dauerMs = performance.now() - tr;
      }
      stat.dauerMs = performance.now() - t0;
      if (o.onProgress) o.onProgress({ anteil: 1, text: "Fertig · " + stat.geprueft + " Kandidatenpaare geprüft · " + kollisionen.length + " Kollisionen", regel: "", regelNr: active.length, regelAnzahl: active.length, treffer: kollisionen.length });
      return { kollisionen, statistik: stat };
    } finally {
      this.laeuft = false; K.haken.abbruch = null; K.haken.abgeben = null; K.leeren();
    }
  },

  /* ═════════ Excel-Bericht «Kollisionen» (Spalten wie im IfcEditor) ═════════ */
  BERICHT_KOPF: ["Regel", "Nr", "Bewertung", "Duplikat", "Gruppe 1 Modell", "Gruppe 1 IfcClass", "Gruppe 1 Name", "Gruppe 1 GlobalId", "Gruppe 1 ExpressID",
    "Gruppe 2 Modell", "Gruppe 2 IfcClass", "Gruppe 2 Name", "Gruppe 2 GlobalId", "Gruppe 2 ExpressID", "Tiefe Obergrenze [mm]",
    "Volumen Untergrenze [m³]", "Volumen Obergrenze [m³]", "AABB Volumen [m³]"],
  /* Zeilen des Berichts. bewertung (freiwillig): { Kennung: "offen" | … } oder Funktion(Kollision) → Text.
     Wie im IfcEditor bleiben die Volumenspalten leer, wenn kein Volumen gemessen wurde (Regel ohne Mindestvolumen). */
  berichtZeilen(ergebnis, bewertung) {
    const liste = Array.isArray(ergebnis) ? ergebnis : (ergebnis && ergebnis.kollisionen) || [], rows = [this.BERICHT_KOPF.slice()];
    const bw = k => { const v = typeof bewertung === "function" ? bewertung(k) : bewertung && bewertung[k.id]; return v || k.bewertung || "offen"; };
    const zahl = v => (v !== null && v !== undefined && Number.isFinite(v) ? v : null);
    for (const k of liste) rows.push([k.regel, String(k.nr || ""), bw(k), k.typ === "duplikat" ? "JA" : "NEIN",
      k.a.modellName, k.a.klasse || "", k.a.name || "", k.a.guid || "", k.a.expressId,
      k.b.modellName, k.b.klasse || "", k.b.name || "", k.b.guid || "", k.b.expressId,
      zahl(k.tiefeMax), k.volumenGemessen ? zahl(k.volumenMin) : null, k.volumenGemessen ? zahl(k.volumenMax) : null, zahl(k.aabbVolumen)]);
    return rows;
  },
  /* Bericht als Excel-Datei (ArrayBuffer), Blatt «Kollisionen» mit Filter */
  bericht(ergebnis, bewertung) {
    if (typeof XLSX === "undefined") throw new Error("Die Excel-Bibliothek fehlt (vendor/xlsx.full.min.js).");
    const rows = this.berichtZeilen(ergebnis, bewertung), ws = XLSX.utils.aoa_to_sheet(rows), wb = XLSX.utils.book_new();
    ws["!cols"] = this.BERICHT_KOPF.map((h, i) => ({ wch: [28, 6, 12, 9, 24, 20, 28, 24, 11, 24, 20, 28, 24, 11, 14, 14, 14, 14][i] }));
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: this.BERICHT_KOPF.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, "Kollisionen");
    return XLSX.write(wb, { type: "array", bookType: "xlsx" });
  }
};
