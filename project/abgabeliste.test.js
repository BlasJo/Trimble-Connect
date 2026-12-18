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
var ABG = ["Vorabzug", "Ausführung", "Index A", "Index B", "Index C", "Index D", "Index E", "Index F"];
function spalten(n) { return ABG.slice(0, n).map(function (a) { return { termin: a + " an UN bis", geliefert: a + " ausgeliefert am" }; }); }
function Z(datei, beschrieb, buero, gelb, termine, geliefert) { return { datei: datei, beschrieb: beschrieb, buero: buero, gelb: gelb, termine: termine, geliefert: geliefert }; }
function basis(logo, n) {
  return {
    projekt: "LuHae Los Mitte · UA", titel: "6-Streifen-Ausbau Luterbach - Härkingen, Los Mitte", untertitel: "Inhaltsverzeichnis Abgaben an Unternehmer – Stand 18.12.2026",
    kopf1: "6-Streifen-Ausbau Luterbach - Härkingen, Los Mitte", kopf2: ABG.slice(0, n).join(" / "), boxMitte: "Externe Termine", boxRechts: "Daten Lieferungen",
    fussFett: "LuHae Los Mitte", fussText: "erstellt mit «Prüfung & Freigabe»", fussDatei: "Modellplan_LosMitte.xlsx", stand: new Date(2026, 11, 18, 9, 7),
    logo: logo, spalten: spalten(n), objekte: []
  };
}
function kleineDaten(logo) {
  var d = basis(logo, 3);
  d.objekte = [
    { titel: "TESTA – Testobjekt A", gruppen: [
      { titel: "Modelle", zeilen: [
        Z("TESTA_K_BET_GES.ifc", "Betonmodell Gesamt", "B+S", true, ["10.12.2026", "18.12.2026", ""], ["", "18.12.2026", ""]),
        Z("TESTA_GM_WLB_GES.ifc", "Werkleitungen Bestand", "B+S", true, ["10.12.2026", "18.12.2026", ""], ["14.12.2026", "18.12.2026", ""]),
        Z("TESTA_GM_ENT_GES.ifc", "Entwässerung", "B+S", false, ["30.11.2026", "30.04.2027", ""], ["vor 01.12.2026", "", ""]),
        Z("TESTA_T-U_STR_GES.ifc", "Strassenbau", "Partner AG", false, ["", "30.06.2027", ""], ["", "", ""])] },
      { titel: "Pläne", zeilen: [Z("TESTA_P_001_Grundriss.pdf / .dwg / .abs", "Grundriss Übersicht", "B+S", true, ["", "18.12.2026", ""], ["", "18.12.2026", ""])] }] },
    { titel: "TESTB – Testobjekt B", gruppen: [
      { titel: "Listen und Dokumente", zeilen: [Z("TESTB_Türliste_Übersicht.xlsx", "Türliste «Änderung Böden»", "Müller & Söhne", false, ["", "01.02.2027", "01.03.2027"], ["", "", ""])] }] }
  ];
  return d;
}
var ARTEN = ["Modelle", "Pläne", "Listen und Dokumente"];
function grosseDaten() {
  var d = basis(LOGO, 2), g = ARTEN.map(function (t) { return { titel: t, zeilen: [] }; });
  for (var i = 0; i < 300; i++) {
    var lang = i % 17 === 0;
    var datei = lang
      ? "LHM_GEB-A_Fachmodell-Gebäudetechnik_Lüftung_Heizung_Kälte_Sanitär_Koordination_Untergeschoss-bis-Dachgeschoss_Revision-" + i + "_freigegeben.ifc"
      : "LHM_Bauteil_" + ("00" + i).slice(-3) + ".ifc";
    g[i % 3].zeilen.push(Z(datei, i % 9 === 0 ? "Zeile " + i + ": Änderungen gemäss Besprechung, grössere Aussparungen in Achse C–F berücksichtigt" : "Bauteil " + i, "B+S", i % 5 === 0,
      ["10.12.2026", "18.12.2026"], [i % 4 ? "14.12.2026" : "", i % 5 === 0 ? "18.12.2026" : ""]));
  }
  d.objekte = [{ titel: "LHM – Los Mitte", gruppen: g }];
  return d;
}
function langeNamen() {
  var d = kleineDaten(LOGO);
  d.kopf1 = d.titel = d.fussFett = "Sehr langer Projektname der eigentlich viel zu lang ist für die Kopfzeile und deshalb gekürzt werden muss · Teilprojekt Erweiterung Süd · Unterabschnitt";
  var ohneTrenner = "";
  for (var i = 0; i < 12; i++) ohneTrenner += "OhneTrennzeichenSehrLang" + i;
  d.objekte = [{ titel: "LANG – Objekt mit Sonderzeichen € … „Zitat“ → Pfeil", gruppen: [{ titel: "Pläne", zeilen: [
    Z("Projekt_Los-Mitte/Unterordner_A/Fachmodell_Tragwerk_Untergeschoss-2_bis_Dachgeschoss_inklusive_Aussparungen_und_Einlagen_Revision-C_2026-11-03_freigegeben_durch_Bauleitung.ifc", "Mehrzeiliger Beschrieb:\nZeile zwei mit 中文 und 😀", "Ingenieurbüro mit sehr langem Namen AG", false, ["10.12.2026", "", ""], ["", "", ""]),
    Z(ohneTrenner + ".pdf", "harter Umbruch ohne Trennzeichen", "B+S", true, ["", "", ""], ["", "", ""]),
    Z("(Klammern) \\Backslash\\ [eckig].pdf", null, undefined, false, [null], [])] }] }];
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
  ok(seiten === count && seiten >= 1, name + ": /Count (" + count + ") = Anzahl Seitenobjekte (" + seiten + ")");
  for (var n = 1; n <= seiten; n++) {
    if (s.indexOf("(Seite " + n + " / " + seiten + ")") < 0) { ok(false, name + ": Fusszeile «Seite " + n + " / " + seiten + "» fehlt"); break; }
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
var SH = 595.28, RECHTS = 799.2;
// Alle Textstücke mit Farbe, Schrift, Grösse und Lage
function plaetze(roh) {
  var re = /([\d.]+) ([\d.]+) ([\d.]+) rg BT \/(F[12]) ([\d.]+) Tf ([\d.-]+) ([\d.-]+) Td \(((?:\\.|[^\\()])*)\) Tj ET/g, m, aus = [];
  var dec = new TextDecoder("windows-1252");
  while ((m = re.exec(roh))) {
    var ws = m[8].replace(/\\(.)/g, "$1");
    aus.push({ farbe: m[1] + " " + m[2] + " " + m[3], fett: m[4] === "F2", gr: +m[5], x: +m[6], y: +m[7], ws: ws, t: dec.decode(Buffer.from(ws, "latin1")),
      r: +m[6] + ABGLISTE._breite(ws, m[4] === "F2", +m[5]) });
  }
  return aus;
}
function fuellungen(roh, farbe) { return (roh.match(new RegExp(farbe.replace(/\./g, "\\.") + " rg [\\d.]+ [\\d.]+ [\\d.]+ [\\d.]+ re f", "g")) || []).length; }
var GELB = "1 1 0", GRAU = "0.85 0.85 0.85", BLAU = "0 0 1";

// Geometrie: Blöcke überlappen nicht, enden rechts bei 793.14, Datumsspalten gleich breit, Mindestgrössen
(function () {
  console.log("• Geometrie");
  for (var n = 0; n <= 10; n++) {
    var g = ABGLISTE._geometrie(n), k = Math.max(1, n);
    ok(g.M.length === k + 1 && g.R.length === k + 1, "n=" + n + ": Spaltenzahl");
    ok(g.L[0] === 47.84 && g.L[0] < g.L[1] && g.L[1] < g.L[2] && g.L[2] < g.L[3] && g.L[3] < g.M[0] && g.M[k] < g.R[0], "n=" + n + ": Blöcke in Reihenfolge ohne Überlappung");
    ok(Math.abs(g.R[k] - 793.14) < 0.01, "n=" + n + ": rechter Block endet bei 793.14");
    ok(g.fs <= 4.7 && g.fs >= 2.5, "n=" + n + ": Schrift zwischen 2.5 und 4.7 (" + g.fs.toFixed(2) + ")");
    if (n <= 6) ok(g.fs >= 3.6, "n=" + n + ": bis 6 Abgaben Schrift mindestens 3.6");
    if (n <= 3) ok(g.fs === 4.7 && g.L[3] - g.L[0] >= 350, "n=" + n + ": bis 3 Abgaben Schrift wie im Tool und linker Block mindestens 350 pt (" + (g.L[3] - g.L[0]).toFixed(1) + ")");
    if (n <= 5) ok(g.L[3] - g.L[0] >= 249.9, "n=" + n + ": linker Block mindestens 250 pt");
    ok(ABGLISTE._breite(ABGLISTE._win("vor 30.11.2026"), false, g.fs) <= g.D - 2 + 0.01 || n > 8, "n=" + n + ": «vor 30.11.2026» passt in die Datumsspalte");
  }
})();

fall("klein-mit-logo", kleineDaten(LOGO), function (i) {
  var pl = plaetze(i.roh);
  ok(i.seiten === 2, "klein: neue Seite je Objekt (2 Seiten)");
  ok(/\/Subtype \/Image \/Width 160 \/Height 56 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode/.test(i.roh), "klein: Logo als DCTDecode eingebettet");
  ok((i.roh.match(/\/Im1 Do/g) || []).length === 2, "klein: Logo auf jeder Seite");
  ["6-Streifen-Ausbau Luterbach - Härkingen, Los Mitte", "Inhaltsverzeichnis Abgaben an Unternehmer – Stand 18.12.2026", "Vorabzug / Ausführung / Index A",
    "Externe Termine", "Daten Lieferungen", "TESTA – Testobjekt A", "TESTB – Testobjekt B", "Modelle", "Pläne", "Listen und Dokumente",
    "Dateiname", "Beschrieb", "Verantwortlich", "(Büro)", "TESTA_K_BET_GES.ifc", "Betonmodell Gesamt", "Partner AG", "Entwässerung", "vor 01.12.2026", "30.04.2027",
    "TESTA_P_001_Grundriss.pdf / .dwg / .abs", "TESTB_Türliste_Übersicht.xlsx", "Türliste «Änderung Böden»", "Müller & Söhne",
    "LuHae Los Mitte", ", erstellt mit «Prüfung & Freigabe»", "Seite 1 / 2", "Seite 2 / 2", "Modellplan_LosMitte.xlsx"
  ].forEach(function (w) { enthaelt(i, w, "klein"); });
  var kopf = i.teile.join(" ");
  ["Vorabzug", "an UN bis", "Ausführung", "Index A", "ausgeliefert"].forEach(function (w) { ok(kopf.indexOf(w) >= 0, "klein: Spaltenkopf enthält «" + w + "»"); });
  // Kopf auf jeder Seite
  ok(i.teile.filter(function (t) { return t === "Dateiname"; }).length === 2, "klein: Tabellenkopf auf jeder Seite");
  ok(i.teile.filter(function (t) { return t === "Externe Termine"; }).length === 2 && i.teile.filter(function (t) { return t === "Daten Lieferungen"; }).length === 2, "klein: Kästen auf jeder Seite");
  ok(i.teile.filter(function (t) { return t === "6-Streifen-Ausbau Luterbach - Härkingen, Los Mitte"; }).length === 4, "klein: Titel und Kopfzeile auf jeder Seite");
  // gelb / grau
  ok(fuellungen(i.roh, GELB) === 3, "klein: 3 Zeilen gelb (" + fuellungen(i.roh, GELB) + ")");
  ok(fuellungen(i.roh, GRAU) === 3, "klein: 3 Zeilen grau (" + fuellungen(i.roh, GRAU) + ")");
  // Termine blau, Lieferdaten schwarz
  var blau = pl.filter(function (p) { return p.farbe === BLAU; }).map(function (p) { return p.t; });
  ok(blau.length === 10 && blau.every(function (t) { return /^\d\d\.\d\d\.\d{4}$/.test(t); }), "klein: Termine blau (" + blau.length + ")");
  ok(pl.filter(function (p) { return p.t === "vor 01.12.2026"; })[0].farbe === "0 0 0", "klein: Lieferdatum schwarz");
  // Kastentexte farbig
  ok(pl.filter(function (p) { return p.t === "Externe Termine"; })[0].farbe === "0 0.69 0.31", "klein: «Externe Termine» grün");
  ok(pl.filter(function (p) { return p.t === "Daten Lieferungen"; })[0].farbe === "1 0 0", "klein: «Daten Lieferungen» rot");
  // Reihenfolge und Seiten
  if (i.ptext != null) {
    var s = i.ptext.split("\f");
    ok(s[0].indexOf("TESTA – Testobjekt A") >= 0 && s[0].indexOf("TESTB") < 0 && s[1].indexOf("TESTB – Testobjekt B") >= 0, "klein: Objekt B auf eigener Seite");
    ok(s[0].indexOf("Modelle") < s[0].indexOf("Pläne") && s[0].indexOf("TESTA_K_BET_GES.ifc") < s[0].indexOf("TESTA_T-U_STR_GES.ifc"), "klein: Reihenfolge Art und Zeilen wie geliefert");
  }
  // gleiche Zeile: Termin und Lieferdatum auf derselben Grundlinie wie der Dateiname
  var bet = pl.filter(function (p) { return p.t === "TESTA_GM_WLB_GES.ifc"; })[0], zeile = pl.filter(function (p) { return Math.abs(p.y - bet.y) < 0.01; }).map(function (p) { return p.t; });
  ok(zeile.join("|") === "TESTA_GM_WLB_GES.ifc|Werkleitungen Bestand|B+S|10.12.2026|14.12.2026|18.12.2026|18.12.2026", "klein: Zeile vollständig auf einer Linie: " + zeile.join("|"));
  png(i.datei, 1, path.join(AUS, "klein-mit-logo-s1.png"));
  png(i.datei, 2, path.join(AUS, "klein-mit-logo-s2.png"));
});

fall("ohne-logo", kleineDaten(null), function (i) {
  ok(i.roh.indexOf("/XObject") < 0, "ohne Logo: kein Bildobjekt");
  ok(i.text.indexOf("Kein Logo") < 0, "ohne Logo: kein Hinweistext");
});

fall("leer", Object.assign(basis(null, 2), { objekte: [] }), function (i) {
  ok(i.seiten === 1, "leer: 1 Seite");
  enthaelt(i, "Keine Dokumente mit Abgaben an diesen Empfänger.", "leer");
  ok(i.teile.indexOf("Dateiname") >= 0, "leer: Tabellenkopf vorhanden");
  png(i.datei, 1, path.join(AUS, "leer-s1.png"));
});

fall("gross-300", grosseDaten(), function (i) {
  var pl = plaetze(i.roh);
  ok(i.seiten >= 4, "gross: mehrere Seiten (" + i.seiten + ")");
  ok(i.teile.filter(function (t) { return t === "Dateiname"; }).length === i.seiten, "gross: Tabellenkopf auf jeder Seite");
  ok(i.teile.filter(function (t) { return t === "LHM – Los Mitte (Fortsetzung)"; }).length === i.seiten - 1, "gross: Objekttitel mit «Fortsetzung» auf Folgeseiten");
  ok(i.teile.filter(function (t) { return / \(Fortsetzung\)$/.test(t) && ARTEN.some(function (a) { return t === a + " (Fortsetzung)"; }); }).length >= i.seiten - 2, "gross: Gruppentitel wiederholt");
  ARTEN.forEach(function (a) { ok(i.teile.indexOf(a) >= 0, "gross: Gruppe «" + a + "»"); });
  var fehlt = 0;
  for (var n = 0; n < 300; n++) { if (n % 17 === 0) continue; if (i.teile.filter(function (t) { return t === "LHM_Bauteil_" + ("00" + n).slice(-3) + ".ifc"; }).length !== 1) fehlt++; }
  ok(fehlt === 0, "gross: alle Zeilen genau einmal (fehlend: " + fehlt + ")");
  enthaelt(i, "Zeile 297: Änderungen gemäss", "gross");
  ok(fuellungen(i.roh, GELB) === 60 && fuellungen(i.roh, GRAU) === 240, "gross: 60 gelb, 240 grau");
  // nichts ragt in die Fusszeile: Tabellentext liegt über 595.28 - 548
  var tief = pl.filter(function (p) { return p.y > 32 && p.y < SH - 548; });
  ok(tief.length === 0, "gross: kein Tabellentext unter der Tabellenkante (" + tief.map(function (p) { return p.t + "@" + p.y; }).slice(0, 3).join(", ") + ")");
  ok(pl.every(function (p) { return p.r <= RECHTS + 0.01; }), "gross: kein Text über den rechten Rand");
  png(i.datei, 1, path.join(AUS, "gross-300-s1.png"));
  png(i.datei, 2, path.join(AUS, "gross-300-s2.png"));
  png(i.datei, i.seiten, path.join(AUS, "gross-300-letzte.png"));
});

[1, 5, 8].forEach(function (n) {
  var d = kleineDaten(LOGO); d.spalten = spalten(n); d.kopf2 = ABG.slice(0, n).join(" / ");
  d.objekte.forEach(function (o) { o.gruppen.forEach(function (g) { g.zeilen.forEach(function (z) {
    z.termine = ABG.slice(0, n).map(function (a, k) { return "0" + (k + 1) + ".02.2027"; }); z.geliefert = ABG.slice(0, n).map(function (a, k) { return k % 2 ? "vor 30.11.2026" : "18.12.2026"; }); }); }); });
  fall("abgaben-" + n, d, function (i) {
    var pl = plaetze(i.roh), g = ABGLISTE._geometrie(n);
    ok(pl.every(function (p) { return p.r <= RECHTS + 0.01 && p.x >= 42; }), "abgaben-" + n + ": kein Text über den Rand");
    // Datumswerte liegen ganz in ihrer Spalte
    var aus = 0;
    pl.forEach(function (p) {
      if (!/^(vor )?\d\d\.\d\d\.\d{4}$/.test(p.t) || p.y < 30) return;
      var xs = g.M.concat(g.R), drin = false;
      for (var k = 0; k < xs.length - 1; k++) if (p.x >= xs[k] && p.r <= xs[k + 1]) drin = true;
      if (!drin) aus++;
    });
    ok(aus === 0, "abgaben-" + n + ": alle Daten innerhalb ihrer Spalte (ausserhalb: " + aus + ")");
    ok(pl.filter(function (p) { return p.farbe === BLAU; }).length === 6 * n, "abgaben-" + n + ": " + 6 * n + " Termine");
    var titel = pl.filter(function (p) { return p.fett && p.gr === 8.2; })[0];
    ok(titel && titel.r <= g.M[0], "abgaben-" + n + ": Titel endet vor dem Kasten «Externe Termine»");
    ok(i.teile.join(" ").indexOf(ABG[n - 1]) >= 0, "abgaben-" + n + ": letzte Abgabe im Kopf");
    png(i.datei, 1, path.join(AUS, "abgaben-" + n + "-s1.png"));
  });
});

fall("lange-namen", langeNamen(), function (i) {
  var pl = plaetze(i.roh);
  ok(i.seiten === 1, "lang: 1 Seite");
  ok(i.text.replace(/\n/g, "").indexOf("Fachmodell_Tragwerk_Untergeschoss-2_bis_Dachgeschoss_inklusive_Aussparungen_und_Einlagen_Revision-C_2026-11-03_freigegeben_durch_Bauleitung.ifc") >= 0, "lang: Dateiname vollständig (über Zeilen verteilt)");
  ok(i.text.replace(/\n/g, "").indexOf("OhneTrennzeichenSehrLang11.pdf") >= 0, "lang: hart umbrochener Name vollständig");
  enthaelt(i, "(Klammern) \\Backslash\\ [eckig].pdf", "lang");
  enthaelt(i, "„Zitat“ -> Pfeil", "lang");
  enthaelt(i, "Sonderzeichen € …", "lang");
  enthaelt(i, "Zeile zwei mit ?? und ?", "lang");
  ok(i.teile.some(function (t) { return t.indexOf("Sehr langer") === 0 && /…$/.test(t); }), "lang: Titel/Kopfzeile gekürzt");
  ok(pl.every(function (p) { return p.r <= RECHTS + 0.01; }), "lang: kein Text über den rechten Rand");
  var g = ABGLISTE._geometrie(3), name = pl.filter(function (p) { return p.y > 30 && p.y < SH - 120 && p.x < g.L[1]; });
  ok(name.every(function (p) { return p.r <= g.L[1]; }), "lang: Dateiname bleibt in seiner Spalte");
  ok(i.text.indexOf("undefined") < 0 && i.text.indexOf("null") < 0, "lang: fehlende Werte bleiben leer");
  png(i.datei, 1, path.join(AUS, "lange-namen-s1.png"));
});

// Robustheit: fehlende Felder, kaputtes Logo
fall("robust", { logo: { jpeg: new Uint8Array([1, 2, 3]), w: 10, h: 10 }, spalten: [null, { termin: "T" }], objekte: [null, { gruppen: [null, { zeilen: [{}, null, { datei: 42, termine: [5] }] }] }] }, function (i) {
  ok(i.roh.indexOf("/XObject") < 0, "robust: ungültiges JPEG wird ignoriert");
  ok(i.seiten === 1, "robust: 1 Seite");
  ok(i.text.indexOf("undefined") < 0 && i.text.indexOf("null") < 0 && i.text.indexOf("NaN") < 0, "robust: kein undefined/null/NaN im Text");
  ok(i.teile.indexOf("42") >= 0, "robust: Zahl als Dateiname");
  ok(i.teile.indexOf("01.01.1970") >= 0, "robust: Zahl als Termin wird als Datum gelesen");
});

// Als Browser-Global verfügbar
ok(globalThis.ABGLISTE === ABGLISTE && typeof globalThis.ABGLISTE.build === "function", "globales ABGLISTE vorhanden");

if (!POPPLER_TEXT || !POPPLER_BILD) console.log("Hinweis: poppler (pdftotext/pdftoppm) fehlt – Darstellungsprüfung übersprungen.");
console.log("\n" + (geprueft - fehler) + "/" + geprueft + " Prüfungen bestanden" + (fehler ? " – " + fehler + " FEHLER" : ""));
process.exit(fehler ? 1 : 0);
