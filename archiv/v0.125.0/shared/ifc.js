/* IFC im Browser lesen (web-ifc): Bauteile mit GlobalId und ihre Merkmale */
"use strict";
const IFC = {
  api: null, modelID: null, byGuid: new Map(), psetsOf: new Map(),

  async init() {
    if (this.api) return;
    const a = new WebIFC.IfcAPI();
    a.SetWasmPath(new URL("../vendor/", location.href).href, true);
    await a.Init();
    this.api = a;
  },

  /* 22-stellige IFC-GlobalId -> UUID-Schreibweise (manche Viewer-Funktionen erwarten diese) */
  toUuid(g) {
    const C = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
    if (!g || g.length !== 22) return null;
    let n = 0n;
    for (const ch of g) { const i = C.indexOf(ch); if (i < 0) return null; n = n * 64n + BigInt(i); }
    const h = n.toString(16).padStart(32, "0").slice(-32);
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  },

  async read(bytes) {
    await this.init();
    const a = this.api;
    if (this.modelID !== null) { try { a.CloseModel(this.modelID); } catch (e) { /* egal */ } }
    this.byGuid = new Map(); this.psetsOf = new Map();
    const m = this.modelID = a.OpenModel(bytes);
    const ids = a.GetLineIDsWithType(m, WebIFC.IFCPRODUCT, true);
    for (let i = 0; i < ids.size(); i++) {
      const id = ids.get(i); let line;
      try { line = a.GetLine(m, id); } catch (e) { continue; }
      const guid = line && line.GlobalId && line.GlobalId.value;
      if (!guid) continue;
      this.byGuid.set(guid, { id, guid, cls: a.GetNameFromTypeCode(line.type), name: (line.Name && line.Name.value) || "" });
    }
    const rels = a.GetLineIDsWithType(m, WebIFC.IFCRELDEFINESBYPROPERTIES, false);
    for (let i = 0; i < rels.size(); i++) {
      let r; try { r = a.GetLine(m, rels.get(i)); } catch (e) { continue; }
      const def = r.RelatingPropertyDefinition && r.RelatingPropertyDefinition.value;
      if (!def) continue;
      for (const o of r.RelatedObjects || []) {
        const list = this.psetsOf.get(o.value); list ? list.push(def) : this.psetsOf.set(o.value, [def]);
      }
    }
    return { schema: a.GetModelSchema(m), elements: this.byGuid.size, withPsets: this.psetsOf.size };
  },

  /* Merkmale eines Bauteils: [{pset, name, value}] */
  props(expressId) {
    const a = this.api, m = this.modelID, out = [];
    for (const defId of this.psetsOf.get(expressId) || []) {
      let ps; try { ps = a.GetLine(m, defId, true); } catch (e) { continue; }
      const pset = (ps.Name && ps.Name.value) || "";
      for (const p of ps.HasProperties || ps.Quantities || []) {
        if (!p || !p.Name) continue;
        let v = p.NominalValue;
        if (v === undefined) for (const k of Object.keys(p)) if (/Value$/.test(k) && p[k] && typeof p[k] === "object" && "value" in p[k]) { v = p[k]; break; }
        out.push({ pset, name: p.Name.value, value: v && typeof v === "object" ? v.value : (v ?? "") });
      }
    }
    return out;
  }
};
