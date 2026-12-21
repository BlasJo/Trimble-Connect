/* IFC-Modell vollständig auswerten (web-ifc): Bauteile mit Attributen, Merkmalen (inkl. Typ-Merkmale und Mengen),
   Materialien, Klassifikationen und übergeordneten Bauteilen. Grundlage für Farbansichten und IDS-Prüfung. */
"use strict";
const MODEL = {
  api: null, modelID: null, schema: "", elements: [], byGuid: new Map(), byId: new Map(),
  _own: new Map(), _type: new Map(), _typeSets: new Map(), _pset: new Map(), _mat: new Map(), _cls: new Map(), _parent: new Map(),

  async init() {
    if (this.api) return;
    const a = new WebIFC.IfcAPI();
    a.SetWasmPath(new URL("../vendor/", location.href).href, true);
    await a.Init();
    this.api = a;
  },

  _lines(type, sub) {
    const v = this.api.GetLineIDsWithType(this.modelID, type, !!sub), out = [];
    for (let i = 0; i < v.size(); i++) out.push(v.get(i));
    return out;
  },
  _get(id, flat) { try { return this.api.GetLine(this.modelID, id, !!flat); } catch (e) { return null; } },
  _push(map, k, v) { const l = map.get(k); l ? l.push(v) : map.set(k, [v]); },
  _refs(x) { return (Array.isArray(x) ? x : x ? [x] : []).map(o => o && o.value).filter(v => typeof v === "number"); },

  /* Wert aus web-ifc vereinheitlichen: { v: Wert, t: IFC-Datentyp } */
  val(x, fallbackType) {
    if (x === null || x === undefined) return null;
    if (typeof x !== "object") return { v: x, t: fallbackType || "" };
    if (!("value" in x) || x.type === 5) return null;
    let v = x.value; const t = String(x.name || x.label || fallbackType || "").toUpperCase();
    if (t === "IFCBOOLEAN" || t === "IFCLOGICAL") { if (v === "T" || v === true || v === 1) v = true; else if (v === "F" || v === false || v === 0) v = false; }
    if (typeof v === "string" && x.type === 3) v = v.replace(/^\.|\.$/g, "");
    return { v, t };
  },

  /* Nur die Bauteile (GlobalId, Klasse, Name) einer zweiten IFC-Datei lesen, ohne das geladene Modell zu verändern – für den Revisionsvergleich */
  async guidList(bytes) {
    await this.init();
    const a = this.api, m = a.OpenModel(bytes), out = [];
    try {
      const v = a.GetLineIDsWithType(m, WebIFC.IFCPRODUCT, true);
      for (let i = 0; i < v.size(); i++) {
        let l = null; try { l = a.GetLine(m, v.get(i), false); } catch (e) { continue; }
        const g = l && l.GlobalId && l.GlobalId.value; if (!g) continue;
        out.push({ guid: g, cls: String(a.GetNameFromTypeCode(l.type) || "").toUpperCase(), name: (l.Name && l.Name.value) || "" });
        if (i % 5000 === 4999) await new Promise(r => setTimeout(r, 0));
      }
    } finally { try { a.CloseModel(m); } catch (e) { /* egal */ } }
    return out;
  },
  /* Flache Liste der vergleichbaren Angaben eines Bauteils: «Merkmalsgruppe · Merkmal» → Text (dazu Klasse, Name, Beschreibung, Typ) */
  flat(el) {
    const o = {}, txt = x => (x && typeof x === "object" && "v" in x ? x.v : x), put = (k, v) => { v = txt(v); if (v !== undefined && v !== null && String(v) !== "") o[k] = String(v); };
    put("IFC-Klasse", el.cls); put("Name", el.attrs.Name); put("Beschreibung", el.attrs.Description); put("Objekttyp", el.attrs.ObjectType); put("Vordefinierter Typ", el.attrs.PredefinedType);
    for (const [set, props] of this.psets(el)) for (const [k, v] of props) put(set + " · " + k, v);
    return o;
  },
  /* Eine zweite IFC-Datei vollständig lesen (Bauteile mit allen Merkmalen), ohne das geladene Modell zu verlieren – für den Revisionsvergleich */
  STATE: ["modelID", "elements", "schema", "containers", "byGuid", "byId", "_own", "_type", "_typeSets", "_pset", "_mat", "_cls", "_parent"],
  async snapshot(bytes, onStep, withModel) {
    const keep = {}; for (const k of this.STATE) keep[k] = this[k];
    this.modelID = null; // sonst würde read() das geladene Modell schliessen
    try {
      await this.read(bytes, onStep);
      const out = new Map(); let n = 0;
      for (const el of this.elements) { out.set(el.guid, { id: el.id, rep: el.rep, guid: el.guid, cls: el.cls, name: el.name, props: this.flat(el) }); if (++n % 2000 === 0) await new Promise(r => setTimeout(r, 0)); }
      /* Solange die zweite Datei noch offen ist: z. B. ihre Geometrie lesen (Geometrievergleich). Das geladene Modell ist unter keep.modelID weiter offen. */
      if (withModel) { const second = this.modelID; for (const k of this.STATE) if (k !== "modelID") this[k] = keep[k]; this.modelID = keep.modelID; try { await withModel(out, this.api, second); } finally { this.modelID = second; } }
      return out;
    } finally {
      if (this.modelID !== null && this.modelID !== keep.modelID) { try { this.api.CloseModel(this.modelID); } catch (e) { /* egal */ } }
      for (const k of this.STATE) this[k] = keep[k];
    }
  },
  async read(bytes, onStep) {
    await this.init();
    const a = this.api, step = async t => { if (onStep) onStep(t); await new Promise(r => setTimeout(r, 0)); };
    if (this.modelID !== null) { try { a.CloseModel(this.modelID); } catch (e) { /* egal */ } }
    for (const k of ["byGuid", "byId", "_own", "_type", "_typeSets", "_pset", "_mat", "_cls", "_parent"]) this[k] = new Map();
    this.elements = [];
    await step("IFC wird geöffnet…");
    const m = this.modelID = a.OpenModel(bytes);
    this.schema = a.GetModelSchema(m) || "";
    await step("Bauteile werden gelesen…");
    const ids = this._lines(WebIFC.IFCPRODUCT, true);
    for (let i = 0; i < ids.length; i++) {
      const line = this._get(ids[i]); const guid = line && line.GlobalId && line.GlobalId.value;
      if (!guid) continue;
      const attrs = {};
      for (const k of Object.keys(line)) {
        if (k === "expressID" || k === "type") continue;
        const w = this.val(line[k]); if (w && w.v !== "" && w.v !== null) attrs[k] = w.v;
      }
      const el = { i: this.elements.length, id: ids[i], guid, cls: String(a.GetNameFromTypeCode(line.type) || "").toUpperCase(), name: attrs.Name || "", attrs, rep: !!(line.Representation && line.Representation.value) /* hat eine Geometrie-Darstellung */, _p: null };
      this.elements.push(el); this.byGuid.set(guid, el); this.byId.set(el.id, el);
      if (i % 4000 === 3999) await step("Bauteile werden gelesen… " + (i + 1) + " / " + ids.length);
    }
    await step("Beziehungen werden gelesen…");
    const rel = (type, fn) => { if (type === undefined) return; for (const id of this._lines(type, false)) { const r = this._get(id); if (r) try { fn(r); } catch (e) { /* einzelne fehlerhafte Zeile überspringen */ } } };
    rel(WebIFC.IFCRELDEFINESBYPROPERTIES, r => { const d = r.RelatingPropertyDefinition && r.RelatingPropertyDefinition.value; if (d) for (const o of this._refs(r.RelatedObjects)) this._push(this._own, o, d); });
    rel(WebIFC.IFCRELDEFINESBYTYPE, r => { const t = r.RelatingType && r.RelatingType.value; if (t) for (const o of this._refs(r.RelatedObjects)) this._type.set(o, t); });
    rel(WebIFC.IFCRELASSOCIATESMATERIAL, r => { const t = r.RelatingMaterial && r.RelatingMaterial.value; if (t) for (const o of this._refs(r.RelatedObjects)) this._push(this._mat, o, t); });
    rel(WebIFC.IFCRELASSOCIATESCLASSIFICATION, r => { const t = r.RelatingClassification && r.RelatingClassification.value; if (t) for (const o of this._refs(r.RelatedObjects)) this._push(this._cls, o, t); });
    const parent = (relName, pKey, cKey) => r => { const p = r[pKey] && r[pKey].value; if (p) for (const o of this._refs(r[cKey])) this._push(this._parent, o, { rel: relName, id: p }); };
    rel(WebIFC.IFCRELAGGREGATES, parent("IFCRELAGGREGATES", "RelatingObject", "RelatedObjects"));
    rel(WebIFC.IFCRELNESTS, parent("IFCRELNESTS", "RelatingObject", "RelatedObjects"));
    rel(WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE, parent("IFCRELCONTAINEDINSPATIALSTRUCTURE", "RelatingStructure", "RelatedElements"));
    rel(WebIFC.IFCRELVOIDSELEMENT, parent("IFCRELVOIDSELEMENT", "RelatingBuildingElement", "RelatedOpeningElement"));
    rel(WebIFC.IFCRELFILLSELEMENT, parent("IFCRELFILLSELEMENT", "RelatingOpeningElement", "RelatedBuildingElement"));
    /* Bauteile, die andere enthalten (Gelände, Geschosse, Baugruppen): blendet man sie aus, verschwinden im Viewer auch ihre Teile */
    this.containers = new Set(); for (const l of this._parent.values()) for (const p of l) this.containers.add(p.id);
    return { schema: this.schema, elements: this.elements.length };
  },

  /* Eine Merkmalsgruppe (PropertySet oder Mengen) lesen: { name, props: Map(name -> {v, t, list}) } */
  _readSet(defId) {
    if (this._pset.has(defId)) return this._pset.get(defId);
    const ps = this._get(defId, true), out = { name: "", props: new Map() };
    if (ps) {
      out.name = (ps.Name && ps.Name.value) || "";
      for (const p of ps.HasProperties || ps.Quantities || []) {
        if (!p || !p.Name || p.Name.value === undefined) continue;
        let w = null, list = null;
        if (p.NominalValue !== undefined) w = this.val(p.NominalValue);
        else if (Array.isArray(p.EnumerationValues) || Array.isArray(p.ListValues)) {
          list = (p.EnumerationValues || p.ListValues).map(x => this.val(x)).filter(Boolean);
          w = list.length ? { v: list[0].v, t: list[0].t } : null;
        } else if (p.UpperBoundValue !== undefined || p.LowerBoundValue !== undefined || p.SetPointValue !== undefined) {
          list = [p.SetPointValue, p.LowerBoundValue, p.UpperBoundValue].map(x => this.val(x)).filter(Boolean);
          w = list.length ? { v: list[0].v, t: list[0].t } : null;
        } else {
          for (const k of Object.keys(p)) if (/Value$/.test(k) && p[k] && typeof p[k] === "object" && "value" in p[k]) {
            w = this.val(p[k], { LengthValue: "IFCLENGTHMEASURE", AreaValue: "IFCAREAMEASURE", VolumeValue: "IFCVOLUMEMEASURE", CountValue: "IFCCOUNTMEASURE", WeightValue: "IFCMASSMEASURE", TimeValue: "IFCTIMEMEASURE", NumberValue: "IFCNUMERICMEASURE" }[k]);
            break;
          }
        }
        out.props.set(p.Name.value, w ? { v: w.v, t: w.t, list: list ? list.map(x => x.v) : null } : { v: null, t: "", list: null });
      }
    }
    this._pset.set(defId, out);
    return out;
  },
  _typeSetIds(typeId) {
    if (this._typeSets.has(typeId)) return this._typeSets.get(typeId);
    const t = this._get(typeId), ids = t ? this._refs(t.HasPropertySets) : [];
    this._typeSets.set(typeId, ids);
    return ids;
  },

  /* Alle Merkmale eines Bauteils: Map(Gruppenname -> Map(Merkmal -> {v, t, list})). Merkmale am Bauteil gehen jenen am Typ vor. */
  psets(el) {
    if (el._p) return el._p;
    const out = new Map(), add = defId => {
      const s = this._readSet(defId); if (!s.name) return;
      let g = out.get(s.name); if (!g) out.set(s.name, g = new Map());
      for (const [k, v] of s.props) g.set(k, v);
    };
    const typeId = this._type.get(el.id);
    if (typeId) for (const d of this._typeSetIds(typeId)) add(d);
    for (const d of this._own.get(el.id) || []) add(d);
    return (el._p = out);
  },
  prop(el, pset, name) { const g = this.psets(el).get(pset); return g ? g.get(name) || null : null; },

  /* Namen aller Materialien eines Bauteils (auch aus Schichten, Bestandteilen, Profilen; auch vom Typ) */
  materials(el) {
    if (el._m) return el._m;
    const names = new Set(), seen = new Set();
    const walk = o => {
      if (!o || typeof o !== "object" || seen.has(o)) return; seen.add(o);
      if (Array.isArray(o)) return o.forEach(walk);
      if (o.type === WebIFC.IFCMATERIAL) { if (o.Name && o.Name.value) names.add(String(o.Name.value)); if (o.Category && o.Category.value) names.add(String(o.Category.value)); return; }
      for (const k of Object.keys(o)) if (o[k] && typeof o[k] === "object") walk(o[k]);
    };
    const ids = (this._mat.get(el.id) || []).concat(this._mat.get(this._type.get(el.id)) || []);
    for (const id of ids) walk(this._get(id, true));
    return (el._m = [...names]);
  },

  /* Klassifikationen eines Bauteils: [{system, code, name}] */
  classifications(el) {
    if (el._c) return el._c;
    const out = [], ids = (this._cls.get(el.id) || []).concat(this._cls.get(this._type.get(el.id)) || []);
    for (const id of ids) {
      const r = this._get(id, true); if (!r) continue;
      const g = k => (r[k] && r[k].value !== undefined ? String(r[k].value) : "");
      let src = r.ReferencedSource, system = "";
      for (let n = 0; src && n < 6; n++) { if (src.type === WebIFC.IFCCLASSIFICATION) { system = (src.Name && src.Name.value) || ""; break; } src = src.ReferencedSource; }
      if (r.type === WebIFC.IFCCLASSIFICATION) system = g("Name");
      out.push({ system: String(system), code: g("Identification") || g("ItemReference"), name: g("Name") });
    }
    return (el._c = out);
  },

  /* Übergeordnete Bauteile: [{rel, cls, predefinedType}] (alle Ebenen nach oben) */
  parents(el) {
    if (el._a) return el._a;
    const out = [], seen = new Set([el.id]); let cur = [el.id];
    while (cur.length && out.length < 50) {
      const next = [];
      for (const id of cur) for (const p of this._parent.get(id) || []) {
        if (seen.has(p.id)) continue; seen.add(p.id);
        let pe = this.byId.get(p.id), cls = pe && pe.cls, pt = pe && pe.attrs.PredefinedType;
        if (!pe) { const l = this._get(p.id); if (l) { cls = String(this.api.GetNameFromTypeCode(l.type) || "").toUpperCase(); pt = l.PredefinedType && l.PredefinedType.value; } }
        out.push({ rel: p.rel, cls: cls || "", predefinedType: pt ? String(pt).replace(/^\.|\.$/g, "") : "" });
        next.push(p.id);
      }
      cur = next;
    }
    return (el._a = out);
  }
};
