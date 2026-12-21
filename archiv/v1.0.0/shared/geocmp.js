/* Geometrievergleich für den Revisionsvergleich (web-ifc, ohne Trimble).
   1. scan():    Kennwert («Fingerabdruck») je Bauteil aus der Geometrie in Weltkoordinaten (Meter, IFC-Achsen).
   2. same():    zwei Kennwerte numerisch mit Toleranz vergleichen (kein Vergleich gerundeter Werte, darum keine Rundungsgrenzen).
   3. compare(): Zuordnung über die GUID, dann der Rest über die Geometrie; Attribute vergleichen.
   4. run():     ganzer Ablauf mit MODEL (geöffnetes Modell gegen die Bytes einer älteren Version).
   Kennwert: Bounding-Box (min/max), Volumen, Oberfläche, Flächenschwerpunkt, Streuung der Oberfläche je Achse (Form)
   und eine Prüfsumme der Eckpunkte im Raster der Toleranz. Alle Werte sind Summen über Dreiecke bzw. Punkte und damit
   unabhängig von deren Reihenfolge. Die Prüfsumme dient nur als Abkürzung: ist sie gleich, ist die Geometrie gleich.
   Ist sie verschieden, die übrigen Werte aber innerhalb der Toleranz, werden die Eckpunkte beider Bauteile direkt
   miteinander verglichen (jeder Punkt braucht innerhalb der Toleranz einen Partner). */
"use strict";
const GEO = {
  TOL: 0.001,        // Voreinstellung 1 mm
  SLICE: 40,         // Millisekunden Rechenzeit am Stück, danach kommt die Oberfläche wieder zum Zug
  _buf: new Float64Array(3 * 4096),
  _cache: null,

  /* Kurz abgeben, damit die Oberfläche nicht einfriert (MessageChannel wird in Hintergrund-Tabs nicht gebremst) */
  tick() {
    return new Promise(r => { if (typeof MessageChannel === "undefined") return setTimeout(r, 0); const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
  },

  /* Eckpunkte eines Bauteils in Weltkoordinaten (IFC-Achsen, Meter) nach this._buf schreiben.
     Rückgabe: { n: Anzahl Punkte, parts: [{ off, ix, flip }] } oder null (keine Geometrie). */
  _world(api, m, id) {
    let fm = null;
    try { fm = api.GetFlatMesh(m, id); } catch (e) { return null; }
    const out = { n: 0, parts: [] };
    try {
      const gs = fm.geometries, k = gs.size();
      for (let g = 0; g < k; g++) {
        const pg = gs.get(g), T = pg.flatTransformation; let geom = null, v, ix;
        try { geom = api.GetGeometry(m, pg.geometryExpressID); v = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize()); ix = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize()); }
        catch (e) { continue; } finally { if (geom && geom.delete) try { geom.delete(); } catch (e) { /* egal */ } }
        const nv = (v.length / 6) | 0; if (!nv) continue;
        if (this._buf.length < 3 * (out.n + nv)) { const nb = new Float64Array(Math.max(2 * this._buf.length, 3 * (out.n + nv))); nb.set(this._buf.subarray(0, 3 * out.n)); this._buf = nb; }
        const B = this._buf; let o = 3 * out.n;
        for (let i = 0, p = 0; i < nv; i++, p += 6, o += 3) {
          const x = v[p], y = v[p + 1], z = v[p + 2];
          const wx = T[0] * x + T[4] * y + T[8] * z + T[12], wy = T[1] * x + T[5] * y + T[9] * z + T[13], wz = T[2] * x + T[6] * y + T[10] * z + T[14];
          B[o] = wx; B[o + 1] = -wz; B[o + 2] = wy;   // web-ifc rechnet mit Y nach oben; zurück auf die IFC-Achsen (Z nach oben)
        }
        const det = T[0] * (T[5] * T[10] - T[6] * T[9]) - T[4] * (T[1] * T[10] - T[2] * T[9]) + T[8] * (T[1] * T[6] - T[2] * T[5]);
        out.parts.push({ off: out.n, ix, flip: det < 0 ? -1 : 1 });
        out.n += nv;
      }
    } finally { if (fm && fm.delete) try { fm.delete(); } catch (e) { /* egal */ } }
    return out.n ? out : null;
  },

  /* Kennwert eines Bauteils */
  print(api, m, id, tol) {
    const w = this._world(api, m, id); if (!w) return null;
    const B = this._buf, n3 = 3 * w.n, q = 1 / (tol || this.TOL);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, h1 = 0, h2 = 0;
    for (let o = 0; o < n3; o += 3) {
      const x = B[o], y = B[o + 1], z = B[o + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      /* Prüfsumme: Punkt im Raster der Toleranz, Summe über alle Punkte (Reihenfolge egal) */
      let h = Math.imul(Math.round(x * q) | 0, 0x9E3779B1) ^ Math.imul(Math.round(y * q) | 0, 0x85EBCA77) ^ Math.imul(Math.round(z * q) | 0, 0xC2B2AE3D);
      h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12;
      h1 = (h1 + h) | 0; h2 = (h2 + Math.imul(h ^ 0x5BD1E995, 0x27D4EB2F)) | 0;
    }
    if (!isFinite(x0 + y0 + z0 + x1 + y1 + z1)) return null;
    /* Flächen, Volumen und Momente bezogen auf die Mitte der Bounding-Box (genauer bei grossen Koordinaten) */
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    let A = 0, Vol = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, szz = 0, tri = 0;
    for (const part of w.parts) {
      const ix = part.ix, off = part.off; let vol = 0;
      for (let t = 0; t + 2 < ix.length; t += 3) {
        const a = 3 * (off + ix[t]), b = 3 * (off + ix[t + 1]), c = 3 * (off + ix[t + 2]);
        const ax = B[a] - cx, ay = B[a + 1] - cy, az = B[a + 2] - cz, bx = B[b] - cx, by = B[b + 1] - cy, bz = B[b + 2] - cz, gx = B[c] - cx, gy = B[c + 1] - cy, gz = B[c + 2] - cz;
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = gx - ax, vy = gy - ay, vz = gz - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, ar = Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;
        vol += ax * (by * gz - bz * gy) + ay * (bz * gx - bx * gz) + az * (bx * gy - by * gx);
        A += ar; sx += ar * (ax + bx + gx) / 3; sy += ar * (ay + by + gy) / 3; sz += ar * (az + bz + gz) / 3;
        sxx += ar * (ax * ax + bx * bx + gx * gx + ax * bx + ax * gx + bx * gx) / 6;
        syy += ar * (ay * ay + by * by + gy * gy + ay * by + ay * gy + by * gy) / 6;
        szz += ar * (az * az + bz * bz + gz * gz + az * bz + az * gz + bz * gz) / 6;
        tri++;
      }
      Vol += part.flip * vol / 6;
    }
    const mx = A > 0 ? sx / A : 0, my = A > 0 ? sy / A : 0, mz = A > 0 ? sz / A : 0, rad = (s, mu) => (A > 0 ? Math.sqrt(Math.max(0, s / A - mu * mu)) : 0);
    return { min: [x0, y0, z0], max: [x1, y1, z1], vol: Math.abs(Vol), area: A, cen: [cx + mx, cy + my, cz + mz], rad: [rad(sxx, mx), rad(syy, my), rad(szz, mz)], n: w.n, tri, h1, h2 };
  },

  /* Eckpunkte eines Bauteils als eigene Liste (für den direkten Punktvergleich) */
  verts(api, m, id) { const w = this._world(api, m, id); return w ? this._buf.slice(0, 3 * w.n) : null; },

  /* Kennwerte vieler Bauteile, in Scheiben. ids: Express-IDs. Rückgabe: Map(Express-ID → Kennwert), nur Bauteile mit Geometrie. */
  async scan(api, m, ids, tol, onProgress) {
    const out = new Map(); let t = performance.now();
    for (let i = 0; i < ids.length; i++) {
      const f = this.print(api, m, ids[i], tol); if (f) out.set(ids[i], f);
      if (performance.now() - t > this.SLICE) { if (onProgress) onProgress(i + 1, ids.length); await this.tick(); t = performance.now(); }
    }
    if (onProgress) onProgress(ids.length, ids.length);
    return out;
  },

  /* Zulässige Abweichung von Volumen und Oberfläche, wenn sich die Oberfläche um höchstens die Toleranz verschiebt */
  tolVol(a, b, tol) { return tol * Math.max(a.area, b.area) + 1e-9 * Math.max(a.vol, b.vol) + 1e-12; },
  tolArea(a, b, tol) { const A = Math.max(a.area, b.area); return 4 * tol * Math.sqrt(A) + 1e-6 * A + 1e-12; },

  /* Kennwerte innerhalb der Toleranz gleich? (ohne Prüfsumme) */
  near(a, b, tol) {
    if (!a || !b) return !a && !b;
    for (let i = 0; i < 3; i++) if (Math.abs(a.min[i] - b.min[i]) > tol || Math.abs(a.max[i] - b.max[i]) > tol || Math.abs(a.cen[i] - b.cen[i]) > tol || Math.abs(a.rad[i] - b.rad[i]) > tol) return false;
    return Math.abs(a.vol - b.vol) <= this.tolVol(a, b, tol) && Math.abs(a.area - b.area) <= this.tolArea(a, b, tol);
  },
  /* Gleiche Prüfsumme der Eckpunkte: sicher gleich */
  exact(a, b) { return !!a && !!b && a.n === b.n && a.h1 === b.h1 && a.h2 === b.h2; },

  /* Zwei Punktlisten: hat jeder Punkt der einen innerhalb der Toleranz (je Achse) einen Partner in der anderen? */
  cloudSame(P, Q, tol) {
    if (!P || !Q) return !P && !Q;
    const cell = 2 * tol, key = (x, y, z) => (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791)) | 0, lim = tol * (1 + 1e-9) + 1e-12;
    const index = L => { const g = new Map(); for (let o = 0; o < L.length; o += 3) { const k = key(Math.floor(L[o] / cell), Math.floor(L[o + 1] / cell), Math.floor(L[o + 2] / cell)), l = g.get(k); l ? l.push(o) : g.set(k, [o]); } return g; };
    const covered = (L, G, R) => {
      for (let o = 0; o < L.length; o += 3) {
        const x = L[o], y = L[o + 1], z = L[o + 2], ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell); let hit = false;
        for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) for (let dz = -1; dz <= 1 && !hit; dz++) {
          const l = G.get(key(ix + dx, iy + dy, iz + dz)); if (!l) continue;
          for (const p of l) if (Math.abs(R[p] - x) <= lim && Math.abs(R[p + 1] - y) <= lim && Math.abs(R[p + 2] - z) <= lim) { hit = true; break; }
        }
        if (!hit) return false;
      }
      return true;
    };
    return covered(P, index(Q), Q) && covered(Q, index(P), P);
  },

  /* Zahlen für die Tabelle */
  mm(v) { const s = (Math.round(v * 1e4) / 10).toFixed(1).replace(/\.0$/, ""); return (s === "-0" ? "0" : s) + " mm"; },
  dmm(d) { const s = (Math.round(d * 1e4) / 10).toFixed(1).replace(/\.0$/, ""); return (d > 0 ? "+" : "") + s + " mm"; },
  num(a, b, unit) { let d = 3; while (d < 9 && a.toFixed(d) === b.toFixed(d)) d++; return [a.toFixed(d) + " " + unit, b.toFixed(d) + " " + unit]; },

  /* Was weicht ab? Zeilen für die Tabelle alt/neu: [{ k, a, b }] – Lage und Ausdehnung in mm, Volumen in m³ */
  diff(a, b, tol) {
    const rows = [], X = ["X", "Y", "Z"];
    if (!a || !b) { if (a || b) rows.push({ k: "Geometrie", a: a ? "vorhanden" : "keine Geometrie", b: b ? "vorhanden" : "keine Geometrie" }); return rows; }
    for (let i = 0; i < 3; i++) { const ca = (a.min[i] + a.max[i]) / 2, cb = (b.min[i] + b.max[i]) / 2; if (Math.abs(cb - ca) > tol / 2) rows.push({ k: "Lage " + X[i] + " (Mitte)", a: this.mm(ca), b: this.mm(cb) + " (" + this.dmm(cb - ca) + ")" }); }
    for (let i = 0; i < 3; i++) { const da = a.max[i] - a.min[i], db = b.max[i] - b.min[i]; if (Math.abs(db - da) > tol) rows.push({ k: "Ausdehnung " + X[i], a: this.mm(da), b: this.mm(db) + " (" + this.dmm(db - da) + ")" }); }
    if (Math.abs(a.vol - b.vol) > this.tolVol(a, b, tol)) { const s = this.num(a.vol, b.vol, "m³"); rows.push({ k: "Volumen", a: s[0], b: s[1] }); }
    if (Math.abs(a.area - b.area) > this.tolArea(a, b, tol)) { const s = this.num(a.area, b.area, "m²"); rows.push({ k: "Oberfläche", a: s[0], b: s[1] }); }
    if (!rows.length) rows.push({ k: "Form", a: "bisherige Form", b: "Form geändert (Lage, Ausdehnung und Volumen sind gleich)" });
    return rows;
  },

  /* Attribute vergleichen: [{ k, a, b }] */
  attrDiff(a, b) {
    const list = [];
    for (const k of new Set(Object.keys(a).concat(Object.keys(b)))) if (a[k] !== b[k]) list.push({ k, a: a[k], b: b[k] });
    return list.sort((x, y) => x.k.localeCompare(y.k));
  },

  /* Vergleich zweier Stände.
     oldEls: [{ guid, cls, name, props, geo }]   newEls: beliebige Objekte mit guid, cls, name
     opt: { geometry, tol (Meter), props(neuesBauteil) → flache Attribute, geo(neuesBauteil) → Kennwert,
            refine(alt, neu) → Promise<bool> (direkter Punktvergleich, wenn nur die Prüfsumme abweicht), onProgress(text) }
     Rückgabe: { neu, chg, geo, kept, guid, del, changes, geoChanges, pairs, guidMap, refined } – neu/chg/geo/kept/guid sind neue Bauteile, del alte. */
  async compare(oldEls, newEls, opt) {
    opt = opt || {};
    const useGeo = !!opt.geometry, tol = opt.tol > 0 ? opt.tol : this.TOL, propsOf = opt.props || (e => e.props || {}), geoOf = opt.geo || (e => e.geo || null);
    const say = opt.onProgress || (() => { }), self = this;
    const oldMap = new Map(); for (const o of oldEls) oldMap.set(o.guid, o);
    const newGuids = new Set(); for (const e of newEls) newGuids.add(e.guid);
    const r = { neu: [], chg: [], geo: [], kept: [], guid: [], del: [], changes: new Map(), geoChanges: new Map(), pairs: new Map(), guidMap: [], refined: 0, tol, geometry: useGeo };
    let t = performance.now(); const pause = async text => { if (performance.now() - t > self.SLICE) { say(text); await self.tick(); t = performance.now(); } };
    /* gleiche Geometrie? Erst die Kennwerte, dann die Prüfsumme, im Zweifel die Punkte selbst */
    const sameGeo = async (o, e, go, ge) => {
      if (!go || !ge) return !go && !ge;
      if (!self.near(go, ge, tol)) return false;
      if (self.exact(go, ge) || !opt.refine) return true;
      r.refined++; return !!(await opt.refine(o, e));
    };
    /* 1. Zuordnung über die GUID */
    let left = [], cnt = 0;
    for (const e of newEls) {
      const o = oldMap.get(e.guid);
      if (!o) { left.push(e); continue; }
      const list = self.attrDiff(o.props, propsOf(e)); if (list.length) r.changes.set(e, list);
      let g = false;
      if (useGeo) { const go = o.geo || null, ge = geoOf(e); if (!(await sameGeo(o, e, go, ge))) { g = true; r.geoChanges.set(e, self.diff(go, ge, tol)); } }
      (g ? r.geo : list.length ? r.chg : r.kept).push(e);
      if (++cnt % 200 === 0) await pause("Bauteile werden verglichen… " + cnt + " / " + newEls.length);
    }
    let gone = oldEls.filter(o => !newGuids.has(o.guid));
    /* 2. Rest über die Geometrie zusammenführen: gleiche Klasse, gleicher Kennwert am gleichen Ort */
    if (useGeo && left.length && gone.length) {
      const cell = Math.max(0.05, 4 * tol), grid = new Map(), ck = (cls, x, y, z) => cls + "|" + x + "|" + y + "|" + z, mid = (g, i) => (g.min[i] + g.max[i]) / 2;
      for (const e of left) { const g = geoOf(e); if (!g) continue; const k = ck(e.cls, Math.floor(mid(g, 0) / cell), Math.floor(mid(g, 1) / cell), Math.floor(mid(g, 2) / cell)), l = grid.get(k); l ? l.push(e) : grid.set(k, [e]); }
      const sig = new Map(), sigOf = (x, p) => { let s = sig.get(x); if (s === undefined) { s = JSON.stringify(Object.keys(p).sort().map(k => [k, p[k]])); sig.set(x, s); } return s; };
      const used = new Set(), match = new Map(), cands = new Map(); cnt = 0;
      for (const o of gone) {
        const g = o.geo; if (!g) continue;
        const ix = Math.floor(mid(g, 0) / cell), iy = Math.floor(mid(g, 1) / cell), iz = Math.floor(mid(g, 2) / cell), l = [];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const e of grid.get(ck(o.cls, ix + dx, iy + dy, iz + dz)) || []) if (await sameGeo(o, e, g, geoOf(e))) l.push(e);
        if (l.length) cands.set(o, l);
        if (++cnt % 100 === 0) await pause("Bauteile mit neuer GUID werden gesucht… " + cnt + " / " + gone.length);
      }
      /* Duplikate am selben Ort: erst gleiche Attribute, dann gleicher Name, sonst der Reihe nach */
      const passes = [(o, e) => sigOf(o, o.props) === sigOf(e, propsOf(e)), (o, e) => (o.name || "") === (e.name || ""), () => true];
      for (const ok of passes) for (const [o, l] of cands) { if (match.has(o)) continue; for (const e of l) if (!used.has(e) && ok(o, e)) { match.set(o, e); used.add(e); break; } }
      for (const [o, e] of match) {
        const list = self.attrDiff(o.props, propsOf(e));
        r.pairs.set(e, o); r.guidMap.push({ alt: o.guid, neu: e.guid, gleich: !list.length });
        if (list.length) { r.changes.set(e, list); r.chg.push(e); } else r.guid.push(e);
      }
      left = left.filter(e => !used.has(e)); gone = gone.filter(o => !match.has(o));
    }
    r.neu = left; r.del = gone;
    return r;
  },

  /* Ganzer Ablauf: geöffnetes Modell (MODEL) gegen die Bytes einer älteren Version.
     opt: { geometry, tol (Meter), status(text), delBoxes }. Rückgabe wie compare(), dazu oldEls, ms (Rechenzeit gesamt), msGeo (Anteil Geometrie), mit/ohne Geometrie.
     delBoxes: auch ohne Geometrievergleich den Kennwert (mit Hüllquader min/max) der gelöschten Bauteile aus der älteren Datei rechnen –
     damit lassen sie sich im Viewer als Rahmen zeigen, ohne die ältere Version zu laden. Mit Geometrievergleich ist er ohnehin bekannt. */
  async run(oldBytes, opt) {
    opt = opt || {};
    const self = this, say = opt.status || (() => { }), useGeo = !!opt.geometry, tol = opt.tol > 0 ? opt.tol : this.TOL, t0 = performance.now();
    const flat = new Map(), props = el => { let p = flat.get(el); if (!p) { p = MODEL.flat(el); flat.set(el, p); } return p; };
    let res = null, msGeo = 0, geoNew = new Map();
    const withOld = !useGeo ? null : async (oldMap, api, om) => {
      /* Nur Bauteile mit einer Darstellung (Representation) anfragen: ohne sie gibt es keine Geometrie, und web-ifc verträgt die Anfrage bei unvollständigen Dateien schlecht */
      const t1 = performance.now(), olds = [...oldMap.values()], nm = MODEL.modelID;
      const go = await self.scan(api, om, olds.filter(o => o.rep).map(o => o.id), tol, (i, n) => say("Geometrie der älteren Version wird gelesen… " + i + " / " + n));
      for (const o of olds) o.geo = go.get(o.id) || null;
      const c = self._cache;
      if (c && c.els === MODEL.elements && c.tol === tol) geoNew = c.map;
      else { geoNew = await self.scan(api, nm, MODEL.elements.filter(e => e.rep).map(e => e.id), tol, (i, n) => say("Geometrie des geöffneten Modells wird gelesen… " + i + " / " + n)); self._cache = { els: MODEL.elements, tol, map: geoNew }; }
      msGeo = performance.now() - t1;
      say("Bauteile werden verglichen…"); await self.tick();
      res = await self.compare(olds, MODEL.elements, { geometry: true, tol, props, geo: e => geoNew.get(e.id) || null, onProgress: say,
        refine: async (o, e) => self.cloudSame(self.verts(api, om, o.id), self.verts(api, nm, e.id), tol) });
    };
    /* ohne Geometrievergleich: nur die gelöschten Bauteile (GUID fehlt im geöffneten Modell) ausmessen */
    const nurGeloeschte = useGeo || !opt.delBoxes ? null : async (oldMap, api, om) => {
      const da = new Set(); for (const e of MODEL.elements) da.add(e.guid);
      const weg = [...oldMap.values()].filter(o => o.rep && !da.has(o.guid)); if (!weg.length) return;
      const go = await self.scan(api, om, weg.map(o => o.id), tol, (i, n) => say("Lage der gelöschten Bauteile wird gelesen… " + i + " / " + n));
      for (const o of weg) o.geo = go.get(o.id) || null;
    };
    const oldMap = await MODEL.snapshot(oldBytes, t => say("Ältere Version: " + t), withOld || nurGeloeschte), oldEls = [...oldMap.values()];
    if (!res) { say("Attribute werden verglichen…"); await this.tick(); res = await this.compare(oldEls, MODEL.elements, { geometry: false, props, onProgress: say }); }
    res.oldEls = oldEls; res.ms = performance.now() - t0; res.msGeo = msGeo;
    res.withGeo = useGeo ? MODEL.elements.reduce((n, e) => n + (geoNew.has(e.id) ? 1 : 0), 0) : 0;
    return res;
  }
};
