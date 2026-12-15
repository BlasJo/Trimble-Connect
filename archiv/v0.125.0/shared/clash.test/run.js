/* Automatische Tests der Kollisionsprüfung (Chromium über Playwright).
   Vorher im Ordner der Extension einen Server starten:  python3 -m http.server 8792
   Aufruf: node shared/clash.test/run.js [Adresse]      (Voreinstellung http://localhost:8792) */
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const BASIS = process.argv[2] || "http://localhost:8792";
let ok = 0, nok = 0;
const pruefe = (name, bed, mehr) => { if (bed) { ok++; console.log("  ok    " + name); } else { nok++; console.log("  FEHLER " + name + (mehr !== undefined ? "  → " + JSON.stringify(mehr) : "")); } };

(async () => {
  /* grosse Modelle bei Bedarf erzeugen (werden nicht eingecheckt) */
  const dir = path.join(__dirname, "modelle");
  if (!fs.existsSync(path.join(dir, "gross_a.ifc"))) { const G = require("./mkifc.js").gross(100, [0, 0, 0]); fs.writeFileSync(path.join(dir, "gross_a.ifc"), G.a); fs.writeFileSync(path.join(dir, "gross_b.ifc"), G.b); }
  const browser = await chromium.launch(), page = await browser.newPage();
  page.on("console", m => { if (m.type() === "error" || m.type() === "warning") console.log("    [Seite] " + m.text()); });
  page.on("pageerror", e => console.log("    [Seitenfehler] " + e.message));
  await page.goto(BASIS + "/shared/clash.test/index.html");
  await page.waitForFunction(() => typeof CLASH !== "undefined" && typeof CLASHKERN !== "undefined" && typeof CLASHRULES !== "undefined");

  /* Hilfen in der Seite */
  await page.evaluate(() => {
    window.regel = (name, o) => { const r = CLASHRULES.neu(name); r.volumeRaw = 0; r.depthRaw = 0; Object.assign(r, o || {});
      const alle = { logic: "UND", source: "attribut", pset: "", field: "GlobalId", op: "exists", value: "" };
      if (!r.groups[1].include.length) r.groups[1].include.push(alle); if (!r.groups[2].include.length) r.groups[2].include.push(alle); return r; };
    window.paare = erg => erg.kollisionen.map(k => [k.a.name, k.b.name].sort().join("+") + ":" + k.typ).sort();
    window.lauf = async (modelle, regeln, o) => { const e = await CLASH.run(modelle, regeln, o); return { paare: paare(e), stat: e.statistik, koll: e.kollisionen }; };
  });

  console.log("1 Modelle lesen");
  const info = await page.evaluate(async () => {
    window.A = await T.lade("modelle/fall_a.ifc", { id: "A", name: "fall_a.ifc", fach: "TW" });
    window.B = await T.lade("modelle/fall_b.ifc", { id: "B", name: "fall_b.ifc", fach: "EL", ursprung: A.ursprung });
    const a1 = A.elemente.find(e => e.name === "A1");
    return { nA: A.elemente.length, nB: B.elemente.length, klasse: a1.klasse, tri: a1.geom.indices.length / 3, einheit: A.einheitBekannt, ursprung: A.ursprung, sets: a1.sets.map(s => s.name), yOben: A.yOben };
  });
  pruefe("12 Bauteile in A, 10 in B", info.nA === 12 && info.nB === 10, info);
  pruefe("Quader hat 12 Dreiecke, Längeneinheit erkannt", info.tri === 12 && info.einheit === true, info);

  console.log("2 Erwartete Paare (alle gegen alle, ohne Toleranz, ohne Duplikate)");
  const ALLE = ["A1+B1:hart", "A11+B11:hart", "A5+B5:hart", "A6+B6:hart", "A7+B7:hart"];
  let r = await page.evaluate(() => lauf([A, B], [regel("R", { modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("Paare: Überschneidung, 1 mm, enthalten, Ecke, Leitung; nicht: berührend, getrennt, Duplikat, gedreht", JSON.stringify(r.paare) === JSON.stringify(ALLE), r.paare);
  const k1 = r.koll.find(k => k.a.name === "A1"), k6 = r.koll.find(k => k.a.name === "A6"), k11 = r.koll.find(k => k.a.name === "A11");
  pruefe("A1/B1: Tiefe höchstens 200 mm, Volumen höchstens 0.2 m³", Math.abs(k1.tiefeMax - 200) < 0.01 && Math.abs(k1.volumenMax - 0.2) < 1e-4, [k1.tiefeMax, k1.volumenMax]);
  pruefe("A1/B1: Kollisionspunkt bei 0.9 / 0.5 / 0.5 (IFC, Z oben)", Math.abs(k1.punkt[0] - 0.9) < 1e-3 && Math.abs(k1.punkt[1] - 0.5) < 1e-3 && Math.abs(k1.punkt[2] - 0.5) < 1e-3, k1.punkt);
  pruefe("A6/B6: «enthalten», Punkt in der Mitte von B6 (51/1/1)", k6.enthalten === true && Math.abs(k6.punkt[0] - 51) < 1e-3 && Math.abs(k6.punkt[1] - 1) < 1e-3 && Math.abs(k6.punkt[2] - 1) < 1e-3, k6);
  pruefe("A11/B11: Punkt auf der Leitungsachse (90.5/0.5/0.5)", Math.abs(k11.punkt[0] - 90.5) < 0.02 && Math.abs(k11.punkt[1] - 0.5) < 0.02 && Math.abs(k11.punkt[2] - 0.5) < 0.02, k11.punkt);
  pruefe("Kennung ist stabil und eindeutig", new Set(r.koll.map(k => k.id)).size === r.koll.length && /^K[0-9a-f]{16}$/.test(k1.id), k1.id);
  const id1 = k1.id;

  console.log("3 Toleranzen");
  r = await page.evaluate(() => lauf([A, B], [regel("R", { depthRaw: 2, modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("Überschneidung 2 mm zulässig: A5/B5 (1 mm) fällt weg", JSON.stringify(r.paare) === JSON.stringify(ALLE.filter(p => !p.startsWith("A5"))), r.paare);
  pruefe("Kennung bleibt über Läufe gleich", r.koll.find(k => k.a.name === "A1").id === id1);
  r = await page.evaluate(() => lauf([A, B], [regel("R", { depthRaw: 250, modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("Überschneidung 250 mm zulässig: nur «enthalten» bleibt", JSON.stringify(r.paare) === JSON.stringify(["A6+B6:hart"]), r.paare);
  r = await page.evaluate(() => lauf([A, B], [regel("R", { volumeRaw: 1, volumeUnit: "Liter", modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("Mindestvolumen 1 Liter: Ecke (0.125 l) fällt weg, 1 mm (1 l) fällt weg", JSON.stringify(r.paare) === JSON.stringify(["A1+B1:hart", "A11+B11:hart", "A6+B6:hart"]), r.paare);
  const v1 = r.koll.find(k => k.a.name === "A1");
  pruefe("Volumen gemessen: mindestens > 1 Liter, höchstens 0.2 m³", v1.volumenGemessen && v1.volumenMin > 0.001 && v1.volumenMax <= 0.2 + 1e-6, [v1.volumenMin, v1.volumenMax]);
  r = await page.evaluate(() => lauf([A, B], [regel("R", { volumeRaw: 0.1, volumeUnit: "Liter", modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("Mindestvolumen 0.1 Liter: Ecke (0.125 l) bleibt", r.paare.includes("A7+B7:hart") && r.paare.includes("A5+B5:hart"), r.paare);
  r = await page.evaluate(() => lauf([A, B], [regel("R", { volumeRaw: 0.0005, volumeUnit: "m³", modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("Mindestvolumen 0.0005 m³: Ecke fällt weg, 1 mm (0.001 m³) bleibt", !r.paare.includes("A7+B7:hart") && r.paare.includes("A5+B5:hart"), r.paare);

  console.log("4 Duplikate");
  r = await page.evaluate(() => lauf([A, B], [regel("R", { duplicates: true, modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("Duplikate ein: deckungsgleich (A4/B4) und gleiche GlobalId (A12/B12) als «duplikat»", r.paare.includes("A4+B4:duplikat") && r.paare.includes("A12+B12:duplikat") && r.paare.length === ALLE.length + 2, r.paare);
  r = await page.evaluate(() => lauf([A, B], [regel("R", { duplicates: true, volumeRaw: 1, modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  const d4 = r.koll.find(k => k.a.name === "A4");
  pruefe("Duplikat mit Mindestvolumen: Volumen des Bauteils (1 m³)", d4 && Math.abs(d4.volumenMax - 1) < 1e-6 && Math.abs(d4.volumenMin - 1) < 1e-6, d4 && [d4.volumenMin, d4.volumenMax]);

  console.log("5 Innerhalb Modell / innerhalb Gruppen");
  r = await page.evaluate(() => lauf([A, B], [regel("R", { modelle: { 1: ["A"], 2: ["A"] } })], { ohneWorker: true }));
  pruefe("Modell A gegen sich selbst: A8/A9", JSON.stringify(r.paare) === JSON.stringify(["A8+A9:hart"]), r.paare);
  r = await page.evaluate(() => lauf([A, B], [regel("R", { within: true, modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true }));
  pruefe("«Innerhalb Gruppen prüfen»: zusätzlich A8/A9", r.paare.includes("A8+A9:hart") && r.paare.length === ALLE.length + 1, r.paare);
  r = await page.evaluate(() => lauf([A, B], [regel("R")], { ohneWorker: true }));
  pruefe("Ohne Modellangabe (wie IfcEditor): alle Modelle in beiden Gruppen, also auch A8/A9", r.paare.includes("A8+A9:hart") && r.paare.length === ALLE.length + 1, r.paare);

  console.log("6 Bedingungen (Gruppen)");
  r = await page.evaluate(() => {
    const R = regel("R"); R.groups[1].include = [{ logic: "UND", source: "attribut", field: "IfcClass", op: "ist", value: "IfcColumn" }];
    R.groups[2].include = [{ logic: "UND", source: "attribut", field: "IfcClass", op: "enthält", value: "WALL" }, { logic: "ODER", source: "attribut", field: "IfcClass", op: "enthält", value: "PIPE" }];
    R.groups[2].exclude = [{ logic: "UND", source: "merkmal", field: "Test.Status", op: "ist", value: "Bestand" }];
    return lauf([A, B], [R], { ohneWorker: true });
  });
  pruefe("Stützen gegen Wände/Leitungen ohne «Bestand»: A1/B1 fällt weg", JSON.stringify(r.paare) === JSON.stringify(ALLE.filter(p => !p.startsWith("A1+"))), r.paare);
  r = await page.evaluate(() => {
    const el = B.elemente.find(e => e.name === "B1"), a1 = A.elemente.find(e => e.name === "A1"), V = CLASHRULES.vergleich;
    const c = (f, op, value) => CLASH._cond(B, el, CLASHRULES.normalisiere([{ name: "x", groups: { 1: { include: [{ field: f, op, value }] } } }])[0].groups[1].include[0]);
    return { zahl: c("Test.Dicke", "grösser", "0,4"), bereich: c("Test.Dicke", "Bereich ≥ / ≤", "0.4;0.6"), bool: c("Test.Tragend", "False", ""), fehlt: c("Test.Gibtsnicht", "nicht vorhanden", ""), stern: c("Name", "ist", "B*"), nicht: c("Name", "ist nicht", "B1;B2"),
      artZahl: CLASH._kindOf(B, "Test", "Dicke"), artBool: CLASH._kindOf(A, "Test", "Tragend"), artText: CLASH._kindOf(A, "Test", "Status"), passt: CLASH.passt(A, a1, { include: [{ logic: "UND", source: "merkmal", pset: "Test", field: "Tragend", op: "true", value: "" }], exclude: [] }) };
  });
  pruefe("Zahl, Bereich, Ja/Nein, «nicht vorhanden», Platzhalter *, Liste mit ;", r.zahl && r.bereich && r.bool && r.fehlt && r.stern && r.nicht === false && r.artZahl === "number" && r.artBool === "boolean" && r.artText === "text" && r.passt, r);

  console.log("7 Mit und ohne Worker");
  r = await page.evaluate(async () => {
    CLASH.PARALLEL_AB = 1;   // auch bei wenigen Paaren Worker benutzen
    const R = [regel("R1", { duplicates: true, within: true }), regel("R2", { volumeRaw: 0.1, duplicates: true })];
    const mit = await CLASH.run([A, B], R, {}), ohne = await CLASH.run([A, B], R, { ohneWorker: true });
    CLASH.PARALLEL_AB = 48;
    const flach = e => JSON.stringify(e.kollisionen);
    return { gleich: flach(mit) === flach(ohne), n: mit.kollisionen.length, parallel: mit.statistik.parallel, threads: mit.statistik.threads, ohneParallel: ohne.statistik.parallel };
  });
  pruefe("Lauf mit Worker liefert genau dasselbe wie ohne (alle Felder, " + r.n + " Kollisionen, " + r.threads + " Worker)", r.gleich && r.parallel === true && r.ohneParallel === false && r.n > 10, r);
  r = await page.evaluate(async () => {
    const alt = CLASH.workerUrl; CLASH.workerUrl = "gibtsnicht.js"; CLASH.PARALLEL_AB = 1;
    try { const e = await CLASH.run([A, B], [regel("R")], {}); return { n: e.kollisionen.length, parallel: e.statistik.parallel }; } finally { CLASH.workerUrl = alt; CLASH.PARALLEL_AB = 48; }
  });
  pruefe("Worker-Datei nicht ladbar: die Seite rechnet selbst weiter", r.n === 6 && r.parallel === false, r);

  console.log("8 Landeskoordinaten (LV95) und unterschiedlicher Ursprung");
  r = await page.evaluate(async () => {
    const LA = await T.lade("modelle/lv95_a.ifc", { id: "A", name: "a" }), LB = await T.lade("modelle/lv95_b.ifc", { id: "B", name: "b", ursprung: LA.ursprung });
    const LB2 = await T.lade("modelle/lv95_b.ifc", { id: "B", name: "b" });   // eigener Ursprung: wird beim Lauf umgerechnet
    const R = [regel("R", { duplicates: true, modelle: { 1: ["A"], 2: ["B"] } })];
    const e = await CLASH.run([LA, LB], R, { ohneWorker: true }), e2 = await CLASH.run([LA, LB2], R, { ohneWorker: true });
    return { paare: paare(e), paare2: paare(e2), punkt: e.kollisionen.find(k => k.a.name === "A1").punkt, ursprung: LA.ursprung, u2: LB2.ursprung };
  });
  pruefe("gleiche Paare wie am Nullpunkt", r.paare.length === 7 && r.paare.includes("A4+B4:duplikat") && r.paare.includes("A5+B5:hart"), r.paare);
  pruefe("Kollisionspunkt in Landeskoordinaten (2600000.9 / 1200000.5 / 400.5)", Math.abs(r.punkt[0] - 2600000.9) < 1e-3 && Math.abs(r.punkt[1] - 1200000.5) < 1e-3 && Math.abs(r.punkt[2] - 400.5) < 1e-3, r.punkt);
  pruefe("unterschiedlicher Ursprung der Modelle: gleiche Paare", JSON.stringify(r.paare) === JSON.stringify(r.paare2), [r.ursprung, r.u2, r.paare2]);

  console.log("9 Obergrenze, Abbruch, Fehlermeldungen");
  r = await page.evaluate(async () => { const e = await CLASH.run([A, B], [regel("Zu viel"), regel("Geht", { modelle: { 1: ["A"], 2: ["A"] } })], { maxKandidaten: 3, ohneWorker: true }); return { s: e.statistik, n: e.kollisionen.length }; });
  pruefe("Obergrenze: Regel wird ausgelassen und vermerkt, die nächste läuft", r.s.abgebrochenWegenObergrenze === true && r.s.regeln[0].abgebrochen && r.n === 1 && /Mehr als 3/.test(r.s.hinweise.join(" ")), r.s);
  r = await page.evaluate(async () => { const ac = new AbortController(); ac.abort(); try { await CLASH.run([A, B], [regel("R")], { signal: ac.signal }); return "kein Fehler"; } catch (e) { return e.name + "|" + CLASH.laeuft; } });
  pruefe("Abbruch über signal: AbortError, danach wieder frei", r === "AbortError|false", r);
  r = await page.evaluate(async () => { const f = []; for (const [m, R] of [[[A], [{ name: "", groups: {} }]], [[A], [Object.assign(regel("R"), { active: false })]], [[], [regel("R")]]]) { try { await CLASH.run(m, R); f.push("ok"); } catch (e) { f.push(e.message); } } return f; });
  pruefe("verständliche Fehler: Regelname fehlt, keine aktive Regel, kein Modell", /Regelname fehlt/.test(r[0]) && /Keine aktive/.test(r[1]) && /kein Modell/.test(r[2]), r);

  console.log("10 Regeln: Excel lesen und schreiben, Prüfung, Matrix");
  r = await page.evaluate(() => {
    const V = CLASHRULES.ausZeilen(CLASHRULES.vorlageZeilen());
    const buf = CLASHRULES.nachExcel(V.regeln), Z = CLASHRULES.ausExcel(buf);
    const alt = [["Regel", "Aktiv", "Volumentoleranz", "Einheit", "Überschneidungstiefe_mm", "Duplikate_prüfen", "Innerhalb_Gruppe_prüfen", "Gruppe", "Auswahl", "Verknüpfung", "Datenquelle", "Merkmalsgruppe / PSet", "Attribut / Merkmal", "Operator", "Wert"],
      ["Alt", "JA", "0,5", "m3", 5, "ja", "nein", 1, "Einschließen", "", "Attribut", "", "IfcClass", "=", "IfcWall"], ["", "", "", "", "", "", "", 2, "Einschließen", "UND", "Merkmal", "Pset_X", "Y.Z", "≥", 3], [], ["Neu", "x", "", "", "", "0", "0", 1, "Ausschließen", "", "", "", "Tag", "~", "a"]];
    const A2 = CLASHRULES.ausZeilen(alt);
    const schlecht = CLASHRULES.ausZeilen([CLASHRULES.KOPF, ["R", "VIELLEICHT", 1, "Liter", 2, "NEIN", "NEIN", 1, "Einschliessen", "UND", "IfcClass", "ist", "IfcWall"], ["S", "JA", -1, "Liter", 2, "NEIN", "NEIN", 3, "x", "UND", "IfcClass", "ist", "IfcWall"], ["U", "JA", 1, "Fass", 2, "NEIN", "NEIN", 1, "Einschliessen", "UND", "Farbe", "ist", "rot"], ["W", "JA", 1, "Liter", 2, "NEIN", "NEIN", 3, "Einschliessen", "UND", "IfcClass", "ist", ""]]);
    const P = CLASHRULES.pruefe([{ name: "A", depthRaw: -1, groups: { 1: { include: [{ field: "Farbe", op: "ist", value: "rot" }, { field: "Name", op: "grösser", value: 1 }, { field: "P.Q", op: "Bereich ≥ / ≤", value: "5" }] } } }, { name: "A" }]);
    const M = CLASHRULES.matrix([{ name: "TW-EL", modelle: { 1: ["TW"], 2: ["EL"] } }, { name: "TW selbst", modelle: { 1: ["TW"], 2: ["TW"] }, active: false }, { name: "EL-HK", within: true, modelle: { 1: ["EL"], 2: ["HK"] } }], ["TW", "EL", "HK", "SA"]);
    const zelle = (a, b) => M.zeilen.find(z => z.fach === a).zellen.find(c => c.b === b);
    return { vorl: V, gleich: JSON.stringify(Z.regeln) === JSON.stringify(CLASHRULES.normalisiere(V.regeln)), fehlerZ: Z.fehler, alt: A2, schlecht: schlecht.fehler, P,
      kopf: CLASHRULES.zeilen(V.regeln)[0], zeile2: CLASHRULES.zeilen(V.regeln)[2],
      m: { reihen: M.fachmodelle, twel: zelle("TW", "EL").regeln, eltw: zelle("EL", "TW").regeln, twtw: zelle("TW", "TW"), elel: zelle("EL", "EL").regeln, sa: zelle("SA", "TW").regeln, fuer: CLASHRULES.regelnFuer([{ name: "x", modelle: { 1: ["TW"], 2: ["EL"] } }], "EL", "TW") } };
  });
  pruefe("Vorlage des IfcEditors: 1 Regel, nicht aktiv, 1 Liter, 2 mm, G1 1+1, G2 2+2 Bedingungen", r.vorl.regeln.length === 1 && r.vorl.regeln[0].active === false && r.vorl.regeln[0].volumeTol === 0.001 && r.vorl.regeln[0].depthTol === 0.002 && r.vorl.regeln[0].groups[1].exclude.length === 1 && r.vorl.regeln[0].groups[2].include[1].logic === "ODER" && r.vorl.regeln[0].groups[2].exclude[1].op === "missing" && r.vorl.regeln[0].groups[2].exclude[0].pset === "Pset_Beispiel", r.vorl);
  pruefe("Excel schreiben und wieder lesen ergibt dieselben Regeln", r.gleich && !r.fehlerZ.length, r.fehlerZ);
  pruefe("Spalten wie im IfcEditor (14 Spalten)", r.kopf.length === 14 && r.kopf[0] === "Regelname" && r.kopf[10] === "Attribut / Pset.Property" && r.zeile2[8] === "Ausschliessen" && r.zeile2[11] === "ist", [r.kopf, r.zeile2]);
  pruefe("altes Spaltenformat, geerbte Zeile, Leerzeile trennt, Komma-Zahl, m3", !r.alt.fehler.length && r.alt.regeln.length === 2 && r.alt.regeln[0].volumeTol === 0.5 && r.alt.regeln[0].depthTol === 0.005 && r.alt.regeln[0].groups[2].include[0].pset === "Pset_X" && r.alt.regeln[0].groups[2].include[0].field === "Y.Z" && r.alt.regeln[0].groups[2].include[0].op === "ge" && r.alt.regeln[1].groups[1].exclude[0].op === "contains", r.alt);
  pruefe("Fehler beim Einlesen mit Zeilennummer (4 Stück)", r.schlecht.length === 4 && /Zeile 2: «Aktiv» muss JA oder NEIN/.test(r.schlecht[0]) && /Zeile 3/.test(r.schlecht[1]) && /Volumeneinheit/.test(r.schlecht[2]) && /Zeile 5: Die Gruppe muss 1 oder 2/.test(r.schlecht[3]), r.schlecht);
  pruefe("Prüfung von JSON-Regeln: 5 Fehler, deutsch", r.P.ok === false && r.P.fehler.length === 5 && /Überschneidung/.test(r.P.fehler[0]) && /Pset\.Property/.test(r.P.fehler[1]) && /nicht möglich/.test(r.P.fehler[2]) && /Untergrenze;Obergrenze/.test(r.P.fehler[3]) && /mehrfach/.test(r.P.fehler[4]), r.P);
  pruefe("Matrix: Felder gespiegelt, «innerhalb» auf der Diagonale, leeres Fachmodell", JSON.stringify(r.m.twel) === '["TW-EL"]' && JSON.stringify(r.m.eltw) === '["TW-EL"]' && r.m.twtw.regeln[0] === "TW selbst" && r.m.twtw.aktiv === false && JSON.stringify(r.m.elel) === '["EL-HK"]' && r.m.sa.length === 0 && r.m.fuer[0] === "x", r.m);

  console.log("11 Excel-Bericht");
  r = await page.evaluate(async () => {
    const e = await CLASH.run([A, B], [regel("R", { duplicates: true, modelle: { 1: ["A"], 2: ["B"] } }), regel("V", { volumeRaw: 0.1, modelle: { 1: ["A"], 2: ["B"] } })], { ohneWorker: true });
    const buf = CLASH.bericht(e, { [e.kollisionen[0].id]: "akzeptiert" }), wb = XLSX.read(buf, { type: "array" });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.Kollisionen, { header: 1, defval: null });
    return { blatt: wb.SheetNames, kopf: rows[0], z1: rows[1], n: rows.length - 1, k: e.kollisionen.length, vz: rows.find(z => z[0] === "V" && z[6] === "A1") };
  });
  pruefe("Blatt «Kollisionen», 18 Spalten wie im IfcEditor, eine Zeile je Kollision", r.blatt[0] === "Kollisionen" && r.kopf.length === 18 && r.kopf[14] === "Tiefe Obergrenze [mm]" && r.kopf[17] === "AABB Volumen [m³]" && r.n === r.k, r.kopf);
  pruefe("Zeile: Bewertung, Modellname, Klasse, GlobalId, ExpressID; Volumen nur wenn gemessen", r.z1[2] === "akzeptiert" && r.z1[4] === "fall_a.ifc" && /column/i.test(r.z1[5]) && r.z1[7].length === 22 && typeof r.z1[8] === "number" && r.z1[15] === null && r.vz[15] > 0 && r.vz[16] <= 0.2 + 1e-6, [r.z1, r.vz]);

  console.log("12 Zeitmessung");
  const zeit = await page.evaluate(async () => {
    const t0 = performance.now();
    const GA = window.GA = await T.lade("modelle/gross_a.ifc", { id: "GA", name: "gross_a.ifc" }); const t1 = performance.now();
    const GB = window.GB = await T.lade("modelle/gross_b.ifc", { id: "GB", name: "gross_b.ifc", ursprung: GA.ursprung }); const t2 = performance.now();
    const R = [regel("Stützen gegen Leitungen", { depthRaw: 2, modelle: { 1: ["GA"], 2: ["GB"] } })];
    const mit = await CLASH.run([GA, GB], R, {}), ohne = await CLASH.run([GA, GB], R, { ohneWorker: true });
    const RV = [regel("mit Volumen", { depthRaw: 2, volumeRaw: 1, modelle: { 1: ["GA"], 2: ["GB"] } })];
    const vol = await CLASH.run([GA, GB], RV, {});
    const selbst = await CLASH.run([GA], [regel("selbst", { duplicates: true, modelle: { 1: ["GA"], 2: ["GA"] } })], {});
    const tri = m => m.elemente.reduce((s, e) => s + (e.geom ? e.geom.indices.length / 3 : 0), 0);
    return { ladenA: t1 - t0, ladenB: t2 - t1, nA: GA.elemente.length, nB: GB.elemente.length, triA: tri(GA), triB: tri(GB),
      mit: mit.statistik, ohne: ohne.statistik, gleich: JSON.stringify(mit.kollisionen) === JSON.stringify(ohne.kollisionen), n: mit.kollisionen.length, vol: vol.statistik, nVol: vol.kollisionen.length, selbst: selbst.statistik, nSelbst: selbst.kollisionen.length };
  });
  const s = x => (x / 1000).toFixed(2) + " s";
  console.log("    gross_a: " + zeit.nA + " Bauteile, " + zeit.triA + " Dreiecke, lesen " + s(zeit.ladenA) + " · gross_b: " + zeit.nB + " Bauteile, " + zeit.triB + " Dreiecke, lesen " + s(zeit.ladenB));
  console.log("    Lauf mit Worker (" + zeit.mit.threads + "): " + s(zeit.mit.dauerMs) + " · ohne Worker: " + s(zeit.ohne.dauerMs) + " · Kandidaten " + zeit.mit.kandidaten + " · Kollisionen " + zeit.n);
  console.log("    mit Mindestvolumen 1 Liter: " + s(zeit.vol.dauerMs) + " · Kollisionen " + zeit.nVol + " · Modell gegen sich selbst: " + s(zeit.selbst.dauerMs) + " · Kandidaten " + zeit.selbst.kandidaten + " · Kollisionen " + zeit.nSelbst);
  pruefe("gross: jede Stütze wird von genau einer Leitung getroffen (" + zeit.nA + "), mit und ohne Worker gleich", zeit.n === zeit.nA && zeit.gleich && zeit.mit.parallel, { n: zeit.n });
  pruefe("gross_a gegen sich selbst: keine Kollision", zeit.nSelbst === 0);
  for (const ohneWorker of [false, true]) {
    const ab = await page.evaluate(async ohneWorker => { const ac = new AbortController(), t0 = performance.now(); let n = 0; setTimeout(() => ac.abort(), 400);
      try { await CLASH.run([GA, GB], [regel("R", { modelle: { 1: ["GA"], 2: ["GB"] } })], { signal: ac.signal, ohneWorker, onProgress: () => n++ }); return { name: "kein Abbruch" }; } catch (e) { return { name: e.name, ms: performance.now() - t0, laeuft: CLASH.laeuft, n }; } }, ohneWorker);
    pruefe("Abbruch mitten im Lauf (" + (ohneWorker ? "ohne" : "mit") + " Worker): nach " + Math.round(ab.ms || 0) + " ms beendet, Fortschritt wurde gemeldet", ab.name === "AbortError" && ab.ms < 1500 && ab.laeuft === false && ab.n > 0, ab);
  }
  const konst = await page.evaluate(() => typeof WebIFC.IFCFEATUREELEMENTSUBTRACTION);
  pruefe("web-ifc kennt IfcFeatureElementSubtraction (Öffnungen werden ausgeschlossen)", konst === "number", konst);

  /* Freiwillig: ein grosses Modell ohne Geometrie (modelle/huge.ifc, nicht eingecheckt) – misst Lesen und Gruppenbildung */
  if (fs.existsSync(path.join(dir, "huge.ifc"))) {
    const h = await page.evaluate(async () => {
      const t0 = performance.now(), H = await T.lade("modelle/huge.ifc", { id: "H", name: "huge.ifc" }), t1 = performance.now();
      const R = regel("R"); R.groups[1].include = [{ logic: "UND", source: "attribut", field: "IfcClass", op: "ist", value: "IfcWall" }]; R.groups[2].include = [{ logic: "UND", source: "merkmal", field: "CH_01_Uebergeordnet.Losname", op: "vorhanden", value: "" }];
      let sperre = ""; try { await CLASH.run([H], [R], {}); } catch (x) { sperre = x.message; }
      const e = await CLASH.run([H], [R], { ohneEinheitPruefung: true });
      return { n: H.elemente.length, lesen: t1 - t0, lauf: e.statistik.dauerMs, ohneGeo: e.statistik.ohneGeometrie, k: e.kollisionen.length, sperre };
    });
    console.log("    huge.ifc (ohne Geometrie): " + h.n + " Bauteile, lesen " + s(h.lesen) + ", Gruppen bilden " + s(h.lauf) + ", " + h.ohneGeo + " Gruppentreffer ohne Geometrie");
    pruefe("huge.ifc: Bauteile ohne Geometrie werden gezählt und übersprungen", h.k === 0 && h.ohneGeo > 0, h);
    pruefe("huge.ifc hat keine Längeneinheit: Prüfung gesperrt (wie IfcEditor)", /Längeneinheit ist nicht lesbar/.test(h.sperre), h.sperre);
  }

  console.log("13 Testseite von Hand (Dateien wählen, Knopf «Prüfen»)");
  await page.reload(); await page.waitForFunction(() => typeof CLASH !== "undefined");
  await page.setInputFiles("#ifc", [path.join(dir, "fall_a.ifc"), path.join(dir, "fall_b.ifc")]);
  await page.waitForFunction(() => T.modelle.length === 2 && /Bauteile/.test(document.getElementById("text").textContent));
  await page.click("#start");
  await page.waitForFunction(() => document.getElementById("liste").rows.length > 1, null, { timeout: 20000 });
  const zeilen = await page.evaluate(() => document.getElementById("liste").rows.length - 1);
  pruefe("Testseite zeigt die Kollisionen als Tabelle (" + zeilen + " Zeilen)", zeilen === 8, zeilen);

  await browser.close();
  console.log("\n" + ok + " bestanden, " + nok + " fehlgeschlagen");
  process.exit(nok ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
