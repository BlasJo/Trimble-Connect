/* Kollisionsprüfung im Prozess: Einstellungen lesen, Hoheit (Einschätzung / Entscheid), Stand aus dem Protokoll,
   Abgleich mit dem letzten Lauf, Rückfrage vor dem Melden. Gemeinsam für Projekt-Extension und Viewer-Panel.
   Braucht: project/process.js (PROC), shared/tc.js (TC); für die Matrix shared/clashrules.js (CLASHRULES).

   Einstellungen:  cfg.clash = { pflichtStufe: "<Schlüssel der Stufe>" | "", regeln: [Regel im Aufbau von CLASHRULES] }
   Ereignis:       Typ «clash», Stufe = Schlüssel der Stufe (oder «clash» ohne Stufe), Wert «o<offen>a<akzeptiert>f<Fehlalarm>u<nicht beurteilt>»
   Inhalt:         { datei, stufe, art: "entscheid" | "einschaetzung", versionen: [...], zahlen: {...}, beurteilungen: [...], ergebnisId, ergebnisDatei, bericht }
   Freie Prüfung:  gleicher Typ, Stufe «kfrei» (FREI), Inhalt zusätzlich { frei: true, modelle: [Datei], toleranzMm, duplikate, innerhalb, ausgeblendet: [Gruppe], einschraenkung }.
                   Sie zählt NIE als Pflicht-Kollisionsprüfung: checksOf (und damit lastCheck, zustand, spalte, abgabeHinweis, vorMelden, hinweisHtml, laden)
                   lässt sie weg. Ihre Beurteilungen liest stand() mit (eigene Kennungen, da der Regelname «Frei: …» in die Kennung eingeht). */
"use strict";
const CLASHSTATE = {
  TYPE: "clash",
  STATUS: { offen: "offen", akzeptiert: "akzeptiert", fehlalarm: "Fehlalarm" },
  AUTO: { neu: "neu", wiederda: "wieder da", behoben: "behoben" },
  FREI: "kfrei",
  /* Freie Kollisionsprüfung (ohne Regeln)? Am Namen des Eintrags erkennbar (Stufe «kfrei»), auch solange der Inhalt noch nicht gelesen ist */
  istFrei(e) { return !!e && (e.stage === this.FREI || !!(e.content && e.content.frei)); },
  cfg(cfg) { const c = (cfg && cfg.clash) || {}; return { pflichtStufe: c.pflichtStufe || "", regeln: Array.isArray(c.regeln) ? c.regeln : [] }; },

  /* ---- Fachmodell einer Zeile des Modellplans: Kürzel vor dem Bindestrich («WLB - Werkleitungen» → WLB), sonst der ganze Text ---- */
  fachOf(row) {
    const t = String((row && (row.modell || row.fach)) || "").trim(), m = /^([A-Za-z0-9ÄÖÜäöü_]{1,12})\s*[-–:]\s+\S/.exec(t);
    return (m ? m[1] : t).replace(/[;,|]/g, " ").trim();
  },
  fachName(row) { const t = String((row && (row.modell || row.fach)) || "").trim(), k = this.fachOf(row); return t.startsWith(k) ? t.slice(k.length).replace(/^\s*[-–:]\s*/, "").trim() : ""; },
  /* Fachmodelle des Modellplans in der Reihenfolge des Plans: [{ k, name, n (Anzahl Modelle) }] */
  fachmodelle(rows) {
    const out = [], by = new Map();
    for (const r of rows || []) { if ((r.art || "Modell") !== "Modell") continue; const k = this.fachOf(r); if (!k) continue; let x = by.get(k); if (!x) { x = { k, name: this.fachName(r), n: 0 }; by.set(k, x); out.push(x); } x.n++; }
    return out;
  },

  /* ---- Hoheit: Entscheiden darf, wer in der Pflicht-Stufe prüft. Ohne Pflicht-Stufe gilt jede Beurteilung als Entscheid. ---- */
  /* Stufen des Prüfprozesses dieses Dokuments (siehe PROC.procOf) */
  stagesOf(cfg, row) { if (row && PROC.docStages) return PROC.docStages(cfg, row); return PROC.stages(cfg).filter(s => !s.arten || !s.arten.length || s.arten.includes((row && row.art) || "Modell")); },
  pflicht(cfg, row) { const k = this.cfg(cfg).pflichtStufe; return (k && this.stagesOf(cfg, row).find(s => s.key === k)) || null; },
  rolle(cfg, row, user) {
    const P = this.pflicht(cfg, row);
    if (!row) return { entscheid: !P, stufe: null, pflicht: P };
    const mine = this.stagesOf(cfg, row).filter(s => PROC.persons(cfg, row, s).includes(user));
    if (P && mine.some(s => s.key === P.key)) return { entscheid: true, stufe: P, pflicht: P };
    const p = row.proc && row.proc.stages && row.proc.stages.length ? row.proc : PROC.state(cfg, row), cur = p.stages.length ? p.stages[Math.min(Math.max(p.index, 0), p.stages.length - 1)] : null;
    const st = (cur && mine.find(s => s.key === cur.key)) || mine[0] || null;
    return { entscheid: !P, stufe: st, pflicht: P };
  },

  /* ---- Zahlen im Dateinamen des Ereignisses ---- */
  value(z) { return "o" + (z.offen || 0) + "a" + (z.akzeptiert || 0) + "f" + (z.fehlalarm || 0) + "u" + (z.unbeurteilt || 0); },
  parseValue(v) { const m = /^o(\d+)a(\d+)f(\d+)u(\d+)$/.exec(String(v || "")); return m ? { offen: +m[1], akzeptiert: +m[2], fehlalarm: +m[3], unbeurteilt: +m[4] } : null; },
  zahlenText(z) {
    if (!z) return "";
    const n = z.offen + z.akzeptiert + z.fehlalarm + z.unbeurteilt;
    if (!n) return "keine Kollision";
    return [z.unbeurteilt ? z.unbeurteilt + " zu beurteilen" : "", z.offen + " offen", z.akzeptiert + " akzeptiert", z.fehlalarm + " Fehlalarm"].filter(Boolean).join(" · ");
  },
  /* Zwischenstand: Ein Kollisionslauf, der beim Melden mit noch zu Beurteilendem mitgespeichert wurde, ist KEINE abgeschlossene Prüfung.
     Erkannt am Feld zwischenstand im Inhalt – oder robust: noch zu Beurteilendes (u > 0) ohne ausdrückliches «abgeschlossen» (auch solange der Inhalt noch nicht gelesen ist). */
  istZwischenstand(e) {
    const c = e && e.content, z = this.parseValue(e && e.value);
    if (c && c.zwischenstand) return true;
    return !!z && z.unbeurteilt > 0 && !(c && c.abgeschlossen === true);
  },
  /* Gespeicherte Kollisionsprüfungen einer Fassung, älteste zuerst: [{ ts, user, stage, offen, akzeptiert, fehlalarm, unbeurteilt, zwischenstand, event }]
     (auch Zwischenstände – als abgeschlossen zählen nur die ohne zwischenstand, siehe zustand) */
  checksOf(keys, fassungen, events, frei) {
    /* frei: true → nur die freien Prüfungen; sonst nur die Prüfungen nach Regeln (freie zählen nie als Pflicht) */
    return (events || PROC.events).filter(e => e.type === this.TYPE && keys.includes(e.fileId) && (!fassungen || fassungen.includes(e.versionId)) && this.istFrei(e) === !!frei).map(e => { const z = this.parseValue(e.value); return z ? Object.assign({ ts: e.ts, user: e.user, stage: e.stage, event: e, zwischenstand: this.istZwischenstand(e) }, z) : null; }).filter(Boolean);
  },
  lastCheck(keys, fassungen) { return this.checksOf(keys, fassungen).pop() || null; },
  /* Freie Kollisionsprüfungen (älteste zuerst), gleicher Aufbau wie checksOf */
  freieChecks(keys, fassungen, events) { return this.checksOf(keys, fassungen, events, true); },

  /* ---- Zustand der Kollisionsprüfung eines Modells: aktuell, veraltet oder fehlt (Liste, Detailfenster, Rückfrage, Abgabe, Panel) ----
     «Veraltet» heisst: Seit dem abgeschlossenen Lauf liegt ein geprüftes Partnermodell in neuer Version vor – oder das Modell selbst
     (dann gibt es für die aktuelle Version keinen Lauf, wohl aber für eine frühere). Grundlage sind die geprüften Versionen im Ereignis
     (content.versionen). Ist der Inhalt noch nicht geladen (siehe laden), zählt ersatzweise das Lieferdatum der Partnermodelle. */
  revNr(r) { return r && r.file ? (r.rev || (typeof r.file.revision === "number" ? r.file.revision : 0) || null) : null; },
  /* Inhalt der letzten Kollisionsprüfung je Modell nachladen (für die genaue Erkennung von «veraltet»). Liefert die Anzahl geladener Ereignisse. */
  async laden(rows) {
    const evs = [];
    for (const r of rows || []) { if (!r.file || (r.art || "Modell") !== "Modell") continue; const l = this.lastCheck(r.keys, r.fassungen); if (l && !l.event.content) evs.push(l.event); }
    await Promise.all(evs.map(e => PROC.content(e))); return evs.length;
  },
  /* Partnermodelle, die seit der Prüfung «last» in neuer Version vorliegen: [{ fach, datei, jetzt, geprueft }] (Versionsnummern, soweit bekannt) */
  veraltetDurch(cfg, row, rows, last) {
    if (!last || !row || !rows) return [];
    const c = last.event && last.event.content, out = [], zeit = r => Date.parse((r.file && r.file.modifiedOn) || "") || 0;
    if (c && Array.isArray(c.versionen)) {
      for (const v of c.versionen) {
        if (v.eigen) continue;
        const r = rows.find(x => x !== row && x.file && ((x.keys || [x.key]).includes(v.key) || x.file.id === v.fileId));
        if (!r || r.file.versionId === v.versionId || (v.fassung && (r.fassungen || [r.fassung]).includes(v.fassung))) continue; // gleiche Version oder gleicher Inhalt
        if (v.stand === "freigegeben" && zeit(r) <= last.ts) continue; // bewusst gegen die letzte freigegebene Version geprüft; seither nichts Neues
        out.push({ fach: v.fach || this.fachOf(r), datei: r.datei || v.datei, jetzt: this.revNr(r), geprueft: v.revision || null });
      }
      return out;
    }
    let regeln = []; try { regeln = this.cfg(cfg).regeln; } catch (e) { regeln = []; }
    for (const r of this.partner(rows, row)) {
      if (zeit(r) <= last.ts) continue;
      let paar = true; try { paar = this.regelnPaar(regeln, this.fachOf(row), this.fachOf(r)).length > 0; } catch (e) { paar = true; }
      if (paar) out.push({ fach: this.fachOf(r), datei: r.datei, jetzt: this.revNr(r), geprueft: null });
    }
    return out;
  },
  /* Ergebnis: { art: "" (kein Modell) | "fehlt" | "veraltet" | "offen" | "ok", last, alt (Lauf einer früheren Version), eigen, gruende, offen }
     opt.fassungen: statt der aktuellen Version eine bestimmte Version beurteilen (dann ohne «veraltet») · opt.events: Ereignisse statt PROC.events */
  zustand(cfg, row, rows, opt) {
    const leer = { art: "", last: null, alt: null, eigen: false, gruende: [], offen: 0 }, o = opt || {};
    if (!row || (row.art || "Modell") !== "Modell" || !row.file) return leer;
    /* Zwischenstände zählen nicht als abgeschlossene Prüfung (auch nicht in der Pflicht-Stufe) */
    const alle = this.checksOf(row.keys, null, o.events).filter(c => !c.zwischenstand), fs = o.fassungen || row.fassungen || [], hier = alle.filter(c => fs.includes(c.event.versionId));
    const last = hier.pop() || null, alt = last || o.fassungen ? null : alle.pop() || null;
    if (!last) return Object.assign(leer, { art: alt ? "veraltet" : "fehlt", alt, eigen: !!alt });
    const gruende = o.fassungen ? [] : this.veraltetDurch(cfg, row, rows, last), offen = last.offen + last.unbeurteilt;
    return { art: gruende.length ? "veraltet" : offen ? "offen" : "ok", last, alt: null, eigen: false, gruende, offen };
  },
  /* Klartext zu «veraltet»: «WLB liegt in Version 4 vor, geprüft wurde gegen Version 3» */
  veraltetText(z) {
    if (!z || z.art !== "veraltet") return "";
    if (z.eigen) return "Das Modell liegt in einer neuen Version vor, geprüft wurde eine frühere Version";
    return z.gruende.map(g => (g.fach || g.datei || "Ein Partnermodell") + " liegt in " + (g.jetzt ? "Version " + VNR(g.jetzt) : "einer neuen Version") + " vor, geprüft wurde gegen " + (g.geprueft ? "Version " + VNR(g.geprueft) : "eine frühere Version")).join("; ");
  },
  /* Gelten für das Fachmodell dieser Zeile aktive Regeln? */
  hatRegeln(cfg, row) { try { return this.regelnFuer(this.cfg(cfg).regeln, this.fachOf(row)).length > 0; } catch (e) { return this.cfg(cfg).regeln.some(r => r.active !== false); } },
  /* Steht das Modell in oder vor der Pflicht-Stufe (und ist weder freigegeben noch zurückgewiesen)? */
  vorPflicht(cfg, row) {
    const P = this.pflicht(cfg, row); if (!P) return false;
    const p = row.proc && row.proc.stages && row.proc.stages.length ? row.proc : PROC.state(cfg, row);
    if (p.status === "released" || p.status === "rejected") return false;
    const i = p.stages.findIndex(s => s.key === P.key); return i >= 0 && i >= Math.max(p.index, 0) && !p.stages[i].complete;
  },

  /* ---- Spalte «Kollisionen» in «Alle Dokumente» (Projekt-Extension): kurze Pille je Modell ----
     { text, cls, tip } oder null. «fehlt» nur, wenn Regeln für das Fachmodell bestehen und das Modell in oder vor der Pflicht-Stufe steht. */
  spalte(cfg, row, rows) {
    const z = this.zustand(cfg, row, rows); if (!z.art) return null;
    if (z.art === "ok") return { text: "geprüft · 0 offen", cls: "p-ok", tip: this.zahlenText(z.last) };
    /* «zu beurteilen» = noch von niemandem beurteilt; «offen» = als Fehler beurteilt und nicht behoben */
    if (z.art === "offen") return { text: [z.last.unbeurteilt ? z.last.unbeurteilt + " zu beurteilen" : "", z.last.offen ? z.last.offen + " offen" : ""].filter(Boolean).join(" · "), cls: z.last.offen ? "p-bad" : "p-wait", tip: this.zahlenText(z.last) };
    if (z.art === "veraltet") return { text: "veraltet", cls: "p-wait", tip: this.veraltetText(z) + ". Bitte erneut prüfen." + (z.last ? " Letzter Stand: " + this.zahlenText(z.last) + "." : "") };
    return this.hatRegeln(cfg, row) && this.vorPflicht(cfg, row) ? { text: "fehlt", cls: "p-n", tip: "Für diese Version gibt es noch keine abgeschlossene Kollisionsprüfung. Pflicht in «" + this.pflicht(cfg, row).name + "»." } : null;
  },
  /* Spaltendefinition für planCols() in project/app.js. rows(): alle Zeilen des Modellplans. Ohne Regeln ist die Spalte anfangs ausgeblendet (aus: true). */
  spalteDef(cfg, rows) {
    const esc = TC.esc, x = r => this.spalte(cfg, r, rows());
    return { id: "clash", title: "Kollisionen", tip: "Stand der letzten abgeschlossenen Kollisionsprüfung der aktuellen Modellversion", nw: true, aus: !this.cfg(cfg).regeln.length,
      text: r => { const p = x(r); return p ? p.text : ""; }, html: r => { const p = x(r); return p ? '<span class="pill ' + p.cls + '" title="' + esc(p.tip) + '">' + esc(p.text) + '</span>' : ""; } };
  },
  /* ---- Hinweis für den Bestätigungsdialog beim Abgeben: null (alles in Ordnung oder nicht betroffen) oder ein kurzer Text ----
     abgabeHinweis(cfg, row, opt) · opt = { rows, fassung, events } (alle freiwillig)
       rows    – alle Zeilen des Modellplans; nötig, damit «veraltet» durch ein neues Partnermodell erkannt wird
       fassung – die Version, die abgegeben wird (Fingerabdruck); ohne Angabe die aktuelle. Für frühere Versionen gibt es kein «veraltet».
       events  – Ereignisse statt PROC.events (z. B. für Tests)
     Rein lesend, ohne Dialog und ohne Nachladen. Texte: «Kollisionsprüfung: 3 offen» · «Kollisionsprüfung veraltet» · «Kollisionsprüfung fehlt» */
  abgabeHinweis(cfg, row, opt) {
    const o = opt || {}, alt = o.fassung && row && !(row.fassungen || []).includes(o.fassung);
    const z = this.zustand(cfg, row, o.rows, { events: o.events, fassungen: alt ? [o.fassung] : null });
    if (!z.art || z.art === "ok") return null;
    if (z.art === "offen") return "Kollisionsprüfung: " + z.offen + " offen";
    if (z.art === "veraltet") return "Kollisionsprüfung veraltet";
    return this.hatRegeln(cfg, row) ? "Kollisionsprüfung fehlt" : null;
  },

  /* ---- Stand aller Beurteilungen aus dem Protokoll: Map(Kennung → { entscheid, vorschlaege: [neuste zuerst], verlauf: [alle] }) ----
     Der letzte Entscheid gilt. Einschätzungen vor einem Entscheid sind damit erledigt; je Person zählt ihre neuste Einschätzung. */
  async stand(keys) {
    const evs = PROC.events.filter(e => e.type === this.TYPE && keys.includes(e.fileId)).sort((a, b) => a.ts - b.ts), m = new Map();
    await Promise.all(evs.map(e => PROC.content(e)));
    for (const e of evs) {
      const c = e.content || {};
      for (const b of c.beurteilungen || []) {
        if (!b || !b.id || !this.STATUS[b.status]) continue;
        let x = m.get(b.id); if (!x) { x = { entscheid: null, vorschlaege: [], verlauf: [] }; m.set(b.id, x); }
        const r = Object.assign({}, b, { user: e.user, ts: Date.parse(b.zeit || "") || e.ts, stufe: c.stufe || "", stufeKey: e.stage, version: e.versionId });
        x.verlauf.push(r);
        if (b.art === "entscheid") { x.entscheid = r; x.vorschlaege = []; }
        else { x.vorschlaege = x.vorschlaege.filter(v => v.user !== r.user); x.vorschlaege.unshift(r); }
      }
      for (const t of c.bcfThemen || []) for (const id of t.ids || []) { let x = m.get(id); if (!x) { x = { entscheid: null, vorschlaege: [], verlauf: [] }; m.set(id, x); } x.bcf = { guid: t.guid, titel: t.titel }; }
    }
    return m;
  },
  /* Hat sich die Kollision seit einer Beurteilung merklich verändert? (mehr als 2 mm und mehr als 10 % der Tiefe) */
  anders(k, b) {
    if (!b || !Number.isFinite(b.tiefeMax) || !Number.isFinite(k.tiefeMax)) return false;
    const d = Math.abs(k.tiefeMax - b.tiefeMax); return d > 2 && d > 0.1 * Math.max(k.tiefeMax, b.tiefeMax);
  },

  /* ---- Abgleich mit dem letzten gespeicherten Lauf ----
     prev: Ergebnisdatei des letzten Laufs (oder null) · koll: Kollisionen des neuen Laufs · imUmfang(k): wurde diese frühere Kollision
     im neuen Lauf überhaupt geprüft (Regel aktiv, beide Modelle dabei)? · beurteilt(id): gibt es dazu schon eine Beurteilung?
     Setzt k.auto = "neu" | "wiederda" | "" und liefert { behoben: [...], ruhend: [...] } */
  abgleich(prev, koll, imUmfang, beurteilt) {
    const jetzt = new Set(koll.map(k => k.id)), alt = new Map(), beh = new Map(), zeit = new Date().toISOString();
    for (const k of prev ? (prev.kollisionen || []).concat(prev.ruhend || []) : []) alt.set(k.id, k);
    for (const k of (prev && prev.behoben) || []) beh.set(k.id, k);
    for (const k of koll) {
      if (!prev) k.auto = "neu";
      else if (beh.has(k.id)) k.auto = "wiederda";
      else if (alt.has(k.id)) k.auto = alt.get(k.id).auto && !(beurteilt && beurteilt(k.id)) ? alt.get(k.id).auto : "";
      else k.auto = "neu";
    }
    const behoben = [], ruhend = [], schlank = k => { const o = Object.assign({}, k); delete o.bbox; delete o.ueberlappung; return o; };
    for (const k of alt.values()) if (!jetzt.has(k.id)) { if (imUmfang(k)) behoben.push(Object.assign(schlank(k), { auto: "behoben", behobenAm: zeit, frisch: true })); else ruhend.push(k); }
    for (const k of beh.values()) if (!jetzt.has(k.id)) behoben.push(Object.assign({}, k, { frisch: false }));
    return { behoben, ruhend };
  },

  /* ---- Partnermodelle: die anderen gelieferten Modelle desselben Objekts ---- */
  partner(rows, row) { return (rows || []).filter(r => r !== row && (r.art || "Modell") === "Modell" && r.file && /\.ifc$/i.test(r.file.name) && r.objekt === row.objekt); },
  /* Aktive Regeln, die ein Fachmodell betreffen (ohne Angabe gilt eine Regel für alle Fachmodelle) */
  regelnFuer(regeln, fach) {
    return CLASHRULES.normalisiere(regeln).filter(r => r.active && (!r.modelle[1].length || r.modelle[1].includes(fach) || !r.modelle[2].length || r.modelle[2].includes(fach)));
  },
  /* Namen der aktiven Regeln für ein Paar von Fachmodellen */
  regelnPaar(regeln, a, b) { const N = CLASHRULES.normalisiere(regeln).filter(r => r.active); return N.length ? CLASHRULES.regelnFuer(N, a, b) : []; },
  /* Stand des Prüfprozesses als kurzer Text */
  pruefstand(row) {
    const p = row.proc || {}, cur = p.stages && p.stages[Math.min(Math.max(p.index, 0), p.stages.length - 1)];
    return p.status === "released" ? ["freigegeben", "p-ok"] : p.status === "rejected" ? ["zurückgewiesen", "p-bad"] : p.status === "running" && cur ? ["in «" + cur.name + "»", "p-wait"] : ["geliefert", "p-n"];
  },

  /* ---- Rückfrage vor dem Melden (nur in der Pflicht-Stufe) ----
     Ergebnis: null bei Abbruch; sonst { ohne: [Text für «Gemeldet ohne …»], extra: { kollisionen: {...} } | null } */
  async vorMelden(cfg, row, rows) {
    const leer = { ohne: [], extra: null }, P = row && this.pflicht(cfg, row);
    if (!P || (row.art || "Modell") !== "Modell" || !this.cfg(cfg).regeln.some(r => r.active !== false)) return leer;
    const p = PROC.state(cfg, row), cur = p.stages[Math.min(Math.max(p.index, 0), p.stages.length - 1)];
    if (p.status !== "running" || !cur || cur.key !== P.key) return leer;
    let last = this.lastCheck(row.keys, row.fassungen); const esc = TC.esc;
    if (last) await PROC.content(last.event);
    const z = this.zustand(cfg, row, rows), alt = z.art === "veraltet"; last = z.last;
    const offen = last ? last.offen + last.unbeurteilt : 0;
    if (last && !offen && !alt) return leer;
    const wer = c => esc(PROC.shortName(c.user)) + ', ' + new Date(c.ts).toLocaleDateString("de-CH");
    const titel = alt ? "Mit veralteter Kollisionsprüfung melden?" : last ? "Mit offenen Kollisionen melden?" : "Ohne Kollisionsprüfung melden?";
    const text = alt && last ? '<p>Die letzte Kollisionsprüfung dieser Modellversion (' + wer(last) + ') ist <b>veraltet</b>: ' + esc(this.veraltetText(z)) + '.</p><p>Bitte erneut prüfen.</p>'
      : alt ? '<p>Für diese Modellversion liegt <b>keine abgeschlossene Kollisionsprüfung</b> vor. Geprüft wurde eine frühere Version (' + wer(z.alt) + '); dieses Ergebnis ist <b>veraltet</b>.</p><p>Bitte erneut prüfen.</p>'
      : last ? '<p>Die letzte Kollisionsprüfung dieser Modellversion (' + wer(last) + ') hat noch <b>' + offen + (offen === 1 ? " offene Kollision" : " offene Kollisionen") + '</b>' + (last.unbeurteilt ? ' (davon ' + last.unbeurteilt + ' nicht beurteilt)' : '') + '.</p>'
      : '<p>Für diese Modellversion liegt <b>keine abgeschlossene Kollisionsprüfung</b> vor.</p>';
    const ok = await new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg";
      d.innerHTML = '<h2 style="margin-top:0">' + titel + '</h2>' + text +
        '<p class="small mut">In der Stufe «' + esc(P.name) + '» ist die Kollisionsprüfung Pflicht. Wenn du trotzdem meldest, wird das bei deiner Prüfung im Verlauf vermerkt. Die Kollisionsprüfung machst du im 3D-Viewer in der Extension «Prüfung», Reiter «Kollisionen».</p>' +
        '<div class="btns"><button class="pri" id="ckOk">Ja, trotzdem melden</button><button id="ckNo">Abbrechen</button></div>';
      document.body.appendChild(d);
      const done = v => { d.close(); d.remove(); res(v); };
      d.querySelector("#ckOk").onclick = () => done(true); d.querySelector("#ckNo").onclick = () => done(false);
      d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
      d.showModal(); d.querySelector("#ckNo").focus();
    });
    if (!ok) return null;
    /* veraltet zählt wie «fehlt»: Vermerk «Gemeldet ohne aktuelle Kollisionsprüfung» */
    if (alt) return { ohne: [last ? "aktuelle Kollisionsprüfung" : "abgeschlossene Kollisionsprüfung"], extra: last ? { kollisionen: { veraltet: this.veraltetText(z) } } : null };
    return last ? { ohne: [], extra: { kollisionen: { offen: last.offen, unbeurteilt: last.unbeurteilt } } } : { ohne: ["abgeschlossene Kollisionsprüfung"], extra: null };
  },
  /* Vermerk zu einer Meldung mit offenen Kollisionen (für Verlauf und Stufenliste) */
  meldeVermerk(c) { const k = c && c.kollisionen; if (!k) return ""; const n = (k.offen || 0) + (k.unbeurteilt || 0); return n ? "Gemeldet mit " + n + (n === 1 ? " offenen Kollision" : " offenen Kollisionen") : ""; },

  /* ---- Klartext für den Verlauf (Projekt-Extension): [Was, Ergebnis, Bemerkung] ---- */
  logLine(e, stName) {
    if (this.istFrei(e)) return this.logLineFrei(e);
    const c = e.content || {}, z = this.parseValue(e.value), art = c.art === "entscheid" ? "Entscheid" : "Einschätzung", b = c.beurteilungen || [];
    const vs = (c.versionen || []).filter(v => !v.eigen).map(v => (v.fach || v.datei) + (v.revision ? " V" + VNR(v.revision) : "") + (v.stand === "freigegeben" ? " (freigegeben)" : ""));
    const nGes = b.filter(x => x.gesammelt).length, nUeb = b.filter(x => x.uebernommen && !x.gesammelt).length;
    const mehr = [vs.length ? "geprüft gegen " + vs.join(", ") : "nur innerhalb des Modells",
      b.length ? b.length + (b.length === 1 ? " Beurteilung" : " Beurteilungen") + " als " + art + (nGes ? " · " + nGes + " gesammelt übernommen" : "") + (nUeb ? " · " + nUeb + (nUeb === 1 ? " Vorschlag übernommen" : " Vorschläge übernommen") : "") : "",
      c.zahlen && c.zahlen.behoben ? c.zahlen.behoben + " behoben" : "", c.zahlen && c.zahlen.wiederDa ? c.zahlen.wiederDa + " wieder da" : "",
      c.ergebnisDatei ? "Ergebnis: " + c.ergebnisDatei : "", c.bericht ? "Excel: " + c.bericht : ""].filter(Boolean).join(" · ");
    return [(this.istZwischenstand(e) ? "Kollisionsprüfung: Zwischenstand gespeichert" : "Kollisionsprüfung abgeschlossen") + (c.stufe ? " («" + c.stufe + "», " + art + ")" : stName && e.stage !== "clash" ? " («" + stName(e.stage) + "»)" : ""), this.zahlenText(z), mehr];
  },
  /* Verlauf einer freien Prüfung: «Freie Kollisionsprüfung: 2 Modelle · BET V3 × WLB V2» (nicht im Prüfprozess) */
  logLineFrei(e) {
    const c = e.content || {}, z = this.parseValue(e.value), vs = (c.versionen || []).map(v => (v.fach || v.datei) + (v.revision ? " V" + VNR(v.revision) : ""));
    const n = vs.length || (c.modelle || []).length, b = c.beurteilungen || [], aus = c.ausgeblendet || [];
    const mehr = ["nicht im Prüfprozess (zählt nicht als Pflicht-Kollisionsprüfung)", c.innerhalb ? "auch innerhalb der Modelle" : "", Number.isFinite(c.toleranzMm) ? "Toleranz " + c.toleranzMm + " mm" : "",
      c.einschraenkung ? "nur " + c.einschraenkung + " Bauteile" : "", aus.length ? aus.length + (aus.length === 1 ? " Gruppe ausgeblendet" : " Gruppen ausgeblendet") + " (" + aus.slice(0, 4).join(", ") + (aus.length > 4 ? ", …" : "") + ")" : "",
      b.length ? b.length + (b.length === 1 ? " Beurteilung" : " Beurteilungen") : "", c.ergebnisDatei ? "Ergebnis: " + c.ergebnisDatei : "", c.bericht ? "Excel: " + c.bericht : ""].filter(Boolean).join(" · ");
    return [(this.istZwischenstand(e) ? "Freie Kollisionsprüfung (Zwischenstand): " : "Freie Kollisionsprüfung: ") + n + (n === 1 ? " Modell" : " Modelle") + (vs.length ? " · " + vs.join(" × ") : ""), this.zahlenText(z), mehr];
  },
  /* Hinweis im Detailfenster: letzte Kollisionsprüfung dieser Version */
  hinweisHtml(cfg, row, fmtTime, rows) {
    if ((row.art || "Modell") !== "Modell" || !row.file) return "";
    const C = this.cfg(cfg), P = this.pflicht(cfg, row), z = this.zustand(cfg, row, rows), last = z.last, alt = z.alt, esc = TC.esc;
    if (!last && !alt && !C.regeln.length) return "";
    let t;
    if (last) { t = (z.art === "veraltet" ? '<span class="pill p-wait">veraltet</span> ' : '') + '<span class="pill ' + (z.offen ? "p-wait" : "p-ok") + '">' + esc(this.zahlenText(last)) + '</span> <span class="mut">' + esc(PROC.shortName(last.user)) + ', ' + esc(fmtTime(last.ts)) + '</span>'; }
    else t = '<span class="pill p-n">für diese Version noch nicht geprüft</span>' + (alt ? ' <span class="pill p-wait">veraltet</span> <span class="mut">frühere Version: ' + esc(this.zahlenText(alt)) + ' (' + esc(fmtTime(alt.ts)) + ')</span>' : '');
    return '<p class="clhint"><b>Kollisionsprüfung:</b> ' + t + (P ? ' <span class="mut">· Pflicht in «' + esc(P.name) + '»</span>' : '') +
      (z.art === "veraltet" ? '<br><span class="clalt">Veraltet: ' + esc(this.veraltetText(z)) + ' – bitte erneut prüfen.</span>' : '') + '</p>';
  }
};
