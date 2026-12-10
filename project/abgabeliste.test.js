/* Tests für abgabeliste.js – Aufruf: node project/abgabeliste.test.js
 * Schreibt PDFs (und, falls poppler vorhanden, PNGs) nach /tmp/abgliste-test/ */
"use strict";
var fs = require("fs");
var path = require("path");
var cp = require("child_process");
var ABGLISTE = require("./abgabeliste.js");

var AUS = "/tmp/abgliste-test";
fs.mkdirSync(AUS, { recursive: true });

var fehler = 0, geprueft = 0;
function ok(bed, was) {
  geprueft++;
  if (!bed) { fehler++; console.log("  FEHLER: " + was); }
}
function hat(prog) {
  try { cp.execFileSync("sh", ["-c", "command -v " + prog], { stdio: "pipe" }); return true; } catch (e) { return false; }
}

// Kleines gültiges Test-JPEG (160 x 56 px, Baseline, RGB)
var LOGO_B64 = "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";
var LOGO = { jpeg: new Uint8Array(Buffer.from(LOGO_B64, "base64")), w: 160, h: 56 };

// ---------- Beispieldaten ----------
var T0 = new Date(2026, 10, 3, 14, 5).getTime();   // 03.11.2026 14:05 lokal
var TAG = 86400000;
var ARTEN = ["Modell", "Plan", "Liste", "Dokument"];

function kleineDaten(logo) {
  return {
    projekt: "LuHae Los Mitte · UA", empfaenger: "03_Unternehmer", stand: new Date(2026, 11, 10, 9, 7),
    logo: logo,
    aktuell: [
      { datei: "LHM_TRA_Tragwerk_UG.ifc", art: "Modell", abgabe: "Abgabe 3 – Rohbau", version: "V2", am: T0, standPlaner: "Version 9", ordner: "03_Unternehmer/Modelle", bemerkung: "ersetzt V1 → bitte alte Datei nicht mehr verwenden" },
      { datei: "LHM_ARC_Grundriss_EG_1-50.pdf", art: "Plan", abgabe: "Abgabe 3 – Rohbau", version: "V1", am: T0 - 2 * TAG, standPlaner: "Version 4", ordner: "03_Unternehmer/Pläne", bemerkung: "" },
      { datei: "Türliste_Übersicht.xlsx", art: "Liste", abgabe: "Abgabe 2", version: "V3", am: T0 - 9 * TAG, standPlaner: "Version 12", ordner: "03_Unternehmer/Listen", bemerkung: "Maße geprüft «Änderung Böden»" }
    ],
    verlauf: [
      { am: T0, datei: "LHM_TRA_Tragwerk_UG.ifc", abgabe: "Abgabe 3 – Rohbau", version: "V2", standPlaner: "Version 9", bemerkung: "ersetzt V1 → bitte alte Datei nicht mehr verwenden" },
      { am: T0 - 2 * TAG, datei: "LHM_ARC_Grundriss_EG_1-50.pdf", abgabe: "Abgabe 3 – Rohbau", version: "V1", standPlaner: "Version 4", bemerkung: "" },
      { am: T0 - 9 * TAG, datei: "Türliste_Übersicht.xlsx", abgabe: "Abgabe 2", version: "V3", standPlaner: "Version 12", bemerkung: "Maße geprüft «Änderung Böden»" },
      { am: T0 - 30 * TAG, datei: "LHM_TRA_Tragwerk_UG.ifc", abgabe: "Abgabe 1", version: "V1", standPlaner: "Version 5", bemerkung: "Erstabgabe" }
    ]
  };
}

function grosseDaten() {
  var d = kleineDaten(LOGO);
  d.aktuell = []; d.verlauf = [];
  for (var i = 0; i < 300; i++) {
    var art = ARTEN[i % 4];
    var lang = i % 17 === 0;
    var datei = lang
      ? "LHM_GEB-A_Fachmodell-Gebäudetechnik_Lüftung_Heizung_Kälte_Sanitär_Koordination_Untergeschoss-bis-Dachgeschoss_Revision-" + i + "_freigegeben.ifc"
      : "LHM_" + art.toUpperCase().substr(0, 3) + "_Bauteil_" + ("00" + i).slice(-3) + (art === "Modell" ? ".ifc" : ".pdf");
    d.aktuell.push({ datei: datei, art: art, abgabe: "Abgabe " + (1 + i % 5), version: "V" + (1 + i % 4), am: T0 - i * TAG / 3,
      standPlaner: "Version " + (3 + i % 11), ordner: "03_Unternehmer/" + art + "/Geschoss " + (i % 6),
      bemerkung: i % 9 === 0 ? "Zeile " + i + ": Änderungen gemäss Besprechung, grössere Aussparungen in Achse C–F berücksichtigt" : "" });
    d.verlauf.push({ am: T0 - i * TAG / 3, datei: datei, abgabe: "Abgabe " + (1 + i % 5), version: "V" + (1 + i % 4),
      standPlaner: "Version " + (3 + i % 11), bemerkung: i % 9 === 0 ? "Verlauf " + i + ": nachgeführt" : "" });
  }
  return d;
}

function langeNamen() {
  var d = kleineDaten(LOGO);
  d.projekt = "Sehr langer Projektname der eigentlich viel zu lang ist für die Kopfzeile und deshalb gekürzt werden muss · Teilprojekt Erweiterung Süd · Unterabschnitt";
  var ohneTrenner = "";
  for (var i = 0; i < 12; i++) ohneTrenner += "OhneTrennzeichenSehrLang" + i;
  d.aktuell = [
    { datei: "Projekt_Los-Mitte/Unterordner_A/Fachmodell_Tragwerk_Untergeschoss-2_bis_Dachgeschoss_inklusive_Aussparungen_und_Einlagen_Revision-C_2026-11-03_freigegeben_durch_Bauleitung.ifc", art: "Modell", abgabe: "Abgabe 3 – Rohbau Etappe 2 Nord", version: "V12", am: T0, standPlaner: "Version 109", ordner: "03_Unternehmer/Modelle/Tragwerk/Untergeschoss/Etappe_2/Nord", bemerkung: "Mehrzeilige Bemerkung:\nZeile zwei mit Sonderzeichen € … „Zitat“ → Pfeil, 中文 und 😀 werden ersetzt." },
    { datei: ohneTrenner + ".pdf", art: "Plan", abgabe: "Abgabe 1", version: "V1", am: T0 - TAG, standPlaner: "Version 1", ordner: "03_Unternehmer", bemerkung: "harter Umbruch ohne Trennzeichen" },
    { datei: "(Klammern) \\Backslash\\ [eckig].pdf", art: "Dokument", abgabe: "Abgabe 1", version: "V1", am: null, standPlaner: null, ordner: undefined, bemerkung: "fehlende Werte bleiben leer" }
  ];
  d.verlauf = d.aktuell.map(function (r) { return { am: r.am, datei: r.datei, abgabe: r.abgabe, version: r.version, standPlaner: r.standPlaner, bemerkung: r.bemerkung }; });
  return d;
}

// ---------- Prüfungen ----------
function latin1(u8) { return Buffer.from(u8).toString("latin1"); }

// Struktur: Kopf, Ende, xref-Offsets, Seitenzahl. Gibt Seitenzahl zurück.
function pruefeStruktur(u8, name) {
  var s = latin1(u8);
  ok(u8 instanceof Uint8Array, name + ": Ergebnis ist Uint8Array");
  ok(s.indexOf("%PDF-1.4\n") === 0, name + ": beginnt mit %PDF-1.4");
  ok(/%%EOF\n?$/.test(s), name + ": endet mit %%EOF");
  var m = /startxref\n(\d+)\n%%EOF\n?$/.exec(s);
  ok(!!m, name + ": startxref vorhanden");
  if (!m) return 0;
  var xp = +m[1];
  ok(s.substr(xp, 5) === "xref\n", name + ": startxref zeigt auf xref");
  var kopf = /^xref\n0 (\d+)\n/.exec(s.substr(xp, 40));
  ok(!!kopf, name + ": xref-Kopf lesbar");
  var anz = +kopf[1], p = xp + kopf[0].length, falsch = 0;
  for (var i = 0; i < anz; i++) {
    var e = s.substr(p + i * 20, 20);
    if (!/^\d{10} \d{5} [nf] \n$/.test(e)) { falsch++; continue; }
    if (i === 0) { if (e !== "0000000000 65535 f \n") falsch++; continue; }
    var off = +e.substr(0, 10), soll = i + " 0 obj\n";
    if (s.substr(off, soll.length) !== soll) falsch++;
  }
  ok(falsch === 0, name + ": alle " + anz + " xref-Einträge zeigen auf «n 0 obj» (falsch: " + falsch + ")");
  ok(s.substr(p + anz * 20, 8) === "trailer\n", name + ": Trailer folgt direkt auf xref");
  ok(new RegExp("/Size " + anz + " ").test(s.substr(p + anz * 20, 80)), name + ": /Size stimmt");
  // /Length jedes Stroms stimmt
  var re = /\/Length (\d+) >>\nstream\n/g, mm, lenFalsch = 0;
  while ((mm = re.exec(s))) {
    if (s.substr(re.lastIndex + (+mm[1]), 11) !== "\nendstream\n") lenFalsch++;
    re.lastIndex += +mm[1];
  }
  ok(lenFalsch === 0, name + ": /Length aller Ströme stimmt");
  var seiten = (s.match(/\/Type \/Page /g) || []).length;
  var count = +(/\/Type \/Pages \/Count (\d+)/.exec(s) || [0, -1])[1];
  ok(seiten === count && seiten >= 2, name + ": /Count (" + count + ") = Anzahl Seitenobjekte (" + seiten + ")");
  for (var n = 1; n <= seiten; n++) {
    if (s.indexOf("(Seite " + n + " von " + seiten + ")") < 0) { ok(false, name + ": Fusszeile «Seite " + n + " von " + seiten + "» fehlt"); break; }
  }
  return seiten;
}

// Eigene Textentnahme: alle (…) Tj der Inhaltsströme, WinAnsi -> Unicode
function eigenerText(u8) {
  var s = latin1(u8), re = /\((?:\\.|[^\\()])*\) Tj/g, m, aus = [];
  var dec = new TextDecoder("windows-1252");
  while ((m = re.exec(s))) {
    var roh = m[0].slice(1, -4).replace(/\\(.)/g, "$1");
    aus.push(dec.decode(Buffer.from(roh, "latin1")));
  }
  return aus;
}

var POPPLER_TEXT = hat("pdftotext"), POPPLER_BILD = hat("pdftoppm"), POPPLER_INFO = hat("pdfinfo");

function popplerText(datei) {
  var r = cp.spawnSync("pdftotext", ["-layout", "-enc", "UTF-8", datei, "-"], { encoding: "utf8", maxBuffer: 1 << 26 });
  return { text: r.stdout || "", warn: (r.stderr || "").trim() };
}
function png(datei, seite, ziel) {
  if (!POPPLER_BILD) return;
  cp.execFileSync("pdftoppm", ["-png", "-r", "110", "-f", String(seite), "-l", String(seite), "-singlefile", datei, ziel.replace(/\.png$/, "")]);
  ok(fs.existsSync(ziel) && fs.statSync(ziel).size > 5000, "PNG erzeugt: " + ziel);
  console.log("  Bild: " + ziel);
}

function fall(name, daten, pruef) {
  console.log("• " + name);
  var u8 = ABGLISTE.build(daten);
  var datei = path.join(AUS, name + ".pdf");
  fs.writeFileSync(datei, u8);
  var seiten = pruefeStruktur(u8, name);
  var info = { u8: u8, datei: datei, seiten: seiten, roh: latin1(u8), teile: eigenerText(u8), ptext: null };
  info.text = info.teile.join("\n");
  if (POPPLER_TEXT) {
    var pt = popplerText(datei);
    ok(pt.warn === "", name + ": pdftotext ohne Warnungen (" + pt.warn.split("\n")[0] + ")");
    info.ptext = pt.text;
  }
  if (POPPLER_INFO) {
    var pi = cp.spawnSync("pdfinfo", [datei], { encoding: "utf8" });
    var pm = /Pages:\s+(\d+)/.exec(pi.stdout || "");
    ok(pm && +pm[1] === seiten, name + ": pdfinfo meldet " + seiten + " Seiten");
    ok(/Page size:\s+841\.89 x 595\.28/.test(pi.stdout || ""), name + ": A4 quer");
    ok((pi.stderr || "").trim() === "", name + ": pdfinfo ohne Warnungen");
  }
  pruef(info);
  console.log("  " + seiten + " Seiten, " + u8.length + " Bytes -> " + datei);
  return info;
}
// Wert muss sowohl in den rohen Strings als auch (falls vorhanden) im pdftotext-Ergebnis stehen
function enthaelt(info, wert, name) {
  ok(info.text.indexOf(wert) >= 0, name + ": Text enthält «" + wert + "»");
  if (info.ptext != null) ok(info.ptext.replace(/\s+/g, " ").indexOf(wert) >= 0, name + ": pdftotext enthält «" + wert + "»");
}

// ---------- Einheiten ----------
console.log("• Einheiten");
ok(ABGLISTE._W_NORMAL.length === 224 && ABGLISTE._W_FETT.length === 224, "Breitentabellen haben 224 Einträge");
ok(ABGLISTE._breite("Abgabeliste", false, 10) === (667 + 556 + 556 + 556 + 556 + 556 + 222 + 222 + 500 + 278 + 556) / 100, "Breite «Abgabeliste» normal");
ok(ABGLISTE._breite(ABGLISTE._win("Äöü«»·–"), false, 1000) === 667 + 556 + 556 + 556 + 556 + 278 + 556, "Breite Umlaute/Sonderzeichen");
ok(ABGLISTE._win("a → b") === "a -> b", "Pfeil wird zu ->");
ok(ABGLISTE._win("中😀x") === "??x", "nicht darstellbare Zeichen werden zu ?");
ok(ABGLISTE._win("ä«»·–›€") === "\xE4\xAB\xBB\xB7\x96\x9B\x80", "WinAnsi-Codes");
ok(ABGLISTE._win("ä") === "\xE4", "zerlegte Umlaute (NFD) werden zusammengesetzt");
ok(ABGLISTE._datum(new Date(2026, 0, 5, 3, 4)) === "05.01.2026", "Datum TT.MM.JJJJ");
ok(ABGLISTE._datumZeit(new Date(2026, 0, 5, 3, 4).getTime()) === "05.01.2026 03:04", "Datum mit Zeit");
ok(ABGLISTE._datum(null) === "" && ABGLISTE._datum("x") === "", "leeres/ungültiges Datum -> leer");
(function () {
  var z = ABGLISTE._umbrechen("Fachmodell_Tragwerk_Untergeschoss-2_bis_Dach.ifc", false, 8.5, 80);
  ok(z.length > 1 && z.join("") === "Fachmodell_Tragwerk_Untergeschoss-2_bis_Dach.ifc", "Umbruch verliert keine Zeichen");
  ok(z.slice(0, -1).every(function (l) { return /[_\-\/]$/.test(l); }), "Umbruch nach Trennzeichen: " + JSON.stringify(z));
  ok(z.every(function (l) { return ABGLISTE._breite(l, false, 8.5) <= 80; }), "keine Zeile breiter als Spalte");
  var h = ABGLISTE._umbrechen("OhneTrennzeichenSehrLangOhneTrennzeichenSehrLang", false, 8.5, 60);
  ok(h.length > 2 && h.join("") === "OhneTrennzeichenSehrLangOhneTrennzeichenSehrLang" &&
    h.every(function (l) { return ABGLISTE._breite(l, false, 8.5) <= 60; }), "harter Umbruch");
  var w = ABGLISTE._umbrechen("ein paar Worte mit Leerzeichen", false, 8.5, 50);
  ok(w.every(function (l) { return !/^ | $/.test(l); }), "keine Leerzeichen am Zeilenrand");
})();
var ji = ABGLISTE._jpegInfo(LOGO.jpeg);
ok(ji && ji.w === 160 && ji.h === 56 && ji.kanaele === 3, "Test-JPEG wird erkannt (160x56, RGB)");

// ---------- Fälle ----------
var KOPF1 = ["Datei", "Art", "Abgabe", "Version hier", "Abgegeben am", "Stand Planer", "Ordner", "Bemerkung"];

fall("klein-mit-logo", kleineDaten(LOGO), function (i) {
  ok(i.seiten === 2, "klein: genau 2 Seiten");
  ok(/\/Subtype \/Image \/Width 160 \/Height 56 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode/.test(i.roh), "klein: Logo als DCTDecode eingebettet");
  ok((i.roh.match(/\/Im1 Do/g) || []).length === 2, "klein: Logo auf jeder Seite");
  ok(i.text.indexOf("Kein Logo") < 0, "klein: kein Hinweis «Kein Logo»");
  ["Abgabeliste · LuHae Los Mitte · UA", "Empfänger: 03_Unternehmer", "Aktueller Stand", "eine Zeile je Datei: was jetzt gilt",
    "Verlauf", "eine Zeile je Abgabe, neuste zuoberst", "Stand 10.12.2026 09:07 · wird bei jeder Abgabe automatisch neu erstellt",
    "Seite 1 von 2", "Seite 2 von 2", "LHM_TRA_Tragwerk_UG.ifc", "Abgabe 3 – Rohbau", "V2", "Version 9", "03.11.2026", "03.11.2026 14:05",
    "Türliste_Übersicht.xlsx", "03_Unternehmer/Pläne", "Maße geprüft «Änderung Böden»", "Erstabgabe"
  ].concat(KOPF1).forEach(function (w) { enthaelt(i, w, "klein"); });
  ok(i.text.indexOf("→") < 0 && i.text.indexOf("-> bitte") >= 0, "klein: Pfeil ersetzt");
  // Reihenfolge wie geliefert
  ok(i.text.indexOf("LHM_TRA_Tragwerk_UG.ifc") < i.text.indexOf("LHM_ARC_Grundriss_EG_1-50.pdf") &&
    i.text.indexOf("LHM_ARC_Grundriss_EG_1-50.pdf") < i.text.indexOf("Türliste"), "klein: Reihenfolge wie geliefert");
  // Kopf und Fuss auf jeder Seite
  ok(i.teile.filter(function (t) { return t.indexOf("Abgabeliste ·") === 0; }).length === 2, "klein: Kopf auf jeder Seite");
  ok(i.teile.filter(function (t) { return t.indexOf("Stand 10.12.2026") === 0; }).length === 2, "klein: Fuss auf jeder Seite");
  png(i.datei, 1, path.join(AUS, "klein-mit-logo-s1.png"));
  png(i.datei, 2, path.join(AUS, "klein-mit-logo-s2.png"));
});

fall("ohne-logo", kleineDaten(null), function (i) {
  ok(i.roh.indexOf("/XObject") < 0, "ohne Logo: kein Bildobjekt");
  ok(i.teile.filter(function (t) { return t === "Kein Logo hinterlegt (Einstellungen › Logo)"; }).length === 1, "ohne Logo: Hinweis genau einmal");
  enthaelt(i, "Kein Logo hinterlegt (Einstellungen › Logo)", "ohne Logo");
  if (i.ptext != null) ok(i.ptext.split("\f")[0].indexOf("Kein Logo hinterlegt") >= 0 && i.ptext.split("\f")[1].indexOf("Kein Logo") < 0, "ohne Logo: Hinweis nur auf Seite 1");
  png(i.datei, 1, path.join(AUS, "ohne-logo-s1.png"));
});

fall("leer", { projekt: "Leeres Projekt", empfaenger: "03_Unternehmer", stand: T0, logo: null, aktuell: [], verlauf: [] }, function (i) {
  ok(i.seiten === 2, "leer: 2 Seiten");
  ok(i.teile.filter(function (t) { return t === "Noch keine Abgaben."; }).length === 2, "leer: «Noch keine Abgaben.» in beiden Teilen");
  png(i.datei, 1, path.join(AUS, "leer-s1.png"));
});

fall("gross-300", grosseDaten(), function (i) {
  ok(i.seiten >= 10, "gross: mehrere Seiten (" + i.seiten + ")");
  var kopfzeilen = i.teile.filter(function (t) { return t === "Stand Planer"; }).length;
  ok(kopfzeilen === i.seiten, "gross: Tabellenkopf auf jeder Seite (" + kopfzeilen + "/" + i.seiten + ")");
  ok(i.teile.filter(function (t) { return t === "Aktueller Stand"; }).length + i.teile.filter(function (t) { return t === "Verlauf"; }).length === i.seiten, "gross: Abschnittstitel auf jeder Seite");
  // jede der 300 Zeilen kommt in beiden Teilen vor
  var fehlt = 0;
  for (var n = 0; n < 300; n++) {
    if (n % 17 === 0) continue;
    var name = "LHM_" + ARTEN[n % 4].toUpperCase().substr(0, 3) + "_Bauteil_" + ("00" + n).slice(-3);
    if (i.teile.filter(function (t) { return t.indexOf(name) === 0; }).length !== 2) fehlt++;
  }
  ok(fehlt === 0, "gross: alle Zeilen je zweimal vorhanden (fehlend: " + fehlt + ")");
  enthaelt(i, "Verlauf 297: nachgeführt", "gross");
  // Verlauf beginnt auf neuer Seite
  if (i.ptext != null) {
    var seiten = i.ptext.split("\f").filter(function (s) { return s.trim(); });
    var ersteV = -1;
    seiten.forEach(function (s, k) { if (ersteV < 0 && /^\s*Verlauf\s/m.test(s)) ersteV = k; });
    ok(ersteV > 0 && seiten[ersteV].indexOf("eine Zeile je Abgabe, neuste zuoberst") >= 0 && seiten[ersteV].indexOf("Aktueller Stand") < 0, "gross: Verlauf beginnt auf neuer Seite (" + (ersteV + 1) + ")");
    png(i.datei, 1, path.join(AUS, "gross-300-s1.png"));
    png(i.datei, ersteV + 1, path.join(AUS, "gross-300-verlauf.png"));
    png(i.datei, i.seiten, path.join(AUS, "gross-300-letzte.png"));
  }
  // nichts ragt unter den Fuss: kleinste y-Koordinate von Tabellentext
  var re = /\/F1 8\.5 Tf [\d.]+ ([\d.]+) Td/g, m, minY = 999;
  while ((m = re.exec(i.roh))) minY = Math.min(minY, +m[1]);
  ok(minY > 46, "gross: Tabellentext bleibt über der Fusszeile (min y = " + minY + ")");
});

fall("lange-namen", langeNamen(), function (i) {
  ok(i.seiten === 2, "lang: 2 Seiten");
  ok(i.text.replace(/\n/g, "").indexOf("Fachmodell_Tragwerk_Untergeschoss-2_bis_Dachgeschoss_inklusive_Aussparungen_und_Einlagen_Revision-C_2026-11-03_freigegeben_durch_Bauleitung.ifc") >= 0, "lang: Dateiname vollständig (über Zeilen verteilt)");
  ok(i.text.replace(/\n/g, "").indexOf("OhneTrennzeichenSehrLang11.pdf") >= 0, "lang: hart umbrochener Name vollständig");
  enthaelt(i, "(Klammern) \\Backslash\\ [eckig].pdf", "lang");
  enthaelt(i, "„Zitat“ -> Pfeil,", "lang");
  enthaelt(i, "Sonderzeichen € …", "lang");
  ok(i.text.indexOf("?? und ?") >= 0, "lang: CJK/Emoji durch ? ersetzt");
  ok(i.teile.some(function (t) { return t.indexOf("Abgabeliste · Sehr langer") === 0 && /…$/.test(t); }), "lang: Kopfzeile gekürzt");
  // keine Textzeile ragt rechts über den Satzspiegel hinaus
  var re = /\/(F[12]) ([\d.]+) Tf ([\d.]+) [\d.]+ Td \(((?:\\.|[^\\()])*)\) Tj/g, m, maxR = 0;
  while ((m = re.exec(i.roh))) {
    var b = ABGLISTE._breite(m[4].replace(/\\(.)/g, "$1"), m[1] === "F2", +m[2]);
    maxR = Math.max(maxR, +m[3] + b);
  }
  ok(maxR <= 841.89 - 40 + 0.01, "lang: kein Text über den rechten Rand (max x = " + maxR.toFixed(1) + ")");
  png(i.datei, 1, path.join(AUS, "lange-namen-s1.png"));
  png(i.datei, 2, path.join(AUS, "lange-namen-s2.png"));
});

// Robustheit: fehlende Felder, kaputtes Logo
fall("robust", { logo: { jpeg: new Uint8Array([1, 2, 3]), w: 10, h: 10 }, aktuell: [{}, null, { datei: 42 }] }, function (i) {
  ok(i.roh.indexOf("/XObject") < 0, "robust: ungültiges JPEG wird ignoriert");
  ok(i.text.indexOf("Kein Logo hinterlegt") >= 0, "robust: Hinweis bei ungültigem Logo");
  ok(i.text.indexOf("undefined") < 0 && i.text.indexOf("null") < 0 && i.text.indexOf("NaN") < 0, "robust: kein undefined/null/NaN im Text");
});

// Als Browser-Global verfügbar
ok(globalThis.ABGLISTE === ABGLISTE && typeof globalThis.ABGLISTE.build === "function", "globales ABGLISTE vorhanden");

if (!POPPLER_TEXT || !POPPLER_BILD) console.log("Hinweis: poppler (pdftotext/pdftoppm) fehlt – Darstellungsprüfung übersprungen.");
console.log("\n" + (geprueft - fehler) + "/" + geprueft + " Prüfungen bestanden" + (fehler ? " – " + fehler + " FEHLER" : ""));
process.exit(fehler ? 1 : 0);
