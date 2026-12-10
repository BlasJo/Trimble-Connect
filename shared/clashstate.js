/* Kollisionsprüfung im Prozess: Einstellungen lesen, Hoheit (Einschätzung / Entscheid), Stand aus dem Protokoll,
   Abgleich mit dem letzten Lauf, Rückfrage vor dem Melden. Gemeinsam für Projekt-Extension und Viewer-Panel.
   Braucht: project/process.js (PROC), shared/tc.js (TC); für die Matrix shared/clashrules.js (CLASHRULES).

   Einstellungen:  cfg.clash = { pflichtStufe: "<Schlüssel der Stufe>" | "", regeln: [Regel im Aufbau von CLASHRULES] }
   Ereignis:       Typ «clash», Stufe = Schlüssel der Stufe (oder «clash» ohne Stufe), Wert «o<offen>a<akzeptiert>f<Fehlalarm>u<nicht beurteilt>»
   Inhalt:         { datei, stufe, art: "entscheid" | "einschaetzung", versionen: [...], zahlen: {...}, beurteilungen: [...], ergebnisId, ergebnisDatei, bericht } */
"use strict";
const CLASHSTATE = {
  TYPE: "clash",
  STATUS: { offen: "offen", akzeptiert: "akzeptiert", fehlalarm: "Fehlalarm" },
  AUTO: { neu: "neu", wiederda: "wieder da", behoben: "behoben" },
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
  stagesOf(cfg, row) { return PROC.stages(cfg).filter(s => !s.arten || !s.arten.length || s.arten.includes((row && row.art) || "Modell")); },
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
    return [z.unbeurteilt ? z.unbeurteilt + " nicht beurteilt" : "", z.offen + " offen", z.akzeptiert + " akzeptiert", z.fehlalarm + " Fehlalarm"].filter(Boolean).join(" · ");
  },
  /* Abgeschlossene Kollisionsprüfungen einer Fassung, älteste zuerst: [{ ts, user, stage, offen, akzeptiert, fehlalarm, unbeurteilt, event }] */
  checksOf(keys, fassungen) {
    return PROC.events.filter(e => e.type === this.TYPE && keys.includes(e.fileId) && (!fassungen || fassungen.includes(e.versionId))).map(e => { const z = this.parseValue(e.value); return z ? Object.assign({ ts: e.ts, user: e.user, stage: e.stage, event: e }, z) : null; }).filter(Boolean);
  },
  lastCheck(keys, fassungen) { return this.checksOf(keys, fassungen).pop() || null; },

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
  async vorMelden(cfg, row) {
    const leer = { ohne: [], extra: null }, P = row && this.pflicht(cfg, row);
    if (!P || (row.art || "Modell") !== "Modell" || !this.cfg(cfg).regeln.some(r => r.active !== false)) return leer;
    const p = PROC.state(cfg, row), cur = p.stages[Math.min(Math.max(p.index, 0), p.stages.length - 1)];
    if (p.status !== "running" || !cur || cur.key !== P.key) return leer;
    const last = this.lastCheck(row.keys, row.fassungen), esc = TC.esc;
    const offen = last ? last.offen + last.unbeurteilt : 0;
    if (last && !offen) return leer;
    const titel = last ? "Mit offenen Kollisionen melden?" : "Ohne Kollisionsprüfung melden?";
    const text = last
      ? '<p>Die letzte Kollisionsprüfung dieser Modellversion (' + esc(PROC.shortName(last.user)) + ', ' + new Date(last.ts).toLocaleDateString("de-CH") + ') hat noch <b>' + offen + (offen === 1 ? " offene Kollision" : " offene Kollisionen") + '</b>' + (last.unbeurteilt ? ' (davon ' + last.unbeurteilt + ' nicht beurteilt)' : '') + '.</p>'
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
    return last ? { ohne: [], extra: { kollisionen: { offen: last.offen, unbeurteilt: last.unbeurteilt } } } : { ohne: ["abgeschlossene Kollisionsprüfung"], extra: null };
  },
  /* Vermerk zu einer Meldung mit offenen Kollisionen (für Verlauf und Stufenliste) */
  meldeVermerk(c) { const k = c && c.kollisionen; if (!k) return ""; const n = (k.offen || 0) + (k.unbeurteilt || 0); return n ? "Gemeldet mit " + n + (n === 1 ? " offenen Kollision" : " offenen Kollisionen") : ""; },

  /* ---- Klartext für den Verlauf (Projekt-Extension): [Was, Ergebnis, Bemerkung] ---- */
  logLine(e, stName) {
    const c = e.content || {}, z = this.parseValue(e.value), art = c.art === "entscheid" ? "Entscheid" : "Einschätzung", b = c.beurteilungen || [];
    const vs = (c.versionen || []).filter(v => !v.eigen).map(v => (v.fach || v.datei) + (v.revision ? " V" + v.revision : "") + (v.stand === "freigegeben" ? " (freigegeben)" : ""));
    const nGes = b.filter(x => x.gesammelt).length, nUeb = b.filter(x => x.uebernommen && !x.gesammelt).length;
    const mehr = [vs.length ? "geprüft gegen " + vs.join(", ") : "nur innerhalb des Modells",
      b.length ? b.length + (b.length === 1 ? " Beurteilung" : " Beurteilungen") + " als " + art + (nGes ? " · " + nGes + " gesammelt übernommen" : "") + (nUeb ? " · " + nUeb + (nUeb === 1 ? " Vorschlag übernommen" : " Vorschläge übernommen") : "") : "",
      c.zahlen && c.zahlen.behoben ? c.zahlen.behoben + " behoben" : "", c.zahlen && c.zahlen.wiederDa ? c.zahlen.wiederDa + " wieder da" : "",
      c.ergebnisDatei ? "Ergebnis: " + c.ergebnisDatei : "", c.bericht ? "Excel: " + c.bericht : ""].filter(Boolean).join(" · ");
    return ["Kollisionsprüfung abgeschlossen" + (c.stufe ? " («" + c.stufe + "», " + art + ")" : stName && e.stage !== "clash" ? " («" + stName(e.stage) + "»)" : ""), this.zahlenText(z), mehr];
  },
  /* Hinweis im Detailfenster: letzte Kollisionsprüfung dieser Version */
  hinweisHtml(cfg, row, fmtTime) {
    if ((row.art || "Modell") !== "Modell" || !row.file) return "";
    const C = this.cfg(cfg), P = this.pflicht(cfg, row), last = this.lastCheck(row.keys, row.fassungen), alt = !last && this.lastCheck(row.keys), esc = TC.esc;
    if (!last && !alt && !C.regeln.length) return "";
    let t;
    if (last) { const offen = last.offen + last.unbeurteilt; t = '<span class="pill ' + (offen ? "p-wait" : "p-ok") + '">' + esc(this.zahlenText(last)) + '</span> <span class="mut">' + esc(PROC.shortName(last.user)) + ', ' + esc(fmtTime(last.ts)) + '</span>'; }
    else t = '<span class="pill p-n">für diese Version noch nicht geprüft</span>' + (alt ? ' <span class="mut">frühere Version: ' + esc(this.zahlenText(alt)) + ' (' + esc(fmtTime(alt.ts)) + ')</span>' : '');
    return '<p class="clhint"><b>Kollisionsprüfung:</b> ' + t + (P ? ' <span class="mut">· Pflicht in «' + esc(P.name) + '»</span>' : '') + '</p>';
  }
};
