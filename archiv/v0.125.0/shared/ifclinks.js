/* Dokument-Links im IFC-Text (STEP, ISO-10303-21) eintragen – ohne Abhängigkeiten, Browser und Node.

   Muster:  { pset: "CH_04_Dokumente", name: "Dokument_{n}_Name", link: "Dokument_{n}_Link" }
            {n} = Zahl; PropertySet- und Merkmalnamen werden exakt verglichen (Gross-/Kleinschreibung).

   IFCLINKS.scan(text, muster)
     -> { psets: [{ id, zeile, eintraege: [{ n, name, nameId, linkId|null, link|null }] }], namen: [..], maxId }

   IFCLINKS.apply(text, muster, lookup) -> { text, bericht }
     lookup: Funktion (name) => Antwort, oder Map / einfaches Objekt name -> Antwort. Antwort:
       "https://…"  oder  { link: "https://…" }          Link setzen
       { fehlt: "unbekannt" | "nichtAbgegeben" }           kein Link, Grund steht im Bericht
       null / undefined / ""                               kein Link, Grund "unbekannt"
     lookup wird je Dokumentname genau einmal gefragt (dekodierter Name, z. B. mit Umlauten).
     bericht = { gesetzt, ersetzt, ergaenzt, unveraendert, psets,
                 fehlend: [{ name, grund, link }], warnungen: [..] }
       gesetzt      = ersetzt + ergaenzt (tatsächlich geschriebene Link-Merkmale)
       ersetzt      = vorhandene Link-Merkmale mit neuem Wert
       ergaenzt     = neu angelegte Link-Merkmale
       unveraendert = vorhandene Link-Merkmale, die den Link schon trugen
       fehlend      = je Dokumentname ohne Link (link = bisheriger, stehen gelassener Wert oder null)
     Gezählt wird je Merkmal (#-Nummer), nicht je PropertySet – ein geteiltes Merkmal zählt einmal.

   IFCLINKS.verify(alt, neu, muster) -> { ok, abweichungen: [{ art, zeile, text }], geaendert, ergaenzt }
     prüft unabhängig vom Änderungsprotokoll von apply, direkt an beiden Texten.

   IFCLINKS.kodieren(s) / IFCLINKS.dekodieren(s): STEP-Zeichenketten (ohne die äusseren Apostrophe).

   Hinweis zum Einlesen: Der Text muss verlustfrei dekodiert sein (UTF-8 mit fatal:true, sonst latin1),
   damit beim Zurückschreiben alles Übrige Byte für Byte gleich bleibt. Neue Werte sind reines ASCII. */
"use strict";
const IFCLINKS = (function () {
  const STANDARD = { pset: "CH_04_Dokumente", name: "Dokument_{n}_Name", link: "Dokument_{n}_Link" };
  const KW_WERT = "IFCPROPERTYSINGLEVALUE", KW_PSET = "IFCPROPERTYSET";

  /* ---------- STEP-Zeichenketten ---------- */

  function hex(n, stellen) { return n.toString(16).toUpperCase().padStart(stellen, "0"); }

  /* JS-Zeichenkette -> STEP (nur ASCII): '' , \\ , \X\HH , \X2\HHHH..\X0\ , \X4\HHHHHHHH..\X0\ */
  function kodieren(s) {
    s = String(s);
    let aus = "", modus = 0; // 0 = normal, 2 = in \X2\, 4 = in \X4\
    const zu = () => { if (modus) { aus += "\\X0\\"; modus = 0; } };
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (c >= 32 && c <= 126) {
        zu();
        aus += c === 39 ? "''" : c === 92 ? "\\\\" : ch;
      } else if (c <= 0xFF) {
        zu(); aus += "\\X\\" + hex(c, 2);
      } else if (c <= 0xFFFF) {
        if (modus !== 2) { zu(); aus += "\\X2\\"; modus = 2; }
        aus += hex(c, 4);
      } else {
        if (modus !== 4) { zu(); aus += "\\X4\\"; modus = 4; }
        aus += hex(c, 8);
      }
    }
    zu();
    return aus;
  }

  /* STEP -> JS-Zeichenkette; unbekannte Folgen bleiben wörtlich stehen */
  function dekodieren(s) {
    if (s.indexOf("'") < 0 && s.indexOf("\\") < 0) return s;
    let aus = "", i = 0;
    const n = s.length;
    while (i < n) {
      const ch = s[i];
      if (ch === "'" && s[i + 1] === "'") { aus += "'"; i += 2; continue; }
      if (ch !== "\\") { aus += ch; i++; continue; }
      const d = s[i + 1];
      if (d === "\\") { aus += "\\"; i += 2; continue; }
      if (d === "X" && s[i + 2] === "\\" && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 3, 2))) {
        aus += String.fromCharCode(parseInt(s.substr(i + 3, 2), 16)); i += 5; continue;
      }
      if (d === "X" && (s[i + 2] === "2" || s[i + 2] === "4") && s[i + 3] === "\\") {
        const breite = s[i + 2] === "2" ? 4 : 8;
        const ende = s.indexOf("\\X0\\", i + 4);
        const roh = ende < 0 ? "" : s.slice(i + 4, ende);
        if (ende >= 0 && roh.length % breite === 0 && /^[0-9A-Fa-f]*$/.test(roh)) {
          let ok = true, teil = "";
          for (let k = 0; k < roh.length; k += breite) {
            const cp = parseInt(roh.substr(k, breite), 16);
            if (cp > 0x10FFFF) { ok = false; break; }
            teil += breite === 4 ? String.fromCharCode(cp) : String.fromCodePoint(cp);
          }
          if (ok) { aus += teil; i = ende + 4; continue; }
        }
      }
      if (d === "S" && s[i + 2] === "\\" && i + 3 < n) { // \S\c = Zeichen + 128 (ISO 8859-1)
        aus += String.fromCharCode(s.charCodeAt(i + 3) + 128); i += 4; continue;
      }
      if (d === "P" && s[i + 3] === "\\" && /[A-I]/.test(s[i + 2] || "")) { i += 4; continue; } // Codepage-Wahl
      aus += ch; i++;
    }
    return aus;
  }

  /* ---------- Muster ---------- */

  function musterBauen(muster) {
    const m = Object.assign({}, STANDARD, muster || {});
    const re = (p) => new RegExp("^" + String(p).split("{n}").map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(\\d+)") + "$");
    return { pset: String(m.pset), name: String(m.name), link: String(m.link), reName: re(m.name), reLink: re(m.link) };
  }

  /* Nummer aus dem Treffer: schluessel ohne führende Nullen (für die Paarbildung), roh wie im Modell */
  function nummer(treffer) {
    const roh = treffer.length > 1 ? treffer[1] : "";
    return { roh, schluessel: roh.replace(/^0+(?=\d)/, "") };
  }

  /* ---------- Lesen: ein Durchlauf über den Text ---------- */

  /* Leerraum und Kommentare überspringen */
  function weiter(text, i, ende) {
    for (;;) {
      const c = text.charCodeAt(i);
      if (i < ende && (c === 32 || c === 9 || c === 10 || c === 13)) { i++; continue; }
      if (i < ende && c === 47 && text.charCodeAt(i + 1) === 42) {
        const j = text.indexOf("*/", i + 2);
        i = j < 0 || j + 2 > ende ? ende : j + 2; continue;
      }
      return i;
    }
  }

  /* Argumente der obersten Ebene: auf = Position von "(", liefert [{ s, e }] (ohne Leerraum am Rand) */
  function argumente(text, auf, ende) {
    const args = [];
    let tiefe = 0, i = auf + 1, s = i;
    const fertig = (bis) => {
      let a = weiter(text, s, bis), b = bis;
      while (b > a && text.charCodeAt(b - 1) <= 32) b--;
      args.push({ s: a, e: b });
    };
    while (i < ende) {
      const c = text.charCodeAt(i);
      if (c === 39) { const j = text.indexOf("'", i + 1); if (j < 0 || j >= ende) return null; i = j + 1; continue; }
      if (c === 47 && text.charCodeAt(i + 1) === 42) { const j = text.indexOf("*/", i + 2); if (j < 0 || j >= ende) return null; i = j + 2; continue; }
      if (c === 40) tiefe++;
      else if (c === 41) { if (tiefe === 0) { fertig(i); return args; } tiefe--; }
      else if (c === 44 && tiefe === 0) { fertig(i); s = i + 1; }
      i++;
    }
    return null;
  }

  /* Argument als Zeichenkette ('…') dekodiert, sonst null */
  function alsText(text, a) {
    if (a.e - a.s < 2 || text.charCodeAt(a.s) !== 39 || text.charCodeAt(a.e - 1) !== 39) return null;
    return dekodieren(text.slice(a.s + 1, a.e - 1));
  }

  const RE_TYPWERT = /^([A-Za-z0-9_]+)\s*\(\s*('[\s\S]*')\s*\)$/;

  /* Liest alle Merkmale, deren Name zum Muster passt, und alle PropertySets mit dem Muster-Namen.
     merkmale: Map id -> { id, art: "name"|"link", nRoh, nKey, wert, typ, s, e, vS, vE }
     psets:    [{ id, s, e, liste: [{ id, s, e }] }]                (s/e = Textpositionen, e von Anweisungen = ";") */
  function lesen(text, m) {
    const merkmale = new Map(), psets = [];
    const n = text.length;
    let maxId = 0, i = 0, anfang = -1;

    const anweisung = (s, e) => {
      if (text.charCodeAt(s) !== 35) return;
      let p = s + 1, id = 0, c;
      while ((c = text.charCodeAt(p)) >= 48 && c <= 57) { id = id * 10 + (c - 48); p++; }
      if (p === s + 1) return;
      p = weiter(text, p, e);
      if (text.charCodeAt(p) !== 61) return;
      const k = weiter(text, p + 1, e);
      let q = k;
      while (q < e && (((c = text.charCodeAt(q)) >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95)) q++;
      const lang = q - k;
      if (lang !== 22 && lang !== 14) return;
      const kw = text.slice(k, q).toUpperCase();
      if (kw !== KW_WERT && kw !== KW_PSET) return;
      const auf = weiter(text, q, e);
      if (text.charCodeAt(auf) !== 40) return;
      const args = argumente(text, auf, e);
      if (!args) return;

      if (kw === KW_WERT) {
        if (args.length < 3) return;
        const name = alsText(text, args[0]);
        if (name === null) return;
        let art = "name", t = m.reName.exec(name);
        if (!t) { art = "link"; t = m.reLink.exec(name); }
        if (!t) return;
        const nr = nummer(t), v = args[2];
        const tw = RE_TYPWERT.exec(text.slice(v.s, v.e));
        merkmale.set(id, {
          id, art, nRoh: nr.roh, nKey: nr.schluessel, s, e, vS: v.s, vE: v.e,
          typ: tw ? tw[1].toUpperCase() : null,
          wert: tw ? dekodieren(tw[2].slice(1, -1)) : null
        });
      } else {
        if (args.length < 5 || alsText(text, args[2]) !== m.pset) return;
        const l = args[4], liste = [], re = /#(\d+)/g;
        const roh = text.slice(l.s, l.e);
        let t;
        while ((t = re.exec(roh))) liste.push({ id: +t[1], s: l.s + t.index, e: l.s + t.index + t[0].length });
        psets.push({ id, s, e, liste });
      }
    };

    while (i < n) {
      const c = text.charCodeAt(i);
      if (c <= 32) { i++; continue; }
      if (c === 39) { // Zeichenkette: '' schliesst und öffnet gleich wieder – für die Grenzen gleichwertig
        if (anfang < 0) anfang = i;
        const j = text.indexOf("'", i + 1);
        if (j < 0) break;
        i = j + 1; continue;
      }
      if (c === 47 && text.charCodeAt(i + 1) === 42) { // Kommentar
        const j = text.indexOf("*/", i + 2);
        if (j < 0) break;
        i = j + 2; continue;
      }
      if (c === 59) { if (anfang >= 0) anweisung(anfang, i); anfang = -1; i++; continue; }
      if (anfang < 0) anfang = i;
      if (c === 35) { // grösste vorkommende #-Nummer (definiert oder referenziert)
        let p = i + 1, id = 0, d;
        while ((d = text.charCodeAt(p)) >= 48 && d <= 57) { id = id * 10 + (d - 48); p++; }
        if (id > maxId) maxId = id;
        i = p; continue;
      }
      i++;
    }
    return { merkmale, psets, maxId };
  }

  /* Einträge eines PropertySets: je Namen-Merkmal ein Eintrag, Link = erstes Link-Merkmal gleicher Nummer */
  function eintraege(L, pset) {
    const links = new Map(), liste = [];
    for (const el of pset.liste) {
      const p = L.merkmale.get(el.id);
      if (p && p.art === "link" && !links.has(p.nKey)) links.set(p.nKey, p);
    }
    const gesehen = new Set();
    for (const el of pset.liste) {
      const p = L.merkmale.get(el.id);
      if (!p || p.art !== "name" || !p.wert || gesehen.has(p.id)) continue;
      gesehen.add(p.id);
      liste.push({ nameM: p, linkM: links.get(p.nKey) || null, el });
    }
    return liste;
  }

  /* Zeilennummern (ab 1) für aufsteigend sortierte Positionen */
  function zeilen(text, positionen) {
    const aus = [];
    let z = 1, p = -1;
    for (const pos of positionen) {
      for (;;) { const j = text.indexOf("\n", p + 1); if (j < 0 || j >= pos) break; z++; p = j; }
      aus.push(z);
    }
    return aus;
  }

  function scan(text, muster) {
    const m = musterBauen(muster), L = lesen(text, m);
    const zl = zeilen(text, L.psets.map((p) => p.s));
    const namen = new Set();
    const psets = L.psets.map((ps, k) => ({
      id: ps.id, zeile: zl[k],
      eintraege: eintraege(L, ps).map((e) => {
        namen.add(e.nameM.wert);
        return {
          n: e.nameM.nRoh === "" ? null : Number(e.nameM.nRoh), name: e.nameM.wert, nameId: e.nameM.id,
          linkId: e.linkM ? e.linkM.id : null, link: e.linkM ? e.linkM.wert : null
        };
      })
    }));
    return { psets, namen: Array.from(namen), maxId: L.maxId };
  }

  /* ---------- Schreiben ---------- */

  /* Antwort von lookup vereinheitlichen -> { link } oder { fehlt } */
  function antwort(r) {
    if (typeof r === "string") return r ? { link: r } : { fehlt: "unbekannt" };
    if (r && typeof r === "object") {
      if (typeof r.link === "string" && r.link) return { link: r.link };
      return { fehlt: r.fehlt ? String(r.fehlt) : "unbekannt" };
    }
    return { fehlt: "unbekannt" };
  }

  function nachschlager(lookup) {
    let fn;
    if (typeof lookup === "function") fn = lookup;
    else if (lookup && typeof lookup.get === "function") fn = (k) => lookup.get(k);
    else if (lookup && typeof lookup === "object") fn = (k) => (Object.prototype.hasOwnProperty.call(lookup, k) ? lookup[k] : null);
    else fn = () => null;
    const merk = new Map();
    return (name) => {
      if (!merk.has(name)) merk.set(name, antwort(fn(name)));
      return merk.get(name);
    };
  }

  /* IFCLABEL/IFCIDENTIFIER fassen höchstens 255 Zeichen -> dann IFCTEXT */
  function typFuer(vorhanden, link) {
    const t = vorhanden || "IFCLABEL";
    return link.length > 255 && (t === "IFCLABEL" || t === "IFCIDENTIFIER") ? "IFCTEXT" : t;
  }

  function zeilenende(text) {
    const j = text.indexOf("\n");
    return j > 0 && text.charCodeAt(j - 1) === 13 ? "\r\n" : "\n";
  }

  function apply(text, muster, lookup) {
    const m = musterBauen(muster), L = lesen(text, m), frage = nachschlager(lookup);
    const bericht = { gesetzt: 0, ersetzt: 0, ergaenzt: 0, fehlend: [], unveraendert: 0, psets: L.psets.length, warnungen: [] };
    const aenderungen = []; // { pos, bis, text } – überschneidungsfrei
    const erledigt = new Map();   // Link-Merkmal-ID -> gesetzter Link (geteilte Merkmale nur einmal)
    const neuZuName = new Map();  // Namen-Merkmal-ID -> neue Link-Merkmal-ID
    const eingefuegt = new Set(); // Positionen in HasProperties-Listen
    const fehltSchon = new Set();
    let naechste = L.maxId + 1, eol = null;

    for (const ps of L.psets) {
      for (const e of eintraege(L, ps)) {
        const name = e.nameM.wert, r = frage(name);
        if (!r.link) {
          if (!fehltSchon.has(name)) {
            fehltSchon.add(name);
            bericht.fehlend.push({ name, grund: r.fehlt, link: e.linkM ? e.linkM.wert : null });
          }
          continue;
        }
        if (e.linkM) {
          const p = e.linkM;
          if (erledigt.has(p.id)) {
            if (erledigt.get(p.id) !== r.link) bericht.warnungen.push("Link-Merkmal #" + p.id + " wird von mehreren Dokumenten geteilt; «" + name + "» nicht gesetzt.");
            continue;
          }
          erledigt.set(p.id, r.link);
          if (p.wert === r.link) { bericht.unveraendert++; continue; }
          aenderungen.push({ pos: p.vS, bis: p.vE, text: typFuer(p.typ, r.link) + "('" + kodieren(r.link) + "')" });
          bericht.ersetzt++;
        } else {
          let id = neuZuName.get(e.nameM.id);
          if (id === undefined) {
            id = naechste++;
            neuZuName.set(e.nameM.id, id);
            const zeile = "#" + id + "=" + KW_WERT + "('" + kodieren(m.link.split("{n}").join(e.nameM.nRoh)) + "',$," +
              typFuer(e.nameM.typ, r.link) + "('" + kodieren(r.link) + "'),$);";
            // direkt nach der Zeile des Namen-Merkmals; ohne Zeilenende dahinter: direkt nach dessen ";"
            const nach = e.nameM.e + 1;
            let q = nach, c;
            while ((c = text.charCodeAt(q)) === 32 || c === 9) q++;
            if (c === 13 && text.charCodeAt(q + 1) === 10) aenderungen.push({ pos: q + 2, bis: q + 2, text: zeile + "\r\n" });
            else if (c === 10) aenderungen.push({ pos: q + 1, bis: q + 1, text: zeile + "\n" });
            else { if (eol === null) eol = zeilenende(text); aenderungen.push({ pos: nach, bis: nach, text: eol + zeile }); }
            bericht.ergaenzt++;
          }
          if (!eingefuegt.has(e.el.e)) {
            eingefuegt.add(e.el.e);
            aenderungen.push({ pos: e.el.e, bis: e.el.e, text: ",#" + id });
          }
        }
      }
    }
    bericht.gesetzt = bericht.ersetzt + bericht.ergaenzt;
    if (!aenderungen.length) return { text, bericht };

    aenderungen.sort((a, b) => a.pos - b.pos);
    const teile = [];
    let p = 0;
    for (const a of aenderungen) { teile.push(text.slice(p, a.pos), a.text); p = a.bis; }
    teile.push(text.slice(p));
    return { text: teile.join(""), bericht };
  }

  /* ---------- Prüfen ---------- */

  /* Link-Merkmale, die in einem Muster-PropertySet hängen: Map id -> Merkmal */
  function linkMerkmale(L) {
    const aus = new Map();
    for (const ps of L.psets) for (const el of ps.liste) {
      const p = L.merkmale.get(el.id);
      if (p && p.art === "link") aus.set(p.id, p);
    }
    return aus;
  }

  /* Text ohne die Ausschnitte [s, e) – Ausschnitte sortiert und überschneidungsfrei */
  function ohne(text, schnitte) {
    if (!schnitte.length) return text;
    const teile = [];
    let p = 0;
    for (const c of schnitte) { teile.push(text.slice(p, c.s)); p = c.e; }
    teile.push(text.slice(p));
    return teile.join("");
  }

  /* Position im gekürzten Text -> Position im Original */
  function zurueck(pos, schnitte) {
    let weg = 0;
    for (const c of schnitte) { if (c.s - weg > pos) break; weg += c.e - c.s; }
    return pos + weg;
  }

  function zeileBei(text, pos) {
    const a = text.lastIndexOf("\n", pos - 1) + 1;
    let b = text.indexOf("\n", pos);
    if (b < 0) b = text.length;
    const inhalt = text.slice(a, b).replace(/\r$/, "");
    return { zeile: zeilen(text, [pos])[0], inhalt: inhalt.length > 200 ? inhalt.slice(0, 200) + "…" : inhalt };
  }

  function verify(alt, neu, muster) {
    const m = musterBauen(muster), A = lesen(alt, m), N = lesen(neu, m);
    const abweichungen = [];
    const melden = (art, pos, text) => abweichungen.push({ art, zeile: pos === null ? null : zeilen(neu, [pos])[0], text });
    const linkA = linkMerkmale(A), linkN = linkMerkmale(N);
    const schnA = [], schnN = [], neue = new Set();
    let geaendert = 0;

    for (const p of linkN.values()) {
      const a = linkA.get(p.id);
      if (a) {
        // (a) Wert eines vorhandenen Link-Merkmals: drittes Argument in beiden Texten ausblenden
        schnA.push({ s: a.vS, e: a.vE }); schnN.push({ s: p.vS, e: p.vE });
        if (alt.slice(a.vS, a.vE) !== neu.slice(p.vS, p.vE)) {
          geaendert++;
          if (p.typ === null) melden("wert", p.s, "Link-Merkmal #" + p.id + " hat keinen Zeichenketten-Wert mehr.");
        }
      } else if (!A.merkmale.has(p.id) && p.id > A.maxId) {
        // (b) neues Link-Merkmal: ganze Anweisung samt einem Zeilenende ausblenden
        neue.add(p.id);
        if (p.typ === null) melden("neu", p.s, "Neues Link-Merkmal #" + p.id + " hat keinen Zeichenketten-Wert.");
        let s = p.s, e = p.e + 1;
        if (neu.charCodeAt(e) === 13 && neu.charCodeAt(e + 1) === 10) e += 2;
        else if (neu.charCodeAt(e) === 10) e += 1;
        else if (neu.charCodeAt(s - 1) === 10) s -= neu.charCodeAt(s - 2) === 13 ? 2 : 1;
        schnN.push({ s, e });
      }
      // sonst: kein erlaubter Fall – der Textvergleich unten meldet den Unterschied
    }

    // (c) HasProperties der Muster-PropertySets: Verweise auf neue Merkmale ausblenden
    for (const ps of N.psets) {
      const namenKeys = new Set();
      for (const el of ps.liste) { const p = N.merkmale.get(el.id); if (p && p.art === "name") namenKeys.add(p.nKey); }
      for (const el of ps.liste) {
        if (!neue.has(el.id)) continue;
        if (!namenKeys.has(N.merkmale.get(el.id).nKey)) melden("neu", ps.s, "Neues Link-Merkmal #" + el.id + " ohne zugehöriges Namen-Merkmal in PropertySet #" + ps.id + ".");
        let s = el.s, e = el.e, q = s - 1;
        while (q >= 0 && neu.charCodeAt(q) <= 32) q--;
        if (neu.charCodeAt(q) === 44) s = q;
        else { q = e; while (neu.charCodeAt(q) <= 32) q++; if (neu.charCodeAt(q) === 44) e = q + 1; }
        schnN.push({ s, e });
      }
    }

    schnA.sort((x, y) => x.s - y.s); schnN.sort((x, y) => x.s - y.s);
    const a = ohne(alt, schnA), b = ohne(neu, schnN);
    if (a !== b) {
      const lang = Math.min(a.length, b.length);
      let i = 0;
      while (i < lang && a.charCodeAt(i) === b.charCodeAt(i)) i++;
      const zA = zeileBei(alt, zurueck(i, schnA)), zN = zeileBei(neu, zurueck(i, schnN));
      abweichungen.push({
        art: "fremd", zeile: zN.zeile, zeileAlt: zA.zeile, alt: zA.inhalt, neu: zN.inhalt,
        text: "Unerlaubter Unterschied (alt Zeile " + zA.zeile + ", neu Zeile " + zN.zeile + "): «" + zA.inhalt + "» / «" + zN.inhalt + "»"
      });
    }
    return { ok: abweichungen.length === 0, abweichungen, geaendert, ergaenzt: neue.size };
  }

  return { STANDARD, scan, apply, verify, kodieren, dekodieren };
})();

if (typeof module !== "undefined" && module.exports) module.exports = IFCLINKS;
