/* Abgabeliste.pdf – erzeugt ohne fremde Bibliotheken ein PDF 1.4 (A4 quer).
 * Global: ABGLISTE.build(daten) -> Uint8Array. Läuft im Browser und in Node. */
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
  var SB = 841.89, SH = 595.28;          // A4 quer
  var RL = 40, RR = 40;                  // Ränder links/rechts
  var NB = SB - RL - RR;                 // nutzbare Breite
  var MM = 72 / 25.4;
  var LOGO_B = 40 * MM, LOGO_H = 14 * MM;
  var Y_KOPF_LINIE = SH - 78;
  var Y_INHALT = Y_KOPF_LINIE - 22;      // Grundlinie des Abschnittstitels
  var Y_UNTEN = 46;                      // unterste Kante für Tabellen
  var Y_FUSS = 26;
  var GR = 8.5, ZH = 10.6, PX = 4, PY = 2.6;   // Tabellenschrift, Zeilenhöhe, Zellabstand

  var SPALTEN_AKTUELL = [
    { t: "Datei", b: 0.245, w: function (r) { return r.datei; } },
    { t: "Art", b: 0.07, w: function (r) { return r.art; } },
    { t: "Abgabe", b: 0.10, w: function (r) { return r.abgabe; } },
    { t: "Version hier", b: 0.08, w: function (r) { return r.version; } },
    { t: "Abgegeben am", b: 0.10, w: function (r) { return datum(r.am); } },
    { t: "Stand Planer", b: 0.09, w: function (r) { return r.standPlaner; } },
    { t: "Ordner", b: 0.145, w: function (r) { return r.ordner; } },
    { t: "Bemerkung", b: 0.17, w: function (r) { return r.bemerkung; } }
  ];
  var SPALTEN_VERLAUF = [
    { t: "Abgegeben am", b: 0.115, w: function (r) { return datumZeit(r.am); } },
    { t: "Datei", b: 0.33, w: function (r) { return r.datei; } },
    { t: "Abgabe", b: 0.12, w: function (r) { return r.abgabe; } },
    { t: "Version hier", b: 0.085, w: function (r) { return r.version; } },
    { t: "Stand Planer", b: 0.10, w: function (r) { return r.standPlaner; } },
    { t: "Bemerkung", b: 0.25, w: function (r) { return r.bemerkung; } }
  ];
  // Bestand: vor der Einführung der Extension abgegeben – ohne Version beim Empfänger und ohne Datum der Abgabe
  var SPALTEN_BESTAND = [
    { t: "Datei", b: 0.36, w: function (r) { return r.datei; } },
    { t: "Art", b: 0.08, w: function (r) { return r.art; } },
    { t: "Abgabe", b: 0.13, w: function (r) { return r.abgabe; } },
    { t: "Stand Planer", b: 0.10, w: function (r) { return r.standPlaner; } },
    { t: "Abgegeben", b: 0.12, w: function (r) { return r.stichtag ? "vor " + r.stichtag : "vor Einführung"; } },
    { t: "Bemerkung", b: 0.21, w: function (r) { return r.bemerkung; } }
  ];

  function build(daten) {
    daten = daten || {};
    var stand = alsDatum(daten.stand) || new Date();
    var logo = null;
    if (daten.logo && daten.logo.jpeg && daten.logo.jpeg.length) {
      var jb = daten.logo.jpeg instanceof Uint8Array ? daten.logo.jpeg : new Uint8Array(daten.logo.jpeg);
      var ji = jpegInfo(jb);
      if (ji && ji.w > 0 && ji.h > 0) logo = { jpeg: jb, w: ji.w, h: ji.h, kanaele: ji.kanaele };
    }

    var seiten = [];   // je Seite ein Inhaltsstrom (Byte-String)
    var s = null;      // aktuelle Seite
    var y = 0;

    function text(x, yy, ws, fett, gr, grau) {
      if (!ws) return;
      s.push((grau ? f(grau) + " g " : "0 g ") + "BT /" + (fett ? "F2" : "F1") + " " + f(gr) + " Tf " +
        f(x) + " " + f(yy) + " Td " + pdfStr(ws) + " Tj ET");
    }
    function linie(x1, yy, x2, dicke, grau) {
      s.push(f(dicke) + " w " + f(grau) + " G " + f(x1) + " " + f(yy) + " m " + f(x2) + " " + f(yy) + " l S");
    }

    function neueSeite() {
      s = [];
      seiten.push(s);
      // Kopf: Titel, Empfänger, Logo, Linie
      var platz = NB - LOGO_B - 20;
      text(RL, SH - 48, kuerzen(win("Abgabeliste · " + (daten.projekt || "")), true, 13, platz), true, 13);
      text(RL, SH - 64, kuerzen(win("Empfänger: " + (daten.empfaenger || "")), false, 9.5, platz), false, 9.5, 0.25);
      if (logo) {
        var k = Math.min(LOGO_B / logo.w, LOGO_H / logo.h);
        var lb = logo.w * k, lh = logo.h * k;
        s.push("q " + f(lb) + " 0 0 " + f(lh) + " " + f(SB - RR - lb) + " " + f(SH - 30 - lh) + " cm /Im1 Do Q");
      }
      linie(RL, Y_KOPF_LINIE, SB - RR, 0.5, 0.45);
      y = Y_INHALT;
    }

    function abschnittTitel(titel, unter, forts) {
      var t = win(titel);
      text(RL, y, t, true, 13);
      var u = win(forts ? "Fortsetzung" : unter);
      text(RL + breite(t, true, 13) + 10, y, u, false, GR, 0.4);
      y -= 9;
    }

    function tabelle(titel, unter, spalten, zeilen) {
      abschnittTitel(titel, unter, false);
      if (!zeilen || !zeilen.length) {
        text(RL, y - 14, win("Noch keine Abgaben."), false, 9.5, 0.25);
        y -= 24;
        return;
      }
      // Spaltenbreiten in Punkt
      var xs = [], bs = [], x = RL, i;
      for (i = 0; i < spalten.length; i++) { xs.push(x); bs.push(spalten[i].b * NB); x += bs[i]; }

      function kopfzeile() {
        var h = ZH + 2 * PY;
        s.push("0.9 g " + f(RL) + " " + f(y - h) + " " + f(NB) + " " + f(h) + " re f");
        for (var c = 0; c < spalten.length; c++) {
          text(xs[c] + PX, y - PY - 7.7, kuerzen(win(spalten[c].t), true, GR, bs[c] - 2 * PX), true, GR);
        }
        y -= h;
        linie(RL, y, RL + NB, 0.5, 0.45);
      }
      kopfzeile();

      var maxZeilen = Math.floor((Y_INHALT - 9 - (ZH + 2 * PY) - Y_UNTEN - 2 * PY) / ZH);
      for (var r = 0; r < zeilen.length; r++) {
        var zellen = [], n = 1, c;
        for (c = 0; c < spalten.length; c++) {
          var z = umbrechen(spalten[c].w(zeilen[r] || {}), false, GR, bs[c] - 2 * PX);
          if (z.length > maxZeilen) { // Zeile höher als eine Seite: kürzen
            z = z.slice(0, maxZeilen);
            z[maxZeilen - 1] = kuerzen(z[maxZeilen - 1] + "\x85\x85\x85\x85", false, GR, bs[c] - 2 * PX);
          }
          zellen.push(z);
          if (z.length > n) n = z.length;
        }
        var h = n * ZH + 2 * PY;
        if (y - h < Y_UNTEN) { // Seitenumbruch zwischen Zeilen
          neueSeite();
          abschnittTitel(titel, unter, true);
          kopfzeile();
        }
        for (c = 0; c < spalten.length; c++) {
          for (var l = 0; l < zellen[c].length; l++) {
            text(xs[c] + PX, y - PY - 7.7 - l * ZH, zellen[c][l], false, GR);
          }
        }
        y -= h;
        linie(RL, y, RL + NB, 0.3, 0.78);
      }
    }

    neueSeite();
    tabelle("Aktueller Stand", "eine Zeile je Datei: was jetzt gilt", SPALTEN_AKTUELL, daten.aktuell);
    neueSeite();
    tabelle("Verlauf", "eine Zeile je Abgabe, neuste zuoberst", SPALTEN_VERLAUF, daten.verlauf);
    if (daten.bestand && daten.bestand.length) {
      neueSeite();
      tabelle("Vor Einführung abgegeben", "ohne Nachweis der Extension", SPALTEN_BESTAND, daten.bestand);
    }

    // Fusszeilen (erst jetzt ist die Seitenzahl bekannt)
    var fussL = win("Stand " + datumZeit(stand) + " · wird bei jeder Abgabe automatisch neu erstellt");
    for (var p = 0; p < seiten.length; p++) {
      s = seiten[p];
      linie(RL, Y_FUSS + 11, SB - RR, 0.3, 0.78);
      text(RL, Y_FUSS, fussL, false, 7.5, 0.35);
      var sz = win("Seite " + (p + 1) + " von " + seiten.length);
      text(SB - RR - breite(sz, false, 7.5), Y_FUSS, sz, false, 7.5, 0.35);
      if (p === 0 && !logo) {
        var kl = win("Kein Logo hinterlegt (Einstellungen › Logo)");
        text((SB - breite(kl, false, 7.5)) / 2, Y_FUSS, kl, false, 7.5, 0.35);
      }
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
    _win: win, _breite: breite, _umbrechen: umbrechen, _datum: datum, _datumZeit: datumZeit, _jpegInfo: jpegInfo,
    _W_NORMAL: W_NORMAL, _W_FETT: W_FETT
  };
  root.ABGLISTE = ABGLISTE;
  if (typeof module !== "undefined" && module.exports) module.exports = ABGLISTE;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
