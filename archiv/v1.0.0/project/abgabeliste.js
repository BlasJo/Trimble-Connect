/* Abgabeliste.pdf – erzeugt ohne fremde Bibliotheken ein PDF 1.4 (A4 quer) im Layout des HTML-Tools «Modelllieferliste».
 * Global: ABGLISTE.build(daten) -> Uint8Array. Läuft im Browser und in Node.
 * daten: { projekt, titel, untertitel, kopf1, kopf2, boxMitte, boxRechts, fussFett, fussText, fussDatei, stand, logo: { jpeg },
 *   spalten: [{ termin: "Vorabzug an UN bis", geliefert: "Vorabzug ausgeliefert am" }],
 *   objekte: [{ titel, gruppen: [{ titel, zeilen: [{ datei, beschrieb, buero, gelb, termine: [..], geliefert: [..] }] }] }] } */
(function (root) {
  "use strict";

  // ---------- Helvetica-Breiten (AFM, WinAnsi 32–255, 1/1000 em) ----------
  var W_NORMAL = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 0,
    556, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
    0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667,
    278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500
  ];
  var W_FETT = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 0,
    556, 0, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
    0, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 0, 500, 667,
    278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
    611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556
  ];

  // Unicode -> WinAnsi für den Bereich 128–159 (CP1252)
  var CP1252 = {
    0x20AC: 128, 0x201A: 130, 0x0192: 131, 0x201E: 132, 0x2026: 133, 0x2020: 134,
    0x2021: 135, 0x02C6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140,
    0x017D: 142, 0x2018: 145, 0x2019: 146, 0x201C: 147, 0x201D: 148, 0x2022: 149,
    0x2013: 150, 0x2014: 151, 0x02DC: 152, 0x2122: 153, 0x0161: 154, 0x203A: 155,
    0x0153: 156, 0x017E: 158, 0x0178: 159
  };
  // Ersatz für Zeichen, die WinAnsi nicht kennt
  var ERSATZ = {
    0x2192: "->", 0x2190: "<-", 0x21D2: "=>", 0x2194: "<->", 0x2212: "-", 0x2010: "-",
    0x2011: "-", 0x2012: "-", 0x2015: "-", 0x2265: ">=", 0x2264: "<=", 0x2260: "!=",
    0x202F: " ", 0x2009: " ", 0x2002: " ", 0x2003: " ", 0x200A: " ",
    0x200B: "", 0x200C: "", 0x200D: "", 0xFEFF: "", 0x00AD: "", 0x2032: "'", 0x2033: "\""
  };

  // Beliebiger Text -> "Byte-String" in WinAnsi (jedes Zeichen = 1 Byte)
  function win(text) {
    var s = text == null ? "" : String(text);
    if (s.normalize) s = s.normalize("NFC");
    var aus = "";
    for (var i = 0; i < s.length; i++) {
      var c = s.codePointAt ? s.codePointAt(i) : s.charCodeAt(i);
      if (c > 0xFFFF) i++;
      if (c === 9 || c === 10 || c === 13) aus += " ";
      else if (c >= 32 && c <= 126) aus += String.fromCharCode(c);
      else if (c >= 160 && c <= 255) aus += String.fromCharCode(c);
      else if (CP1252[c]) aus += String.fromCharCode(CP1252[c]);
      else if (ERSATZ.hasOwnProperty(c)) aus += ERSATZ[c];
      else if (c < 32 || c === 127) aus += "";
      else aus += "?";
    }
    return aus;
  }

  // Breite eines WinAnsi-Strings in Punkt
  function breite(ws, fett, gr) {
    var t = fett ? W_FETT : W_NORMAL, sum = 0;
    for (var i = 0; i < ws.length; i++) {
      var c = ws.charCodeAt(i);
      sum += (c >= 32 && c <= 255 ? t[c - 32] : 0) || 0;
    }
    return sum * gr / 1000;
  }

  function ohneEndLeer(s) { return s.replace(/ +$/, ""); }

  // Umbruch: bevorzugt nach '_', '-', '/' und Leerzeichen, notfalls hart
  function umbrechen(text, fett, gr, maxB) {
    var zeilen = [];
    var abs = (text == null ? "" : String(text)).split(/\r?\n/);
    for (var a = 0; a < abs.length; a++) {
      var ws = win(abs[a]).replace(/^ +| +$/g, "");
      if (!ws) { if (abs.length > 1 && a > 0 && a < abs.length - 1) zeilen.push(""); continue; }
      var teile = ws.match(/[^ _\-\/]*[ _\-\/]+|[^ _\-\/]+/g) || [];
      var akt = "";
      for (var i = 0; i < teile.length; i++) {
        var t = teile[i];
        if (breite(ohneEndLeer(akt + t), fett, gr) <= maxB) { akt += t; continue; }
        if (akt) { zeilen.push(ohneEndLeer(akt)); akt = ""; }
        t = t.replace(/^ +/, "");
        // Teil allein zu breit: hart trennen
        while (t && breite(ohneEndLeer(t), fett, gr) > maxB) {
          var n = 1;
          while (n < t.length && breite(t.substr(0, n + 1), fett, gr) <= maxB) n++;
          zeilen.push(t.substr(0, n));
          t = t.substr(n);
        }
        akt = t;
      }
      if (ohneEndLeer(akt)) zeilen.push(ohneEndLeer(akt));
    }
    return zeilen.length ? zeilen : [""];
  }

  // Einzeilig kürzen mit Auslassungspunkten
  function kuerzen(ws, fett, gr, maxB) {
    if (breite(ws, fett, gr) <= maxB) return ws;
    var p = "\x85";
    while (ws.length > 1 && breite(ws + p, fett, gr) > maxB) ws = ws.substr(0, ws.length - 1);
    return ohneEndLeer(ws) + p;
  }

  // ---------- Datum (de-CH, lokale Zeit, fest formatiert) ----------
  function z2(n) { return (n < 10 ? "0" : "") + n; }
  function alsDatum(v) {
    if (v == null || v === "") return null;
    var d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  function datum(v) {
    var d = alsDatum(v);
    return d ? z2(d.getDate()) + "." + z2(d.getMonth() + 1) + "." + d.getFullYear() : "";
  }
  function datumZeit(v) {
    var d = alsDatum(v);
    return d ? datum(d) + " " + z2(d.getHours()) + ":" + z2(d.getMinutes()) : "";
  }

  // ---------- PDF-Hilfen ----------
  function f(n) { // Zahl kurz und ohne Exponent
    var s = (Math.round(n * 100) / 100).toFixed(2);
    return s.replace(/\.?0+$/, "") || "0";
  }
  function pdfStr(ws) { return "(" + ws.replace(/([\\()])/g, "\\$1") + ")"; }
  function pdfHexUtf16(text) { // für Metadaten (Titel)
    var s = "FEFF", t = String(text);
    for (var i = 0; i < t.length; i++) s += ("000" + t.charCodeAt(i).toString(16)).slice(-4).toUpperCase();
    return "<" + s + ">";
  }
  function bytes(bs) {
    var u = new Uint8Array(bs.length);
    for (var i = 0; i < bs.length; i++) u[i] = bs.charCodeAt(i) & 255;
    return u;
  }

  // JPEG-Kopf lesen: Breite, Höhe, Anzahl Farbkanäle (aus SOF-Marker)
  function jpegInfo(b) {
    if (!b || b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
    var i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xFF) { i++; continue; }
      var m = b[i + 1];
      if (m === 0xFF) { i++; continue; }
      if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
      var len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], kanaele: b[i + 9] };
      }
      if (m === 0xDA || len < 2) break;
      i += 2 + len;
    }
    return null;
  }

  // ---------- Layout ----------
  // Geometrie nach dem HTML-Tool «Modelllieferliste» (Vorlage Z407): pt, A4 quer, y von oben gemessen (umgerechnet beim Zeichnen).
  // Drei abgesetzte Blöcke: links Dateiname | Beschrieb | Verantwortlich (Büro), Mitte «Externe Termine» (je Abgabe ein Termin, blau),
  // rechts «Daten Lieferungen» (je Abgabe das Datum der Lieferung). Zeilen der aktuellen Lieferung links gelb, übrige grau.
  var SB = 841.89, SH = 595.28;
  var X0 = 47.84, X1 = 793.14, RECHTS = 799.2;            // Tabelle von X0 bis X1; Kopf- und Fusszeile rechtsbündig an RECHTS
  var LINKS_SOLL = 351.05, LINKS_MIN = 250, BUERO = 42.62;  // linker Block (Tool: 351), Spalte «Büro»
  var DAT_SOLL = 55.92, DAT_MAX = 72;                      // Datumsspalten (Tool: 55.92), alle gleich breit
  var LUECKE_LM = 39.12, LUECKE_MR = 19.59;                // Abstände zwischen den Blöcken (Tool)
  var FS = 4.7, FS_MIN = 3.6, FS_NOT = 2.5;                // Tabellenschrift (Tool: 4.7); verkleinert bei vielen Abgaben
  var KOPF_OBEN = 109, KOPF_H = 24.24, Y_OBJ = 103.2, MAX_Y = 548, LW = 0.6;
  var LOGO_X = 42.48, LOGO_Y = 22.68, LOGO_B = 248.04, LOGO_H = 22.92;
  var GRAU = [217, 217, 217], GELB = [255, 255, 0], BLAU = [0, 0, 255], GRUEN = [0, 176, 80], ROT = [255, 0, 0], SCHWARZ = [0, 0, 0], WEISS = [255, 255, 255];
  var MUSTER_DATUM = "vor 00.00.0000";                     // breitester Inhalt einer Datumsspalte

  // Spaltenkanten für n Abgaben: { L: [4 Kanten], M: [n+1], R: [n+1], fs, s (Massstab zur Tool-Schrift), D (Breite Datumsspalte) }
  function geometrie(n) {
    n = Math.max(1, n || 0);
    var k = 2 * n, total = X1 - X0, gLM = LUECKE_LM, gMR = LUECKE_MR, fs = FS;
    var em = breite(win(MUSTER_DATUM), false, 1), dmin = function (g) { return em * g + 4; };
    var avail = total - gLM - gMR, D = (avail - LINKS_SOLL) / k;
    if (D >= DAT_SOLL) D = Math.min(D, DAT_MAX);           // wenige Abgaben: Datumsspalten etwas breiter, Rest in den linken Block
    else {
      D = Math.min(DAT_SOLL, (avail - LINKS_MIN) / k);       // linker Block schrumpft bis LINKS_MIN
      if (D < dmin(FS)) {
        fs = Math.max(FS_MIN, (D - 4) / em);                 // Schrift verkleinern, bis das Datum passt
        if (D < dmin(fs)) {                                  // noch zu eng: Abstände verkleinern, linker Block bis 150
          gLM = 12; gMR = 8; avail = total - gLM - gMR;
          D = Math.min(DAT_SOLL, Math.max(dmin(fs), (avail - LINKS_MIN) / k));
          if (avail - k * D < 150) { D = Math.max(16, (avail - 150) / k); fs = Math.max(FS_NOT, Math.min(fs, (D - 4) / em)); }
        }
      }
    }
    var L = avail - k * D, s = fs / FS, buero = Math.min(BUERO * s, L * 0.2), rest = L - buero, i, x;
    var g = { L: [X0, X0 + rest * 0.605, X0 + rest, X0 + L], M: [], R: [], fs: fs, s: s, D: D };
    x = X0 + L + gLM; for (i = 0; i <= n; i++) g.M.push(x + i * D);
    x = g.M[n] + gMR; for (i = 0; i <= n; i++) g.R.push(x + i * D);
    return g;
  }

  function zelle(v) { return v == null ? "" : String(v); }
  function zelleDatum(v) { return typeof v === "number" || v instanceof Date ? datum(v) : zelle(v); }   // Termine: Zeit oder fertiger Text

  function build(daten) {
    daten = daten || {};
    var stand = alsDatum(daten.stand) || new Date();
    var logo = null;
    if (daten.logo && daten.logo.jpeg && daten.logo.jpeg.length) {
      var jb = daten.logo.jpeg instanceof Uint8Array ? daten.logo.jpeg : new Uint8Array(daten.logo.jpeg);
      var ji = jpegInfo(jb);
      if (ji && ji.w > 0 && ji.h > 0) logo = { jpeg: jb, w: ji.w, h: ji.h, kanaele: ji.kanaele };
    }
    var spalten = (daten.spalten || []).filter(Boolean);
    var G = geometrie(spalten.length), fs = G.fs, sk = G.s;
    var GAP_K = 6.15 * sk, GAP_Z = 5.6 * sk, ZH_MIN = 9.24 * sk, PAD_Z = 3.6 * sk;

    var seiten = [];   // je Seite ein Inhaltsstrom (Liste von Befehlen)
    var s = null;      // aktuelle Seite
    var y = 0;         // aktuelle Höhe (von oben)

    function farbe(c) { return f(c[0] / 255) + " " + f(c[1] / 255) + " " + f(c[2] / 255); }
    function text(x, t, ws, fett, gr, c) {
      if (!ws) return;
      s.push(farbe(c || SCHWARZ) + " rg BT /" + (fett ? "F2" : "F1") + " " + f(gr) + " Tf " + f(x) + " " + f(SH - t) + " Td " + pdfStr(ws) + " Tj ET");
    }
    function textMitte(cx, t, ws, fett, gr, c) { text(cx - breite(ws, fett, gr) / 2, t, ws, fett, gr, c); }
    function textRechts(xr, t, ws, fett, gr, c) { text(xr - breite(ws, fett, gr), t, ws, fett, gr, c); }
    function flaeche(x, t, b, h, c) { s.push(farbe(c) + " rg " + f(x) + " " + f(SH - t - h) + " " + f(b) + " " + f(h) + " re f"); }
    function rahmen(x, t, b, h, dicke, c) { s.push(f(dicke) + " w " + farbe(c || SCHWARZ) + " RG " + f(x) + " " + f(SH - t - h) + " " + f(b) + " " + f(h) + " re S"); }
    function linie(x1, t1, x2, t2, dicke) { s.push(f(dicke) + " w 0 0 0 RG " + f(x1) + " " + f(SH - t1) + " m " + f(x2) + " " + f(SH - t2) + " l S"); }
    // mehrere Zeilen senkrecht um cy zentriert (wie multiCentered im Tool)
    function zeilenMitte(zeilen, x, cy, fett, gr, gap, mitte, c) {
      var n = zeilen.length;
      for (var i = 0; i < n; i++) {
        var t = cy + 0.45 * gr + (i - (n - 1) / 2) * gap;
        if (mitte) textMitte(x, t, zeilen[i], fett, gr, c); else text(x, t, zeilen[i], fett, gr, c);
      }
    }

    // Tabellenkopf: Beschriftungen je Block
    var KOPF = {
      L: ["Dateiname", "Beschrieb", "Verantwortlich\n(Büro)"],
      M: spalten.map(function (sp) { return sp.termin || ""; }),
      R: spalten.map(function (sp) { return sp.geliefert || ""; })
    };
    var kopfZeilen = { L: [], M: [], R: [] }, kopfN = 1;
    ["L", "M", "R"].forEach(function (k) {
      var xs = G[k];
      for (var i = 0; i < xs.length - 1; i++) {
        var z = umbrechen(KOPF[k][i] || "", true, fs, xs[i + 1] - xs[i] - 2.2);
        kopfZeilen[k].push(z); if (z.length > kopfN) kopfN = z.length;
      }
    });
    var kopfH = Math.max(KOPF_H, kopfN * GAP_K + 5.8 * sk);
    var kopfUnten = KOPF_OBEN + kopfH;
    var maxZeilen = Math.max(1, Math.floor((MAX_Y - kopfUnten - 2 * ZH_MIN - PAD_Z) / GAP_Z));

    function seitenKopf(objTitel) {
      s = [];
      seiten.push(s);
      if (logo) {
        var k = Math.min(LOGO_B / logo.w, LOGO_H / logo.h), lb = logo.w * k, lh = logo.h * k;
        s.push("q " + f(lb) + " 0 0 " + f(lh) + " " + f(LOGO_X) + " " + f(SH - LOGO_Y - lh) + " cm /Im1 Do Q");
      }
      var kopfB = RECHTS - (LOGO_X + LOGO_B) - 20;
      textRechts(RECHTS, 29.5, kuerzen(win(daten.kopf1), false, 6.4, kopfB), false, 6.4);
      textRechts(RECHTS, 37.4, kuerzen(win(daten.kopf2), false, 6.4, kopfB), false, 6.4);
      text(49.5, 75.2, kuerzen(win(daten.titel), true, 8.2, G.M[0] - 49.5 - 8), true, 8.2);
      text(49.5, 87.1, kuerzen(win(daten.untertitel), false, 8.2, X1 - 49.5), false, 8.2);
      // Kästen über dem mittleren und dem rechten Block
      var mx0 = G.M[0], mx1 = G.M[G.M.length - 1], rx0 = G.R[0], rx1 = G.R[G.R.length - 1];
      rahmen(mx0, 65.82, mx1 - mx0, 11.64, 1.08, GRUEN);
      textMitte((mx0 + mx1) / 2, 74.54, kuerzen(win(daten.boxMitte || "Externe Termine"), true, 6.4, mx1 - mx0 - 4), true, 6.4, GRUEN);
      rahmen(rx0, 65.82, rx1 - rx0, 11.64, 1.08, ROT);
      textMitte((rx0 + rx1) / 2, 74.54, kuerzen(win(daten.boxRechts || "Daten Lieferungen"), true, 6.4, rx1 - rx0 - 4), true, 6.4, ROT);
      // Zwischentitel des Objekts
      if (objTitel) text(49.5, Y_OBJ, kuerzen(win(objTitel), true, 7, X1 - 49.5), true, 7);
      // Tabellenkopf
      var cy = KOPF_OBEN + kopfH / 2;
      ["L", "M", "R"].forEach(function (k) {
        var xs = G[k];
        for (var i = 0; i < xs.length - 1; i++) {
          if (k === "L" && i < 2) zeilenMitte(kopfZeilen[k][i], xs[i] + 1.1, cy, true, fs, GAP_K, false);
          else zeilenMitte(kopfZeilen[k][i], (xs[i] + xs[i + 1]) / 2, cy, true, fs, GAP_K, true);
        }
        rahmen(xs[0], KOPF_OBEN, xs[xs.length - 1] - xs[0], kopfH, LW);
        for (i = 1; i < xs.length - 1; i++) linie(xs[i], KOPF_OBEN, xs[i], kopfUnten, LW);
      });
      y = kopfUnten;
    }

    function rasterLinien(h) {
      [G.L, G.M, G.R].forEach(function (xs) {
        linie(xs[0], y + h, xs[xs.length - 1], y + h, LW);
        for (var i = 0; i < xs.length; i++) linie(xs[i], y, xs[i], y + h, LW);
      });
    }

    // Gruppenzeile («Modelle», «Pläne», …): fett im linken Block, ohne Füllung
    function gruppenZeile(titel) {
      var h = ZH_MIN;
      flaeche(G.L[0], y, G.L[3] - G.L[0], h, WEISS);
      text(G.L[0] + 1.1, y + h / 2 + 0.45 * fs, kuerzen(win(titel), true, fs, G.L[3] - G.L[0] - 2.2), true, fs);
      rasterLinien(h);
      y += h;
    }

    function zeileVorbereiten(z) {
      var wName = G.L[1] - G.L[0] - 2.2, wBes = G.L[2] - G.L[1] - 2.2;
      var nl = umbrechen(zelle(z.datei), false, fs, wName), bl = umbrechen(zelle(z.beschrieb), false, fs, wBes);
      if (nl.length > maxZeilen) { nl = nl.slice(0, maxZeilen); nl[maxZeilen - 1] = kuerzen(nl[maxZeilen - 1] + "\x85\x85\x85", false, fs, wName); }
      if (bl.length > maxZeilen) { bl = bl.slice(0, maxZeilen); bl[maxZeilen - 1] = kuerzen(bl[maxZeilen - 1] + "\x85\x85\x85", false, fs, wBes); }
      var n = Math.max(nl.length, bl.length, 1);
      return { nl: nl, bl: bl, h: Math.max(ZH_MIN, n * GAP_Z + PAD_Z) };
    }

    function datenZeile(z, v) {
      var h = v.h, cy = y + h / 2, i;
      flaeche(G.L[0], y, G.L[3] - G.L[0], h, z.gelb ? GELB : GRAU);
      zeilenMitte(v.nl, G.L[0] + 1.1, cy, false, fs, GAP_Z, false);
      zeilenMitte(v.bl, G.L[1] + 1.1, cy, false, fs, GAP_Z, false);
      textMitte((G.L[2] + G.L[3]) / 2, cy + 0.45 * fs, kuerzen(win(zelle(z.buero)), false, fs, G.L[3] - G.L[2] - 2.2), false, fs);
      for (i = 0; i < spalten.length; i++) {
        var tm = win(zelleDatum((z.termine || [])[i])), gl = win(zelleDatum((z.geliefert || [])[i]));
        textMitte((G.M[i] + G.M[i + 1]) / 2, cy + 0.45 * fs, kuerzen(tm, false, fs, G.D - 2), false, fs, BLAU);
        textMitte((G.R[i] + G.R[i + 1]) / 2, cy + 0.45 * fs, kuerzen(gl, false, fs, G.D - 2), false, fs);
      }
      rasterLinien(h);
      y += h;
    }

    var objekte = (daten.objekte || []).filter(function (o) { return o && (o.gruppen || []).some(function (g) { return g && (g.zeilen || []).length; }); });
    if (!objekte.length) {
      seitenKopf("");
      text(49.5, kopfUnten + 16, win(daten.leer || "Keine Dokumente mit Abgaben an diesen Empfänger."), false, 7, [64, 64, 64]);
    }
    objekte.forEach(function (o) {
      var titel = zelle(o.titel);
      seitenKopf(titel);
      (o.gruppen || []).forEach(function (g) {
        var zeilen = (g && g.zeilen || []).filter(Boolean);
        if (!zeilen.length) return;
        var v0 = zeileVorbereiten(zeilen[0]);
        if (y + ZH_MIN + v0.h > MAX_Y) seitenKopf(titel + " (Fortsetzung)");
        gruppenZeile(zelle(g.titel));
        for (var r = 0; r < zeilen.length; r++) {
          var v = r ? zeileVorbereiten(zeilen[r]) : v0;
          if (y + v.h > MAX_Y) { seitenKopf(titel + " (Fortsetzung)"); gruppenZeile(zelle(g.titel) + " (Fortsetzung)"); }
          datenZeile(zeilen[r], v);
        }
      });
    });

    // Fusszeilen (erst jetzt ist die Seitenzahl bekannt)
    var fett = win(daten.fussFett), rest = daten.fussText ? win((daten.fussFett ? ", " : "") + daten.fussText) : "";
    var fussB = RECHTS - 160 - 42.5;
    if (breite(fett, true, 5.8) > fussB) { fett = kuerzen(fett, true, 5.8, fussB); rest = ""; }
    rest = rest ? kuerzen(rest, false, 5.8, fussB - breite(fett, true, 5.8)) : "";
    var fussDatei = kuerzen(win(daten.fussDatei), false, 5.8, 150);
    for (var p = 0; p < seiten.length; p++) {
      s = seiten[p];
      text(42.5, 570.85, fett, true, 5.8);
      text(42.5 + breite(fett, true, 5.8), 570.85, rest, false, 5.8);
      textRechts(RECHTS, 564.35, win("Seite " + (p + 1) + " / " + seiten.length), false, 5.8);
      textRechts(RECHTS, 571.55, fussDatei, false, 5.8);
    }

    // ---------- Objekte zusammenstellen ----------
    // 1 Katalog, 2 Seitenbaum, 3 Helvetica, 4 Helvetica-Bold, 5 Info, [6 Logo], danach je Seite: Seite + Inhalt
    var objekte = [];  // { kopf: String, daten: Uint8Array|null }
    function obj(kopf, datenBytes) { objekte.push({ kopf: kopf, daten: datenBytes || null }); return objekte.length; }

    var ersteSeite = logo ? 7 : 6, kids = [];
    for (p = 0; p < seiten.length; p++) kids.push((ersteSeite + 2 * p) + " 0 R");

    obj("<< /Type /Catalog /Pages 2 0 R /Lang (de-CH) >>");
    obj("<< /Type /Pages /Count " + seiten.length + " /Kids [" + kids.join(" ") + "] >>");
    obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    obj("<< /Title " + pdfHexUtf16("Abgabeliste · " + (daten.projekt || "")) +
      " /Producer (ABGLISTE) /CreationDate (D:" + stand.getFullYear() + z2(stand.getMonth() + 1) + z2(stand.getDate()) +
      z2(stand.getHours()) + z2(stand.getMinutes()) + z2(stand.getSeconds()) + ") >>");
    if (logo) {
      var farbe = logo.kanaele === 1 ? "/DeviceGray" : logo.kanaele === 4 ? "/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]" : "/DeviceRGB";
      obj("<< /Type /XObject /Subtype /Image /Width " + logo.w + " /Height " + logo.h + " /ColorSpace " + farbe +
        " /BitsPerComponent 8 /Filter /DCTDecode /Length " + logo.jpeg.length + " >>", logo.jpeg);
    }
    var res = "<< /Font << /F1 3 0 R /F2 4 0 R >>" + (logo ? " /XObject << /Im1 6 0 R >>" : "") + " >>";
    for (p = 0; p < seiten.length; p++) {
      var inhalt = bytes(seiten[p].join("\n") + "\n");
      var nr = ersteSeite + 2 * p;
      obj("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + f(SB) + " " + f(SH) + "] /Resources " + res +
        " /Contents " + (nr + 1) + " 0 R >>");
      obj("<< /Length " + inhalt.length + " >>", inhalt);
    }

    // ---------- Schreiben mit xref-Tabelle ----------
    var teile = [], pos = 0, offsets = [];
    function schreib(t) { var u = typeof t === "string" ? bytes(t) : t; teile.push(u); pos += u.length; }
    schreib("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    for (var o = 0; o < objekte.length; o++) {
      offsets.push(pos);
      schreib((o + 1) + " 0 obj\n" + objekte[o].kopf + "\n");
      if (objekte[o].daten) { schreib("stream\n"); schreib(objekte[o].daten); schreib("\nendstream\n"); }
      schreib("endobj\n");
    }
    var xrefPos = pos;
    var xr = "xref\n0 " + (objekte.length + 1) + "\n0000000000 65535 f \n";
    for (o = 0; o < offsets.length; o++) xr += ("0000000000" + offsets[o]).slice(-10) + " 00000 n \n";
    schreib(xr);
    schreib("trailer\n<< /Size " + (objekte.length + 1) + " /Root 1 0 R /Info 5 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF\n");

    var aus = new Uint8Array(pos), q = 0;
    for (o = 0; o < teile.length; o++) { aus.set(teile[o], q); q += teile[o].length; }
    return aus;
  }

  var ABGLISTE = {
    build: build,
    // für Tests
    _win: win, _breite: breite, _umbrechen: umbrechen, _datum: datum, _datumZeit: datumZeit, _jpegInfo: jpegInfo, _geometrie: geometrie,
    _W_NORMAL: W_NORMAL, _W_FETT: W_FETT
  };
  root.ABGLISTE = ABGLISTE;
  if (typeof module !== "undefined" && module.exports) module.exports = ABGLISTE;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
