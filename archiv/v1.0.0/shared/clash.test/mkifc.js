/* Testmodelle für die Kollisionsprüfung erzeugen (IFC4, Quader und Zylinder mit bekannter Lage).
   Aufruf: node mkifc.js <Zielordner>
   Erzeugt: fall_a.ifc, fall_b.ifc (bekannte Fälle), gross_a.ifc, gross_b.ifc (Zeitmessung). */
"use strict";
const fs = require("fs"), path = require("path");

function schreiber(dateiname) {
  let n = 0; const z = [];
  const add = s => { z.push("#" + (++n) + "=" + s + ";"); return "#" + n; };
  const f = v => { const s = String(+v.toFixed(9)); return s.includes(".") || s.includes("e") ? s : s + "."; };
  const C = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
  let g = 0;
  const guid = praefix => { let x = ++g, s = ""; for (let i = 0; i < 6; i++) { s = C[x % 64] + s; x = Math.floor(x / 64); } return ("0" + String(praefix).replace(/[^A-Za-z0-9_]/g, "") + "000000000000000").slice(0, 16) + s; };
  const pt = p => add("IFCCARTESIANPOINT((" + p.map(f).join(",") + "))");
  const dir = p => add("IFCDIRECTION((" + p.map(f).join(",") + "))");
  const len = add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)");
  const units = add("IFCUNITASSIGNMENT((" + len + "))");
  const ctx = add("IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-005," + add("IFCAXIS2PLACEMENT3D(" + pt([0, 0, 0]) + ",$,$)") + ",$)");
  const body = add("IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*," + ctx + ",$,.MODEL_VIEW.,$)");
  add("IFCPROJECT('" + guid("P" + dateiname) + "',$,'Test Kollision',$,$,$,$,(" + ctx + ")," + units + ")");
  const zAchse = dir([0, 0, 1]);
  const lage = (p, rotZ) => {
    const a = rotZ ? "," + zAchse + "," + dir([Math.cos(rotZ), Math.sin(rotZ), 0]) : ",$,$";
    return add("IFCLOCALPLACEMENT($," + add("IFCAXIS2PLACEMENT3D(" + pt(p) + a + ")") + ")");
  };
  const bauteil = (o, shapeRep) => {
    const shape = add("IFCPRODUCTDEFINITIONSHAPE($,$,(" + shapeRep + "))");
    const kl = (o.klasse || "IFCCOLUMN").toUpperCase(), gid = o.guid || guid(dateiname);
    const mehr = kl === "IFCBUILDINGELEMENTPROXY" || kl === "IFCCOLUMN" || kl === "IFCWALL" || kl === "IFCPIPESEGMENT" || kl === "IFCPILE" ? ",$" : "";
    const el = add(kl + "('" + gid + "',$,'" + o.name + "',$,$," + lage(o.pos, o.rotZ) + "," + shape + ",$" + mehr + (kl === "IFCPILE" ? ",$" : "") + ")");
    if (o.props) for (const set of Object.keys(o.props)) {
      const ps = Object.keys(o.props[set]).map(k => { const v = o.props[set][k]; return add("IFCPROPERTYSINGLEVALUE('" + k + "',$," + (typeof v === "number" ? "IFCREAL(" + f(v) + ")" : typeof v === "boolean" ? "IFCBOOLEAN(." + (v ? "T" : "F") + ".)" : "IFCLABEL('" + v + "')") + ",$)"); });
      add("IFCRELDEFINESBYPROPERTIES('" + guid("R" + dateiname) + "',$,$,$,(" + el + ")," + add("IFCPROPERTYSET('" + guid("S" + dateiname) + "',$,'" + set + "',$,(" + ps.join(",") + "))") + ")");
    }
    return el;
  };
  return {
    /* Quader: pos = untere Ecke, d = [dx,dy,dz], rotZ = Drehung um Z in Bogenmass */
    quader(o) {
      const [dx, dy, dz] = o.d, P = [[0, 0, 0], [dx, 0, 0], [dx, dy, 0], [0, dy, 0], [0, 0, dz], [dx, 0, dz], [dx, dy, dz], [0, dy, dz]].map(pt);
      const face = ix => add("IFCFACE((" + add("IFCFACEOUTERBOUND(" + add("IFCPOLYLOOP((" + ix.map(i => P[i]).join(",") + "))") + ",.T.)") + "))");
      const fl = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].map(face);
      const brep = add("IFCFACETEDBREP(" + add("IFCCLOSEDSHELL((" + fl.join(",") + "))") + ")");
      return bauteil(o, add("IFCSHAPEREPRESENTATION(" + body + ",'Body','Brep',(" + brep + "))"));
    },
    /* Zylinder: pos = Mittelpunkt der Grundfläche, r, l = Länge, achse = "x" | "y" | "z" */
    zylinder(o) {
      const prof = add("IFCCIRCLEPROFILEDEF(.AREA.,$," + add("IFCAXIS2PLACEMENT2D(" + add("IFCCARTESIANPOINT((0.,0.))") + ",$)") + "," + f(o.r) + ")");
      const ax = o.achse === "x" ? [[1, 0, 0], [0, 0, 1]] : o.achse === "y" ? [[0, 1, 0], [0, 0, 1]] : [[0, 0, 1], [1, 0, 0]];
      const sol = add("IFCEXTRUDEDAREASOLID(" + prof + "," + add("IFCAXIS2PLACEMENT3D(" + pt([0, 0, 0]) + "," + dir(ax[0]) + "," + dir(ax[1]) + ")") + "," + zAchse + "," + f(o.l) + ")");
      return bauteil(o, add("IFCSHAPEREPRESENTATION(" + body + ",'Body','SweptSolid',(" + sol + "))"));
    },
    text() {
      return "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');\nFILE_NAME('" + dateiname + "','2026-12-10T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n" + z.join("\n") + "\nENDSEC;\nEND-ISO-10303-21;\n";
    }
  };
}

/* Bekannte Fälle. Abstand der Fälle: 10 m auf X. Verschiebung o: gleiche Fälle an einem anderen Ort (z. B. Landeskoordinaten). */
function faelle(o) {
  const A = schreiber("fall_a.ifc"), B = schreiber("fall_b.ifc"), v = p => [p[0] + o[0], p[1] + o[1], p[2] + o[2]], w = [1, 1, 1];
  const st = { Test: { Status: "Neubau", Dicke: 0.3, Tragend: true } };
  // 1 Überschneidung 200 mm, 0.2 m³
  A.quader({ name: "A1", pos: v([0, 0, 0]), d: w, props: st }); B.quader({ name: "B1", pos: v([0.8, 0, 0]), d: w, klasse: "IFCWALL", props: { Test: { Status: "Bestand", Dicke: 0.5, Tragend: false } } });
  // 2 berührend
  A.quader({ name: "A2", pos: v([10, 0, 0]), d: w, props: st }); B.quader({ name: "B2", pos: v([11, 0, 0]), d: w, klasse: "IFCWALL" });
  // 3 getrennt
  A.quader({ name: "A3", pos: v([20, 0, 0]), d: w, props: st }); B.quader({ name: "B3", pos: v([21.5, 0, 0]), d: w, klasse: "IFCWALL" });
  // 4 deckungsgleich (Duplikat)
  A.quader({ name: "A4", pos: v([30, 0, 0]), d: w, props: st }); B.quader({ name: "B4", pos: v([30, 0, 0]), d: w, klasse: "IFCWALL" });
  // 5 Überschneidung 1 mm
  A.quader({ name: "A5", pos: v([40, 0, 0]), d: w, props: st }); B.quader({ name: "B5", pos: v([40.999, 0, 0]), d: w, klasse: "IFCWALL" });
  // 6 B liegt ganz in A
  A.quader({ name: "A6", pos: v([50, 0, 0]), d: [2, 2, 2], props: st }); B.quader({ name: "B6", pos: v([50.5, 0.5, 0.5]), d: w, klasse: "IFCWALL" });
  // 7 kleine Ecke: 50 x 50 x 50 mm = 0.125 Liter
  A.quader({ name: "A7", pos: v([60, 0, 0]), d: w, props: st }); B.quader({ name: "B7", pos: v([60.95, 0.95, 0.95]), d: w, klasse: "IFCWALL" });
  // 8 innerhalb Modell A: A8 und A9 überschneiden sich 0.5 m
  A.quader({ name: "A8", pos: v([70, 0, 0]), d: w, props: st }); A.quader({ name: "A9", pos: v([70.5, 0, 0]), d: w, props: st });
  // 9 Hüllquader überlappen an der Ecke, die Körper nicht: B10 ist um 45° gedreht (Raute um 81.6/1.6)
  A.quader({ name: "A10", pos: v([80, 0, 0]), d: w, props: st }); B.quader({ name: "B10", pos: v([81.6 + Math.SQRT1_2, 1.6, 0]), d: w, rotZ: Math.PI / 4 + Math.PI / 2, klasse: "IFCWALL" });
  // 10 Zylinder (Leitung) durch Quader
  A.quader({ name: "A11", pos: v([90, 0, 0]), d: w, props: st }); B.zylinder({ name: "B11", pos: v([89, 0.5, 0.5]), r: 0.1, l: 3, achse: "x", klasse: "IFCPIPESEGMENT" });
  // 11 gleiche GlobalId in beiden Modellen, aber verschoben (gilt im IfcEditor als Duplikat)
  A.quader({ name: "A12", pos: v([100, 0, 0]), d: w, guid: "0GleicheGuid00000000012", props: st }); B.quader({ name: "B12", pos: v([100.5, 0, 0]), d: w, guid: "0GleicheGuid00000000012", klasse: "IFCWALL" });
  return { a: A.text(), b: B.text() };
}

/* Grosse Modelle: n x n Stützen (Quader) im Raster, dazu Leitungen (Zylinder), die durch jede Reihe laufen */
function gross(n, o) {
  const A = schreiber("gross_a.ifc"), B = schreiber("gross_b.ifc");
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) A.quader({ name: "S " + i + "/" + j, pos: [o[0] + i * 2, o[1] + j * 2, o[2]], d: [0.4, 0.4, 3], props: { Test: { Status: "Neubau" } } });
  /* Leitung je Reihe auf 1 m Höhe mitten durch die Stützen (trifft jede Stütze der Reihe) */
  for (let j = 0; j < n; j++) B.zylinder({ name: "L " + j, pos: [o[0] - 1, o[1] + j * 2 + 0.2, o[2] + 1], r: 0.08, l: n * 2, achse: "x", klasse: "IFCPIPESEGMENT" });
  /* Schräge Leitungen (45°), die zwischen den Stützen durchlaufen: ihr Hüllquader überdeckt fast alle Stützen,
     sie treffen aber keine. Das gibt viele Kandidatenpaare ohne Kollision (Last für die Feinprüfung). */
  for (let k = 0; k < Math.min(10, Math.floor(n / 4)); k++) B.zylinder({ name: "D " + k, pos: [o[0] - 1, o[1] + 4 * k, o[2] + 2.5], r: 0.08, l: n * 2 * Math.SQRT2, achse: "x", rotZ: Math.PI / 4, klasse: "IFCPIPESEGMENT" });
  return { a: A.text(), b: B.text() };
}

if (require.main === module) {
  const ziel = process.argv[2] || path.join(__dirname, "modelle");
  fs.mkdirSync(ziel, { recursive: true });
  const F = faelle([0, 0, 0]); fs.writeFileSync(path.join(ziel, "fall_a.ifc"), F.a); fs.writeFileSync(path.join(ziel, "fall_b.ifc"), F.b);
  /* dieselben Fälle in Landeskoordinaten (LV95) */
  const L = faelle([2600000, 1200000, 400]); fs.writeFileSync(path.join(ziel, "lv95_a.ifc"), L.a); fs.writeFileSync(path.join(ziel, "lv95_b.ifc"), L.b);
  const n = +(process.argv[3] || 100), G = gross(n, [0, 0, 0]); fs.writeFileSync(path.join(ziel, "gross_a.ifc"), G.a); fs.writeFileSync(path.join(ziel, "gross_b.ifc"), G.b);
  console.log("geschrieben nach", ziel);
}
module.exports = { faelle, gross };
