/* Gleichlauf-Test gegen das Original: dieselben Modelle und Regeln im IfcEditor (HTML-Datei) und im Modul CLASH rechnen
   und die Ergebnisse vergleichen (Paare, Reihenfolge, Nummer, Duplikat, «enthalten», Tiefe, Volumen).
   Die Regeln gehen als Excel-Datei aus CLASHRULES.nachExcel in den IfcEditor (prüft zugleich das Excel-Format).
   Aufruf: node shared/clash.test/gleichlauf.js <Pfad zur IfcEditor-HTML-Datei> [Adresse]
   Der IfcEditor gibt seine inneren Namen nur heraus, wenn vor dem Laden window.__BSTOOL_TEST = true gesetzt ist. */
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const EDITOR = process.argv[2], BASIS = process.argv[3] || "http://localhost:8792";
if (!EDITOR || !fs.existsSync(EDITOR)) { console.error("Bitte den Pfad zur IfcEditor-HTML-Datei angeben."); process.exit(2); }
const dir = path.join(__dirname, "modelle");
let ok = 0, nok = 0;

/* Regelsätze (ohne Angabe von Fachmodellen, denn die kennt der IfcEditor nicht) */
const B = (field, op, value, logic) => ({ logic: logic || "UND", field, op, value: value === undefined ? "" : value });
const R = (name, o, g1, g2, x1, x2) => Object.assign({ name, active: true, volumeRaw: 0, volumeUnit: "Liter", depthRaw: 0, duplicates: false, within: false,
  groups: { 1: { include: g1, exclude: x1 || [] }, 2: { include: g2, exclude: x2 || [] } } }, o);
const alle = [B("GlobalId", "vorhanden")];
const FALL = [
  R("1 alle, Duplikate, innerhalb", { duplicates: true, within: true }, alle, alle),
  R("2 alle, ohne Duplikate", {}, alle, alle),
  R("3 Klassen, 2 mm", { depthRaw: 2 }, [B("IfcClass", "ist", "IfcColumn")], [B("IfcClass", "enthält", "WALL"), B("IfcClass", "enthält", "PIPE", "ODER")], [], [B("Test.Status", "ist", "Bestand")]),
  R("4 Volumen 0.1 Liter, Duplikate", { volumeRaw: 0.1, duplicates: true }, [B("Name", "ist", "A*")], [B("Name", "ist", "B*")]),
  R("5 Volumen 1 Liter", { volumeRaw: 1 }, alle, alle),
  R("6 Volumen 0.0005 m³, 0.5 mm", { volumeRaw: 0.0005, volumeUnit: "m³", depthRaw: 0.5, within: true }, alle, alle),
  R("7 Zahl und Ja/Nein", {}, [B("Test.Tragend", "True")], [B("Test.Dicke", "grösser", "0.4"), B("Name", "enthält", "B1;B6;B7", "ODER")]),
  R("8 Tiefe 250 mm", { depthRaw: 250, duplicates: true }, alle, alle)
];
const GROSS = [
  R("Stützen gegen Leitungen, 2 mm", { depthRaw: 2 }, [B("IfcClass", "ist", "IfcColumn")], [B("IfcClass", "ist", "IfcPipeSegment")]),
  R("Stützen gegen Leitungen, 1 Liter", { depthRaw: 2, volumeRaw: 1 }, [B("IfcClass", "ist", "IfcColumn")], [B("IfcClass", "ist", "IfcPipeSegment")]),
  R("alle, innerhalb, Duplikate", { within: true, duplicates: true }, alle, alle)
];

async function vergleich(browser, titel, dateien, regeln) {
  console.log(titel);
  /* 1. Modul CLASH */
  const p1 = await browser.newPage();
  await p1.goto(BASIS + "/shared/clash.test/index.html");
  await p1.waitForFunction(() => typeof CLASH !== "undefined");
  const mein = await p1.evaluate(async ({ dateien, regeln }) => {
    const M = []; for (const d of dateien) M.push(await T.lade("modelle/" + d, { id: d, name: d, ursprung: M[0] && M[0].ursprung }));
    const t0 = performance.now(), e = await CLASH.run(M, regeln, {}), t1 = performance.now(), e2 = await CLASH.run(M, regeln, { ohneWorker: true }), t2 = performance.now();
    const zeile = k => ({ rule: k.regel, nr: k.nr, a: k.a.modellName + "|" + k.a.guid, b: k.b.modellName + "|" + k.b.guid, dup: k.typ === "duplikat", contain: k.enthalten, depth: k.tiefeMax / 1000, aabb: k.aabbVolumen, lower: k.volumenGemessen ? k.volumenMin : null, upper: k.volumenGemessen ? k.volumenMax : null });
    const xlsx = Array.from(new Uint8Array(CLASHRULES.nachExcel(regeln)));
    return { res: e.kollisionen.map(zeile), res2: e2.kollisionen.map(zeile), stat: e.statistik, msMit: t1 - t0, msOhne: t2 - t1, xlsx, bericht: CLASH.BERICHT_KOPF, regelKopf: CLASHRULES.KOPF };
  }, { dateien, regeln });
  await p1.close();
  /* 2. IfcEditor */
  const p2 = await browser.newPage();
  p2.on("pageerror", e => console.log("    [IfcEditor] " + e.message.slice(0, 200)));
  await p2.addInitScript(() => { window.__BSTOOL_TEST = true; });
  await p2.goto("file://" + path.resolve(EDITOR), { waitUntil: "load", timeout: 180000 });
  const files = dateien.map(n => ({ name: n, text: fs.readFileSync(path.join(dir, n), "utf8") }));
  const orig = await p2.evaluate(async ({ files, xlsx }) => {
    const { APP, Clash, AttrImport } = BSTool.intern;
    await APP.loadIfc(files.map(f => new File([f.text], f.name)));
    const x = await AttrImport.readXlsx(new Uint8Array(xlsx).buffer), p = Clash.parseRows(x.rows);
    if (p.errors.length) return { fehler: p.errors };
    Clash.rules = p.rules;
    const t0 = performance.now(); await Clash.run(); const ms = performance.now() - t0;
    return { version: BSTool.version, regeln: p.rules.length, warn: p.warnings, ms, stats: Clash._lastStats, parallel: Clash._parallelZuletzt, vorlageKopf: Clash.templateRows()[0],
      res: Clash.results.map(r => ({ rule: r.rule, nr: r.ruleNo, a: r.a.model.name + "|" + r.a.el.guid, b: r.b.model.name + "|" + r.b.el.guid, dup: !!r.duplicate, contain: !!r.contain, depth: r.box.depth, aabb: r.box.volume, lower: r.volume ? r.volume.lower : null, upper: r.volume ? r.volume.upper : null })) };
  }, { files, xlsx: mein.xlsx });
  await p2.close();
  const pruefe = (name, bed, mehr) => { if (bed) { ok++; console.log("  ok    " + name); } else { nok++; console.log("  FEHLER " + name + (mehr !== undefined ? "  → " + JSON.stringify(mehr).slice(0, 1500) : "")); } };
  if (orig.fehler) { pruefe("IfcEditor liest die Excel-Regeln aus CLASHRULES.nachExcel", false, orig.fehler); return; }
  pruefe("IfcEditor " + orig.version + " liest die Excel-Regeln aus CLASHRULES.nachExcel (" + orig.regeln + " Regeln)", orig.regeln === regeln.length);
  pruefe("Spalten der Regeldatei wie in der Vorlage des IfcEditors", JSON.stringify(orig.vorlageKopf) === JSON.stringify(mein.regelKopf));
  const schl = r => r.rule + "§" + r.a + "§" + r.b + "§" + r.dup;
  const sO = new Set(orig.res.map(schl)), sM = new Set(mein.res.map(schl));
  const nurO = [...sO].filter(k => !sM.has(k)), nurM = [...sM].filter(k => !sO.has(k));
  pruefe("gleiche Kollisionspaare: IfcEditor " + orig.res.length + ", CLASH " + mein.res.length, orig.res.length === mein.res.length && !nurO.length && !nurM.length, { nurIfcEditor: nurO.slice(0, 5), nurClash: nurM.slice(0, 5) });
  pruefe("gleiche Reihenfolge und gleiche Nummer je Regel", JSON.stringify(orig.res.map(r => schl(r) + "#" + r.nr)) === JSON.stringify(mein.res.map(r => schl(r) + "#" + r.nr)));
  const nah = (x, y) => (x === null || y === null) ? x === y : Math.abs(x - y) <= 1e-12 + 1e-9 * Math.abs(y);
  const abw = orig.res.filter((r, i) => { const m = mein.res[i]; return !m || r.contain !== m.contain || !nah(r.depth, m.depth) || !nah(r.aabb, m.aabb) || !nah(r.lower, m.lower) || !nah(r.upper, m.upper); });
  pruefe("gleiche Werte: «enthalten», Tiefe, Hüllquader-Volumen, Volumen-Untergrenze und -Obergrenze", !abw.length, abw.slice(0, 3));
  pruefe("CLASH mit und ohne Worker gleich", JSON.stringify(mein.res) === JSON.stringify(mein.res2));
  pruefe("gleiche Zahl Kandidatenpaare (" + mein.stat.kandidaten + ") und Toleranz-Ausschlüsse (" + mein.stat.verworfenToleranz + ")", orig.stats && orig.stats.candidates === mein.stat.kandidaten && orig.stats.tolSkip === mein.stat.verworfenToleranz, orig.stats);
  console.log("    Zeit: IfcEditor " + (orig.ms / 1000).toFixed(2) + " s" + (orig.parallel ? " (parallel)" : "") + " · CLASH mit Worker " + (mein.msMit / 1000).toFixed(2) + " s · ohne Worker " + (mein.msOhne / 1000).toFixed(2) + " s");
}

(async () => {
  if (!fs.existsSync(path.join(dir, "gross_a.ifc"))) { const G = require("./mkifc.js").gross(100, [0, 0, 0]); fs.writeFileSync(path.join(dir, "gross_a.ifc"), G.a); fs.writeFileSync(path.join(dir, "gross_b.ifc"), G.b); }
  const browser = await chromium.launch();
  await vergleich(browser, "A  Bekannte Fälle (fall_a.ifc, fall_b.ifc), 8 Regeln", ["fall_a.ifc", "fall_b.ifc"], FALL);
  await vergleich(browser, "B  Dieselben Fälle in Landeskoordinaten (LV95)", ["lv95_a.ifc", "lv95_b.ifc"], FALL);
  await vergleich(browser, "C  Grosse Modelle (10'000 Stützen, 110 Leitungen), 3 Regeln", ["gross_a.ifc", "gross_b.ifc"], GROSS);
  await browser.close();
  console.log("\n" + ok + " bestanden, " + nok + " fehlgeschlagen");
  process.exit(nok ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
