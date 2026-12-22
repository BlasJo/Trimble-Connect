/* Projekt-Extension: Übersicht nach Modellplan (Etappe 2) */
"use strict";
{
const $ = id => document.getElementById(id), esc = s => TC.esc(s);
const S = { cfg: {}, files: [], wb: null, plan: null, rows: [], extra: [], dups: [], sameContent: [], noHash: false, members: [], isAdmin: false, phase: "", can: PROC.can, noAccess: false };
const nameOf = id => PROC.nameOf(id);
const fmtTime = t => t ? new Date(t).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const myId = () => TC.user && TC.user.id;
const shortName = id => PROC.shortName(id);
const emailOf = id => PROC.emailOf(id);
const DAY = 864e5, SOON_DAYS = 14;
const fmtDate = d => d ? new Date(d).toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
const norm = h => String(h ?? "").split("\n")[0].trim().toLowerCase();
const isIfc = f => /\.ifc$/i.test(f.name) && !TC.inData(f.path);

function fail(e) { const el = $("err"); el.hidden = false; el.textContent = PLUR((e && e.message) || String(e)); console.error(e); }

/* ---- Modellplan und Abgleich (gemeinsame Logik in shared/plan.js) ---- */
const parsePlan = (wb, sheet) => PLAN.parse(wb, sheet), planSheets = wb => PLAN.sheets(wb), defaultDue = plan => PLAN.defaultDue(plan);
function match() { Object.assign(S, PLAN.match(S.plan, S.files, S.cfg)); PROC.planRows = S.rows; }
const STATUS = { geliefert: ["geliefert", "p-ok"], ueberfaellig: ["überfällig", "p-bad"], bald: ["bald fällig", "p-wait"], offen: ["nicht geliefert", "p-n"] };
const waitsForMe = row => !row.mit && row.proc.status === "running" && row.proc.stages[row.proc.index].persons.includes(myId()) && !row.proc.stages[row.proc.index].votes[myId()];
/* Gewählte Terminspalten (Einstellungen); die massgebende steht in S.cfg.dueCol */
function dueCols() { const l = (S.cfg.dueCols || []).filter(c => S.plan && S.plan.dateCols.some(d => d.title === c)); if (S.cfg.dueCol && !l.includes(S.cfg.dueCol)) l.unshift(S.cfg.dueCol); return l.length ? l : [S.cfg.dueCol || ""]; }
/* Revisionen: gezählt werden die Fassungen einer Datei, die in die Prüfung gingen (ältere aus dem Protokoll, dazu die aktuelle) */
function revInfo(r) {
  r.rev = 0; r.rel = null; r.cp = null; r.oldRevs = []; if (!r.file) return;
  const first = new Map();
  for (const e of PROC.eventsOf(r)) if (["vote", "close", "copy"].includes(e.type) && !r.fassungen.includes(e.versionId) && (!first.has(e.versionId) || e.ts < first.get(e.versionId))) first.set(e.versionId, e.ts);
  const old = [...first.keys()].sort((a, b) => first.get(a) - first.get(b)); r.oldRevs = old;
  /* Mit Versionsnummer von Trimble Connect; ohne sie zählt die Reihenfolge der geprüften Fassungen */
  const tc = typeof r.file.revision === "number", map = S.revMap[r.file.id];
  const revOf = f => r.fassungen.includes(f) ? (tc ? r.file.revision : old.length + 1) : tc ? ((map && map[f]) || null) : old.indexOf(f) + 1;
  r.rev = tc ? r.file.revision : old.length + 1; r.revOf = revOf;
  const doneOf = p => Math.max(0, ...p.stages.map(s => s.doneTs || 0));
  if (r.proc.status === "released") r.rel = { rev: r.rev, ts: doneOf(r.proc), cur: true };
  else for (const f of old.slice().reverse()) { const p = PROC.state(S.cfg, r, f); if (p.status === "released") { r.rel = { rev: revOf(f), ts: doneOf(p), cur: false, f }; break; } }
  const cps = PROC.eventsOf(r).filter(e => e.type === "copy").sort((a, b) => a.ts - b.ts), c = cps[cps.length - 1];
  if (c) r.cp = { rev: revOf(c.versionId), ts: c.ts, f: c.versionId };
  r.cps = {}; for (const e of cps) r.cps[e.stage] = { rev: revOf(e.versionId), ts: e.ts, f: e.versionId };
}
/* Versionsnummern früherer Fassungen bei Trimble Connect nachschlagen (nur für Dateien mit geprüften Vorversionen) */
S.revMap = {}; S.revList = {};
async function loadRevs() {
  const need = S.rows.filter(r => r.file && !r.mit && typeof r.file.revision === "number" && (r.file.revision > 1 || (r.oldRevs && r.oldRevs.length)) && !S.revMap[r.file.id]);
  if (!need.length) return;
  await Promise.all(need.map(async r => {
    try {
      const res = await TC.rest("files/" + encodeURIComponent(r.file.id) + "/versions"), list = Array.isArray(res) ? res : (res && (res.versions || res.items)) || [], m = {};
      const vl = [];
      for (const v of list) { const n = typeof v.revision === "number" ? v.revision : parseInt(v.revision, 10); if (!n) continue; for (const k of [v.versionId, v.hash, v.md5]) if (k) m[k] = n; vl.push({ n, keys: [v.hash, v.md5, v.versionId].filter(Boolean), date: v.modifiedOn || v.createdOn || null }); }
      S.revMap[r.file.id] = m; S.revList[r.file.id] = vl;
    } catch (e) { S.revMap[r.file.id] = {}; }
    revInfo(r);
  }));
  renderPlan(); if (abgOn()) renderAbg();
}
const revTxt = n => n ? "Version " + VNR(n) : "frühere Version";
/* Mit der Einstellung «Name der Abgabe» heisst eine abgegebene Version wie ihre letzte Abgabe (Vorabzug, Ausführung, Index A …); die Versionsnummer steht dahinter. fs: Fassung oder Liste von Fassungen */
/* key: in der Zeile einer bestimmten Abgabe heisst die Version nach DIESER Abgabe – nicht nach einer späteren, für die dieselbe Version nochmals abgegeben wurde */
const verAbg = (r, fs, key) => { if (S.cfg.verStil !== "abgabe" || !r || !fs) return ""; const l = [].concat(fs), all = PROC.eventsOf(r.mit || r).filter(e => e.type === "adone" && l.includes(e.versionId)), e = (key && all.filter(x => x.stage === key).pop()) || (key ? null : all.pop()); return e ? abName(e.stage) : ""; };
const verLbl = (r, fs, n, key) => { const a = verAbg(r, fs, key); return a ? a + " (" + revTxt(n) + ")" : revTxt(n); };
const ICO_UN = '<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h4l1.6 1.8h7.4A1.5 1.5 0 0 1 18 7.3v7.2a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 14.5z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.5 11h6m-2.4-2.6L12.7 11l-2.6 2.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/* Spalte «Freigegebener Stand»: welche Revision ist freigegeben, seit wann, und liegt sie beim Unternehmer? */
function relCell(r) {
  if (!r.file) return "";
  const rel = r.rel;
  if (!rel) return '<span class="mut">– noch nichts freigegeben –</span>';
  if (rel.cur && r.proc.bestand) return '<b>' + revTxt(rel.rev) + '</b> · ' + bestPill(r.proc.bestand) + ' <span class="mut small">vor ' + esc(PROC.bestDatum(r.proc.bestand) || "Einführung") + '</span>';
  return '<b>' + revTxt(rel.rev) + '</b> · ' + fmtDate(rel.ts) + ' · <span style="color:var(--ok);font-weight:600">' + (rel.cur ? "gültig" : "noch gültig") + '</span>';
}
/* Ist die freigegebene Revision für diesen Empfänger bereitgestellt? */
const provided = (r, z) => { const rel = r.rel, cp = (r.cps || {})[z.key]; return !!(rel && cp && (rel.cur ? r.fassungen.includes(cp.f) : cp.f === rel.f)); };
const openZiele = r => r.file && !r.mit && r.proc.status === "released" && !r.proc.bestand ? PROC.ziele(S.cfg).filter(z => z.zielOrdnerId && !provided(r, z)) : [];
/* Unterspalte je Empfänger: liegt die freigegebene Revision in dessen Zielordner? */
function zielCell(r, z) {
  if (!r.file || r.mit || !r.rel) return "";
  const rel = r.rel, cp = (r.cps || {})[z.key], d6 = t => fmtDate(t).slice(0, 6), can = S.can.kopieren && rel.cur && z.zielOrdnerId, at = ' data-copy1="' + r.n + '" data-ziel="' + esc(z.key) + '"', nm = esc(z.name);
  if (provided(r, z)) { const t = revTxt(rel.rev) + " liegt seit " + fmtDate(cp.ts) + " im Zielordner von «" + nm + "»." + (can ? " Klick kopiert erneut (legt eine neue Version an)." : ""); return can ? '<button class="un ok"' + at + ' title="' + t + '">' + ICO_UN + 'bereitgestellt ' + d6(cp.ts) + '</button>' : '<span class="un ok" title="' + t + '">' + ICO_UN + 'bereitgestellt ' + d6(cp.ts) + '</span>'; }
  if (rel.cur) { const txt = (cp ? "hat " + revTxt(cp.rev) + " · " : "") + (can ? "bereitstellen" : "noch nicht bereitgestellt"), t = (cp ? "Im Zielordner von «" + nm + "» liegt noch " + revTxt(cp.rev) + " vom " + fmtDate(cp.ts) + ". " : "Noch nicht im Zielordner von «" + nm + "». ") + (can ? "Klick kopiert " + revTxt(rel.rev) + " in den Zielordner." : ""); return can ? '<button class="un old"' + at + ' title="' + t + '">' + ICO_UN + txt + '</button>' : '<span class="un old" title="' + t + '">' + ICO_UN + txt + '</span>'; }
  return '<span class="un old" title="Diese Revision wurde für «' + nm + '» nie bereitgestellt.">' + ICO_UN + (cp ? "hat " + revTxt(cp.rev) : "nicht bereitgestellt") + '</span>';
}
/* Graue Pille «Bestand»: vor der Einführung der Extension freigegeben oder abgegeben – nicht hier geprüft */
const bestPill = e => '<span class="pill p-best" title="' + esc("Bestand: vor der Einführung übernommen" + (PROC.bestDatum(e) ? " (Stichtag " + PROC.bestDatum(e) + ")" : "") + " von " + shortName(e.user) + " am " + fmtDate(e.ts) + ". Nicht in der Extension geprüft.") + '">Bestand</span>';
const isBest = r => !!(r.proc && (r.proc.bestand || r.proc.nicht));
function procPill(p, row) {
  if (p.choose) return '<span class="pill p-wait" title="Für eine frühere Abgabe ist noch eine ältere Version vorgemerkt. Bevor die Prüfung beginnt, muss gewählt werden, für welche Abgabe diese Version gilt.">Abgabe wählen</span>';
  if (p.nicht) return '<span class="pill p-none" title="Bei der Einführung aus der Prüfung genommen (Stichtag ' + esc(PROC.bestDatum(p.nicht)) + '). ' + esc(PROC.BEST_NICHT) + '">aus der Prüfung genommen</span>';
  if (p.status === "none") return "";
  if (p.bestand) return '<span class="dots">' + p.stages.map(s => '<i class="d b" title="' + esc(s.name + ": vor Einführung – nicht in der Extension geprüft") + '"></i>').join("") + '</span> ' + bestPill(p.bestand) + ' <span class="mut small">' + (PROC.bestArt(p.bestand) === "abg" ? "abgegeben" : "freigegeben") + '</span>';
  const dots = '<span class="dots">' + p.stages.map((s, i) => '<i class="d ' + PROC.stageKind(s, i === p.index) + '" title="' + esc(s.name) + '"></i>').join("") + '</span> ';
  const cur = p.stages[p.index];
  if (p.status === "released") return dots + '<span class="pill p-ok">freigegeben</span>';
  if (p.status === "rejected") return dots + '<span class="pill p-bad">zurückgewiesen</span>';
  if (p.status === "unassigned") return dots + '<span class="pill p-wait">' + esc(cur.name) + ': niemand zugewiesen</span>';
  const open = cur.persons.filter(u => !cur.votes[u]).map(u => u === myId() ? "du" : shortName(u));
  return dots + '<span class="pill p-n">' + esc(cur.name) + ' ' + Object.keys(cur.votes).length + '/' + cur.persons.length + '</span>' +
    (open.length ? ' <span class="mut small" title="' + esc(open.join(", ")) + '">offen: ' + esc(open.slice(0, 3).join(", ")) + (open.length > 3 ? " +" + (open.length - 3) : "") + '</span>' : '');
}
/* Spalte «Stand»: Lieferung und Prüfung in einer Marke je Dokument. Werte für den Spaltenfilter: das Wort der Marke (laufend: «Stufe: in Prüfung»); dazu «bei mir offen» und Fristen */
const LIEF_TXT = { ueberfaellig: "Lieferung überfällig", bald: "Lieferung bald fällig" };
function standVals(r) {
  if (r.mit) return ["Begleitdatei"]; const p = r.proc; if (!r.file) return ["nicht geliefert"].concat(LIEF_TXT[r.status] ? [LIEF_TXT[r.status]] : []); if (!p || p.status === "none") return ["geliefert"];
  if (p.choose) return ["Abgabe wählen"]; if (p.nicht) return ["aus der Prüfung genommen"]; if (p.bestand) return ["Bestand"];
  if (p.status === "released") return ["freigegeben"]; if (p.status === "rejected") return ["zurückgewiesen"];
  const cur = p.stages[p.index] || {}; return [(cur.name || "Stufe") + (p.status === "unassigned" ? ": niemand zugewiesen" : ": in Prüfung")].concat(waitsForMe(r) ? ["bei mir offen"] : [], PROC.isLate(r) ? ["Prüfung überfällig"] : []);
}
/* Marke «Stand»: eine Marke, darunter klein die Stufe bzw. wer noch offen ist */
function standPill(r) {
  if (!r.file) { const s = STATUS[r.status] || STATUS.offen; return '<span class="pill ' + s[1] + '"' + (LIEF_TXT[r.status] ? ' title="' + esc(LIEF_TXT[r.status]) + (r.due ? " (Termin " + fmtDate(r.due) + ")" : "") + '"' : '') + '>' + (r.status === "offen" ? "nicht geliefert" : "nicht geliefert · " + s[0]) + '</span>' + aehnHtml(r); }
  const p = r.proc; if (!p || p.status === "none") return '<span class="pill p-ok">geliefert</span>';
  if (p.choose || p.nicht) return procPill(p, r);
  if (p.bestand) return bestPill(p.bestand) + ' <span class="mut small">' + (PROC.bestArt(p.bestand) === "abg" ? "abgegeben" : "freigegeben") + '</span>';
  if (p.status === "released") return '<span class="pill p-ok">freigegeben</span>';
  const cur = p.stages[p.index] || {}, stufe = esc(cur.name || "Stufe") + ' · Stufe ' + (p.index + 1) + '/' + p.stages.length, late = PROC.isLate(r) ? ' · <span class="lt">überfällig</span>' : '';
  if (p.status === "rejected") return '<span class="pill p-bad">zurückgewiesen</span> <span class="sts">in ' + stufe + '</span>';
  if (p.status === "unassigned") return '<span class="pill p-wait">niemand zugewiesen</span> <span class="sts">' + stufe + late + '</span>';
  const open = (cur.persons || []).filter(u => !cur.votes[u]).map(u => u === myId() ? "du" : shortName(u));
  return '<span class="pill p-n" title="' + esc(Object.keys(cur.votes).length + " von " + (cur.persons || []).length + " haben gemeldet") + '">in Prüfung</span> <span class="sts">' + stufe + late + (open.length ? ' · <span title="' + esc(open.join(", ")) + '">offen: ' + esc(open.slice(0, 3).join(", ")) + (open.length > 3 ? " +" + (open.length - 3) : "") + '</span>' : '') + '</span>';
}
/* Die Abgabe, für die die Prüfung läuft, steht vorne – nur wenn keine Spalte «Abgaben» sichtbar ist (dort steht sie schon) */
const standAbg = r => S.abgSicht ? '' : abPre(r);
function standCell(r) {
  if (r.mit) return '<div class="stc">' + (r.file ? standAbg(r) + standPill(r) + ' ' : '') + '<span class="mut small" title="Gleicher Plan in anderem Format. Geprüft wird «' + esc(r.mit.datei) + '»; diese Datei übernimmt den Stand und wird mitkopiert.">Begleitdatei zu ' + esc(PLAN.ext(r.mit.datei).toUpperCase()) + '</span></div>';
  return '<div class="stc">' + (r.file ? standAbg(r) : '') + standPill(r) + '</div>';
}
/* Unter dem Dateinamen: Version und Datum des Hochladens, Kopien, Begleitdateien (klein) */
function dverHtml(r) {
  if (!r.file) return ''; const tc = typeof r.file.revision === "number";
  const l = ['<span title="' + (tc ? "Version " + VNR(r.rev) + " in Trimble Connect" : "Trimble Connect liefert für diese Datei keine Versionsnummer. Die Extension zählt selbst (Versionen, die in die Prüfung gingen); die Zahl kann vom Explorer abweichen.") + ' Hochgeladen am ' + fmtDate(r.file.modifiedOn) + '.">' + esc(verLbl(r, r.fassungen, r.rev)) + (tc ? "" : " ⓘ") + ' · ' + fmtDate(r.file.modifiedOn).slice(0, 6) + '</span>'];
  if (!r.mit && r.begleit && r.begleit.length) l.push('<span title="' + esc("Begleitdateien: " + r.begleit.map(f => f.name).join(", ")) + '">+ ' + esc([...new Set(r.begleit.map(f => PLAN.ext(f.name).toUpperCase()))].join(", ")) + '</span>');
  return '<div class="dver">' + l.join(" · ") + (r.others ? ' <span class="pill p-wait" title="Gleicher Name, anderer Inhalt in einem anderen Ordner. Massgebend ist die neueste Datei.">andere Version vorhanden</span>' : '') + (r.identical ? ' <span class="pill p-n" title="Inhaltlich identische Datei in einem anderen Ordner. Der Freigabestand gilt für beide.">' + r.identical + ' identische Kopie' + (r.identical > 1 ? "n" : "") + '</span>' : '') + '</div>';
}

/* ---- Anzeige ---- */
function fillSelect(el, label, values, keep) {
  const cur = keep ? el.value : "";
  el.innerHTML = '<option value="">' + esc(label) + '</option>' + values.map(v => Array.isArray(v) ? v : [v, v]).map(v => '<option value="' + esc(v[0]) + '">' + esc(v[1]) + '</option>').join("");
  if (cur && [...el.options].some(o => o.value === cur)) el.value = cur;
}
function renderFilters() {
  const dc = dueCols(); $("fDue").hidden = $("lDue").hidden = dc.length < 2;
  $("fDue").innerHTML = dc.map(c => '<option value="' + esc(c) + '"' + (c === S.cfg.dueCol ? " selected" : "") + '>' + esc(c) + '</option>').join("");
}
/* Menü «Darstellung ▾»: frühere Versionen, Abgaben in einer Spalte oder je Spalte, massgebender Termin, Spalten wählen. Esc oder Klick daneben schliesst. */
function darZu(fokus) { const p = $("darPop"); if (p.hidden) return; p.hidden = true; $("bDar").setAttribute("aria-expanded", "false"); if (fokus) $("bDar").focus(); }
function darAuf() { const p = $("darPop"), b = $("bDar"); p.hidden = false; b.setAttribute("aria-expanded", "true");
  const rc = b.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight; p.style.left = Math.max(8, Math.min(rc.left, window.innerWidth - w - 8)) + "px";
  p.style.top = (rc.bottom + 4 + h > window.innerHeight - 4 && rc.top - 4 - h > 4 ? rc.top - 4 - h : rc.bottom + 4) + "px";
  const f = p.querySelector("label:not([hidden]) select, button"); if (f) f.focus(); }
$("bDar").onclick = e => { e.stopPropagation(); $("darPop").hidden ? darAuf() : darZu(); };
document.addEventListener("click", e => { if (!$("darPop").hidden && !(e.target.closest && e.target.closest("#darPop, #bDar"))) darZu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("darPop").hidden) { e.stopPropagation(); darZu(true); } });
window.addEventListener("resize", () => darZu());
document.addEventListener("scroll", e => { if (!$("darPop").hidden && !(e.target.closest && e.target.closest("#darPop"))) darZu(); }, true);
/* Phasen eines Modells für die Übersicht oben rechts */
function phaseOf(r) {
  const p = r.proc, out = []; if (abTerminUeber(r)) out.push("ablate"); /* Abgabe-Termin überschritten: zählt auch, wenn noch nichts geliefert ist */
  if (r.file && p.choose) return out.concat(["choose"]); if (!r.file || p.status === "none") return out;
  if (p.bestand) return out.concat(["bestand"]); /* Bestand zählt nicht zu «freigegeben» */
  if (p.status === "running") out.push("s:" + p.stages[p.index].key); else out.push(p.status);
  if (PROC.isLate(r)) out.push("late");
  return out;
}
/* ---- Tabelle der Übersicht: Spalten (ein-/ausblendbar), Filterzeile, Zeilen ---- */
const strip = h => String(h).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
S.cf = {}; S.hide = new Set();
const colKey = () => "fgCols." + ((TC.project || {}).id || "") + "." + (PROC.realId || myId() || "");
function loadCols() { ignLoad(); try { S.hide = new Set(JSON.parse(localStorage.getItem(colKey()) || "[]")); } catch (e) { S.hide = new Set(); } try { S.colW = JSON.parse(localStorage.getItem(colKey() + ".w") || "{}") || {}; } catch (e) { S.colW = {}; } try { localStorage.removeItem(colKey() + ".ord"); } catch (e) { /* egal */ } try { S.cf = JSON.parse(localStorage.getItem(colKey() + ".cf") || "{}") || {}; } catch (e) { S.cf = {}; } colAlt(); }
/* Frühere Spalten «Lieferung» und «Laufende Prüfung» sind in «Stand» aufgegangen: gemerkte Breiten, Filter und Ausblendungen dazu fallen weg */
function colAlt() { for (const k of ["lief", "frei"]) { S.hide.delete(k); S.hide.delete("+" + k); delete S.colW[k]; delete S.cf[k]; } }
/* Spaltenbreiten: die Tabelle ist immer so breit wie das Fenster; jede Spalte hat ein Gewicht (Standard oder von Hand gezogen, je Person im Browser gespeichert) */
S.colW = {};
/* Abgaben: «in einer Spalte» (Sammelspalte, Standard) oder «je Spalte» (eine Spalte je Abgabe); Wahl je Person im Browser und im Projekt gemerkt. ABGS_PT: Breite eines Punkts in px */
S.abgSp = (() => { try { return localStorage.getItem("pf.abgSp") === "je" ? "je" : "eins"; } catch (e) { return "eins"; } })();
const abgEins = () => abgOn() && S.abgSp !== "je", ABGS_PT = 70;
const COLW = { datei: 22, fach: 6, modell: 11, bauteil: 6, z: 6, ing: 5, stand: 18, rel: 13 };
/* Spalte rechts mit dem Knopf «Prüfen»: nur so breit, wenn eine Zeile ihn hat */
const actW = () => (S.planRows || []).some(r => r.file && r.proc && waitsForMe(r)) ? 84 : 14;
const colWt = c => S.colW[c.id] || COLW[c.id] || (c.id.startsWith("due:") ? 8 : c.id.startsWith("abg:") ? 10 : c.id === "abgs" ? Math.min(30, 6 + 6 * PROC.abgaben(S.cfg).length) : 9);
/* Spaltenwahl, Spaltenbreiten und Versionsfilter zusätzlich im Projekt ablegen (je Person), damit sie auf jedem Gerät gelten */
let viewT = null;
function viewSave() { clearTimeout(viewT); viewT = setTimeout(async () => { try { const f = await TC.dataSub(["Ansichten"], true); await TC.uploadText(f.id, "spalten_" + (PROC.realId || myId()) + ".json", JSON.stringify({ hide: [...S.hide], w: S.colW, verF: S.verF, abgSp: S.abgSp, zeit: new Date().toISOString() })); } catch (e) { console.warn("Ansicht nicht im Projekt gespeichert", e); } }, 2500); }
async function viewLoad() {
  if (S.viewLoaded) return; S.viewLoaded = true;
  try { const f = await TC.dataSub(["Ansichten"], false); if (!f) return; const it = (await TC.items(f.id) || []).find(i => i.name === "spalten_" + (PROC.realId || myId()) + ".json"); if (!it) return;
    const r = await fetch(await TC.downloadUrl(it.id)); if (!r.ok) return; const d = await r.json();
    S.hide = new Set(d.hide || []); S.colW = d.w || {}; colAlt(); if (d.verF) { S.verF = d.verF; $("fVer").value = d.verF; } if (d.abgSp === "je" || d.abgSp === "eins") { S.abgSp = d.abgSp; $("fAbgSp").value = d.abgSp; }
    if (Array.isArray(d.ign)) for (const id of d.ign) S.ignAlt.add(id); /* frühere persönliche Liste: wird ins Projekt übernommen */
    try { localStorage.setItem(colKey(), JSON.stringify([...S.hide])); localStorage.setItem(colKey() + ".w", JSON.stringify(S.colW)); localStorage.setItem("pf.verF", S.verF); localStorage.setItem("pf.abgSp", S.abgSp); } catch (e) { /* gilt dann nur für diese Sitzung */ }
    $("bFit").hidden = !Object.keys(S.colW).length; renderPlan(); renderLists(); applyTabs(); ignUebernehmen();
  } catch (e) { console.warn("Ansicht aus dem Projekt nicht lesbar", e); }
}
function saveW() { viewSave(); try { Object.keys(S.colW).length ? localStorage.setItem(colKey() + ".w", JSON.stringify(S.colW)) : localStorage.removeItem(colKey() + ".w"); } catch (e) { /* gilt dann nur für diese Sitzung */ } $("bFit").hidden = !Object.keys(S.colW).length; }
/* Schmales Fenster (unter 1400 px): Fachbereich, Bauteil, Z und ING sind als Vorgabe ausgeblendet. Was jemand über «Spalten wählen …» ausdrücklich einblendet (Merker «+id»), bleibt sichtbar. */
const ENG_PX = 1400, ENG_AUS = ["fach", "bauteil", "z", "ing"];
const engNow = () => (window.innerWidth || document.documentElement.clientWidth || 1600) < ENG_PX;
S.eng = engNow();
/* Mindestbreite je Spalte in Pixel: so breit, dass kein übliches Wort und kein Datum mitten durch getrennt wird. Reicht der Platz nicht, wird die Tabelle breiter als das Fenster und rollt seitlich
   («Dokument» und die Spalte mit den Knöpfen bleiben stehen). Von Hand gezogene Spalten dürfen schmaler sein. */
const txtW = (() => { const mem = new Map(); let cx = null; return (t, fett, px) => { const k = (fett ? "b" : "n") + px + t; if (mem.has(k)) return mem.get(k); if (!cx) { cx = document.createElement("canvas").getContext("2d"); } cx.font = (fett ? "600 " : "") + px + "px " + (getComputedStyle(document.body).fontFamily || "sans-serif"); const w = cx.measureText(t).width; mem.set(k, w); return w; }; })();
const wortW = (l, fett, px) => Math.max(0, ...l.flatMap(t => String(t || "").split(/[\s\/]+/)).filter(Boolean).map(t => txtW(t, fett, px)));
/* Längste Wörter, die in der Spalte vorkommen können (Marken sind fett, 12 px, mit 18 px Rand; die Zelle hat 12 px Rand) */
const COLWORT = { bcf: ["zugewiesen", "überfällig", "erledigt", "früherer"], rm: ["erledigt", "Vorabzug", "Ausführung"], stand: ["geliefert", "überfällig", "freigegeben", "zurückgewiesen", "zugewiesen", "Begleitdatei"], rel: ["freigegeben", "Version"], clash: ["veraltet", "akzeptiert", "beurteilt", "Fehlalarm"], abg: ["abgegeben", "Empfänger", "übersteuert", "nachlieferbar", "überschritten", "vorgemerkt", "ausgelassen", "freigegeben", "zurückgewiesen", "28.12.2026", "Modellplan"] };
function colMin(c) {
  if (S.colW[c.id]) return 44;
  const kopf = wortW([c.title], true, 13) + 16 + 24 /* ▾ Filter */, art = c.id.split(":")[0], feld = { objekt: "objekt", art: "art", fach: "fach", modell: "modell", bauteil: "bauteil", z: "z", ing: "ing" }[c.id];
  let inh = c.id === "datei" ? 178 : art === "due" ? txtW("28.12.2026", false, 13) + 14 : feld ? wortW(S.rows.map(r => r[feld]), false, 13) + 14 : 0;
  if (COLWORT[art]) inh = wortW(COLWORT[art].concat(art === "stand" ? PROC.allStages(S.cfg).map(s => s.name) : [], art === "stand" || art === "abg" ? PROC.abgaben(S.cfg).map(a => "«" + a.name + "»") : []), true, 12) + 32;
  if (art === "ziel") inh = wortW(COLWORT.abg, true, 12) + 32;
  /* Sammelspalte «Abgaben»: Platz für so viele Punkte, wie ein Dokument höchstens hat (bis vier); mehr rollen in der Zelle seitlich */
  if (c.id === "abgs") inh = Math.min(4, Math.max(1, ...S.rows.map(r => r.mit ? 0 : (abgOn() && PROC.abgInfo(S.cfg, r) || { list: [] }).list.length))) * ABGS_PT + 16;
  return Math.ceil(Math.max(44, kopf, inh || 96));
}
/* Breiten in Pixel: der Platz wird nach Gewicht verteilt; wer dabei unter seine Mindestbreite fiele, bekommt diese, der Rest teilt sich den übrigen Platz */
function colPx(cols) {
  const wrap = ($("tPlan").parentNode || {}).clientWidth || 1250, ACTW = actW(), avail = wrap - ACTW - 2, w = new Map(); let frei = cols.slice(), rest = avail;
  for (let again = true; again && frei.length;) { again = false; const s = frei.reduce((n, c) => n + colWt(c), 0); for (const c of frei.slice()) if (colWt(c) / s * rest < colMin(c)) { w.set(c.id, colMin(c)); rest -= colMin(c); frei = frei.filter(x => x !== c); again = true; } }
  if (frei.length) { const s = frei.reduce((n, c) => n + colWt(c), 0); for (const c of frei) w.set(c.id, Math.max(colMin(c), colWt(c) / s * rest)); }
  const tot = cols.reduce((n, c) => n + w.get(c.id), 0) + ACTW;
  /* Rollt die Tabelle seitlich, soll auch ganz rechts keine Spalte halb unter der festen Spalte «Dokument» stehen: Das Ende des Rollwegs liegt auf einer Spaltengrenze
     (wie die Einrastpunkte); dafür wird die Aktionsspalte rechts so viel breiter wie nötig. */
  let extra = 0; const smax = tot - wrap, d = w.get("datei") || 0;
  if (smax > 1 && cols[0] && cols[0].id === "datei") { let left = d; const b = []; for (const c of cols.slice(1)) { b.push(left - d); left += w.get(c.id); } b.push(left - d);
    const nx = b.find(x => x >= smax - 1); if (nx !== undefined && nx > smax + 1) extra = nx - smax; }
  return { w, tot: tot + extra, act: ACTW + extra };
}
/* Feste Spalte «Dokument»: Beim seitlichen Rollen rastet die Tabelle an den Spaltengrenzen ein (scroll-snap, CSS), damit keine Spalte halb unter der festen Spalte steht.
   Der Einrastpunkt liegt rechts der festen Spalte: scroll-padding-left = ihre Breite. Ab dem ersten Rollen zeigt ein Schatten die Kante («rolled»). */
function dcolPad(px) { const w = $("tPlan").parentNode; if (w && px > 0) w.style.scrollPaddingLeft = Math.round(px) + "px"; }
{ const w = $("tPlan").parentNode; if (w) w.addEventListener("scroll", () => w.classList.toggle("rolled", w.scrollLeft > 0), { passive: true }); }
function fitCols() { const cols = visCols(), x = colPx(cols); $("tPlan").style.minWidth = Math.round(x.tot) + "px"; dcolPad(x.w.get("datei")); { const a = $("tPlan").querySelector('col[data-col="_act"]'); if (a) a.style.width = x.act.toFixed(1) + "px"; } cols.forEach(c => { const e = [...$("tPlan").querySelectorAll("col[data-col]")].find(y => y.dataset.col === c.id); if (e) e.style.width = x.w.get(c.id).toFixed(1) + "px"; }); engMsg(); }
function colGroup(cols) { const x = colPx(cols); $("tPlan").style.minWidth = Math.round(x.tot) + "px"; dcolPad(x.w.get("datei")); return '<colgroup>' + cols.map(c => '<col data-col="' + esc(c.id) + '" style="width:' + x.w.get(c.id).toFixed(1) + 'px">').join("") + '<col data-col="_act" style="width:' + x.act.toFixed(1) + 'px"></colgroup>'; }
/* Hinweis unter der Tabelle, solange Spalten wegen der Fensterbreite ausgeblendet sind */
function engMsg() { const e = $("engMsg"); if (!e) return; const l = S.eng ? planCols().filter(c => ENG_AUS.includes(c.id) && !S.hide.has(c.id) && !S.hide.has("+" + c.id)) : []; e.hidden = !l.length; if (l.length) e.textContent = " Schmales Fenster: " + l.map(c => "«" + c.title + "»").join(", ") + (l.length === 1 ? " ist" : " sind") + " ausgeblendet («Darstellung › Spalten wählen …» blendet " + (l.length === 1 ? "sie" : "sie alle") + " wieder ein)."; }
const wbr = t => esc(t).replace(/([_\/])/g, "$1<wbr>");
function planCols() {
  const dc = dueCols(), multi = dc.length > 1, ziele = [], G = "Freigegebener Stand";
  const cols = [
    { id: "datei", title: "Dokument", tip: "Dateiname gemäss Modellplan", fix: true, fv: r => [r.dateiText || r.datei], html: r => (r.file ? '<a href="#" class="open3d" data-n="' + r.n + '" title="' + (r.art === "Modell" ? "Im 3D-Viewer öffnen" : r.file && PLAN.ext(r.file.name) === "pdf" ? "Planvergleich und Prüfung öffnen (eigenes Fenster)" : "Datei öffnen (neues Fenster)") + '">' + wbr(r.dateiText || r.datei) + '</a>' : wbr(r.dateiText || r.datei)) + (r.art !== "Modell" ? ' <span class="pill p-none">' + esc(r.art) + '</span>' : '') + dverHtml(r) },
    /* Objekt und Dokumentart: anfangs ausgeblendet (Objekt steht als Gruppenzeile, die Art als Marke beim Dokument); einblenden, um danach zu filtern */
    { id: "objekt", title: "Objekt", aus: true, html: r => esc(r.objekt) }, { id: "art", title: "Dokumentart", aus: true, html: r => esc(r.art || "Modell") },
    /* Prüfprozess: nur wenn es neben «Standard» weitere gibt; anfangs ausgeblendet */
    ...(PROC.prozesse(S.cfg).length ? [{ id: "proz", title: "Prüfprozess", aus: true, tip: "Welcher Prüfprozess für das Dokument gilt (Einstellungen › Prüfstufen & Prüfende)", fv: r => [PROC.procOf(S.cfg, r.mit || r).name || "Prozess"], html: r => esc(PROC.procOf(S.cfg, r.mit || r).name || "Prozess") }] : []),
    { id: "fach", title: "Fachbereich", html: r => esc(r.fach) }, { id: "modell", title: "Fachmodell", html: r => esc(r.modell) }, { id: "bauteil", title: "Bauteil", html: r => esc(r.bauteil) }, { id: "z", title: S.cfg.colZ || (S.cfg.colTitles || {}).z || "Z", fv: r => PROC.kuerzel(r.z), html: r => esc(r.z) }, { id: "ing", title: S.cfg.colIng || (S.cfg.colTitles || {}).ing || "ING", fv: r => PROC.kuerzel(r.ing), html: r => esc(r.ing) }
  ].concat(dc.map(c => ({ id: "due:" + c, title: (c || "Termin") + (c === S.cfg.dueCol && multi ? " ●" : ""), tip: c === S.cfg.dueCol && multi ? "massgebend für «überfällig» und «bald fällig»" : "", nw: true, date: r => c === S.cfg.dueCol ? r.due : (r.dates || {})[c], html: r => c === S.cfg.dueCol ? fmtDate(r.due) : '<span class="mut">' + fmtDate((r.dates || {})[c]) + '</span>' })), [
    { id: "stand", title: "Stand", tip: "Lieferung und Prüfung in einem: nicht geliefert, in Prüfung (Stufe), zurückgewiesen, freigegeben …", nw: true, fv: standVals, html: standCell },
  ], abgEins() ? [{ id: "abgs", title: "Abgaben", tip: "Alle Abgaben des Dokuments als kleiner Zeitstrahl, in der eingestellten Reihenfolge. Zeigen auf einen Punkt nennt den Stand; Klick zeigt den Eintrag im Zeitstrahl des Detailfensters.", fv: abgsVals, fvOrd: abgsOrd, html: r => abgsCell(r, { cur: true, whole: !(r.mit || r).file }) }] : abgOn() ? PROC.abgaben(S.cfg).map(abgColDef) : [{ id: "rel", title: G, tip: "Welche Version ist freigegeben und seit wann?", nw: true, html: r => r.mit ? '<span class="mut small">siehe ' + esc(PLAN.ext(r.mit.datei).toUpperCase()) + '</span>' : relCell(r) }
  ], ziele.map(z => ({ id: "ziel:" + z.key, title: "Bereitgestellt: " + (z.name || "Empfänger"), tip: "Bereitstellung für «" + (z.name || "") + "»: liegt die freigegebene Version im Zielordner?", nw: true, html: r => zielCell(r, z) })));
  /* Kollisionen: Stand der letzten abgeschlossenen Kollisionsprüfung der aktuellen Version (shared/clashstate.js) */
  { const cc = CLASHSTATE.spalteDef(S.cfg, () => S.rows), h0 = cc.html, t0 = cc.text;
    /* Fehlt die Pflicht-Kollisionsprüfung, obwohl die Stufe schon abgeschlossen ist (übersteuert oder ohne Prüfung gemeldet), steht weiter «fehlt» da – statt einer leeren Zelle */
    const fehlt = r => { if (r.mit || !r.file || !r.proc || r.proc.status === "none" || r.proc.status === "rejected" || r.proc.bestand || r.proc.nicht) return null; const P = clashPflichtFehlt(r); if (!P) return null; const st = r.proc.stages.find(s => s.key === P.key); return st && st.complete ? P : null; };
    cc.text = r => t0(r) || (fehlt(r) ? "fehlt" : "");
    cc.fv = r => cc.text(r).split(" · ").map(cfOhneZahl).filter(Boolean);
    cc.html = r => { const h = h0(r); if (h) return h; const P = fehlt(r); return P ? '<span class="pill p-bad" title="Für diese Version gibt es keine abgeschlossene Kollisionsprüfung. Sie ist Pflicht in «' + esc(P.name) + '»; die Stufe wurde ohne sie abgeschlossen (übersteuert oder ohne Prüfung gemeldet).">fehlt</span>' : ""; };
    cols.push(cc); }
  /* BCF-Themen aus Trimble Connect je Dokument (shared/bcfstand.js) und je Empfänger eine Spalte «Rückmeldung …» */
  if (typeof BCFSTAND !== "undefined") { cols.push(bcfSpalte("intern")); for (const e of BCFSTAND.empfAktiv(S.cfg)) cols.push(rmSpalte(e)); if (BCFSTAND.internAktiv(S.cfg)) cols.push(bcfSpalte("andere")); }
  return cols;
}
/* Spalte einer einzelnen Abgabe (Darstellung «Abgaben: je Spalte»); auch Vorlage für den Text beim Zeigen auf einen Punkt der Sammelspalte */
const abgColDef = a => ({ id: "abg:" + a.key, title: a.name || "Abgabe", fv: r => { const p = (r.mit ? [] : abgsPunkte(r)).find(x => x.key === a.key); return p ? [p.lab] : []; }, tip: "Abgabe «" + (a.name || "") + "»: welche Version ist vorgemerkt oder abgegeben?", html: r => { const x = ((PROC.abgInfo(S.cfg, r.mit || r) || {}).list || []).find(y => y.key === a.key), f = !x && abFree(r.mit || r).find(e => e.stage === a.key); return x ? abLine(r.mit || r, x) : f ? abZiel(r.mit || r, f) + " · abgegeben " + fmtDate(f.ts) + ovrPill(r.mit || r, f.versionId, f.ts) : ""; } });
/* Spalten mit «aus» sind ausgeblendet, bis sie über «Spalten wählen …» zugeschaltet werden (Merker «+id») */
const colHidden = c => S.hide.has(c.id) || ((!!c.aus || (S.eng && ENG_AUS.includes(c.id))) && !S.hide.has("+" + c.id));
/* ---- Je Dokument eine Hauptzeile (aktuelle Version, alle Abgaben) und darunter eine dünne Zeile «Früher:» mit den früheren Versionen ---- */
const VCOLS = ["stand", "rel"];
S.verF = (() => { try { return localStorage.getItem("pf.verF") || "all"; } catch (e) { return "all"; } })();
/* Versionen eines Dokuments: aktuelle Version, dann frühere Versionen (neuste zuerst; sie stehen in der Zeile «Früher:»). Filter S.verF: all | rel (nur frühere, die vorgemerkt oder abgegeben sind) | cur (keine früheren) */
function verLines(r) {
  if (r.mit || !r.file) return [{ cur: true, whole: true }];
  const ab = abgOn() ? PROC.abgInfo(S.cfg, r) : null, list = ab ? ab.list : [], evs = PROC.eventsOf(r), olds = new Map(), same = [];
  const add = (f, rev, date) => { if (!f || isCurF(r, f)) return; const o = olds.get(f) || {}; olds.set(f, { f, rev: rev || o.rev || (r.revOf ? r.revOf(f) : null) || null, date: date || o.date || null }); };
  for (const f of r.oldRevs || []) add(f);
  for (const e of evs) if (e.type === "arel" || e.type === "adone") add(e.versionId);
  for (const e of PROC.bestList(r)) add(e.versionId, (e.content || {}).revision || null); /* als Bestand übernommene frühere Versionen */
  for (const v of S.revList[r.file.id] || []) { if (v.keys.some(k => isCurF(r, k))) { if (v.n !== r.rev) same.push(v.n); continue; } add(v.keys.find(k => olds.has(k) || evs.some(e => e.versionId === k)) || v.keys[0], v.n, v.date); }
  /* Dieselbe frühere Version kann zweimal auftauchen: einmal mit Nummer aus der Versionsliste von Trimble Connect (ohne Ereignisse), einmal aus dem Protokoll (ohne Nummer),
     wenn die Kennungen nicht übereinstimmen. Solche Paare werden zusammengelegt: älteste ohne Nummer zur niedrigsten Nummer ohne Ereignisse. */
  { const hat = f => evs.some(e => e.versionId === f), first = f => Math.min(...evs.filter(e => e.versionId === f).map(e => e.ts)), un = [...olds.values()].filter(o => !o.rev && hat(o.f) && !/^pu:/.test(o.f)) /* «pu:…» = Fassung aus der Projektübernahme, gibt es in Trimble Connect nicht */.sort((x, y) => first(x.f) - first(y.f)), num = [...olds.values()].filter(o => o.rev && !hat(o.f)).sort((x, y) => x.rev - y.rev);
    for (let i = 0; i < Math.min(un.length, num.length); i++) { olds.delete(un[i].f); olds.delete(num[i].f); olds.set(un[i].f, { f: un[i].f, rev: num[i].rev, date: num[i].date || un[i].date }); } }
  const abOf = f => list.filter(a => { const x = a.done ? a.done.versionId : a.pin ? a.pin.f : null; return x === f; });
  const out = [{ cur: true, whole: !ab, same: same.sort((x, y) => x - y) }];
  if (S.verF !== "cur") for (const o of [...olds.values()].sort((x, y) => (y.rev || 0) - (x.rev || 0))) { o.abs = abOf(o.f); o.known = evs.some(e => e.versionId === o.f); if (S.verF === "all" || o.abs.length) out.push(o); }
  return out;
}
/* Zelle in der Spalte einer Abgabe: steht immer in der Hauptzeile des Dokuments, gleich welche Version abgegeben oder vorgemerkt ist; eine frühere Version wird vorne genannt */
/* Knöpfe zum Abgeben stehen nicht in der Liste, sondern im Reiter «Abgaben» und im Detailfenster; die Spalten zeigen Datum und Stand */
/* Laufende Abgabe: betroffene Zeilen zeigen «wird abgegeben …», alle Knöpfe zum Abgeben sind gesperrt, bis sie fertig ist */
S.abBusy = new Set();
const abBusyTip = "Es läuft gerade eine Abgabe. Bitte warten, bis sie fertig ist.";
const abBusyTxt = '<span class="abbusy" role="status">wird abgegeben …</span>';
const abIsBusy = (r, key) => S.abBusy.has(r.n + "|" + key) || (key == null && [...S.abBusy].some(k => k.startsWith(r.n + "|")));
function abBusySet(list, on) { for (const x of list) on ? S.abBusy.add(x.r.n + "|" + x.a.key) : S.abBusy.delete(x.r.n + "|" + x.a.key); if ($("tPlan").tBodies[0]) renderBody(); else renderAbBar(); renderAbgTab(); }
function abBusyStop() { if (!S.abBusy.size) return false; toast(abBusyTip); return true; }
const abDis = () => PROC.einrichtung ? ' disabled title="Abgeben ist ' + PROC.EINR_AB + ' (die Extension ist in der Einrichtung)."' : S.abBusy.size ? ' disabled title="' + abBusyTip + '"' : '';
/* Bereite Version für eine spätere Abgabe verwenden (z. B. statt Vorabzug direkt Ausführung): nur für die aktuelle Version; mögliche Ziele sind die späteren, noch offenen Abgaben des Dokuments */
function abUmZiele(r, a) { if (!r.file || !a.pin || !isCurF(r, a.pin.f)) return []; const l = (PROC.abgInfo(S.cfg, r) || {}).list || [], i = l.findIndex(x => x.key === a.key); return i < 0 ? [] : l.slice(i + 1).filter(x => !x.done); }
async function abUm(r, key) {
  if (abBusyStop()) return;
  const l = (PROC.abgInfo(S.cfg, r) || {}).list || [], a = l.find(x => x.key === key), ziele = a ? abUmZiele(r, a) : []; if (!ziele.length) return;
  const frei = z => PROC.state(S.cfg, r, null, { stufen: (PROC.abgaben(S.cfg).find(x => x.key === z.key) || {}).stufen }).status === "released";
  const ziel = await new Promise(res => { const d = document.createElement("dialog");
    d.innerHTML = '<h2 style="margin-top:0">Für welche Abgabe?</h2><p class="mut small">' + esc(r.datei) + ' · ' + esc(revTxt(r.rev)) + ' · bisher bereit für ' + abChip(a) + '</p>' +
      ziele.map((z, i) => '<label class="abopt"><input type="radio" name="abu" value="' + esc(z.key) + '"' + (i ? "" : " checked") + '> ' + abChip(z) + ' <span>Termin ' + fmtDate(z.termin) + ' · ' + (frei(z) ? "wird direkt vorgemerkt" : "für diese Abgabe sind noch Stufen offen – die Prüfung läuft dafür weiter") + '</span></label>').join("") +
      '<p class="abw small">«' + esc(a.name) + '» wird für dieses Dokument ausgelassen' + (ziele.length > 1 ? ' (ebenso Abgaben, die vor der gewählten liegen)' : '') + '. Das steht im Verlauf und lässt sich im Detailfenster mit «Wieder aufnehmen» rückgängig machen.</p>' +
      '<div class="btns"><button class="pri" id="abuOk">Ändern</button><button id="abuNo">Abbrechen</button></div>';
    document.body.appendChild(d); const fin = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#abuOk").onclick = () => { const c = d.querySelector("input[name=abu]:checked"); fin(c ? c.value : null); }; d.querySelector("#abuNo").onclick = () => fin(null); d.addEventListener("cancel", e => { e.preventDefault(); fin(null); }); d.showModal(); });
  if (!ziel) return;
  const i = l.findIndex(x => x.key === key), j = l.findIndex(x => x.key === ziel), z = l[j], direkt = frei(z);
  let alt = {}; try { alt = await PROC.offeneTodos(S.cfg, r); } catch (x) { console.warn(x); }
  for (const x of l.slice(i, j)) if (!x.done && !x.skip) await PROC.abgSkip(r, x.key, true);
  await PROC.abgUm(r, ziel);
  /* Schon offene Aufgaben tragen noch den Namen der früheren Abgabe: Kommentar, was jetzt gilt (die Prüfung läuft weiter, die Aufgabe bleibt gültig) */
  if (Object.keys(alt).length) PROC.bg("Hinweis in den Aufgaben zu «" + r.datei + "»", () => PROC.todoHinweis(alt, "«" + r.datei + "» läuft jetzt für «" + z.name + "» (bisher «" + a.name + "»). Diese Aufgabe gilt weiter; die bisherigen Prüfungen zählen mit.")); /* ab jetzt läuft die Version für die gewählte Abgabe – überall (Spalte «Laufende Prüfung», Aufgaben) */
  if (direkt) await PROC.abgPin(r, ziel, r.fassung);
  /* laufen für die gewählte Abgabe noch Stufen: die Prüfenden der nächsten Stufe benachrichtigen (im Hintergrund) */
  if (!direkt) PROC.bg("Benachrichtigung zu «" + r.datei + "»", async () => { const n = await PROC.notifyNext(S.cfg, r); if (n.errors && n.errors.length) throw new Error("Nicht benachrichtigt: " + n.errors.join("; ")); });
  abRefresh(); toast("«" + r.datei + "»: " + revTxt(r.rev) + (direkt ? " ist jetzt für «" + z.name + "» vorgemerkt." : " läuft jetzt für «" + z.name + "»; dafür sind noch Stufen offen."));
}
/* Dokument ohne Termin im Modellplan: Läuft die Abgabe, steht «wird abgegeben …» in der ersten Abgabe-Spalte (abgegeben wird im Reiter «Abgaben» oder im Detailfenster) */
const abFreeBtn = (q, key) => abIsBusy(q, null) && (PROC.abgaben(S.cfg)[0] || {}).key === key ? abBusyTxt : "";
/* Termin der Abgabe ist vorbei und es ist noch nicht abgegeben */
/* Vermerk, wenn der Termin der Abgabe im Modellplan fehlt, aber schon abgegeben wurde oder die Prüfung dafür läuft */
const abTf = a => a && a.terminFehlt ? ' <span class="pill p-wait" title="Im Modellplan steht für «' + esc(a.name) + '» kein Termin mehr. ' + (a.done ? "Die Abgabe ist erfolgt und bleibt sichtbar." : "Die Prüfung läuft weiter; abgeben lässt sich erst, wenn der Termin wieder eingetragen ist.") + '">Termin fehlt im Modellplan</span>' : '';
const abTermin = a => a.terminFehlt ? '<span class="abw">Termin fehlt im Modellplan</span>' : a.frei && !a.termin ? 'ohne Termin' : 'Termin ' + fmtDate(a.termin);
/* Hat das Dokument eine Abgabe, deren Termin überschritten ist und die noch nicht abgegeben wurde? (Kennzahl «Abgabe-Termin überschritten») */
function abTerminUeber(r) { if (r.mit || !abgOn()) return false; const ab = PROC.abgInfo(S.cfg, r); return !!ab && !ab.nicht && ab.list.some(a => !a.vorBest && abLate(a)); }
function abLate(a) { return a && !a.done && !a.skip && !a.frei && a.termin && dayDate(PROC.dayStamp(a.termin)) < abToday() ? ' <span class="pill p-bad" title="Der Termin dieser Abgabe (' + fmtDate(a.termin) + ') ist überschritten und es ist noch nicht abgegeben.">Termin überschritten</span>' : ""; }
function abgCell(c, r, l) {
  const key = c.id.slice(4), q = r.mit || r;
  if (l.whole || r.mit) { if (r.mit) return l.cur ? '<span class="mut small">siehe ' + esc(PLAN.ext(r.mit.datei).toUpperCase()) + '</span>' : ''; const w = ((PROC.abgInfo(S.cfg, r) || {}).list || []).find(x => x.key === key); if (w) return abLine(r, w, true) + abLate(w) + abTf(w);
    /* ohne Termin: Was schon abgegeben ist, steht in der Spalte seiner Abgabe */
    const eig = c.html(r), fr = abFreeBtn(r, key); return [eig, fr].filter(Boolean).join(" ") || '<span class="mut">–</span>'; }
  const a = ((PROC.abgInfo(S.cfg, q) || {}).list || []).find(x => x.key === key);
  if (!a) { /* ohne Termin im Modellplan */
    return abFreeBtn(q, key) || '<span class="mut" title="Im Modellplan steht für diese Abgabe kein Termin">–</span>'; }
  /* Abgegeben oder vorgemerkt ist eine frühere Version: die Version vorne nennen (die Zelle selbst nennt nur die Version beim Empfänger) */
  const f = a.done ? a.done.versionId : a.pin ? a.pin.f : null, alt = f && !isCurF(q, f) && !abIsBusy(q, a.key);
  const vp = alt ? '<span class="abv" title="Für «' + esc(a.name) + '» ' + (a.done ? 'abgegeben' : 'vorgemerkt') + ' ist eine frühere Version, nicht die aktuelle (' + esc(revTxt(q.rev)) + ')">' + esc(revTxt(q.revOf ? q.revOf(f) : null)) + '</span> · ' : '';
  return vp + abLine(q, a, true) + (a.done || a.pin || abRunning(q, a) ? abLate(a) : '') + abTf(a);
}
/* ---- Sammelspalte «Abgaben»: je Abgabe ein Punkt auf einer waagrechten Linie (wie der Zeitstrahl im Detailfenster). Unter dem Punkt der Name der Abgabe und eine kurze Angabe;
   Marken (Links fehlen, übersteuert, Ersatz …) als ⚠. Der volle Text der heutigen Zelle steht beim Zeigen auf den Punkt (und beim Antippen von ⚠). Knöpfe stehen keine darunter (abgeben: Reiter «Abgaben», Detailfenster). ---- */
const ABGS_TPL = document.createElement("template");
/* Heutige Zelle der Abgabe (Darstellung «je Spalte») als Text und ihre Marken; Knöpfe gehören nicht dazu */
function abgsZelle(r, a, l) {
  ABGS_TPL.innerHTML = abgCell(abgColDef(a), r, l); ABGS_TPL.content.querySelectorAll("button").forEach(b => b.remove());
  const el = [...ABGS_TPL.content.querySelectorAll(".pill, .mut.small")], mk = el.map(x => x.textContent.trim()).filter(t => t && t !== "Termin überschritten" && !/^siehe /.test(t));
  el.forEach(x => { if (x.textContent.trim() === "Termin überschritten") x.remove(); else x.textContent = " · " + x.textContent.trim().replace(/^·\s*/, ""); }); /* «überschritten» nennt der Punkt selbst (mit Datum) */
  return { txt: ABGS_TPL.content.textContent.replace(/\s+/g, " ").replace(/(\s*·\s*)+/g, " · ").replace(/^ · | · $/g, "").trim(), mk: [...new Set(mk)] };
}
const abgsD = t => t ? fmtDate(t).slice(0, 6) : "";
const abgsLate = a => !a.done && !a.skip && !a.frei && !!a.termin && dayDate(PROC.dayStamp(a.termin)) < abToday();
/* Punkte eines Dokuments: { key, name, cls, lab, dat, bad, mk, tip, done }
   lab: Stand dieser Abgabe in einem kurzen Wort (steht unter dem Namen); dat: Datum über dem Punkt – vor der Abgabe der Termin aus dem Modellplan, danach das Datum der Abgabe */
function abgsPunkte(r, l) {
  const q = r.mit || r, ab = PROC.abgInfo(S.cfg, q); l = l || { cur: true, whole: !q.file };
  if (!ab) { const fr = abFree(q), ord = PROC.abgaben(S.cfg).map(a => a.key); return fr.sort((x, y) => ord.indexOf(x.stage) - ord.indexOf(y.stage)).map(e => { const a = PROC.abgaben(S.cfg).find(x => x.key === e.stage) || { key: e.stage, name: abName(e.stage) }, z = abgsZelle(q, a, l);
    return { key: e.stage, name: a.name || "Abgabe", cls: "ok", lab: "abgegeben", dat: abgsD(e.ts), mk: z.mk, tip: z.txt, done: true }; }); }
  return ab.list.map(a => { const z = abgsZelle(q, a, l), late = abgsLate(a) && !ab.nicht; let cls, lab, bad = false, tip = z.txt, dat = abgsD(a.termin);
    if (abIsBusy(q, a.key)) { cls = "wait"; lab = "wird abgegeben"; }
    else if (a.done && a.done.bestand) { cls = "best"; lab = "Bestand"; dat = abgsD(a.termin || a.done.ts); tip += " · Bestand: vor der Einführung der Extension abgegeben, die Abgabe selbst ist nicht in der Extension belegt."; }
    else if (a.done) { const ub = abUeb(q, a.done); cls = ub ? "ueb" : "ok"; lab = ub ? "überholt" : "abgegeben"; dat = abgsD(a.done.ts); if (ub) tip += " · überholt durch «" + ub.name + "»"; }
    else if (a.skip) { cls = "aus"; lab = a.vorBest ? "erledigt" : "ausgelassen"; }
    else if (a.pin) { cls = "wait"; lab = late ? "überfällig" : "vorgemerkt"; bad = late; }
    else if (abRunning(q, a)) { const rej = q.proc && q.proc.status === "rejected"; cls = rej ? "wait rej" : "wait"; lab = rej ? "zurückgewiesen" : late ? "überfällig" : "in Prüfung"; bad = rej || late; }
    else { cls = "plan" + (late ? " late" : ""); lab = late ? "überfällig" : a.terminFehlt ? "Termin fehlt" : a.termin ? "offen" : "ohne Termin"; bad = late; }
    if (late) tip += " · Termin " + fmtDate(a.termin) + " überschritten";
    return { key: a.key, name: a.name || "Abgabe", cls, lab, dat, bad, mk: z.mk, tip, done: !!a.done }; });
}
/* Spaltenfilter der Sammelspalte: je Abgabe ein Wert «Name: Stand» (z. B. «Vorabzug: abgegeben»), dazu «Links unvollständig», wenn in einem abgegebenen Modell Links fehlen;
   ohne Abgabe «keine Abgabe» (wie in der Zelle). Eine Zeile bleibt, wenn einer ihrer Werte angekreuzt ist. Sortiert nach der Reihenfolge der Abgaben. */
const abgsVals = r => { if (r.mit) return []; const l = abgsPunkte(r).map(p => p.name + ": " + p.lab); if (linkOpen(r)) l.push("Links unvollständig"); return l.length ? l : ["keine Abgabe"]; };
const abgsOrd = v => { const i = PROC.abgaben(S.cfg).findIndex(a => v.startsWith((a.name || "Abgabe") + ": ")); return (i < 0 ? 99 : 10 + i) + v; };
/* Unter dem Strahl steht nur «wird abgegeben …», solange eine Abgabe läuft (Knöpfe zum Abgeben: Reiter «Abgaben» und Detailfenster) */
const abgsKnopf = q => abIsBusy(q, null) ? abBusyTxt : "";
function abgsCell(r, l) {
  if (r.mit) return l.cur ? '<span class="mut small">siehe ' + esc(PLAN.ext(r.mit.datei).toUpperCase()) + '</span>' : '';
  const pts = abgsPunkte(r, l), kn = abgsKnopf(r), last = pts.reduce((m, p, i) => p.done ? i : m, -1);
  if (!pts.length) return '<span class="mut small">keine Abgabe</span>' + (kn ? '<div class="asgo">' + kn + '</div>' : '');
  return '<div class="as"><ol class="asl">' + pts.map((p, i) => '<li class="asp as-' + p.cls.replace(" ", " as-") + (i && i <= last ? " gl" : "") + (i < last ? " gr" : "") + '" data-abk="' + esc(p.key) + '">' +
    '<button type="button" class="asb" data-zsv="zsA-' + esc(p.key) + '" data-n="' + r.n + '" title="' + esc(p.name + ": " + p.tip + " – Klick zeigt den Eintrag im Zeitstrahl") + '"><span class="asdt">' + (esc(p.dat) || "&nbsp;") + '</span><span class="asd" aria-hidden="true"></span><span class="asn">' + esc(p.name) + '</span><span class="asx' + (p.bad ? " bad" : "") + '">' + esc(p.lab) + '</span></button>' +
    (p.mk.length ? '<button type="button" class="asw" data-abpop="' + esc(p.name + ": " + p.tip) + '" title="' + esc(p.mk.join(" · ")) + '" aria-label="Hinweis zu «' + esc(p.name) + '»: ' + esc(p.mk.join(", ")) + '">⚠</button>' : '') + '</li>').join("") + '</ol>' + (kn ? '<div class="asgo">' + kn + '</div>' : '') + '</div>';
}
/* ⚠ antippen: voller Text in einem kleinen Fenster (schliesst beim nächsten Klick, beim Rollen und mit Esc) */
function abgsPopZu() { const p = $("abPop"); if (p) p.remove(); }
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("#tPlan [data-abpop]"); if (!b) { if (!(e.target.closest && e.target.closest("#abPop"))) abgsPopZu(); return; }
  e.stopPropagation(); const war = $("abPop") && $("abPop").dataset.von === b.dataset.abpop; abgsPopZu(); if (war) return;
  const p = document.createElement("div"); p.id = "abPop"; p.setAttribute("role", "tooltip"); p.dataset.von = b.dataset.abpop; p.textContent = b.dataset.abpop; document.body.appendChild(p);
  const rc = b.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 16); p.style.maxWidth = w + "px"; p.style.left = Math.max(8, Math.min(rc.left - 20, window.innerWidth - p.offsetWidth - 8)) + "px"; p.style.top = (rc.bottom + 4 + p.offsetHeight > window.innerHeight ? Math.max(8, rc.top - p.offsetHeight - 4) : rc.bottom + 4) + "px"; }, true);
document.addEventListener("keydown", e => { if (e.key === "Escape") abgsPopZu(); });
document.addEventListener("scroll", abgsPopZu, true);
/* Kurze Marke zu einer früheren Version in der Zeile «Früher:» – nur, was wichtig ist (zurückgewiesen, übersteuert, Bestand, aus der Prüfung genommen, ersetzt).
   Eine nicht abgeschlossene Prüfung einer früheren Version gilt als «überholt» (wie bisher) und bekommt keine Marke. */
function altMarke(r, o) {
  const ob = PROC.bestOf(r, o.f); if (ob) return PROC.bestArt(ob) === "nicht" ? '<span class="pill p-none">aus der Prüfung genommen</span>' : bestPill(ob);
  const m = [], list = ((abgOn() && PROC.abgInfo(S.cfg, r)) || { list: [] }).list;
  if (o.known) { const st = PROC.state(S.cfg, r, o.f).status;
    if (st === "rejected") m.push('<span class="pill p-bad">zurückgewiesen</span>');
    else if (st === "released" && !abgOn()) m.push('<span class="pill p-ok">freigegeben</span>');
    const ovr = list.filter(a => a.rels.some(e => e.versionId === o.f) && !a.rels.some(e => e.versionId === o.f && e.type !== "ovr")), ab = ovr.some(a => (a.dones || []).some(e => e.versionId === o.f));
    if (ovr.length) m.push('<span class="pill p-wait" title="Diese Version wurde nicht freigegeben, sondern übersteuert' + (ab ? " und abgegeben" : "") + ' (die Prüfung lief weiter).">übersteuert' + (ab ? " abgegeben" : "") + '</span>'); }
  const ers = list.filter(a => a.done && a.done.versionId !== o.f && (a.dones || []).some(e => e.versionId === o.f));
  if (ers.length) m.push('<span class="mut" title="' + esc(ers.map(a => "Für «" + a.name + "» abgegeben und später durch " + abVer(r, a.done.versionId) + " ersetzt").join(". ")) + '">ersetzt</span>');
  return m.join(" ");
}
/* Zeile «Früher:»: frühere Versionen neuste zuerst, je Eintrag Name der Abgabe, Version, Datum des Hochladens; Klick zeigt den Eintrag im Zeitstrahl. Mehr als FR_MAX: die ältesten als «+ n ältere» zusammengefasst (deren Marken stehen dahinter) */
const FR_MAX = 6;
const zsVerId = (n, f) => n ? "zsV-" + n : "zsV-f-" + String(f || "").replace(/[^\w-]/g, "_");
function frStrip(r, olds) {
  const it = olds.map(o => { const ab = verAbg(r, o.f), mk = altMarke(r, o), d = o.date ? fmtDate(o.date).slice(0, 6) : "";
    return { mk, id: zsVerId(o.rev, o.f), h: '<span class="vfi"><button type="button" class="vfe" data-zsv="' + esc(zsVerId(o.rev, o.f)) + '" data-n="' + r.n + '" title="' + esc(verLbl(r, o.f, o.rev) + (o.date ? " · hochgeladen am " + fmtDate(o.date) : "") + " – im Zeitstrahl zeigen") + '">' + esc([ab, o.rev ? "V" + VNR(o.rev) : "frühere Version", d].filter(Boolean).join(" · ")) + '</button>' + (mk ? ' ' + mk : '') + '</span>' }; });
  const zeig = it.length > FR_MAX ? it.slice(0, FR_MAX - 1) : it, weg = it.slice(zeig.length);
  /* Marken der zusammengefassten älteren Versionen gehen nicht verloren: sie stehen hinter «+ n ältere» */
  return '<span class="vfl">Früher:</span> ' + zeig.map(x => x.h).join("") + (weg.length ? '<span class="vfi"><button type="button" class="vfe vfm" data-zsv="' + esc(weg[0].id) + '" data-n="' + r.n + '" title="Die älteren Versionen im Zeitstrahl zeigen">+ ' + weg.length + ' ältere</button>' + weg.filter(x => x.mk).map(x => ' ' + x.mk).join("") + '</span>' : '');
}
function verCell(c, r, l) {
  if (c.id.startsWith("abg:")) return abgCell(c, r, l);
  if (c.id === "abgs") return abgsCell(r, l);
  return c.html(r) + (c.id === "stand" && l.same && l.same.length ? ' <span class="pill p-n" title="Der Inhalt der Datei ist Bit für Bit gleich wie bei Version ' + l.same.map(VNR).join(", ") + '. Darum gilt deren Prüfung weiter; die Prüfung beginnt nicht neu.">gleicher Inhalt wie Version ' + l.same.map(VNR).join(", ") + '</span>' : "");
}
const visCols = () => planCols().filter(c => c.fix || !colHidden(c));
/* ---- Spaltenfilter wie in Excel: ▾ im Spaltentitel öffnet eine Liste aller Werte der Spalte (aus den Zeilen, die die übrigen Filter zeigen) zum Ankreuzen ----
   Werte: col.fv(r) (mehrere je Zeile möglich, z. B. je Abgabe einer), sonst der angezeigte Text der Zelle; "" = «(Leere)». Gespeichert in S.cf[id] als { in: [...] }
   (nur diese Werte) oder { ex: [...] } (alle ausser diesen) – je nachdem, was kürzer ist; so bleiben neu hinzukommende Werte bei «alle ausser» sichtbar.
   Eine Zeile bleibt, wenn einer ihrer Werte angekreuzt ist. Mehrere Spalten: alle müssen passen. Je Person im Browser gemerkt; gelten nur für sichtbare Spalten. */
const cfOhneZahl = t => String(t || "").replace(/^\s*\d+\s*/, "").trim();
const cfVals = (c, r) => { const v = c.fv ? c.fv(r) : [String(c.text ? c.text(r) : strip(c.html(r))).trim()]; return v.length ? [...new Set(v)] : [""]; };
const cfOn = id => { const f = S.cf[id]; return !!(f && (f.in || f.ex)); };
const cfPass = (c, r) => { const f = S.cf[c.id]; if (!f || !(f.in || f.ex)) return true; const v = cfVals(c, r); return f.in ? v.some(x => f.in.includes(x)) : v.some(x => !f.ex.includes(x)); };
const cfActive = () => visCols().some(c => cfOn(c.id));
function cfSave() { try { Object.keys(S.cf).length ? localStorage.setItem(colKey() + ".cf", JSON.stringify(S.cf)) : localStorage.removeItem(colKey() + ".cf"); } catch (e) { /* gilt dann nur für diese Sitzung */ } }
const cfDatum = v => { const m = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(v); return m ? m[3] + m[2] + m[1] : null; };
function cfSort(c, l) { const n = l.filter(Boolean), k = c.fvOrd || (v => v), dt = n.length && n.every(cfDatum); n.sort((a, b) => dt ? cfDatum(a).localeCompare(cfDatum(b)) : String(k(a)).localeCompare(String(k(b)), "de", { numeric: true })); return l.includes("") ? n.concat([""]) : n; }
const cfBtn = c => { const on = cfOn(c.id); return '<button type="button" class="cfb' + (on ? " on" : "") + '" data-cfb="' + esc(c.id) + '" aria-haspopup="dialog" aria-label="Filter «' + esc(c.title) + '»' + (on ? " (aktiv)" : "") + '" title="' + (on ? "Filter aktiv – Klick ändert ihn" : "Filtern") + '"></button>'; };
function renderHead() {
  const cols = visCols(), two = cols.some(c => c.grp); let r1 = "", r2 = "", last = null;
  for (const c of cols) {
    const th = '<th' + (c.tip ? ' title="' + esc(c.tip) + '"' : '');
    if (c.grp) { if (c.grp !== last) r1 += '<th class="gh" colspan="' + cols.filter(x => x.grp === c.grp).length + '">' + esc(c.grp) + '</th>'; r2 += th + '>' + esc(c.title) + cfBtn(c) + '</th>'; }
    else r1 += th + (two ? ' rowspan="2"' : '') + (c.id === "datei" ? ' class="dcol"' : '') + ' data-col="' + esc(c.id) + '">' + esc(c.title) + cfBtn(c) + (c === cols[cols.length - 1] ? '' : '<i class="rz" data-rz="' + esc(c.id) + '" title="Ziehen: Spalte breiter oder schmaler" aria-hidden="true"></i>') + '</th>';
    last = c.grp || null;
  }
  $("tPlan").innerHTML = colGroup(cols) + '<thead><tr>' + r1 + '<th' + (two ? ' rowspan="2"' : '') + '></th></tr>' + (two ? '<tr>' + r2 + '</tr>' : '') + '</thead><tbody></tbody>';
}
function renderBody() {
  const cols = visCols(), act = cols.filter(c => cfOn(c.id));
  const rows = (S.planRows || []).filter(r => act.every(c => cfPass(c, r)));
  $("count").textContent = rows.length + " von " + S.rows.length + " angezeigt";
  S.abgSicht = cols.some(c => c.id === "abgs" || c.id.startsWith("abg:"));
  S.shown = new Set(rows.map(r => (r.mit || r).n)); if (abgOn()) renderAbBar();
  let html = "", last = null; const vIdx = cols.map((c, i) => VCOLS.includes(c.id) || c.id.startsWith("abg:") || c.id === "abgs" ? i : -1).filter(i => i >= 0);
  let blk = null;
  for (const r of rows) {
    if (r._blk !== null && r._blk !== undefined && r._blk !== blk) { blk = r._blk; last = null; const n = rows.filter(x => x._blk === blk).length; html += '<tr class="grp blk"><td colspan="' + (cols.length + 1) + '"><span class="gl">' + (blk === 2 ? "Abgegeben" : blk ? "Noch nicht bereit" : "Bereit zum Abgeben") + ' (' + n + ')</span></td></tr>'; }
    if (r.objekt !== last) { last = r.objekt; html += '<tr class="grp"><td colspan="' + (cols.length + 1) + '"><span class="gl">' + esc(r.objekt) + '</span></td></tr>'; }
    const has = (r.mit ? r.mit.file : r.file), dn = (r.mit || r).n;
    /* Hauptzeile mit der aktuellen Version und allen Abgaben; frühere Versionen darunter in einer dünnen Zeile «Früher:» über die Spalten ab «Stand» (alles davor und die Knöpfe reichen über beide Zeilen) */
    const ctl = S.abgF && abgOn() ? abRowCtl(r) : null;
    const lines = vIdx.length ? verLines(r) : [{ cur: true }], fr = lines.length > 1 ? frStrip(r, lines.slice(1)) : "", s0 = vIdx.length ? vIdx[0] : cols.length, zb = i => (i % 2 ? " zb" : ""), rs = fr ? ' rowspan="2"' : '', clk = has ? ' data-row="' + dn + '" tabindex="0" title="Details öffnen (Klick oder Eingabetaste)"' : '';
    html += '<tr class="' + (has ? "clk" : "") + (fr ? " vhas" : "") + (ctl && ctl.skip ? " abskip" : "") + '"' + clk + '>' + cols.map((c, i) => vIdx.includes(i) ? '<td class="vc' + (c.nw ? " nw" : "") + zb(i) + '">' + verCell(c, r, lines[0]) + '</td>' : '<td' + (i < s0 ? rs : '') + ' class="' + (c.id === "datei" ? "dcol" : c.id.startsWith("due:") ? "nw dt" : c.nw ? "nw" : "") + zb(i) + '">' + (ctl && ctl.cb && c.id === "datei" ? ctl.cb : "") + c.html(r) + '</td>').join("") + '<td' + rs + ' class="nw act' + zb(cols.length) + '">' + (has && waitsForMe(r) ? '<button class="sm det pri" data-n="' + dn + '" title="Du bist mit der Prüfung an der Reihe">Prüfen</button>' : "") + (ctl && ctl.btn ? ctl.btn : "") + '</td></tr>';
    if (fr) html += '<tr class="vfr' + (ctl && ctl.skip ? " abskip" : "") + '"' + (has ? ' data-row="' + dn + '"' : '') + '><td class="vfr" colspan="' + (cols.length - s0) + '">' + fr + '</td></tr>';
  }
  if (!rows.length) html += '<tr><td colspan="' + (cols.length + 1) + '" class="mut">Keine Einträge für diese Auswahl.</td></tr>';
  $("tPlan").tBodies[0].innerHTML = html; engMsg();
  $("fReset").hidden = !($("fQ").value.trim() || cfActive() || S.lief || S.phase || S.pick || S.abgF);
  /* Knopf «Bereitstellen»: hervorgehoben, sobald freigegebene Dokumente noch nicht bei allen Empfängern liegen */
  const n = S.rows.filter(x => openZiele(x).length).length, b = $("bCopy");
  b.classList.toggle("pri", n > 0); b.textContent = "Freigegebene bereitstellen" + (n ? " (" + n + ")" : "") + " …"; b.title = n ? (n === 1 ? "1 freigegebenes Dokument ist" : n + " freigegebene Dokumente sind") + " noch nicht für alle Empfänger bereitgestellt." : "Freigegebene Dokumente für die Empfänger bereitstellen (in deren Zielordner kopieren)";
}
function renderPlan() {
  const q = $("fQ").value.trim().toLowerCase();
  const rows = S.rows.filter(r => (!S.phase || phaseOf(r).includes(S.phase)) && (!S.lief || r.status === S.lief) && (!S.pick || S.pick.ns.has(r.n)) && abgMatch(r) &&
    (!q || [r.datei, r.modell, r.bauteil, r.z, r.ing, r.buero, r.objekt, r.art].join(" ").toLowerCase().includes(q)));
  /* Kennzahlen in einer Zeile: nur was Aufmerksamkeit braucht und nicht null ist (eine gewählte bleibt stehen, damit sie sich wieder abwählen lässt), dazu «x von n freigegeben».
     Alle Zahlen stehen in der Ansicht «Auswertung». Klick filtert die Liste, erneuter Klick hebt den Filter auf. */
  const cnt = k => S.rows.filter(r => r.status === k).length, pc = k => S.rows.filter(r => phaseOf(r).includes(k)).length;
  const kTile = (typ, k, n, label, cls, tip) => { const on = typ === "lief" ? S.lief === k : S.phase === k; if (!n && !on) return "";
    return '<button class="kpi kb' + (cls ? " " + cls : "") + (on ? " on" : "") + '" data-' + typ + '="' + esc(k) + '" aria-pressed="' + on + '"' + (n ? "" : " data-zero") + ' title="' + esc(tip || "Liste nach «" + label + "» filtern") + '"><b>' + n + '</b><span>' + esc(label) + '</span></button>'; };
  const nRel = pc("released");
  $("kpis").innerHTML = kTile("lief", "ueberfaellig", cnt("ueberfaellig"), "Lieferung überfällig", "att bad", "Noch nicht geliefert, Termin überschritten – Liste danach filtern") +
    kTile("lief", "bald", cnt("bald"), "bald fällig", "att", "Noch nicht geliefert, Termin in den nächsten " + SOON_DAYS + " Tagen – Liste danach filtern") +
    kTile("phase", "unassigned", pc("unassigned"), "niemand zugewiesen", "att") + kTile("phase", "rejected", pc("rejected"), "zurückgewiesen", "att bad") +
    kTile("phase", "late", pc("late"), "Prüfung überfällig", "att bad") + (abgOn() ? kTile("phase", "ablate", pc("ablate"), "Abgabe-Termin überschritten", "att bad") : "") +
    kTile("phase", "choose", pc("choose"), "Abgabe wählen", "att") + kTile("phase", "bestand", pc("bestand"), "Bestand", "", "Vor der Einführung übernommen (nicht in der Extension geprüft) – Liste danach filtern") +
    (S.rows.length ? '<button class="kpi kb sum' + (S.phase === "released" ? " on" : "") + '" data-phase="released" aria-pressed="' + (S.phase === "released") + '" title="Liste nach «freigegeben» filtern. Alle Zahlen zeigt die Ansicht «Auswertung»."><b>' + nRel + '</b><span>von ' + S.rows.length + ' freigegeben</span></button>' : '');
  /* Paket gewählt: bereite Dokumente zuoberst; mit dem Schalter in der Leiste nur diese */
  const pk = abgOn() ? abPack() : null; let rows2 = rows;
  if (pk) { const rdy = new Set(pk.ready.map(x => x.r)), isR = r => rdy.has(r.mit || r); const dn = new Set(pk.done.map(x => x.r)); for (const r of rows) r._blk = isR(r) ? 0 : dn.has(r.mit || r) ? 2 : 1; rows2 = rows.filter(r => !r._blk).concat(S.abOnly ? [] : rows.filter(r => r._blk === 1), S.abOnly ? [] : rows.filter(r => r._blk === 2)); } else for (const r of rows) r._blk = null;
  S.planRows = rows2; $("fAbgSp").hidden = $("lAbgSp").hidden = !abgOn(); renderHead(); renderBody();
  $("bPick").hidden = !S.pick; if (S.pick) $("bPick").textContent = "Auswahl: " + S.pick.label + "  ✕";
  renderModes();
}
const badge = (id, n) => { const el = $(id); el.textContent = n; el.hidden = !n; };
/* Frist der laufenden Stufe in Worten */
function dueTxt(r) {
  const d = PROC.stageDue(r); if (d === null) return "";
  const days = Math.ceil((d - Date.now()) / DAY);
  return days < 0 ? '<span class="pill p-bad">überfällig seit ' + (-days) + (days === -1 ? " Tag" : " Tagen") + '</span>' : days === 0 ? '<span class="pill p-wait">heute fällig</span>' : '<span class="pill ' + (days <= 3 ? "p-wait" : "p-n") + '">in ' + days + (days === 1 ? " Tag" : " Tagen") + '</span>';
}
const goLabel = r => r.art === "Modell" ? "Im 3D-Viewer prüfen ›" : isPdf(r) ? "Plan prüfen ›" : "Prüfen";
function renderMine() {
  const mine = S.rows.filter(waitsForMe).sort((a, b) => (PROC.stageDue(a) || 9e15) - (PROC.stageDue(b) || 9e15)), wahl = S.rows.filter(needsMyChoice);
  /* Zurückgewiesene Dokumente bleiben sichtbar: wer in der ersten Stufe steht (in der Regel die Zeichnerin), muss eine neue Version liefern; alle übrigen Prüfenden des Dokuments sehen es zur Kenntnis */
  const rej = S.rows.filter(r => !r.mit && r.file && r.proc && r.proc.status === "rejected" && PROC.docPersons(S.cfg, r).includes(myId())), rejMine = rej.filter(r => (r.proc.stages[0].persons || []).includes(myId()));
  const rmM = rmMeine(); rmMineRender(rmM);
  badge("nMine", mine.length + wahl.length + rejMine.length + rmM.length); S.mineN = mine.length + wahl.length + rejMine.length + rmM.length;
  { const box = $("mineRej"); box.hidden = !rej.length; let laden = [];
    box.innerHTML = rej.length ? '<div class="mrh"><b>' + rej.length + (rej.length === 1 ? " Dokument ist zurückgewiesen" : " Dokumente sind zurückgewiesen") + '.</b> <span>Die Prüfung lässt sich erst abschliessen, wenn eine neue Version hochgeladen ist. Sie beginnt dann wieder bei der ersten Stufe.</span></div>' + rej.map(r => { const p = r.proc, st = p.stages[p.index] || {}, nok = Object.values(st.votes || {}).filter(v => v.value === "nok" || v.value === "okb" || (v.content && v.content.kommentar)), ich = rejMine.includes(r);
      for (const v of nok) if (!v.content) laden.push(v);
      const bef = nok.map(v => '<div class="mrb"><b>' + esc(shortName(v.user)) + '</b> · ' + esc(PROC.VOTES[v.value]) + ' · ' + fmtDate(v.ts) + (v.content && v.content.kommentar ? ': ' + esc(String(v.content.kommentar).slice(0, 400)) + (String(v.content.kommentar).length > 400 ? " …" : "") : '') + '</div>').join("");
      return '<div class="mr"><div><b>' + esc(r.datei) + '</b> <span class="pill p-bad">zurückgewiesen in «' + esc(st.name || "") + '»</span><div class="small mut">' + esc([r.art, revTxt(r.rev), r.modell].filter(Boolean).join(" · ")) + '</div>' + bef +
        '<div class="small mrt">' + (ich ? '<b>Deine Aufgabe:</b> überarbeiten und in Trimble Connect als neue Version auf dieselbe Datei hochladen.' : 'Zur Kenntnis: wartet auf eine neue Version von ' + esc((p.stages[0].persons || []).map(shortName).join(", ") || "–") + '.') + '</div></div>' +
        '<div class="act">' + (isPdf(r) ? '<button class="pri go" data-n="' + r.n + '">Bemerkungen im Plan ansehen ›</button>' : r.art === "Modell" ? '<button class="pri go" data-n="' + r.n + '">Im 3D-Viewer öffnen ›</button>' : '') + ' <button class="sm det" data-n="' + r.n + '">Details und Befunde</button></div></div>'; }).join("") : "";
    if (laden.length && !renderMine.laedt) { renderMine.laedt = true; Promise.all(laden.map(v => PROC.content(v))).then(() => { renderMine.laedt = false; renderMine(); }, () => { renderMine.laedt = false; }); } }
  $("mineWahl").hidden = !wahl.length; $("mineWahl").innerHTML = wahl.length ? '<b>' + wahl.length + (wahl.length === 1 ? " neue Version wartet" : " neue Versionen warten") + ' auf die Wahl der Abgabe.</b> <span class="small">Für eine frühere Abgabe ist noch eine ältere Version vorgemerkt.</span>' + wahl.map(r => '<div class="mw"><span><b>' + esc(r.datei) + '</b> · Version ' + VNR(r.rev) + '</span><button class="sm pri det" data-n="' + r.n + '">Abgabe wählen …</button></div>').join("") : "";
  $("mineLead").hidden = !mine.length && (wahl.length > 0 || rej.length > 0 || rmM.length > 0); $("mineLead").innerHTML = mine.length ? '<b>' + mine.length + (mine.length === 1 ? " Dokument wartet" : " Dokumente warten") + ' auf deine Prüfung.</b> <span class="mut">Das dringendste steht zuoberst.</span>' : '<b>Alles erledigt.</b> <span class="mut">Sobald ein Dokument auf deine Prüfung wartet, erscheint es hier – und du erhältst eine Aufgabe in Trimble Connect.</span>';
  $("tMine").hidden = !mine.length; $("tMine").parentNode.hidden = !mine.length;
  /* Sammel-Prüfung: mehrere wartende Dokumente ankreuzen und gemeinsam mit «akzeptiert» melden */
  /* Modelle sind nie dabei: Sie werden einzeln im 3D-Viewer geprüft und gemeldet (kein Ankreuzfeld) */
  const sam = mine.filter(sammelbar);
  S.mineSel = S.mineSel || new Set(); for (const n of [...S.mineSel]) if (!sam.some(r => r.n === n)) S.mineSel.delete(n);
  { const bar = $("mineBar"), nS = S.mineSel.size; bar.hidden = sam.length < 2 && !nS;
    bar.innerHTML = '<label title="Kreuzt alle Pläne und Dokumente an. Modelle sind nicht dabei: Sie werden einzeln im 3D-Viewer geprüft."><input type="checkbox" id="mineAll"' + (nS && nS === sam.length ? " checked" : "") + '> alle ankreuzen</label><button class="' + (nS ? "pri" : "sm") + '" id="mineIO"' + (nS ? "" : " disabled") + '>Auswahl akzeptieren' + (nS ? " (" + nS + ")" : "") + ' …</button><span class="small mut">Für Pläne und Dokumente, die du schon angesehen hast. Modelle und «abgelehnt» meldest du einzeln.</span>'; }
  { const nb = S.can.kopieren && abgOn() ? abBereit().length : 0, e = $("mineAb"); e.hidden = !nb; e.innerHTML = nb ? '<b>' + nb + (nb === 1 ? " Dokument ist" : " Dokumente sind") + ' bereit zum Abgeben.</b> <button class="sm" id="mineAbGo">Zeigen und abgeben ›</button>' : ""; }
  /* Drei Spalten (dazu das Ankreuzfeld): Dokument mit Stufe, Art, Version und wer schon gemeldet hat · Fällig · ruhiger Knopf «Prüfen ›». Zeilenklick öffnet die Details. */
  const tun = r => r.art === "Modell" || isPdf(r) ? "go" : "det", goTip = r => r.art === "Modell" ? "Im 3D-Viewer prüfen" : isPdf(r) ? "Plan prüfen (Planvergleich im eigenen Fenster)" : "Prüfen (Detailfenster)";
  { const b = $("mineFirst"), r0 = mine[0]; b.hidden = !r0; if (r0) { b.className = "pri " + tun(r0); b.dataset.n = r0.n; b.textContent = "Erstes prüfen ›"; b.title = goTip(r0) + ": «" + r0.datei + "»" + (PROC.stageDue(r0) ? " (am dringendsten)" : ""); } }
  const mcb = mine.some(sammelbar); /* Ankreuzfeld nur, wenn es Pläne oder Dokumente für die Sammel-Meldung gibt */
  $("tMine").innerHTML = '<thead><tr>' + (mcb ? '<th class="mcb"><span class="sr-only">Auswahl</span></th>' : '') + '<th>Dokument</th><th>Fällig</th><th><span class="sr-only">Aktion</span></th></tr></thead><tbody>' + mine.map(r => { const p = r.proc, st = p.stages[p.index], wer = Object.keys(st.votes).map(shortName);
    const z1 = esc(st.name) + ' · Stufe ' + (p.index + 1) + '/' + p.stages.length, z2 = esc([r.art, "Version " + VNR(r.rev)].filter(Boolean).join(" · ")) + (r.begleit && r.begleit.length ? " · mit " + esc([...new Set(r.begleit.map(f => "." + PLAN.ext(f.name)))].join(", ")) : ""), z3 = wer.length ? esc(wer.join(", ")) + (wer.length === 1 ? " hat gemeldet" : " haben gemeldet") : "";
    return '<tr class="clk" data-row="' + r.n + '" tabindex="0" title="Details öffnen (Klick oder Eingabetaste)">' + (!mcb ? '' : '<td class="mcb">' + (sammelbar(r) ? '<input type="checkbox" class="minecb" data-msel="' + r.n + '"' + (S.mineSel.has(r.n) ? " checked" : "") + ' aria-label="' + esc(r.datei) + ' auswählen">' : '<span class="mut" title="Modelle werden einzeln im 3D-Viewer geprüft und gemeldet. Eine Sammel-Meldung «i.O.» gibt es für Modelle nicht.">–</span>') + '</td>') + '<td class="mdok"><b>' + wbr(r.datei) + '</b><div class="msub">' + z1 + ' · ' + z2 + (z3 ? ' · ' + z3 : '') + '</div></td><td class="nw">' + (dueTxt(r) || '<span class="mut">–</span>') +
      '</td><td class="act"><button class="sm ' + tun(r) + '" data-n="' + r.n + '" title="' + esc(goTip(r)) + '">Prüfen ›</button></td></tr>'; }).join("") + '</tbody>';
}
document.addEventListener("change", e => { const t = e.target; if (t.dataset && t.dataset.msel) { t.checked ? S.mineSel.add(+t.dataset.msel) : S.mineSel.delete(+t.dataset.msel); renderMine(); } else if (t.id === "mineAll") { S.mineSel = new Set(t.checked ? S.rows.filter(r => waitsForMe(r) && sammelbar(r)).map(r => r.n) : []); renderMine(); } });
/* Sammel-Meldung «akzeptiert» gibt es nur für Pläne, Listen und Dokumente – nie für Modelle */
function sammelbar(r) { return (r.art || "Modell") !== "Modell"; }
document.addEventListener("click", e => { const t = e.target.closest("#mineIO, #mineAbGo"); if (!t) return; if (t.id === "mineAbGo") { const p = (S.packs || []).find(x => x.ready.length); abZeige(p ? p.id : "frei"); return; } sammelIO().catch(fail); });
async function sammelIO() {
  const list = S.rows.filter(r => S.mineSel.has(r.n) && waitsForMe(r) && sammelbar(r)); if (!list.length) return;
  /* Vermerk «ohne Ansicht im Planfenster» nur, wo er etwas sagt: PDF mit einer älteren Version, die diese Person nicht verglichen hat */
  const ohneVon = async r => { if (!isPdf(r) || PROC.cmpsOf(r.keys, r.fassungen).some(c => c.user === myId())) return []; try { return (await PDFCMP.versions(r.file)).older.length ? ["Ansicht im Planfenster"] : []; } catch (e) { return []; } }, nM = 0;
  if (!await confirmDlg(list.length + (list.length === 1 ? " Dokument" : " Dokumente") + " akzeptieren?", '<p>Du meldest für jedes dieser Dokumente <b>«akzeptiert»</b> in deiner Stufe, ohne es hier zu öffnen. Das steht mit deinem Namen im Verlauf, mit dem Vermerk «Sammel-Meldung».</p><ul class="small" style="max-height:34vh;overflow:auto">' + list.map(r => '<li>' + esc(r.datei) + ' · ' + esc(revTxt(r.rev)) + ' · ' + esc(r.proc.stages[r.proc.index].name) + '</li>').join("") + '</ul>' + (nM ? '<div class="hint abwarn"><b>' + nM + (nM === 1 ? " Modell ist" : " Modelle sind") + ' dabei.</b> <span class="small">Die Prüfungen im 3D-Viewer (z. B. IDS, Kollisionen) werden dabei nicht verlangt; das wird vermerkt.</span></div>' : '') + '<p class="small mut">Nur melden, was du geprüft hast.</p>', "Alle akzeptieren")) return;
  let ok = 0; const errs = [];
  for (const r of list) { $("sub").textContent = "Melde… " + (ok + errs.length + 1) + " von " + list.length;
    try { const ov = await ohneVon(r), x = await PROC.vote(S.cfg, r, "ok", "", { stufe: r.proc.stages[r.proc.index].key, extra: Object.assign({ sammel: true }, ov.length ? { ohne: ov } : null) }); if (x.saved) { ok++; S.mineSel.delete(r.n); } else errs.push(r.datei + ": " + x.message); } catch (e) { errs.push(r.datei + ": " + e.message); } }
  subStd(); for (const r of S.rows) if (!r.mit) { r.proc = PROC.state(S.cfg, r); revInfo(r); } PLAN.linkProc(S.rows); renderAbg(); renderPlan(); renderMine();
  if (errs.length) fail(new Error(ok + " gemeldet, " + errs.length + " nicht: " + errs.join(" · "))); else meldung(ok + (ok === 1 ? " Prüfung" : " Prüfungen") + " mit «akzeptiert» gemeldet. Aufgaben und Kennungen werden im Hintergrund nachgeführt.");
}
/* Ablage-Hinweise «Nicht im Modellplan»: ignorierte Dateien gelten für alle im Projekt (Einstellungen/ablage-ignoriert.json: Datei-ID → name, pfad, von, am).
   Ignorieren darf, wer «Nicht im Modellplan» sieht. Ignorierte zählen nicht in der roten Zahl und lassen sich wieder zeigen.
   Früher galt es je Person (Browser + Ansichten/spalten_<id>.json): solche Listen werden beim Öffnen einmal ins Projekt übernommen (S.ignAlt). */
const IGN_DATEI = "ablage-ignoriert.json";
S.ign = new Set(); S.ignInfo = {}; S.ignAlt = new Set(); S.ignZeigen = false;
const ignKey = () => colKey() + ".ign";
function ignLoad() { try { for (const id of JSON.parse(localStorage.getItem(ignKey()) || "[]")) S.ignAlt.add(id); } catch (e) { /* nichts zu übernehmen */ } }
function ignSave() { /* nur noch für die Übernahme: die alte persönliche Liste leeren */ try { localStorage.removeItem(ignKey()); } catch (e) { /* egal */ } viewSave(); }
async function ignProjektLaden() { try { const h = await TC.readJson(IGN_DATEI); S.ignInfo = (h && h.dateien) || {}; } catch (e) { console.warn("Ignorierte Ablage-Hinweise nicht lesbar", e); } S.ign = new Set(Object.keys(S.ignInfo)); }
async function ignSchreiben(fn) { const h = (await TC.readJson(IGN_DATEI)) || {}; h.dateien = h.dateien || {}; fn(h.dateien); await TC.writeJson(IGN_DATEI, h); S.ignInfo = h.dateien; S.ign = new Set(Object.keys(S.ignInfo)); }
const ignEintrag = f => ({ name: f ? f.name : "", pfad: f ? f.path || "/" : "", von: (TC.user || {}).email || "", am: new Date().toISOString() });
/* ids: eine oder mehrere Datei-IDs; weg = true: wieder zeigen. Mehrere werden mit einem einzigen Schreiben gespeichert. */
async function ignSetzen(ids, weg) {
  if (!S.can.extra) return; ids = [].concat(ids).filter(Boolean); if (!ids.length) return; if (weg === undefined) weg = S.ign.has(ids[0]);
  try { await ignSchreiben(d => { for (const id of ids) { if (weg) delete d[id]; else if (!d[id]) d[id] = ignEintrag(S.extra.find(x => x.id === id)); } }); for (const id of ids) S.hSel.extra.delete(id); renderLists(); applyTabs();
    toast(weg ? (ids.length === 1 ? "Die Datei wird wieder als Hinweis gezeigt." : ids.length + " Dateien werden wieder als Hinweis gezeigt.") : (ids.length === 1 ? "Der Hinweis ist für alle ausgeblendet." : ids.length + " Hinweise sind für alle ausgeblendet.") + " Unter «ignorierte Dateien zeigen» lassen sie sich wieder zeigen."); }
  catch (e) { fail(new Error("Nicht gespeichert: " + ((e && e.message) || e))); renderLists(); }
}
/* einmalige Übernahme früher persönlich ignorierter Dateien (nur solche, die noch als Hinweis erscheinen) */
async function ignUebernehmen() {
  if (ignUebernehmen.busy || !S.ignAlt.size || !S.can.extra || !S.extra.length) return; ignUebernehmen.busy = true;
  try { const alt = [...S.ignAlt], neu = alt.filter(id => !S.ign.has(id) && S.extra.some(f => f.id === id));
    if (neu.length) await ignSchreiben(d => { for (const id of neu) if (!d[id]) d[id] = Object.assign(ignEintrag(S.extra.find(f => f.id === id)), { uebernommen: true }); });
    for (const id of alt) S.ignAlt.delete(id); ignSave(); if (neu.length) { renderLists(); applyTabs(); }
  } catch (e) { console.warn("Persönlich ignorierte Dateien nicht übernommen", e); } finally { ignUebernehmen.busy = false; }
}
const extraOffen = () => S.extra.filter(f => !S.ign.has(f.id));
/* Ähnlich benannte Datei aus «Nicht im Modellplan» zu einem nicht gelieferten Dokument (z. B. nach dem Umbenennen): nur eine Vermutung, es wird nichts geändert */
const nameKern = s => String(s || "").toLowerCase().replace(/\.[a-z0-9]{1,5}$/, "").replace(/[^a-z0-9äöü]+/g, "");
function nameAbstand(a, b) { if (a === b) return 0; let v = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const w = [i]; for (let j = 1; j <= b.length; j++) w[j] = Math.min(v[j] + 1, w[j - 1] + 1, v[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); v = w; } return v[b.length]; }
function aehnlich(r) {
  if (!r || r.file || r.mit || !S.extra.length) return null;
  if (S.aehnFuer !== S.extra) { S.aehnFuer = S.extra; S.aehn = new Map(); }
  if (S.aehn.has(r.n)) return S.aehn.get(r.n);
  let best = null;
  for (const n of [r.datei].concat(r.namen || [])) { const A = nameKern(n), ext = PLAN.ext(n); if (A.length < 4) continue;
    for (const f of S.extra) { if (PLAN.ext(f.name) !== ext) continue; const B = nameKern(f.name); if (B.length < 4) continue;
      const d = nameAbstand(A, B), enth = Math.min(A.length, B.length) >= 6 && (A.includes(B) || B.includes(A)), q = d / Math.max(A.length, B.length);
      if ((enth || q <= 0.34) && (!best || q < best.q)) best = { f, q }; } }
  S.aehn.set(r.n, best ? best.f : null); return best ? best.f : null;
}
const aehnHtml = r => { const f = aehnlich(r); return f ? ' <span class="aehn" title="' + esc("Im Projekt liegt «" + f.name + "» (" + (f.path || "/") + "). Der Name steht nicht im Modellplan, ist aber ähnlich. Wurde die Datei umbenannt? Dann den Namen der Datei oder den Eintrag im Modellplan anpassen. Die Extension ändert nichts.") + '">Meinst du «' + wbr(f.name) + '»? <button class="lk small" data-aehn="1" title="Die Datei steht unter «Hinweise › Nicht im Modellplan»">Hinweise zeigen</button></span>' : ''; };
/* ---- Reiter «Hinweise»: Unterreiter «Nicht im Modellplan», «Doppelablagen», «BCF ohne Zuordnung» (je Eintrag eine Zeile, ein Knopf, weitere Aktionen unter «…») ---- */
S.hSel = { extra: new Set(), bcf: new Set() };
try { S.hTab = sessionStorage.getItem("bs-pf-htab") || ""; } catch (e) { S.hTab = ""; }
/* sichtbar ist ein Unterreiter mit Berechtigung und mit Einträgen (offen oder ignoriert) */
const hinSicht = () => ({ extra: !!S.can.extra && S.extra.length > 0, dup: !!S.can.dup && S.dups.length + S.sameContent.length > 0, bcf: bcfOhneAlle().length > 0 });
const hinZaehl = (id, n, tip) => { const el = $(id); el.textContent = "(" + n + ")"; el.parentNode.title = tip || ""; };
function hinTabsZeigen() {
  const v = hinSicht(), ks = ["extra", "dup", "bcf"], sec = { extra: "secExtra", dup: "secDup", bcf: "secBcf" };
  const akt = v[S.hTab] ? S.hTab : ks.find(k => v[k]) || "extra";
  for (const k of ks) { const b = document.querySelector('#hTabs [data-htab="' + k + '"]'), on = k === akt && v[k]; b.hidden = !v[k]; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; $(sec[k]).hidden = !on; }
  $("hTabs").hidden = !ks.some(k => v[k]);
}
function hinTab(k, merken) { S.hTab = k; if (merken !== false) try { sessionStorage.setItem("bs-pf-htab", k); } catch (e) { /* ohne Speicher: nur für dieses Fenster */ } hinMenuZu(); hinTabsZeigen(); }
/* «…»-Menü: Knopf mit aria-haspopup; schliesst mit Esc, Klick daneben oder nach der Wahl; Pfeiltasten wählen */
const hinMenu = (label, items) => items.length ? '<span class="hmenu"><button class="sm hdots" aria-haspopup="menu" aria-expanded="false" aria-label="Weitere Aktionen für «' + esc(label) + '»" title="Weitere Aktionen">…</button><span class="hpop" role="menu" hidden>' + items.join("") + '</span></span>' : '';
const hinItem = (attrs, text, tip) => '<button role="menuitem" tabindex="-1" ' + attrs + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + text + '</button>';
function hinMenuZu(fokus) { for (const p of document.querySelectorAll("#tab-extra .hpop:not([hidden])")) { p.hidden = true; const b = p.previousElementSibling; b.setAttribute("aria-expanded", "false"); if (fokus) b.focus(); } }
$("tab-extra").addEventListener("click", e => {
  const d = e.target.closest(".hdots"); if (d) { const p = d.nextElementSibling, auf = p.hidden; hinMenuZu(); if (auf) { p.hidden = false; d.setAttribute("aria-expanded", "true"); const r = p.getBoundingClientRect(); p.classList.toggle("oben", r.bottom > window.innerHeight - 4 && r.height < d.getBoundingClientRect().top); const i = p.querySelector("[role=menuitem]"); if (i) i.focus(); } return; }
  if (e.target.closest(".hpop [role=menuitem]")) setTimeout(() => hinMenuZu(), 0);
  const t = e.target.closest("[data-htab]"); if (t) return hinTab(t.dataset.htab);
  const inf = e.target.closest(".hinfo"); if (inf) { const m = $(inf.getAttribute("aria-controls")); m.hidden = !m.hidden; inf.setAttribute("aria-expanded", String(!m.hidden)); return; }
  const n = e.target.closest("[data-hnone]"); if (n) { S.hSel[n.dataset.hnone].clear(); return renderLists(); }
  const al = e.target.closest("[data-halle]"); if (al) { const k = al.dataset.halle; for (const c of document.querySelectorAll('#tab-extra input[data-hsel="' + k + '"]')) S.hSel[k].add(c.value); return renderLists(); }
  const bu = e.target.closest("[data-hbulk]"); if (bu) { const k = bu.dataset.hbulk, ids = [...S.hSel[k]]; bu.disabled = true; return k === "bcf" ? bcfIgnSetzen(ids, false) : ignSetzen(ids, false); }
});
document.addEventListener("click", e => { if (!(e.target.closest && e.target.closest("#tab-extra .hmenu"))) hinMenuZu(); });
$("tab-extra").addEventListener("keydown", e => {
  const tb = e.target.closest("#hTabs [role=tab]"); if (tb && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { const l = [...document.querySelectorAll("#hTabs [role=tab]:not([hidden])")], i = l.indexOf(tb), n = l[(i + (e.key === "ArrowRight" ? 1 : l.length - 1)) % l.length]; e.preventDefault(); hinTab(n.dataset.htab); n.focus(); return; }
  const p = e.target.closest(".hpop"); if (!p) return; const l = [...p.querySelectorAll("[role=menuitem]")], i = l.indexOf(e.target);
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hinMenuZu(true); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); l[(i + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length].focus(); }
  else if (e.key === "Home" || e.key === "End") { e.preventDefault(); l[e.key === "Home" ? 0 : l.length - 1].focus(); }
  else if (e.key === "Tab") hinMenuZu();
});
$("tab-extra").addEventListener("change", e => { const c = e.target.closest("input[data-hsel]"); if (!c) return; const k = c.dataset.hsel; if (c.checked) S.hSel[k].add(c.value); else S.hSel[k].delete(c.value); hinBar(k); });
/* Aktionszeile «n ignorieren», sobald etwas angekreuzt ist */
function hinBar(k) {
  const el = $(k === "bcf" ? "hbBcf" : "hbExtra"), alle = [...document.querySelectorAll('#tab-extra input[data-hsel="' + k + '"]')].map(c => c.value);
  for (const id of [...S.hSel[k]]) if (!alle.includes(id)) S.hSel[k].delete(id);
  const n = S.hSel[k].size; el.hidden = !n; if (!n) { el.innerHTML = ""; return; }
  el.innerHTML = '<span>' + n + ' gewählt</span><button class="sm pri" data-hbulk="' + k + '">' + n + ' ignorieren</button>' + (n < alle.length ? '<button class="lk small" data-halle="' + k + '">alle ' + alle.length + ' wählen</button>' : '') + '<button class="lk small" data-hnone="' + k + '">Auswahl aufheben</button>';
}
const hinZeile = (o) => '<div class="hrow' + (o.mut ? ' mut' : '') + '">' + (o.sel ? '<input type="checkbox" data-hsel="' + o.sel + '" value="' + esc(o.id) + '"' + (S.hSel[o.sel].has(o.id) ? ' checked' : '') + ' aria-label="«' + esc(o.name) + '» wählen">' : '<span class="hcb"></span>') +
  '<div class="hmain"><b>' + wbr(o.name) + '</b>' + (o.det ? '<div class="hdet">' + o.det + '</div>' : '') + '</div><div class="hact">' + (o.btn || '') + (o.menu || '') + '</div></div>';
const ignTxt = i => i ? '<span class="hign">ignoriert' + (i.von ? ' von ' + esc(bcfWer(i.von)) : '') + (i.am ? ', ' + fmtDate(i.am) : '') + '</span>' : '';
function renderLists() {
  renderMine(); hinMenuZu();
  const nD = S.dups.length + S.sameContent.length, offen = extraOffen(), nIgn = S.extra.length - offen.length;
  hinZaehl("cExtra", offen.length, offen.length + " offen" + (nIgn ? ", " + nIgn + " ignoriert" : "")); hinZaehl("cDup", nD);
  badge("nExtra", (S.can.extra ? offen.length : 0) + (S.can.dup ? nD : 0) + (bcfZuDarf() ? bcfOhneOffen().length : 0));
  bcfOhneRender(); ignUebernehmen();
  /* zu jeder Datei: Gibt es im Modellplan ein nicht geliefertes Dokument mit ähnlichem Namen? */
  const zu = new Map(); for (const r of S.rows) { const f = aehnlich(r); if (f && !zu.has(f.id)) zu.set(f.id, r); }
  const zeile = f => { const ig = S.ign.has(f.id), r = zu.get(f.id);
    return hinZeile({ id: f.id, name: f.name, mut: ig, sel: !ig && S.can.extra ? "extra" : "", det: esc(f.path || "/") + ' · ' + fmtDate(f.modifiedOn) + (ig ? ' · ' + ignTxt(S.ignInfo[f.id]) : '') + (r ? '<span class="aehn">ähnlich wie «' + wbr(r.datei) + '» im Modellplan (nicht geliefert) – umbenannt?</span>' : ''),
      btn: S.can.extra ? '<button class="sm" data-ign="' + esc(f.id) + '" title="' + (ig ? "Die Datei wieder als Hinweis zeigen (für alle)" : "Diesen Hinweis für alle ausblenden. Die Datei bleibt unverändert; der Hinweis lässt sich wieder zeigen.") + '">' + (ig ? "wieder zeigen" : "ignorieren") + '</button>' : '' }); };
  $("tExtra").innerHTML = (offen.map(zeile).join("") || '<p class="mut small hleer">' + (nIgn ? "Keine weiteren Hinweise." : "Alle Dateien im Projekt stehen im Modellplan.") + '</p>') +
    (nIgn ? '<div class="ignk"><button class="lk small" id="ignTog" aria-expanded="' + S.ignZeigen + '">' + (S.ignZeigen ? "▾ " : "▸ ") + nIgn + (nIgn === 1 ? " ignorierte Datei" : " ignorierte Dateien") + (S.ignZeigen ? " ausblenden" : " zeigen") + '</button></div>' + (S.ignZeigen ? S.extra.filter(f => S.ign.has(f.id)).map(zeile).join("") : '') : '');
  hinBar("extra");
  /* Doppelablagen als Vorschlag je Gruppe: die neueste (bzw. die im Modellplan) bleibt, die übrigen löschen */
  const del = S.can.loeschen, wo = f => '«' + esc(f.path || "/") + '»', imPlan = f => S.rows.some(r => r.file && r.file.id === f.id);
  const art = (g, f) => f.hash && f.hash === g[0].hash ? '<span class="pill p-n">identische Kopie</span>' : (f.hash && g[0].hash ? '<span class="pill p-wait">andere Version</span>' : '<span class="pill p-n">nicht vergleichbar</span>');
  const dupZeile = (f, det, txt) => hinZeile({ id: f.id, name: f.name, det: esc(f.path || "/") + ' · ' + fmtDate(f.modifiedOn) + (det ? ' ' + det : ''), btn: del ? '<button class="sm" data-delfile="' + esc(f.id) + '" title="Diese Datei löschen (mit Rückfrage)">' + txt + '</button>' : '' });
  const kopf = (satz, f, menuTxt, newest) => '<div class="hgrp"><div class="hsatz">' + satz + '</div>' + (del ? '<div class="hact">' + hinMenu(f.name, [hinItem('data-delfile="' + esc(f.id) + '"' + (newest ? ' data-newest="1"' : ''), menuTxt, newest ? "Die neuere Datei löschen (mit zusätzlicher Rückfrage)" : "Diese Datei löschen (mit Rückfrage)")]) + '</div>' : '') + '</div>';
  const nachDatum = g => g.slice().sort((a, b) => String(b.modifiedOn).localeCompare(String(a.modifiedOn)));
  $("tDup").innerHTML = S.dups.map(g => { const n = g[0];
      return '<div class="hgruppe">' + kopf('<b>' + wbr(n.name) + '</b> liegt ' + g.length + '× – die neu' + (g.length > 2 ? "este" : "ere") + ' in ' + wo(n) + ' ist massgebend. <span class="hdet">' + fmtDate(n.modifiedOn) + '</span>', n, "neuere in " + esc(n.path || "/") + " löschen …", true) + g.slice(1).map(f => dupZeile(f, art(g, f), "ältere löschen")).join("") + '</div>'; }).join("") +
    S.sameContent.map(g0 => { const g = nachDatum(g0), k = g.find(imPlan) || g[0];
      return '<div class="hgruppe">' + kopf('Gleicher Inhalt unter ' + g.length + ' Namen: ' + g.map(f => '<b>' + wbr(f.name) + '</b>').join(", ") + '. ' + (imPlan(k) ? '<b>' + wbr(k.name) + '</b> steht im Modellplan.' : 'Die neueste ist <b>' + wbr(k.name) + '</b> in ' + wo(k) + '.'), k, "«" + esc(k.name) + "» löschen …", false) + g.filter(f => f !== k).map(f => dupZeile(f, '<span class="pill p-n">identische Kopie</span>', g.indexOf(f) > g.indexOf(k) ? "ältere löschen" : "löschen")).join("") + '</div>'; }).join("") +
    (nD ? '' : '<p class="mut small hleer">Keine Doppelablagen gefunden.</p>') +
    (S.noHash ? '<p class="mut small">Hinweis: Trimble Connect liefert für diese Dateien keinen Fingerabdruck. Identische Kopien können deshalb nicht erkannt werden.</p>' : '');
  hinTabsZeigen();
}
/* Reiter «Hinweise» und «Einstellungen» nur mit der jeweiligen Berechtigung */
function applyTabs() {
  /* «Hinweise» fasst «Nicht im Modellplan», «Doppelablagen» und «BCF ohne Zuordnung» zusammen; der Reiter erscheint nur, wenn es Hinweise gibt –
     auch wenn alle ignoriert sind (dort lassen sie sich wieder zeigen) */
  const v = hinSicht(), ok = { extra: v.extra || v.dup || v.bcf, set: S.can.einstellungen || S.can.kollision };
  hinTabsZeigen();
  for (const b of document.querySelectorAll(".tabs button[data-tab]")) if (b.dataset.tab in ok) { b.hidden = !ok[b.dataset.tab]; if (b.hidden && b.classList.contains("on")) showTab("plan"); }
  if (!S.can.ansichten && S.mode !== "list") S.mode = "list"; renderModes(); /* blendet auch die Wahl der Ansicht ein oder aus */
}
function showTab(name) {
  if (name === "dup") { S.hTab = "dup"; name = "extra"; hinTabsZeigen(); }
  document.querySelectorAll(".tabs button[data-tab]").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  ["plan", "mine", "abg", "extra", "set"].forEach(t => $("tab-" + t).hidden = t !== name);
}

/* ---- Testmodus ---- */
function renderTestBar() { const h = PROC.testBar(S.cfg); $("testBar").hidden = !h; $("testBar").innerHTML = h; }
$("testBar").addEventListener("change", e => { if (e.target.id !== "actAs") return; PROC.actAs(e.target.value); renderTestBar(); renderPlan(); renderMine(); toast(e.target.value ? "Du handelst jetzt als «" + nameOf(e.target.value) + "»." : "Du handelst wieder als du selbst."); });
function renderTestSettings() {
  const t = S.cfg.test = S.cfg.test || { an: false, personen: [], n: 0 }, sa = !!(S.can.einstellungen && S.can.superadmin), dis = sa ? "" : " disabled";
  $("tsOn").checked = !!t.an; $("tsOn").disabled = $("tsName").disabled = $("tsAdd").disabled = !sa;
  $("tsList").innerHTML = t.personen.map((p, i) => '<span class="pill p-n" style="margin:2px 4px 2px 0">' + esc(p.name) + ' <button class="lk" data-tsdel="' + i + '"' + dis + ' aria-label="' + esc(p.name) + ' entfernen">×</button></span>').join("") || '<span class="mut small">Noch keine Testperson angelegt.</span>';
  const upd = () => { PROC.applyTest(S.cfg); S.members = PROC.members; renderTestSettings(); renderProcSettings(); renderRights(); renderTestBar(); };
  $("tsOn").onchange = () => { t.an = $("tsOn").checked; upd(); };
  $("tsAdd").onclick = () => { const n = $("tsName").value.trim(); if (!n) return; t.n = (t.n || 0) + 1; t.personen.push({ id: "T" + t.n, name: n }); $("tsName").value = ""; upd(); };
  $("tsList").onclick = e => { const b = e.target.closest("button[data-tsdel]"); if (!b) return; t.personen.splice(+b.dataset.tsdel, 1); upd(); };
}
/* ---- Protokoll je Modell: wer hat wann was gemacht, mit Bemerkungen und Links zu den BCF ---- */
async function logHtml(row) {
  const evs = PROC.eventsOf(row).concat(bcfLogEvs(row)).sort((a, b) => b.ts - a.ts), stName = k => (PROC.stageByKey(S.cfg, k) || {}).name || k;
  await Promise.all(evs.map(e => PROC.content(e)));
  const line = e => {
    const c = e.content || {}, st = "«" + stName(e.stage) + "»";
    if (e.type === "bcfx") return [e.value === "neu" ? "BCF-Thema erstellt" + (c.emp ? " (Rückmeldung " + c.emp + ")" : "") : "BCF-Thema erledigt" + (c.genau ? "" : " (Stand vom " + fmtDate(e.ts) + ")"), e.value === "neu" ? c.status : "erledigt", [c.herkunft, c.version].filter(Boolean).join(" · "), { guid: c.guid, titel: c.titel }];
    if (e.type === "bcfneu") return ["Neue Rückmeldung von «" + (c.empfaenger || e.stage) + "» gemeldet", "", ["«" + (c.titel || "") + "»", Object.keys(c.todos || {}).length ? "Aufgabe an " + Object.keys(c.todos).map(nameOf).join(", ") : ""].filter(Boolean).join(" · "), e.value === "t" ? { guid: e.versionId, titel: c.titel } : null];
    if (e.type === "bcfzu") return ["Rückmeldung erledigt: Aufgaben geschlossen", "", PLUR((e.value || "").replace(/^n/, "") + " Aufgabe(n)") + (c.titel ? " · «" + c.titel + "»" : ""), null];
    if (e.type === "bcfok") return ["Rückmeldung als erledigt gesetzt", "erledigt", "«" + (c.titel || "") + "»" + (c.empfaenger ? " · " + c.empfaenger : ""), null];
    if (e.type === "bcf") return ["BCF-Thema erstellt (" + (c.herkunft === "planfenster" ? "Planfenster" : c.herkunft || "Extension") + ")", "", c.seite ? "Seite " + c.seite : "", c.bcf];
    if (e.type === "vote") return [st + ": geprüft", PROC.VOTES[e.value] || e.value, [c.kommentar || "", c.sammel ? "Sammel-Meldung" : "", CLASHSTATE.meldeVermerk(c), c.ohne && c.ohne.length ? OHNE(c.ohne) : ""].filter(Boolean).join(" · "), c.bcf];
    if (e.type === "close") return [st + ": " + (/bersprungen/.test(c.grund || "") ? "übersteuert (Super Admin)" : /bersteuert/.test(c.grund || "") ? "übersteuert abgeschlossen" : "vorzeitig abgeschlossen"), "", "", null];
    if (e.type === "undo") return [st + ": " + (e.value && e.value !== "x" ? "Prüfung von " + nameOf(e.value) + " rückgängig gemacht" : "Stufe zurückgesetzt"), "", "", null];
    if (e.type === "notify" && e.stage !== "wahl") return [e.stage === "rej" ? "Rückweisung gemeldet" : st + ": Prüfende benachrichtigt", "", Object.keys(c.todos || {}).map(nameOf).join(", "), null];
    if (e.type === "ids") { const m = /^p(\d+)f(\d+)n(\d+)$/.exec(e.value || ""); return ["IDS-Prüfung gespeichert", m ? m[1] + " bestanden · " + m[2] + " nicht bestanden" : "", [c.ids || "", c.ergebnisDatei ? "Alle Befunde: " + c.ergebnisDatei : "", c.bericht ? "Excel: " + c.bericht : ""].filter(Boolean).join(" · "), c.bcf]; }
    if (e.type === CLASHSTATE.TYPE) { const l = CLASHSTATE.logLine(e, stName); return [l[0], l[1], l[2], null]; }
    if (e.type === REVLOG.TYPE) return REVLOG.logLine(e).concat([null]);
    if (e.type === "sv") { const m = /^o(\d+)b(\d+)n(\d+)$/.exec(e.value || ""); return ["Farbansichten geprüft", m ? m[1] + " vollständig · " + m[2] + " mit fehlenden Werten · " + m[3] + " ohne Bauteile" : "", c.dateien || "", null]; }
    if (e.type === "remind") return [st + ": Prüfende erinnert", "", ((c.an || []).map(nameOf).join(", ")) + " (Kommentar in der Aufgabe)", null];
    if (e.type === "cmp") return ["Versionsvergleich angesehen", c.seitenMitUnterschied ? PLUR(c.seitenMitUnterschied + " von " + c.seiten + " Seiten mit Unterschieden") : "keine Unterschiede", c.verglichenMit ? "verglichen mit " + c.verglichenMit : "", null];
    if (e.type === "todos" && /^e\d+$/.test(e.value || "")) return [st + ": Aufgaben der erledigten Stufe geschlossen", "", PLUR((e.value || "").slice(1) + " Aufgabe(n)"), null];
    if (e.type === "todos" && e.stage !== "wahl") return ["Offene Aufgaben geschlossen (neue Version geliefert)", "", PLUR((e.value || "").replace(/^n/, "") + " Aufgabe(n)"), null];
    const ag = "«" + abName(e.stage) + "»";
    if (e.type === "best") { const art = PROC.bestArt(e);
      if (art === "zur") return ["Übernahme zurückgenommen von " + nameOf(e.user) + " am " + fmtDate(e.ts) + (c.zurueckgenommen ? ": " + c.zurueckgenommen : ""), "", c.bemerkung ? "«" + c.bemerkung + "»" : "", null];
      return ["Bestand übernommen von " + nameOf(e.user) + " am " + fmtDate(e.ts) + ": " + (PROC.BEST[art] || art) + (art !== "nicht" && c.abgabe ? " für «" + c.abgabe + "»" : ""), "Bestand", [c.bemerkung ? "«" + c.bemerkung + "»" : "", PROC.bestDatum(e) ? "Stichtag " + PROC.bestDatum(e) : "", c.fund && c.fund.pfad ? "Kopie gefunden in " + c.fund.pfad : "", c.projektuebernahme ? "aus der Projektübernahme" + (c.projektuebernahme.vorabzug && c.projektuebernahme.vorabzug.pfad ? " (Vorabzug: " + c.projektuebernahme.vorabzug.pfad + ")" : "") + (c.projektuebernahme.vergleich === "groesse" ? ", nur Name und Grösse verglichen" : "") : ""].filter(Boolean).join(" · "), null]; }
    if (e.type === "notify" && e.stage === "wahl") return ["Aufgabe «Abgabe wählen» erstellt", "", Object.keys(c.todos || {}).map(nameOf).join(", "), null];
    if (e.type === "todos" && e.stage === "wahl") return ["Aufgabe «Abgabe wählen» geschlossen", "", "", null];
    if (e.type === "arel") return ["Für " + ag + " freigegeben", "", "", null];
    if (e.type === "asub") return ["Für " + ag + " eingereicht (nochmals durch die Prüfung)", "", "", null];
    if (e.type === "afor") return ["Abgabe gewählt: " + ag, "", "Diese Version läuft für " + ag, null];
    if (e.type === "apin") return ["Von Hand vorgemerkt für " + ag, "", "", null];
    if (e.type === "askip") return [e.value === "1" ? "Aus dem Paket " + ag + " genommen" : "Wieder im Paket " + ag, "", "", null];
    if (e.type === "alauf") return ["Prüfung läuft für " + ag, "", "", null];
    if (e.type === "aum") return ["Andere Abgabe gewählt: Version läuft für " + ag + " weiter", "", "Die bisherigen Prüfungen zählen dafür mit", null];
    if (e.type === "adone") return ["Abgegeben für " + ag + (c.nachgetragen ? " (nachgetragen)" : c.ersetzt ? " als Ersatz – ersetzt Version " + VNR(c.ersetzt.revision || "?") : ""), PROC.zielRev(e) ? "V" + VNR(PROC.zielRev(e)) + " beim Empfänger" : "", [c.zielPfad || "ohne Kopie", (c.begleitdateien || []).length ? "mit Begleitdatei " + c.begleitdateien.join(", ") : "", c.linkText || "", (c.links && c.links.fehlend.length ? "fehlend: " + c.links.fehlend.map(f => f.name + (f.grund === "unbekannt" ? " (nicht im Modellplan)" : " (noch nicht abgegeben)")).join(", ") : "")].filter(Boolean).join(" · "), null];
    if (e.type === "arest") return ["Beim Empfänger wiederhergestellt (" + ag + ")", PROC.zielRev(e) ? "V" + VNR(PROC.zielRev(e)) + " beim Empfänger" : "", c.zielPfad || "", null];
    if (e.type === "alock") return ["Abgeben für " + ag + " begonnen", "", "", null];
    if (e.type === "alink") return ["Links nachgeliefert für " + ag, PROC.zielRev(e) ? "V" + VNR(PROC.zielRev(e)) + " beim Empfänger" : "", c.linkText || "", null];
    if (e.type === "ovr") return ["Übersteuert" + (c.fall === 2 ? " durch Person ausserhalb des Prozesses" : "") + ": " + (e.value === "stufe" ? "Stufe abgeschlossen" : e.value === "weiter" ? "abgegeben, Prüfung läuft weiter" : "freigegeben"), "übersteuert", [c.vertretung ? "in Vertretung von " + c.vertretung : "", "Grund: " + (c.grund || ""), c.bemerkung ? "«" + c.bemerkung + "»" : "", (c.informiert || []).length ? "zur Kenntnis an: " + c.informiert.join(", ") : "", (c.uebersprungen || []).length ? "übersprungen: " + c.uebersprungen.map(u => u.stufe + (u.offen.length ? " (" + u.offen.join(", ") + ")" : "")).join("; ") : ""].filter(Boolean).join(" · "), null];
    if (e.type === "copy") return ["Bereitgestellt" + (c.fuer ? " für «" + c.fuer + "»" : "") + " (in den Zielordner kopiert)", "", c.zielPfad || "", null];
    return [e.type, e.value || "", "", null];
  };
  const pill = v => (v === "erledigt" ? "p-ok" : v === "übersteuert" ? "p-wait" : v === PROC.VOTES.ok ? "p-ok" : v === PROC.VOTES.okb ? "p-ok" : v === PROC.VOTES.nok ? "p-bad" : "p-n");
  return evs.length ? '<div class="tblwrap logw" style="min-height:0"><table class="logt"><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"><col class="c5"></colgroup><tr><th>Wann</th><th>Wer</th><th>Was</th><th>Ergebnis</th><th>Bemerkung, BCF</th></tr>' + evs.map(e => { const l = line(e), old = !row.fassungen.includes(e.versionId) && !/^(bcfneu|bcfok|bcfzu)$/.test(e.type);
    /* Inhalt (noch) nicht lesbar – Trimble Connect gibt frische Dateien anfangs nicht heraus: sagen, statt still Angaben wegzulassen; später wird nochmals gelesen */
    if (PROC.ohneInhalt(e)) { l[2] = (l[2] ? l[2] + " · " : "") + PROC.OHNE_INHALT; logNachlesen(row); }
    /* Feste Spaltenbreiten, lange Angaben brechen um; das BCF-Thema steht als Link bei der Bemerkung (keine eigene, schmale Spalte) */
    return '<tr data-k="' + logKat(e) + '"' + (old ? ' class="mut"' : '') + '><td>' + fmtTime(e.ts).replace(", ", ", <br>") + '</td><td>' + esc(e._wer || nameOf(e.user)) + '</td><td>' + esc(PLUR(l[0])) + (old ? ' <span class="pill p-n">frühere Version</span>' : '') + '</td><td>' + (l[1] ? '<span class="pill ' + pill(l[1]) + '">' + esc(l[1]) + '</span>' : '') + '</td><td><span class="lb">' + esc(l[2]) + '</span>' + (l[3] && l[3].guid ? (l[2] ? '<br>' : '') + '<button class="lk" data-bcf="' + esc(l[3].guid) + '" title="BCF-Thema im 3D-Viewer öffnen">BCF: ' + esc(l[3].titel || "Thema öffnen") + '</button>' : '') + '</td></tr>'; }).join("") + '</table></div>'
    : '<p class="mut">Für dieses Dokument ist noch nichts protokolliert.</p>';
}
/* Einzelheiten fehlen noch: das offene Fenster nach einer Pause einmal nachführen (liest die Einträge dann nochmals) */
function logNachlesen(row) { if (row._nachT) return; row._nachT = setTimeout(() => { row._nachT = null; if (detailZeigt(row)) detailNachfuehren(); }, PROC.LEER_PAUSE + 500); }
/* ---- Einstellungen ---- */
const chip = (n, rmTitle) => '<span class="chip">' + esc(n) + (rmTitle && S.can.einstellungen ? '<button type="button" data-rm="' + esc(n) + '" title="' + esc(rmTitle) + '" aria-label="' + esc(rmTitle) + '">✕</button>' : '') + '</span>';
function renderSettings() {
  { const cols = S.plan && S.plan.cols || [], has = t => cols.some(c => c.toLowerCase() === t);
    for (const [id, key, std] of [["sColZ", "colZ", "z"], ["sColIng", "colIng", "ing"]]) {
      fillSelect($(id), cols.length ? (has(std) ? "– Spalte «" + std.toUpperCase() + "» (Standard) –" : "– keine –") : "zuerst Hauptblatt wählen", cols.map(c => [c, c]));
      $(id).value = cols.includes(S.cfg[key]) ? S.cfg[key] : ""; $(id).disabled = !S.can.einstellungen || !cols.length;
      $(id).onchange = () => { try { S.cfg[key] = $(id).value; S.plan = PLAN.load(S.wb, S.cfg); renderSettings(); } catch (e) { fail(e); } };
    } }
  const oc = TC.ordnerCfg(S.cfg), xl = S.files.filter(f => /\.xls[xm]$/i.test(f.name) && (TC.imOrdner(f, oc.plan) || (f.path || "").startsWith(TC.DATA_PATH + "/Modellplan/") || f.id === S.cfg.planFileId)); /* nur aus «Modellplan liegt in» (Einstellungen › Ordner) und dem hochgeladenen */
  fillSelect($("sFile"), xl.length ? "– bitte wählen –" : oc.plan ? "Keine Excel-Datei im gewählten Ordner" : "Keine Excel-Datei im Projekt gefunden", xl.map(f => [f.id, (f.path || "/") + f.name]));
  $("sFile").value = S.cfg.planFileId && xl.some(f => f.id === S.cfg.planFileId) ? S.cfg.planFileId : "";
  const sheets = S.wb ? planSheets(S.wb) : [];
  fillSelect($("sSheet"), sheets.length ? "– bitte wählen –" : "zuerst Modellplan wählen", sheets); $("sSheet").value = sheets.includes(S.cfg.sheet) ? S.cfg.sheet : "";
  { const more = sheets.filter(n => n !== S.cfg.sheet); S.cfg.sheets = (S.cfg.sheets || []).filter(n => more.includes(n));
    $("sSheets").innerHTML = S.cfg.sheets.length ? S.cfg.sheets.map(n => chip(n, "Blatt «" + n + "» entfernen")).join("") : '<span class="mut">' + (more.length ? "keine" : "kein weiteres Blatt mit einer Spalte «Dateiname …»") + '</span>';
    $("sSheets").onclick = e => { const b = e.target.closest("button[data-rm]"); if (!b) return; try { S.cfg.sheets = S.cfg.sheets.filter(n => n !== b.dataset.rm); S.plan = PLAN.load(S.wb, S.cfg); renderSettings(); } catch (x) { fail(x); } };
    $("sSheetsBtn").disabled = !S.can.einstellungen || !more.length;
    $("sSheetsBtn").onclick = async () => { const sel = await pickItems("Weitere Blätter (z. B. Planliste)", more.map(n => ({ id: n, label: n })), S.cfg.sheets); if (sel) { try { S.cfg.sheets = sel; S.plan = PLAN.load(S.wb, S.cfg); renderSettings(); } catch (e) { fail(e); } } }; }
  const dues = S.plan ? S.plan.dateCols.map(d => d.title) : [];
  { const dc = dueCols().filter(Boolean);
    $("sDue").innerHTML = dues.length ? (dc.map(n => chip(n, dc.length > 1 ? "Spalte «" + n + "» entfernen" : "")).join("") || '<span class="miss">noch keine gewählt</span>') : '<span class="mut">zuerst Hauptblatt wählen</span>';
    $("sDue").onclick = e => { const b = e.target.closest("button[data-rm]"); if (!b) return; S.cfg.dueCols = dueCols().filter(n => n && n !== b.dataset.rm); if (!S.cfg.dueCols.includes(S.cfg.dueCol)) S.cfg.dueCol = S.cfg.dueCols[0] || ""; renderSettings(); };
    const pOk = !!(S.plan && $("sFile").value && $("sSheet").value);
    $("stPlan").className = "st " + (pOk ? "ok" : "miss"); $("stPlan").textContent = pOk ? "✓ " + PLUR(S.plan.items.length + " Einträge") + " gelesen" : !$("sFile").value ? "! Excel-Datei wählen" : "! Hauptblatt wählen";
    $("stCols").className = "st " + (dc.length ? "ok" : "miss"); $("stCols").textContent = dc.length ? "✓ " + dc.length + (dc.length === 1 ? " Termin-Spalte gewählt" : " Termin-Spalten gewählt") : "! Termin-Spalte wählen"; } $("sDueBtn").disabled = !S.can.einstellungen || !dues.length;
  $("sDueBtn").onclick = async () => { const sel = await pickItems("Massgebende Termine (Spalten im Modellplan)", dues.map(d => ({ id: d, label: d })), dueCols()); if (sel && sel.length) { S.cfg.dueCols = sel; if (!sel.includes(S.cfg.dueCol)) S.cfg.dueCol = sel[0]; renderSettings(); } };
  const logoDraw = () => { $("sLogo").src = S.cfg.logo || "../logo.png"; $("sLogoStd").disabled = !S.can.einstellungen || !S.cfg.logo; TC.applyLogo(S.cfg); };
  logoDraw(); $("sLogoBtn").disabled = !S.can.einstellungen;
  $("sLogoBtn").onclick = () => $("sLogoFile").click();
  $("sLogoStd").onclick = () => { S.cfg.logo = ""; logoDraw(); };
  $("sLogoFile").onchange = async () => {
    const f = $("sLogoFile").files[0]; $("sLogoFile").value = ""; if (!f) return;
    try {
      /* Bild verkleinert in den Einstellungen ablegen, damit die Datei klein bleibt */
      const url = URL.createObjectURL(f), im = new Image();
      await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error("Das Bild konnte nicht gelesen werden.")); im.src = url; });
      const k = Math.min(1, 160 / (im.naturalHeight || 160), 640 / (im.naturalWidth || 640)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round((im.naturalWidth || 320) * k)); c.height = Math.max(1, Math.round((im.naturalHeight || 160) * k));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      S.cfg.logo = c.toDataURL("image/png"); logoDraw(); $("saveMsg").textContent = "Logo gewählt – bitte unten «Speichern» klicken.";
    } catch (e) { toast(e.message); }
  };
  for (const [id, ext, key, old] of [["sIds", ".ids", "idsFileIds", "idsFileId"], ["sSv", ".bcsv", "svFileIds", "svFileId"]]) {
    if (!S.cfg[key]) S.cfg[key] = S.cfg[old] ? [S.cfg[old]] : [];
    /* «Wählen aus» (Einstellungen › Ordner): nur Dateien aus diesem Ordner, dazu die hochgeladenen und die schon gewählten */
    const fl = S.files.filter(f => f.name.toLowerCase().endsWith(ext) && (TC.imOrdner(f, oc.pruef) || (f.path || "").startsWith(TC.pruefAblage(S.cfg)) || S.cfg[key].includes(f.id)));
    const kind = id === "sIds" ? "ids" : "sv";
    const draw = () => { const cur = S.cfg[key].map(x => fl.find(f => f.id === x)).filter(Boolean);
      $(id).innerHTML = cur.length ? '<table class="fl">' + cur.map(f => '<tr><td><b>' + esc(f.name) + '</b><br><span class="mut small">' + esc(f.path || "/") + '</span></td><td><button class="sm" data-ed="' + esc(f.id) + '">Bearbeiten …</button>' + (S.can.einstellungen ? ' <button class="sm" data-rm="' + esc(f.id) + '" title="Aus der Vorgabe entfernen (die Datei bleibt im Projekt)">Entfernen</button>' : '') + '</td></tr>').join("") + '</table>' : '<div class="empty">Noch keine Datei gewählt. Ohne Vorgabe wählt jede prüfende Person die Datei selbst im Panel.' + (fl.length ? "" : " Im Projekt liegt noch keine " + ext + "-Datei.") + '</div>';
      const ni = (S.cfg.idsFileIds || []).filter(x => S.files.some(f => f.id === x)).length, ns = (S.cfg.svFileIds || []).filter(x => S.files.some(f => f.id === x)).length, st = $("stChk");
      st.className = "st " + (ni && ns ? "ok" : "miss"); st.textContent = ni && ns ? "✓ " + ni + " IDS · " + ns + " Farbansicht-Datei" + (ns === 1 ? "" : "en") : !ni && !ns ? "! noch keine Vorgabe" : !ni ? "! IDS-Dateien fehlen noch" : "! Farbansichten fehlen noch"; };
    $(id).onclick = e => { const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.rm) { S.cfg[key] = S.cfg[key].filter(x => x !== b.dataset.rm); draw(); $("saveMsg").textContent = "Vorgabe geändert – bitte «Speichern» klicken."; }
      else if (b.dataset.ed) openCheckFile(kind, fl.find(f => f.id === b.dataset.ed)); };
    $(id + "New").disabled = !S.can.einstellungen; $(id + "New").onclick = () => openCheckFile(kind, null);
    draw(); $(id + "Btn").disabled = !S.can.einstellungen || !fl.length;
    $(id + "Up").disabled = !S.can.einstellungen; $(id + "Up").onclick = () => $(id + "File").click();
    $(id + "File").onchange = async () => {
      const list = [...$(id + "File").files]; $(id + "File").value = ""; if (!list.length) return;
      const bad = list.filter(f => !f.name.toLowerCase().endsWith(ext)); if (bad.length) { toast("Nur " + ext + "-Dateien: «" + bad[0].name + "» passt nicht."); return; }
      const msg = $("sUpMsg"), sub = id === "sIds" ? "IDS" : "Farbansichten"; $(id + "Up").disabled = true;
      try {
        const { folder, path } = await pruefOrdner(sub);
        for (let i = 0; i < list.length; i++) {
          msg.textContent = "Lade hoch: " + list[i].name + " (" + (i + 1) + " von " + list.length + ")…";
          const r = await TC.uploadText(folder, list[i].name, list[i]);
          const it = (await TC.items(folder) || []).find(x => x.name === list[i].name), fid = (it && it.id) || (r && (r.fileId || r.id));
          if (!fid) throw new Error("«" + list[i].name + "» wurde hochgeladen, aber Trimble Connect hat keine Datei-Kennung geliefert. Bitte «Aktualisieren» und die Datei über «wählen…» zuweisen.");
          const known = S.files.find(f => f.id === fid);
          if (!known) { const nf = { id: fid, versionId: it && it.versionId, name: list[i].name, path, parentId: folder, modifiedOn: new Date().toISOString() }; S.files.push(nf); fl.push(nf); }
          if (!S.cfg[key].includes(fid)) S.cfg[key].push(fid);
        }
        draw(); $(id + "Btn").disabled = false;
        await saveSettings(); msg.textContent = list.length + (list.length === 1 ? " Datei" : " Dateien") + " nach «" + path + "» hochgeladen und als Vorgabe gespeichert.";
      } catch (e) { msg.textContent = "Hochladen fehlgeschlagen: " + ((e && e.message) || e); }
      $(id + "Up").disabled = false;
    };
    $(id + "Btn").onclick = async () => { const sel = await pickItems("Vorgabe: " + ext + "-Dateien", fl.map(f => ({ id: f.id, label: (f.path || "/") + f.name })), S.cfg[key]); if (sel) { S.cfg[key] = sel; draw(); } };
  }
  renderZiele(); renderAbgSet(); renderOrdner();
  $("bTags").disabled = !S.can.verwalten;
  $("sFirst").checked = !!S.cfg.notifyFirst; $("sFirst").disabled = !S.can.einstellungen; $("sFirst").onchange = () => { S.cfg.notifyFirst = $("sFirst").checked ? new Date().toISOString() : ""; $("sFirstInfo").textContent = S.cfg.notifyFirst ? "Gilt für Lieferungen ab jetzt (nach dem Speichern)." : ""; };
  $("sFirstInfo").textContent = S.cfg.notifyFirst ? "Eingeschaltet seit " + fmtTime(S.cfg.notifyFirst) + " – gilt für Lieferungen ab diesem Zeitpunkt." : "";
  $("sOvr").value = PROC.ovrGruende(S.cfg).join("\n"); $("sOvr").disabled = !S.can.einstellungen; $("sOvr").onchange = () => { S.cfg.ovrGruende = $("sOvr").value.split("\n").map(x => x.trim()).filter(Boolean); if (typeof updDirty === "function") updDirty(); };
  $("sTags").checked = !!S.cfg.tags; $("sTags").disabled = !S.can.einstellungen; $("sTags").onchange = () => { S.cfg.tags = $("sTags").checked; };
  $("sViewer").innerHTML = Object.entries(PROC.VIEWER).map(([k, t]) => '<div class="chk"><input type="checkbox" id="sVw_' + k + '" data-vw="' + k + '"' + (PROC.viewerOn(S.cfg, k) ? " checked" : "") + (S.can.einstellungen ? "" : " disabled") + '><label for="sVw_' + k + '">' + esc(t) + '</label></div>').join("");
  $("sViewer").onchange = e => { const k = e.target.dataset.vw; if (!k) return; S.cfg.viewer = Object.assign({}, S.cfg.viewer); if (e.target.checked) delete S.cfg.viewer[k]; else S.cfg.viewer[k] = false; updDirty(); };
  /* Ansichten der Übersicht: je Ansicht ein Schalter; gespeichert wird nur, was ausgeschaltet ist (fehlt = an, ältere Projekte bleiben wie bisher) */
  $("sAns").innerHTML = MODES.map(m => '<div class="chk"><input type="checkbox" id="sAns_' + m[0] + '" data-ans="' + m[0] + '"' + (modeOn(m[0]) ? " checked" : "") + (m[0] === "list" || !S.can.einstellungen ? " disabled" : "") + '><label for="sAns_' + m[0] + '">' + m[1] + ' anzeigen' + (m[0] === "list" ? ' <span class="mut small">(immer)</span>' : '') + '</label></div>').join("");
  $("sAns").onchange = e => { const k = e.target.dataset.ans; if (!k || k === "list") return; S.cfg.ansichten = Object.assign({}, S.cfg.ansichten); if (e.target.checked) delete S.cfg.ansichten[k]; else S.cfg.ansichten[k] = false; updDirty(); renderModes(); renderSetNav(); };
  $("sVer").value = S.cfg.verStil === "abgabe" || S.cfg.verStil === "buchstabe" ? "abgabe" : "zahl"; $("sVer").disabled = !S.can.einstellungen; $("sVer").onchange = () => { S.cfg.verStil = $("sVer").value; updDirty(); };
  renderProcSettings();
  CLASHSET.render(); // Einstellungen › Kollisionsprüfung (project/clashset.js)
}
/* Einstellungen › Kollisionsprüfung: eigenes Modul, hier nur die Anbindung */
CLASHSET.init({ S, toast: t => toast(t), confirmDlg: (a, b, c) => confirmDlg(a, b, c), changed: () => renderSetNav() });
const personNames = ids => (ids || []).map(nameOf).join(", ") || "–";
/* Bereitstellung: je Empfänger (z. B. Unternehmer, Bauleitung) ein Zielordner; in der Übersicht je eine Unterspalte */
function renderZiele() {
  const list = S.cfg.ziele = PROC.ziele(S.cfg), dis = S.can.einstellungen ? "" : " disabled";
  const fo = (TC.folders || []).filter(f => !TC.inData(f.path)).sort((a, b) => a.path.localeCompare(b.path, "de"));
  const opts = (first, cur) => '<option value="">' + first + '</option>' + fo.map(f => '<option value="' + esc(f.id) + '"' + (f.id === cur ? " selected" : "") + '>' + esc(f.path) + '</option>').join("");
  $("zielBox").innerHTML = (list.map((z, i) => '<section class="scard zcard" data-k="z:' + esc(z.key) + '" data-z="' + esc(z.key) + '"><header><span class="num">' + (i + 1) + '</span><b>Bereitstellung' + (z.name ? ': ' + esc(z.name) : '') + '</b><span class="st ' + (z.name && z.zielOrdnerId ? 'ok">✓ ' + esc(((TC.folders || []).find(f => f.id === z.zielOrdnerId) || {}).path || "Zielordner gewählt") : 'miss">! ' + (z.name ? "Zielordner fehlt" : "Name fehlt")) + '</span></header><div class="sbody">' +
    '<label class="f">Für wen (erscheint im Spaltentitel der Übersicht)<input class="txt" data-zf="name" value="' + esc(z.name || "") + '" placeholder="z. B. Unternehmer, Bauleitung"' + dis + '></label>' +
    '<label class="f">Zielordner<select data-zf="zielOrdnerId"' + dis + '>' + opts("– kein Zielordner –", z.zielOrdnerId) + '</select></label>' +
    '<label class="f">Ausgangsordner (ab hier wird die Ordnerstruktur übernommen)<select data-zf="quellOrdnerId"' + dis + '>' + opts("– ganzes Projekt –", z.quellOrdnerId) + '</select></label>' +
    '<div class="btns"><button class="sm" data-zmap' + dis + '>Ablagen zuordnen…</button><button class="sm" data-zdel' + dis + '>Bereitstellung entfernen</button></div></div></section>').join("") || '<p class="mut">Noch keine Bereitstellung eingerichtet.</p>'); applyCards();
  $("bAddZiel").disabled = !S.can.einstellungen;
}
$("zielBox").addEventListener("change", e => { const k = e.target.dataset.zf, c = e.target.closest("[data-z]"); if (!k || !c) return; const z = S.cfg.ziele.find(x => x.key === c.dataset.z); if (z) z[k] = e.target.value; });
$("zielBox").addEventListener("input", e => { if (e.target.dataset.zf !== "name") return; const z = S.cfg.ziele.find(x => x.key === e.target.closest("[data-z]").dataset.z); if (z) z.name = e.target.value; });
$("zielBox").addEventListener("click", async e => {
  const c = e.target.closest("[data-z]"); if (!c) return; const z = S.cfg.ziele.find(x => x.key === c.dataset.z);
  if (e.target.closest("[data-zmap]")) mapDlg(z);
  else if (e.target.closest("[data-zdel]")) { if (await confirmDlg("Bereitstellung entfernen?", "<p>«" + esc(z.name || "") + "» wird aus den Einstellungen entfernt. Bereits kopierte Dateien bleiben im Zielordner liegen. Wirksam wird es mit «Speichern».</p>", "Entfernen")) { S.cfg.ziele = S.cfg.ziele.filter(x => x !== z); renderZiele(); renderSetNav(); } }
});
$("bAddZiel").onclick = () => { S.cfg.ziele = PROC.ziele(S.cfg).concat([{ key: "z" + Date.now().toString(36), name: "", zielOrdnerId: "", quellOrdnerId: "", zielMap: {} }]); renderZiele(); const i = $("zielBox").querySelectorAll('input[data-zf="name"]'); i[i.length - 1].focus(); };
function pickPersons(title, current) {
  return new Promise(res => {
    const d = $("pick"); $("pickTitle").textContent = title;
    $("pickList").innerHTML = S.members.map(m => '<label class="chk"><input type="checkbox" value="' + esc(m.id) + '"' + ((current || []).includes(m.id) ? " checked" : "") + '> ' + esc(nameOf(m.id)) + ' <span class="mut small">' + esc(m.email || "") + '</span></label>').join("") || "Keine Projektmitglieder gefunden.";
    d.onclose = () => res(d.returnValue === "ok" ? [...d.querySelectorAll("input:checked")].map(i => i.value) : null);
    d.returnValue = ""; d.showModal();
  });
}
/* Berechtigungen: wer darf was (Rollen und Gruppen stammen aus der Benutzerverwaltung von Trimble Connect) */
function pickItems(title, items, current, single) {
  return new Promise(res => {
    const d = $("pick"); $("pickTitle").textContent = title;
    $("pickList").innerHTML = items.map(m => m.head ? '<p style="margin:8px 0 2px"><b>' + esc(m.head) + '</b></p>' : '<label class="chk"><input type="' + (single ? 'radio" name="pk' : 'checkbox') + '" value="' + esc(m.id) + '"' + ((current || []).includes(m.id) ? " checked" : "") + '> ' + esc(m.label) + '</label>').join("");
    d.onclose = () => res(d.returnValue === "ok" ? [...d.querySelectorAll("input:checked")].map(i => i.value) : null);
    d.returnValue = ""; d.showModal();
  });
}
function renderRights() {
  setTimeout(renderSetNav, 0);
  const dis = S.can.einstellungen ? "" : " disabled";
  const row = key => { const def = PROC.RIGHTS[key];
    const r = PROC.rightOf(S.cfg, key), names = r.gruppen.map(g => "Gruppe " + ((PROC.groups.find(x => x.id === g) || {}).name || "?")).concat(r.personen.map(nameOf));
    return '<tr><td>' + esc(def[0]) + '</td><td><select data-right="' + key + '"' + dis + '>' + [["alle", "Alle Projektmitglieder"], ["admin", "Nur Projekt-Administratoren"], ["auswahl", key === "superadmin" ? "Nur gewählte Gruppen / Personen" : "Administratoren + gewählte Gruppen / Personen"]].map(o => '<option value="' + o[0] + '"' + (r.modus === o[0] ? " selected" : "") + '>' + o[1] + '</option>').join("") +
      '</select></td><td>' + (r.modus === "auswahl" ? '<span class="chips">' + (names.map(n => '<span class="chip">' + esc(n) + '</span>').join("") || '<span class="miss">noch niemand gewählt</span>') + '</span> <button class="sm" data-rpick="' + key + '"' + dis + '>Gruppen und Personen wählen …</button>' : '<span class="mut">–</span>') + '</td></tr>'; };
  const G = [["Benutzen", ["nutzen"]], ["Prüfung verwalten", ["verwalten", "kopieren", "superadmin"]], ["Ansichten und Ablage-Hinweise", ["ansichten", "extra", "dup", "loeschen"]], ["Einstellungen", ["einstellungen", "kollision"]]], known = new Set(G.flatMap(g => g[1]));
  const rest = Object.keys(PROC.RIGHTS).filter(k => !known.has(k)); if (rest.length) G.push(["Weitere", rest]);
  const short = { alle: "alle", admin: "nur Administratoren", auswahl: "Auswahl" };
  $("tRights").innerHTML = G.map(([t, keys], i) => { const leer = keys.filter(k => { const r = PROC.rightOf(S.cfg, k); return r.modus === "auswahl" && !r.gruppen.length && !r.personen.length && k !== "superadmin"; }), m = [...new Set(keys.map(k => short[PROC.rightOf(S.cfg, k).modus]))];
    return '<section class="scard" data-k="r' + i + '"><header><span class="num">' + (i + 1) + '</span><b>' + t + '</b><span class="st ' + (leer.length ? "miss" : "mut2") + '">' + (leer.length ? "! Auswahl ohne Personen" : esc(m.join(" · "))) + '</span></header><div class="sbody"><table class="rt"><tr><th>Berechtigung</th><th>Wer</th><th>Gewählte Gruppen und Personen</th></tr>' + keys.map(row).join("") + '</table>' + (keys[0] === "nutzen" ? '<p class="small mut" style="margin:8px 0 0">Einzelnen Nutzergruppen den Zugriff sperren: «Administratoren + gewählte Gruppen / Personen» wählen und nur jene Gruppen ankreuzen, die Zugriff haben sollen. Alle anderen sehen die Extension nicht.</p>' : '') + '</div></section>'; }).join(""); applyCards();
}
function setRight(key, patch) { S.cfg.rechte = S.cfg.rechte || {}; S.cfg.rechte[key] = Object.assign(PROC.rightOf(S.cfg, key), patch); renderRights(); if (key === "nutzen") pruneRights().catch(e => console.warn(e)); }
/* Wer darf die Extension überhaupt benutzen? Nur diese Gruppen und Personen können weitere Rechte bekommen. null = alle */
async function useScope() {
  const b = PROC.rightOf(S.cfg, "nutzen"); if (b.modus === "alle") return null;
  const adm = new Set(S.members.filter(m => m.role === "ADMIN").map(m => m.id)), set = new Set(b.modus === "auswahl" ? b.personen : []), gr = new Set(b.modus === "auswahl" ? b.gruppen : []);
  for (const g of gr) for (const u of await PROC.groupUsers(g)) set.add(u);
  return { g: id => gr.has(id), p: id => adm.has(id) || set.has(id) };
}
/* Nach einer Änderung bei «Extension benutzen»: Gruppen und Personen ohne Zugriff aus den übrigen Rechten entfernen */
async function pruneRights() {
  const b0 = PROC.rightOf(S.cfg, "nutzen"); if (b0.modus === "auswahl" && !b0.gruppen.length && !b0.personen.length) return; // Auswahl noch leer: erst nach dem Wählen bereinigen
  const ok = await useScope(); if (!ok) return; let n = 0;
  for (const k of Object.keys(PROC.RIGHTS)) { if (k === "nutzen" || !(S.cfg.rechte || {})[k]) continue; const r = PROC.rightOf(S.cfg, k), g = r.gruppen.filter(ok.g), p = r.personen.filter(ok.p);
    n += r.gruppen.length - g.length + r.personen.length - p.length; S.cfg.rechte[k] = Object.assign(r, { gruppen: g, personen: p }); }
  if (n) { renderRights(); toast(n + " Gruppe(n)/Person(en) ohne Zugriff auf die Extension wurden aus den übrigen Berechtigungen entfernt."); }
}
$("tRights").addEventListener("change", e => { const k = e.target.dataset.right; if (k) setRight(k, { modus: e.target.value }); });
$("tRights").addEventListener("click", async e => {
  const k = e.target.dataset.rpick; if (!k) return; const r = PROC.rightOf(S.cfg, k);
  const ok = k === "nutzen" ? null : await useScope(), gs = PROC.groups.filter(g => !ok || ok.g(g.id)), ms = S.members.filter(m => !ok || ok.p(m.id));
  const items = (ok ? [{ head: "Zur Auswahl stehen nur Gruppen und Personen, die die Extension benutzen dürfen (Karte «Benutzen»)." }] : []).concat([{ head: "Gruppen" }], gs.length ? gs.map(g => ({ id: "g:" + g.id, label: g.name })) : [{ head: PROC.groups.length ? "(keine Gruppe mit Zugriff auf die Extension)" : "(im Projekt sind keine Gruppen angelegt)" }], [{ head: "Personen" }], ms.map(m => ({ id: "p:" + m.id, label: nameOf(m.id) + (m.role === "ADMIN" ? " (Administrator)" : "") })));
  const sel = await pickItems(PROC.RIGHTS[k][0], items, r.gruppen.map(g => "g:" + g).concat(r.personen.map(p => "p:" + p)));
  if (sel) setRight(k, { gruppen: sel.filter(x => x.startsWith("g:")).map(x => x.slice(2)), personen: sel.filter(x => x.startsWith("p:")).map(x => x.slice(2)) });
});
const ART_HINT = { Modell: "IFC", Plan: "PDF, DWG …", Liste: "Excel, Word", Dokument: "übrige" };
/* Kurztext «wer prüft» für eigene Personen einer Dokumentart */
const artWho = o => [o.rolle ? "Spalte «" + (o.rolle.startsWith("col:") ? o.rolle.slice(4) : o.rolle) + "»" : "", personNames(o.personen) === "–" || !(o.personen || []).length ? "" : personNames(o.personen)].filter(Boolean).join(" + ") || "niemand";
/* Mehrere Prüfprozesse: In den Einstellungen wird ein Prozess gewählt; Stufen und «Wer prüft» darunter gelten für ihn ("" = Standard = cfg.stufen) */
S.procSel = "";
const procCur = () => PROC.prozesse(S.cfg).find(p => p.key === S.procSel) || null;
const curSt = () => { const p = procCur(); return p ? p.stufen : S.cfg.stufen; };
/* Jede Dokumentart braucht im Prozess «Standard» mindestens eine Stufe (in den übrigen Prozessen nicht: ohne Stufe läuft die Dokumentart im Standard) */
const artLeer = () => PLAN.ARTEN.filter(a => !S.cfg.stufen.some(st => PROC.artenOf(st).includes(a)));
/* Wer prüft? – ein Reiter je Dokumentart, eine Tabelle Objekt × Stufe */
const baseTxt = o => { const r = o && o.rolle ? "gemäss Spalte «" + (o.rolle.startsWith("col:") ? o.rolle.slice(4) : o.rolle) + "»" : "", p = o && (o.personen || []).length ? personNames(o.personen) : ""; return [r, p].filter(Boolean).join(" + ") || "– niemand –"; };
function renderArtBox() {
  const box = $("artBox"), dis = S.can.einstellungen ? "" : " disabled";
  if (!S.plan || !S.cfg.zuwArt) { box.innerHTML = '<p class="mut">Zuerst einen Modellplan wählen.</p>'; return; }
  box.innerHTML = PLAN.ARTEN.map((a, n) => artCard(a, n + 2, dis)).join(""); applyCards();
}
function artCard(a, num, dis) {
  const cols = S.plan.cols || [], sts = curSt(), on = st => PROC.artenOf(st).includes(a);
  const l = S.cfg.zuwArt[a] = S.cfg.zuwArt[a] || { cols: [], map: {} };
  if (!l.cols.length && !Object.keys(l.map).length) { const c = cols.find(t => t.toLowerCase() === "objekt"); if (c) l.cols = [c]; }
  const act = sts.filter(on), leer = act.filter(st => { const o = st.artP[a] || {}; return !o.rolle && !(o.personen || []).length && !Object.values(l.map).some(m => (m[st.key] || []).length); });
  const stat = !act.length ? ['mut2', procCur() ? 'keine Stufe – läuft im Prozess «' + PROC.STD_PROZESS + '»' : 'keine Stufe gilt'] : leer.length ? ['miss', '! Stufe «' + leer[0].name + '» ohne Prüfende' + (leer.length > 1 ? ' (+' + (leer.length - 1) + ')' : '')] : ['ok', '✓ ' + PLUR(act.length + ' von ' + sts.length + ' Stufen') + ' · alle besetzt'];
  let h = '<section class="scard" data-k="art:' + a + '" data-artcard="' + a + '"><header><span class="num">' + num + '</span><b>Wer prüft: ' + a + ' <span class="art">' + ART_HINT[a] + '</span></b><span class="st ' + stat[0] + '">' + esc(stat[1]) + '</span></header><div class="sbody">';
  h += '<div class="flowl"><b>Stufen für ' + a + ':</b>' + sts.map((st, i) => '<label class="chip' + (on(st) ? "" : " offc") + '"><input type="checkbox" data-art="' + a + '" data-i="' + i + '"' + (on(st) ? " checked" : "") + dis + '> ' + (i + 1) + ' ' + esc(st.name) + '</label><span class="arr">→</span>').join("") + '<span class="chip end">freigegeben</span>' +
    '<span class="cp">Alles übernehmen von <select data-artfrom' + dis + '>' + PLAN.ARTEN.filter(x => x !== a).map(x => '<option>' + x + '</option>').join("") + '</select> <button class="sm" data-artcopy' + dis + '>übernehmen</button></span></div>';
  const val = (it, c) => (it.raw || {})[c] || "", rows = [], walk = (items, d, id) => { if (d >= l.cols.length) return; for (const v of [...new Set(items.map(i => val(i, l.cols[d])).filter(Boolean))]) { const nid = id ? id + "|" + v : v; rows.push([d, v, nid]); walk(items.filter(i => val(i, l.cols[d]) === v), d + 1, nid); } };
  walk(S.plan.items, 0, "");
  const own = (id, k) => ((l.map[id] || {})[k] || []), inh = (id, st) => { const parts = id.split("|"); for (let n = parts.length - 1; n > 0; n--) { const p = own(parts.slice(0, n).join("|"), st.key); if (p.length) return personNames(p); } return baseTxt(st.artP[a]); };
  h += '<div class="tblwrap" style="max-height:520px;min-height:0"><table class="artm"><tr><th>' + esc(l.cols.join(" / ") || "Objekt") + '</th>' + sts.map((st, i) => '<th' + (on(st) ? "" : ' class="na"') + '>' + (i + 1) + ' ' + esc(st.name) + (on(st) ? "" : '<small>gilt nicht für ' + a + '</small>') + '</th>').join("") + '</tr>' +
    '<tr class="base"><td><b>Alle Objekte</b><br><span class="mut small">Grundeinstellung für ' + a + '</span></td>' + sts.map((st, i) => { if (!on(st)) return '<td class="na">–</td>'; const o = st.artP[a];
      return '<td><select data-ar="' + i + '" aria-label="Personen aus Modellplan, ' + esc(st.name) + '"' + dis + '>' + (l => { const op = x => '<option value="' + esc(x[0]) + '"' + (o.rolle === x[0] ? " selected" : "") + '>' + esc(x[1]) + '</option>', more = l.filter(x => x[2]); return l.filter(x => !x[2]).map(op).join("") + (more.length ? '<optgroup label="Weitere Spalten (ohne Kürzel)">' + more.map(op).join("") + '</optgroup>' : ''); })(colOpts(o.rolle)) + '</select><br><span class="mut small">+ feste Personen: ' + esc(personNames(o.personen)) + '</span> <button class="lk" data-ap="' + i + '"' + dis + '>ändern</button></td>'; }).join("") + '</tr>' +
    (rows.map(([d, v, id]) => '<tr><td style="padding-left:' + (10 + d * 18) + 'px"><b>' + esc(v) + '</b></td>' + sts.map(st => { if (!on(st)) return '<td class="na">–</td>'; const p = own(id, st.key);
      return '<td>' + (p.length ? '<span class="own">' + esc(personNames(p)) + '</span>' : '<span class="inh">' + esc(inh(id, st)) + '</span>') + ' <button class="lk" data-zo="' + esc(id) + '" data-s="' + esc(st.key) + '"' + dis + '>ändern</button></td>'; }).join("") + '</tr>').join("") ||
      '<tr><td colspan="' + (sts.length + 1) + '" class="mut">' + (l.cols.length ? "Der Modellplan enthält in dieser Spalte keine Werte." : "Unten eine Spalte für die Gruppierung wählen, um je Objekt eigene Prüfende festzulegen.") + '</td></tr>') + '</table></div>';
  const sel = (cur, d) => '<select data-al="' + d + '" aria-label="Gruppierung, Ebene ' + (d + 1) + '"' + dis + '><option value="">' + (d ? "– Ebene entfernen –" : "– keine –") + '</option>' + cols.map(t => '<option value="' + esc(t) + '"' + (t === cur ? " selected" : "") + '>' + esc(t) + '</option>').join("") + '</select>';
  h += '<div class="artleg"><span><span class="inh">grau</span> = übernommen aus der Zeile «Alle Objekte» (oder der Ebene darüber)</span><span><span class="own">fett mit Punkt</span> = eigens festgelegt, ersetzt die Grundeinstellung</span><span>Gruppierung: ' + (l.cols.length ? l.cols.map(sel).join(" › ") : sel("", 0)) + ' <button class="sm" data-artlvl' + (dis || !l.cols.length || l.cols.length >= cols.length ? " disabled" : "") + '>+ Ebene</button></span></div></div></section>';
  return h;
}
$("artBox").addEventListener("change", async e => {
  const t = e.target, ac = t.closest("[data-artcard]"); if (!ac) return; const a = ac.dataset.artcard, l = S.cfg.zuwArt[a];
  if (t.dataset.ar !== undefined) { curSt()[+t.dataset.ar].artP[a].rolle = t.value; renderProcSettings(); }
  if (t.dataset.al !== undefined) {
    const d = +t.dataset.al;
    if (Object.values(l.map).some(m => Object.values(m).some(x => x && x.length)) && !await confirmDlg("Gruppierung ändern?", "Die eigens je Objekt festgelegten Prüfenden für «" + a + "» passen nicht mehr zur neuen Gruppierung und werden geleert.")) return renderArtBox();
    if (t.value) l.cols[d] = t.value; else l.cols.length = d;
    l.cols = l.cols.filter((c, i) => l.cols.indexOf(c) === i); l.map = {}; renderArtBox();
  }
});
$("artBox").addEventListener("click", async e => {
  const t = e.target.closest("button"), ac = t && t.closest("[data-artcard]"); if (!ac || t.closest("header")) return; const a = ac.dataset.artcard, l = S.cfg.zuwArt[a];
  if (t.dataset.ap !== undefined) { const st = curSt()[+t.dataset.ap], sel = await pickPersons("Feste Personen: " + st.name + " (" + a + ")", st.artP[a].personen); if (sel) { st.artP[a].personen = sel; renderProcSettings(); } }
  if (t.dataset.zo !== undefined) { const id = t.dataset.zo, k = t.dataset.s, st = curSt().find(x => x.key === k), sel = await pickPersons("Prüfende «" + st.name + "» · " + id.split("|").join(" · ") + " (" + a + ") – nichts gewählt = Grundeinstellung", (l.map[id] || {})[k] || []);
    if (sel) { l.map[id] = l.map[id] || {}; if (sel.length) l.map[id][k] = sel; else delete l.map[id][k]; if (!Object.keys(l.map[id]).length) delete l.map[id]; renderArtBox(); } }
  if (t.dataset.artlvl !== undefined) { const free = (S.plan.cols || []).find(c => !l.cols.includes(c)); if (free) { l.cols.push(free); renderArtBox(); } }
  if (t.dataset.artcopy !== undefined) { const src = ac.querySelector("select[data-artfrom]").value;
    if (!await confirmDlg("Alles von «" + src + "» übernehmen?", "Stufen, Grundeinstellung und die Prüfenden je Objekt von «" + esc(a) + "» werden durch die Einstellungen von «" + esc(src) + "» ersetzt.", "Übernehmen")) return;
    for (const st of curSt()) { const set = new Set(PROC.artenOf(st)); PROC.artenOf(st).includes(src) ? set.add(a) : set.delete(a); st.arten = set.size === PLAN.ARTEN.length ? [] : PLAN.ARTEN.filter(x => set.has(x)); if (st.artP[src] && set.has(a)) st.artP[a] = JSON.parse(JSON.stringify(st.artP[src])); else delete st.artP[a]; if (!set.size) st.arten = [src]; }
    S.cfg.zuwArt[a] = JSON.parse(JSON.stringify(S.cfg.zuwArt[src] || { cols: [], map: {} })); renderProcSettings(); toast("Einstellungen von «" + src + "» für «" + a + "» übernommen."); }
  setTimeout(renderSetNav, 0);
});
/* In wie vielen Dokumenten des Modellplans kommt ein Kürzel vor? */
function kuerzelUse() { const n = {}; if (S.plan) for (const it of S.plan.items) { const seen = new Set(); for (const st of PROC.stagesFor(S.cfg, it)) for (const x of PROC.kuerzel(PROC.stageText(it, st))) seen.add(x); for (const x of PROC.kuerzel(it.z).concat(PROC.kuerzel(it.ing))) seen.add(x); for (const x of seen) n[x] = (n[x] || 0) + 1; } return n; }
function kuerzelCols() { const set = new Set(); for (const st of PROC.allStages(S.cfg)) for (const x of PROC.artenOf(st).map(a => PROC.stageFor(st, a))) { const r = x && x.rolle || ""; if (r) set.add(r.startsWith("col:") ? r.slice(4) : r); } if (S.plan && S.plan.items.some(it => it.z)) set.add("Z"); if (S.plan && S.plan.items.some(it => it.ing)) set.add("ING"); return [...set]; }
function allKuerzel() {
  const set = new Set(); if (S.plan) for (const it of S.plan.items) for (const st of PROC.stagesFor(S.cfg, it)) for (const k of PROC.kuerzel(PROC.stageText(it, st))) set.add(k);
  /* Die Personen-Spalten (Z, ING) zählen immer mit: Kürzel lassen sich so schon zuordnen, bevor die Prüfstufen eingerichtet sind */
  if (S.plan) for (const it of S.plan.items) for (const k of PROC.kuerzel(it.z).concat(PROC.kuerzel(it.ing))) set.add(k);
  return [...set].sort((a, b) => a.localeCompare(b, "de"));
}
/* Kürzelliste (PDF) lesen: Zeilen der Form «Name Vorname  1234  Kürzel», auch mehrere Spalten nebeneinander */
async function readKuerzelPdf(file) {
  if (!window.pdfjsLib) await new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "../vendor/pdf.min.js"; sc.onload = ok; sc.onerror = () => no(new Error("Der PDF-Leser konnte nicht geladen werden.")); document.head.appendChild(sc); });
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.js", location.href).href;
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const items = (await (await pdf.getPage(p)).getTextContent()).items.filter(i => i.str && i.str.trim()).map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width || 0, h: i.height || Math.abs(i.transform[3]) || 8 }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = []; for (const it of items) { const l = lines[lines.length - 1]; if (l && Math.abs(l.y - it.y) < 3) l.it.push(it); else lines.push({ y: it.y, it: [it] }); }
    for (const l of lines) {
      /* Textstücke einer Zeile von links nach rechts zusammensetzen; direkt anschliessende Stücke (z. B. fetter Anfangsbuchstabe) ohne Leerzeichen */
      let text = "", end = null;
      for (const i of l.it.sort((a, b) => a.x - b.x)) { text += (end !== null && i.x - end > i.h * 0.18 ? " " : end === null ? "" : "") + i.s; end = i.x + i.w; }
      text = text.replace(/\s+/g, " ");
      for (const m of text.matchAll(/(\p{L}[\p{L}'’.\- ]*?)\s+(\d{2,6})\s+(\p{L}{2,8})(?=\s|$)/gu)) out.push({ name: m[1].trim(), kuerzel: m[3] });
    }
  }
  return out;
}
/* Person der Liste unter den Projektmitgliedern suchen (Reihenfolge von Vor- und Nachname egal, zweite Vornamen egal) */
function memberByName(name) {
  /* Zwei Schreibweisen vergleichen: Umlaute weggelassen (ä -> a) und ausgeschrieben (ä -> ae) */
  const tok = (t, ae) => { let x = String(t || "").toLowerCase(); if (ae) x = x.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue"); return x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean); };
  const wants = [tok(name, false), tok(name, true)];
  const fits = m => [false, true].some(ae => { const ln = tok(m.lastName, ae), fn = tok(m.firstName, ae); return ln.length && fn.length && wants.some(w => ln.every(t => w.includes(t)) && w.includes(fn[0])); });
  let hits = S.members.filter(fits);
  if (!hits.length) { // Ersatz: Name steht nur als ein Feld oder in der E-Mail-Adresse (vorname.nachname@…)
    hits = S.members.filter(m => { const all = tok([m.firstName, m.lastName, String(m.email || "").split("@")[0]].join(" "), false); return wants.some(w => w.length >= 2 && w.slice(0, 2).every(t => all.includes(t))); });
  }
  return hits.length === 1 ? hits[0] : null;
}
async function applyKuerzelPdf(file) {
  const msg = $("kListMsg"); msg.textContent = "Liste wird gelesen…";
  try {
    const list = await readKuerzelPdf(file); if (!list.length) throw new Error("In der PDF-Datei wurden keine Zeilen der Form «Name – Nummer – Kürzel» gefunden (eingescannte PDFs ohne Text können nicht gelesen werden).");
    const by = new Map(list.map(e => [e.kuerzel.toLowerCase(), e])); let ok = 0; const noMember = [], noList = [];
    S.kUndo = JSON.stringify({ k: S.cfg.kuerzel || {}, n: S.cfg.kuerzelName || {} }); // Stand vor dem Auslesen, für «rückgängig»
    S.cfg.kuerzelName = S.cfg.kuerzelName || {};
    for (const k of allKuerzel()) {
      const e = by.get(k.toLowerCase()); if (!e) { noList.push(k); continue; }
      S.cfg.kuerzelName[k] = e.name;
      const m = memberByName(e.name); if (m) { S.cfg.kuerzel[k] = m.id; ok++; } else noMember.push(k + " (" + e.name + ")");
    }
    renderProcSettings();
    msg.textContent = PLUR(list.length + " Einträge") + " gelesen · " + ok + " Kürzel zugeordnet" + (noMember.length ? " · nicht im Projekt: " + noMember.join(", ") : "") + (noList.length ? " · nicht in der Liste: " + noList.join(", ") : "") + ". Bitte unten «Speichern» klicken.";
  } catch (e) { msg.textContent = "Fehler: " + e.message; }
}
/* Auswahl «Personen aus Modellplan»: jede Textspalte des Modellplans oder keine (manuell) */
const zuwHas = l => Object.values(l.map).some(m => Object.values(m).some(x => x && x.length));
$("zuwBox").addEventListener("change", async e => {
  const t = e.target; if (t.dataset.zl === undefined) return;
  const l = S.cfg.zuw[+t.dataset.zl], d = +t.dataset.zd;
  if (zuwHas(l) && !await confirmDlg("Spalte ändern?", "Die bisherigen Zuweisungen dieser Liste passen nicht mehr zu den neuen Spalten und werden geleert.")) return renderProcSettings();
  if (t.value) l.cols[d] = t.value; else l.cols.length = d; // «entfernen» nimmt diese und alle tieferen Ebenen weg
  l.cols = l.cols.filter((c, i) => c && l.cols.indexOf(c) === i); l.map = {}; renderProcSettings();
});
$("zuwBox").addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.zadd !== undefined) { const l = S.cfg.zuw[+t.dataset.zadd], free = (S.plan.cols || []).find(c => !l.cols.includes(c)); if (free) { l.cols.push(free); renderProcSettings(); } }
  if (t.dataset.zdel !== undefined) { const l = S.cfg.zuw[+t.dataset.zdel]; if (zuwHas(l) && !await confirmDlg("Liste entfernen?", "Die Zuweisungen dieser Liste gehen verloren.")) return; S.cfg.zuw.splice(+t.dataset.zdel, 1); renderProcSettings(); }
  if (t.id === "zuwNew") { S.cfg.zuw.push({ cols: [], map: {} }); renderProcSettings(); }
  if (t.dataset.zpick !== undefined) { const l = S.cfg.zuw[+t.dataset.zpick], id = t.dataset.id, k = t.dataset.s, sel = await pickPersons("Prüfende: " + id.split("|").join(" · "), (l.map[id] || {})[k]); if (sel) { (l.map[id] = l.map[id] || {})[k] = sel; renderProcSettings(); } }
});
function looksLikeKuerzel(col) {
  if (/^(z|ing)$/i.test(col)) return true;
  const vals = (S.plan ? S.plan.items : []).map(it => String((it.raw || {})[col] || "").trim()).filter(Boolean); if (vals.length < 3) return false;
  const ok = vals.filter(v => { const t = v.replace(/[()]/g, " ").split(/[\s\/,;+&]+/).filter(Boolean); return t.length && t.length <= 4 && t.every(x => /^[\p{L}]{2,5}$/u.test(x)); }).length;
  return ok / vals.length >= 0.7;
}
function colOpts(cur) {
  const val = t => (S.cfg.colZ ? t === S.cfg.colZ : t.toLowerCase() === "z") ? "Z" : (S.cfg.colIng ? t === S.cfg.colIng : t.toLowerCase() === "ing") ? "ING" : "col:" + t;
  const o = [["", "– keine Spalte –"]].concat(S.plan && S.plan.cols ? S.plan.cols.map(t => [val(t), "Spalte «" + t + "»", !looksLikeKuerzel(t) && val(t) !== cur]) : [["Z", "Spalte «Z»"], ["ING", "Spalte «ING»"]]);
  if (cur && !o.some(x => x[0] === cur)) o.push([cur, "Spalte «" + cur.replace(/^col:/, "") + "» (fehlt im Modellplan)"]);
  return o;
}
/* ---- Prüfprozesse: Auswahl oben im Kapitel, je Prozess Name, Regel (welche Dokumente) und Zähler; darunter Stufen und «Wer prüft» des gewählten Prozesses ---- */
const procItems = () => S.plan ? S.plan.items : [];
const procDocs = p => procItems().filter(it => PROC.procOf(S.cfg, it).key === (p ? p.key : ""));
function regelOpts(cur) {
  const cols = S.plan && S.plan.cols ? S.plan.cols : [], o = Object.entries(PROC.REGEL_SPALTEN).concat(cols.map(c => [c, "Spalte «" + c + "»"]));
  if (cur && !o.some(x => x[0] === cur)) o.push([cur, "Spalte «" + cur + "» (fehlt im Modellplan)"]);
  return o.map(x => '<option value="' + esc(x[0]) + '"' + (x[0] === cur ? " selected" : "") + '>' + esc(x[1]) + '</option>').join("");
}
/* Zähler «trifft auf … Dokumente zu» (auch während der Eingabe) und auf Klick die Liste */
function procCnt() {
  const el = $("prCnt"), p = procCur(); if (!el || !p) return;
  if (!S.plan) { el.innerHTML = '<span class="mut">Zuerst einen Modellplan wählen.</span>'; return; }
  const l = PROC.regelOf(p), ok = l.length && l.every(c => String(c.wert ?? "").trim());
  if (!ok) { el.innerHTML = '<span class="pill p-wait">Regel unvollständig – gilt für kein Dokument</span>'; return; }
  const mine = procDocs(p), hits = procItems().filter(it => PROC.regelTrifft(p, it)), weg = hits.length - mine.length;
  el.innerHTML = '<button type="button" class="lk" data-prlist aria-expanded="' + !!S.prList + '">trifft auf ' + PLUR(mine.length + " Dokument(e)") + ' zu</button>' +
    (weg > 0 ? ' <span class="mut small">· ' + (weg === 1 ? "1 weiteres erfüllt die Regel, gehört aber zu einem Prozess weiter vorne oder hat hier keine Stufe für seine Dokumentart" : weg + " weitere erfüllen die Regel, gehören aber zu einem Prozess weiter vorne oder haben hier keine Stufe für ihre Dokumentart") + '</span>' : '') +
    (S.prList ? '<ul class="small prlst" style="margin:4px 0 0;max-height:220px;overflow:auto">' + (mine.slice(0, 300).map(it => '<li>' + esc(it.datei) + ' <span class="mut">· ' + esc(l.map(c => PROC.regelWert(it, c.spalte)).join(" · ")) + '</span></li>').join("") || '<li class="mut">keine</li>') + (mine.length > 300 ? '<li class="mut">… und ' + (mine.length - 300) + ' weitere</li>' : '') + '</ul>' : '');
}
function renderProcBox() {
  const box = $("procBox"); if (!box) return;
  const dis = S.can.einstellungen ? "" : " disabled", pz = PROC.prozesse(S.cfg); if (!procCur()) S.procSel = "";
  const cur = procCur(), STD = PROC.STD_PROZESS;
  let h = '<div class="btns prozl" style="align-items:center"><b>Prüfprozess:</b> <span class="seg" role="tablist" aria-label="Prüfprozesse">' + [null].concat(pz).map(p => { const on = (p ? p.key : "") === S.procSel;
    return '<button type="button" role="tab" data-prsel="' + esc(p ? p.key : "") + '" aria-selected="' + on + '"' + (on ? ' class="on"' : '') + '>' + esc(p ? p.name || "Prozess" : STD) + (S.plan && pz.length ? ' <span class="small">(' + procDocs(p).length + ')</span>' : '') + '</button>'; }).join("") + '</span>' +
    '<button type="button" class="sm" data-pradd' + dis + ' title="Eigener Prüfprozess mit eigenen Stufen für bestimmte Dokumente, z. B. Bewehrungsmodelle">+ Prozess</button></div>';
  if (!cur) h += '<p class="small mut" style="margin:4px 0 0">' + (pz.length ? '«' + STD + '» gilt für alle Dokumente, die zu keinem anderen Prozess gehören.' : 'Alle Dokumente durchlaufen dieselben Stufen. Mit «+ Prozess» erhalten bestimmte Dokumente (z. B. Bewehrungsmodelle) eigene Stufen und Prüfende.') + '</p>';
  else {
    if (!Array.isArray(cur.regel)) cur.regel = cur.regel ? [cur.regel] : [];
    if (!cur.regel.length) cur.regel.push({ spalte: "@datei", op: "enthält", wert: "" });
    const i = pz.indexOf(cur);
    h += '<div class="prozed" style="margin-top:6px"><p><label>Name <input class="txt" data-prname value="' + esc(cur.name || "") + '"' + dis + '></label> ' +
      '<button type="button" class="sm" data-prmv="-1"' + (i === 0 ? " disabled" : dis) + ' title="Weiter vorne prüfen: Trifft die Regel mehrerer Prozesse zu, gilt der vordere">◀ nach vorne</button><button type="button" class="sm" data-prmv="1"' + (i === pz.length - 1 ? " disabled" : dis) + ' title="Weiter hinten prüfen">nach hinten ▶</button> ' +
      '<button type="button" class="sm" data-prdel' + dis + '>Prozess entfernen …</button></p>' +
      cur.regel.map((c, k) => '<div class="prreg" style="margin:3px 0">' + (k ? '<span class="small" style="display:inline-block;min-width:150px">und</span>' : '<span class="small" style="display:inline-block;min-width:150px">Gilt für Dokumente, bei denen</span>') +
        ' <select data-prc="spalte" data-pri="' + k + '" aria-label="Spalte"' + dis + '>' + regelOpts(c.spalte) + '</select> <select data-prc="op" data-pri="' + k + '" aria-label="Vergleich"' + dis + '>' + PROC.REGEL_OPS.map(o => '<option' + ((c.op || "enthält") === o ? " selected" : "") + '>' + esc(o) + '</option>').join("") + '</select>' +
        ' <input class="txt" data-prc="wert" data-pri="' + k + '" value="' + esc(c.wert || "") + '" placeholder="z. B. Bewehrung" aria-label="Wert"' + dis + '>' + (cur.regel.length > 1 ? ' <button type="button" class="sm" data-prcdel="' + k + '" aria-label="Bedingung entfernen"' + dis + '>✕</button>' : '') + '</div>').join("") +
      '<div class="btns" style="margin:3px 0"><button type="button" class="sm" data-prcadd' + dis + '>+ Bedingung (und)</button></div><div id="prCnt" class="small"></div>' +
      '<details class="more"><summary>ⓘ Erklärung einblenden</summary><p class="mut small">Gross- und Kleinschreibung spielt keine Rolle. Die Prozesse werden der Reihe nach geprüft; es gilt der erste, dessen Regel zutrifft. Alle übrigen Dokumente laufen im Prozess «' + esc(STD) + '». ' +
      'Eine Änderung gilt ab sofort: Laufende Prüfungen von Dokumenten, die dadurch in einen anderen Prozess kommen, beginnen im neuen Prozess bei der ersten Stufe; ihre bisherigen Prüfungen zählen dort nicht. Hat der Prozess für eine Dokumentart keine Stufe, laufen Dokumente dieser Art im Prozess «' + esc(STD) + '».</p></details></div>';
  }
  box.innerHTML = h; procCnt();
  const hd = $("stufenPz"); if (hd) hd.textContent = pz.length ? "Prozess «" + (cur ? cur.name || "Prozess" : STD) + "»" : "";
}
$("procBox").addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return; const cur = procCur();
  if (t.dataset.prsel !== undefined) { S.procSel = t.dataset.prsel; S.prList = false; renderProcSettings(); return; }
  if (t.dataset.prlist !== undefined) { S.prList = !S.prList; procCnt(); return; }
  if (t.dataset.pradd !== undefined) {
    const pz = S.cfg.prozesse = Array.isArray(S.cfg.prozesse) ? S.cfg.prozesse : []; let n = 1; while (pz.some(p => p.key === "p" + n) || PROC.allStages(S.cfg).some(s => s.key.startsWith("p" + n + "s"))) n++;
    const key = "p" + n, col = ((S.plan && S.plan.cols) || []).find(c => /^fachmodell/i.test(c)) || "@datei";
    /* Neuer Prozess: Kopie der Stufen von «Standard» mit eigenen Schlüsseln, samt den Prüfenden je Objekt */
    const stufen = S.cfg.stufen.map((st, i) => Object.assign(JSON.parse(JSON.stringify(st)), { key: key + "s" + (i + 1) }));
    for (const l of Object.values(S.cfg.zuwArt || {})) for (const m of Object.values(l.map || {})) S.cfg.stufen.forEach((st, i) => { if (m[st.key]) m[stufen[i].key] = m[st.key].slice(); });
    pz.push({ key, name: "Neuer Prozess", regel: [{ spalte: col, op: "enthält", wert: "" }], stufen }); S.procSel = key; S.prList = false; renderProcSettings();
    const inp = document.querySelector("#procBox input[data-prc=wert]"); if (inp) inp.focus(); return;
  }
  if (!cur) return;
  if (t.dataset.prcadd !== undefined) { cur.regel.push({ spalte: "@datei", op: "enthält", wert: "" }); renderProcBox(); }
  if (t.dataset.prcdel !== undefined) { cur.regel.splice(+t.dataset.prcdel, 1); renderProcBox(); }
  if (t.dataset.prmv) { const l = S.cfg.prozesse, i = l.indexOf(cur), j = i + +t.dataset.prmv; if (j >= 0 && j < l.length) { [l[i], l[j]] = [l[j], l[i]]; renderProcBox(); } }
  if (t.dataset.prdel !== undefined) {
    if (!await confirmDlg("Prozess «" + (cur.name || "Prozess") + "» entfernen?", "Seine Stufen und Prüfenden gehen verloren. Die " + PLUR(procDocs(cur).length + " Dokument(e)") + " dieses Prozesses laufen danach im Prozess «" + esc(PROC.STD_PROZESS) + "»; Prüfungen in den Stufen dieses Prozesses zählen dort nicht.", "Entfernen")) return;
    const keys = new Set(cur.stufen.map(s => s.key));
    for (const l of Object.values(S.cfg.zuwArt || {})) for (const m of Object.values(l.map || {})) for (const k of keys) delete m[k];
    S.cfg.prozesse.splice(S.cfg.prozesse.indexOf(cur), 1); if (!S.cfg.prozesse.length) delete S.cfg.prozesse; S.procSel = ""; renderProcSettings();
  }
  setTimeout(() => { if (typeof updDirty === "function") updDirty(); }, 0);
});
$("procBox").addEventListener("input", e => {
  const t = e.target, cur = procCur(); if (!cur) return;
  if (t.dataset.prname !== undefined) { cur.name = t.value; const b = document.querySelector('#procBox [data-prsel="' + CSS.escape(cur.key) + '"]'); if (b && b.firstChild) b.firstChild.textContent = t.value || "Prozess"; }
  if (t.dataset.prc === "wert") { cur.regel[+t.dataset.pri].wert = t.value; procCnt(); }
});
$("procBox").addEventListener("change", e => {
  const t = e.target, cur = procCur(); if (!cur) return;
  if (t.dataset.prname !== undefined) { cur.name = t.value.trim(); renderProcSettings(); }
  if (t.dataset.prc === "spalte" || t.dataset.prc === "op") { cur.regel[+t.dataset.pri][t.dataset.prc] = t.value; procCnt(); }
});
function renderProcSettings() {
  if (!renderProcSettings.busy) { renderProcSettings.busy = true; try { renderTestSettings(); } finally { renderProcSettings.busy = false; } }
  $("bKList").disabled = !S.can.einstellungen || !S.plan; $("bKList").onclick = () => $("kListFile").click();
  $("bKUndo").hidden = !S.kUndo; $("bKUndo").onclick = () => { const u = JSON.parse(S.kUndo); S.cfg.kuerzel = u.k; S.cfg.kuerzelName = u.n; S.kUndo = null; renderProcSettings(); $("kListMsg").textContent = "Das Auslesen wurde rückgängig gemacht; die Zuordnung ist wieder wie vorher."; };
  $("bKClear").hidden = !Object.keys(S.cfg.kuerzelName || {}).length || !S.can.einstellungen; $("bKClear").onclick = () => { S.kUndo = JSON.stringify({ k: S.cfg.kuerzel || {}, n: S.cfg.kuerzelName || {} }); S.cfg.kuerzelName = {}; renderProcSettings(); $("kListMsg").textContent = "Die Namen aus der Liste wurden entfernt. Bitte unten «Speichern» klicken."; };
  $("bKListPrj").disabled = !S.can.einstellungen || !S.plan; $("bKListPrj").onclick = () => kuerzelAusProjekt();
  $("kListFile").onchange = () => { const f = $("kListFile").files[0]; $("kListFile").value = ""; if (f) applyKuerzelPdf(f); };
  if (!S.cfg.stufen || !S.cfg.stufen.length) S.cfg.stufen = JSON.parse(JSON.stringify(PROC.DEFAULT_STAGES));
  S.cfg.kuerzel = S.cfg.kuerzel || {}; S.cfg.modell = S.cfg.modell || {};
  const dis = S.can.einstellungen ? "" : " disabled";
  PROC.norm(S.cfg, S.plan && S.plan.cols);
  renderProcBox();
  $("tStages").innerHTML = '<tr><th>Nr.</th><th>Bezeichnung</th><th>Frist (Tage)</th><th title="Alle eingetragenen Personen müssen melden, oder die erste Meldung genügt">Wer muss prüfen?</th><th>Gilt für</th><th></th></tr>' + curSt().map((st, i) =>
    '<tr><td class="nw">' + (i + 1) + ' <button class="sm" data-mv="-1" data-i="' + i + '" title="Stufe nach oben verschieben" aria-label="Stufe ' + (i + 1) + ' nach oben"' + (i === 0 ? " disabled" : dis) + '>▲</button><button class="sm" data-mv="1" data-i="' + i + '" title="Stufe nach unten verschieben" aria-label="Stufe ' + (i + 1) + ' nach unten"' + (i === curSt().length - 1 ? " disabled" : dis) + '>▼</button></td><td><input class="txt" data-i="' + i + '" data-f="name" value="' + esc(st.name) + '"' + dis + '></td>' +
    '<td><input class="txt" style="width:70px" type="number" min="1" data-i="' + i + '" data-f="frist" value="' + esc(st.frist || 7) + '"' + dis + '></td>' +
    '<td><select data-i="' + i + '" data-f="modus" aria-label="Wer muss in Stufe ' + (i + 1) + ' prüfen?"' + dis + '>' + Object.entries(PROC.MODI).map(([k, t]) => '<option value="' + k + '"' + ((st.modus || "") === k ? " selected" : "") + '>' + esc(t) + '</option>').join("") + '</select></td><td class="mut small">' + esc(PROC.artenOf(st).join(", ")) + '</td><td>' +
    (curSt().length > 1 ? '<button class="sm" data-del="' + i + '"' + dis + '>entfernen</button>' : "") + '</td></tr>').join("");
  renderArtBox();
  const ks = allKuerzel();
  { const use = kuerzelUse(), open = ks.filter(k => !S.cfg.kuerzel[k]); if (S.kAll === undefined) S.kAll = !open.length; if (!open.length) S.kAll = true;
    $("kFilt").innerHTML = ks.length ? '<button type="button" data-kall="0"' + (S.kAll ? "" : ' class="on"') + (open.length ? "" : " disabled") + '>Nur offene (' + open.length + ')</button><button type="button" data-kall="1"' + (S.kAll ? ' class="on"' : "") + '>Alle (' + ks.length + ')</button>' : "";
    $("tKuerzel").innerHTML = '<tr><th>Kürzel</th><th>kommt vor in</th><th>Projektmitglied</th></tr>' + ((S.kAll ? ks : open).map(k => '<tr><td><b>' + esc(k) + '</b>' + (S.cfg.kuerzelName && S.cfg.kuerzelName[k] ? ' <span class="mut small">· laut Liste: ' + esc(S.cfg.kuerzelName[k]) + '</span>' : '') + '</td><td class="mut small nw">' + (use[k] || 0) + (use[k] === 1 ? " Dokument" : " Dokumenten") + '</td><td><select data-k="' + esc(k) + '"' + dis + '><option value="">– bitte wählen –</option>' +
      S.members.map(m => '<option value="' + esc(m.id) + '"' + (S.cfg.kuerzel[k] === m.id ? " selected" : "") + '>' + esc(nameOf(m.id)) + '</option>').join("") + '</select></td></tr>').join("") || '<tr><td colspan="3" class="mut">' + (!S.plan ? "Zuerst unter «Dateien» einen Modellplan wählen." : !kuerzelCols().length ? "Im Moment nimmt keine Stufe ihre Prüfenden aus einer Spalte des Modellplans – darum gibt es keine Kürzel zuzuordnen. Unter «Prüfstufen &amp; Prüfende» bei einer Stufe eine Spalte wählen (z. B. «Z» oder «ING»), dann erscheinen die Kürzel hier." : "Die gewählten Spalten (" + esc(kuerzelCols().join(", ")) + ") enthalten im Modellplan keine Kürzel.") + '</td></tr>'); }
  /* Prüfende je frei gewählter Spalte: beliebig viele unabhängige Listen mit beliebig vielen Ebenen */
  const cols = S.plan && S.plan.cols ? S.plan.cols : [];
  S.cfg.zuw = PROC.zuwLists(S.cfg); $("zuwSc").style.display = S.cfg.zuw.length ? "" : "none"; // ältere Zusatzlisten: nur zeigen, wenn es sie gibt
  const val = (it, c) => (it.raw || {})[c] || "";
  $("zuwBox").innerHTML = S.cfg.zuw.map((l, li) => {
    const sel = (cur, d) => '<select data-zl="' + li + '" data-zd="' + d + '" aria-label="Ebene ' + (d + 1) + '"' + dis + '><option value="">' + (d ? "– Ebene entfernen –" : "– Spalte wählen –") + '</option>' + cols.map(t => '<option value="' + esc(t) + '"' + (t === cur ? " selected" : "") + '>' + esc(t) + '</option>').join("") + '</select>';
    let h = '<h2>Prüfende je ' + (l.cols.length ? l.cols.map(sel).join(", ") : sel("", 0)) + ' <button class="sm" data-zadd="' + li + '"' + (dis || !l.cols.length || l.cols.length >= cols.length ? " disabled" : "") + '>+ Ebene</button> <button class="sm" data-zdel="' + li + '"' + dis + '>Liste entfernen</button></h2>';
    const rows = [], walk = (items, d, id) => { if (d >= l.cols.length) return; for (const v of [...new Set(items.map(i => val(i, l.cols[d])).filter(Boolean))]) { const nid = id ? id + "|" + v : v; rows.push([d, v, nid]); walk(items.filter(i => val(i, l.cols[d]) === v), d + 1, nid); } };
    if (S.plan) walk(S.plan.items, 0, "");
    h += '<div class="tblwrap" style="max-height:420px;min-height:0"><table><tr><th>' + esc(l.cols.join(" / ") || "Spalte") + '</th>' + curSt().map(st => '<th>' + esc(st.name) + '</th>').join("") + '</tr>' +
      (rows.map(([d, v, id]) => '<tr' + (d === 0 && l.cols.length > 1 ? ' class="grp"' : '') + '><td style="padding-left:' + (8 + d * 18) + 'px">' + esc(v) + (d < l.cols.length - 1 ? ' <span class="mut small">· alle</span>' : '') + '</td>' +
        curSt().map(st => '<td>' + esc(personNames((l.map[id] || {})[st.key])) + ' <button class="sm" data-zpick="' + li + '" data-id="' + esc(id) + '" data-s="' + esc(st.key) + '"' + dis + '>ändern</button></td>').join("") + '</tr>').join("") ||
        '<tr><td class="mut">' + (S.plan ? "Oben eine Spalte des Modellplans wählen." : "Zuerst einen Modellplan wählen.") + '</td></tr>') + '</table></div>';
    return h;
  }).join("") + '<div class="btns"><button id="zuwNew"' + (dis || !cols.length ? " disabled" : "") + '>Weitere Liste hinzufügen</button></div>';
  $("bSave").disabled = !S.can.einstellungen; $("bAddStage").disabled = !S.can.einstellungen; ["sFile", "sSheet", "sDue", "sPlanUp"].forEach(id => $(id).disabled = !S.can.einstellungen);
  if (!S.can.einstellungen) $("saveMsg").textContent = "Du hast keine Berechtigung, die Einstellungen zu ändern.";
  renderRights();
  /* Kollisionsprüfung › Pflicht-Stufe zeigt sofort die aktuellen Stufen (nach Entfernen, Umbenennen, Verschieben, Hinzufügen) */
  if (typeof CLASHSET !== "undefined" && CLASHSET.H) CLASHSET.render();
}
$("tab-set").addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.f === "modus") { const st = curSt()[+t.dataset.i]; if (t.value) st.modus = t.value; else delete st.modus; }
  else if (t.dataset.f) { const st = curSt()[+t.dataset.i]; st[t.dataset.f] = t.dataset.f === "frist" ? Math.max(1, +t.value || 7) : t.value; if (t.dataset.f !== "frist") renderProcSettings(); }
  if (t.dataset.k !== undefined) { if (t.value) S.cfg.kuerzel[t.dataset.k] = t.value; else delete S.cfg.kuerzel[t.dataset.k]; }
  if (t.dataset.art) { // Haken «Stufe gilt für diese Dokumentart»
    const st = curSt()[+t.dataset.i], set = new Set(PROC.artenOf(st)), before = st.arten;
    t.checked ? set.add(t.dataset.art) : set.delete(t.dataset.art);
    st.arten = set.size === PLAN.ARTEN.length ? [] : PLAN.ARTEN.filter(a => set.has(a));
    if (t.checked && !(st.artP || {})[t.dataset.art]) { st.artP = st.artP || {}; const von = Object.values(st.artP)[0]; st.artP[t.dataset.art] = von ? JSON.parse(JSON.stringify(von)) : { rolle: "", personen: [] }; }
    if (!set.size || artLeer().length) { st.arten = before; toast(!set.size ? "Eine Stufe muss für mindestens eine Dokumentart gelten – sonst die Stufe entfernen." : "Jede Dokumentart braucht mindestens eine Stufe."); }
    renderProcSettings();
  }
});
$("tab-set").addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.del !== undefined) { const [weg] = curSt().splice(+t.dataset.del, 1); if (artLeer().length) { curSt().splice(+t.dataset.del, 0, weg); toast("Nicht entfernt: «" + artLeer().join(", ") + "» hätte sonst keine Stufe mehr. Zuerst eine andere Stufe dafür ankreuzen."); } renderProcSettings(); }
  if (t.dataset.mv) { const i = +t.dataset.i, j = i + +t.dataset.mv, l = curSt(); if (j >= 0 && j < l.length) { [l[i], l[j]] = [l[j], l[i]]; renderProcSettings(); const b = document.querySelector('#tStages button[data-mv="' + t.dataset.mv + '"][data-i="' + j + '"]'); if (b && !b.disabled) b.focus(); } }
});
$("bAddStage").onclick = () => {
  /* Schlüssel über alle Prüfprozesse eindeutig (Ereignisse im Protokoll nennen nur den Schlüssel) */
  curSt().push({ key: PROC.neuerStufenKey(S.cfg, procCur() ? procCur().key + "s" : "s"), name: "Neue Stufe", rolle: "", personen: [], frist: 7, artP: {} }); renderProcSettings();
};
/* Ablage beim Hochladen von Prüfdateien: Unterordner «IDS» bzw. «Farbansichten» im gewählten Ordner (Einstellungen › Ordner) oder im Datenordner «…/Prüfdateien» */
async function pruefOrdner(sub) {
  const o = TC.ordnerCfg(S.cfg).pruefAb;
  if (!o) return { folder: await uploadFolder(["Prüfdateien", sub]), path: TC.DATA_PATH + "/Prüfdateien/" + sub + "/" };
  const f = await TC.ordnerIn(o.id, sub, true), path = TC.ordPfad(o) + sub + "/"; TC.folders = TC.folders || []; if (!TC.folders.some(x => x.id === f.id)) TC.folders.push({ id: f.id, path });
  return { folder: f.id, path };
}
/* Unterordner in der Ablage der Extension suchen oder anlegen; liefert die Ordner-ID */
async function uploadFolder(names) {
  let cur = (await TC.getDataFolder(true)).id;
  for (const name of names) cur = (await TC.ordnerIn(cur, name, true)).id; /* gibt es ihn inzwischen (409 «gibt es schon»), wird der vorhandene genommen */
  return cur;
}
/* Prüfdatei im Tabellen-Editor öffnen; file = null legt eine neue an */
async function openCheckFile(kind, file) {
  const key = kind === "ids" ? "idsFileIds" : "svFileIds", sub = kind === "ids" ? "IDS" : "Farbansichten";
  try {
    let orig = file;
    const text = file ? new TextDecoder("utf-8").decode(await TC.downloadBytes(file.id)) : (kind === "ids" ? EDIT.NEW_IDS : EDIT.NEW_SV);
    EDIT.open({ kind, name: file ? file.name : (kind === "ids" ? "Neue_Pruefvorgabe.ids" : "Neue_Farbansichten.bcsv"), text, canSave: S.can.einstellungen, user: nameOf(PROC.realId || myId()),
      save: async (name, out) => {
        const same = orig && orig.name.toLowerCase() === name.toLowerCase();
        const neu = orig ? null : await pruefOrdner(sub), folder = orig ? orig.parentId : neu.folder, path = orig ? orig.path : neu.path;
        const r = await TC.uploadText(folder, name, out);
        if (same) return "Gespeichert als neue Version von «" + name + "».";
        const it = (await TC.items(folder) || []).find(x => x.name === name), fid = (it && it.id) || (r && (r.fileId || r.id));
        if (!fid) throw new Error("Die Datei wurde abgelegt, aber Trimble Connect hat keine Datei-Kennung geliefert. Bitte «Aktualisieren» und die Datei über «wählen…» zuweisen.");
        let nf = S.files.find(f => f.id === fid);
        if (!nf) { nf = { id: fid, versionId: it && it.versionId, name, path, parentId: folder, modifiedOn: new Date().toISOString() }; S.files.push(nf); }
        if (!S.cfg[key].includes(fid)) S.cfg[key].push(fid);
        orig = nf; await saveSettings(); renderSettings();
        return "Gespeichert als «" + path + name + "» und als Vorgabe eingetragen.";
      } });
  } catch (e) { fail(e); }
}
/* Einrichtungsmodus: Zustand, Start und Einrichtende kommen zu den übrigen Einstellungen dazu */
const cfgVoll = () => Object.assign(cfgForSave(), { zustand: PROC.zustandOf(S.cfg), gestartet: S.cfg.gestartet || null, einrichtende: (S.cfg.einrichtende || []).slice(), startListe: S.cfg.startListe || {} });
const cfgSnap = () => { const c = cfgVoll(); delete c.geaendertAm; delete c.geaendertVon; return JSON.stringify(c); };
async function saveCfg() { await TC.writeJson("config.json", cfgVoll()); S.cfgSaved = cfgSnap(); updDirty(); }
function updDirty() {
  const snap = S.can.einstellungen && S.cfgSaved !== undefined && S.plan ? cfgSnap() : null, d = !!(snap && snap !== S.cfgSaved); S.dirty = d; $("saveBar").hidden = !d; if (!d) $("saveMsg").textContent = "";
  /* Leiste bleibt sichtbar (E4): ungespeichert mit Zahl der geänderten Bereiche, sonst «alles gespeichert» */
  $("saveOk").hidden = d || !S.can.einstellungen || !S.plan;
  if (d) { let n = 0; try { const a = JSON.parse(snap), b = JSON.parse(S.cfgSaved); for (const k of new Set(Object.keys(a).concat(Object.keys(b)))) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) n++; } catch (e) { n = 1; }
    $("saveTxt").textContent = "● " + (n === 1 ? "1 Änderung" : Math.max(n, 1) + " Änderungen") + " nicht gespeichert"; }
}
/* Weitere Prüfprozesse (nur wenn es welche gibt: ohne bleibt config.json wie bisher) */
const prozForSave = () => { const l = PROC.prozesse(S.cfg); return l.length ? { prozesse: l.map(p => ({ key: p.key, name: String(p.name || "").trim() || "Prozess", regel: PROC.regelOf(p).map(c => ({ spalte: c.spalte, op: PROC.REGEL_OPS.includes(c.op) ? c.op : "enthält", wert: String(c.wert ?? "").trim() })), stufen: p.stufen })) } : {}; };
function cfgForSave() {
  const f = S.files.find(x => x.id === S.cfg.planFileId);
  return { version: 2, planFileId: S.cfg.planFileId, planName: f ? f.name : "", sheet: S.cfg.sheet, sheets: S.cfg.sheets || [], dueCol: S.cfg.dueCol, dueCols: dueCols().filter(Boolean), logo: S.cfg.logo || "", viewer: S.cfg.viewer && Object.keys(S.cfg.viewer).length ? S.cfg.viewer : null, verStil: S.cfg.verStil === "abgabe" || S.cfg.verStil === "buchstabe" ? "abgabe" : "zahl", ansichten: S.cfg.ansichten && Object.keys(S.cfg.ansichten).length ? S.cfg.ansichten : null, ovrGruende: S.cfg.ovrGruende || [], links: S.cfg.links || null, idsFileIds: S.cfg.idsFileIds || [], svFileIds: S.cfg.svFileIds || [], rechte: S.cfg.rechte || {}, ziele: PROC.ziele(S.cfg).map(z => ({ key: z.key, name: String(z.name || "").trim() || "Empfänger", zielOrdnerId: z.zielOrdnerId || "", quellOrdnerId: z.quellOrdnerId || "", zielMap: z.zielMap || {} })), tags: !!S.cfg.tags, notifyFirst: S.cfg.notifyFirst || "", einfuehrung: S.cfg.einfuehrung || null, stufen: S.cfg.stufen, ...prozForSave(), zuw: S.cfg.zuw || [], zuwArt: S.cfg.zuwArt, test: S.cfg.test || { an: false, personen: [], n: 0 }, kuerzel: S.cfg.kuerzel, kuerzelName: S.cfg.kuerzelName || {}, colTitles: S.cfg.colTitles || {}, colZ: S.cfg.colZ || "", colIng: S.cfg.colIng || "", abgaben: (S.cfg.abgaben || []).map(a => Object.assign({ key: a.key, name: String(a.name || "").trim() || "Abgabe", col: a.col || "", stufen: a.stufen || [], zielOrdnerId: a.zielOrdnerId || "" }, a.empfaenger ? { empfaenger: a.empfaenger } : {})), empfaenger: (S.cfg.empfaenger || []).map(e => ({ key: e.key, name: String(e.name || "").trim() || "Empfänger", kuerzel: String(e.kuerzel || "").trim(), gruppen: e.gruppen || [], personen: e.personen || [], seit: e.seit || "" })), bcfIntern: { gruppen: ((S.cfg.bcfIntern || {}).gruppen || []).slice(), personen: ((S.cfg.bcfIntern || {}).personen || []).slice() }, objekt: S.cfg.objekt, modell: S.cfg.modell, clash: CLASHSET.forSave(S.cfg), ...ordForSave(), geaendertVon: TC.user && TC.user.email, geaendertAm: new Date().toISOString() };
}

async function loadWorkbook() {
  S.wb = null; S.plan = null;
  const f = S.files.find(x => x.id === S.cfg.planFileId); if (!f) return;
  S.wb = XLSX.read(await TC.downloadBytes(f.id), { type: "array", cellDates: true });
  const sheets = planSheets(S.wb);
  if (!sheets.length) throw new Error("In «" + f.name + "» wurde kein Blatt mit einer Spalte «Dateiname …» gefunden.");
  if (!sheets.includes(S.cfg.sheet)) S.cfg.sheet = sheets[0];
  S.plan = PLAN.load(S.wb, S.cfg);
  if (!S.plan.dateCols.some(d => d.title === S.cfg.dueCol)) S.cfg.dueCol = defaultDue(S.plan);
  PROC.norm(S.cfg, S.plan.cols);
}
/* Termine, die im Modellplan nicht als Datum lesbar sind: oben melden (Blatt, Spalte, Beispiele) – sonst gälte das Dokument still als «ohne Termin» */
function planUnlesbar() {
  const u = S.plan && S.plan.unlesbar; if (!u || !u.n) return;
  const bl = new Map(); for (const x of u.beispiele) { const l = bl.get(x.blatt) || bl.set(x.blatt, []).get(x.blatt); if (!l.includes(x.spalte)) l.push(x.spalte); }
  const orte = [...bl].map(([b, l]) => "Blatt «" + b + "», " + (l.length === 1 ? "Spalte " : "Spalten ") + l.map(x => "«" + x + "»").join(", "));
  meldung(u.n + (u.n === 1 ? " Termin" : " Termine") + " im Modellplan nicht als Datum lesbar (" + orte.join("; ") + "), z. B. " + u.beispiele.slice(0, 3).map(b => "«" + b.wert + "» bei " + b.datei).join(", ") +
    ". Diese Dokumente gelten für diese Abgabe als ohne Termin. Bitte im Modellplan als Datum eintragen (z. B. 18.12.2026).", "warn");
}
$("sPlanUp").onclick = () => $("sPlanFile").click();
$("sPlanFile").onchange = async () => {
  const f = $("sPlanFile").files[0]; $("sPlanFile").value = ""; if (!f) return; const m = $("sPlanMsg");
  try {
    $("sPlanUp").disabled = true; m.textContent = "Lade «" + f.name + "» hoch…";
    const up = await TC.uploadText(await uploadFolder(["Modellplan"]), f.name, f), id = up && (up.fileId || (up.file && up.file.id));
    S.files = await TC.listAllFiles(null, S.cfg); const hit = S.files.find(x => x.id === id) || S.files.find(x => x.name === f.name && (x.path || "").startsWith(TC.DATA_PATH + "/Modellplan"));
    if (!hit) throw new Error("Die Datei wurde hochgeladen, aber im Projekt nicht gefunden.");
    if (S.cfg.planFileId !== hit.id) { S.cfg.planFileId = hit.id; S.cfg.sheet = ""; S.cfg.sheets = []; S.cfg.dueCol = ""; }
    await loadWorkbook(); renderSettings(); m.textContent = "«" + f.name + "» liegt jetzt in «" + TC.DATA_PATH + "/Modellplan» und ist als Modellplan gewählt – bitte noch «Speichern» klicken.";
  } catch (e) { m.textContent = "Hochladen fehlgeschlagen: " + ((e && e.message) || e); }
  $("sPlanUp").disabled = !S.can.einstellungen;
};
$("sFile").onchange = async () => { try { S.cfg.planFileId = $("sFile").value; S.cfg.sheet = ""; S.cfg.sheets = []; S.cfg.dueCol = ""; await loadWorkbook(); renderSettings(); } catch (e) { fail(e); } };
$("sSheet").onchange = () => { try { S.cfg.sheet = $("sSheet").value; S.cfg.sheets = (S.cfg.sheets || []).filter(n => n !== S.cfg.sheet); S.plan = PLAN.load(S.wb, S.cfg); S.cfg.dueCol = defaultDue(S.plan); renderSettings(); } catch (e) { fail(e); } };
$("fDue").onchange = () => { S.cfg.dueCol = $("fDue").value; match(); for (const r of S.rows) { revInfo(r); } renderFilters(); renderPlan(); renderLists(); };
async function saveSettings() {
  const msg = $("saveMsg");
  if (!S.cfg.planFileId || !S.plan) { msg.textContent = "Bitte zuerst einen Modellplan wählen."; S.setCh = "files"; renderSetNav(); return; }
  const leer = (S.cfg.abgaben || []).filter(a => !a.col || !String(a.name || "").trim());
  if (leer.length) { S.abMark = true; renderAbgSet();
    if (!await confirmDlg("Abgabe unvollständig", "<p>" + (leer.length === 1 ? "Bei einer Abgabe fehlt" : "Bei " + leer.length + " Abgaben fehlt") + " die Bezeichnung oder die Termin-Spalte (rot markiert). Solche Abgaben bleiben ohne Wirkung, bis beides gewählt ist.</p>", "Trotzdem speichern")) { S.setCh = "abgaben"; renderSetNav(); return; } }
  try {
    msg.textContent = "Speichere…";
    if (PROC.allStages(S.cfg).some(st => !String(st.name).trim())) { msg.textContent = "Jede Stufe braucht eine Bezeichnung."; S.setCh = "prozess"; renderSetNav(); return; }
    { const pf = PROC.prozesse(S.cfg).find(p => !p.stufen.length || !String(p.name || "").trim() || PROC.regelOf(p).some(c => !String(c.wert ?? "").trim()) || !PROC.regelOf(p).length);
      if (pf) { msg.textContent = "Prüfprozess «" + (String(pf.name || "").trim() || "ohne Name") + "»: " + (!pf.stufen.length ? "braucht mindestens eine Stufe." : !String(pf.name || "").trim() ? "braucht einen Namen." : "Bei jeder Bedingung der Regel einen Wert eintragen.") ; S.setCh = "prozess"; S.procSel = pf.key; renderSetNav(); return; } }
    if (artLeer().length) { msg.textContent = "Jede Dokumentart braucht mindestens eine Stufe (fehlt bei: " + artLeer().join(", ") + ")."; S.setCh = "prozess"; renderSetNav(); return; }
    const vorher = S.cfgSaved ? ordSig(JSON.parse(S.cfgSaved)) : "";
    await saveCfg();
    await PROC.loadRights(S.cfg);
    /* Andere Ordner gewählt (Einstellungen › Ordner, Zielordner): bei eingegrenztem Lesen neu einlesen und auf Lücken prüfen */
    if (ordSig(S.cfg) !== vorher && (TC.eingegrenzt(S.cfg) || TC.scope)) { const ch = S.setCh; await refresh(); S.setCh = ch; showTab("set"); renderSetNav(); toast("Einstellungen gespeichert. Die Dateien wurden aus den gewählten Ordnern neu gelesen."); lueckenPruefen(true).catch(e => console.warn("Ordner prüfen", e)); return true; }
    show(); showTab("set"); bcfNeu(); toast("Einstellungen gespeichert."); return true;
  } catch (e) { msg.textContent = ""; fail(e); }
}
/* ---- Einstellungen als geführte Einrichtung: links die Kapitel, rechts das gewählte ---- */
const SETCH = [
  ["start", () => PROC.einrichtung ? "Start" : "Zustand", () => { if (!PROC.einrichtung) return [true, "Extension läuft" + (S.cfg.gestartet && S.cfg.gestartet.am ? " · gestartet am " + fmtDate(S.cfg.gestartet.am) : "")]; const l = einrCheck().filter(x => !x.opt), n = l.filter(x => x.ok).length; return [n === l.length, n === l.length ? "bereit zum Start" : n + " von " + l.length + " erledigt"]; }],
  ["files", "Dateien", () => { const a = (S.cfg.svFileIds || []).length, b = (S.cfg.idsFileIds || []).length; return [!!(S.cfg.planFileId && S.cfg.sheet && S.cfg.dueCol), (S.plan ? PLUR(S.plan.items.length + " Einträge") + " im Modellplan" : "Modellplan wählen") + " · " + b + " IDS · " + PLUR(a + " Farbansicht-Datei(en)")]; }],
  ["prozess", "Prüfstufen & Prüfende", () => { const l = PROC.zuwLists(S.cfg); return [!!(S.cfg.stufen && S.cfg.stufen.length && S.cfg.stufen.every(x => String(x.name).trim())), PLUR((S.cfg.stufen || []).length + " Stufen") + " · Prüfende je Dokumentart" + (l.length ? " · " + PLUR(l.length + " Zusatzliste(n)") : "")]; }],
  ["abgaben", "Abgaben", () => { const l = S.cfg.abgaben || [], e = S.cfg.empfaenger || []; return [!l.some(a => !a.col || !String(a.name || "").trim()) && !e.some(empfUnvollst), (l.length ? l.map(a => a.name || "?").join(" · ") : "keine – alles läuft wie bisher") + (e.length ? " · " + PLUR(e.length + " Empfänger") : "")]; }],
  ["ordner", "Ordner", () => ordKapitel()],
  ["einf", "Einführung im laufenden Projekt", () => { const s = bestStand(); return [true, s.n ? s.n + (s.n === 1 ? " Dokument" : " Dokumente") + " als Bestand übernommen" : "nur nötig, wenn das Projekt schon läuft"]; }],
  ["kollision", "Kollisionsprüfung", () => CLASHSET.kapitel()],
  ["kuerzel", "Kürzel", () => { const k = allKuerzel(), n = k.filter(x => (S.cfg.kuerzel || {})[x]).length; return [!k.length || n === k.length, k.length ? (n === k.length ? "alle " + k.length + " zugeordnet" : (k.length - n) + " von " + k.length + " noch offen") : (kuerzelCols().length ? "keine Kürzel gefunden" : "nicht nötig – keine Spalte gewählt")]; }],
  ["rechte", "Berechtigungen", () => [true, "wer darf was"]],
  ["allg", "Allgemein", () => [true, (S.cfg.logo ? "eigenes Logo" : "Standard-Logo") + " · Kennungen im Explorer " + (S.cfg.tags ? "an" : "aus") + " · Versionen " + (S.cfg.verStil === "abgabe" || S.cfg.verStil === "buchstabe" ? "mit Name der Abgabe" : "als Zahlen")]],
  ["test", "Testmodus", () => [true, "Testmodus " + ((S.cfg.test || {}).an ? "an" : "aus")]]
];
/* Der Testmodus steht nur Super Admins zur Verfügung */
const setChapters = () => SETCH.filter(c => (c[0] !== "test" || (S.can && S.can.superadmin)) && (c[0] !== "einf" || einfZeigen()) && (!S.can || S.can.einstellungen || c[0] === "kollision"));
/* Kapitel in drei Gruppen; «Start» steht in der Einrichtung zuoberst, danach unter «Mehr» als «Zustand» */
const SETGR = [["1 · Projekt einrichten", ["files", "ordner", "abgaben", "prozess"]], ["2 · Personen", ["kuerzel", "rechte"]], ["3 · Mehr", ["kollision", "allg", "einf", "test", "start"]]];
/* Kapitel mit einer Prüfung auf Vollständigkeit (✓ in der Navigation) */
const SETCHK = new Set(["start", "files", "ordner", "abgaben", "prozess", "kuerzel"]);
const chName = c => typeof c[1] === "function" ? c[1]() : c[1];
/* «Einführung im laufenden Projekt»: in der Einrichtung, wenn schon Bestand übernommen ist, oder nach Klick auf den Link unter «Mehr» */
const einfZeigen = () => PROC.einrichtung || !!S.einfOffen || S.setCh === "einf" || (() => { try { return bestStand().n > 0; } catch (e) { return false; } })(); // nur mit dem Recht «Kollisionsregeln bearbeiten»: nur dieses Kapitel
/* ---- Karten der Einstellungen: auf- und zuklappbar; beim ersten Zeigen sind nur Karten mit offenen Punkten offen ---- */
S.cardOpen = {};
function setCards() { return [...document.querySelectorAll("#setBody .scard[data-k]")].filter(c => window.SET_ALL || (c.closest(".sc") || c).dataset.c === S.setCh); }
function applyCards() {
  if ($("tab-set").hidden) return;
  for (const c of setCards()) { const hd = c.querySelector(":scope > header"), k = c.dataset.k;
    if (!(k in S.cardOpen)) S.cardOpen[k] = !!hd.querySelector(".st.miss");
    c.classList.toggle("closed", !S.cardOpen[k]); hd.setAttribute("role", "button"); hd.tabIndex = 0; hd.setAttribute("aria-expanded", S.cardOpen[k]); }
}
function cardStatus() {
  const set = (id, cls, t) => { const e = $(id); if (e) { e.className = "st " + cls; e.textContent = t; } }, n = curSt() ? curSt().length : 0;
  set("stStufen", n ? "ok" : "miss", n ? "✓ " + n + (n === 1 ? " Stufe" : " Stufen") : "! keine Stufe");
  const ks = allKuerzel(), off = ks.filter(k => !(S.cfg.kuerzel || {})[k]).length;
  set("stKuerzel", !ks.length ? "mut2" : off ? "miss" : "ok", !ks.length ? (kuerzelCols().length ? "keine Kürzel gefunden" : "nicht nötig") : off ? "! " + off + " von " + ks.length + " noch offen" : "✓ alle " + ks.length + " zugeordnet");
  const kn = Object.keys(S.cfg.kuerzelName || {}).length; set("stKList", kn ? "ok" : "mut2", kn ? "✓ " + kn + " Namen eingelesen" : "nicht eingelesen");
  set("stLogo", "mut2", S.cfg.logo ? "eigenes Logo" : "Standard-Logo");
  set("stAns", "mut2", MODES.filter(m => modeOn(m[0])).map(m => m[1]).join(" · "));
  set("stStatus", "mut2", "Aufgaben automatisch · " + ($("sTags").checked ? "Kennungen an" : "Kennungen aus"));
  const tp = ((S.cfg.test || {}).personen || []).length, on = $("tsOn").checked; set("stTest", on && !tp ? "miss" : "mut2", on ? (tp ? "ein · " + PLUR(tp + " Testperson(en)") : "! ein, aber ohne Testperson") : "aus");
  set("stZuw", "mut2", PLUR((S.cfg.zuw || []).length + " Liste(n)"));
}
$("setBody").addEventListener("click", e => { const hd = e.target.closest(".scard > header"); if (!hd || e.target.closest("button,select,input,a")) return; const k = hd.parentElement.dataset.k; if (!k) return; S.cardOpen[k] = !S.cardOpen[k]; applyCards(); });
$("setBody").addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches(".scard > header")) { e.preventDefault(); e.target.click(); } });
$("cOpenAll").onclick = () => { for (const c of setCards()) S.cardOpen[c.dataset.k] = true; applyCards(); };
$("cCloseAll").onclick = () => { for (const c of setCards()) S.cardOpen[c.dataset.k] = false; applyCards(); };
/* Fehlende Aufgaben (ToDos) nachführen: wenige sofort, viele erst nach Rückfrage (die Personen werden von Trimble Connect benachrichtigt) */
async function fillTodos(manual) {
  if (PROC.einrichtung) { if (manual) toast("Aufgaben werden erst erstellt, wenn die Extension gestartet ist (Einstellungen › Start)."); return; }
  if (fillTodos.busy) return; fillTodos.busy = true;
  try {
    const list = await PROC.missingTodos(S.cfg, S.rows), n = list.reduce((a, x) => a + x.users.length, 0);
    if (!n) { if (manual) toast("Es fehlt keine Aufgabe – alle Prüfenden der laufenden Stufen haben ein ToDo."); return; }
    if (n > 10 || manual) {
      if (!manual && (!S.can.verwalten || S.todoAsked)) return; S.todoAsked = true;
      const pers = new Set(list.flatMap(x => x.users)).size;
      if (!await confirmDlg("Fehlende Aufgaben erstellen?", "Für <b>" + list.length + " Dokument(e)</b> in laufender Prüfung fehlen <b>" + n + " Aufgaben</b> in Trimble Connect, verteilt auf " + pers + " Person(en).<br><br>Trimble Connect benachrichtigt die Personen über jede neue Aufgabe. Später möglich unter «Einstellungen › Allgemein».", "Jetzt erstellen")) return;
    }
    const r = await PROC.createTodos(S.cfg, list);
    if (r.sent) { toast(r.sent + " Aufgabe(n) in Trimble Connect erstellt." + (r.errors.length ? " " + r.errors.length + " fehlgeschlagen." : "")); renderPlan(); }
    else if (r.errors.length) toast("Aufgaben konnten nicht erstellt werden: " + r.errors[0]);
    if (r.errors.length) console.warn("ToDos", r.errors);
  } finally { fillTodos.busy = false; }
}
$("bTodos").onclick = () => fillTodos(true).catch(e => toast("Fehler: " + e.message));
function renderSetNav() {
  try { cardStatus(); } catch (e) { console.warn(e); }
  try { renderEinfSet(); } catch (e) { console.warn(e); }
  try { renderStart(); } catch (e) { console.warn(e); }
  const chs = setChapters();
  if (!chs.some(c => c[0] === S.setCh)) S.setCh = chs[0][0];
  const btn = (c, n) => { let st = [false, ""]; try { st = c[2](); } catch (e) { /* Kapitel noch nicht bereit */ } const on = c[0] === S.setCh, ok = st[0] && SETCHK.has(c[0]);
    return '<button class="card' + (on ? " on" : "") + '" data-ch="' + c[0] + '" aria-current="' + on + '"><span class="num' + (ok ? " ok" : on ? " cur" : "") + '">' + (ok ? "✓" : n) + '</span><span><b>' + esc(chName(c)) + '</b><br><span class="mut small">' + esc(st[1]) + '</span></span><span class="mut">›</span></button>'; };
  let h = "", n = 0;
  if (PROC.einrichtung && chs.some(c => c[0] === "start")) { const l = einrCheck().filter(x => !x.opt), k = l.filter(x => x.ok).length;
    h += '<div class="snprog" role="status"><b>Einrichtung: ' + k + ' von ' + l.length + ' erledigt</b><span class="snbar"><i style="width:' + Math.round(100 * k / Math.max(1, l.length)) + '%"></i></span></div>' + btn(SETCH[0], "▶"); }
  for (const [titel, keys] of SETGR) {
    const l = keys.map(k => chs.find(c => c[0] === k)).filter(c => c && !(c[0] === "start" && PROC.einrichtung)); let lk = "";
    if (titel.startsWith("3") && !l.some(c => c[0] === "einf") && S.can.einstellungen) lk = '<button class="lk navlk" data-ch="einf">Einführung im laufenden Projekt …</button>';
    if (!l.length && !lk) continue;
    h += '<div class="sngr">' + esc(titel) + '</div>' + l.map(c => btn(c, ++n)).join("") + lk;
  }
  $("setNav").innerHTML = h;
  for (const d of document.querySelectorAll("#setBody .sc")) d.hidden = !window.SET_ALL && d.dataset.c !== S.setCh; // SET_ALL: nur für automatische Tests
  $("bSave").disabled = !S.can.einstellungen; updDirty(); applyCards();
}
/* ---- Einrichtungsmodus (cfg.zustand): Einrichten im echten Projekt, ohne dass etwas nach aussen wirkt; danach «Extension starten» ----
   Die Sperre selbst sitzt in PROC (aussen, einrMelden) und in TC.rest/BCF.call. Hier: gelber Balken, Kapitel «Start» mit Checkliste, Starten und Pausieren. */
const stAnwendbar = (r, st) => !st.arten || !st.arten.length || st.arten.includes(r.art || "Modell");
/* Checkliste aus den Einstellungen: k, t (Text), ok, info, opt (zählt nicht), ch (Kapitel) */
function einrCheck() {
  const out = [], cfg = S.cfg, rows = (S.rows || []).filter(r => !r.mit);
  out.push({ k: "plan", ch: "files", t: "Modellplan gewählt", ok: !!(cfg.planFileId && S.plan && cfg.sheet && cfg.dueCol), info: S.plan ? PLUR(S.plan.items.length + " Dokument(e)") + " im Modellplan" : "noch kein Modellplan" });
  { let o = [true, ""]; try { o = ordKapitel(); } catch (e) { /* noch nicht bereit */ } out.push({ k: "ordner", ch: "ordner", t: "Ordner festgelegt", ok: !!o[0], info: o[1] }); }
  { const leer = new Map(); let n = 0;
    for (const r of rows) { let fehlt = false; for (const st of PROC.stages(cfg, r)) if (stAnwendbar(r, st) && !PROC.persons(cfg, r, st).length) { fehlt = true; leer.set(st.name, (leer.get(st.name) || 0) + 1); } if (fehlt) n++; }
    out.push({ k: "pers", ch: "prozess", t: "Prüfstufen mit Personen besetzt", ok: !!S.plan && rows.length > 0 && !n, info: !S.plan ? "zuerst den Modellplan wählen" : n ? PLUR(n + " Dokument(e)") + " ohne Prüfende in " + [...leer.keys()].map(x => "«" + x + "»").join(", ") : "alle Stufen haben Prüfende" }); }
  { const ab = PROC.abgaben(cfg), ohne = ab.filter(a => !a.zielOrdnerId); out.push({ k: "abg", ch: "abgaben", t: "Abgaben mit Zielordner", ok: !ohne.length, info: !ab.length ? "keine Abgaben – nicht nötig" : ohne.length ? "ohne Zielordner: " + ohne.map(a => "«" + a.name + "»").join(", ") : PLUR(ab.length + " Abgabe(n)") + " mit Zielordner" }); }
  { const b = bestStand(); out.push({ k: "best", ch: "einf", opt: true, t: "Bestand übernommen", ok: b.n > 0, info: b.n ? PLUR(b.n + " Dokument(e)") + " übernommen" : "nur nötig, wenn das Projekt schon läuft" }); }
  out.push({ k: "rechte", ch: "rechte", tick: true, t: "Berechtigungen angesehen", ok: !!(cfg.startListe || {}).rechte, info: "von Hand abhaken" });
  return out;
}
/* Wer bekommt beim Start eine Aufgabe? Gerechnet ohne die Probe-Einträge der Testpersonen (sie zählen ab dem Start nicht mehr) */
async function startVorschau() {
  const alt = PROC.events; PROC.events = alt.filter(e => !PROC.isTest(e.user));
  try {
    const rows = S.rows.filter(r => r.file), st = new Map(rows.map(r => [r, r.proc])); for (const r of rows) if (!r.mit) r.proc = PROC.state(S.cfg, r);
    const list = await PROC.missingTodos(S.cfg, rows), aufg = list.reduce((a, x) => a + x.users.length, 0), pers = new Set(list.flatMap(x => x.users));
    const kenn = S.cfg.tags ? rows.filter(r => { try { return !!PROC.tagText(S.cfg, r); } catch (e) { return false; } }).length : 0;
    const alle = new Set(); for (const r of S.rows) if (!r.mit) for (const u of PROC.docPersons(S.cfg, r)) if (!PROC.isTest(u)) alle.add(u);
    for (const [r, p] of st) r.proc = p;
    return { aufg, docs: list.length, pers: pers.size, kenn, alle: [...alle], probe: alt.filter(e => PROC.isTest(e.user) && /^(vote|close|ovr|undo)$/.test(e.type)).length };
  } finally { PROC.events = alt; }
}
function renderStart() {
  const box = $("startBox"); if (!box) return; const ein = PROC.einrichtung, sa = !!S.can.superadmin, can = !!S.can.einstellungen, g = S.cfg.gestartet;
  if (!ein) {
    box.innerHTML = '<section class="scard"><header><span class="num">1</span><b>Zustand der Extension</b><span class="st ok">✓ läuft</span></header><div class="sbody">' +
      '<p class="small" style="margin:0 0 6px">Die Extension läuft: Prüfaufgaben, Kennungen, Kopien und BCF-Themen werden erstellt, alle mit Zugriff sehen sie.' + (g && g.am ? ' Gestartet am ' + fmtDate(g.am) + (g.name || g.von ? ' von ' + esc(g.name || g.von) : '') + '.' : '') + '</p>' +
      (sa ? '<p class="small mut" style="margin:0 0 6px">Pausieren: zurück in die Einrichtung. Danach entstehen keine neuen Aufgaben, Kennungen, Kopien oder BCF-Themen; Melden und Abgeben sind gesperrt, nur Administratoren sehen die Extension. Bestehende Aufgaben bleiben.</p><div class="btns"><button id="bPause">Extension pausieren …</button></div>' : '<p class="small mut" style="margin:0">Pausieren kann nur, wer «Super Admin» ist.</p>') + '</div></section>';
    return;
  }
  const l = einrCheck(), req = l.filter(x => !x.opt), k = req.filter(x => x.ok).length, dis = can ? "" : " disabled";
  box.innerHTML = '<section class="scard"><header><span class="num">1</span><b>In Einrichtung</b><span class="st ' + (k === req.length ? "ok" : "miss") + '">' + (k === req.length ? "✓ bereit zum Start" : k + " von " + req.length + " erledigt") + '</span></header><div class="sbody">' +
    '<p class="small" style="margin:0 0 8px">Nur Administratoren' + ((S.cfg.einrichtende || []).length ? ' und die Einrichtenden' : '') + ' sehen die Extension. Es werden keine Aufgaben, BCF-Themen, Kennungen oder Kopien erstellt; Melden und Abgeben sind ' + PROC.EINR_AB + '. Alles andere lässt sich einrichten und ausprobieren.</p>' +
    '<ul class="startl">' + l.map(x => '<li class="' + (x.ok ? "ok" : x.opt ? "opt" : "miss") + '"><span class="ic" aria-hidden="true">' + (x.ok ? "✓" : x.opt ? "–" : "!") + '</span><span>' +
      (x.tick ? '<label><input type="checkbox" id="stRechte"' + (x.ok ? " checked" : "") + dis + '> <b>' + esc(x.t) + '</b></label>' : '<b>' + esc(x.t) + '</b>') + (x.opt ? ' <span class="art">freiwillig</span>' : '') +
      '<br><span class="mut small">' + esc(x.info) + '</span></span><button class="lk" data-stgo="' + x.ch + '">öffnen ›</button></li>').join("") + '</ul>' +
    '<div class="btns" style="margin-top:10px"><button class="pri" id="bStart"' + (can && S.plan ? "" : " disabled") + '>Extension starten …</button><span class="small mut" id="startMsg">' + (!S.plan ? "Zuerst den Modellplan wählen und speichern." : k < req.length ? "Offene Punkte sind kein Hindernis – sie lassen sich auch nach dem Start erledigen." : "") + '</span></div></div></section>' +
    '<section class="scard"><header><span class="num">2</span><b>Einrichtende <span class="art">freiwillig</span></b><span class="st mut2">' + PLUR(((S.cfg.einrichtende || []).length) + " Person(en)") + '</span></header><div class="sbody">' +
    '<p class="small" style="margin:0 0 6px">Diese Personen sehen die Extension schon in der Einrichtung (z. B. um ihre Dokumente oder Kürzel zu kontrollieren). Melden können auch sie erst ab Start.</p>' +
    '<span class="chips">' + ((S.cfg.einrichtende || []).map(u => '<span class="chip">' + esc(nameOf(u)) + '</span>').join("") || '<span class="mut small">niemand</span>') + '</span> <button class="sm" id="bEinrP"' + dis + '>Personen wählen …</button></div></section>';
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("#bStart, #bPause, #bEinrP, [data-stgo], #einrGo"); if (!t) return;
  try {
    if (t.dataset.stgo) { if (t.dataset.stgo === "einf") S.einfOffen = true; S.setCh = t.dataset.stgo; renderSetNav(); window.scrollTo(0, 0); return; }
    if (t.id === "einrGo") { S.setCh = "start"; showTab("set"); renderSetNav(); return; }
    if (t.id === "bEinrP") { const sel = await pickPersons("Einrichtende (sehen die Extension schon in der Einrichtung)", S.cfg.einrichtende || []); if (sel) { S.cfg.einrichtende = sel; renderSetNav(); } return; }
    if (t.id === "bStart") await einrStartDlg();
    if (t.id === "bPause") await einrPause();
  } catch (x) { fail(x); }
});
document.addEventListener("change", e => { if (e.target.id !== "stRechte") return; S.cfg.startListe = Object.assign({}, S.cfg.startListe, { rechte: e.target.checked }); renderSetNav(); });
async function einrStartDlg() {
  if (S.dirty) return toast("Bitte zuerst die Änderungen speichern – dann starten.");
  const v = await startVorschau(), offen = einrCheck().filter(x => !x.opt && !x.ok);
  const ok = await new Promise(res => {
    const d = document.createElement("dialog"); d.className = "startdlg";
    d.innerHTML = '<h2 style="margin-top:0">Extension starten?</h2><p>Beim Start geschieht Folgendes:</p><ul>' +
      '<li>Alle mit Zugriff sehen die Extension. Melden und Abgeben sind möglich.</li>' +
      '<li>' + (v.aufg ? '<b>' + PLUR(v.aufg + " Prüfaufgabe(n)") + '</b> in Trimble Connect für <b>' + PLUR(v.pers + " Person(en)") + '</b> (' + PLUR(v.docs + " Dokument(e)") + ' warten auf eine Prüfung).' : 'Zurzeit wartet kein Dokument auf eine Prüfung – es entsteht keine Aufgabe.') + ' Trimble Connect benachrichtigt die Personen.</li>' +
      '<li>' + (S.cfg.tags ? (v.kenn ? '<b>' + PLUR(v.kenn + " Datei(en)") + '</b> erhalten den Prüfstand als Kennung.' : 'Keine Datei erhält jetzt eine Kennung.') : 'Kennungen sind ausgeschaltet (Einstellungen › Allgemein).') + '</li>' +
      '<li><b>Fristen laufen ab heute.</b> Wer schon wartet, hat ab heute die volle Frist der Stufe.</li>' +
      (v.probe ? '<li>' + (v.probe === 1 ? 'Die Probe-Meldung von Testpersonen zählt' : v.probe + ' Probe-Meldungen von Testpersonen zählen') + ' nicht mehr (sie bleiben im Protokoll).</li>' : '') + '</ul>' +
      (offen.length ? '<p class="abw small">Noch offen: ' + offen.map(x => esc(x.t)).join(", ") + '. Das lässt sich auch nach dem Start erledigen.</p>' : '') +
      '<label class="chk1"><input type="checkbox" id="stInfo"> Personen per Aufgabe informieren, dass die Extension startet' + (v.alle.length ? ' (' + PLUR(v.alle.length + " Person(en)") + ')' : '') + '</label>' +
      '<div class="btns"><button class="pri" id="stOk">Jetzt starten</button><button id="stNo">Abbrechen</button><span class="mut small">Der Start steht im Protokoll.</span></div>';
    document.body.appendChild(d);
    const fin = x => { d.close(); d.remove(); res(x); };
    d.querySelector("#stOk").onclick = () => fin({ info: d.querySelector("#stInfo").checked }); d.querySelector("#stNo").onclick = () => fin(null);
    d.addEventListener("cancel", x => { x.preventDefault(); fin(null); }); d.showModal(); d.querySelector("#stNo").focus();
  });
  if (!ok) return;
  await einrStart(ok.info, v);
}
async function einrStart(info, v) {
  $("startMsg").textContent = "Starte…"; $("bStart").disabled = true; PROC.actAs(null);
  const vorher = { zustand: S.cfg.zustand, gestartet: S.cfg.gestartet };
  S.cfg.zustand = "aktiv"; S.cfg.gestartet = { am: new Date().toISOString(), von: (TC.user || {}).email || "", name: nameOf(PROC.realId || myId()) };
  try { await saveCfg(); } catch (e) { Object.assign(S.cfg, vorher); renderSetNav(); throw e; }
  PROC.setZustand(S.cfg);
  try { await PROC.write({ fileId: "projekt", versionId: "x", stage: "zustand", type: "start" }, { grund: "Extension gestartet", gestartet: S.cfg.gestartet, aufgaben: v.aufg, personen: v.pers, kennungen: v.kenn, probeMeldungen: v.probe, informiert: !!info }, { wait: true }); } catch (e) { console.warn("Start im Protokoll", e); }
  S.startLauf = true; const ch = "start";
  try { await refresh(); } finally { S.startLauf = false; }
  S.setCh = ch; showTab("set"); renderSetNav();
  $("sub").textContent = "Erstelle Aufgaben…"; let txt = "Die Extension ist gestartet.";
  try { const r = await PROC.createTodos(S.cfg, await PROC.missingTodos(S.cfg, S.rows)); if (r.sent) txt += " " + PLUR(r.sent + " Prüfaufgabe(n)") + " erstellt."; if (r.errors.length) { txt += " " + r.errors.length + " Aufgabe(n) nicht erstellt – sie werden beim nächsten Öffnen nachgeholt."; console.warn("Start: Aufgaben", r.errors); } } catch (e) { console.warn("Start: Aufgaben", e); }
  if (S.cfg.tags) PROC.bg("Kennungen nach dem Start", async () => { const t = await PROC.syncTags(S.cfg, S.rows); if (t) throw new Error(t.trim()); });
  if (info) { let n = 0; for (const u of v.alle) { try { await PROC.todo("Prüfung & Freigabe ist gestartet", "In diesem Projekt läuft ab heute die Extension «Prüfung & Freigabe». Deine Prüfaufgaben findest du in Trimble Connect unter «Prüfung & Freigabe» im Reiter «Meine Aufgaben». Diese Aufgabe dient nur der Information; du kannst sie schliessen.", u, 7); n++; } catch (e) { console.warn("Info zum Start", e); } } if (n) txt += " " + PLUR(n + " Person(en)") + " informiert."; }
  subStd(); renderPlan(); renderMine(); meldung(txt);
}
async function einrPause() {
  if (!S.can.superadmin) return;
  if (S.dirty) return toast("Bitte zuerst die Änderungen speichern.");
  if (!await confirmDlg("Extension pausieren?", "<p>Die Extension geht zurück in die Einrichtung:</p><ul><li>Nur Administratoren" + ((S.cfg.einrichtende || []).length ? " und die Einrichtenden" : "") + " sehen sie.</li><li>Es entstehen keine neuen Aufgaben, Kennungen, Kopien oder BCF-Themen. Melden und Abgeben sind gesperrt.</li><li>Bestehende Aufgaben in Trimble Connect bleiben bestehen.</li></ul><p class=\"small mut\">Später wieder starten unter «Einstellungen › Start».</p>", "Pausieren")) return;
  const vorher = S.cfg.zustand; S.cfg.zustand = "einrichtung";
  try { await saveCfg(); } catch (e) { S.cfg.zustand = vorher; throw e; }
  PROC.setZustand(S.cfg);
  try { await PROC.write({ fileId: "projekt", versionId: "x", stage: "zustand", type: "pause" }, { grund: "Extension pausiert" }, { wait: true }); } catch (e) { console.warn("Pause im Protokoll", e); }
  renderEinrBar(); renderPlan(); renderMine(); S.setCh = "start"; renderSetNav(); meldung("Die Extension ist pausiert. Nur Administratoren sehen sie; nach aussen wirkt nichts mehr.");
}
function renderEinrBar() {
  const b = $("einrBar"); if (!b) return; b.hidden = !PROC.einrichtung;
  b.innerHTML = PROC.einrichtung ? '<b>In Einrichtung</b> – nur Administratoren sehen die Extension. Es werden keine Aufgaben, BCF-Themen, Kennungen oder Kopien erstellt. ' + (S.can.einstellungen ? '<button class="lk" id="einrGo">Zur Einrichtung ›</button>' : '') : "";
}
$("kFilt").onclick = e => { const b = e.target.closest("button[data-kall]"); if (!b || b.disabled) return; S.kAll = b.dataset.kall === "1"; renderProcSettings(); };
$("setNav").addEventListener("click", e => { const b = e.target.closest("button[data-ch]"); if (b) { if (b.dataset.ch === "einf") S.einfOffen = true; S.setCh = b.dataset.ch; renderSetNav(); } });
$("bSave").onclick = () => saveSettings();
$("bDiscard").onclick = async () => { $("bDiscard").disabled = true; await refresh(); showTab("set"); $("bDiscard").disabled = false; toast("Änderungen verworfen."); };
$("tab-set").addEventListener("input", () => setTimeout(updDirty, 0));

/* Die Kapitel-Kurzinfos nach jeder Änderung nachführen */
$("tab-set").addEventListener("change", () => setTimeout(renderSetNav, 0));
$("tab-set").addEventListener("click", e => { if (!e.target.closest("#setNav")) setTimeout(renderSetNav, 0); });

/* ---- Ablagen zuordnen: je Quellordner die Zielablage (Vorgabe: gleiche Struktur unter dem Zielordner) ---- */
function mapDlg(Z) {
  const ziel = (TC.folders || []).find(f => f.id === Z.zielOrdnerId);
  if (!ziel) { toast("Bitte zuerst einen Zielordner wählen."); return; }
  const src = new Map();
  for (const r of S.rows) if (r.file) { const e = src.get(r.file.parentId) || { id: r.file.parentId, path: r.file.path || "/", n: 0 }; e.n++; src.set(e.id, e); }
  const list = [...src.values()].sort((a, b) => a.path.localeCompare(b.path, "de")), fo = (TC.folders || []).filter(f => !TC.inData(f.path)).sort((a, b) => a.path.localeCompare(b.path, "de"));
  const auto = { zielMap: {}, zielOrdnerId: Z.zielOrdnerId, quellOrdnerId: Z.quellOrdnerId }, map = Z.zielMap || {};
  const d = document.createElement("dialog"); d.style.width = "min(980px,96vw)";
  d.innerHTML = '<h2 style="margin-top:0">Ablagen zuordnen</h2><p class="mut small">Für jeden Ordner, in dem Modelle aus dem Modellplan liegen, wird festgelegt, wohin freigegebene Modelle kopiert werden. Vorgabe ist dieselbe Ordnerstruktur unter dem Zielordner «' + esc(ziel.path) + '»; fehlende Ordner werden beim Kopieren angelegt.</p>' +
    '<div class="tblwrap" style="max-height:55vh;min-height:0"><table style="min-width:0"><tr><th>Quellordner</th><th>Modelle</th><th>Zielablage</th></tr>' + (list.map(s => { const a = PROC.copyTarget(auto, s.id, s.path);
      return '<tr><td>' + esc(s.path) + '</td><td>' + s.n + '</td><td><select data-src="' + esc(s.id) + '" style="max-width:460px"><option value="">Gleiche Struktur: ' + esc(a.path) + (a.id ? "" : " (wird angelegt)") + '</option>' + fo.map(f => '<option value="' + esc(f.id) + '"' + (map[s.id] === f.id ? " selected" : "") + '>' + esc(f.path) + '</option>').join("") + '</select></td></tr>'; }).join("") || '<tr><td colspan="3" class="mut">Es sind noch keine Modelle aus dem Modellplan geliefert.</td></tr>') +
    '</table></div><div class="btns"><button class="pri" id="mapOk">Übernehmen</button><button id="mapNo">Abbrechen</button></div>';
  document.body.appendChild(d);
  const done = () => { d.close(); d.remove(); };
  d.querySelector("#mapNo").onclick = done; d.addEventListener("cancel", e => { e.preventDefault(); done(); });
  d.querySelector("#mapOk").onclick = () => {
    const next = Object.assign({}, map);
    for (const s of d.querySelectorAll("select[data-src]")) { if (s.value) next[s.dataset.src] = s.value; else delete next[s.dataset.src]; }
    Z.zielMap = next; done(); $("saveMsg").textContent = "Zuordnung übernommen – bitte noch «Speichern» klicken.";
  };
  d.showModal();
}

/* ---- Status-Tags von Hand abgleichen (zeigt das Ergebnis oder den genauen Fehler) ---- */
$("bTags").onclick = async () => {
  const m = $("tagMsg"), n = S.rows.filter(r => r.file).length;
  if (!n) { m.textContent = "Es ist noch kein Modell aus dem Modellplan geliefert."; return; }
  if (PROC.einrichtung) { m.textContent = "Kennungen werden beim Start gesetzt (die Extension ist in der Einrichtung)."; return; }
  $("bTags").disabled = true; m.textContent = "Gleiche Tags ab…";
  await PROC.syncTags(Object.assign({}, S.cfg, { tags: true }), S.rows);
  m.textContent = PROC.tagError ? "Fehler von Trimble Connect: " + PROC.tagError : PLUR(n + " gelieferte Dokumente") + " geprüft, " + (PROC.tagChanges === 1 ? "1 Kennung geändert." : PROC.tagChanges + " Kennungen geändert.") + " Im Explorer steht der Status in der Spalte «Kennungen» (Seite neu laden).";
  $("bTags").disabled = false;
};

/* ---- Übersicht: Klick auf eine Phase filtert die Liste ---- */
$("kpis").addEventListener("click", e => { const ph = e.target.closest("button[data-phase]"); if (ph) { S.phase = S.phase === ph.dataset.phase ? "" : ph.dataset.phase; renderPlan(); return; } const b = e.target.closest("button[data-lief]"); if (!b) return; const k = b.dataset.lief; if (!k) { S.lief = ""; S.phase = ""; S.pick = null; } else S.lief = S.lief === k ? "" : k; renderPlan(); });
$("phases").addEventListener("click", e => { const b = e.target.closest("button[data-phase]"); if (!b) return; S.phase = S.phase === b.dataset.phase ? "" : b.dataset.phase; renderPlan(); });

/* ---- Doppelablagen löschen (nur mit Berechtigung, immer mit Rückfrage) ---- */
function confirmDlg(title, html, okText) {
  return new Promise(res => {
    const d = document.createElement("dialog");
    d.innerHTML = '<h2 style="margin-top:0">' + esc(title) + '</h2>' + PLUR(html) + '<div class="btns"><button id="cfOk" class="pri">' + esc(okText || "Ja, ausführen") + '</button><button id="cfNo">Abbrechen</button></div>';
    document.body.appendChild(d);
    const done = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#cfOk").onclick = () => done(true); d.querySelector("#cfNo").onclick = () => done(false);
    d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
    d.showModal(); d.querySelector("#cfNo").focus();
  });
}
$("tDup").addEventListener("click", async e => {
  const b = e.target.closest("button[data-delfile]"); if (!b || !S.can.loeschen) return;
  const f = S.files.find(x => x.id === b.dataset.delfile); if (!f) return;
  const row = S.rows.find(r => r.file && r.file.id === f.id);
  const ok = await confirmDlg("Datei löschen?", '<p><b>' + esc(f.name) + '</b><br>Ordner: ' + esc(f.path || "/") + '<br>Geändert: ' + fmtDate(f.modifiedOn) + '</p>' +
    (row ? '<div class="warn">Achtung: Diese Datei ist die massgebende Fassung im Modellplan.</div>' : '') +
    '<p class="small mut">Die Datei wird in Trimble Connect gelöscht und liegt danach im Papierkorb des Projekts. Der Freigabestand der verbleibenden Datei bleibt erhalten.</p>', "Löschen");
  if (!ok) return;
  if (b.dataset.newest && !await confirmDlg("Wirklich die NEUERE Datei löschen?", '<div class="warn"><b>Du löschst die neuere Version.</b> Übrig bleibt die ältere Datei; sie wird danach die massgebende Version im Modellplan.</div><p><b>' + esc(f.name) + '</b><br>Ordner: ' + esc(f.path || "/") + '<br>Geändert: ' + fmtDate(f.modifiedOn) + '</p><p class="small mut">Prüfungen und Freigaben, die für die neuere Version erfasst sind, gelten für die ältere Datei nicht.</p>', "Ja, neuere Datei löschen")) return;
  b.disabled = true;
  try {
    await TC.rest("files/" + encodeURIComponent(f.id), { method: "DELETE" });
    S.files = S.files.filter(x => x.id !== f.id); show(); showTab("dup");
  } catch (err) { b.disabled = false; fail(new Error("Die Datei konnte nicht gelöscht werden: " + err.message)); }
});

/* ---- Freigegebene Modelle in den Zielordner kopieren ---- */
$("bCopy").onclick = async () => {
  try {
    const ziele = PROC.ziele(S.cfg).filter(z => z.zielOrdnerId && (TC.folders || []).some(f => f.id === z.zielOrdnerId));
    if (!ziele.length) return fail(new Error("Es ist kein Zielordner eingerichtet oder er wurde nicht gefunden. Bitte unter «Einstellungen › Bereitstellung» wählen."));
    const rel = S.rows.filter(r => r.file && !r.mit && r.proc.status === "released");
    if (!rel.length) { $("copyMsg").textContent = "Es ist noch nichts freigegeben."; return; }
    const items = [], pre = [];
    for (const z of ziele) {
      const to = r => { const t = PROC.copyTarget(z, r.file.parentId, r.file.path); return " → " + t.path + (t.id ? "" : " (Ordner wird angelegt)"); };
      const todo = rel.filter(r => !provided(r, z)), done = rel.filter(r => provided(r, z));
      items.push({ head: "Für «" + z.name + "»: noch nicht bereitgestellt" + (todo.length ? "" : " – nichts offen") });
      for (const r of todo) { items.push({ id: z.key + "|" + r.n, label: r.datei + to(r) }); pre.push(z.key + "|" + r.n); }
      if (done.length) items.push({ head: "Für «" + z.name + "»: bereits bereitgestellt (erneut kopieren legt eine neue Version an)" });
      for (const r of done) items.push({ id: z.key + "|" + r.n, label: r.datei + " · " + fmtDate(r.cps[z.key].ts) + to(r) });
    }
    const sel = await pickItems("Freigegebene Dokumente bereitstellen", items, pre);
    if (!sel || !sel.length) return;
    $("bCopy").disabled = true; let ok = 0; const errs = [];
    for (const id of sel) {
      const i = id.lastIndexOf("|"), z = ziele.find(x => x.key === id.slice(0, i)), row = S.rows.find(r => String(r.n) === id.slice(i + 1)); $("copyMsg").textContent = "Kopiere " + (ok + errs.length + 1) + " von " + sel.length + "…";
      try { await PROC.copyRow(z, row); row.proc.copied = Date.now(); revInfo(row); ok++; } catch (e) { errs.push(row.datei + " (" + z.name + "): " + String(e.message).slice(0, 120)); }
    }
    $("copyMsg").textContent = PLUR(ok + " Bereitstellung(en) ausgeführt.") + (errs.length ? " Fehlgeschlagen: " + errs.join("; ") : "");
    renderPlan();
  } catch (e) { fail(e); }
  $("bCopy").disabled = false;
};
/* ---- Spaltenfilter (Excel): Liste der Werte mit Suche, «(Alle auswählen)», OK/Abbrechen und «Filter löschen». Esc schliesst, Enter = OK ---- */
let cfZuT = { id: "", t: 0 };
function cfZu(back) { const d = $("cfDd"); if (!d) return; d.remove(); document.removeEventListener("pointerdown", cfAussen, true); document.removeEventListener("scroll", cfRoll, true); if (back) { const b = document.querySelector('#tPlan [data-cfb="' + CSS.escape(d.dataset.id) + '"]'); if (b) b.focus(); } }
function cfAussen(e) { const d = $("cfDd"); if (d && !d.contains(e.target)) { cfZuT = { id: d.dataset.id, t: Date.now() }; cfZu(); } } /* Merker: der Klick auf dasselbe ▾ schliesst nur */
function cfRoll(e) { const d = $("cfDd"); if (d && !d.contains(e.target)) cfZu(); }
function cfOpen(b, id) {
  cfZu(); const col = visCols().find(c => c.id === id); if (!col) return;
  const andere = visCols().filter(c => c.id !== id && cfOn(c.id)), base = (S.planRows || []).filter(r => andere.every(c => cfPass(c, r)));
  const n = new Map(); for (const r of base) for (const v of cfVals(col, r)) n.set(v, (n.get(v) || 0) + 1);
  const f = S.cf[id], vals = cfSort(col, [...n.keys()]), an = new Map(vals.map(v => [v, !f || !(f.in || f.ex) ? true : f.in ? f.in.includes(v) : !f.ex.includes(v)]));
  const d = document.createElement("div"); d.id = "cfDd"; d.className = "cfdd"; d.dataset.id = id; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Filter: " + col.title);
  d.innerHTML = '<b class="cft">' + esc(col.title) + '</b><input type="search" class="cfq" placeholder="Suchen" aria-label="Werte durchsuchen">' +
    '<div class="cfl"><label class="cfa"><input type="checkbox" data-cfall> (Alle auswählen)</label>' + vals.map((v, i) => '<label title="' + esc(v || "(Leere)") + '"><input type="checkbox" data-i="' + i + '"' + (an.get(v) ? " checked" : "") + '><span>' + (v ? esc(v) : '<i>(Leere)</i>') + '</span><small>' + n.get(v) + '</small></label>').join("") + (vals.length ? '' : '<p class="mut small">Keine Werte.</p>') + '</div>' +
    '<div class="cfk"><button type="button" class="lk small" data-cfclr' + (cfOn(id) ? '' : ' disabled') + '>Filter löschen</button><span class="sp"></span><button type="button" class="pri" data-cfok>OK</button><button type="button" data-cfno>Abbrechen</button></div>';
  document.body.appendChild(d);
  const q = d.querySelector(".cfq"), all = d.querySelector("[data-cfall]"), boxes = [...d.querySelectorAll("input[data-i]")], ok = d.querySelector("[data-cfok]");
  const sicht = () => boxes.filter(x => !x.closest("label").hidden);
  const sync = () => { const l = sicht(), k = l.filter(x => x.checked).length; all.checked = !!l.length && k === l.length; all.indeterminate = k > 0 && k < l.length; ok.disabled = !k; };
  /* Suchen: wie in Excel sind alle Treffer angekreuzt; OK übernimmt dann nur die angekreuzten Treffer */
  q.oninput = () => { const t = q.value.trim().toLowerCase(); boxes.forEach(x => { const v = vals[+x.dataset.i], hit = !t || (v || "(leere)").toLowerCase().includes(t); x.closest("label").hidden = !hit; if (t && hit) x.checked = true; else if (!t) x.checked = an.get(v); }); sync(); };
  all.onchange = () => { sicht().forEach(x => { x.checked = all.checked; }); sync(); };
  d.addEventListener("change", e => { const x = e.target.closest("input[data-i]"); if (!x) return; if (!q.value.trim()) an.set(vals[+x.dataset.i], x.checked); sync(); });
  const anwenden = neu => { if (neu) S.cf[id] = neu; else delete S.cf[id]; cfSave(); cfZu(true); renderHead(); renderBody(); const nb = document.querySelector('#tPlan [data-cfb="' + CSS.escape(id) + '"]'); if (nb) nb.focus(); };
  ok.onclick = () => { const such = !!q.value.trim(), sel = (such ? sicht() : boxes).filter(x => x.checked).map(x => vals[+x.dataset.i]); if (!sel.length) return;
    if (!such && sel.length === vals.length) return anwenden(null);
    const aus = vals.filter(v => !sel.includes(v)); anwenden(such || sel.length <= aus.length ? { in: sel } : { ex: aus }); };
  d.querySelector("[data-cfno]").onclick = () => cfZu(true);
  d.querySelector("[data-cfclr]").onclick = () => anwenden(null);
  d.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cfZu(true); } else if (e.key === "Enter" && !e.target.closest("button")) { e.preventDefault(); ok.click(); } });
  /* Lage: unter dem ▾, immer ganz im Fenster (schmales Panel: so breit wie möglich); reicht der Platz unten nicht, darüber */
  const rc = b.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight, w = Math.min(300, W - 16); d.style.width = w + "px";
  d.style.left = Math.max(8, Math.min(rc.left, W - w - 8)) + "px";
  const unten = H - rc.bottom - 12, oben = rc.top - 12, hier = unten >= 260 || unten >= oben;
  d.style.maxHeight = Math.max(160, hier ? unten : oben) + "px"; d.style.top = (hier ? rc.bottom + 4 : Math.max(8, rc.top - 4 - d.offsetHeight)) + "px";
  if (d.getBoundingClientRect().bottom > H - 4) d.style.top = Math.max(4, H - 4 - d.offsetHeight) + "px";
  sync(); setTimeout(() => { document.addEventListener("pointerdown", cfAussen, true); document.addEventListener("scroll", cfRoll, true); }, 0);
  d.tabIndex = -1; (window.matchMedia && matchMedia("(pointer: coarse)").matches ? d : q).focus({ preventScroll: true }); /* auf Touch keine Tastatur aufspringen lassen */
}
$("tPlan").addEventListener("click", e => { const b = e.target.closest("button[data-cfb]"); if (!b) return; e.stopPropagation(); const id = b.dataset.cfb;
  if ($("cfDd") && $("cfDd").dataset.id === id) return cfZu(); if (cfZuT.id === id && Date.now() - cfZuT.t < 400) return; /* eben mit demselben Knopf geschlossen */ cfOpen(b, id); });
/* «Filter zurücksetzen»: Suche, alle Spaltenfilter, die Auswahl über die Kacheln und ein gewähltes Abgabe-Paket */
$("fReset").onclick = () => { cfZu(); $("fQ").value = ""; S.cf = {}; cfSave(); S.lief = ""; S.phase = ""; S.pick = null; if (S.abgF) { S.abgF = ""; renderAbg(); } renderPlan(); };
/* Alle Personen erinnern, deren Prüfung überfällig ist (Kommentar in die bestehende Aufgabe) */
const openPersons = r => { const p = r.proc; if (!r.file || r.mit || !p || p.status !== "running") return null; const st = p.stages[p.index], l = st.persons.filter(u => !st.votes[u] && !PROC.isTest(u)); return l.length ? l : null; };
function remindDlg() {
  return new Promise(res => {
    const per = new Map();
    for (const r of S.rows) { const l = openPersons(r); if (!l) continue; const late = PROC.isLate(r); for (const u of l) { const x = per.get(u) || { u, open: 0, late: 0 }; x.open++; if (late) x.late++; per.set(u, x); } }
    const list = [...per.values()].sort((a, b) => b.late - a.late || b.open - a.open || nameOf(a.u).localeCompare(nameOf(b.u), "de")), anyLate = list.some(x => x.late);
    const d = document.createElement("dialog");
    d.innerHTML = '<h2 style="margin-top:0">Prüfende erinnern</h2><p class="mut small">Die gewählten Personen bekommen je Dokument einen Kommentar in ihre bestehende Aufgabe. Es wird keine neue Aufgabe angelegt.</p>' +
      '<div class="form" style="margin-top:0"><label><input type="radio" name="rmWhat" value="late"' + (anyLate ? " checked" : " disabled") + '> nur überfällige Prüfungen</label><label><input type="radio" name="rmWhat" value="all"' + (anyLate ? "" : " checked") + '> alle offenen Prüfungen</label></div>' +
      '<div class="tblwrap" style="min-height:0;max-height:46vh"><table style="min-width:0"><tr><th style="width:34px"><input type="checkbox" id="rmAll" checked aria-label="Alle wählen"></th><th>Person</th><th>verspätet</th><th>offen gesamt</th></tr>' +
      list.map(x => '<tr data-late="' + x.late + '"><td><input type="checkbox" class="rmP" value="' + esc(x.u) + '" checked aria-label="' + esc(nameOf(x.u)) + '"></td><td>' + esc(nameOf(x.u)) + '</td><td>' + (x.late ? '<span class="pill p-bad">' + x.late + '</span>' : "–") + '</td><td>' + x.open + '</td></tr>').join("") + '</table></div>' +
      '<div class="btns"><button id="rmOk" class="pri">Erinnern</button><button id="rmNo">Abbrechen</button><span class="mut small" id="rmInfo"></span></div>';
    document.body.appendChild(d);
    const what = () => d.querySelector("input[name=rmWhat]:checked").value;
    const upd = () => { const late = what() === "late"; let n = 0; d.querySelectorAll("tr[data-late]").forEach(tr => { const off = late && tr.dataset.late === "0", c = tr.querySelector("input"); c.disabled = off; tr.classList.toggle("mut", off); if (c.checked && !off) n++; }); d.querySelector("#rmInfo").textContent = n + (n === 1 ? " Person gewählt" : " Personen gewählt"); d.querySelector("#rmOk").disabled = !n; };
    const done = v => { d.close(); d.remove(); res(v); };
    d.addEventListener("change", e => { if (e.target.id === "rmAll") d.querySelectorAll(".rmP").forEach(c => c.checked = e.target.checked); upd(); });
    d.querySelector("#rmOk").onclick = () => done({ late: what() === "late", users: new Set([...d.querySelectorAll(".rmP:checked:not(:disabled)")].map(c => c.value)) });
    d.querySelector("#rmNo").onclick = () => done(null); d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
    d.showModal(); upd();
  });
}
$("bRemind").onclick = async e => {
  const b = e.currentTarget, sel = await remindDlg(); if (!sel) return;
  const rows = S.rows.filter(r => { const l = openPersons(r); return l && l.some(u => sel.users.has(u)) && (!sel.late || PROC.isLate(r)); }); if (!rows.length) return;
  b.disabled = true; const tot = { sent: 0, ohne: [], errors: [] };
  for (const [i, r] of rows.entries()) { $("copyMsg").textContent = "Erinnere… " + (i + 1) + " / " + rows.length; try { const x = await PROC.remind(S.cfg, r, PROC.nameOf(myId()), sel.users); tot.sent += x.sent; tot.ohne.push(...x.ohne); tot.errors.push(...x.errors); } catch (x) { tot.errors.push(r.datei + ": " + x.message); } }
  tot.ohne = [...new Set(tot.ohne)]; $("copyMsg").textContent = ""; b.disabled = false; toast(PROC.remindText(tot)); if (tot.errors.length) console.warn(tot.errors);
};
/* Spaltenbreite ziehen: der Rand zwischen zwei Spalten verschiebt sich, die Tabelle bleibt so breit wie das Fenster */
{ const tp = $("tPlan"); let d = null;
  tp.addEventListener("mousedown", e => { const h = e.target.closest && e.target.closest("i.rz"); if (!h) return; e.preventDefault();
    const cols = visCols(), i = cols.findIndex(c => c.id === h.dataset.rz), ce = [...tp.querySelectorAll("colgroup col")], w = ce.map(c => c.getBoundingClientRect().width || 0), ths = [...tp.tHead.rows[0].cells].map(x => x.getBoundingClientRect().width);
    d = { i, x: e.clientX, ce, w: ths.slice(0, cols.length), cols }; document.body.classList.add("colrz"); });
  window.addEventListener("mousemove", e => { if (!d) return; const MIN = 44, a = d.w[d.i], b = d.w[d.i + 1]; let dx = e.clientX - d.x; dx = Math.max(MIN - a, Math.min(b - MIN, dx)); d.na = a + dx; d.nb = b - dx; d.ce[d.i].style.width = d.na + "px"; d.ce[d.i + 1].style.width = d.nb + "px"; });
  window.addEventListener("mouseup", () => { if (!d) return; document.body.classList.remove("colrz"); const x = d; d = null; if (x.na === undefined) return;
    const w = x.w.slice(); w[x.i] = x.na; w[x.i + 1] = x.nb; const tot = w.reduce((n, v) => n + v, 0), sum = x.cols.reduce((n, c) => n + colWt(c), 0);
    x.cols.forEach((c, k) => { S.colW[c.id] = +(w[k] / tot * sum).toFixed(3); }); saveW(); renderHead(); renderBody(); });
  tp.addEventListener("click", e => { if (e.target.closest && e.target.closest("i.rz")) e.stopPropagation(); }, true);
  if (window.ResizeObserver) new ResizeObserver(() => { if (S.noAccess || !$("tPlan")) return; /* Seite ohne Zugang (Berechtigung, Einrichtung): keine Tabelle */ const e = engNow(); if (e !== S.eng && $("tPlan").tHead) { S.eng = e; renderHead(); renderBody(); } else { S.eng = e; fitCols(); } }).observe($("tPlan").parentNode);
  $("bFit").onclick = () => { S.colW = {}; saveW(); renderHead(); renderBody(); toast("Spalten sind wieder automatisch eingepasst."); }; }
$("bCols").onclick = async () => { darZu();
  const cols = planCols().filter(c => !c.fix);
  const sel = await pickItems("Spalten wählen", cols.map(c => ({ id: c.id, label: (c.grp ? c.grp + " › " : "") + c.title.replace(" ●", "") })), cols.filter(c => !colHidden(c)).map(c => c.id));
  if (!sel) return;
  /* Spalten, die nur wegen der Fensterbreite ausgeblendet sind, bleiben eine Vorgabe: Erst wer sie hier ankreuzt, hat sie ausdrücklich gewählt («+id»); wer den Haken wieder entfernt, kehrt zur Vorgabe zurück. */
  const neu = new Set();
  for (const c of cols) { const on = sel.includes(c.id), engC = ENG_AUS.includes(c.id);
    if (on) { if (c.aus || (engC && (S.eng || S.hide.has("+" + c.id)))) neu.add("+" + c.id); }
    else if (!(engC && S.eng && !S.hide.has(c.id))) neu.add(c.id); }
  S.hide = neu;
  try { localStorage.setItem(colKey(), JSON.stringify([...S.hide])); } catch (e) { /* ohne Speicher gilt die Wahl nur für diese Sitzung */ } viewSave();
  renderHead(); renderBody();
};

/* ---- Ablauf ---- */
/* ---- Abgaben (Phasen): Version vormerken, Paket am Stichtag abgeben ---- */
const abgOn = () => PROC.abgaben(S.cfg).length > 0;
const abIdx = key => Math.max(0, PROC.abgaben(S.cfg).findIndex(a => a.key === key)) % 4;
const abChip = a => '<span class="ab ab' + abIdx(a.key) + '">' + esc(a.name) + '</span>';
const abDay = a => a.done ? String(a.done.value || "").slice(1, 9) : PROC.dayStamp(a.termin);
/* «Version 7 → V1»: unsere Version und die Version der Kopie beim Empfänger */
const abZielV = (r, e) => { const z = PROC.zielRev(PROC.zielStand(r, e)) || PROC.zielRev(e); return z ? ' <span class="abz" title="Unsere ' + esc(abVer(r, e.versionId, e.stage)) + ' liegt beim Empfänger als Version ' + VNR(z) + '">beim Empfänger V' + VNR(z) + '</span>' : ''; };
const abZiel = (r, e) => abVer(r, e.versionId, e.stage) + abZielV(r, e);
const dayDate = d => new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)).getTime();
const abVer = (r, f, key) => verLbl(r, f, r.revOf ? r.revOf(f) : null, key);
const isCurF = (r, f) => (r.fassungen || []).includes(f);
/* Datum der Freigabe einer vorgemerkten Version (aktuelle Version: echtes Freigabedatum) */
const pinTs = (r, a) => isCurF(r, a.pin.f) && r.rel && r.rel.cur && !PROC.eventsOf(r).some(e => e.type === "asub" && isCurF(r, e.versionId)) ? r.rel.ts : a.pin.ts;
/* Freigegebene Versionen eines Dokuments, je Version der letzte Eintrag – nur solche, die alle Stufen dieser Abgabe durchlaufen haben */
function abCands(r, a) { const m = new Map(), okFor = e => a.cands.includes(e); for (const e of a.cands) if (okFor(e)) m.set(isCurF(r, e.versionId) ? "cur" : e.versionId, e); return [...m.values()].sort((x, y) => y.ts - x.ts); }
const abName = key => (PROC.abgaben(S.cfg).find(a => a.key === key) || {}).name || "Abgabe";
/* Eine Abgabe ist für ein Dokument erst «an der Reihe», wenn alle früheren Abgaben abgegeben (oder ausgelassen) sind – oder wenn schon eine Version für sie vorgemerkt, abgegeben oder in Prüfung ist. Vorher zählt das Dokument nicht zu ihrem Paket. */
function abActive(r, a) {
  if (a.done || a.pin) return true;
  const ab = PROC.abgInfo(S.cfg, r); if (!ab) return true;
  if (r.file && !ab.choose && ab.cur && ab.cur.key === a.key) return true;
  return ab.list.slice(0, ab.list.findIndex(x => x.key === a.key)).every(x => x.done || x.skip);
}
const abRunning = (r, a) => { const ab = PROC.abgInfo(S.cfg, r); return !!(r.file && ab && !ab.nicht && !ab.choose && ab.cur && ab.cur.key === a.key && !a.done && !a.pin && !a.skip); };
/* Wer wählt, für welche Abgabe eine neue Version gilt: wer in der ersten Stufe prüft oder die Berechtigung «Abgaben» hat */
function canChoose(r) { if (S.can.kopieren) return true; const st = PROC.docStages(S.cfg, r)[0]; return !!st && PROC.persons(S.cfg, r, st).includes(myId()); }
const needsMyChoice = r => !r.mit && !!r.file && !!(r.proc && r.proc.choose) && canChoose(r);
S.linkNach = new Map();
/* Nach dem Laden und nach jeder Abgabe: Bei welchen abgegebenen Modellen lassen sich Links nachliefern? (liest dafür die Einträge der betroffenen Abgaben) */
async function linkNachScan() {
  if (!abgOn() || !PROC.linkOn(S.cfg)) { S.linkNach = new Map(); return; }
  /* Läuft schon eine Berechnung, wird danach nochmals gerechnet: Es gilt immer der Stand nach der letzten Aktion (keine alte Berechnung überschreibt eine neuere). */
  if (linkNachScan.busy) { linkNachScan.again = true; return; }
  linkNachScan.busy = true;
  try { do { linkNachScan.again = false; const m = await PROC.linksMoeglich(S.cfg, S.rows), neu = new Map(m.map(x => [x.row.n + "|" + x.a.key, x.jetzt.length])), alt = JSON.stringify([...S.linkNach]); S.linkNach = neu; if (JSON.stringify([...neu]) !== alt) { renderAbg(); renderPlan(); } } while (linkNachScan.again); } catch (e) { console.warn("Links nachlieferbar", e); } finally { linkNachScan.busy = false; }
}
const abUeb = (r, done) => PROC.abgUeberholt(S.cfg, r, done);
const linkPill = (r, done) => { if (abUeb(r, done)) return ''; const n = PROC.linkFehl(r, done), k = S.linkNach.get(r.n + "|" + done.stage); return (k ? ' <span class="pill p-ok" title="Für ' + k + (k === 1 ? " fehlenden Link liegt das Dokument" : " fehlende Links liegen die Dokumente") + ' inzwischen beim Empfänger. Im Detailfenster «Links nachliefern …» klicken.">' + k + (k === 1 ? " Link" : " Links") + ' nachlieferbar</span>' : '') + (n ? ' <span class="pill p-wait" title="Im abgegebenen Modell ' + (n === 1 ? 'fehlt noch 1 Link auf ein Dokument' : 'fehlen noch ' + n + ' Links auf Dokumente') + ' (noch nicht abgegeben oder nicht im Modellplan). Im Detailfenster ' + (n === 1 ? 'lässt er' : 'lassen sie') + ' sich nachliefern.">' + n + (n === 1 ? " Link fehlt" : " Links fehlen") + '</span>' : ''); };
const linkOpen = r => !r.mit && ((PROC.abgInfo(S.cfg, r) || {}).list || []).some(a => a.done && !abUeb(r, a.done) && (PROC.linkFehl(r, a.done) || S.linkNach.has(r.n + "|" + a.key)));
/* Liegt beim Empfänger eine neuere Version der Datei, als wir abgegeben haben? (aus der Dateiliste, ohne Nachladen; bei mehreren gleichnamigen Dateien im Zielordner keine Aussage) */
function fremdPill(r, a) {
  /* Verglichen wird mit der höchsten Version, die wir je dorthin geschrieben haben (auch für eine spätere Abgabe); der Hinweis steht nur bei der neusten Abgabe */
  if (abUeb(r, a.done)) return '';
  const rec = Math.max(PROC.zielRev(PROC.zielStand(r, a.done)) || 0, PROC.zielRevMax(S.cfg, r, a.zielOrdnerId)), fo = (TC.folders || []).find(f => f.id === a.zielOrdnerId); if (!rec || !fo || !r.file) return '';
  const c = (TC.lastFiles || []).filter(f => f.name.toLowerCase() === r.file.name.toLowerCase() && (f.path || "").startsWith(fo.path)); if (c.length !== 1 || !(c[0].revision > rec)) return '';
  return ' <span class="pill p-bad" title="Beim Empfänger liegt Version ' + VNR(c[0].revision) + ', abgegeben wurde zuletzt Version ' + VNR(rec) + '. Die neuere Version wurde von Hand hochgeladen oder ersetzt.">Version ohne Abgabe</span>';
}
/* at: Zeitpunkt der Vormerkung bzw. Abgabe. Es zählen nur Übersteuerungen im selben Prüfdurchlauf: Wurde dieselbe Version später für eine weitere Abgabe nochmals eingereicht
   und dort übersteuert, betrifft das die frühere, ordentlich geprüfte Abgabe nicht. */
const ovrPill = (r, f, at) => { const cur = isCurF(r, f), same = e => e.versionId === f || (cur && isCurF(r, e.versionId)), evs = PROC.eventsOf(r); let l = evs.filter(e => e.type === "ovr" && same(e));
  if (at != null) { const subs = evs.filter(e => (e.type === "asub" || e.type === "afor") && same(e)).map(e => e.ts), since = Math.max(0, ...subs.filter(t => t <= at)), until = Math.min(Infinity, ...subs.filter(t => t > at)); l = l.filter(e => e.ts > since && e.ts < until); }
  const o = l.pop(); return o ? ' <span class="pill p-wait" title="Diese Version wurde am ' + fmtDate(o.ts) + ' von ' + esc(shortName(o.user)) + ' übersteuert (ohne vollständige Prüfung). Grund und Bemerkung stehen im Verlauf.">übersteuert</span>' : ''; };
/* kurz = in der Spalte der Abgabe auf der Zeile der Version: ohne Versionsnummer und ohne Termin (beides steht schon in der Zeile bzw. in der Termin-Spalte) */
function abLine(r, a, kurz) {
  const tm = kurz ? '' : ' · ' + abTermin(a);
  if (abIsBusy(r, a.key)) return abBusyTxt;
  /* Bestand: vor der Einführung abgegeben – grau, ohne Nachweis der Extension */
  if (a.done && a.done.bestand) return (kurz ? '' : abVer(r, a.done.versionId) + ' · ') + '<span class="abbest" title="' + esc("Als Bestand übernommen von " + shortName(a.done.user) + " am " + fmtDate(a.done.ts) + ". Die Abgabe selbst ist nicht in der Extension belegt.") + '">abgegeben (Bestand) · vor ' + esc(PROC.bestDatum(a.done.bestand) || "Einführung") + '</span>';
  if (a.vorBest && !a.done) return '<span class="mut" title="Das Dokument wurde vor der Einführung für eine spätere Abgabe abgegeben (Bestand). Diese frühere Abgabe gilt damit als erledigt.">erledigt (Bestand)</span>';
  if (!a.done && !a.pin && (PROC.abgInfo(S.cfg, r) || {}).nicht) return '<span class="mut">–</span>';
  if (a.done) { const mk = PROC.abgMerk(a.done), ub = abUeb(r, a.done);
    return (kurz ? '' : abVer(r, a.done.versionId, a.key) + ' · ') + '<span class="abok">abgegeben ' + fmtDate(a.done.ts) + '</span>' + abZielV(r, a.done) + (mk.includes("n") ? ' <span class="mut small" title="Die Kopie lag schon beim Empfänger; der Eintrag wurde nachträglich geschrieben.">nachgetragen</span>' : '') + (mk.includes("e") ? ' <span class="mut small" title="Diese Version hat eine frühere Abgabe für «' + esc(a.name) + '» ersetzt.">Ersatz</span>' : '') + ovrPill(r, a.done.versionId, a.done.ts) + linkPill(r, a.done) + fremdPill(r, a) +
      (!kurz && ub ? ' <span class="mut small">· überholt durch «' + esc(ub.name) + '»</span>' : ''); }
  if (a.skip) return '<span class="mut">ausgelassen</span>';
  if (a.pin) return (kurz ? '<span class="abok">vorgemerkt</span>' : abVer(r, a.pin.f) + ' · vorgemerkt' + (a.terminFehlt ? '' : ' für ' + fmtDate(a.termin))) + ovrPill(r, a.pin.f, a.pin.ts) + (kurz ? '' : abTf(a));
  if (a.ersetzt && abRunning(r, a)) return 'in Prüfung · ersetzt ' + abVer(r, a.ersetzt.f) + tm;
  if (abRunning(r, a)) { const st = r.proc.status; return (st === "rejected" ? '<span class="abbad">zurückgewiesen</span>' : st === "released" ? 'freigegeben' : st === "unassigned" ? '<span class="abw">niemand zugewiesen</span>' : 'in Prüfung') + tm; }
  if (!abActive(r, a)) { const ab = PROC.abgInfo(S.cfg, r), prev = ab.list.slice(0, ab.list.findIndex(x => x.key === a.key)).filter(x => !x.done && !x.skip).pop(); return '<span class="mut" title="Das Dokument kommt erst in dieses Paket, wenn «' + esc(prev ? prev.name : "") + '» abgegeben ist">folgt nach «' + esc(prev ? prev.name : "") + '»' + tm + '</span>'; }
  return '<span class="mut">offen' + tm + '</span>';
}
function abCell(r) {
  const ab = PROC.abgInfo(S.cfg, r); if (!ab) return abFree(r).map(e => '<div class="abl">' + abChip({ key: e.stage, name: abName(e.stage) }) + ' ' + abZiel(r, e) + ' · <span class="abok">abgegeben ' + fmtDate(e.ts) + '</span>' + ovrPill(r, e.versionId, e.ts) + '</div>').join("") || '<span class="mut">–</span>';
  return ab.list.map(a => '<div class="abl">' + abChip(a) + ' ' + abLine(r, a) + '</div>').join("");
}
const abPre = r => abgOn() && r.proc && r.proc.abg && r.proc.status !== "none" ? abChip(r.proc.abg) + ' ' : '';
/* Pakete: gleiche Abgabe und gleicher Stichtag */
function abgPacks() {
  const m = new Map();
  for (const r of S.rows) { if (r.mit) continue; const ab = PROC.abgInfo(S.cfg, r); if (!ab) continue;
    for (const a of ab.list) { if (!abActive(r, a)) continue; if (a.terminFehlt && !a.done) continue; /* Termin fehlt im Modellplan: kein Paket, bis er wieder eingetragen ist */ if (ab.nicht && !a.done && !a.pin) continue; /* «nicht übernehmen» zählt in keinem Paket */ const d = abDay(a), k = a.key + "|" + d; if (!m.has(k)) m.set(k, { id: k, key: a.key, name: a.name, day: d, ts: dayDate(d), zielOrdnerId: a.zielOrdnerId, items: [] }); m.get(k).items.push({ r, a }); } }
  const list = [...m.values()];
  for (const p of list) { const act = p.items.filter(x => !x.a.skip || x.a.done);
    p.total = act.length; p.done = act.filter(x => x.a.done); p.ready = act.filter(x => !x.a.done && x.a.pin); p.miss = act.filter(x => !x.a.done && !x.a.pin); p.closed = p.done.length > 0; }
  return list.sort((x, y) => (x.closed && !x.ready.length && !x.miss.length ? 1 : 0) - (y.closed && !y.ready.length && !y.miss.length ? 1 : 0) || x.ts - y.ts);
}
S.abOpen = {};
/* Dokumente ohne Abgabe-Termin: einzeln abgegeben (je Abgabe der letzte Eintrag) */
function abFree(r) { const m = new Map(); for (const e of PROC.eventsOf(r)) if (e.type === "adone" && PROC.abgaben(S.cfg).some(a => a.key === e.stage)) m.set(e.stage, e); return [...m.values()]; }
const abFreeRows = () => S.rows.filter(r => !r.mit && !PROC.abgInfo(S.cfg, r));
/* Abgeben geschieht im Reiter «Abgaben»: je Paket (gleiche Abgabe, gleicher Termin) eine Karte mit Stand und einem Knopf zum Abgeben. In «Alle Dokumente» steht dafür nur eine ruhige Zeile
   mit dem Weg dorthin (#abBar). Die frühere Paket-Ansicht in der Liste (S.abgF) gibt es nicht mehr; S.abgF bleibt leer. */
const abToday = () => dayDate(PROC.dayStamp(Date.now()));
const abPack = () => null, abRowCtl = () => null; /* Reste der Paket-Ansicht: renderBody und renderPlan fragen sie noch ab */
const abFolder = id => ((TC.folders || []).find(f => f.id === id) || {}).path || "";
/* Bereite Dokumente sind angekreuzt; S.abUnsel hält, was jemand abgewählt hat (Paket#Zeile) */
S.abUnsel = new Set();
function renderAbg() {
  const tb = document.querySelector('.tabs [data-tab=abg]'), on = abgOn() && !!S.plan;
  S.abgF = ""; $("abDue").hidden = true;
  if (tb) tb.hidden = !on;
  if (!on) { S.packs = []; $("abBar").hidden = true; badge("nAbg", 0); if (tb && tb.classList.contains("on")) showTab("plan"); return; }
  S.packs = abgPacks();
  const okSel = new Set(S.packs.flatMap(p => p.ready.map(x => p.id + "#" + x.r.n))); for (const k of [...S.abUnsel]) if (!okSel.has(k)) S.abUnsel.delete(k);
  renderAbBar(); renderAbgTab();
}
/* «Alle Dokumente»: eine graue Zeile, sobald etwas bereit ist (nur mit der Berechtigung «Abgaben»); «Abgeben ›» wechselt in den Reiter «Abgaben» */
function renderAbBar() {
  const bar = $("abBar"), nb = abBereit().length, nf = abFreiBereit().length; bar.className = "abhint";
  if (!S.can.kopieren || !abgOn() || !(nb + nf)) { bar.hidden = true; bar.innerHTML = ""; return; }
  const today = abToday(), packs = S.packs || [], due = packs.filter(p => p.ready.length && p.ts <= today), first = due[0] || packs.find(p => p.ready.length), nd = due.reduce((s, p) => s + p.ready.length, 0);
  const txt = due.length === 1 ? esc(due[0].name) + ' fällig: ' + nd + ' bereit' : due.length > 1 ? due.length + ' Abgaben fällig: ' + nd + ' bereit' : (nb + nf) + (nb + nf === 1 ? ' Dokument' : ' Dokumente') + ' bereit zum Abgeben';
  bar.hidden = false; bar.innerHTML = '<span>' + txt + '</span> · <button class="lk" id="abGoTab" data-pack="' + esc(first ? first.id : "frei") + '">Abgeben ›</button>';
}
/* In den Reiter «Abgaben» wechseln und ein Paket aufklappen */
function abZeige(id) {
  if (id) S.abOpen[id] = true; showTab("abg"); renderAbgTab();
  const k = id && [...$("abgBox").querySelectorAll("[data-pack]")].find(x => x.dataset.pack === id); if (k && k.scrollIntoView) k.scrollIntoView({ block: "nearest" });
}
/* Stand eines Dokuments im Paket, das (noch) nicht bereit ist: kurz, mit Grund */
function abGrund(r, a) {
  if (a.skip) return { t: '<span class="mut">aus dem Paket genommen</span>', k: "aus" };
  if (!r.file) return { t: '<span class="abw">nicht geliefert</span>', k: "nicht" };
  const p = r.proc || {};
  if (p.choose) return { t: '<span class="abw">Abgabe wählen</span>', k: "pruef" };
  if (p.abg && p.abg.key !== a.key) { const pa = ((PROC.abgInfo(S.cfg, r) || {}).list || []).find(x => x.key === p.abg.key);
    /* die aktuelle Version ist schon für eine frühere Abgabe abgegeben: für diese braucht es eine neue Version */
    return pa && (pa.done || pa.skip) ? { t: '<span class="abw">neue Version fehlt</span>', k: "nicht" } : { t: '<span class="mut">wartet auf «' + esc(p.abg.name) + '»</span>', k: "pruef" }; }
  if (p.status === "running") { const st = p.stages[p.index] || {}, o = (st.persons || []).filter(u => !(st.votes || {})[u]).map(u => u === myId() ? "du" : shortName(u)); return { t: '<span class="abw">' + esc(st.name || "in Prüfung") + '</span>' + (o.length ? ' <span class="mut">· offen: ' + esc(o.join(", ")) + '</span>' : ''), k: "pruef" }; }
  if (p.status === "rejected") return { t: '<span class="abbad">zurückgewiesen</span>', k: "pruef" };
  if (p.status === "unassigned") return { t: '<span class="abw">niemand zugewiesen</span>', k: "pruef" };
  if (p.status === "released") return { t: '<span class="mut">freigegeben, nicht vorgemerkt</span>', k: "pruef" };
  return { t: '<span class="mut">nicht begonnen</span>', k: "pruef" };
}
const abTxtGrund = (r, a) => { const g = document.createElement("span"); g.innerHTML = abGrund(r, a).t; return g.textContent; };
/* Knopf «Prüfen ›», wenn das Dokument auf mich wartet (wie in «Meine Aufgaben»: Modell und Plan direkt im Viewer, sonst Detailfenster) */
const abPruefBtn = r => waitsForMe(r) ? ' <button class="sm ' + (r.art === "Modell" || isPdf(r) ? "go" : "det") + '" data-n="' + r.n + '">Prüfen ›</button>' : '';
const abDatei = r => '<button class="lk det" data-n="' + r.n + '" title="Details öffnen">' + esc(r.datei) + '</button>';
/* Farbbalken: abgegeben · bereit · in Prüfung · nicht geliefert, darunter dieselben Zahlen als Text */
function abSeg(z, ziel) {
  const t = [["done", "abgegeben"], ["rdy", "bereit"], ["pruef", "in Prüfung"], ["nicht", "nicht geliefert"]].filter(x => z[x[0]]), sum = t.reduce((s, x) => s + z[x[0]], 0);
  return '<div class="abseg" role="img" aria-label="' + esc(t.map(x => z[x[0]] + " " + x[1]).join(", ")) + '">' + t.map(x => '<i class="s-' + x[0] + '" style="flex:' + z[x[0]] + '"></i>').join("") + (sum ? '' : '<i class="s-leer" style="flex:1"></i>') + '</div>' +
    '<div class="ableg small">' + t.map(x => '<span><i class="s-' + x[0] + '"></i>' + z[x[0]] + ' ' + x[1] + '</span>').join(" · ") + (ziel !== undefined ? (t.length ? ' · ' : '') + '<span class="mut">' + (ziel ? 'nach ' + esc(ziel) : 'ohne Kopie') + '</span>' : '') + '</div>';
}
const abTage = n => n + (n === 1 ? " Tag" : " Tagen");
function abChipTermin(p) {
  const d = Math.round((p.ts - abToday()) / DAY);
  return d < 0 ? '<span class="pill p-bad">' + (-d) + (d === -1 ? " Tag" : " Tage") + ' überfällig</span>' : d === 0 ? '<span class="pill p-wait">heute fällig</span>' : '<span class="pill ' + (d <= 3 ? "p-wait" : "p-n") + '">in ' + abTage(d) + '</span>';
}
const abListeBtn = (zielId, n) => zielId && n ? '<button class="sm abq" data-abliste="' + esc(zielId) + '" title="Die Abgabeliste (PDF) im Zielordner öffnen. Sie nennt alle Abgaben an diesen Ordner.">Abgabeliste</button>' : '';
/* Dokumente eines Pakets: bereite angekreuzt, offene mit Grund, abgegebene grau */
function abPackListe(p, can) {
  const zeile = (cb, x, ver, st, akt, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td class="abcbx">' + cb + '</td><td class="abdn">' + abDatei(x.r) + '</td><td class="nw mut">' + ver + '</td><td>' + st + '</td><td class="nw act">' + (akt || '') + '</td></tr>';
  const rdy = p.ready.map(x => { const k = p.id + "#" + x.r.n, busy = abIsBusy(x.r, x.a.key);
      return zeile(can && !busy ? '<input type="checkbox" data-abx="' + esc(k) + '"' + (S.abUnsel.has(k) ? '' : ' checked') + ' aria-label="' + esc(x.r.datei) + ' abgeben">' : '', x, esc(abVer(x.r, x.a.pin.f)), busy ? abBusyTxt : '<span class="abok">bereit</span>' + ovrPill(x.r, x.a.pin.f, x.a.pin.ts), ''); }),
    off = p.miss.map(x => zeile('', x, x.r.file ? esc(revTxt(x.r.rev)) : '', abGrund(x.r, x.a).t, abPruefBtn(x.r))),
    dn = p.done.slice().sort((x, y) => y.a.done.ts - x.a.done.ts).map(x => zeile('', x, esc(abVer(x.r, x.a.done.versionId, x.a.key)), x.a.done.bestand ? 'abgegeben (Bestand)' : 'abgegeben ' + fmtDate(x.a.done.ts) + ' · ' + esc(shortName(x.a.done.user)), '', 'abdone')),
    aus = p.items.filter(x => x.a.skip && !x.a.done).map(x => zeile('', x, '', abGrund(x.r, x.a).t, '', 'abdone'));
  return '<table class="abdl">' + rdy.concat(off, dn, aus).join("") + '</table>';
}
/* Ohne Termin im Modellplan: Dokumente werden einzeln abgegeben («Abgeben für …»: die Abgabe wird im Fenster gewählt) */
function abFreiKarte(free, can) {
  const offen = r => !(r.file && r.proc && r.proc.status === "released" && !abFree(r).some(e => isCurF(r, e.versionId)));
  const z = { done: 0, rdy: 0, pruef: 0, nicht: 0 }, rows = free.map(r => { const fr = abFree(r), cur = fr.find(e => isCurF(r, e.versionId)), k = !r.file ? "nicht" : cur ? "done" : !offen(r) ? "rdy" : fr.length ? "done" : "pruef"; z[k]++; return { r, fr, cur, k }; });
  const ord = { rdy: 0, pruef: 1, nicht: 2, done: 3 }; rows.sort((x, y) => ord[x.k] - ord[y.k]);
  const auf = !!S.abOpen.frei, busy = r => abIsBusy(r, null);
  const li = rows.map(({ r, fr, k }) => '<tr' + (k === "done" ? ' class="abdone"' : '') + '><td class="abcbx"></td><td class="abdn">' + abDatei(r) + '</td><td class="nw mut">' + (r.file ? esc(revTxt(r.rev)) : '') + '</td><td>' +
    (busy(r) ? abBusyTxt : k === "rdy" ? '<span class="abok">bereit</span>' : k === "done" ? fr.map(e => esc(abName(e.stage)) + ' ' + fmtDate(e.ts) + ' · ' + esc(shortName(e.user))).join(", ") : k === "nicht" ? '<span class="abw">nicht geliefert</span>' : (r.proc && r.proc.status === "running" ? '<span class="abw">' + esc((r.proc.stages[r.proc.index] || {}).name || "in Prüfung") + '</span>' : r.proc && r.proc.status === "rejected" ? '<span class="abbad">zurückgewiesen</span>' : '<span class="mut">offen</span>')) +
    (k === "done" && r.file && !offen(r) ? ' · <span class="abok">neue Version bereit</span>' : '') + '</td><td class="nw act">' + (can && !busy(r) && !offen(r) ? '<button class="sm" data-abfree="' + r.n + '"' + (abDis() || ' title="Im Fenster wählen, für welche Abgabe abgegeben wird"') + '>Abgeben für …</button>' : abPruefBtn(r)) + '</td></tr>').join("");
  return '<div class="abk" data-pack="frei"><div class="abkh"><b>Ohne Termin</b> <span class="pill p-n">einzeln abgeben</span></div>' + abSeg(z) +
    '<button class="lk abtog" data-abopen="frei" aria-expanded="' + auf + '">' + (auf ? "▾" : "▸") + ' Dokumente (' + free.length + ')</button>' + (auf ? '<p class="small mut" style="margin:4px 0">Für diese Dokumente steht im Modellplan bei keiner Abgabe ein Termin. Abgegeben wird einzeln; die Abgabe wählst du im Fenster.</p><table class="abdl">' + li + '</table>' : '') + '</div>';
}
function renderAbgTab() {
  const box = $("abgBox"); if (!box) return;
  const can = !!S.can.kopieren, packs = S.packs || [], fin = p => p.done.length && !p.ready.length && !p.miss.length, akt = packs.filter(p => p.total && !fin(p)).sort((x, y) => x.ts - y.ts), fertig = packs.filter(fin).sort((x, y) => y.ts - x.ts);
  const free = abFreeRows(), nFrei = abFreiBereit().length, busy = S.abBusy.size > 0;
  badge("nAbg", can ? akt.filter(p => p.ready.length).length + (nFrei ? 1 : 0) : 0);
  if (!akt.length && !fertig.length && !free.length) { box.innerHTML = '<p class="mut">Im Modellplan steht noch für keine Abgabe ein Termin.</p>'; return; }
  const karte = p => {
    const auf = !!S.abOpen[p.id], sel = can ? p.ready.filter(x => !S.abUnsel.has(p.id + "#" + x.r.n) && !abIsBusy(x.r, x.a.key)).length : 0, last = p.done.slice().sort((x, y) => y.a.done.ts - x.a.done.ts)[0];
    const z = { done: p.done.length, rdy: p.ready.length, pruef: 0, nicht: 0 }; for (const x of p.miss) z[abGrund(x.r, x.a).k === "nicht" ? "nicht" : "pruef"]++;
    return '<div class="abk' + (p.ts <= abToday() ? " due" : "") + '" data-pack="' + esc(p.id) + '"><div class="abkh"><b>' + esc(p.name) + ' · ' + fmtDate(p.ts) + '</b> ' + abChipTermin(p) + '<span class="sp"></span>' + abListeBtn(p.zielOrdnerId, last) +
      (sel ? '<button class="pri" data-abgo="' + esc(p.id) + '"' + (busy || PROC.einrichtung ? abDis() : '') + '>' + sel + ' abgeben …</button>' : '') + '</div>' + abSeg(z, abFolder(p.zielOrdnerId)) +
      '<button class="lk abtog" data-abopen="' + esc(p.id) + '" aria-expanded="' + auf + '">' + (auf ? "▾" : "▸") + ' Dokumente (' + p.items.length + ')</button>' + (auf ? abPackListe(p, can) : '') + '</div>';
  };
  const fz = p => { const last = p.done.slice().sort((x, y) => y.a.done.ts - x.a.done.ts)[0], auf = !!S.abOpen[p.id];
    return '<div class="abfz" data-pack="' + esc(p.id) + '"><div class="abkh"><b>' + esc(p.name) + ' · ' + fmtDate(p.ts) + '</b> <span class="mut small">' + p.done.length + (p.done.length === 1 ? " Dokument" : " Dokumente") + ' · abgegeben ' + fmtDate(last.a.done.ts) + ' von ' + esc(shortName(last.a.done.user)) + '</span><span class="sp"></span>' + abListeBtn(p.zielOrdnerId, last) +
      '<button class="lk abtog" data-abopen="' + esc(p.id) + '" aria-expanded="' + auf + '">' + (auf ? "▾" : "▸") + ' Dokumente</button></div>' + (auf ? abPackListe(p, false) : '') + '</div>'; };
  box.innerHTML = (can ? '' : '<p class="small mut">Abgeben kann, wer die Berechtigung «Abgaben» hat.</p>') + akt.map(karte).join("") + (free.length ? abFreiKarte(free, can) : '') +
    (fertig.length ? '<details class="abfin"' + (S.abFinOpen ? ' open' : '') + '><summary>Abgegeben (' + fertig.length + (fertig.length === 1 ? ' Paket' : ' Pakete') + ')</summary>' + fertig.map(fz).join("") + '</details>' : '') +
    (!akt.length && !free.length ? '<p class="mut">Alles ist abgegeben.</p>' : '');
}
/* Abgabeliste (PDF) im Zielordner öffnen: Sie liegt dort unter festem Namen und nennt alle Abgaben an diesen Ordner */
async function abListeOeffnen(zielId) {
  let f = null; try { f = (await TC.items(zielId) || []).find(i => i.type !== "FOLDER" && i.name === PROC.LISTE); } catch (e) { console.warn("Abgabeliste suchen", e); }
  if (!f) return toast("Im Zielordner liegt noch keine Abgabeliste. Sie wird nach dem Abgeben im Hintergrund geschrieben.");
  return open3d({ id: f.id, versionId: f.versionId, name: f.name });
}
$("abgBox").addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  try {
    if (t.dataset.abopen) { S.abOpen[t.dataset.abopen] = !S.abOpen[t.dataset.abopen]; renderAbgTab(); const b = [...$("abgBox").querySelectorAll("[data-abopen]")].find(x => x.dataset.abopen === t.dataset.abopen); if (b) b.focus(); return; }
    if (t.dataset.abliste) return await abListeOeffnen(t.dataset.abliste);
    if (t.dataset.abfree) return await abFreeFlow(S.rows.find(x => x.n === +t.dataset.abfree));
    if (t.dataset.abgo) { const p = (S.packs || []).find(x => x.id === t.dataset.abgo); if (!p) return; const ns = p.ready.filter(x => !S.abUnsel.has(p.id + "#" + x.r.n)).map(x => x.r.n); if (ns.length) await abGo(p.id, ns); }
  } catch (err) { fail(err); }
});
$("abgBox").addEventListener("change", e => { const k = e.target.dataset.abx; if (!k) return; e.target.checked ? S.abUnsel.delete(k) : S.abUnsel.add(k); renderAbgTab(); const c = [...$("abgBox").querySelectorAll("[data-abx]")].find(x => x.dataset.abx === k); if (c) c.focus(); });
$("abgBox").addEventListener("toggle", e => { if (e.target.classList && e.target.classList.contains("abfin")) S.abFinOpen = e.target.open; }, true);
$("abBar").addEventListener("click", e => { const t = e.target.closest("#abGoTab"); if (t) abZeige(t.dataset.pack); });
const abgMatch = () => true;
function abRefresh() { setTimeout(linkNachScan, 50); CLASHSTATE.laden(S.rows).then(n => { if (n) renderPlan(); }).catch(e => console.warn(e)); /* Inhalt neuer Kollisionsprüfungen nachladen (für «veraltet») */ for (const r of S.rows) { if (!r.mit) r.proc = PROC.state(S.cfg, r); } PLAN.linkProc(S.rows); for (const r of S.rows) revInfo(r); renderAbg(); renderPlan(); renderMine(); }
/* Andere freigegebene Version für eine Abgabe vormerken (nichts wird automatisch ersetzt) */
function pinDlg(r, a) {
  return new Promise(res => {
    const d = document.createElement("dialog"), cands = abCands(r, a), curRel = cands.some(e => isCurF(r, e.versionId));
    const opt = (e, dis, txt) => { const on = e && a.pin && (a.pin.f === e.versionId || (isCurF(r, a.pin.f) && isCurF(r, e.versionId))); return '<label class="abopt' + (on ? " on" : "") + (dis ? " dis" : "") + '"><input type="radio" name="abv" value="' + esc(e ? e.versionId : "") + '"' + (on ? " checked" : "") + (dis ? " disabled" : "") + '> <b>' + (e ? abVer(r, e.versionId) : "Version " + VNR(r.rev)) + '</b> <span>· ' + txt + '</span>' + (on ? '<span class="pill p-n">vorgemerkt</span>' : '') + '</label>'; };
    d.innerHTML = '<h2 style="margin-top:0">Version für «' + esc(a.name) + ' · ' + fmtDate(a.termin) + '» vormerken</h2><p class="mut small">' + esc(r.datei) + ' · zur Wahl stehen nur freigegebene Versionen</p>' +
      (!curRel && r.file ? opt(null, true, esc(r.proc.abg ? r.proc.abg.name + ", " : "") + (r.proc.status === "running" ? "in " + esc(r.proc.stages[r.proc.index].name) : "noch nicht freigegeben")) : "") +
      cands.map(e => opt(e, false, 'freigegeben für ' + esc(abName(e.stage)) + ' am ' + fmtDate(e.ts))).join("") +
      '<div class="btns"><button class="pri" id="pvOk">Vormerken</button><button id="pvNo">Abbrechen</button><span class="mut small">Der Tausch steht im Verlauf.</span></div>';
    document.body.appendChild(d);
    const done = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#pvOk").onclick = () => { const c = d.querySelector("input[name=abv]:checked"); done(c && c.value ? c.value : null); };
    d.querySelector("#pvNo").onclick = () => done(null); d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
    d.showModal();
  });
}
async function abPinFlow(r, key, los) {
  const a = PROC.abgInfo(S.cfg, r).list.find(x => x.key === key), f = await pinDlg(r, a);
  if (!f || (a.pin && (a.pin.f === f || (isCurF(r, a.pin.f) && isCurF(r, f))))) return false;
  if (los) los(); await PROC.abgPin(r, key, f); abRefresh(); toast(abVer(r, f) + " ist für «" + a.name + "» vorgemerkt."); return true;
}
/* Vor dem Abgeben eines Modells: Welche Dokumente, die das Modell nennt, liegen noch nicht beim Empfänger? Gibt den Warnblock zurück (leer, wenn alles da ist). */
async function abDocWarn(items, mit) {
  const out = { html: "", add: [] }; if (typeof IFCLINKS === "undefined") return out; const w = []; let i = 0; const l = items.slice(0, 15), seen = new Set();
  for (const x of l) { $("sub").textContent = "Prüfe die Dokumente der Modelle… " + (++i) + " von " + l.length;
    try { const v = await PROC.linkVorschau(S.cfg, x.r, x.a, mit); if (!v || !v.fehlend.length) continue;
      /* Fehlende Dokumente, die schon freigegeben und für denselben Empfänger vorgemerkt sind, werden gleich mit abgegeben */
      const zeile = f => { const ab = f.row && PROC.abgInfo(S.cfg, f.row), ok = y => y.pin && !y.done && !y.skip && y.zielOrdnerId === x.a.zielOrdnerId, b = ab && (ab.list.find(y => y.key === x.a.key && ok(y)) || ab.list.find(ok));
        if (b) { if (!seen.has(f.row.n)) { seen.add(f.row.n); out.add.push({ r: f.row, a: b, zumModell: x.r.datei }); } return '<li>' + esc(f.name) + ' – <b class="abok">wird mit abgegeben</b> (' + esc(b.name) + ')</li>'; }
        return '<li>' + esc(f.name) + ' – ' + esc(f.stand) + '</li>'; };
      const li = v.fehlend.slice(0, 12).map(zeile); v.fehlend.slice(12).forEach(zeile);
      w.push('<li><b>' + esc(x.r.datei) + '</b>: ' + v.fehlend.length + ' von ' + v.gesamt + (v.fehlend.length === 1 ? ' Dokument liegt' : ' Dokumenten liegen') + ' noch nicht beim Empfänger<ul>' + li.join("") + (v.fehlend.length > 12 ? '<li>…</li>' : '') + '</ul></li>'); } catch (e) { console.warn("Vorschau der Dokumente", e); } }
  subStd();
  if (w.length) out.html = '<div class="hint abwarn"><b>Dokumente zum Modell</b><ul class="small" style="margin:4px 0">' + w.join("") + '</ul><span class="small">' + (out.add.length ? '<b>' + out.add.length + (out.add.length === 1 ? ' Dokument wird' : ' Dokumente werden') + ' zuerst mit abgegeben</b>, damit die Links im Modell stimmen. ' : '') + 'Was noch nicht freigegeben ist, kann nicht mit abgegeben werden; der Link dazu fehlt dann im Modell und lässt sich später nachliefern.</span></div>';
  return out;
}
/* Dokumente, die zu einem Modell gehören, vor dem Modell abgeben (für «Übersteuern» und «ohne Termin») */
async function abMit(add) { let n = 0; for (const x of add) { try { const a = ((PROC.abgInfo(S.cfg, x.r) || {}).list || []).find(y => y.key === x.a.key); if (a && a.pin && !a.done && !a.skip) { await PROC.abgeben(S.cfg, x.r, a); n++; } } catch (e) { console.warn("Dokument zum Modell nicht abgegeben", x.r.datei, e); } } return n; }
/* Offene Bemerkungen auf den Plänen (Planfenster): Hinweis vor dem Abgeben, blockiert nicht. Bemerkungen gehen nie mit. */
async function abBemWarn(items) {
  if (typeof PLANMARK === "undefined") return ""; const l = items.filter(x => /\.pdf$/i.test((x.r.file || {}).name || "") && x.a.pin && isCurF(x.r, x.a.pin.f)).slice(0, 40), w = [];
  await Promise.all(l.map(async x => { try { const n = await PLANMARK.offen(x.r); if (n) w.push('<li><b>' + esc(x.r.datei) + '</b>: ' + n + (n === 1 ? ' offene Bemerkung' : ' offene Bemerkungen') + '</li>'); } catch (e) { console.warn("Bemerkungen", e); } }));
  return w.length ? '<div class="hint abwarn"><b>Offene Bemerkungen auf dem Plan</b><ul class="small" style="margin:4px 0">' + w.sort().join("") + '</ul><span class="small">Du kannst trotzdem abgeben. Die Bemerkungen gehen nicht mit; der Empfänger erhält die unveränderte Datei.</span></div>' : "";
}
/* Kollisionsprüfung vor dem Abgeben (blockiert nicht). Fehlt die Pflicht-Kollisionsprüfung, steht das als eigene Warnung da; offen oder veraltet als Hinweis.
   Nur, wenn die Kollisionsprüfung im Projekt eingeschaltet ist. items: [{ r, a }] mit a.pin.f = Version, die abgegeben wird. */
function clashPflichtFehlt(r, f, stufen) {
  if (typeof CLASHSTATE === "undefined" || !PROC.viewerOn(S.cfg, "clash") || !r || !r.file || (r.art || "Modell") !== "Modell") return null;
  /* stufen: Stufen des Durchlaufs bzw. der Abgabe – gehört die Pflicht-Stufe nicht dazu (z. B. Vorabzug nur mit Eigenprüfung), ist die Kollisionsprüfung dafür keine Pflicht */
  let P = null; try { P = CLASHSTATE.pflicht(S.cfg, r); if (!P || !CLASHSTATE.hatRegeln(S.cfg, r) || (stufen && stufen.length && !stufen.includes(P.key))) return null; const alt = f && !isCurF(r, f), z = CLASHSTATE.zustand(S.cfg, r, S.rows, alt ? { fassungen: [f] } : null); return z.last ? null : P; } catch (e) { console.warn("Pflicht-Kollisionsprüfung", e); return null; }
}
/* Veraltete Begleitdateien: DWG oder ABS sind älter als das PDF (Hauptdatei) und gingen sonst ohne Hinweis mit derselben Kennung hinaus. Warnt nur, sperrt nicht.
   Gilt, wenn die aktuelle Version abgegeben wird (nur dann gehen Begleitdateien mit) und älter heisst: mehr als 30 Minuten vor der Hauptdatei hochgeladen. */
function abBegleitWarn(items) {
  const l = [];
  for (const x of items) { const r = x.r, f = r.file, pin = x.a && x.a.pin; if (!f || r.mit || !(r.begleit || []).length || !pin || !isCurF(r, pin.f)) continue;
    const t = Date.parse(f.modifiedOn), alt = r.begleit.filter(b => Date.parse(b.modifiedOn) < t - 30 * 60000); if (!isFinite(t) || !alt.length) continue;
    const ex = [...new Set(alt.map(b => PLAN.ext(b.name).toUpperCase()))], hx = PLAN.ext(f.name).toUpperCase(), d = Math.max(...alt.map(b => Date.parse(b.modifiedOn)));
    l.push('<li><b>' + esc(r.datei) + '</b>: ' + esc(ex.join(" und ") + (ex.length === 1 ? " ist" : " sind") + " älter als das " + hx + " (" + fmtDate(d) + ", " + hx + " vom " + fmtDate(t) + ")") + '</li>'); }
  return l.length ? '<div class="hint abwarn begwarn"><b>Begleitdateien älter als das ' + (l.length === 1 ? 'Dokument' : 'jeweilige Dokument') + '</b><ul class="small" style="margin:4px 0">' + l.join("") + '</ul><span class="small">Sie gehen trotzdem mit und tragen dieselbe Kennung. Du kannst abgeben – oder zuerst die neuen Dateien hochladen.</span></div>' : "";
}
function abClashWarn(items) {
  if (typeof CLASHSTATE === "undefined" || !CLASHSTATE.abgabeHinweis || !PROC.viewerOn(S.cfg, "clash")) return "";
  const w = [], pf = [];
  for (const x of items) { if (!/\.ifc$/i.test((x.r.file || {}).name || x.r.datei || "")) continue;
    try { const P = clashPflichtFehlt(x.r, x.a.pin.f, x.a.stufen); if (P) { pf.push('<li><b>' + esc(x.r.datei) + '</b>: für diese Version gibt es keine abgeschlossene Kollisionsprüfung (Pflicht in «' + esc(P.name) + '»)</li>'); continue; }
      const t = CLASHSTATE.abgabeHinweis(S.cfg, x.r, { rows: S.rows, fassung: x.a.pin.f }); if (t) w.push('<li><b>' + esc(x.r.datei) + '</b>: ' + esc(t) + '</li>'); } catch (e) { console.warn("Hinweis Kollisionsprüfung", e); } }
  return (pf.length ? '<div class="hint abwarn clpf"><b>Pflicht-Kollisionsprüfung fehlt</b><ul class="small" style="margin:4px 0">' + pf.join("") + '</ul><span class="small">Du kannst trotzdem abgeben. Das Modell geht dann ohne Kollisionsprüfung an den Empfänger.</span></div>' : '') +
    (w.length ? '<div class="hint abwarn"><b>Kollisionsprüfung</b><ul class="small" style="margin:4px 0">' + w.join("") + '</ul><span class="small">Du kannst trotzdem abgeben.</span></div>' : '');
}
/* Eine Liste abgeben: Sperre gegen gleichzeitiges Abgeben, Dokumente gleichzeitig (höchstens vier aufs Mal), Modelle danach einzeln (ihre Links brauchen die schon abgegebenen Dokumente), Abgabeliste je Zielordner */
async function abRun(list, step) {
  let ok = 0, dup = 0, gesperrt = []; const errs = [], say = t => { $("sub").textContent = t; if (step) step(t); }, ziele = new Set(list.map(x => x.a.zielOrdnerId));
  const busy = list.slice(); abBusySet(busy, true);
  try {
  say("Prüfe den aktuellen Stand…");
  try { const sp = await PROC.abgSperre(list); gesperrt = sp.besetzt; list = sp.frei; } catch (e) { console.warn("Sperre beim Abgeben", e); try { await PROC.load(); } catch (e2) { console.warn(e2); } }
  const n = list.length, eins = async x => { say("Gebe ab… " + Math.min(n, ok + dup + errs.length + 1) + " von " + n);
    const a = ((PROC.abgInfo(S.cfg, x.r) || {}).list || []).find(y => y.key === x.a.key);
    if (!a || a.done || a.skip || !a.pin) { dup++; return; }
    try { await PROC.abgeben(S.cfg, x.r, a); ok++; } catch (e) { errs.push(x.r.datei + ": " + e.message); }
    /* Die Zahl «Bereit zum Abgeben» sinkt nach jedem Dokument, nicht erst am Schluss */
    try { renderAbg(); } catch (e) { console.warn(e); } };
  const istIfc = x => /\.ifc$/i.test((x.r.file || {}).name || x.r.datei || ""), doks = list.filter(x => !istIfc(x));
  await Promise.all([0, 1, 2, 3].map(async () => { while (doks.length) await eins(doks.shift()); }));
  for (const x of list.filter(istIfc)) await eins(x);
  say(""); const lt = ok ? await abListe([...ziele]) : "";
  return { ok, dup, errs, gesperrt, lt };
  } finally { subStd(); abBusySet(busy, false); }
}
/* ---- Was jetzt bereit zum Abgeben ist (über alle Pakete; ohne Termin: freigegeben und die aktuelle Version noch nicht abgegeben) ---- */
const abBereit = () => { const seen = new Set(), l = []; for (const p of S.packs || []) for (const x of p.ready) { const k = x.r.n + "|" + x.a.key; if (!seen.has(k)) { seen.add(k); l.push(x); } } return l; };
const abFreiBereit = () => S.can.kopieren ? abFreeRows().filter(r => r.file && r.proc && r.proc.status === "released" && !abFree(r).some(e => isCurF(r, e.versionId))) : [];
/* ns: nur diese Zeilen (einzeln oder Auswahl); ohne ns das ganze Paket bzw. der Rest */
async function abGo(id, ns) {
  const p = (S.packs || []).find(x => x.id === id); if (!p || abBusyStop()) return;
  /* Zuerst Pläne und Listen, dann die Modelle: so sind die Dokumente schon beim Empfänger, wenn die Links ins Modell eingetragen werden */
  const isIfc = x => /\.ifc$/i.test(x.r.file ? x.r.file.name : x.r.datei);
  const list = p.ready.filter(x => !ns || ns.includes(x.r.n)).sort((x, y) => isIfc(x) - isIfc(y)); if (!list.length) return;
  let lkWarn = "";
  if (p.zielOrdnerId && list.some(isIfc)) { const dw = await abDocWarn(list.filter(isIfc), list.flatMap(x => [x.r.datei].concat(x.r.namen || []))); lkWarn = dw.html;
    for (const x of dw.add) if (!list.some(y => y.r === x.r)) list.unshift(x); list.sort((x, y) => isIfc(x) - isIfc(y)); }
  /* Kollisionsprüfung der Modelle: offen, veraltet oder fehlend wird vor dem Abgeben gezeigt (blockiert nicht) */
  lkWarn += abClashWarn(list);
  lkWarn += await abBemWarn(list);
  lkWarn += abBegleitWarn(list);
  /* Kurze Rückfrage: was, wohin, welche Dateien; Warnungen; was offen bleibt (zugeklappt) */
  const fo = abFolder(p.zielOrdnerId), n = list.length, offen = p.ready.filter(x => !list.some(y => y.r === x.r)).map(x => ({ x, g: "nicht angekreuzt" })).concat(p.miss.map(x => ({ x, g: abTxtGrund(x.r, x.a) })));
  const gr = new Map(); for (const o of offen) { const k = o.g === "nicht angekreuzt" ? o.g : abGrund(o.x.r, o.x.a).k === "nicht" ? "nicht geliefert" : /zurückgewiesen/.test(o.g) ? "zurückgewiesen" : "in Prüfung"; gr.set(k, (gr.get(k) || 0) + 1); }
  if (!await confirmDlg((n === 1 ? "1 Dokument" : n + " Dokumente") + " abgeben – " + p.name, '<p class="abdz">' + (fo ? 'Kopie nach «' + esc(fo) + '»' : 'ohne Kopie') + ' · danach gesperrt</p>' +
    '<ul class="abdl1 small">' + list.map(x => '<li>' + esc(x.r.datei) + ' <span class="mut">· ' + esc(abVer(x.r, x.a.pin.f)) + (x.zumModell ? ' · Dokument zum Modell (' + esc(x.a.name) + ')' : '') + '</span></li>').join("") + '</ul>' +
    abBcfWarn(list, true) + lkWarn +
    (offen.length ? '<details class="aboff small"><summary>' + offen.length + (offen.length === 1 ? ' bleibt' : ' bleiben') + ' offen (' + esc([...gr].map(([k, v]) => v + ' ' + k).join(", ")) + ')</summary><ul>' + offen.map(o => '<li>' + esc(o.x.r.datei) + ' <span class="mut">· ' + esc(o.g) + '</span></li>').join("") + '</ul></details>' : ''), n + " abgeben")) return;
  const res = await abRun(list); let ok = res.ok, dup = res.dup; const errs = res.errs, gesperrt = res.gesperrt, lt = res.lt;
  subStd(); abRefresh();
  if (gesperrt.length) dup += gesperrt.length;
  let nl = ""; if (ok && PROC.linkOn(S.cfg)) { try { const m = await PROC.linksMoeglich(S.cfg, S.rows); if (m.length) nl = " Bei " + m.length + (m.length === 1 ? " abgegebenen Modell" : " abgegebenen Modellen") + " lassen sich jetzt Links nachliefern (Spaltenfilter «Abgaben», Wert «Links unvollständig»)."; } catch (e) { console.warn(e); } }
  const dt = lt + nl + (dup ? (dup === 1 ? " 1 Dokument war" : " " + dup + " Dokumente waren") + " inzwischen schon abgegeben oder geändert und " + (dup === 1 ? "wurde" : "wurden") + " übersprungen." : "");
  if (errs.length) { const g = new Map(); for (const e of errs) { const i = e.indexOf(": "), f = e.slice(0, i), m = e.slice(i + 2); g.has(m) ? g.get(m).push(f) : g.set(m, [f]); }
    fail(new Error(ok + " abgegeben, " + errs.length + " nicht. " + [...g].map(([m, f]) => m + " Betroffen: " + f.join(", ") + ".").join(" ") + dt)); } else if (ok) meldung(ok + (ok === 1 ? " Dokument" : " Dokumente") + " abgegeben" + (ok === 1 ? ": «" + (list.find(x => ((PROC.abgInfo(S.cfg, x.r) || {}).list || []).some(y => y.key === x.a.key && y.done)) || list[0]).r.datei + "» für «" + p.name + "»" : " für «" + p.name + "»") + "." + dt); else toast("Nichts abgegeben." + dt);
}
/* Ersatz: eine neuere freigegebene Version für dieselbe Abgabe nochmals abgeben (solange keine spätere Abgabe erfolgt ist). Mit Rückfrage; beim Empfänger entsteht eine neue Version. */
async function abErsatz(r, key, los) {
  if (abBusyStop()) return false;
  try { await PROC.load(); } catch (e) { console.warn(e); }
  const a = ((PROC.abgInfo(S.cfg, r) || {}).list || []).find(x => x.key === key); if (!a || !a.ersatz) { abRefresh(); toast("Ein Ersatz ist hier nicht mehr möglich (inzwischen abgegeben oder geändert)."); return false; }
  const x = { r, a: Object.assign({}, a, { pin: a.ersatz, ersatzFuer: a.done, done: null }) }, fo = ((TC.folders || []).find(f => f.id === a.zielOrdnerId) || {}).path, zv = PROC.zielRev(PROC.zielStand(r, a.done));
  let warn = ""; const istIfc = /\.ifc$/i.test(r.file.name), dw = a.zielOrdnerId && istIfc ? await abDocWarn([x], []) : { html: "", add: [] };
  warn += dw.html + abClashWarn([x]) + abBcfWarn([x]) + await abBemWarn([x]) + abBegleitWarn([x]);
  if (!await confirmDlg("Als Ersatz abgeben: " + a.name, '<p><b>' + esc(abVer(r, a.ersatz.f)) + '</b> von «' + esc(r.datei) + '» wird als <b>Ersatz für «' + esc(a.name) + '»</b> abgegeben' + (fo ? ' und in den Ordner «' + esc(fo) + '» kopiert' : ' (festgehalten, ohne Kopie in einen Ordner)') + '.</p>' +
    '<p class="small">Für «' + esc(a.name) + '» wurde am ' + fmtDate(a.done.ts) + ' schon ' + esc(abVer(r, a.done.versionId, a.key)) + ' abgegeben' + (zv ? ' (beim Empfänger V' + VNR(zv) + ')' : '') + '. ' + (fo ? 'Beim Empfänger entsteht eine <b>neue Version</b> derselben Datei; die bisherige bleibt dort als ältere Version erhalten.' : '') + ' Im Verlauf steht «ersetzt Version ' + VNR(r.revOf ? r.revOf(a.done.versionId) || "?" : "?") + '»; in der Abgabeliste steht bei «' + esc(a.name) + '» das Datum dieser Lieferung.</p>' + warn + '<p class="small mut">Mit «Abbrechen» geschieht nichts.</p>', "Als Ersatz abgeben")) return false;
  if (los) los(); $("sub").textContent = "Gebe ab…"; const busy = [x].concat(dw.add); abBusySet(busy, true);
  try {
  try { const sp = await PROC.abgSperre([x]); if (!sp.frei.length) { abRefresh(); toast("«" + r.datei + "» wird gerade von " + shortName(sp.besetzt[0].von) + " abgegeben."); return false; } } catch (e) { console.warn("Sperre beim Abgeben", e); }
  const a2 = ((PROC.abgInfo(S.cfg, r) || {}).list || []).find(y => y.key === key); if (!a2 || !a2.ersatz || !a2.done || a2.done.ts !== a.done.ts || a2.ersatz.f !== a.ersatz.f) { abRefresh(); toast("Der Stand hat sich inzwischen geändert – es wurde nichts abgegeben."); return false; }
  if (dw.add.length) await abMit(dw.add); await PROC.abgeben(S.cfg, r, x.a);
  } finally { subStd(); abBusySet(busy, false); }
  const lt = await abListe([a.zielOrdnerId]); abRefresh(); const was = revTxt(r.revOf ? r.revOf(a.ersatz.f) : null) + " · als Ersatz für «" + a.name + "» abgegeben";
  meldung("«" + r.datei + "»: " + was + "." + lt); return was + ".";
}
/* Abgabe nachtragen: Die Kopie liegt schon beim Empfänger, der Eintrag fehlt. Schreibt nur den Eintrag – es wird nichts kopiert. */
async function abNachtrag(r, key, los) {
  if (abBusyStop()) return false;
  const a = ((PROC.abgInfo(S.cfg, r) || {}).list || []).find(x => x.key === key), fund = a && PROC.abgNachtragFund(S.cfg, r, a); if (!fund) { toast("Im Ordner des Empfängers wurde keine passende Kopie gefunden."); return false; }
  const k = fund.datei;
  if (!await confirmDlg("Abgabe nachtragen: " + a.name, '<p>Im Ordner «' + esc(k.path || "") + '» liegt eine Kopie von «' + esc(r.datei) + '»' + (k.revision ? ' (dort Version ' + VNR(k.revision) + ', vom ' + fmtDate(k.modifiedOn) + ')' : '') + ' – ' + (fund.art === "inhalt" ? 'mit <b>gleichem Inhalt</b> wie ' + esc(abVer(r, a.pin.f)) : 'geschrieben nach dem Beginn des Abgebens (Modell mit eingetragenen Links)') + '. Im Protokoll fehlt aber der Eintrag zur Abgabe.</p>' +
    '<p>Mit «Nachtragen» wird <b>nur der Eintrag</b> geschrieben: ' + esc(abVer(r, a.pin.f)) + ' gilt danach als für «' + esc(a.name) + '» abgegeben. Es wird <b>nichts kopiert</b>. Im Verlauf steht «nachgetragen».</p><p class="small mut">Begleitdateien (z. B. DWG) werden dabei nicht geprüft.</p>', "Nachtragen")) return false;
  if (los) los(); abBusySet([{ r, a }], true); try { await PROC.abgNachtrag(S.cfg, r, a); } finally { abBusySet([{ r, a }], false); }
  const lt = await abListe([a.zielOrdnerId]); abRefresh(); meldung("«" + r.datei + "»: Abgabe für «" + a.name + "» nachgetragen. Es wurde nichts kopiert." + lt); return true;
}
/* Dokument ohne Termin: Abgabe wählen, in deren Ordner kopieren, mit heutigem Datum festhalten */
function freeDlg(r) {
  return new Promise(res => {
    const d = document.createElement("dialog"), fo = id => ((TC.folders || []).find(f => f.id === id) || {}).path, done = abFree(r);
    d.innerHTML = '<h2 style="margin-top:0">Abgeben für …</h2><p class="mut small">' + esc(r.datei) + ' · Version ' + VNR(r.rev) + ' · im Modellplan ohne Abgabe-Termin</p>' +
      PROC.abgaben(S.cfg).map((a, i) => { const ok = PROC.state(S.cfg, r, null, { stufen: a.stufen }).status === "released", was = done.find(e => e.stage === a.key), same = was && isCurF(r, was.versionId);
        return '<label class="abopt' + (ok && !same ? "" : " dis") + '"><input type="radio" name="abfr" value="' + esc(a.key) + '"' + (ok && !same ? "" : " disabled") + '> ' + abChip(a) + ' <span>' + esc(fo(a.zielOrdnerId) ? "→ " + fo(a.zielOrdnerId) : "nur festhalten, ohne Kopie") + (same ? " · diese Version ist bereits abgegeben" : ok ? "" : " · nicht alle Stufen dieser Abgabe sind geprüft") + '</span></label>'; }).join("") +
      '<div class="btns"><button class="pri" id="frOk">Abgeben</button><button id="frNo">Abbrechen</button><span class="mut small">Wird mit dem heutigen Datum festgehalten.</span></div>';
    document.body.appendChild(d);
    const fin = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#frOk").onclick = () => { const c = d.querySelector("input[name=abfr]:checked"); if (c) fin(c.value); };
    d.querySelector("#frNo").onclick = () => fin(null); d.addEventListener("cancel", e => { e.preventDefault(); fin(null); });
    d.showModal();
  });
}
/* Logo aus den Einstellungen als JPEG für die Abgabeliste (PDF kann JPEG direkt einbetten) */
async function logoJpeg() {
  try { const im = new Image(); im.src = S.cfg.logo || "../logo.png"; await im.decode(); const k = Math.min(1, 600 / im.naturalWidth), c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.92)); return { jpeg: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height };
  } catch (e) { console.warn("Logo für die Abgabeliste", e); return null; }
}
/* Nach dem Abgeben: Abgabeliste in jedem betroffenen Zielordner neu schreiben. Scheitert das, gilt die Abgabe trotzdem – es wird nur gemeldet. */
async function abListe(zielIds) {
  const ids = [...new Set(zielIds.filter(Boolean))]; if (!ids.length) return "";
  /* im Hintergrund und nacheinander: mehrere Abgaben kurz hintereinander schreiben nicht gleichzeitig in dieselbe Liste */
  const lauf = async () => { const logo = await logoJpeg(), errs = []; for (const id of ids) { try { await PROC.abgabeliste(S.cfg, S.rows, id, logo); } catch (e) { errs.push(e.message); } } if (errs.length) throw new Error("Die Abgabeliste konnte nicht geschrieben werden: " + errs.join(" · ")); };
  const q = (abListe.q || Promise.resolve()).then(lauf); abListe.q = q.catch(() => {}); PROC.bg("Abgabeliste", () => q);
  return " Die Abgabeliste im Zielordner wird im Hintergrund aktualisiert.";
}
async function abFreeFlow(r) {
  if (abBusyStop()) return;
  const key = await freeDlg(r); if (!key) return;
  const a = PROC.abgaben(S.cfg).find(x => x.key === key);
  try { await PROC.load(); } catch (e) { console.warn(e); }
  if (abFree(r).some(e => e.stage === key && isCurF(r, e.versionId))) { abRefresh(); return toast("Diese Version wurde inzwischen schon abgegeben."); }
  const fa = { key: a.key, name: a.name || "Abgabe", termin: Date.now(), zielOrdnerId: a.zielOrdnerId || "", stufen: a.stufen || [], frei: true, pin: { f: r.fassung, ev: null } };
  if (/\.ifc$/i.test(r.file.name)) { const dw = fa.zielOrdnerId ? await abDocWarn([{ r, a: fa }], []) : { html: "", add: [] }, cw = abClashWarn([{ r, a: fa }]) + abBcfWarn([{ r, a: fa }]); /* auch hier: Hinweis auf die Kollisionsprüfung und offene Rückmeldungen */
    if ((dw.html || cw) && !await confirmDlg(dw.add.length ? "Mit den Dokumenten abgeben?" : "Trotzdem abgeben?", dw.html + cw, "Abgeben")) return; abBusySet([{ r, a: fa }], true); try { await abMit(dw.add); } catch (e) { abBusySet([{ r, a: fa }], false); throw e; } }
  else { const bw = abBegleitWarn([{ r, a: fa }]) + abBcfWarn([{ r, a: fa }]); if (bw && !await confirmDlg("Trotzdem abgeben?", bw, "Abgeben")) return; }
  abBusySet([{ r, a: fa }], true); $("sub").textContent = "Gebe ab…";
  try { await PROC.abgeben(S.cfg, r, fa); } finally { subStd(); abBusySet([{ r, a: fa }], false); }
  const lt = await abListe([a.zielOrdnerId]);
  abRefresh(); meldung("«" + r.datei + "» für «" + (a.name || "Abgabe") + "» abgegeben." + lt);
}
$("fVer").value = S.verF; $("fVer").onchange = () => { S.verF = $("fVer").value; try { localStorage.setItem("pf.verF", S.verF); } catch (e) { /* gilt dann nur für diese Sitzung */ } viewSave(); renderBody(); };
$("fAbgSp").value = S.abgSp; $("fAbgSp").onchange = () => { S.abgSp = $("fAbgSp").value === "je" ? "je" : "eins"; try { localStorage.setItem("pf.abgSp", S.abgSp); } catch (e) { /* gilt dann nur für diese Sitzung */ } viewSave(); renderPlan(); };
/* Einstellungen › Abgaben */
function renderLinkSet() {
  const L = PROC.linkCfg(S.cfg), dis = !S.can.einstellungen, set = (k, v) => { S.cfg.links = Object.assign({}, PROC.linkCfg(S.cfg), { [k]: v }); updDirty(); renderLinkSet(); };
  $("sLinkAn").checked = !!L.an; $("sLinkAn").disabled = dis; $("sLinkAn").onchange = () => set("an", $("sLinkAn").checked);
  for (const [id, k] of [["sLinkPset", "pset"], ["sLinkName", "name"], ["sLinkLink", "link"], ["sLinkForm", "form"]]) { const el = $(id); el.value = L[k]; el.disabled = dis || !L.an; el.onchange = () => set(k, el.value.trim() || PROC.LINK_STD[k]); }
  $("stLink").textContent = L.an ? "eingeschaltet · " + L.pset : "ausgeschaltet";
}
function renderAbgSet() {
  renderLinkSet();
  const list = S.cfg.abgaben = S.cfg.abgaben || [], dis = S.can.einstellungen ? "" : " disabled", dc = S.plan ? S.plan.dateCols.map(d => d.title) : [], sts = PROC.allStages(S.cfg);
  $("tAbg").innerHTML = '<tr><th>Nr.</th><th>Bezeichnung</th><th>Termin-Spalte im Modellplan</th><th>Stufen</th><th title="In diesen Ordner werden die Dokumente beim Abgeben kopiert">Kopieren nach</th><th title="Wer die Dokumente dieser Abgabe erhält. Rückmeldungen dieses Empfängers erscheinen in der Spalte «Rückmeldung …».">Empfänger</th><th></th></tr>' + (list.map((a, i) => { const sn = (a.stufen || []).map(k => PROC.stageLabel(S.cfg, sts.find(s => s.key === k))).filter(Boolean);
    return '<tr data-ab="' + esc(a.key) + '"><td class="nw">' + (i + 1) + ' <button class="sm" data-abup="-1" title="nach oben"' + (i ? dis : " disabled") + '>▲</button><button class="sm" data-abup="1" title="nach unten"' + (i < list.length - 1 ? dis : " disabled") + '>▼</button></td><td><input class="txt' + (S.abMark && !String(a.name || "").trim() ? " inv" : "") + '" data-abf="name" value="' + esc(a.name || "") + '" placeholder="z. B. Vorabzug"' + dis + '></td>' +
      '<td><select data-abf="col"' + (S.abMark && !a.col ? ' class="inv"' : "") + dis + '><option value="">– Spalte wählen –</option>' + dc.concat(a.col && !dc.includes(a.col) ? [a.col] : []).map(c => '<option' + (c === a.col ? " selected" : "") + '>' + esc(c) + '</option>').join("") + '</select></td>' +
      '<td>' + (sn.length && sn.length < sts.length ? esc(sn.join(", ")) : (sts.length === 1 ? "die eine Stufe" : "alle " + sts.length + " Stufen")) + ' <button class="lk" data-abst' + dis + '>ändern</button></td>' +
      '<td>' + zielZelle(a, dis) + '</td><td>' + empfSel(a, dis) + '</td><td><button class="sm" data-abdel' + dis + '>Entfernen</button></td></tr>'; }).join("") || '<tr><td colspan="7" class="mut">Keine Abgaben eingerichtet – alles läuft wie bisher.</td></tr>');
  $("bAddAbg").disabled = !S.can.einstellungen;
  { const n = idxCols().length; $("bIdxAbg").hidden = !n; $("bIdxAbg").disabled = !S.can.einstellungen; $("bIdxAbg").textContent = "+ " + n + (n === 1 ? " Index-Spalte" : " Index-Spalten") + " aus dem Modellplan übernehmen"; }
  if (!("abg" in S.cardOpen)) S.cardOpen.abg = true; // einzige Karte des Kapitels: von Anfang an offen
  abgSt(); renderEmpfSet();
}
/* ---- Einstellungen › Ordner: wo die Extension sucht und ablegt. Gespeichert wird je Ordner die ID (dazu der Pfad zur Anzeige). ---- */
const ORD_STD = { plan: "ganzes Projekt", pruef: "ganzes Projekt", pruefAb: "", kuerzel: "ganzes Projekt" };
const ordName = p => String(p || "").replace(/\/+$/, "") || "/";
/* Ordner gelöscht oder nicht lesbar? (eingegrenzt: beim Auflösen festgestellt; sonst: kommt im gelesenen Projekt nicht vor) */
function ordFehlt(x) { if (!x) return false; if (TC.scope) return TC.scope.fehlt.some(f => f.id === x.id); return !!TC.lastFiles && !(TC.folders || []).some(f => f.id === x.id); }
function ordForSave() {
  const o = TC.ordnerCfg(S.cfg), one = x => x ? { id: x.id, path: TC.ordPfad(x) || x.path || "" } : null, r = { docs: o.docs.map(one), plan: one(o.plan), pruef: one(o.pruef), pruefAb: one(o.pruefAb), kuerzel: one(o.kuerzel) };
  return r.docs.length || r.plan || r.pruef || r.pruefAb || r.kuerzel ? { ordner: r } : {};
}
/* Was beim Laden gelesen wird: gewählte Ordner und Zielordner */
function ordSig(cfg) { const o = TC.ordnerCfg(cfg); return JSON.stringify([o.docs.map(x => x.id).sort(), ["plan", "pruef", "pruefAb", "kuerzel"].map(k => o[k] && o[k].id), TC.zielIds(cfg).sort()]); }
/* Nach dem Laden: Pfade nachführen (Ordner umbenannt oder verschoben) */
function ordPfadeNachfuehren() {
  const o = S.cfg.ordner; if (!o) return;
  for (const x of [].concat(o.docs || [], [o.plan, o.pruef, o.pruefAb, o.kuerzel])) if (x && x.id && !ordFehlt(x)) { const p = TC.ordPfad(x); if (p) x.path = p; }
}
function ordKapitel() {
  const o = TC.ordnerCfg(S.cfg), fehlt = o.docs.concat(["plan", "pruef", "pruefAb", "kuerzel"].map(k => o[k]).filter(Boolean)).filter(ordFehlt).length;
  return [!fehlt, (fehlt ? PLUR(fehlt + " Ordner") + " nicht gefunden · " : "") + (o.docs.length ? "sucht in " + o.docs.length + (o.docs.length === 1 ? " Ordner" : " Ordnern") : "ganzes Projekt") + " · Datenordner " + (TC.DATA_PATH === TC.DATA_STD ? "am Standardort" : "verschoben")];
}
const ordChip = (x, rm, extra) => { const f = ordFehlt(x);
  return '<span class="chip ochip' + (f ? ' bad' : '') + '" title="' + esc(f ? "Ordner gelöscht oder nicht lesbar – bitte entfernen oder neu wählen" : TC.ordPfad(x)) + '">📁 ' + esc(ordName(TC.ordPfad(x))) + (f ? ' <b>· nicht gefunden</b>' : '') + (extra ? ' <span class="mut">' + esc(extra) + '</span>' : '') +
    (rm && S.can.einstellungen ? '<button type="button" data-orm="' + esc(rm) + '" title="Entfernen" aria-label="Entfernen">✕</button>' : '') + '</span>'; };
/* «Sucht in: … · ändern ›» bei Modellplan, Prüfdateien und Kürzelliste */
function ordSuchtIn() {
  const o = TC.ordnerCfg(S.cfg), z = x => x ? "📁 " + ordName(TC.ordPfad(x)) + (ordFehlt(x) ? " (nicht gefunden)" : "") : "ganzes Projekt", go = ' · <button class="lk" data-ogo="ordner">ändern ›</button>';
  for (const el of document.querySelectorAll(".osuch[data-osuch]")) { const k = el.dataset.osuch;
    el.innerHTML = k === "pruef" ? "Wählt aus: " + esc(z(o.pruef)) + " · legt ab in: 📁 " + esc(ordName(TC.pruefAblage(S.cfg))) + go : "Sucht in: " + esc(z(o[k])) + go; }
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-ogo]"); if (!b) return; const k = b.dataset.ogo;
  if (k === "plan") { showTab("plan"); return; } S.setCh = k; if (k === "ordner") S.cardOpen.o1 = S.cardOpen.o1 !== false; showTab("set"); renderSetNav(); });
function renderOrdner() {
  ordSuchtIn();
  const o = TC.ordnerCfg(S.cfg), can = S.can.einstellungen, dis = can ? "" : " disabled", L = S.luecke, sc = TC.scope;
  const zl = new Map(); for (const a of PROC.abgaben(S.cfg)) if (a.zielOrdnerId) { const l = zl.get(a.zielOrdnerId) || zl.set(a.zielOrdnerId, []).get(a.zielOrdnerId); l.push(a.name || "Abgabe"); }
  const datenChip = '<span class="chip ochip lock">📁 ' + esc(ordName(TC.DATA_PATH)) + ' <span class="mut">Datenordner</span></span>';
  const one = (k, label, small, std) => '<div class="srow"><div class="l">' + label + '<small>' + small + '</small></div><div><div class="line"><span class="chips">' + (o[k] ? ordChip(o[k], k) : '<span class="mut">' + esc(std) + '</span>') + '</span><button class="sm" data-oset="' + k + '"' + dis + '>Ordner wählen …</button></div>' + (k === "pruefAb" ? '<div class="h">Wird ein eigener Ordner gewählt, legt «Hochladen …» die Dateien dort ab, IDS bzw. Farbansichten je als Unterordner.</div>' : '') + '</div></div>';
  const fehltD = o.docs.filter(ordFehlt), fehltN = ["plan", "pruef", "pruefAb", "kuerzel"].filter(k => ordFehlt(o[k]));
  const head = (k, n, t, st, cls) => '<section class="scard" data-k="' + k + '"><header><span class="num">' + n + '</span><b>' + t + '</b><span class="st ' + cls + '">' + esc(st) + '</span></header>';
  const luecke = L && L.list && L.list.length ? '<div class="warn oluecke">' + lueckeText(L) + (can ? ' <button class="sm" data-oadd="alle">Ordner aufnehmen</button>' : '') + '</div>' : '';
  $("ordBox").innerHTML = '<p class="small" style="margin-bottom:2px">Hier wird festgelegt, wo die Extension Dokumente sucht und wo sie ablegt. Leer gelassen gilt wie bisher das ganze Projekt.</p><details class="more"><summary>ⓘ Erklärung einblenden</summary><p class="mut small">Gespeichert wird je Ordner die Kennung, nicht der Name: Umbenennen oder Verschieben stört nicht. Ist «Unsere Dokumente» eingegrenzt, liest die Extension beim Laden nur diese Ordner (samt Unterordnern), die Zielordner der Abgaben und den Datenordner – grosse Projekte laden so schneller. Einmal täglich liest sie im Hintergrund das ganze Projekt und meldet, wenn Dateien aus dem Modellplan nur ausserhalb der gewählten Ordner liegen.</p></details>' +
    head("o1", 1, "Unsere Dokumente", fehltD.length ? "! " + PLUR(fehltD.length + " Ordner") + " nicht gefunden" : o.docs.length ? "eingegrenzt · " + o.docs.length + (o.docs.length === 1 ? " Ordner" : " Ordner") : "ganzes Projekt", fehltD.length || (L && L.list && L.list.length) ? "miss" : "mut2") + '<div class="sbody" style="padding:0">' +
    '<div class="srow"><div class="l">Suchen in<small>leer = ganzes Projekt</small></div><div><div class="line"><span class="chips" id="oDocs">' + (o.docs.map(x => ordChip(x, "docs|" + x.id)).join("") || '<span class="mut">ganzes Projekt</span>') + '</span><button class="sm" data-oset="docs"' + dis + '>Ordner wählen …</button></div><div class="h">Unterordner werden immer mitgelesen. Lieferung, Prüfung, «Doppelablagen» und «Nicht im Modellplan» berücksichtigen nur diese Ordner.</div>' +
    (fehltD.length ? '<div class="warn rot">' + esc(PLUR(fehltD.length + " gewählte Ordner")) + ' nicht gefunden (gelöscht oder nicht lesbar): ' + fehltD.map(x => "«" + esc(ordName(x.path)) + "»").join(", ") + '. Die übrigen Ordner gelten weiter. Bitte entfernen oder neu wählen.</div>' : '') + '</div></div>' +
    '<div class="srow"><div class="l">Immer ausgenommen<small>automatisch</small></div><div><span class="chips">' + [...zl].map(([id, n]) => '<span class="chip ochip lock">📁 ' + esc(ordName(TC.ordPfad({ id }) || "?")) + ' <span class="mut">Zielordner «' + esc(n.join("», «")) + '»</span></span>').join("") + datenChip + '</span></div></div>' +
    '<div class="srow full"><div>' + luecke + '<div class="line"><button class="sm" id="oCheck"' + (o.docs.length && !S.lueckeLaeuft ? "" : " disabled") + '>jetzt prüfen</button><span class="small mut" id="oCheckMsg">' + esc(ordCheckText()) + '</span></div>' +
    (sc ? '<p class="small mut" style="margin:6px 0 0">Gelesen werden ' + PLUR(o.docs.length + " Ordner") + ' samt Unterordnern, die Zielordner und der Datenordner (' + sc.ordner + ' Ordner bekannt) – nicht das ganze Projekt.</p>' : '') + '</div></div></div></section>' +
    head("o2", 2, "Modellplan", o.plan ? (ordFehlt(o.plan) ? "! Ordner nicht gefunden" : "eigener Ordner") : "ganzes Projekt", ordFehlt(o.plan) ? "miss" : "mut2") + '<div class="sbody" style="padding:0">' + one("plan", "Modellplan liegt in", "für «Modellplan wählen»", ORD_STD.plan) + '</div></section>' +
    head("o3", 3, "Prüfdateien (IDS, Farbansichten)", o.pruef || o.pruefAb ? (ordFehlt(o.pruef) || ordFehlt(o.pruefAb) ? "! Ordner nicht gefunden" : "eigener Ordner") : "Standard", ordFehlt(o.pruef) || ordFehlt(o.pruefAb) ? "miss" : "mut2") + '<div class="sbody" style="padding:0">' + one("pruef", "Wählen aus", "für «Aus Projekt wählen»", ORD_STD.pruef) +
      one("pruefAb", "Ablegen beim Hochladen", "Standard: Datenordner", "📁 " + ordName(TC.DATA_PATH + "/Prüfdateien") + " (Standard)") + '</div></section>' +
    head("o4", 4, "Kürzelliste", o.kuerzel ? (ordFehlt(o.kuerzel) ? "! Ordner nicht gefunden" : "eigener Ordner") : "ganzes Projekt", ordFehlt(o.kuerzel) ? "miss" : "mut2") + '<div class="sbody" style="padding:0">' + one("kuerzel", "Kürzelliste liegt in", "für «Aus Projekt wählen»", ORD_STD.kuerzel) + '</div></section>' +
    head("o5", 5, "Zielordner der Abgaben", "Übersicht", "mut2") + '<div class="sbody">' + ([...zl].map(([id, n]) => '<div class="line" style="margin:0 0 6px"><b>' + esc(n.join(", ")) + '</b> <span class="chip ochip lock">📁 ' + esc(ordName(TC.ordPfad({ id }) || "?")) + '</span> <button class="lk" data-ogo="abgaben">bei «Abgaben» ändern ›</button></div>').join("") || '<p class="mut small">Keine Abgabe mit Zielordner. <button class="lk" data-ogo="abgaben">bei «Abgaben» einrichten ›</button></p>') +
      '<p class="small mut" style="margin:6px 0 0">Zielordner werden immer gelesen (für die Kopien beim Empfänger), zählen aber nie als «unsere» Dokumente – auch wenn sie innerhalb von «Suchen in» liegen.</p></div></section>' +
    head("o6", 6, "Datenordner", ordName(TC.DATA_PATH) === TC.DATA_STD ? "Standard" : "verschoben", "mut2") + '<div class="sbody"><div class="line"><span class="chips">' + datenChip + '</span><button class="sm" id="oMove"' + (can && S.isAdmin ? "" : " disabled") + (can && !S.isAdmin ? ' title="Nur Projekt-Administratoren"' : '') + '>Verschieben …</button></div>' +
      '<p class="small mut" style="margin:6px 0 0">Hier liegen Einstellungen, Protokoll, Prüfdateien, Berichte und GUID-Listen der Extension. Er ist immer von «Unsere Dokumente» ausgenommen. Beim Verschieben bleibt alles erhalten; die Extension findet den Ordner am neuen Ort über eine Markierungsdatei.</p>' +
      '<div class="warn" style="margin:8px 0 0"><b>Erst verschieben, wenn alle Nutzer die neue Version verwenden.</b> Ältere Versionen der Extension (z. B. der stabile Kanal 0.125.0) kennen den neuen Ort nicht: Sie legen am Standardort «' + esc(TC.DATA_STD) + '» einen neuen, leeren Datenordner an und arbeiten dort weiter.</div>' +
      (TC.datenHinweis ? '<div class="warn rot" style="margin:8px 0 0">' + esc(TC.datenHinweis) + '</div>' : '') + '</div></section>';
  applyCards();
}
function ordCheckText() {
  const L = S.luecke; if (S.lueckeLaeuft) return "Prüfe das ganze Projekt… " + (S.lueckeN || 0) + " Ordner";
  if (!TC.eingegrenzt(S.cfg)) return "Nur nötig, wenn «Suchen in» eingegrenzt ist.";
  return L ? "Zuletzt geprüft: " + fmtTime(L.am) + (L.list.length ? "" : " – alle Dateien aus dem Modellplan liegen in den gewählten Ordnern.") : "Wird einmal täglich geprüft.";
}
function lueckeText(L) {
  const l = L.list, z = l.slice(0, 5).map(x => esc(x.name) + ' <span class="mut">(in ' + esc(ordName(x.path)) + ')</span>').join(", ");
  return '<b>' + esc(PLUR(l.length + " Dateien")) + ' aus dem Modellplan ' + (l.length === 1 ? "liegt" : "liegen") + ' ausserhalb der gewählten Ordner</b> und ' + (l.length === 1 ? "gilt" : "gelten") + ' deshalb als «nicht geliefert»: ' + z + (l.length > 5 ? " und " + (l.length - 5) + " weitere" : "") + '.';
}
/* Hinweise oben in «Alle Dokumente»: Ordner nicht gefunden (rot), Dateien ausserhalb (gelb), mehrere Datenordner */
function ordHint() {
  const el = $("ordHint"); if (!el) return; const o = TC.ordnerCfg(S.cfg), out = [], L = S.luecke;
  const fehlt = o.docs.concat(["plan", "pruef", "pruefAb", "kuerzel"].map(k => o[k]).filter(Boolean)).filter(ordFehlt);
  if (fehlt.length) out.push('<div class="warn rot">' + esc(PLUR(fehlt.length + " Ordner")) + ' aus den Einstellungen nicht gefunden (gelöscht oder nicht lesbar): ' + fehlt.map(x => "«" + esc(ordName(x.path)) + "»").join(", ") + '. Die übrigen Ordner gelten weiter. ' + (S.can.einstellungen ? '<button class="lk" data-ogo="ordner">Einstellungen › Ordner ›</button>' : 'Bitte die Projektadministration informieren.') + '</div>');
  if (TC.datenHinweis) out.push('<div class="warn">' + esc(TC.datenHinweis) + '</div>');
  if (L && L.list && L.list.length && !L.aus) out.push('<div class="warn oluecke">' + lueckeText(L) + ' ' + (S.can.einstellungen ? '<button class="sm" data-oadd="alle">Ordner aufnehmen</button> ' : '') + '<button class="sm" data-ohide>ausblenden</button></div>');
  el.innerHTML = out.join(""); el.hidden = !out.length;
}
/* Täglicher Lückencheck: ganzes Projekt im Hintergrund lesen (die Tabelle steht schon) und Dateien aus dem Modellplan suchen, die nur ausserhalb der gewählten Ordner liegen.
   Zielordner und Datenordner zählen nicht. Ergebnis je Projekt im Browser gemerkt: am selben Tag wird nicht nochmals das ganze Projekt gelesen. */
async function lueckenPruefen(force) {
  if (!TC.eingegrenzt(S.cfg) || !S.plan || !TC.scope) { S.luecke = null; ordHint(); return; }
  const key = "pf.luecke." + ((TC.project || {}).id || ""), heute = new Date().toISOString().slice(0, 10), sig = ordSig(S.cfg);
  let st = null; try { st = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { /* ohne Merker */ }
  if (!force && st && st.tag === heute && st.sig === sig) { S.luecke = st; ordHint(); if (!$("tab-set").hidden) renderOrdner(); return; }
  if (S.lueckeLaeuft) return; S.lueckeLaeuft = true; S.lueckeN = 0; const upd = () => { const m = $("oCheckMsg"); if (m) m.textContent = ordCheckText(); const b = $("oCheck"); if (b) b.disabled = true; }; upd();
  try {
    const all = await TC.scanAll(n => { S.lueckeN = n; upd(); });
    for (const f of all.folders) if (!(TC.folders || []).some(x => x.id === f.id)) TC.folders.push(f); /* hilft den Ordner-Wählern */
    const docsP = TC.scope.docs.filter(x => !x.fehlt).map(x => x.path), zielP = TC.zielIds(S.cfg).map(id => TC.ordPfad({ id })).filter(Boolean);
    const drin = p => docsP.some(d => p.startsWith(d)) || zielP.some(d => p.startsWith(d)) || TC.inData(p);
    const namen = new Set(); for (const it of S.plan.items) for (const n of it.namen || [it.datei]) namen.add(String(n).toLowerCase());
    const innen = new Set(S.files.filter(f => !f.ausser && !TC.inData(f.path)).map(f => f.name.toLowerCase())), seen = new Set(), list = [];
    for (const f of all.files) { const k = f.name.toLowerCase(), p = f.path || ""; if (!namen.has(k) || innen.has(k) || seen.has(k) || drin(p) || !p) continue; seen.add(k);
      const top = p.split("/")[0] + "/", tf = all.folders.find(x => x.path === top); list.push({ name: f.name, path: p, top: tf ? { id: tf.id, path: top } : null }); }
    list.sort((a, b) => a.name.localeCompare(b.name, "de"));
    st = { tag: heute, sig, am: Date.now(), list, aus: false }; try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) { /* gilt dann nur jetzt */ }
    S.luecke = st;
  } finally { S.lueckeLaeuft = false; }
  ordHint(); if (!$("tab-set").hidden) renderOrdner();
}
/* «Ordner aufnehmen»: aufgenommen wird der oberste Ordner unter der Wurzel (z. B. «05_Diverses»), in dem die Datei liegt – dort landen meist auch weitere Lieferungen
   desselben Bereichs. Zielordner und Datenordner darin bleiben trotzdem ausgenommen. */
async function lueckeAufnehmen() {
  const L = S.luecke; if (!L || !S.can.einstellungen) return; const neu = [];
  for (const x of L.list) if (x.top && !neu.some(n => n.id === x.top.id) && !TC.ordnerCfg(S.cfg).docs.some(d => d.id === x.top.id)) neu.push(x.top);
  if (!neu.length) return toast("Diese Dateien liegen direkt im obersten Ordner des Projekts und lassen sich nicht über einen Ordner aufnehmen.");
  if (!await confirmDlg("Ordner aufnehmen?", "<p>Folgende Ordner werden bei «Unsere Dokumente» unter «Suchen in» aufgenommen (samt Unterordnern) und gleich gespeichert:</p><p>" + neu.map(n => "📁 " + esc(ordName(n.path))).join("<br>") + "</p>", "Aufnehmen und speichern")) return;
  S.cfg.ordner = Object.assign({}, S.cfg.ordner || {}, { docs: TC.ordnerCfg(S.cfg).docs.concat(neu) });
  const wo = $("tab-set").hidden ? "plan" : "set"; await saveSettings(); if (wo === "plan") showTab("plan");
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-oadd], [data-ohide], #oCheck, #oMove, [data-oset], [data-orm]"); if (!t || !t.closest("#ordHint, #ordBox")) return;
  try {
    if (t.dataset.oadd) await lueckeAufnehmen();
    else if ("ohide" in t.dataset) { S.luecke.aus = true; try { localStorage.setItem("pf.luecke." + TC.project.id, JSON.stringify(S.luecke)); } catch (x) { /* egal */ } ordHint(); }
    else if (t.id === "oCheck") await lueckenPruefen(true);
    else if (t.id === "oMove") await datenVerschieben();
    else if (t.dataset.orm) { const [k, id] = t.dataset.orm.split("|"), o = S.cfg.ordner = Object.assign({}, S.cfg.ordner || {}); if (k === "docs") o.docs = (o.docs || []).filter(x => x.id !== id); else o[k] = null; renderOrdner(); renderSettings(); updDirty(); renderSetNav(); }
    else if (t.dataset.oset) await ordSetzen(t.dataset.oset);
  } catch (err) { fail(err); }
});
const ORD_TITEL = { docs: "Unsere Dokumente: Suchen in", plan: "Ordner, in dem der Modellplan liegt", pruef: "Prüfdateien: Wählen aus", pruefAb: "Prüfdateien: Ablegen beim Hochladen", kuerzel: "Ordner, in dem die Kürzelliste liegt" };
async function ordSetzen(k) {
  const o = TC.ordnerCfg(S.cfg), multi = k === "docs", cur = multi ? o.docs : o[k] ? [o[k]] : [];
  const r = await ordWahl({ title: ORD_TITEL[k], multi, cur, keiner: multi ? "" : k === "pruefAb" ? "Standard (Datenordner)" : "Ganzes Projekt" }); if (!r) return;
  const c = S.cfg.ordner = Object.assign({}, S.cfg.ordner || {}); if (multi) c.docs = r; else c[k] = r[0] || null;
  if (!multi && c[k]) await ordNachladen(c[k]);
  renderOrdner(); renderSettings(); updDirty(); renderSetNav(); $("saveMsg").textContent = "Ordner geändert – bitte «Speichern» klicken.";
}
/* Bei eingegrenztem Lesen: einen neu gewählten Ordner (Modellplan, Prüfdateien, Kürzelliste) gleich nachlesen, damit seine Dateien zur Auswahl stehen */
async function ordNachladen(x) {
  const sc = TC.scope; if (!sc || !x) return; const p = TC.ordPfad(x); if (!p || sc.start.some(s => p.startsWith(s.path))) return;
  const neu = await TC.leseBaum(x.id, p); for (const f of neu) if (!S.files.some(y => y.id === f.id)) { f.ausser = true; S.files.push(f); }
  sc.start.push({ id: x.id, path: p }); TC.lastFiles = S.files;
}
/* Gemeinsames Fenster «Ordner wählen»: Baum, aufklappbar (Unterordner erst beim Aufklappen gelesen). Zielordner und Datenordner gesperrt (ausser beim Wählen eines Zielordners).
   o: { title, multi, cur: [{id, path}], ziel (Zielordner wählen), keiner (Knopf für «keinen Ordner»), sperre (weitere gesperrte Ordner) } → [{id, path}] oder null (abgebrochen) */
function ordWahl(o) {
  return new Promise(async res => {
    const sel = new Map((o.cur || []).map(x => [x.id, TC.ordPfad(x) || x.path || ""])), zid = new Set(o.ziel ? [] : TC.zielIds(S.cfg)), dr = TC._dr;
    const sperre = f => { if (dr && (f.id === dr.id || f.path.startsWith(dr.path))) return "Datenordner · immer aus"; const top = f.path.split("/")[0];
      if (top === TC.DATA_FOLDER || top === TC.OLD_FOLDER) return "Datenordner · immer aus"; if (zid.has(f.id)) return "Zielordner · immer aus"; if (o.sperre && o.sperre(f)) return o.sperre(f); return ""; };
    const erbt = f => { for (const [, p] of sel) if (p && f.path !== p && f.path.startsWith(p)) return true; return false; };
    const d = document.createElement("dialog"); d.className = "owahl"; d.style.width = "min(720px,96vw)";
    d.innerHTML = '<h2 style="margin-top:0">' + esc(o.title) + '</h2><div class="small mut" style="margin:-4px 0 8px">' + (o.multi ? "Mehrere Ordner möglich. Unterordner eines gewählten Ordners sind automatisch dabei (grau)." : "Einen Ordner wählen. Unterordner sind automatisch dabei.") + '</div><div class="chips" id="owSel"></div>' +
      '<div class="box otree" id="owTree" style="max-height:52vh;overflow:auto"><span class="mut">Lese Ordner…</span></div><div class="btns">' + '<button class="pri" id="owOk">Übernehmen</button>' + (o.keiner ? '<button id="owNone">' + esc(o.keiner) + '</button>' : '') + '<button id="owNo">Abbrechen</button></div>';
    document.body.appendChild(d);
    const done = v => { d.close(); d.remove(); res(v); };
    d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
    d.querySelector("#owNo").onclick = () => done(null);
    if (o.keiner) d.querySelector("#owNone").onclick = () => done([]);
    d.querySelector("#owOk").onclick = () => done([...sel].map(([id, path]) => ({ id, path })));
    const drawSel = () => { d.querySelector("#owSel").innerHTML = sel.size ? "Gewählt: " + [...sel].map(([id, p]) => '<span class="chip">📁 ' + esc(ordName(p)) + '<button type="button" data-owrm="' + esc(id) + '" aria-label="Entfernen">✕</button></span>').join("") : '<span class="mut">' + (o.keiner ? "Nichts gewählt: " + esc(o.keiner) : "Nichts gewählt") + '</span>';
      for (const r of d.querySelectorAll(".otr")) { const f = { id: r.dataset.id, path: r.dataset.path }, i = r.querySelector("input"); if (i.dataset.lock) continue; const inh = erbt(f); r.classList.toggle("inh", inh); i.checked = sel.has(f.id) || inh; i.disabled = inh; } };
    const node = (f, depth) => { const lock = sperre(f), w = document.createElement("div"); w.className = "otn";
      w.innerHTML = '<div class="otr' + (lock ? " lock" : "") + '" data-id="' + esc(f.id) + '" data-path="' + esc(f.path) + '" style="padding-left:' + (depth * 18 + 4) + 'px"><button type="button" class="otg" aria-label="Aufklappen">▸</button><label><input type="' + (o.multi ? "checkbox" : "radio") + '" name="ow"' + (lock ? ' disabled data-lock="1"' : '') + '> 📁 ' + esc(f.name) + '</label>' + (lock ? ' <span class="mut small">' + esc(lock) + '</span>' : '') + '</div><div class="okids" hidden></div>';
      const r = w.firstChild, kids = w.lastChild, tg = r.querySelector(".otg");
      const auf = async () => { if (!kids.dataset.ok) { kids.dataset.ok = "1"; kids.innerHTML = '<div class="mut small" style="padding-left:' + (depth * 18 + 26) + 'px">lese…</div>';
          try { const l = await TC.ordnerKinder(f.id, f.path); kids.innerHTML = ""; for (const c of l) kids.appendChild(node(c, depth + 1)); if (!l.length) { kids.innerHTML = '<div class="mut small" style="padding-left:' + (depth * 18 + 26) + 'px">keine Unterordner</div>'; } }
          catch (x) { kids.innerHTML = '<div class="miss small">Nicht lesbar</div>'; delete kids.dataset.ok; } drawSel(); }
        kids.hidden = false; tg.textContent = "▾"; };
      tg.onclick = async () => { if (kids.hidden) await auf(); else { kids.hidden = true; tg.textContent = "▸"; } };
      w._auf = auf;
      r.querySelector("input").onchange = e => { if (o.multi) { if (e.target.checked) { sel.set(f.id, f.path); for (const [id, p] of [...sel]) if (id !== f.id && p.startsWith(f.path)) sel.delete(id); } else sel.delete(f.id); } else { sel.clear(); sel.set(f.id, f.path); } drawSel(); };
      return w; };
    d.querySelector("#owSel").onclick = e => { const b = e.target.closest("[data-owrm]"); if (b) { sel.delete(b.dataset.owrm); drawSel(); } };
    d.showModal();
    try {
      const root = await TC.getRootId(), top = await TC.ordnerKinder(root, ""), tree = d.querySelector("#owTree"); tree.innerHTML = "";
      for (const f of top) tree.appendChild(node(f, 0));
      /* Gewählte Ordner sichtbar machen: übergeordnete Ordner aufklappen */
      for (const [, p] of sel) { const seg = p.split("/").filter(Boolean); let pfad = ""; for (let i = 0; i < seg.length - 1; i++) { pfad += seg[i] + "/"; const r = [...tree.querySelectorAll(".otr")].find(x => x.dataset.path === pfad); if (!r) break; await r.parentNode._auf(); } }
      drawSel();
    } catch (x) { d.querySelector("#owTree").innerHTML = '<span class="miss">Die Ordner konnten nicht gelesen werden: ' + esc(x.message || x) + '</span>'; }
  });
}
/* Abgaben: Zielordner über das gemeinsame Fenster «Ordner wählen» */
function zielZelle(a, dis) {
  const p = a.zielOrdnerId ? TC.ordPfad({ id: a.zielOrdnerId }) : "";
  return '<span class="small">' + (a.zielOrdnerId ? "📁 " + esc(ordName(p || "Ordner nicht gefunden")) : '<span class="mut">– nur festhalten, nicht kopieren –</span>') + '</span> <button class="lk" data-abziel' + dis + '>wählen …</button>';
}
/* Datenordner verschieben (nur Projekt-Administratoren mit dem Recht «Einstellungen») */
async function datenVerschieben() {
  if (!S.can.einstellungen || !S.isAdmin) return;
  if (S.dirty) return toast("Bitte zuerst die Einstellungen speichern oder verwerfen.");
  const r = await ordWahl({ title: "Datenordner verschieben nach …", multi: false, cur: [], sperre: f => S.cfg && TC.ordnerCfg(S.cfg).docs.some(x => f.path.startsWith(TC.ordPfad(x))) ? "liegt in «Unsere Dokumente»" : "" }); if (!r || !r.length) return;
  const ziel = r[0], von = TC.DATA_PATH;
  if (!await confirmDlg("Datenordner verschieben?", "<p>Der Datenordner «" + esc(von) + "» wird mit allem Inhalt (Einstellungen, Protokoll, Prüfdateien, Berichte, GUID-Listen) nach «" + esc(ordName(ziel.path)) + "» verschoben. Kennungen und Verweise bleiben gültig.</p><p><b>Erst verschieben, wenn alle Nutzer die neue Version verwenden.</b> Ältere Versionen der Extension (z. B. der stabile Kanal 0.125.0) finden den Ordner am neuen Ort nicht und legen am Standardort einen neuen, leeren Datenordner an.</p>", "Verschieben")) return;
  try { const p = await TC.datenVerschieben(ziel.id); toast("Datenordner verschoben nach «" + ordName(p) + "»."); }
  catch (e) { const t = String((e && e.message) || e); return fail(new Error("Der Datenordner wurde nicht verschoben: " + t + (/nichts geändert/.test(t) ? "" : " Es wurde nichts geändert."))); }
  const ch = S.setCh; await refresh(); S.setCh = ch; showTab("set"); renderSetNav();
}
/* Kürzelliste aus dem Projekt wählen (nur PDF aus «Kürzelliste liegt in») */
async function kuerzelAusProjekt() {
  const o = TC.ordnerCfg(S.cfg).kuerzel; if (o) await ordNachladen(o);
  const l = S.files.filter(f => /\.pdf$/i.test(f.name) && !TC.inData(f.path) && TC.imOrdner(f, o)).sort((a, b) => ((a.path || "") + a.name).localeCompare((b.path || "") + b.name, "de"));
  if (!l.length) return toast(o ? "Im Ordner «" + ordName(TC.ordPfad(o)) + "» liegt keine PDF-Datei." : "Im Projekt liegt keine PDF-Datei.");
  const sel = await pickItems("Kürzelliste (PDF) aus dem Projekt" + (o ? " – " + ordName(TC.ordPfad(o)) : ""), l.map(f => ({ id: f.id, label: (f.path || "/") + f.name })), [], true); if (!sel || !sel.length) return;
  const f = l.find(x => x.id === sel[0]); $("kListMsg").textContent = "Lese «" + f.name + "»…";
  try { const bytes = await TC.downloadBytes(f.id); await applyKuerzelPdf({ name: f.name, arrayBuffer: async () => bytes }); } catch (e) { $("kListMsg").textContent = "Lesen fehlgeschlagen: " + ((e && e.message) || e); }
}
function abgSt() {
  const list = S.cfg.abgaben || [], bad = list.filter(a => !a.col || !String(a.name || "").trim()).length, e = $("stAbg"); e.className = "st " + (bad ? "miss" : list.length ? "ok" : "mut2"); e.textContent = bad ? "! " + bad + " unvollständig" : list.length ? "✓ " + list.length + (list.length === 1 ? " Abgabe" : " Abgaben") : "keine";
}
$("tAbg").addEventListener("input", e => { const k = e.target.dataset.abf, tr = e.target.closest("[data-ab]"); if (!k || !tr) return; const a = S.cfg.abgaben.find(x => x.key === tr.dataset.ab); if (a) a[k] = e.target.value; updDirty(); });
$("tAbg").addEventListener("change", e => { if (!e.target.dataset.abf) return; if (e.target.tagName === "SELECT") renderAbgSet(); else abgSt(); renderSetNav(); });
$("tAbg").addEventListener("click", async e => {
  const tr = e.target.closest("[data-ab]"), b = e.target.closest("button"); if (!tr || !b) return; const l = S.cfg.abgaben, i = l.findIndex(x => x.key === tr.dataset.ab), a = l[i];
  if (b.dataset.abup) { const j = i + +b.dataset.abup; if (j < 0 || j >= l.length) return; l[i] = l[j]; l[j] = a; }
  else if ("abziel" in b.dataset) { const r = await ordWahl({ title: "Zielordner für «" + (a.name || "Abgabe") + "»", cur: a.zielOrdnerId ? [{ id: a.zielOrdnerId, path: TC.ordPfad({ id: a.zielOrdnerId }) }] : [], ziel: true, keiner: "Nicht kopieren, nur festhalten" }); if (!r) return; a.zielOrdnerId = r.length ? r[0].id : ""; updDirty(); }
  else if ("abst" in b.dataset) { const sts = PROC.allStages(S.cfg), r = await pickItems("Stufen für «" + (a.name || "Abgabe") + "»", sts.map(s => ({ id: s.key, label: PROC.stageLabel(S.cfg, s) })), a.stufen && a.stufen.length ? a.stufen : sts.map(s => s.key)); if (!r) return; if (!r.length) return toast("Mindestens eine Stufe wählen."); a.stufen = r.length === sts.length ? [] : r; }
  else if ("abdel" in b.dataset) { if (!await confirmDlg("Abgabe entfernen?", "<p>«" + esc(a.name || "") + "» wird aus den Einstellungen entfernt. Bereits abgegebene Dokumente bleiben im Verlauf und in den Ordnern erhalten, erscheinen aber nicht mehr unter «Abgaben». Wirksam wird es mit «Speichern».</p>", "Entfernen")) return; l.splice(i, 1); }
  else return;
  renderAbgSet(); renderSetNav();
});
/* Indexe: Abgaben nach der «Ausführung», im Modellplan je Index eine Termin-Spalte (z. B. «Index A an UN bis»). Noch nicht zugeordnete Index-Spalten, nach Buchstabe sortiert. */
function idxCols() { const used = new Set((S.cfg.abgaben || []).map(a => a.col)); return (S.plan ? S.plan.dateCols.map(d => d.title) : []).map(t => ({ t, m: /[Ii]ndex[\s_.-]*([A-Z]{1,2})(?![A-Za-zÄÖÜäöü])/.exec(t) })).filter(x => x.m && !used.has(x.t)).map(x => ({ col: x.t, bst: x.m[1].toUpperCase() })).sort((a, b) => a.bst.length - b.bst.length || a.bst.localeCompare(b.bst)); }
$("bIdxAbg").onclick = () => { const l = S.cfg.abgaben = S.cfg.abgaben || [], vor = l[l.length - 1] || {}, neu = idxCols();
  neu.forEach((x, i) => l.push({ key: "a" + (Date.now() + i).toString(36), name: "Index " + x.bst, col: x.col, stufen: (vor.stufen || []).slice(), zielOrdnerId: vor.zielOrdnerId || "" }));
  S.cardOpen.abg = true; renderAbgSet(); renderSetNav(); updDirty(); toast(neu.length + (neu.length === 1 ? " Index als Abgabe angelegt" : " Indexe als Abgaben angelegt") + (vor.name ? " (Stufen und Zielordner wie «" + vor.name + "»)" : "") + ". Bitte prüfen und speichern."); };
$("bAddAbg").onclick = () => { (S.cfg.abgaben = S.cfg.abgaben || []).push({ key: "a" + Date.now().toString(36), name: "", col: "", stufen: [], zielOrdnerId: "" }); S.cardOpen.abg = true; renderAbgSet(); renderSetNav(); const i = $("tAbg").querySelectorAll('input[data-abf="name"]'); i[i.length - 1].focus(); };
/* ---- Übersteuern: wer darf, und der Dialog dazu ----
   Fall 1: prüft bei diesem Dokument in einer Stufe → eine Warnmeldung. Fall 2: prüft sonst irgendwo im Projekt → zwei Nachfragen, «in Vertretung von». Sonst gar nicht. */
function ovrFall(row) { if (row.mit || !row.file) return 0; const me = myId(); return PROC.inDocProcess(S.cfg, row, me) ? 1 : PROC.inAnyProcess(S.cfg, S.rows, me) ? 2 : 0; }
function ovrDlg(row, fall) {
  return new Promise(res => {
    const p = row.proc, ab = abgOn() ? PROC.abgInfo(S.cfg, row) : null, abg = ab && !ab.choose ? ab.cur : null, bad = p.status === "rejected" || p.stages.some(s => Object.values(s.votes).some(v => v.value === "nok"));
    /* «Gleich abgeben» gibt es nur für eine offene, nicht ausgelassene Abgabe mit Termin – nie für eine, die ausgelassen oder schon abgegeben ist */
    const curA = abg ? ab.list.find(x => x.key === abg.key) : null, abOffen = !!(curA && !curA.done && !curA.skip && !curA.terminFehlt);
    const offen = p.stages.slice(Math.max(0, p.index)), cur = offen[0], canAbg = !!(abOffen && S.can.kopieren), pers = PROC.docPersons(S.cfg, row).filter(u => u !== myId());
    /* Pflicht-Kollisionsprüfung fehlt: eigene Warnung (verhindert nichts) */
    const pfl = clashPflichtFehlt(row, null, p.stages.map(s => s.key)), pflHtml = pfl ? '<div class="hint abwarn clpf"><b>Pflicht-Kollisionsprüfung fehlt</b><br><span class="small">Für diese Version gibt es keine abgeschlossene Kollisionsprüfung (Pflicht in «' + esc(pfl.name) + '»). Mit dem Übersteuern wird sie übersprungen; in der Übersicht steht bei «Kollisionen» danach «fehlt».</span></div>' : '';
    const stLine = st => esc(st.name) + ': ' + (st.persons.map(u => esc(shortName(u)) + ' ' + (st.votes[u] ? votePill(st.votes[u]) : '<span class="pill p-wait">offen</span>')).join(", ") || '<span class="mut">niemand zugewiesen</span>');
    const d = document.createElement("dialog"); d.className = "ovr" + (fall === 2 ? " f2" : "");
    const form = '<p class="lab">Was übersteuern?</p>' +
      (p.status === "running" && offen.length > 1 ? '<label class="abopt"><input type="radio" name="ou" value="stufe"> <b>Nur die Stufe «' + esc(cur.name) + '» abschliessen</b> <span>· die Prüfung geht danach normal weiter</span></label>' : '') +
      '<label class="abopt"><input type="radio" name="ou" value="alle"> <b>Alle offenen Stufen bis zur Freigabe</b></label>' +
      '<div id="oP" hidden><p class="lab">Wie geht es mit der Prüfung weiter?</p>' +
      (canAbg ? '<label class="abopt"><input type="radio" name="op" value="weiter"> <b id="oLw">Prüfung läuft weiter</b> <span>· die Aufgaben bleiben offen' + (p.status === "rejected" ? ", die Zurückweisung bleibt bestehen" : "") + ' <i id="oLwH">(nur zusammen mit «Gleich abgeben»)</i></span></label>' : '') +
      '<label class="abopt"><input type="radio" name="op" value="schluss"> <b id="oLs">Prüfung abschliessen</b> <span>· Version ' + VNR(row.rev) + ' gilt als freigegeben, offene Aufgaben werden mit Vermerk geschlossen</span></label></div>' +
      (fall === 2 ? '<p class="lab">In Vertretung von (Pflicht)</p><select id="oV"><option value="">– bitte wählen –</option>' + pers.map(u => '<option value="' + esc(u) + '">' + esc(nameOf(u)) + '</option>').join("") + '</select>' : '') +
      '<p class="lab">Grund</p><select id="oG">' + PROC.ovrGruende(S.cfg).map((g, i) => '<option' + ((fall === 2 ? /abwesen/i.test(g) : i === 0) ? " selected" : "") + '>' + esc(g) + '</option>').join("") + '</select>' +
      '<p class="lab">Bemerkung (Pflicht, erscheint im Verlauf)</p><textarea id="oB" rows="3" placeholder="Warum wird die Prüfung übersteuert? (mindestens 10 Zeichen)"></textarea>' +
      (canAbg ? '<label class="chk1" id="oAl" hidden><input type="checkbox" id="oA"> Gleich abgeben für <b>' + esc(abg.name) + '</b> (Termin ' + fmtDate(abg.termin) + ')</label>' : abOffen ? '<p class="small mut">Abgeben kann danach, wer die Berechtigung «Abgaben» hat.</p>' : curA && curA.skip && !curA.done ? '<p class="small mut">«' + esc(curA.name) + '» ist für dieses Dokument ausgelassen – es wird nichts abgegeben.</p>' : '');
    const s1 = '<h2 style="margin-top:0">⚠ ' + (fall === 2 ? "Übersteuern · Schritt 1 von 2 · Du bist an diesem Dokument nicht beteiligt" : "Übersteuern: Du überspringst den Prüfprozess") + '</h2><p class="small" style="margin:0 0 8px">' + esc(row.datei) + ' · <b>Version ' + VNR(row.rev) + '</b>' + (abg ? ' · ' + abChip(abg) : '') + (p.status === "rejected" ? ' · <span class="pill p-bad">zurückgewiesen</span>' : '') + '</p>' +
      '<div class="ovrbox"><b>' + (fall === 2 ? "Zuständig sind" : "Das wird übersprungen") + '</b><br>' + (fall === 2 ? p.stages : offen).map(stLine).join("<br>") + (fall === 2 ? '<br><span class="mut">Du stehst in keiner dieser Stufen.</span>' : '') + '</div>' + pflHtml + form +
      '<p class="abbad small" id="oE" hidden></p><div class="btns"><button class="pri" id="oOk">' + (fall === 2 ? "Weiter …" : "Übersteuern") + '</button><button id="oNo">Abbrechen</button><span class="mut small">Die übersprungenen Personen werden über ihre Aufgabe informiert.</span></div>';
    d.innerHTML = s1; document.body.appendChild(d);
    const q = s => d.querySelector(s), fin = v => { d.close(); d.remove(); res(v); };
    /* Nichts ist vorgewählt: Umfang und (bei «alle Stufen») der weitere Verlauf müssen gewählt werden. Die Texte sagen nur dann «Abgeben», wenn «Gleich abgeben» angehakt ist. */
    const upd = () => { if (!q("#oP")) return; const um = (q("input[name=ou]:checked") || {}).value, st = um === "stufe"; q("#oP").hidden = um !== "alle"; if (q("#oAl")) q("#oAl").hidden = um !== "alle";
      const pr = (q("input[name=op]:checked") || {}).value, w = pr === "weiter", ab2 = um === "alle" && !!(q("#oA") && q("#oA").checked);
      if (q("#oLw")) { q("#oLw").textContent = ab2 ? "Abgeben, Prüfung läuft weiter" : "Prüfung läuft weiter"; q("#oLwH").hidden = ab2; } q("#oLs").textContent = ab2 ? "Abgeben und Prüfung abschliessen" : "Prüfung abschliessen";
      S.ovrLbl = !um ? "Übersteuern" : st ? "Stufe übersteuern" : w ? (ab2 ? "Übersteuern: abgeben, Prüfung läuft weiter" : "Übersteuern: Prüfung läuft weiter") : pr === "schluss" ? (ab2 ? "Übersteuern: freigeben und abgeben" : "Übersteuern: freigeben") : "Übersteuern"; if (fall !== 2) q("#oOk").textContent = S.ovrLbl; };
    d.addEventListener("change", upd); upd();
    q("#oNo").onclick = () => fin(null); d.addEventListener("cancel", e => { e.preventDefault(); fin(null); });
    q("#oOk").onclick = () => {
      const um = (q("input[name=ou]:checked") || {}).value || "", pr = (q("input[name=op]:checked") || {}).value || "";
      /* «Gleich abgeben» zählt nur beim Umfang «alle Stufen» (bei «nur diese Stufe» ist das Feld ausgeblendet und gilt nicht) */
      const o = { fall, umfang: um, pruefung: um === "stufe" ? "schluss" : pr, grund: q("#oG").value, bemerkung: q("#oB").value.trim(), vertretung: fall === 2 ? q("#oV").value : null, abgeben: um === "alle" && !!(q("#oA") && q("#oA").checked), abgKey: abg ? abg.key : null };
      const err = !um ? "Bitte wählen, was übersteuert wird." : um === "alle" && !pr ? "Bitte wählen, wie es mit der Prüfung weitergeht." : fall === 2 && !o.vertretung ? "Bitte wählen, wen du vertrittst." : o.bemerkung.length < 10 ? "Bitte eine Bemerkung mit mindestens 10 Zeichen schreiben." : o.umfang !== "stufe" && o.pruefung === "weiter" && !o.abgeben ? "«Prüfung läuft weiter» ist nur zusammen mit dem Abgeben sinnvoll. Bitte «Gleich abgeben» ankreuzen oder «Prüfung abschliessen» wählen." : "";
      if (err) { const lab = n => [...d.querySelectorAll("input[name=" + n + "]")].map(x => x.closest("label")); PFLICHT(q("#oE"), err, !um ? lab("ou") : um === "alle" && !pr ? lab("op") : fall === 2 && !o.vertretung ? q("#oV") : o.bemerkung.length < 10 ? q("#oB") : q("#oAl")); return; }
      if (fall !== 2) return fin(o);
      /* Fall 2: zweite Nachfrage mit Haken */
      d.innerHTML = '<h2 style="margin-top:0">⚠ Schritt 2 von 2 · Wirklich übersteuern?</h2><p>Du ' + (o.umfang === "stufe" ? "schliesst eine Stufe bei einem Dokument ab" : "gibst ein Dokument frei") + ', an dem du <b>nicht beteiligt</b> bist' + (o.umfang === "stufe" ? "" : ", und überspringst <b>" + offen.length + (offen.length === 1 ? " Stufe" : " Stufen") + "</b>") + '.</p>' +
        '<div class="ovrbox"><b>Das wird festgehalten und gemeldet</b><br>dein Name, Zeit, Version, Grund und Bemerkung<br>«in Vertretung von ' + esc(nameOf(o.vertretung)) + '»<br>Grund: ' + esc(o.grund) + ' · «' + esc(o.bemerkung) + '»</div>' +
        '<label class="chk1"><input type="checkbox" id="oC"> Ich bestätige, dass ich dieses Dokument in Vertretung übersteuere.</label>' +
        '<div class="btns"><button class="pri" id="oOk2" disabled>' + esc(S.ovrLbl || "Übersteuern") + '</button><button id="oNo2">Abbrechen</button></div>';
      q("#oC").focus(); q("#oC").onchange = () => { q("#oOk2").disabled = !q("#oC").checked; }; q("#oNo2").onclick = () => fin(null); q("#oOk2").onclick = () => fin(o);
    };
    d.showModal();
  });
}
/* Text im grünen Balken: mit Abgaben wird gesagt, wofür freigegeben ist und was noch offen bleibt */
function relBan(row, p) {
  if (p.bestand) { const e = p.bestand, ab = PROC.bestArt(e) === "abg"; return '<b>Bestand: vor der Einführung ' + (ab ? 'abgegeben' : 'freigegeben') + (p.abg ? ' für «' + esc(p.abg.name) + '»' : '') + '.</b><br><span class="small">Nicht in der Extension geprüft. Übernommen von ' + esc(nameOf(e.user)) + ' am ' + fmtDate(e.ts) + (PROC.bestDatum(e) ? ' · Stichtag ' + esc(PROC.bestDatum(e)) : '') + '. ' + (ab ? 'Eine neue Version läuft normal durch die Prüfung.' : 'Die Version kann wie nach einer Freigabe abgegeben werden.') + '</span>'; }
  const ab = abgOn() ? PROC.abgInfo(S.cfg, row) : null; if (!ab || !p.abg) return '<b>Freigegeben.</b> Alle Stufen sind für diese Version abgeschlossen.';
  const a = ab.list.find(x => x.key === p.abg.key) || p.abg, tf = ab.list.filter(x => x.terminFehlt && !x.done);
  /* Oben steht die neuste Abgabe dieser Version: Ist sie für eine spätere Abgabe schon abgegeben oder vorgemerkt (z. B. Vorabzug ausgelassen, Ausführung abgegeben), wird diese genannt */
  const sp = ab.list.slice(ab.list.findIndex(x => x.key === a.key) + 1), nDone = sp.filter(x => x.done && isCurF(row, x.done.versionId)).pop(), nPin = nDone ? null : sp.find(x => !x.done && !x.skip && x.pin && isCurF(row, x.pin.f)), z = nDone || nPin || a;
  const rest = ab.list.filter(x => x.key !== a.key && x.key !== z.key && !x.done && !x.skip);
  /* Für die Abgabe ist schon eine ältere Version abgegeben: sagen, was mit der neuen freigegebenen Version möglich ist (statt «alles erledigt») */
  const altAb = z === a && a.done && !isCurF(row, a.done.versionId), spaeter = ab.list.slice(ab.list.findIndex(x => x.key === a.key) + 1).some(x => x.done);
  let t = z !== a ? '<b>Für «' + esc(z.name) + '» freigegeben' + (nDone ? " und abgegeben" : ", vorgemerkt") + '.</b>' + (a.done ? '' : a.skip ? ' «' + esc(a.name) + '» ist ausgelassen.' : '')
    : '<b>Für «' + esc(a.name) + '» freigegeben' + (a.done && isCurF(row, a.done.versionId) ? " und abgegeben" : a.skip ? " («" + esc(a.name) + "» ist ausgelassen)" : a.pin && isCurF(row, a.pin.f) ? ", vorgemerkt" : "") + '.</b>';
  if (altAb) t += ' Für «' + esc(a.name) + '» ist schon ' + esc(abVer(row, a.done.versionId, a.key)) + ' abgegeben. ' + (a.ersatz ? (S.can.kopieren ? 'Version ' + VNR(row.rev) + ' kann <b>als Ersatz</b> abgegeben werden (Knopf unten).' : 'Version ' + VNR(row.rev) + ' kann als Ersatz abgegeben werden (Berechtigung «Abgaben»).') : spaeter ? 'Ein Ersatz ist nicht mehr möglich, weil inzwischen eine spätere Abgabe erfolgt ist. Für eine weitere Abgabe braucht es einen neuen Termin (Index) im Modellplan.' : 'Für eine weitere Abgabe braucht es einen neuen Termin (Index) im Modellplan.');
  if (rest.length) t += ' ' + esc(rest.map(x => "«" + x.name + "»").join(", ")) + (rest.length === 1 ? " ist" : " sind") + ' noch offen.'; else if (!altAb) t += z.done && isCurF(row, z.done.versionId) ? ' Alle Abgaben sind damit erledigt.' : nPin ? '' : ' Weitere Abgaben sind für dieses Dokument nicht geplant.'; /* «erledigt» nur nach erfolgter Abgabe dieser Version; sonst bleibt es bei «freigegeben» */
  if (tf.length) t += ' <span class="abw">Für ' + esc(tf.map(x => "«" + x.name + "»").join(", ")) + ' fehlt der Termin im Modellplan.</span>';
  return t;
}
/* Wahl der Abgabe nachträglich ändern */
function wahlDlg(row, w) {
  return new Promise(res => {
    const d = document.createElement("dialog");
    d.innerHTML = '<h2 style="margin-top:0">Abgabe für Version ' + VNR(row.rev) + ' ändern</h2><p class="mut small">' + esc(row.datei) + '</p>' +
      w.opts.map(a => '<label class="abopt' + (a.key === w.key ? " on" : "") + '"><input type="radio" name="abw" value="' + esc(a.key) + '"' + (a.key === w.key ? " checked" : "") + '> ' + abChip(a) + ' <span>Termin ' + fmtDate(a.termin) + (a.key === w.key ? ' · aktuell gewählt' : '') + '</span></label>').join("") +
      '<p class="abw small">Wird die Abgabe geändert, beginnt die Prüfung von Version ' + VNR(row.rev) + ' für die neue Abgabe von vorn. Bereits gemeldete Prüfungen dieser Version zählen dafür nicht.</p>' +
      '<div class="btns"><button class="pri" id="wOk">Ändern</button><button id="wNo">Abbrechen</button><span class="mut small">Die Änderung steht im Verlauf.</span></div>';
    document.body.appendChild(d);
    const fin = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#wOk").onclick = () => { const c = d.querySelector("input[name=abw]:checked"); fin(c ? c.value : null); };
    d.querySelector("#wNo").onclick = () => fin(null); d.addEventListener("cancel", e => { e.preventDefault(); fin(null); });
    d.showModal();
  });
}
/* Abgabe-Nachweis (liest die Dateien beim Empfänger): Warnungen «Kopie nicht mehr vorhanden» und «Version ohne Abgabe» erscheinen im Zeitstrahl beim betreffenden Eintrag.
   «Wiederherstellen» nur bei der neusten, nicht überholten Abgabe je Empfänger. */
async function fillNachweis(row) {
  const box = $("abNach"); if (!box) return;
  let list; try { list = await PROC.nachweis(row); } catch (e) { box.innerHTML = '<p class="small mut">Abgabe-Nachweis nicht lesbar: ' + esc(e.message) + '</p>'; return; }
  if ($("abNach") !== box || box.dataset.row !== String(row.n)) return;
  const evs = PROC.eventsOf(row), basis = n => n.ev.type === "adone" ? n.ev : (evs.filter(e => e.type === "adone" && e.stage === n.ev.stage && e.ts <= n.ev.ts).pop() || n.ev), nUeb = n => abUeb(row, basis(n));
  let rest = "";
  for (const n of list.filter(n => n.fremd || n.fehlt)) {
    const ub = nUeb(n), w = '<div class="hint abwarn zsw"><b>' + (n.fehlt ? "Kopie nicht mehr vorhanden" : "Version ohne Abgabe") + ':</b> ' + (n.fehlt ? 'Die abgegebene Datei in «' + esc(n.c.zielPfad || "") + '» wurde beim Empfänger nicht mehr gefunden.' + (!ub && S.can.kopieren ? ' <button class="sm" data-abrest="' + esc(n.ev.stage) + '" title="Dieselbe abgegebene Version nochmals in den Ordner des Empfängers legen. Das wird im Verlauf und in der Abgabeliste festgehalten.">Wiederherstellen …</button>' : '') : 'In «' + esc(n.c.zielPfad || "") + '» liegt inzwischen ' + (n.jetzt ? "Version " + VNR(n.jetzt) : "eine neuere Version") + ', zu der es keine Abgabe gibt (abgegeben wurde zuletzt V' + VNR(n.rev || "?") + '). Sie wurde von Hand hochgeladen oder ersetzt.') + '</div>';
    const b = basis(n), el = document.querySelector('#dZs .zse[data-ev="' + CSS.escape(b.stage + "|" + b.ts) + '"] .zsb');
    if (el) { const k = el.querySelector(".zsk"); k ? k.insertAdjacentHTML("beforebegin", w) : el.insertAdjacentHTML("beforeend", w); } else rest += w;
  }
  box.innerHTML = rest;
}

function show() {
  $("err").hidden = true;
  applyTabs(); loadCols(); $("bFit").hidden = !Object.keys(S.colW).length;
  if (!S.plan) { $("sub").textContent = "Noch kein Modellplan gewählt"; $("tPlan").innerHTML = '<tr><td class="mut">' + (S.can.einstellungen ? "Bitte unter «Einstellungen» den Modellplan wählen und speichern." : "Es ist noch kein Modellplan eingerichtet. Bitte wende dich an die Projektadministration.") + '</td></tr>'; $("kpis").innerHTML = ""; renderLists(); if (S.can.einstellungen) showTab("set"); return; }
  match(); for (const r of S.rows) { revInfo(r); }
  renderAbg(); renderFilters(); renderPlan(); renderLists(); applyTabs(); renderTestBar(); S.revsP = loadRevs();
  CLASHSTATE.laden(S.rows).then(n => { if (n) renderPlan(); }).catch(e => console.warn(e)); // geprüfte Versionen der letzten Kollisionsprüfungen (für «veraltet»)
  if (abgOn() && !TC.isPopout) PROC.syncReleases(S.cfg, S.rows).then(n => { if (n) { renderAbg(); renderPlan(); } }).catch(e => console.warn(e));
  if (!S.started) { S.started = true; if (PROC.einrichtung && S.can.einstellungen) { S.setCh = "start"; showTab("set"); renderSetNav(); } else if (S.mineN) showTab("mine"); }
  $("bCopy").hidden = true; // Bereitstellung abgelöst: kopiert wird nur noch beim Abgeben (Reiter «Abgaben»)
  if (S.cfg.tags && S.can.verwalten && !TC.isPopout) PROC.syncTags(S.cfg, S.rows).then(t => { if (t) fail(new Error(t.trim())); });
  { const open = S.rows.filter(r => (openPersons(r) || []).some(u => u !== myId())), late = open.filter(r => PROC.isLate(r)).length; $("bRemind").hidden = !(S.can.verwalten && open.length) || PROC.einrichtung; $("bRemind").textContent = "Prüfende erinnern" + (late ? " (" + late + " überfällig)" : "") + " …"; $("bRemind").classList.toggle("warnb", late > 0); }
  if (!TC.isPopout && !S.startLauf) fillTodos(false).catch(e => console.warn(e));
  viewLoad(); linkNachScan();
  if (!TC.isPopout && abgOn()) PROC.wahlTodos(S.cfg, S.rows).then(r => { if (r.sent) toast(r.sent + " Aufgabe(n) «Abgabe wählen» in Trimble Connect erstellt."); if (r.errors.length) console.warn("ToDo «Abgabe wählen»", r.errors); }).catch(e => console.warn(e));
  if (!TC.isPopout) PROC.closeOldTodos(S.rows, S.can.verwalten).then(r => { if (r.errors.length) console.warn("ToDos nicht geschlossen", r.errors); }).catch(e => console.warn(e));
  /* Im Hintergrund, einmal je Öffnen: Aufgaben zu erledigten Stufen schliessen und fehlende Aufgaben «Zurückgewiesen» nachholen (für Berechtigte) */
  if (!TC.isPopout && !show.aufg) { show.aufg = true; const rows = S.rows.slice();
    (async () => { try { await PROC.bgIdle(); const c = await PROC.closeDoneTodos(S.cfg, rows, S.can.verwalten); if (c.errors.length) console.warn("Aufgaben erledigter Stufen", c.errors);
      if (S.can.verwalten) { const n = await PROC.rejNachholen(S.cfg, rows); if (n.sent) toast(n.sent + " fehlende Aufgabe(n) «Zurückgewiesen» in Trimble Connect nachgeholt."); if (n.errors.length) console.warn("Aufgaben «Zurückgewiesen»", n.errors); } } catch (e) { console.warn("Aufgaben nachführen", e); } finally { show.aufg = false; } })(); }
  S.subStdTs = Date.now(); S.subStd = "Modellplan abgeglichen: " + fmtTime(S.subStdTs); subStd(); ordHint();
  if (!TC.isPopout) setTimeout(() => lueckenPruefen(false).catch(e => console.warn("Ordner prüfen", e)), 0); /* einmal täglich: Dateien aus dem Modellplan ausserhalb der gewählten Ordner? */
  if (!TC.isPopout && !show.verGeprueft) { show.verGeprueft = true; verStand().catch(e => console.warn("Versionsstand", e)); }
}
/* Mit welcher Version wurde dieses Projekt zuletzt bearbeitet? Liegt sie über der eigenen (z. B. nach dem Zurückstellen oder wenn jemand den Testkanal benutzt hat),
   erscheint ein Hinweis: Einträge der neueren Version zeigt diese Version womöglich nicht richtig. Die eigene, höhere Nummer wird im Hintergrund vermerkt. */
async function verStand() {
  const ich = TC.appVersion(), txt = TC.appVersionText(); if (!ich) return; const st = (await TC.readJson("version.json")) || {}, max = st.text ? TC.verZahl(st.text) : TC.verZahl(st.max);
  if (max > ich) fail(new Error("Hinweis: Dieses Projekt wurde schon mit einer neueren Version der Extension bearbeitet (Version " + (st.text || st.max) + (st.kanal ? ", " + st.kanal : "") + "; du arbeitest mit Version " + txt + "). Einträge der neueren Version zeigt diese Version womöglich nicht richtig an. Bitte die Projektadministration fragen, welche Version gilt."));
  else if (ich > max && S.can.nutzen) PROC.bg("Versionsstand", () => TC.writeJson("version.json", { text: txt, kanal: TC.kanalText, am: new Date().toISOString() }));
}
async function refresh() {
  $("bRefresh").disabled = true;
  try {
    $("sub").textContent = "Lese Einstellungen…";
    TC.onDatenSuche = n => { $("sub").textContent = "Suche den Datenordner der Extension… " + n + " Ordner"; };
    /* Zuerst die Einstellungen: Sie sagen, welche Ordner gelesen werden (Einstellungen › Ordner) */
    const cfg = await TC.readJson("config.json"); await ignProjektLaden(); if (cfg) S.cfg = cfg; if (S.cfg.tags === undefined) S.cfg.tags = true; /* Vorgabe: Prüfstand als Kennung setzen */ TC.applyLogo(S.cfg);
    if (!cfg && !S.cfg.zustand) S.cfg.zustand = "einrichtung"; /* neues Projekt (noch keine config.json): beginnt in der Einrichtung; ohne Angabe gilt sonst «aktiv» */
    PROC.setZustand(S.cfg);
    $("sub").textContent = "Lese Dateien im Projekt…";
    S.files = await TC.listAllFiles((folders, files) => { $("sub").textContent = "Lese Dateien im Projekt… " + folders + " Ordner, " + files + " Dateien"; }, S.cfg);
    ordPfadeNachfuehren();
    await PROC.loadMembers(); S.members = PROC.members; S.isAdmin = PROC.isAdmin; await PROC.loadGroups(); await PROC.loadRights(S.cfg);
    if (!S.can.nutzen) { S.noAccess = true; document.querySelector("main").innerHTML = '<h1>Prüfung &amp; Freigabe</h1><div class="warn">Du hast keine Berechtigung für diese Extension. Bitte wende dich an die Projektadministration.</div>'; return; }
    if (PROC.einrichtung && !PROC.einrZugang(S.cfg)) { S.noAccess = true; document.querySelector("main").innerHTML = PROC.einrSeite("Prüfung &amp; Freigabe"); return; }
    renderEinrBar();
    await PROC.load();
    if (S.cfg.planFileId && !S.files.some(f => f.id === S.cfg.planFileId)) throw new Error("Der gespeicherte Modellplan wurde im Projekt nicht mehr gefunden. Bitte unter «Einstellungen» neu wählen.");
    await loadWorkbook(); planUnlesbar();
    renderSettings(); show(); S.cfgSaved = cfgSnap(); updDirty();
    bcfLaden(); /* BCF-Themen im Hintergrund lesen und zuordnen (Spalten «BCF» und «Rückmeldung …») */
  } catch (e) { fail(e); renderSettings(); applyTabs(); if (S.can.einstellungen || !S.cfg.planFileId) { document.querySelector('.tabs [data-tab=set]').hidden = false; showTab("set"); } $("sub").textContent = ""; }
  $("bRefresh").disabled = false;
}
async function start() {
  try {
    await TC.connect();
    TC.servePopout(); // auch aus dem eigenen Fenster heraus weitere Fenster (Planvergleich) bedienen
    if (!TC.isPopout) { $("bPop").disabled = false; try { await TC.api.ui.setMenu({ title: TC.menuTitel("Prüfung & Freigabe"), icon: new URL("../icon-freigabe.png", location.href).href, command: "freigabe_main" }); } catch (e) { /* optional */ } }
    else $("bPop").hidden = true;
    await TC.getProject(); TC.user = await TC.api.user.getUser(); await TC.getToken();
    await refresh();
  } catch (e) { fail(e); $("sub").textContent = "Keine Verbindung"; }
}
document.querySelectorAll(".tabs button[data-tab]").forEach(b => b.onclick = async () => {
  /* Einstellungen mit ungespeicherten Änderungen verlassen: nachfragen, sonst gälten sie bis zum Neuladen nur auf diesem Bildschirm */
  if (S.dirty && !$("tab-set").hidden && b.dataset.tab !== "set") { if (!await confirmDlg("Ungespeicherte Änderungen", "<p>Du hast Einstellungen geändert, aber noch nicht gespeichert. Ohne Speichern gehen sie verloren.</p>", "Ohne Speichern verlassen")) return; await refresh(); }
  showTab(b.dataset.tab);
});
let deb = null; $("fQ").oninput = () => { clearTimeout(deb); deb = setTimeout(renderPlan, 150); };
/* ---- Modelldetail: Prozess, Prüfungen ---- */
let detailRow = null;
/* zu: Stufe ist abgeschlossen (z. B. übersteuert) – wer nicht gemeldet hat, hat «nicht geprüft», nicht «offen» */
const votePill = (v, zu, durch) => '<span class="pill ' + (v ? (v.value === "nok" ? "p-bad" : "p-ok") : "p-n") + '">' + (v ? PROC.VOTES[v.value] : zu ? (durch ? "nicht nötig" : "nicht geprüft") : "offen") + '</span>';
const isPdf = row => !!row.file && PLAN.ext(row.file.name) === "pdf";
/* Planvergleich und Prüfung für PDF: eigenes, verschiebbares Fenster (pdf.html) */
function openCmp(row) {
  if (!PDFCMP.openWindow(row.file, myId() !== PROC.realId ? myId() : "")) fail(new Error("Das Fenster wurde blockiert (Popup-Blocker). Bitte Pop-ups für diese Seite erlauben."));
}
/* Das Planvergleich-Fenster meldet, wenn dort verglichen oder eine Prüfung gemeldet wurde */
window.addEventListener("message", async ev => {
  if (ev.origin !== location.origin || !ev.data || ev.data.src !== "freigabe-pdf") return;
  try {
    await PROC.load();
    const row = (S.rows || []).find(r => r.file && r.file.id === ev.data.fileId); if (!row) return;
    row.proc = PROC.state(S.cfg, row); revInfo(row); PLAN.linkProc(S.rows); renderPlan(); renderMine();
    if (detailRow === row && $("dlg").open) await renderDetail();
  } catch (e) { console.warn(e); }
});
const detailZeigt = row => !!row && detailRow === row && $("dlg").open;
const MSG_ERR = /^(Fehler|Nicht gespeichert)|Abgeben nicht möglich:|wurde nicht gespeichert/;
/* Während für ein Dokument gespeichert wird: Hinweis zuoberst im Fenster, alle Knöpfe und Felder gesperrt (ausser «Schliessen») */
function detailBusy(row, text) { row._busy = text || null; if (detailZeigt(row)) detailSperre(row); }
function detailSperre(row) {
  const b = $("dlgBody"); let el = $("dBusy"); if (!row._busy) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement("div"); el.id = "dBusy"; el.className = "hint dbusy"; el.setAttribute("role", "status"); const top = b.querySelector(".top"); if (top) top.after(el); else b.prepend(el); }
  el.textContent = row._busy; b.querySelectorAll("button, input, select, textarea").forEach(x => { if (x.id !== "dClose" && !(x.dataset && (x.dataset.dtab || x.dataset.zsf !== undefined || x.dataset.logf !== undefined || x.dataset.zsgo))) x.disabled = true; }); /* Reiter und Filter bleiben bedienbar */
}
/* forRow: das Dokument, zu dem die Meldung gehört. Zeigt das Fenster inzwischen ein anderes Dokument (oder ist es zu), erscheint die Meldung oben als bleibende Meldung
   mit dem Namen des Dokuments – nie im Fenster eines anderen Dokuments. */
let detailSeq = 0;
/* ---- Detailfenster: fester Kopf und Reiter «Übersicht» · «Zeitstrahl» · «BCF» · «Verlauf»; nur der Inhalt des Reiters rollt ----
   Alle Reiter werden zusammen gezeichnet (nur einer ist sichtbar), damit Knöpfe und Nachladen (Abgabe-Nachweis) wie bisher funktionieren.
   Der gewählte Reiter gilt für die Sitzung; der Sprung aus der Spalte «BCF …» zeigt einmalig den Reiter BCF; wer «Meine Prüfung» zu melden hat, sieht beim Öffnen immer «Übersicht». */
const D_TABS = [["ov", "Übersicht"], ["zs", "Zeitstrahl"], ["bcf", "BCF"], ["log", "Verlauf"]];
try { S.dTab = sessionStorage.getItem("bs-pf-dtab") || ""; } catch (e) { S.dTab = ""; }
S.zsF = ""; S.logF = ""; S.dOpen = new Set();
const ZS_MAX = 12, LOG_MAX = 20;
/* Stufen einer Prüfung als senkrechte Liste (Personen, Ergebnis, BCF, IDS). live: aktuelle Version (IDS-Ergebnis der laufenden Stufe) */
function stufenHtml(row, p, checksAlle, live) {
  const sym = { g: "✓", o: "✓", r: "✕", w: "!", b: "–" }, kindTxt = { g: ["akzeptiert", "p-ok"], o: ["akzeptiert (mit Bemerkungen)", "p-ok"], r: ["abgelehnt", "p-bad"], w: ["übersteuert – nicht geprüft", "p-wait"], b: ["vor Einführung – nicht in der Extension geprüft", "p-best"] };
  return '<div class="dstl">' + p.stages.map((st, i) => {
    const k = PROC.stageKind(st, i === p.index), fut = i > p.index && p.status !== "released", n = Object.keys(st.votes).length;
    const pill = st.complete ? '<span class="pill ' + (kindTxt[k] || ["", "p-n"])[1] + '">' + (kindTxt[k] || ["abgeschlossen"])[0] + '</span>' + (st.doneTs && !st.bestand ? ' <span class="mut small">' + fmtDate(st.doneTs) + '</span>' : '') : i === p.index ? (st.persons.length ? '<span class="pill p-wait">läuft · ' + (st.eine ? 'eine Person genügt' : n + ' von ' + st.persons.length) + '</span>' : '<span class="pill p-wait">niemand zugewiesen</span>') : (st.eine ? '<span class="mut small">eine Person genügt</span>' : '');
    let b = '<div class="dst' + (fut ? " fut" : "") + '"><span class="ci ' + k + '">' + (sym[k] || (i + 1)) + '</span><div><b>' + (i + 1) + ' ' + esc(st.name) + '</b> ' + pill + (st.closedEarly && k !== "w" ? ' <span class="pill p-wait">vorzeitig abgeschlossen</span>' : '') + (st.closedBy ? ' <span class="mut small">' + (n ? "abgeschlossen" : "übersteuert") + ' von ' + esc(shortName(st.closedBy)) + '</span>' : '') + (st.durch ? ' <span class="mut small">erledigt durch ' + esc(shortName(st.durch)) + ' (eine Person genügt)</span>' : '');
    if (fut) b += '<div class="pl">' + (esc(st.persons.map(shortName).join(", ")) || "niemand zugewiesen") + '</div>';
    else if (!st.bestand) b += st.persons.map(u => { const v = st.votes[u], c = v && v.content ? v.content : {}, ck = live ? PROC.idsFuer(checksAlle, p, st, u, i === p.index && p.status === "running") : null;
      return '<div class="pl"><span><b>' + esc(nameOf(u)) + '</b></span>' + votePill(v, st.complete, st.durch) + (v ? '<span class="mut small">' + fmtTime(v.ts) + '</span>' : '') + (c.bcf && c.bcf.guid ? '<button class="lk" data-bcf="' + esc(c.bcf.guid) + '" title="' + esc("BCF-Thema öffnen: " + (c.bcf.titel || "")) + '">BCF-Thema öffnen</button>' : '') + (ck ? '<button class="lk" data-ids="' + ck.ts + '|' + esc(ck.user) + '" title="' + esc("IDS-Ergebnis im 3D-Viewer ansehen: " + ck.pass + " erfüllt, " + ck.fail + " nicht erfüllt") + '">IDS-Ergebnis</button>' : '') +
        (c.kommentar ? '<span class="c">«' + esc(c.kommentar) + '»</span>' : '') + (c.sammel ? '<span class="c">Sammel-Meldung</span>' : '') + (c.ohne && c.ohne.length ? '<span class="c">' + esc(OHNE(c.ohne)) + '</span>' : '') + (CLASHSTATE.meldeVermerk(c) ? '<span class="c">' + esc(CLASHSTATE.meldeVermerk(c)) + '</span>' : '') + '</div>'; }).join("") || '<div class="pl mut">Niemand zugewiesen.</div>';
    return b + '</div></div>';
  }).join("") + '</div>';
}
/* Kurzform einer Prüfung: «2 von 3 Stufen» und Marken */
function pruefKurz(row, p, f) {
  const nSt = p.stages.length, fertig = p.stages.filter(s => s.complete).length, kinds = p.stages.map((s, i) => PROC.stageKind(s, i === p.index)), cur = p.stages[Math.min(Math.max(p.index, 0), nSt - 1)] || {};
  if (p.nicht) return '<span class="pill p-best">aus der Prüfung genommen</span>';
  if (p.bestand) return '<span class="pill p-best">Bestand</span> <span class="mut small">vor der Einführung ' + (PROC.bestArt(p.bestand) === "abg" ? "abgegeben" : "freigegeben") + '</span>';
  let t = '<span class="zsn">' + fertig + ' von ' + nSt + (nSt === 1 ? ' Stufe' : ' Stufen') + '</span> ' + (p.status === "released" ? '<span class="pill p-ok">' + (kinds.includes("o") ? "akzeptiert (mit Bemerkungen)" : "akzeptiert") + '</span>' : p.status === "rejected" ? '<span class="pill p-bad">zurückgewiesen in «' + esc(cur.name || "") + '»</span>' : p.status === "unassigned" ? '<span class="pill p-wait">niemand zugewiesen</span>' : p.status === "running" ? '<span class="pill p-wait">läuft: ' + esc(cur.name || "") + '</span>' : '<span class="pill p-n">nicht begonnen</span>');
  if (kinds.includes("w") || ovrPill(row, f || row.fassung)) t += ' <span class="pill p-wait">übersteuert</span>';
  return t;
}
/* Nach dem Laden: welche Version, welches Datum (für Zeitstrahl) */
const zsVer = (row, f) => { const n = !f || isCurF(row, f) ? row.rev : row.revOf ? row.revOf(f) : null; return n ? "Version " + VNR(n) : "frühere Version"; };
const zsKurzV = (row, f) => { const n = !f || isCurF(row, f) ? row.rev : row.revOf ? row.revOf(f) : null; return n ? "V" + VNR(n) : "V?"; };
const zsTs = d => { const t = d ? new Date(d).getTime() : NaN; return isNaN(t) ? null : t; };
/* Knöpfe einer Abgabe (nur bei nicht überholten Einträgen) */
function abKnoepfe(row, a, ab) {
  let b = "";
  if (a.done && !a.done.bestand) {
    if (S.can.kopieren && a.zielOrdnerId && PROC.linkOn(S.cfg) && row.file && /\.ifc$/i.test(row.file.name)) b += '<button class="sm" data-ablink="' + esc(a.key) + '" title="Das abgegebene Modell nochmals mit den heute bekannten Links auf die Dokumente schreiben. Beim Empfänger entsteht eine neue Version; unsere Version bleibt. Gibt es nichts Neues einzutragen, geschieht nichts.">Links nachliefern …</button>';
    if (S.can.kopieren && a.ersatz) b += '<button class="sm" data-abers="' + esc(a.key) + '" title="Für «' + esc(a.name) + '» ist schon ' + esc(abVer(row, a.done.versionId, a.key)) + ' abgegeben. Solange keine spätere Abgabe erfolgt ist, kann die neuere freigegebene Version als Ersatz abgegeben werden (mit Rückfrage).">' + esc(abVer(row, a.ersatz.f)) + ' als Ersatz abgeben …</button>';
    return b;
  }
  if (a.done) return "";
  if (S.can.kopieren && !row.mit && a.pin && !a.skip && !a.terminFehlt && !abIsBusy(row, a.key)) b += '<button class="sm pri" data-dabgo="' + esc(a.key) + '"' + (abDis() || ' title="Die vorgemerkte ' + esc(abVer(row, a.pin.f)) + ' für «' + esc(a.name) + '» abgeben (mit Rückfrage)"') + '>Abgeben</button>';
  if (S.can.kopieren && abCands(row, a).length > (a.pin ? 1 : 0)) b += '<button class="sm" data-abpin="' + esc(a.key) + '">Andere Version vormerken …</button>';
  if (S.can.kopieren && !a.vorBest && (a.skip || abActive(row, a))) b += '<button class="sm" data-abskip="' + esc(a.key) + '" data-on="' + (a.skip ? 0 : 1) + '" title="' + (a.skip ? "Das Dokument zählt wieder zum Paket dieser Abgabe" : "Das Dokument wird für diese Abgabe ausgelassen; neue Versionen laufen direkt für die nächste Abgabe") + '">' + (a.skip ? "Wieder aufnehmen" : "Aus Paket nehmen") + '</button>';
  if (ab && ab.wahl && ab.wahl.key === a.key && canChoose(row)) b += '<button class="sm" data-abwahl="1" title="Die Version einer anderen Abgabe zuordnen. Die Prüfung beginnt dann für diese Abgabe neu.">Abgabe ändern …</button>';
  return b;
}
/* Hinweise zu einer offenen Abgabe: Kopie liegt schon beim Empfänger (nachtragen), nochmals einreichen, direkt vormerken */
function abHinweise(row, a, ab) {
  const p = row.proc, can = S.can.kopieren || S.can.verwalten; let h = "";
  const f = !a.done && S.can.kopieren ? PROC.abgNachtragFund(S.cfg, row, a) : null;
  if (f) h += '<div class="hint abwarn abnach"><b>Kopie beim Empfänger, aber keine Abgabe festgehalten:</b> In «' + esc(f.datei.path || "") + '» liegt eine Kopie von ' + esc(abVer(row, a.pin.f)) + (f.art === "inhalt" ? ' (gleicher Inhalt)' : ' (nach dem Beginn des Abgebens geschrieben)') + ', im Protokoll fehlt aber der Eintrag für «' + esc(a.name) + '». <button class="sm" data-abnach="' + esc(a.key) + '" title="Schreibt nur den fehlenden Eintrag. Es wird nichts nochmals kopiert; im Verlauf steht «nachgetragen».">Abgabe nachtragen …</button></div>';
  if (ab && ab.wahl && ab.wahl.key === a.key && ab.forCur) h += '<p class="small zsh">Version ' + VNR(row.rev) + ' läuft für «' + esc(a.name) + '» – gewählt von ' + esc(shortName(ab.forCur.user)) + ' am ' + fmtDate(ab.forCur.ts) + '.</p>';
  if (ab && ab.next && ab.next.key === a.key && p.status === "released") {
    const curA = ab.cur && ab.list.find(x => x.key === ab.cur.key), direkt = curA && curA.skip && !curA.done && ab.next.cands.some(e => isCurF(row, e.versionId));
    if (direkt) h += '<p class="small zsh">«' + esc(curA.name) + '» ist ausgelassen. Version ' + VNR(row.rev) + ' hat alle Stufen von «' + esc(ab.next.name) + '» durchlaufen und kann direkt dafür vorgemerkt werden.' + (can ? ' <button class="sm pri" data-abdir="' + esc(ab.next.key) + '">Version ' + VNR(row.rev) + ' für «' + esc(ab.next.name) + '» vormerken</button>' : '') + '</p>';
    else h += '<p class="small zsh">Version ' + VNR(row.rev) + ' ist für «' + esc(ab.cur.name) + (p.bestand ? '» als Bestand übernommen' : '» freigegeben') + '. Soll dieselbe Version auch für «' + esc(ab.next.name) + '» gelten, muss sie dafür nochmals durch die Prüfung.' + (can ? ' <button class="sm" data-absub="' + esc(ab.next.key) + '">Version ' + VNR(row.rev) + ' für «' + esc(ab.next.name) + '» einreichen …</button>' : '') + '</p>';
  }
  return h;
}
/* Einträge des Zeitstrahls: Versionen, Prüfungsrunden, Abgaben (mit Nachträgen als Unterzeilen), offene Abgaben mit Termin, BCF-Themen.
   Je Eintrag: { id, k (abg|ver|pr|bcf), ts (Sortierung; offene ohne Termin zuoberst), dat (Text links), cls (Farbe des Punkts), html } */
async function zsEintraege(row, p, ab, checksAlle) {
  const evs = PROC.eventsOf(row), out = []; let nr = 0;
  await Promise.all(evs.filter(e => /^(adone|alink|arest|best)$/.test(e.type)).map(e => PROC.content(e)));
  const add = o => { o.id = o.id || "zs-" + (++nr); out.push(o); return o; };
  /* Versionen (Liste von Trimble Connect; sonst aktuelle Version und die Versionen aus dem Protokoll) */
  const rl = row.file ? (S.revList[row.file.id] || []).slice().sort((x, y) => x.n - y.n) : [];
  if (rl.length) for (const v of rl) { const same = rl.filter(w => w.n < v.n && w.keys.some(k => v.keys.includes(k))).map(w => VNR(w.n)), ts = zsTs(v.date);
    add({ id: zsVerId(v.n), k: "ver", ts: ts || 0, dat: ts ? fmtDate(ts) : "", cls: "ver", html: '<b>Version ' + VNR(v.n) + '</b> hochgeladen' + (same.length ? ' · <span class="mut">gleicher Inhalt wie Version ' + esc(same.join(", ")) + '</span>' : '') + (v.n === row.rev ? ' <span class="pill p-n">aktuell</span>' : '') }); }
  else if (row.file) { const ts = zsTs(row.file.modifiedOn), same = (verLines(row)[0] || {}).same || [];
    add({ id: row.rev ? zsVerId(row.rev) : null, k: "ver", ts: ts || 0, dat: fmtDate(ts), cls: "ver", html: '<b>' + esc(revTxt(row.rev)) + '</b> hochgeladen' + (same.length ? ' · <span class="mut">gleicher Inhalt wie Version ' + esc(same.map(VNR).join(", ")) + '</span>' : '') + ' <span class="pill p-n">aktuell</span>' });
    for (const vid of PROC.otherVersions(row)) { const t0 = Math.min(...evs.filter(e => e.versionId === vid).map(e => e.ts)); add({ id: zsVerId(row.revOf ? row.revOf(vid) : null, vid), k: "ver", ts: isFinite(t0) ? t0 : 0, dat: isFinite(t0) ? fmtDate(t0) : "", cls: "ver", html: '<b>' + esc(abVer(row, vid)) + '</b> <span class="mut small">(erster Eintrag im Protokoll)</span>' }); } }
  /* Prüfungsrunden je Version */
  for (const vid of [null].concat(PROC.otherVersions(row))) {
    const st = vid ? PROC.state(S.cfg, row, vid) : p; if (!st || !st.stages || st.nicht) continue;
    if (vid) await Promise.all(st.stages.flatMap(s => Object.values(s.votes).map(v => PROC.content(v))));
    const akt = st.stages.some(s => s.complete || Object.keys(s.votes).length); if (!akt && (vid || st.status === "none")) continue;
    if (st.bestand && !vid) continue; /* Bestand steht als eigener Eintrag (unten) */
    const tl = st.stages.flatMap(s => Object.values(s.votes).map(v => v.ts).concat(s.doneTs && !s.bestand ? [s.doneTs] : [])), ts = tl.length ? Math.max(...tl) : (zsTs(row.file && row.file.modifiedOn) || 0);
    const key = "pr-" + (vid || "cur"), open = S.dOpen.has(key);
    add({ k: "pr", ts, dat: fmtDate(ts), cls: st.status === "released" ? "ok" : st.status === "rejected" ? "bad" : "blue", html: '<b>Prüfung</b> ' + esc(vid ? abVer(row, vid) : revTxt(row.rev)) + ' · ' + pruefKurz(row, st, vid || null) +
      '<details class="zsd" data-keep="' + key + '"' + (open ? " open" : "") + '><summary class="small">' + esc(st.stages.map(s => s.name).join(", ")) + '</summary>' + stufenHtml(row, st, vid ? [] : checksAlle, !vid) + '</details>' });
  }
  /* Bestand (vor der Einführung) */
  for (const e of PROC.bestList(row)) { const art = PROC.bestArt(e), c = e.content || {}, cur = isCurF(row, e.versionId);
    if (art === "abg") { const a = ab && ab.list.find(x => x.key === e.stage && x.done && x.done.bestand === e);
      add({ id: a ? "zsA-" + a.key : null, k: "abg", ts: e.ts, dat: fmtDate(e.ts), cls: "best", html: abChip({ key: e.stage, name: c.abgabe || abName(e.stage) }) + ' <b>abgegeben</b> · ' + esc(cur ? revTxt(row.rev) : abVer(row, e.versionId)) + ' <span class="pill p-best">Bestand</span> <span class="mut small">vor ' + esc(PROC.bestDatum(e) || "Einführung") + ', ohne Nachweis der Extension</span>' + (c.fund && c.fund.pfad ? '<div class="small mut">Kopie gefunden in ' + esc(c.fund.pfad) + '</div>' : '') + '<div class="small mut">↳ übernommen von ' + esc(shortName(e.user)) + ' am ' + fmtDate(e.ts) + '</div>' }); }
    else add({ k: "pr", ts: e.ts, dat: fmtDate(e.ts), cls: "best", html: '<b>Bestand</b> · ' + esc(cur ? revTxt(row.rev) : abVer(row, e.versionId)) + ' ' + esc(PROC.BEST[art] || art) + ' <span class="mut small">· übernommen von ' + esc(shortName(e.user)) + '</span>' });
  }
  /* Abgaben: je Eintrag «abgegeben» ein Punkt; Nachträge (Links, wiederhergestellt, nachgetragen, ersetzt) als Unterzeilen */
  const dones = evs.filter(e => e.type === "adone");
  for (const e of dones) {
    const c = e.content || {}, gl = dones.filter(x => x.stage === e.stage), next = gl[gl.indexOf(e) + 1] || null, a = ab ? ab.list.find(x => x.key === e.stage) : null, last = !!a && a.done === e;
    const ueb = !next ? abUeb(row, e) : null, aktiv = last && !ueb, mk = PROC.abgMerk(e);
    let h = abChip({ key: e.stage, name: c.abgabe || abName(e.stage) }) + ' <b>abgegeben</b> · ' + esc(zsVer(row, e.versionId)) + (abZielV(row, e) ? ' →' + abZielV(row, e) : '') + ovrPill(row, e.versionId, e.ts) + (mk.includes("e") ? ' <span class="pill p-n" title="Diese Version hat eine frühere Abgabe für dieselbe Abgabe ersetzt.">Ersatz</span>' : '') + (aktiv ? linkPill(row, e) + fremdPill(row, a) : '');
    if (ueb) h += ' <span class="mut small zsueb">überholt durch «' + esc(ueb.name) + '»</span>';
    else if (next) h += ' <span class="mut small zsueb">ersetzt durch ' + esc(zsVer(row, next.versionId)) + '</span>';
    h += '<div class="small mut zspf">' + (c.zielPfad ? esc(c.zielPfad) : 'nur festgehalten, ohne Kopie') + ((c.begleitdateien || []).length ? ' · mit Begleitdatei ' + esc(c.begleitdateien.join(", ")) : '') + ' · ' + esc(shortName(e.user)) + ', ' + fmtTime(e.ts) + '</div>';
    const sub = [];
    if (mk.includes("n") || c.nachgetragen) sub.push({ ts: e.ts, t: 'Eintrag nachgetragen – die Kopie lag schon beim Empfänger' });
    if (c.linkText && !c.nachgetragen) sub.push({ ts: e.ts, t: c.linkText });
    for (const x of evs.filter(x => (x.type === "alink" || x.type === "arest") && x.stage === e.stage && x.versionId === e.versionId && x.ts > e.ts && (!next || x.ts < next.ts))) { const xc = x.content || {}, z = PROC.zielRev(x);
      sub.push({ ts: x.ts, t: (x.type === "alink" ? "Nachtrag Links" + (xc.linkText ? ": " + xc.linkText : "") : "beim Empfänger wiederhergestellt" + (String(xc.linkText || "").replace(/^wiederhergestellt;?\s*/, "") ? ": " + String(xc.linkText).replace(/^wiederhergestellt;?\s*/, "") : "")) + (z ? " · jetzt V" + VNR(z) + " beim Empfänger" : "") + " · " + shortName(x.user) }); }
    if (next) sub.push({ ts: next.ts, t: "ersetzt durch " + zsVer(row, next.versionId) + " (Ersatz)" });
    h += sub.sort((x, y) => x.ts - y.ts).map(s => '<div class="small zssub">↳ <span class="mut">' + fmtTime(s.ts) + '</span> ' + esc(PLUR(s.t)) + '</div>').join("");
    if (aktiv) { const k = abKnoepfe(row, a, ab); if (k) h += '<div class="btns zsk">' + k + '</div>'; }
    add({ id: last ? "zsA-" + e.stage : null, k: "abg", ts: e.ts, dat: fmtDate(e.ts), cls: ueb || next ? "alt" : "ok", ev: e.stage + "|" + e.ts, html: h });
  }
  /* Offene, vorgemerkte und ausgelassene Abgaben mit Termin (in der Zukunft zuoberst; ohne Termin ganz oben) */
  for (const a of ab ? ab.list : []) { if (a.done) continue;
    const t = zsTs(a.termin), lauf = abRunning(row, a), cls = a.skip ? "aus" : a.pin || lauf ? "wait" : "plan";
    let h = abChip(a) + ' ' + abLine(row, a);
    h += abHinweise(row, a, ab); const k = abKnoepfe(row, a, ab); if (k) h += '<div class="btns zsk">' + k + '</div>';
    add({ id: "zsA-" + a.key, k: "abg", ts: t || 8e15 - ab.list.indexOf(a), dat: a.terminFehlt ? "Termin fehlt" : t ? fmtDate(t) : "ohne Termin", cls, html: h });
  }
  /* BCF-Themen: erstellt und erledigt */
  for (const x of bcfLogEvs(row)) { const c = x.content || {};
    add({ k: "bcf", ts: x.ts, dat: fmtDate(x.ts), cls: x.value === "neu" ? "bcf" : "ok", html: '<b>BCF-Thema ' + (x.value === "neu" ? "erstellt" : "erledigt") + '</b> «' + esc(c.titel || "") + '» <span class="mut small">' + esc([c.herkunft, c.version, x._wer].filter(v => v && v !== "–").join(" · ")) + '</span> <button class="lk small" data-bcf="' + esc(c.guid) + '" title="BCF-Thema im Viewer öffnen">öffnen</button>' }); }
  return out.sort((x, y) => y.ts - x.ts);
}
function zsHtml(list) {
  const n = k => list.filter(x => x.k === k).length, f = [["", "alles"], ["abg", "Abgaben"], ["ver", "Versionen"], ["pr", "Prüfung"], ["bcf", "BCF"]];
  return '<div class="zsf" role="group" aria-label="Filter">' + f.map(([k, t]) => '<button type="button" class="sm' + (S.zsF === k ? " on" : "") + '" data-zsf="' + k + '" aria-pressed="' + (S.zsF === k) + '">' + t + (k ? ' <span class="mut">' + n(k) + '</span>' : '') + '</button>').join("") + '<span class="sp"></span><span class="mut small">neuste zuoberst</span></div>' +
    (list.length ? '<ol class="zsl">' + list.map(x => '<li class="zse zs-' + x.cls + '" id="' + esc(x.id) + '" data-k="' + x.k + '"' + (x.ev ? ' data-ev="' + esc(x.ev) + '"' : '') + '><span class="zsdat">' + esc(x.dat || "") + '</span><span class="zsp" aria-hidden="true"></span><div class="zsb">' + x.html + '</div></li>').join("") + '</ol><button type="button" class="lk small" id="zsMehr" hidden></button><p class="mut small" id="zsLeer" hidden>Keine Einträge für diesen Filter.</p>'
      : '<p class="mut small">Noch keine Einträge.</p>');
}
/* Filter und Einklappen (ab dem 12. Eintrag) anwenden */
function zsApply() {
  const l = [...document.querySelectorAll("#dZs .zse")], vis = l.filter(x => !S.zsF || x.dataset.k === S.zsF), m = $("zsMehr");
  l.forEach(x => { x.hidden = true; }); vis.forEach((x, i) => { x.hidden = !S.zsAlle && i >= ZS_MAX; });
  if (m) { const rest = vis.length - ZS_MAX; m.hidden = rest <= 0; m.textContent = rest <= 0 ? "" : S.zsAlle ? "ältere Einträge ausblenden" : "▸ " + rest + (rest === 1 ? " älteren Eintrag zeigen" : " ältere Einträge zeigen"); }
  if ($("zsLeer")) $("zsLeer").hidden = vis.length > 0;
  document.querySelectorAll("#dZs [data-zsf]").forEach(b => { const on = b.dataset.zsf === S.zsF; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
}
/* Waagrechter Zeitstrahl der Abgaben in der eingestellten Reihenfolge (Übersicht); Klick → Reiter Zeitstrahl an dieser Stelle */
function zsQuer(row, ab) {
  if (!ab || !ab.list.length) return "";
  const pt = a => { let cls, l1, l2 = ""; const mk = [];
    if (a.done && a.done.bestand) { cls = "ok best"; l1 = "Bestand"; l2 = "vor " + (PROC.bestDatum(a.done.bestand) || "Einführung"); }
    else if (a.done) { const ub = abUeb(row, a.done), z = PROC.zielRev(PROC.zielStand(row, a.done)) || PROC.zielRev(a.done), n = ub ? 0 : PROC.linkFehl(row, a.done);
      cls = "ok"; l1 = fmtDate(a.done.ts); l2 = zsKurzV(row, a.done.versionId) + (z ? " → V" + VNR(z) : "");
      if (n) mk.push(n + (n === 1 ? " Link fehlt" : " Links fehlen")); if (ovrPill(row, a.done.versionId, a.done.ts)) mk.push("übersteuert"); if (PROC.abgMerk(a.done).includes("e")) mk.push("Ersatz"); if (ub) mk.push("überholt"); }
    else if (a.skip) { cls = "aus"; l1 = a.vorBest ? "erledigt (Bestand)" : "ausgelassen"; }
    else if (a.pin) { cls = "wait"; l1 = "vorgemerkt"; l2 = a.terminFehlt ? "Termin fehlt" : a.termin ? fmtDate(a.termin) : "ohne Termin"; if (ovrPill(row, a.pin.f, a.pin.ts)) mk.push("übersteuert"); }
    else if (abRunning(row, a)) { cls = "wait"; l1 = "in Prüfung"; l2 = a.terminFehlt ? "Termin fehlt" : a.termin ? fmtDate(a.termin) : "ohne Termin"; }
    else { cls = "plan"; l1 = a.terminFehlt ? "Termin fehlt" : a.termin ? fmtDate(a.termin) : "kein Termin"; }
    return '<li class="zsqp zq-' + cls.replace(" ", " zq-") + '"><button type="button" data-zsgo="zsA-' + esc(a.key) + '" title="Im Zeitstrahl zeigen: «' + esc(a.name) + '»"><span class="zsqd" aria-hidden="true"></span><b>' + esc(a.name) + '</b><span>' + esc(l1) + '</span>' + (l2 ? '<span class="mut">' + esc(l2) + '</span>' : '') + mk.map(m => '<span class="zsqm">' + esc(m) + '</span>').join("") + '</button></li>'; };
  return '<div class="zsq"><div class="zsqh"><b>Abgaben</b> <span class="mut small">· ein Klick zeigt den Eintrag im Zeitstrahl</span></div><ol class="zsqs">' + ab.list.map(pt).join("") + '</ol></div>';
}
/* Übersicht «BCF / Rückmeldungen»: offene Themen je Herkunft; Klick → Reiter BCF mit diesem Filter */
function bcfKurz(row) {
  if (row.mit || typeof BCFSTAND === "undefined") return "";
  if (bcfLaedt()) return '<span class="mut">wird geladen …</span>';
  if (BCFSTAND.stand === "fehler") return '<span class="mut">nicht lesbar</span>';
  const l = BCFSTAND.fuer(row), ko = BCFSTAND.kommentare.filter(k => k.key === row.key), klOf = x => x.z.kl || (x.z.emp ? "emp" : "intern");
  const g = BCFSTAND.KL.map(k => { const all = l.filter(x => klOf(x) === k).length + (k === "emp" ? ko.length : 0), off = l.filter(x => klOf(x) === k && !x.t.erledigt).length + (k === "emp" ? ko.filter(c => !BCFSTAND.kommentarErledigt(c)).length : 0); return all ? { k, off } : null; }).filter(Boolean);
  return g.length ? g.map(x => '<button type="button" class="dbk' + (x.off ? " off" : "") + '" data-dbcfkl="' + x.k + '" title="Im Reiter BCF zeigen">' + esc(x.k === "emp" ? "Rückmeldungen" : bcfKlName(x.k)) + ' <b>' + (x.off ? x.off + " offen" : "keine offen") + '</b></button>').join("") : '<span class="mut">keine Themen</span>';
}
/* Verlauf: Filter und «zuerst die letzten 20» */
const LOG_F = [["", "alles"], ["pr", "Prüfung"], ["abg", "Abgaben"], ["bcf", "BCF"], ["kenn", "Kennungen"], ["so", "Sonstiges"]];
const logKat = e => /^bcf/.test(e.type) ? "bcf" : /^a(done|link|rest|lock|rel|sub|for|pin|skip|lauf|um)$/.test(e.type) || e.type === "best" || e.type === "copy" || ((e.type === "notify" || e.type === "todos") && e.stage === "wahl") ? "abg"
  : /^(vote|close|undo|notify|remind|todos|ovr|ids|sv|cmp)$/.test(e.type) || e.type === CLASHSTATE.TYPE || e.type === REVLOG.TYPE ? "pr" : /^(tag|kenn)/.test(e.type) ? "kenn" : "so";
function logApply() {
  const l = [...document.querySelectorAll("#dLog tr[data-k]")], vis = l.filter(x => !S.logF || x.dataset.k === S.logF), m = $("logMehr");
  l.forEach(x => { x.hidden = true; }); vis.forEach((x, i) => { x.hidden = !S.logAlle && i >= LOG_MAX; });
  if (m) { m.hidden = vis.length <= LOG_MAX; m.textContent = S.logAlle ? "nur die letzten " + LOG_MAX + " zeigen" : "alle " + vis.length + " Einträge zeigen"; }
  if ($("logLeer")) $("logLeer").hidden = vis.length > 0;
  document.querySelectorAll("#dLog [data-logf]").forEach(b => { const on = b.dataset.logf === S.logF; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
}
function dTabZeig(tab) {
  const b = $("dlgBody"); if (!b.querySelector(".dtabs")) return;
  if (!D_TABS.some(t => t[0] === tab)) tab = "ov";
  S.dTabNow = tab;
  b.querySelectorAll("[data-dtab]").forEach(x => { const on = x.dataset.dtab === tab; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; });
  b.querySelectorAll(".dpn").forEach(x => { x.hidden = x.dataset.pane !== tab; });
  const pn = $("dPane"); if (pn) pn.scrollTop = 0;
}
/* Sprung zu einem Eintrag des Zeitstrahls: Filter und Einklappen öffnen, hinrollen und kurz hervorheben */
function zsGo(id) {
  const el = $(id); if (!el) return; dTabZeig("zs");
  if (S.zsF && el.dataset.k !== S.zsF) S.zsF = ""; if (el.hidden) S.zsAlle = true; zsApply();
  el.scrollIntoView({ block: "center" }); el.classList.remove("zshl"); void el.offsetWidth; el.classList.add("zshl"); setTimeout(() => el.classList.remove("zshl"), 2200);
}
$("dlg").addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-dtab], [data-zsf], [data-zsgo], #zsMehr, [data-logf], #logMehr, [data-dbcfkl], [data-dgo]"); if (!t || !$("dlg").contains(t)) return;
  if (t.dataset.dtab) { S.dTab = t.dataset.dtab; try { sessionStorage.setItem("bs-pf-dtab", S.dTab); } catch (x) { /* ohne Speicher: nur für dieses Fenster */ } return dTabZeig(S.dTab); }
  if (t.dataset.zsf !== undefined) { S.zsF = t.dataset.zsf; return zsApply(); }
  if (t.id === "zsMehr") { S.zsAlle = !S.zsAlle; return zsApply(); }
  if (t.dataset.logf !== undefined) { S.logF = t.dataset.logf; return logApply(); }
  if (t.id === "logMehr") { S.logAlle = !S.logAlle; return logApply(); }
  if (t.dataset.zsgo) return zsGo(t.dataset.zsgo);
  if (t.dataset.dgo) { const x = $(t.dataset.dgo); if (x) { x.scrollIntoView({ block: "center" }); const f = x.querySelector("input, textarea"); if (f) f.focus(); } return; }
  if (t.dataset.dbcfkl !== undefined) { S.bcfKl = t.dataset.dbcfkl; dTabZeig("bcf"); const fb = document.querySelector('#dBcf [data-bcfklf="' + S.bcfKl + '"]'); if (fb) fb.click(); }
});
/* Pfeiltasten in der Reiterleiste */
$("dlg").addEventListener("keydown", e => { const t = e.target; if (!t.dataset || !t.dataset.dtab || !/^Arrow(Left|Right)$/.test(e.key)) return; const l = [...$("dlg").querySelectorAll("[data-dtab]")], i = l.indexOf(t), n = l[(i + (e.key === "ArrowRight" ? 1 : l.length - 1)) % l.length]; n.focus(); n.click(); e.preventDefault(); });
/* Auf- und Zuklappen im Fenster bleibt beim Neuzeichnen erhalten */
$("dlg").addEventListener("toggle", e => { const d = e.target; if (!d.dataset || !d.dataset.keep) return; d.open ? S.dOpen.add(d.dataset.keep) : S.dOpen.delete(d.dataset.keep); }, true);
/* Das wichtigste, was an Abgaben jetzt zu tun ist: ein Knopf (oder ""). Steht als Hauptknopf im Kasten oben in der Übersicht */
function jetztAkt(row, p, ab) {
  if (p.choose) return "";
  if (ab && S.can.kopieren && !row.mit) {
    const go = ab.list.find(a => a.pin && !a.done && !a.skip && !a.terminFehlt && !abIsBusy(row, a.key)); if (go) return '<button class="pri" data-dabgo="' + esc(go.key) + '"' + abDis() + '>Abgeben für «' + esc(go.name) + '»</button> <span class="mut small">' + esc(abVer(row, go.pin.f)) + ' · ' + (go.termin ? 'Termin ' + fmtDate(go.termin) : 'ohne Termin') + '</span>';
    const nf = ab.list.find(a => PROC.abgNachtragFund(S.cfg, row, a)); if (nf) return '<button class="pri" data-abnach="' + esc(nf.key) + '">Abgabe «' + esc(nf.name) + '» nachtragen …</button>';
    const er = ab.list.find(a => a.ersatz && a.done); if (er) return '<button class="pri" data-abers="' + esc(er.key) + '">' + esc(abVer(row, er.ersatz.f)) + ' als Ersatz für «' + esc(er.name) + '» abgeben …</button>';
    const lk = ab.list.find(a => a.done && !a.done.bestand && !abUeb(row, a.done) && S.linkNach.get(row.n + "|" + a.key)); if (lk) return '<button class="pri" data-ablink="' + esc(lk.key) + '">Links nachliefern («' + esc(lk.name) + '») …</button>';
  }
  /* ohne Termin im Modellplan: einzeln abgeben, die Abgabe wird im Fenster gewählt */
  if (!ab && abgOn() && S.can.kopieren && !row.mit && row.file && p.status === "released" && !abIsBusy(row, null) && !abFree(row).some(e => isCurF(row, e.versionId))) return '<button class="pri" data-dabfree="1"' + abDis() + '>Abgeben für …</button> <span class="mut small">' + esc(revTxt(row.rev)) + ' · ohne Termin im Modellplan</span>';
  if (ab && p.status === "released" && ab.next && (S.can.kopieren || S.can.verwalten)) { const curA = ab.cur && ab.list.find(x => x.key === ab.cur.key);
    if (curA && curA.skip && !curA.done && ab.next.cands.some(e => isCurF(row, e.versionId))) return '<button class="pri" data-abdir="' + esc(ab.next.key) + '">Version ' + VNR(row.rev) + ' für «' + esc(ab.next.name) + '» vormerken</button>'; }
  return "";
}
/* Kasten oben in der Übersicht: Stand der Prüfung und das, was jetzt zu tun ist (Melden, Abgeben …) – ersetzt Balken, Formular und «Jetzt zu tun».
   Bin ich dran: Titel «Du bist dran: Stufe», Fälligkeit, zwei grosse Knöpfe «akzeptiert»/«abgelehnt» (darunter die Auswahlfelder), Bemerkung, «Melden»;
   sonst: der Stand und ein Knopf zum Öffnen; gibt es etwas zu tun (Abgeben, Links nachliefern …), ist das der Hauptknopf. */
const D_BEM_PLATZ = "Bemerkung (bei «abgelehnt» Pflicht)";
function dBoxHtml(row, p, ab, iAm, mineV, cur) {
  const me = myId(), nSt = p.stages.length, akt = jetztAkt(row, p, ab);
  const openBtn = '<button type="button" id="' + (isPdf(row) ? 'dCmp" title="Plan ansehen, mit einer älteren Version vergleichen und prüfen (eigenes Fenster)' : 'd3d') + '">' + (row.art === "Modell" ? "Im 3D-Viewer öffnen ›" : isPdf(row) ? "Plan öffnen ›" : "Datei öffnen ›") + '</button>';
  const open2d = row.art !== "Modell" && /\.(pdf|dwg|dxf|png|jpe?g)$/i.test(row.file.name) ? '<button type="button" class="lk small" id="d2d" title="Die Datei im 2D-Viewer von Trimble Connect öffnen (neues Fenster)">im 2D-Viewer ›</button>' : '';
  const canRemind = S.can.verwalten && p.status === "running" && cur.persons.some(u => !cur.votes[u]);
  const remind = canRemind ? '<button type="button" class="lk small" data-remind="1" title="Schreibt eine Erinnerung als Kommentar in die bestehende Aufgabe der Personen, die noch nicht geprüft haben. Es wird keine neue Aufgabe angelegt.">Prüfende erinnern</button>' : '';
  const stufe = '<span class="mut small">Stufe ' + (p.index + 1) + ' von ' + nSt + '</span>';
  let cls = "", kopf = "", sub = "", form = "";
  if (p.choose) { const pv = p.choose.prev, can = canChoose(row);
    kopf = '<b>Für welche Abgabe ist Version ' + VNR(row.rev) + '?</b>';
    sub = '<span class="small">Für ' + pv.map(a => '«' + esc(a.name) + '» ist ' + esc(abVer(row, a.pin.f))).join(", ") + ' vorgemerkt, aber noch nicht abgegeben. Die Prüfung von Version ' + VNR(row.rev) + ' beginnt erst nach der Wahl.</span>' +
      (can ? '<div class="abfor">' + p.choose.opts.map(a => '<button data-abfor="' + esc(a.key) + '"><b>' + esc(a.name) + '</b> · Termin ' + fmtDate(a.termin) + '<br><span class="small">' + (a.pin ? 'Version ' + VNR(row.rev) + ' wird für «' + esc(a.name) + '» geprüft und ersetzt nach der Freigabe ' + esc(abVer(row, a.pin.f)) + '. Bis dahin wird nichts abgegeben.' : esc(pv.map(x => abVer(row, x.pin.f) + ' bleibt für «' + x.name + '» vorgemerkt').join(", ")) + '; Version ' + VNR(row.rev) + ' läuft für «' + esc(a.name) + '».') + '</span></button>').join("") + '</div>' : '<br><span class="small">Wählen kann, wer in der ersten Stufe prüft oder die Berechtigung «Abgaben» hat.</span>'); }
  else if (p.status === "running") { const open = cur.persons.filter(u => !cur.votes[u]).map(u => u === me ? "du" : nameOf(u)), d = PROC.stageDue(row), due = d && !(iAm && mineV) ? ' <span title="fällig bis ' + fmtDate(d) + '">' + dueTxt(row) + '</span>' : '';
    kopf = '<b>' + (iAm ? (mineV ? "Gemeldet: " : "Du bist dran: ") : "Wartet auf ") + esc(cur.name) + '</b> ' + stufe + due;
    const offen = open.length && !(open.length === 1 && open[0] === "du") ? 'offen: ' + esc(open.join(", ")) + (cur.eine ? ' · eine Person genügt' : '') : cur.eine && iAm && !mineV ? 'eine Person genügt' : '';
    const erl = PROC.erledigtDurch(p, me);
    sub = [iAm && mineV ? 'Deine Meldung: <b>' + esc(PROC.VOTES[mineV.value] || mineV.value) + '</b> · änderbar, bis alle geprüft haben' : '', offen, erl ? esc(PROC.erledigtText(erl)) : ''].filter(Boolean).map(x => '<span class="small">' + x + '</span>').join('<br>'); }
  else if (p.nicht) { cls = "best"; kopf = '<b>Aus der Prüfung genommen.</b>'; sub = '<span class="small">Diese Version wurde bei der Einführung aus der Prüfung genommen (von ' + esc(nameOf(p.nicht.user)) + ' am ' + fmtDate(p.nicht.ts) + '). ' + esc(PROC.BEST_NICHT) + '</span>'; }
  else if (p.status === "released") { cls = p.bestand ? "best" : "ok"; kopf = relBan(row, p); }
  else if (p.status === "rejected") { cls = "bad"; kopf = '<b>Zurückgewiesen in «' + esc(cur.name) + '».</b>'; sub = '<span class="small">Die Prüfung beginnt wieder bei der ersten Stufe, sobald eine neue Version hochgeladen ist.</span>'; }
  else if (p.status === "unassigned") { kopf = '<b>Für «' + esc(cur.name) + '» ist niemand zugewiesen.</b>'; sub = '<span class="small">' + (S.can.verwalten ? "Unter «Weitere Aktionen › Verwalten» Personen zuweisen oder die Kürzel in den Einstellungen zuordnen." : "Bitte an die Projektadministration wenden.") + '</span>'; }
  else { cls = "nix"; kopf = '<span class="mut">Für dieses Dokument läuft keine Prüfung.</span>'; }
  { const erl = p.status !== "running" && PROC.erledigtDurch(p, me); if (erl) sub += (sub ? '<br>' : '') + '<span class="small">' + esc(PROC.erledigtText(erl)) + '</span>'; }
  /* Meldeformular: die Auswahlfelder bleiben die eigentlichen Eingaben (Tastatur, Vorlesen); sie liegen unsichtbar über den grossen Knöpfen */
  if (iAm) form = '<div class="dvf" id="dForm"><div class="vtog" role="radiogroup" aria-label="Ergebnis">' + PROC.voteWahlHtml(mineV, "d") + '</div>' +
    '<p class="small mut" id="dWhat">' + esc(PROC.voteHint(p, mineV && mineV.value)) + '</p>' +
    '<textarea id="dComment" rows="2" placeholder="' + esc(D_BEM_PLATZ) + '" aria-label="Bemerkung">' + esc(mineV && mineV.content && mineV.content.kommentar || "") + '</textarea>' +
    '<div class="btns"><button class="pri" id="dVote"' + (PROC.einrMelden() ? '' : ' disabled') + '>' + (mineV ? "Meldung ändern" : "Melden") + '</button><span class="mut small" id="dMsg">' + (PROC.einrMelden() ? '' : 'Melden ist ' + PROC.EINR_AB + '.') + '</span></div></div>';
  const fuss = (akt ? '<div class="btns dbakt">' + (iAm ? akt.replace(/class="pri"/g, 'class=""') : akt) + '</div>' : '') + '<div class="dbf">' + openBtn + open2d + remind + '</div>';
  return '<div class="dban dbox' + (cls ? " " + cls : "") + (iAm && !mineV ? " dran" : "") + '" id="dBox"><div class="dbh">' + kopf + (sub ? '<div class="dbs">' + sub + '</div>' : '') + '</div>' + form + fuss + '</div>';
}
/* Kopf des Detailfensters kurz: «Plan · V1 · 01.12. · 03_Plaene/»; die ganze Zeile steht im Tooltip und in der Übersicht (Zeile «Datei») */
const dKurz = row => { const d = row.file.modifiedOn ? new Date(row.file.modifiedOn) : null, seg = String(row.file.path || "").split("/").filter(Boolean).pop();
  return [row.art || "Modell", row.rev ? "V" + VNR(row.rev) : "V?", d && !isNaN(d) ? d.toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit" }).replace(/\.?$/, ".") : "", seg ? seg + "/" : "/"].filter(Boolean).join(" · "); };
const dVoll = row => [[row.objekt, row.modell, row.bauteil].filter(Boolean).join(" · "), verLbl(row, row.fassungen, row.rev) + " vom " + fmtDate(row.file.modifiedOn), "Ordner " + (row.file.path || "/"), row.begleit && row.begleit.length ? "Begleitdateien: " + row.begleit.map(f => f.name).join(", ") : ""].filter(Boolean).join(" · ");
async function renderDetail(msg, forRow) {
  if (forRow && !detailZeigt(forRow)) { if (msg) meldung("«" + forRow.datei + "»: " + msg, MSG_ERR.test(msg) ? "err" : ""); return; }
  const row = detailRow, seq = ++detailSeq, p = row.proc = PROC.state(S.cfg, row), cur = p.stages[Math.min(p.index, p.stages.length - 1)], me = myId();
  renderDetail.last = { row, msg: msg || "" };
  await Promise.all(p.stages.flatMap(st => Object.values(st.votes).map(v => PROC.content(v))));
  const iAm = p.status === "running" && cur.persons.includes(me), mineV = iAm ? cur.votes[me] : null, nSt = p.stages.length, ab = abgOn() ? PROC.abgInfo(S.cfg, row) : null;
  /* ---- Kopf (fest) ---- */
  const same = (verLines(row)[0] || {}).same || [];
  let kopf = '<div class="top"><h2 style="margin:0">' + esc(row.datei) + '</h2><button class="sm" id="dClose">✕ Schliessen</button></div>' +
    '<p class="mut small dkurz" style="margin:2px 0 0" title="' + esc(dVoll(row)) + '">' + esc(dKurz(row)) + (typeof row.file.revision === "number" ? "" : ' <span title="Trimble Connect liefert für diese Datei keine Versionsnummer. Die Extension zählt selbst; die Zahl kann vom Explorer abweichen.">ⓘ</span>') + '</p>';
  /* Gleicher Inhalt wie eine frühere Version (alter Stand nochmals hochgeladen): erklären, warum Prüfung und Abgabe schon gelten */
  if (same.length) kopf += '<div class="hint samec"><b>Gleicher Inhalt wie Version ' + esc(same.map(VNR).join(", ")) + '.</b> <span class="small">Die Datei von Version ' + VNR(row.rev) + ' ist Bit für Bit gleich. Darum gilt, was für Version ' + esc(same.map(VNR).join(", ")) + ' geprüft, freigegeben oder abgegeben wurde, auch für diese Version – die Prüfung beginnt nicht neu.</span></div>';
  if (msg) kopf += '<div class="hint dmsg' + (MSG_ERR.test(msg) ? ' err" role="alert' : '') + '">' + esc(PLUR(msg)) + '</div>';
  /* ---- Übersicht ---- */
  let ov = dBoxHtml(row, p, ab, iAm, mineV, cur);
  /* Nicht gespeicherter Text einer abgewiesenen Meldung bleibt erhalten (im Formular, oder – wenn es das Formular nicht mehr gibt – zum Kopieren) */
  const ent = S.voteEntwurf && S.voteEntwurf.n === row.n && S.voteEntwurf.f === row.fassung ? S.voteEntwurf : (S.voteEntwurf = null);
  if (ent && ent.com && !iAm) ov += '<div class="hint"><b>Dein Text wurde nicht gespeichert.</b> Zum Kopieren:<textarea readonly rows="3" id="dEntwurf" style="width:100%;margin-top:4px">' + esc(ent.com) + '</textarea></div>';
  const checks = PROC.checksByUser(row.keys, row.fassungen), checksAlle = PROC.checksOf(row.keys, row.fassungen); /* je Stufe gilt die IDS-Prüfung, die zur Meldung in dieser Stufe gehört */
  /* Kompakte Zeilen: Prüfung · BCF · Kollisionen · Datei */
  let pz = stufenHtml(row, p, checksAlle, true);
  if (isPdf(row)) { const cm = new Map(); for (const x of PROC.cmpsOf(row.keys, row.fassungen)) cm.set(x.user, x);
    pz += '<h3>Versionsvergleich</h3>' + ([...cm.values()].reverse().map(x => '<div class="vote"><span><b>' + esc(nameOf(x.user)) + '</b> <span class="mut small">' + fmtTime(x.ts) + '</span></span><span class="pill ' + (x.diff ? "p-wait" : "p-ok") + '">' + (x.diff ? PLUR(x.diff + ' von ' + x.pages + ' Seiten mit Unterschieden') : 'keine Unterschiede') + '</span></div>').join("") || '<p class="mut small">Noch niemand hat diese Version mit einer älteren verglichen.</p>'); }
  { const svc = new Map(); for (const x of PROC.svChecksOf(row.keys, row.fassungen)) svc.set(x.user, x);
    if (svc.size) pz += '<h3>Farbansichten</h3>' + [...svc.values()].reverse().map(x => '<div class="vote"><span><b>' + esc(nameOf(x.user)) + '</b> <span class="mut small">' + fmtTime(x.ts) + '</span></span><span class="pill ' + (x.bad ? "p-bad" : "p-ok") + '">' + x.ok + ' vollständig · ' + x.bad + ' mit fehlenden Werten</span>' + (x.none ? '<span class="c">' + PLUR(x.none + ' Farbansichten betreffen in diesem Modell kein Bauteil') + '</span>' : '') + '</div>').join(""); }
  if (checks.length) { pz += '<h3>IDS-Prüfung</h3>';
    for (const chk of checks.slice().reverse()) { const c = await PROC.content(chk.event), list = (c && c.nichtBestanden) || [];
      pz += '<div class="vote"><span><b>' + esc(nameOf(chk.user)) + '</b> <span class="mut small">' + fmtTime(chk.ts) + (c && c.ids ? " · " + esc(c.ids) : "") + '</span></span><span><span class="pill ' + (chk.fail ? "p-bad" : "p-ok") + '">' + chk.pass + ' erfüllt · ' + chk.fail + ' nicht erfüllt</span> <button class="sm" data-ids="' + chk.ts + '|' + esc(chk.user) + '" title="Modell im 3D-Viewer öffnen und dieses gespeicherte Ergebnis ansehen (nur Ansicht)">Im 3D-Viewer ansehen</button></span>' +
        '<span class="c">' + (c && c.zugelassen ? c.zugelassen + ' Fehler akzeptiert' : 'keine Fehler akzeptiert') + (c && c.bauteile ? ' · ' + PLUR(c.bauteileMitFehlern + ' von ' + c.bauteile + ' Bauteilen mit Fehlern') : '') + (list.length ? '\nNicht erfüllt: ' + esc(list.slice(0, 12).map(x => x.anforderung + " (" + x.fehlerhaft + ")").join(", ")) + (list.length > 12 ? " … +" + (list.length - 12) : "") : '') + '</span></div>'; } }
  const zeilen = [];
  if (p.status !== "none" || p.bestand || p.nicht) zeilen.push(['Prüfung', pruefKurz(row, p) + ((pp => pp.std ? '' : ' <span class="mut small dproz" title="Prüfprozess dieses Dokuments (Einstellungen › Prüfstufen &amp; Prüfende)">· Prozess «' + esc(pp.name || "Prozess") + '»</span>')(PROC.procOf(S.cfg, row))) + '<details class="zsd" data-keep="ov-stufen"' + (S.dOpen.has("ov-stufen") || p.status === "unassigned" ? " open" : "") + '><summary class="small">Stufen und Personen' + (checks.length ? ", IDS-Prüfung" : "") + '</summary>' + pz + '</details>', "pruef"]);
  { const bk = bcfKurz(row); if (bk) zeilen.push(['BCF / Rückmeldungen', bk, "bcf"]); }
  { const kh = CLASHSTATE.hinweisHtml(S.cfg, row, fmtTime, S.rows), cc = kh ? planCols().find(c => c.id === "clash") : null, kp = cc ? cc.html(row) : "";
    if (kh) zeilen.push(['Kollisionen', (kp ? kp + ' ' : '') + '<div class="small">' + kh.replace(/^<p class="clhint"><b>Kollisionsprüfung:<\/b> ?/, '<span class="clhint">').replace(/<\/p>$/, '</span>') + '</div>', "kol"]); }
  zeilen.push(['Datei', '<span class="mut">' + esc(dVoll(row)) + '</span>', "datei"]);
  ov += '<div class="dzl">' + zeilen.map(z => '<div class="dz dz-' + z[2] + '"><div class="dzk">' + z[0] + '</div><div class="dzv">' + z[1] + '</div></div>').join("") + '</div>';
  ov += zsQuer(row, ab);
  /* Weitere Aktionen (zugeklappt): Übersteuern, Bestand, Abgabe ändern, Verwalten */
  let wa = "";
  { const of = ovrFall(row); if (of && !p.choose && p.status !== "none" && p.status !== "released") wa += '<p class="small ovrp"><button class="sm" data-ovr="' + of + '" title="Bewusste Ausnahme: das Dokument ohne vollständige Prüfung freigeben oder abgeben. Wird mit Grund und Bemerkung im Verlauf festgehalten.">Übersteuern …</button> <span class="mut">' + (of === 1 ? "Ausnahme: ohne vollständige Prüfung freigeben oder abgeben." : "Als Vertretung: Du bist an diesem Dokument nicht beteiligt.") + '</span></p>'; }
  /* Einführung im laufenden Projekt: einzelnes Dokument als Bestand übernehmen oder die Übernahme zurücknehmen */
  if (S.can.einstellungen && !row.mit) { const bl = PROC.bestList(row);
    wa += '<p class="small ovrp">' + (bl.length ? '<button class="sm" data-bestundo="1" title="Die Übernahme als Bestand aufheben. Das Dokument steht danach wieder wie vorher; der Vorgang bleibt im Verlauf.">Übernahme zurücknehmen …</button> <span class="mut">Als Bestand übernommen: ' + esc(bl.map(e => (isCurF(row, e.versionId) ? "" : abVer(row, e.versionId) + " ") + PROC.BEST[PROC.bestArt(e)] + (PROC.bestArt(e) !== "nicht" && abgOn() && e.stage !== "all" ? " «" + abName(e.stage) + "»" : "")).join(" · ")) + '</span>'
      : '<button class="sm" data-bestone="1" title="Für Dokumente, die schon vor der Einführung der Extension geprüft oder abgegeben waren: Anfangsstand setzen, ohne Prüfung, Aufgaben oder Kopie.">Als Bestand übernehmen …</button> <span class="mut">Vor der Einführung schon geprüft oder abgegeben.</span>') + '</p>'; }
  /* Vorgemerkte Version nicht für diese, sondern für eine spätere Abgabe abgeben (früher Knopf «andere Abgabe …» in der Liste) */
  if (ab && S.can.kopieren && !row.mit) for (const a of ab.list) if (a.pin && !a.done && !a.skip && !abIsBusy(row, a.key) && abUmZiele(row, a).length) wa += '<p class="small ovrp"><button class="sm" data-dabum="' + esc(a.key) + '"' + abDis() + '>Für andere Abgabe abgeben …</button> <span class="mut">' + esc(abVer(row, a.pin.f)) + ' ist für «' + esc(a.name) + '» vorgemerkt. Stattdessen für eine spätere Abgabe abgeben.</span></p>';
  if (ab && ab.wahl && canChoose(row)) wa += '<p class="small ovrp"><button class="sm" data-abwahl="1" title="Die Version einer anderen Abgabe zuordnen. Die Prüfung beginnt dann für diese Abgabe neu.">Abgabe ändern …</button> <span class="mut">Version ' + VNR(row.rev) + ' läuft für «' + esc(abName(ab.wahl.key)) + '».</span></p>';
  /* Verwalten: alles, was den Ablauf verändert – nur für Berechtigte */
  let adm = "";
  p.stages.forEach((st, i) => {
    if (i > p.index && p.status !== "released") return;
    if (st.bestand) return; /* Bestand: nichts zu verwalten – ändern nur über «Übernahme zurücknehmen» */
    let x = "";
    if (S.can.verwalten && !st.complete) x += '<button class="sm" data-assign="' + esc(st.key) + '">Prüfende für dieses Dokument ändern …</button>' + (i === p.index && Object.keys(st.votes).length && Object.keys(st.votes).length < st.persons.length ? '<button class="sm" data-early="' + esc(st.key) + '">Stufe ohne fehlende Prüfungen abschliessen</button>' : '');
    if (S.can.superadmin) { x += st.persons.filter(u => st.votes[u]).map(u => '<button class="sm" data-undo="' + esc(st.key) + '" data-u="' + esc(u) + '">Prüfung von ' + esc(shortName(u)) + ' zurücknehmen</button>').join(""); if (st.complete || Object.keys(st.votes).length) x += '<button class="sm" data-undo="' + esc(st.key) + '">Stufe «' + esc(st.name) + '» zurücksetzen</button>'; }
    if (x) adm += '<h3>' + (i + 1) + ' ' + esc(st.name) + '</h3><div class="btns" style="margin:0">' + x + '</div>';
  });
  if (S.can.superadmin && (p.status === "running" || p.status === "unassigned")) adm += '<h3>Super Admin</h3><div class="btns" style="margin:0"><button class="sm" data-skip="one">Stufe «' + esc(cur.name) + '» übersteuern</button><button class="sm" data-skip="all">Alle Stufen übersteuern (Super Admin)</button></div>';
  if (adm) wa += '<div id="dAdm"><h3 class="dwh">Verwalten <span class="mut small">· Prüfende ändern, zurücknehmen, übersteuern</span></h3>' + adm + '</div>';
  if (wa) ov += '<details class="fold dweit" data-keep="ov-weitere"' + (S.dOpen.has("ov-weitere") || p.status === "unassigned" ? " open" : "") + '><summary>Weitere Aktionen <span class="mut small">· ' + esc([wa.includes("data-ovr") ? "Übersteuern" : "", wa.includes("data-best") ? "Bestand" : "", wa.includes("data-abwahl") ? "Abgabe ändern" : "", wa.includes("data-dabum") ? "andere Abgabe" : "", adm ? "Verwalten" : ""].filter(Boolean).join(", ")) + '</span></summary>' + wa + '</details>';
  /* ---- Zeitstrahl ---- */
  const zl = await zsEintraege(row, p, ab, checksAlle), nachw = PROC.eventsOf(row).some(e => e.type === "adone") || PROC.bestList(row).some(e => PROC.bestArt(e) === "abg");
  const zs = (nachw ? '<div id="abNach" data-row="' + row.n + '"></div>' : '') + zsHtml(zl);
  /* ---- BCF ---- */
  const bcf = bcfDetail(row) || '<p class="mut small">Für dieses Dokument werden keine BCF-Themen gezeigt.</p>';
  const nBcf = (() => { if (row.mit || !bcfBereit()) return null; const l = BCFSTAND.fuer(row), ko = BCFSTAND.kommentare.filter(k => k.key === row.key); return l.filter(x => !x.t.erledigt).length + ko.filter(k => !BCFSTAND.kommentarErledigt(k)).length; })();
  /* ---- Verlauf ---- */
  const lg = await logHtml(row);
  const log = '<div class="zsf logf" role="group" aria-label="Filter">' + LOG_F.filter(([k]) => !k || lg.includes('data-k="' + k + '"')).map(([k, t]) => '<button type="button" class="sm' + (S.logF === k ? " on" : "") + '" data-logf="' + k + '" aria-pressed="' + (S.logF === k) + '">' + t + (k ? ' <span class="mut">' + (lg.split('data-k="' + k + '"').length - 1) + '</span>' : '') + '</button>').join("") + '<span class="sp"></span><span class="mut small">neuste zuoberst</span></div>' + lg + '<button type="button" class="lk small" id="logMehr" hidden></button><p class="mut small" id="logLeer" hidden>Keine Einträge für diesen Filter.</p>';
  const tabs = '<div class="dtabs" role="tablist">' + D_TABS.map(([k, t]) => '<button type="button" role="tab" data-dtab="' + k + '" aria-controls="dPn-' + k + '">' + t + (k === "bcf" && nBcf ? ' <span class="dtn off">' + nBcf + ' offen</span>' : '') + '</button>').join("") + '</div>';
  const h = '<div class="dkopf">' + kopf + tabs + '</div><div class="dpane" id="dPane"><section class="dpn" id="dPn-ov" data-pane="ov" role="tabpanel">' + ov + '</section><section class="dpn" id="dPn-zs" data-pane="zs" role="tabpanel"><div id="dZs">' + zs + '</div></section><section class="dpn" id="dPn-bcf" data-pane="bcf" role="tabpanel">' + bcf + '</section><section class="dpn" id="dLog" data-pane="log" role="tabpanel">' + log + '</section></div>';
  /* Inzwischen ein anderes Dokument geöffnet oder neu gezeichnet: Dieser (ältere) Stand darf das Fenster nicht mehr überschreiben */
  if (seq !== detailSeq || detailRow !== row) return;
  $("dlgBody").innerHTML = h; zsApply(); logApply();
  /* Neu geöffnet und «Meine Prüfung» zu melden: immer «Übersicht», gleich welcher Reiter gemerkt ist (der Sprung aus der Spalte BCF hat Vorrang) */
  dTabZeig(S.bcfFokus ? "bcf" : S.dTabNow || (iAm ? "ov" : S.dTab) || "ov"); S.bcfFokus = false;
  /* Sprung aus der Zeile «Früher:» in «Alle Dokumente»: Reiter Zeitstrahl, an die Version rollen (fehlt der Eintrag, nur den Reiter) */
  if (S.zsFokus) { const id = S.zsFokus; S.zsFokus = null; if (id !== "zs" && $(id)) zsGo(id); else dTabZeig("zs"); }
  fillNachweis(row); if (row._busy) detailSperre(row);
  const w = $("dWhat"), nach = w ? PROC.voteWahlWire($("dlgBody"), p, "d", w) : null;
  if (ent && iAm && $("dComment")) { $("dComment").value = ent.com || ""; const rb = ent.val && $("dlgBody").querySelector('input[name=vote][value="' + ent.val + '"]'); if (rb) rb.checked = true; if (ent.bcf && $("dVBcf")) $("dVBcf").checked = true; if (nach) nach(); }
}
/* Pflicht-Kollisionsprüfung vor dem Melden: derselbe Befund wie die Rückfrage CLASHSTATE.vorMelden, aber ohne eigenes Fenster (für das gemeinsame Fenster «Vor dem Melden»).
   Ergebnis: null (nichts zu fragen) oder { text, detail, ohne, extra } */
async function clashPunkt(row) {
  if (typeof CLASHSTATE === "undefined") return null; const cfg = S.cfg, P = CLASHSTATE.pflicht(cfg, row);
  if (!P || (row.art || "Modell") !== "Modell" || !CLASHSTATE.cfg(cfg).regeln.some(r => r.active !== false)) return null;
  const p = PROC.state(cfg, row), cur = p.stages[Math.min(Math.max(p.index, 0), p.stages.length - 1)]; if (p.status !== "running" || !cur || cur.key !== P.key) return null;
  const l0 = CLASHSTATE.lastCheck(row.keys, row.fassungen); if (l0) await PROC.content(l0.event);
  const z = CLASHSTATE.zustand(cfg, row, S.rows), alt = z.art === "veraltet", last = z.last, offen = last ? last.offen + last.unbeurteilt : 0; if (last && !offen && !alt) return null;
  const wer = c => shortName(c.user) + ", " + fmtDate(c.ts), pf = " In «" + P.name + "» ist die Kollisionsprüfung Pflicht.";
  if (alt) return { text: "Kollisionsprüfung veraltet", detail: (last ? "Die letzte Kollisionsprüfung dieser Version (" + wer(last) + ") ist veraltet: " + CLASHSTATE.veraltetText(z) + "." : "Geprüft wurde nur eine frühere Version (" + wer(z.alt) + ").") + pf, ohne: [last ? "aktuelle Kollisionsprüfung" : "abgeschlossene Kollisionsprüfung"], extra: last ? { kollisionen: { veraltet: CLASHSTATE.veraltetText(z) } } : null };
  if (last) return { text: offen + (offen === 1 ? " offene Kollision" : " offene Kollisionen"), detail: "Letzte Kollisionsprüfung: " + wer(last) + (last.unbeurteilt ? " (davon " + last.unbeurteilt + " nicht beurteilt)" : "") + "." + pf, ohne: [], extra: { kollisionen: { offen: last.offen, unbeurteilt: last.unbeurteilt } } };
  return { text: "Kollisionsprüfung fehlt", detail: "Für diese Modellversion gibt es keine abgeschlossene Kollisionsprüfung." + pf, ohne: ["abgeschlossene Kollisionsprüfung"], extra: null };
}
async function openDetail(row) { if (detailRow !== row) S.voteEntwurf = null; if (detailRow !== row || !$("dlg").open) S.dTabNow = null; detailRow = row; detailSeq++; $("dlgBody").textContent = "Lade…"; if (!$("dlg").open) $("dlg").showModal(); okOrt(); try { await renderDetail(); } catch (e) { $("dlgBody").textContent = "Fehler: " + e.message; } }
/* row: das Dokument, das gespeichert wurde (beim Klick festgehalten) – NIE das gerade offene: Sonst landeten Meldung und Aufgabe beim falschen Dokument,
   wenn während des Speicherns ein anderes geöffnet wird. */
async function afterChange(row, text, notified) {
  row._busy = null;
  /* Zuerst sofort die Ansicht nachführen; Benachrichtigungen folgen im Hintergrund – immer für das gespeicherte Dokument */
  row.proc = PROC.state(S.cfg, row); revInfo(row); PLAN.linkProc(S.rows);
  if (!notified) PROC.bg("Benachrichtigung zu «" + row.datei + "»", async () => { const n = await PROC.notifyNext(S.cfg, row); if (n.errors && n.errors.length) throw new Error("Nicht benachrichtigt: " + n.errors.join("; ")); });
  renderPlan(); renderMine(); await renderDetail(text + (notified ? "" : " Benachrichtigungen folgen im Hintergrund."), row);
}
/* Sobald im Hintergrund alles nachgeführt ist: Listen mit dem neuen Stand zeigen */
PROC.onBgIdle = () => { if (!S.rows || !S.rows.length) return; for (const r of S.rows) { r.proc = PROC.state(S.cfg, r); revInfo(r); } PLAN.linkProc(S.rows); renderAbg(); renderPlan(); renderMine(); setTimeout(linkNachScan, 50); detailNachfuehren(); };
/* Das offene Detailfenster nachführen, wenn sich im Hintergrund etwas geändert hat (z. B. «für die Abgabe freigegeben» nach der letzten Stufe, «Link nachlieferbar»): Die letzte Meldung
   bleibt stehen, ein angefangener Text im Meldeformular ebenso. Nicht, während gerade gemeldet wird. */
async function detailNachfuehren() {
  const row = detailRow; if (!detailZeigt(row) || S.voteBusy || row._busy || !$("dlgBody").querySelector(".top")) return;
  const last = renderDetail.last && renderDetail.last.row === row ? renderDetail.last.msg : "", com = $("dComment"), val = ($("dlgBody").querySelector("input[name=vote]:checked") || {}).value, bcfW = !!($("dVBcf") && $("dVBcf").checked), txt = com ? com.value : null, oben = ($("dPane") || $("dlg")).scrollTop, akt = document.activeElement && document.activeElement.id;
  try { await renderDetail(last || undefined, row); } catch (e) { console.warn("Detailfenster nachführen", e); return; }
  if (!detailZeigt(row)) return;
  const c2 = $("dComment"); if (c2 && txt !== null) { c2.value = txt; const rb = val && $("dlgBody").querySelector('input[name=vote][value="' + val + '"]'); if (rb && !rb.checked) { rb.checked = true; rb.dispatchEvent(new Event("change")); } const cb = $("dVBcf"); if (cb && bcfW && !cb.checked) { cb.checked = true; cb.dispatchEvent(new Event("change")); } if (akt === "dComment") c2.focus(); }
  ($("dPane") || $("dlg")).scrollTop = oben;
}
/* Ein schon bestätigter Eintrag («Prüfung melden») fehlt nach dem Nachsehen im Hintergrund: bleibende rote Meldung oben, mit dem Namen des Dokuments */
PROC.onVerlust = text => { meldung(text, "err"); return true; };
$("dlg").addEventListener("click", async e => {
  const t = e.target.closest("button, a"); if (!t) return;
  /* Das Dokument wird beim Klick festgehalten: Alles, was danach gespeichert, gemeldet oder benachrichtigt wird, gehört zu diesem Dokument – auch wenn das Fenster inzwischen
     geschlossen ist oder ein anderes Dokument zeigt (dann erscheint die Meldung oben als bleibende Meldung mit dem Namen des Dokuments). */
  const row = detailRow; if (!row) return;
  const zeig = msg => { row._busy = null; return renderDetail(msg, row); }, laeuft = text => detailBusy(row, text || "Wird gespeichert …");
  try {
    if (t.id === "dClose") return $("dlg").close();
    if (row._busy) return; /* für dieses Dokument wird gerade gespeichert */
    /* Abgeben direkt aus dem Detailfenster (Kasten oben in der Übersicht oder im Zeitstrahl): wie der Knopf im Reiter «Abgaben» (mit denselben Rückfragen) */
    if (t.dataset.dabgo) { const a = ((PROC.abgInfo(S.cfg, row) || {}).list || []).find(x => x.key === t.dataset.dabgo); if (!a || !a.pin || a.done) return zeig("Abgeben nicht möglich: Für diese Abgabe ist keine Version vorgemerkt.");
      const id = a.key + "|" + abDay(a); if (!(S.packs || []).some(x => x.id === id)) renderAbg();
      if (!(S.packs || []).some(x => x.id === id && x.ready.some(y => y.r === row))) return zeig("Abgeben nicht möglich: Das Dokument ist für «" + a.name + "» nicht bereit.");
      await abGo(id, [row.n]); abRefresh(); return zeig(); }
    if (t.dataset.dabum) { await abUm(row, t.dataset.dabum); return zeig(); }
    if (t.dataset.dabfree) { await abFreeFlow(row); return zeig(); }
    if (t.dataset.abpin) { if (await abPinFlow(row, t.dataset.abpin, laeuft)) await zeig("Vormerkung geändert."); return; }
    if (t.dataset.abdir) { laeuft(); await PROC.abgPin(row, t.dataset.abdir, row.fassung); abRefresh(); await zeig("Version " + VNR(row.rev) + " ist für «" + abName(t.dataset.abdir) + "» vorgemerkt."); return; }
    if (t.dataset.abrest) { const a = PROC.abgInfo(S.cfg, row).list.find(x => x.key === t.dataset.abrest) || (() => { const g = PROC.abgaben(S.cfg).find(x => x.key === t.dataset.abrest), d = abFree(row).find(e => e.stage === t.dataset.abrest); return g && d ? { key: g.key, name: g.name, zielOrdnerId: g.zielOrdnerId, done: d } : null; })();
      if (!a) return; if (!await confirmDlg("Datei beim Empfänger wiederherstellen?", "<p>Die für «" + esc(a.name) + "» abgegebene Version von «" + esc(row.datei) + "» wird nochmals in den Ordner des Empfängers gelegt. Unsere Version und die Prüfung bleiben unverändert; der Vorgang steht im Verlauf und in der Abgabeliste.</p>", "Wiederherstellen")) return;
      t.disabled = true; t.textContent = "Wird wiederhergestellt…"; laeuft("Wird beim Empfänger wiederhergestellt …"); const re = await PROC.abgRestore(S.cfg, row, a); const lt = await abListe([a.zielOrdnerId]);
      /* Die wiederhergestellte Datei hat beim Empfänger eine neue interne Nummer: Links in schon abgegebenen Modellen zeigen noch auf die gelöschte Datei */
      let bt = ""; if (re.content && re.content.neueDatei !== false && PROC.linkOn(S.cfg)) { try { const b = await PROC.linkBetroffen(S.cfg, row, a); if (b.length) bt = " Achtung: In " + b.length + (b.length === 1 ? " abgegebenen Modell" : " abgegebenen Modellen") + " zeigt der Link auf dieses Dokument noch auf die gelöschte Datei: " + b.map(x => x.row.datei).join(", ") + ". Dort im Detailfenster «Links nachliefern …» wählen (in der Übersicht steht «Link nachlieferbar»)."; } catch (x) { console.warn(x); } }
      abRefresh(); await zeig("Die Datei wurde beim Empfänger wiederhergestellt." + lt + bt); return; }
    if (t.dataset.abers) { { const w = await abErsatz(row, t.dataset.abers, () => laeuft("Wird als Ersatz abgegeben …")); if (w) await zeig(w); } return; }
    if (t.dataset.abnach) { if (await abNachtrag(row, t.dataset.abnach, () => laeuft("Die Abgabe wird nachgetragen …"))) await zeig("Die Abgabe wurde nachgetragen. Es wurde nichts kopiert."); return; }
    if (t.dataset.ablink) { const a = PROC.abgInfo(S.cfg, row).list.find(x => x.key === t.dataset.ablink);
      let st = null; try { st = await PROC.linksStand(S.cfg, row, a); } catch (err) { console.warn(err); }
      const li = l => '<ul class="small" style="margin:2px 0 8px;max-height:22vh;overflow:auto">' + l.join("") + '</ul>';
      const was = !st ? '' : (st.jetzt.length ? '<p style="margin:0"><b>Jetzt möglich (' + st.jetzt.length + ')</b> – das Dokument liegt beim Empfänger:</p>' + li(st.jetzt.map(n => '<li>' + esc(n) + ((st.ersetzt || []).includes(n) ? ' <span class="mut">– beim Empfänger wiederhergestellt, der bisherige Link zeigt auf die gelöschte Datei</span>' : '') + '</li>')) : '<p class="abw">Im Moment lässt sich kein Link nachliefern.</p>') + (st.weiter.length ? '<p style="margin:0"><b>Fehlt weiterhin (' + st.weiter.length + ')</b>:</p>' + li(st.weiter.map(f => '<li>' + esc(f.name) + ' – ' + esc(f.stand) + '</li>')) : '');
      if (st && !st.jetzt.length) { await confirmDlg("Links nachliefern", was + '<p class="small mut">Sobald die fehlenden Dokumente abgegeben sind, erscheint in der Übersicht der Vermerk «Links nachlieferbar».</p>', "Schliessen"); return; }
      if (!await confirmDlg("Links nachliefern?", was + "<p>Das für «" + esc(a.name) + "» abgegebene Modell wird nochmals mit den heute bekannten Links geschrieben. Beim Empfänger entsteht eine <b>neue Version</b> («Nachtrag Links»); unsere Version und die Prüfung bleiben unverändert.</p>", "Nachliefern")) return;
      t.disabled = true; t.textContent = "Wird geschrieben…"; laeuft("Die Links werden nachgeliefert …"); const r = await PROC.linksNach(S.cfg, row, a);
      if (r.nichts) { await zeig("Es gibt noch keinen neuen Link einzutragen: Die fehlenden Dokumente sind noch nicht abgegeben oder stehen nicht im Modellplan."); return; }
      const lt = await abListe([a.zielOrdnerId]); abRefresh(); await zeig(PROC.linkText(r.links, true) + "." + lt); return; }
    if (t.dataset.ovr) { const o = await ovrDlg(row, +t.dataset.ovr); if (!o) return;
      if (o.abgeben) { const ag = PROC.abgaben(S.cfg).find(x => x.key === o.abgKey) || {}, fo = ((TC.folders || []).find(f => f.id === ag.zielOrdnerId) || {}).path, xi = [{ r: row, a: { key: o.abgKey, stufen: ag.stufen || [], zielOrdnerId: ag.zielOrdnerId || "", pin: { f: row.fassung } } }];
        /* dieselben Hinweise wie beim normalen Abgeben: offene Bemerkungen auf dem Plan, Kollisionsprüfung */
        const hw = await abBemWarn(xi) + abClashWarn(xi) + abBcfWarn(xi) + abBegleitWarn(xi);
        if (!await confirmDlg("Übersteuern und direkt abgeben?", '<div class="hint abwarn"><b>Das Dokument wird sofort abgegeben.</b><br>«' + esc(row.datei) + '» · ' + esc(revTxt(row.rev)) + ' geht ohne abgeschlossene Prüfung für «' + esc(ag.name || "Abgabe") + '» an den Empfänger' + (fo ? ' und wird in den Ordner «' + esc(fo) + '» kopiert' : '') + '.</div>' + hw + '<p class="small">Die abgegebene Version ist danach gesperrt und lässt sich nicht mehr tauschen. Übersteuerung und Abgabe stehen mit deinem Namen im Verlauf und in der Auswertung.</p><p class="small mut">Mit «Abbrechen» geschieht nichts: weder übersteuert noch abgegeben.</p>', "Übersteuern und abgeben")) return; }
      /* sofort sichtbar: es wird gespeichert bzw. abgegeben; die Knöpfe des Fensters sind so lange gesperrt */
      laeuft(o.abgeben ? "Wird übersteuert und abgegeben … Bitte warten, bis die Meldung erscheint." : "Wird gespeichert … Bitte warten, bis die Meldung erscheint.");
      await PROC.override(S.cfg, row, o); row.proc = PROC.state(S.cfg, row);
      let txt = o.umfang === "stufe" ? "Übersteuert: Die Stufe ist abgeschlossen." : o.pruefung === "weiter" ? "Übersteuert: Die Prüfung läuft weiter." : "Übersteuert: Das Dokument ist freigegeben.";
      if (o.umfang !== "stufe" && abgOn()) { try { await PROC.markRel(S.cfg, row); const a = ((PROC.abgInfo(S.cfg, row) || {}).list || []).find(x => x.key === o.abgKey);
        if (o.abgeben && a && a.pin && !a.done && !a.skip && /\.ifc$/i.test(row.file.name)) { const dw = await abDocWarn([{ r: row, a }], []); if (dw.html && !await confirmDlg(dw.add.length ? "Mit den Dokumenten abgeben?" : "Trotzdem abgeben?", dw.html, "Abgeben")) { o.abgeben = false; txt += " Nicht abgegeben."; } else if (dw.add.length) { const n = await abMit(dw.add); txt += " " + n + (n === 1 ? " Dokument" : " Dokumente") + " zum Modell mit abgegeben."; } }
        if (o.abgeben && a && a.pin && !a.done && !a.skip) { await PROC.abgeben(S.cfg, row, a); txt += " Abgegeben für «" + a.name + "»." + await abListe([a.zielOrdnerId]); } } catch (err) { txt += " Abgeben nicht möglich: " + err.message; } }
      PROC.syncTags(S.cfg, [row]).then(x => { if (x) fail(new Error(x.trim())); });
      await afterChange(row, txt); renderAbg(); if (o.abgeben) meldung("«" + row.datei + "»: " + txt, /nicht möglich/.test(txt) ? "err" : ""); return; }
    if (t.dataset.bestone) { const o = await bestDlg(row); if (!o) return;
      laeuft(); await PROC.bestWrite(S.cfg, row, o); row.proc = PROC.state(S.cfg, row); abRefresh();
      if (S.cfg.tags) PROC.syncTags(S.cfg, [row].concat(S.rows.filter(x => x.mit === row))).then(x => { if (x) fail(new Error(x.trim())); });
      meldung("«" + row.datei + "» als Bestand übernommen: " + PROC.BEST[o.art] + ".");
      await zeig("Als Bestand übernommen: " + PROC.BEST[o.art] + ". Es wurden keine Aufgaben erstellt und nichts kopiert. Offene Aufgaben zu dieser Version werden geschlossen."); return; }
    if (t.dataset.bestundo) {
      if (!await confirmDlg("Übernahme zurücknehmen?", "<p>«" + esc(row.datei) + "» gilt danach nicht mehr als Bestand und steht wieder wie vor der Übernahme: Die Version läuft normal durch die Prüfung. Gelöscht wird nichts; beides steht im Verlauf.</p>", "Zurücknehmen")) return;
      t.disabled = true; laeuft(); await PROC.bestUndo(S.cfg, row, ""); row.proc = PROC.state(S.cfg, row); abRefresh();
      if (S.cfg.tags) PROC.syncTags(S.cfg, [row].concat(S.rows.filter(x => x.mit === row))).then(x => { if (x) fail(new Error(x.trim())); });
      await afterChange(row, "Die Übernahme wurde zurückgenommen.", true); return; }
    if (t.dataset.abwahl) { const ab = PROC.abgInfo(S.cfg, row), key = await wahlDlg(row, ab.wahl); if (!key || key === ab.wahl.key) return;
      laeuft(); let alt = {}; try { alt = await PROC.offeneTodos(S.cfg, row); } catch (x) { console.warn(x); }
      await PROC.abgFor(row, key);
      /* schon offene Aufgaben tragen noch den Namen der früheren Abgabe: Kommentar in die Aufgabe, was jetzt gilt */
      if (Object.keys(alt).length) PROC.bg("Hinweis in den Aufgaben zu «" + row.datei + "»", () => PROC.todoHinweis(alt, "«" + row.datei + "» läuft jetzt für «" + abName(key) + "» (bisher «" + abName(ab.wahl.key) + "»). Die Prüfung beginnt dafür neu; du erhältst dazu eine neue Aufgabe. Diese Aufgabe kannst du schliessen."));
      await afterChange(row, "Version " + VNR(row.rev) + " läuft jetzt für «" + abName(key) + "». Die Prüfung beginnt dafür neu."); renderAbg(); return; }
    if (t.dataset.abfor) { const nm = abName(t.dataset.abfor); laeuft(); await PROC.abgFor(row, t.dataset.abfor); await afterChange(row, "Version " + VNR(row.rev) + " läuft für «" + nm + "»."); renderAbg(); return; }
    if (t.dataset.abskip) { const on = t.dataset.on === "1", nm = abName(t.dataset.abskip);
      if (on && !await confirmDlg("Aus Paket nehmen?", "<p>«" + esc(row.datei) + "» wird für «" + esc(nm) + "» ausgelassen: Es zählt im Paket nicht mit, und neue Versionen laufen direkt für die nächste Abgabe. Das lässt sich mit «Wieder aufnehmen» rückgängig machen.</p>", "Aus Paket nehmen")) return;
      laeuft(); await PROC.abgSkip(row, t.dataset.abskip, on); abRefresh(); await zeig(on ? "Aus dem Paket genommen." : "Wieder im Paket."); return; }
    if (t.dataset.absub) { const nm = abName(t.dataset.absub);
      if (!await confirmDlg("Für «" + nm + "» einreichen?", "<p>Version " + VNR(row.rev) + " von «" + esc(row.datei) + "» läuft für «" + esc(nm) + "» nochmals durch die Prüfung. Die Prüfenden erhalten eine Aufgabe. Die Freigabe für die bisherige Abgabe bleibt bestehen.</p>", "Einreichen")) return;
      laeuft(); await PROC.abgSubmit(row, t.dataset.absub); await afterChange(row, "Für «" + nm + "» eingereicht."); renderAbg(); return; }
    if (t.dataset.note) return PROC.showNote("Bemerkung · " + t.dataset.who, t.dataset.note);
    if (t.dataset.bcf || t.dataset.bcfopen) return bcfOpen(row, t.dataset.bcf || t.dataset.bcfopen); // BCF im Viewer öffnen, zusammen mit dem Modell bzw. Plan
    if (t.dataset.bcfzu) return bcfZuDlg(t.dataset.bcfzu);
    if (t.dataset.bcfok) return bcfOkSetzen(row, t.dataset.bcfok, t);
    if (t.dataset.remind) {
      t.disabled = true; t.textContent = "Wird gesendet…"; laeuft("Die Erinnerung wird geschrieben …");
      const r = await PROC.remind(S.cfg, row, PROC.nameOf(myId()));
      return zeig(PROC.remindText(r));
    }
    if (t.dataset.ids) { // gespeicherte IDS-Prüfung im 3D-Viewer ansehen: Auftrag für die Viewer-Extension hinterlegen, dann das Modell öffnen
      const [ts, user] = t.dataset.ids.split("|");
      try { localStorage.setItem("bs-pf-idsview", JSON.stringify({ project: TC.project.id, key: row.key, ts: +ts, user, t: Date.now() })); } catch (x) { /* ohne Speicher: Ergebnis im Viewer von Hand öffnen */ }
      toast("Das Modell wird im 3D-Viewer geöffnet. Dort die Extension «Prüfung» öffnen – das gespeicherte IDS-Ergebnis erscheint als Nur-Ansicht.");
      $("dlg").close(); return open3d(row.file);
    }
    if (t.id === "dCmp") { e.preventDefault(); return openCmp(row); }
    if (t.id === "d3d") { e.preventDefault(); /* Detailfenster bleibt offen; nur beim Wechsel in den 3D-Viewer im Haupttab schliessen */ if (PLAN.ext(row.file.name) === "ifc" && !TC.isPopout) $("dlg").close(); return open3d(row.file); }
    if (t.id === "d2d") { e.preventDefault(); window.open("https://web.connect.trimble.com/projects/" + encodeURIComponent(TC.project.id) + "/viewer/2D?id=" + encodeURIComponent(row.file.id), "_blank", "noopener"); return; }
    if (t.id === "dVote") {
      const val = ($("dlg").querySelector("input[name=vote]:checked") || {}).value, com = $("dComment").value.trim(), msg = $("dMsg"), bcf = val === "nok" && !!($("dVBcf") && $("dVBcf").checked);
      PFLICHT(msg);
      { const f = PROC.voteFehlt(val, com); if (f) return PFLICHT(msg, f, !val ? $("dlg").querySelector("input[name=vote]").closest("div") : $("dComment")); }
      /* Knopf sofort sperren – nicht erst nach den Rückfragen (sonst meldet ein Doppelklick zweimal) */
      if (t.disabled) return; if (S.voteBusy) { msg.textContent = "Eine andere Prüfung wird gerade gespeichert. Bitte einen Moment warten und nochmals klicken."; return; } t.disabled = true; S.voteBusy = true;
      const nein = text => { t.disabled = false; msg.textContent = text || "Nicht gemeldet."; }, stufeJetzt = row.proc && row.proc.status === "running" ? row.proc.stages[row.proc.index].key : null;
      try {
        let ohne = [], ck = { ohne: [], extra: null };
        /* Das Protokoll wird schon jetzt neu gelesen (gleichzeitig mit den Rückfragen); gespeichert wird danach mit diesem frischen Stand */
        PROC.loadFrisch(0).catch(x => console.warn("Protokoll vor dem Melden", x));
        /* Gibt es eine ältere Version? Mit Versionsnummer von Trimble Connect ohne weitere Anfrage beantwortet (Version 1 = keine ältere) */
        const pdfOhne = async () => { if (!isPdf(row) || PROC.cmpsOf(row.keys, row.fassungen).some(c => c.user === myId())) return false; if (typeof row.file.revision === "number") return row.file.revision > 1; try { return (await PDFCMP.versions(row.file)).older.length > 0; } catch (x) { return false; } };
        if (typeof VORMELDEN !== "undefined" && VORMELDEN && typeof VORMELDEN.frage === "function") {
          /* Ein einziges Fenster «Vor dem Melden» mit allen offenen Punkten (statt mehrerer Rückfragen nacheinander) */
          const punkte = [], frw = "Diese Prüfung ist freiwillig. Meldest du ohne sie, steht das bei deiner Prüfung im Verlauf.";
          if (row.art === "Modell") for (const x of PROC.fehlendePruefungen(row.keys, row.fassungen, myId(), S.cfg)) { punkte.push({ text: "Ohne " + x, detail: frw + " Du machst sie im 3D-Viewer in der Extension «Prüfung»." }); ohne.push(x); }
          else if (await pdfOhne()) { punkte.push({ text: "Ohne Versionsvergleich", detail: "Von diesem Dokument gibt es eine ältere Version, du hast sie aber nicht verglichen. " + frw }); ohne.push("Versionsvergleich"); }
          const cp = await clashPunkt(row); if (cp) { punkte.push({ text: cp.text, detail: cp.detail + " Meldest du trotzdem, steht das im Verlauf." }); ck = { ohne: cp.ohne, extra: cp.extra }; }
          if (punkte.length && !await VORMELDEN.frage({ titel: "Vor dem Melden", punkte })) return nein();
        } else {
          if (row.art === "Modell") { ohne = await PROC.askSkipped(row.keys, row.fassungen, myId(), S.cfg); if (!ohne) return nein(); }
          else if (await pdfOhne()) { if (!await PROC.askNoCompare()) return nein(); ohne = ["Versionsvergleich"]; } // PDF: nach dem Versionsvergleich fragen, wenn es eine ältere Version gibt
          /* Pflicht-Stufe der Kollisionsprüfung: Rückfrage, wenn sie fehlt oder Kollisionen offen sind */
          ck = await CLASHSTATE.vorMelden(S.cfg, row, S.rows); if (!ck) return nein();
        }
        ohne = ohne.concat(ck.ohne);
        msg.textContent = "Speichere…";
        const r = await PROC.vote(S.cfg, row, val, com, { stufe: stufeJetzt, bcf, extra: ohne.length || ck.extra ? Object.assign({}, ohne.length ? { ohne } : null, ck.extra) : null, askBcf: d => BCFUI.open(Object.assign(d, { people: PROC.people() })) });
        if (r.cancelled) return nein(r.message);
        /* abgewiesen (z. B. hat ein anderes Fenster inzwischen gemeldet): Der eingetippte Text bleibt stehen */
        if (!r.saved) { S.voteEntwurf = { n: row.n, f: row.fassung, val, com, bcf }; await zeig(r.message); return; }
        S.voteEntwurf = null;
        return await afterChange(row, r.message, r.notified);
      } catch (err) { S.voteEntwurf = { n: row.n, f: row.fassung, val, com, bcf }; throw err; } finally { S.voteBusy = false; }
    }
    if (t.dataset.skip) {
      const p = row.proc, all = t.dataset.skip === "all", todo = p.stages.slice(p.index, all ? undefined : p.index + 1);
      if (!await confirmDlg(all ? "Alle Stufen übersteuern?" : "Stufe übersteuern?", esc((all ? "Alle offenen Stufen (" + todo.map(x => x.name).join(", ") + ") werden ohne Prüfung abgeschlossen." : "Die Stufe «" + todo[0].name + "» wird ohne Prüfung abgeschlossen.") + " Das wird im Verlauf mit deinem Namen festgehalten."))) return;
      t.disabled = true; t.textContent = "Wird gespeichert…"; laeuft();
      for (const st of todo) await PROC.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "close" }, { datei: row.datei, grund: "Übersprungen durch Super Admin" });
      row.proc = PROC.state(S.cfg, row); PROC.syncTags(S.cfg, [row]).then(x => { if (x) fail(new Error(x.trim())); });
      return afterChange(row, all ? "Übersteuert: Das Dokument ist freigegeben." : "Übersteuert: Die Stufe ist abgeschlossen.");
    }
    if (t.dataset.undo) {
      const p = row.proc, i = p.stages.findIndex(x => x.key === t.dataset.undo), u = t.dataset.u, later = p.stages.slice(i + 1).filter(x => x.complete || Object.keys(x.votes).length);
      if (!await confirmDlg(u ? "Prüfung zurücknehmen?" : "Stufe zurücksetzen?", esc((u ? "Die Prüfung von " + nameOf(u) + " in «" + p.stages[i].name + "» wird aufgehoben." : "Alle Prüfungen der Stufe «" + p.stages[i].name + "» werden aufgehoben.") + (later.length ? " Auch die späteren Stufen (" + later.map(x => x.name).join(", ") + ") werden zurückgesetzt." : "") + " Bereits erstellte BCF-Themen und Aufgaben bleiben bestehen."))) return;
      t.disabled = true; if (!u) t.textContent = "Wird gespeichert…"; laeuft();
      await PROC.write({ fileId: row.key, versionId: row.fassung, stage: p.stages[i].key, type: "undo", value: u || "" }, { datei: row.datei });
      for (const st of later) await PROC.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "undo" }, { datei: row.datei });
      row.proc = PROC.state(S.cfg, row); PROC.syncTags(S.cfg, [row]).then(x => { if (x) fail(new Error(x.trim())); });
      return afterChange(row, u ? "Die Prüfung wurde zurückgenommen." : "Die Stufe wurde zurückgesetzt.", true);
    }
    if (t.dataset.early) {
      t.disabled = true; laeuft();
      await PROC.write({ fileId: row.key, versionId: row.fassung, stage: t.dataset.early, type: "close" }, { datei: row.datei, grund: "Vorzeitiger Abschluss" });
      return afterChange(row, "Die Stufe wurde ohne die fehlenden Prüfungen abgeschlossen.");
    }
    if (t.dataset.assign) {
      const key = t.dataset.assign, st = row.proc.stages.find(x => x.key === key), sel = await pickPersons("Prüfende für dieses Dokument: " + st.name, st.persons);
      if (!sel) return;
      S.cfg.modell = S.cfg.modell || {}; const k = row.datei.toLowerCase(); S.cfg.modell[k] = S.cfg.modell[k] || {};
      if (sel.length) S.cfg.modell[k][key] = sel; else delete S.cfg.modell[k][key];
      laeuft(); await saveCfg();
      return afterChange(row, "Die Zuweisung ist gespeichert.");
    }
  } catch (err) { console.error(err); await zeig("Fehler: " + ((err && err.message) || err)); }
  /* Sperre in jedem Fall lösen (z. B. nach «Abbrechen» in einer Rückfrage mitten im Ablauf) */
  finally { if (row._busy) { row._busy = null; if (detailZeigt(row)) { try { await renderDetail(undefined, row); } catch (x) { console.warn(x); } } } }
});
document.addEventListener("click", e => {
  const b = e.target.closest("button.det"); if (b) { const row = S.rows.find(x => String(x.n) === b.dataset.n); if (row) openDetail(row); return; }
  const g = e.target.closest("button.go"); if (g) { const row = S.rows.find(x => String(x.n) === g.dataset.n); if (row && row.file) (isPdf(row) ? openCmp(row) : open3d(row.file)); return; }
  /* Zeile «Früher:»: Eintrag → Detailfenster im Zeitstrahl an dieser Version; Klick daneben öffnet das Detailfenster im Zeitstrahl */
  const v = e.target.closest("#tPlan [data-zsv], #tPlan tr.vfr[data-row]"); if (v && !(v.tagName === "TR" && e.target.closest("button, a, input, select, label"))) { const row = S.rows.find(x => String(x.n) === (v.dataset.n || v.dataset.row)); if (row) { S.zsFokus = v.dataset.zsv || "zs"; openDetail(row); } return; }
  const tr = e.target.closest("tr.clk"); if (tr && !e.target.closest("button, a, input, select, label") && !String(getSelection()).trim()) { const row = S.rows.find(x => String(x.n) === tr.dataset.row); if (row) openDetail(row); }
});

/* Tastatur: Zeilen der Übersicht und von «Meine Aufgaben» sind fokussierbar; Eingabetaste oder Leertaste öffnet die Details */
document.addEventListener("keydown", e => { if (e.key !== "Enter" && e.key !== " ") return; const tr = e.target; if (!tr.matches || !tr.matches("#tPlan tr.clk[data-row], #tMine tr.clk[data-row]")) return;
  const row = S.rows.find(x => String(x.n) === tr.dataset.row); if (row) { e.preventDefault(); openDetail(row); } });
/* Bleibende Meldung an fester Stelle oben: steht, bis man sie schliesst (z. B. nach einer Abgabe). Kurze Hinweise bleiben flüchtig (toast). */
/* art: "" = gelungen (grün) · "warn" = teilweise gelungen (orange) · "err" = nicht gelungen (rot) */
function meldung(text, art) {
  const b = $("okBar"); if (!b) return toast(text);
  b.className = "okbar" + (art === "err" ? " bad" : art === "warn" ? " teil" : ""); b.setAttribute("role", art ? "alert" : "status");
  b.innerHTML = '<span class="okic" aria-hidden="true">' + (art ? "!" : "✓") + '</span><span class="okt"><span class="okz">' + esc(new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" })) + '</span> ' + esc(PLUR(text)) + '</span><button type="button" class="sm" id="okX" title="Diese Meldung schliessen">✕ Schliessen</button>'; b.hidden = false;
  const t = document.getElementById("toast"); if (t) t.hidden = true;
  okOrt();
}
/* Solange das Detailfenster offen ist, steht die Meldung zuoberst IM Fenster (ein offenes Fenster verdeckt sonst alles dahinter; sie verdeckt dort weder Titel noch «Schliessen»);
   danach wieder an ihrem festen Platz oben */
function okOrt() { const b = $("okBar"), slot = document.querySelector(".okslot"), d = $("dlg"), im = d.open && !b.hidden; if (im) { if (d.firstChild !== b) d.prepend(b); } else if (b.parentNode !== slot) slot.appendChild(b); b.classList.toggle("indlg", im); }
$("dlg").addEventListener("close", okOrt);
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("#okX")) { const b = $("okBar"); b.hidden = true; b.innerHTML = ""; okOrt(); } });
/* Zeile unter dem Titel: nach einer Aktion wieder den normalen Text zeigen (die Höhe über der Tabelle bleibt so gleich) */
/* Kopfzeile: nach dem Laden ist die Zeile unter den Reitern leer (ausgeblendet); Zeit des letzten Abgleichs steht im Knopf «↻», Einzelheiten in dessen Tooltip */
function subStd() { $("sub").textContent = ""; const t = S.subStd, b = $("bRefresh"); if (!t) { $("syncT").textContent = ""; b.title = "Dateien, Modellplan und Prüfstand neu einlesen"; return; }
  const n = TC.scope ? TC.ordnerCfg(S.cfg).docs.length : 0; $("syncT").textContent = " " + new Date(S.subStdTs).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" });
  b.title = t + (n ? " · sucht in " + n + (n === 1 ? " Ordner (Einstellungen › Ordner)" : " Ordnern (Einstellungen › Ordner)") : "") + ". Klicken zum Aktualisieren."; b.setAttribute("aria-label", "Aktualisieren (" + t + ")"); }
function toast(text) {
  let t = document.getElementById("toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = PLUR(text); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 6000);
}
async function open3d(file) {
  /* Pläne und Listen: kein 3D-Viewer – Datei in einem neuen Fenster öffnen */
  if (PLAN.ext(file.name) !== "ifc") {
    /* Nie das eigene Fenster wegnavigieren (sonst schliesst bzw. verliert das eigene Fenster seine Verbindung): neues Fenster, sonst Link zum Anklicken */
    const w = window.open("", "_blank");
    try { const url = await TC.downloadUrl(file.id, file.versionId);
      if (w && !w.closed) w.location = url;
      else { meldung("Der Browser hat das neue Fenster blockiert. Hier öffnen:", "warn"); const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; a.textContent = " «" + file.name + "» öffnen"; const t = document.querySelector("#okBar .okt"); if (t) t.append(a); } }
    catch (e) { if (w) w.close(); fail(new Error("«" + file.name + "» konnte nicht geöffnet werden: " + ((e && e.message) || e))); }
    return;
  }
  /* Im eigenen Fenster, das aus dem 3D-Viewer geöffnet wurde: Modell zum laufenden Viewer hinzufügen */
  if (TC.isPopout) {
    try { await TC.api.viewer.toggleModel(file.id, true, true); toast("«" + file.name + "» wurde im 3D-Viewer eingeblendet."); return; }
    catch (e) { /* Fenster stammt nicht aus dem Viewer: unten wie gewohnt öffnen */ }
  }
  try {
    const ok = await TC.api.extension.goTo("3dviewer", { projectId: TC.project.id, modelId: file.id, versionId: file.versionId });
    if (ok === false) throw new Error("Trimble Connect hat den 3D-Viewer nicht geöffnet.");
  } catch (e) { fail(new Error("«" + file.name + "» konnte nicht im 3D-Viewer geöffnet werden: " + ((e && e.message) || e))); }
}
$("tPlan").addEventListener("click", async e => {
  const cp = e.target.closest("button[data-copy1]");
  if (cp) { // einzelnes freigegebenes Modell in den Zielordner kopieren
    const row = S.rows.find(x => String(x.n) === cp.dataset.copy1); if (!row || !row.file) return;
    try {
      const z = PROC.ziele(S.cfg).find(x => x.key === cp.dataset.ziel), t = PROC.copyTarget(z, row.file.parentId, row.file.path), had = (row.cps || {})[z.key];
      if (!await confirmDlg("Für «" + z.name + "» bereitstellen?", esc("«" + row.datei + "» wird nach «" + t.path + "» kopiert" + (t.id ? "" : " (der Ordner wird angelegt)") + "." + (had && provided(row, z) ? " Es wurde bereits am " + fmtDate(had.ts) + " bereitgestellt; es entsteht eine neue Version." : "")), "Bereitstellen")) return;
      cp.disabled = true; await PROC.copyRow(z, row); row.proc.copied = Date.now(); revInfo(row); renderPlan(); toast("«" + row.datei + "» wurde für «" + z.name + "» nach «" + t.path + "» kopiert.");
    } catch (x) { cp.disabled = false; fail(x); }
    return;
  }
  const a = e.target.closest("a.open3d"); if (!a) return;
  e.preventDefault();
  const row = S.rows.find(x => String(x.n) === a.dataset.n); if (row && row.file) (isPdf(row) ? openCmp(row) : open3d(row.file));
});

/* ---- Ansichtsmodi der Übersicht: Liste · Reporting · Termine · Personen ---- */
const MODES = [["list", "Liste", "mList"], ["rep", "Auswertung", "mRep"], ["term", "Termine", "mTerm"], ["pers", "Personen", "mPers"]];
/* Einstellungen › Allgemein › Ansichten: ausgeschaltete Ansichten fehlen in der Wahl (S.cfg.ansichten[k] === false); die Liste ist immer da */
const modeOn = k => k === "list" || ((S.cfg || {}).ansichten || {})[k] !== false;
const GRP = { objekt: "Objekt", fach: "Fachbereich", buero: "Büro" };
S.mode = "list"; S.grp = "objekt"; S.termOne = false; S.termSel = null; S.pick = null;
try { const m = localStorage.getItem("fgMode"); if (MODES.some(x => x[0] === m)) S.mode = m; S.termOne = localStorage.getItem("fgTermOne") === "1"; } catch (e) { /* ohne Speicher */ }
function setMode(m) { S.mode = m; try { localStorage.setItem("fgMode", m); } catch (e) { /* egal */ } showTab("plan"); renderModes(); }
/* Modelle aus einer anderen Ansicht in der Liste zeigen */
function pickRows(label, rows) {
  S.pick = { label, ns: new Set(rows.map(r => r.n)) }; S.lief = ""; S.phase = "";
  $("fQ").value = ""; S.cf = {}; cfSave(); S.abgF = ""; /* die Auswahl soll ganz sichtbar sein: Suche und Spaltenfilter weg */ S.mode = "list"; showTab("plan"); renderPlan();
}
$("bPick").onclick = () => { S.pick = null; renderPlan(); };
$("modeSeg").onclick = e => { const b = e.target.closest("button[data-mode]"); if (b) setMode(b.dataset.mode); };
/* Ein Status je Modell: Lieferung und Freigabe zusammengefasst */
function catOf(r) {
  if (!r.file) return r.status === "ueberfaellig" ? ["ueb", "Lieferung überfällig", "p-bad", "r"] : ["off", "noch nicht geliefert", "p-n", ""];
  const p = r.proc;
  /* Bestand (vor Einführung übernommen) wird getrennt gezählt, damit die Zahlen zur Prüfung nur die Arbeit in der Extension zeigen */
  if (p.nicht) return ["nic", "aus der Prüfung genommen", "p-none", "b"];
  if (p.bestand) return ["best", "Bestand", "p-best", "b"];
  if (p.status === "none") return ["off", "ohne Prüfung", "p-n", ""];
  if (p.status === "released") return ["rel", p.copied ? "freigegeben · bereitgestellt" : "freigegeben", "p-ok", "g"];
  if (p.status === "rejected") return ["rej", "zurückgewiesen", "p-bad", "r"];
  if (p.status === "unassigned") return ["una", "niemand zugewiesen", "p-wait", "o"];
  return ["run", "in " + p.stages[p.index].name, "p-wait", "c"];
}
const CATS = [["rel", "freigegeben", "p-ok"], ["run", "in Prüfung", "p-wait"], ["una", "niemand zugewiesen", "p-wait"], ["rej", "zurückgewiesen", "p-bad"], ["ueb", "überfällig", "p-bad"], ["off", "fällig", "p-n"], ["best", "Bestand", "p-best"], ["nic", "nicht übernommen", "p-none"]];
const grpVals = () => [...new Set(S.rows.map(r => r[S.grp] || "(ohne Angabe)"))].sort((a, b) => a.localeCompare(b, "de"));
const grpOf = r => r[S.grp] || "(ohne Angabe)";
const grpSel = id => '<select id="' + id + '" aria-label="Gruppierung">' + Object.entries(GRP).map(([k, v]) => '<option value="' + k + '"' + (k === S.grp ? " selected" : "") + '>je ' + v + '</option>').join("") + '</select>';
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const days = t => Math.max(0, Math.floor((Date.now() - t) / DAY));
const stageName = key => (PROC.stageByKey(S.cfg, key) || {}).name || key;
const rowOfEvent = e => S.rows.find(r => r.keys.includes(e.fileId));
function lateList() {
  const out = [];
  for (const r of S.rows) {
    const p = r.proc;
    if (!r.file) { if (r.status === "ueberfaellig") out.push({ r, was: "Lieferung überfällig", cls: "p-bad", t: r.due, wait: r.z || r.buero || "" }); continue; }
    const cur = p.stages[p.index];
    if (PROC.isLate(r)) { out.push({ r, was: cur.name + " verspätet", cls: "p-bad", t: PROC.stageDue(r), wait: cur.persons.filter(u => !cur.votes[u]).map(shortName).join(", ") }); }
    else if (p.status === "rejected") out.push({ r, was: "zurückgewiesen, keine neue Version", cls: "p-bad", t: cur.doneTs, wait: r.z || r.buero || "" });
    else if (p.status === "unassigned") out.push({ r, was: cur.name + ": niemand zugewiesen", cls: "p-wait", t: p.index > 0 ? p.stages[p.index - 1].doneTs : Date.parse(r.file.modifiedOn), wait: "Zuweisung" });
  }
  return out.sort((a, b) => a.t - b.t);
}
function eventText(e) {
  const r = rowOfEvent(e), m = r ? "«" + r.datei + "»" : "";
  if (e.type === "vote") return esc(stageName(e.stage) + " " + m + ": ") + '<span class="pill ' + (e.value === "nok" ? "p-bad" : "p-ok") + '">' + esc(PROC.VOTES[e.value] || e.value) + '</span>';
  if (e.type === "close") return esc(stageName(e.stage) + " " + m + " vorzeitig abgeschlossen oder übersprungen");
  if (e.type === "copy") return esc(m + " in den Zielordner kopiert");
  if (e.type === "undo") return esc(stageName(e.stage) + " " + m + " zurückgesetzt");
  return "";
}
/* Auswertung: alle Übersteuerungen der letzten 30 Tage mit Grund und Bemerkung */
async function fillRepOvr() {
  const box = $("repOvr"); if (!box) return;
  const seit = Date.now() - 30 * DAY, l = []; for (const r of S.rows) if (!r.mit) for (const e of PROC.eventsOf(r)) if (e.type === "ovr" && e.ts >= seit) l.push({ r, e });
  l.sort((x, y) => y.e.ts - x.e.ts); await Promise.all(l.map(x => PROC.content(x.e)));
  if ($("repOvr") !== box) return;
  const f2 = l.filter(x => (x.e.content || {}).fall === 2).length;
  box.innerHTML = !l.length ? '<p class="mut small">Keine Übersteuerungen in den letzten 30 Tagen.</p>' : '<p class="small" style="margin:0 0 6px"><b>' + l.length + '</b> ' + (l.length === 1 ? "Übersteuerung" : "Übersteuerungen") + (f2 ? ', davon <b>' + f2 + '</b> durch eine Person ausserhalb des Prozesses (Vertretung)' : '') + '.</p><table class="plain"><tr><th>Wann</th><th>Wer</th><th>Dokument</th><th>Was</th><th>Grund und Bemerkung</th></tr>' +
    l.map(({ r, e }) => { const c = e.content || {}; return '<tr><td class="nw">' + fmtTime(e.ts) + '</td><td class="nw">' + esc(shortName(e.user)) + (c.vertretung ? '<div class="small mut">für ' + esc(c.vertretung) + '</div>' : '') + '</td><td>' + (r.file ? '<button class="lk det" data-n="' + r.n + '">' + esc(r.datei) + '</button>' : esc(r.datei)) + '</td><td>' + (e.value === "stufe" ? "Stufe abgeschlossen" : e.value === "weiter" ? "abgegeben, Prüfung läuft weiter" : "freigegeben") + (c.abgabe ? ' · ' + esc(c.abgabe) : '') + '</td><td><b>' + esc(c.grund || "") + '</b>' + (c.bemerkung ? ' · «' + esc(c.bemerkung) + '»' : '') + '</td></tr>'; }).join("") + '</table>';
}
function renderRep() {
  const R = S.rows, del = R.filter(r => r.file), c = k => R.filter(r => catOf(r)[0] === k);
  const late = lateList(), rel = c("rel").length, run = c("run").length + c("una").length;
  const kp = [["Dokumente im Plan", R.length, "", R], ["geliefert (" + pct(del.length, R.length) + " %)", del.length, "", del], ["freigegeben (" + pct(rel, R.length) + " %)", rel, "ok", c("rel")], ["in Prüfung", run, "", c("run").concat(c("una"))],
    ["überfällig oder verspätet", late.filter(l => l.cls === "p-bad" && !/zurückgewiesen/.test(l.was)).length, "bad", late.filter(l => l.cls === "p-bad" && !/zurückgewiesen/.test(l.was)).map(l => l.r)], ["zurückgewiesen", c("rej").length, "bad", c("rej")]];
  /* Bestand getrennt ausweisen */
  const nBest = c("best").length, nNic = c("nic").length;
  if (nBest) kp.push(["Bestand (vor Einführung)", nBest, "", c("best")]);
  /* Was die Übersicht nur zeigt, wenn es nicht null ist: hier immer mit Zahl */
  const n0 = kp.length, ph = k => R.filter(r => phaseOf(r).includes(k)), st0 = k => R.filter(r => r.status === k);
  kp.push(["nicht geliefert", R.length - del.length, "", R.filter(r => !r.file)], ["Lieferung überfällig", st0("ueberfaellig").length, "bad", st0("ueberfaellig")], ["bald fällig (Lieferung in " + SOON_DAYS + " Tagen)", st0("bald").length, "wait", st0("bald")],
    ["niemand zugewiesen", ph("unassigned").length, "wait", ph("unassigned")], ["Prüfung überfällig", ph("late").length, "bad", ph("late")]);
  if (abgOn()) kp.push(["Abgabe-Termin überschritten", ph("ablate").length, "bad", ph("ablate")]);
  if (ph("choose").length) kp.push(["Abgabe wählen", ph("choose").length, "wait", ph("choose")]);
  S.repPick = { kpi: kp.map(k => [k[0], k[3]]) };
  let h = (nBest || nNic ? '<p class="small" id="repBest" style="margin:0 0 8px"><b>' + R.length + ' Dokumente</b>, davon <b>' + nBest + ' Bestand</b> (vor der Einführung freigegeben oder abgegeben)' + (nNic ? ' und ' + nNic + ' aus der Prüfung genommen' : '') + '. «freigegeben», «in Prüfung» und die Übersteuerungen zeigen nur die Arbeit in der Extension.</p>' : '') + (() => { const kb = (k, i) => '<button class="kpi kb" data-rk="' + i + '" title="Diese Dokumente in der Liste zeigen"><b' + (k[2] && k[1] ? ' style="color:var(--' + k[2] + ')"' : '') + '>' + k[1] + '</b><span class="small mut">' + esc(k[0]) + '</span></button>';
    return '<div class="repk">' + kp.slice(0, n0).map(kb).join("") + '</div><p class="phl" style="margin:0 0 4px">Lieferung und Fristen</p><div class="repk s" id="repFrist">' + kp.slice(n0).map((k, i) => kb(k, n0 + i)).join("") + '</div>'; })();
  /* Stand je Gruppe: gestapelter Balken */
  const SEG = [["rel", "freigegeben", "var(--ok)"], ["run", "in Prüfung", "#CC8400"], ["rej", "zurückgewiesen", "var(--bad)"], ["no", "noch nicht geliefert", "#C7C7CC"]].concat(nBest || nNic ? [["best", "Bestand", "#8E8E93"]] : []);
  const segOf = r => { const k = catOf(r)[0]; return k === "rel" ? "rel" : k === "rej" ? "rej" : (k === "run" || k === "una") ? "run" : (k === "best" || k === "nic") ? "best" : "no"; };
  h += '<div class="repg"><div class="card"><div class="ch"><h3>Stand ' + '</h3>' + grpSel("repGrp") + '</div><div class="leg">' + SEG.map(s => '<span><i style="background:' + s[2] + '"></i>' + s[1] + '</span>').join("") + '</div>';
  S.repPick.bar = {};
  h += '<div class="bars">' + grpVals().map((g, gi) => {
    const rs = R.filter(r => grpOf(r) === g), n = rs.length;
    return '<div class="bl" title="' + esc(g) + '">' + esc(g) + '</div><div class="bar">' + SEG.map(s => { const x = rs.filter(r => segOf(r) === s[0]); if (!x.length) return ""; S.repPick.bar[gi + "|" + s[0]] = [g + " · " + s[1], x]; return '<button data-bar="' + gi + "|" + s[0] + '" style="flex:' + x.length + ' 0 0;background:' + s[2] + '" title="' + esc(g + ": " + x.length + " " + s[1] + " (von " + n + ")") + '" aria-label="' + esc(g + ": " + x.length + " " + s[1]) + '"></button>'; }).join("") +
      '</div><div class="bv">' + pct(rs.filter(r => segOf(r) === "rel").length, n) + ' % <span class="mut">von ' + n + '</span></div>';
  }).join("") + '</div><p class="mut small">Prozent = Anteil freigegeben. Klick auf einen Abschnitt zeigt die Dokumente in der Liste.</p></div>';
  /* Stau je Stufe */
  const st = PROC.allStages(S.cfg).map(s => [PROC.stageLabel(S.cfg, s), del.filter(r => (r.proc.status === "running" || r.proc.status === "unassigned") && r.proc.stages[r.proc.index].key === s.key)]).concat([["freigegeben", c("rel")], ["zurückgewiesen", c("rej")]], nBest ? [["Bestand", c("best")]] : []);
  const mx = Math.max(1, ...st.map(x => x[1].length)); S.repPick.st = st;
  h += '<div class="card"><div class="ch"><h3>Wo stehen die gelieferten Dokumente?</h3></div><div class="bars one">' + st.map((x, i) => '<div class="bl">' + esc(x[0]) + '</div><div class="bar plain"><button data-st="' + i + '" style="width:' + (x[1].length / mx * 100) + '%" title="' + esc(PLUR(x[0] + ": " + x[1].length + " Dokumente")) + '" aria-label="' + esc(x[0] + ": " + x[1].length) + '"' + (x[1].length ? "" : " hidden") + '></button></div><div class="bv"><b>' + x[1].length + '</b></div>').join("") +
    '</div><p class="mut small">Zeigt, in welcher Stufe sich Dokumente stauen (' + del.length + ' geliefert).</p></div>';
  /* In Verzug */
  const all = S.repAll ? late : late.slice(0, 8);
  h += '<div class="card"><div class="ch"><h3>In Verzug</h3></div><table class="plain"><tr><th>Dokument</th><th>Was</th><th>seit</th><th>wartet auf</th></tr>' + (all.map(l => '<tr><td>' + (l.r.file ? '<button class="lk det" data-n="' + l.r.n + '" title="Details öffnen">' + esc(l.r.datei) + '</button>' : esc(l.r.datei)) + '</td><td><span class="pill ' + l.cls + '">' + esc(l.was) + '</span></td><td class="nw">' + (isFinite(l.t) ? days(l.t) + (days(l.t) === 1 ? " Tag" : " Tagen") : "") + '</td><td>' + esc(l.wait) + '</td></tr>').join("") || '<tr><td colspan="4" class="mut">Nichts in Verzug.</td></tr>') +
    '</table><p class="mut small">' + late.length + (late.length === 1 ? " Eintrag" : " Einträge") + (late.length > 8 ? ' · <button class="lk" id="repAll">' + (S.repAll ? "weniger anzeigen" : "alle anzeigen") + '</button>' : '') + (late.length ? ' · <button class="lk" id="repLate">in der Liste zeigen</button>' : '') + '</p></div>';
  /* Zuletzt gelaufen */
  const ev = PROC.events.filter(e => e.ts > Date.now() - 7 * DAY && ["vote", "close", "copy", "undo"].includes(e.type) && rowOfEvent(e)).sort((a, b) => b.ts - a.ts).slice(0, 12);
  h += '<div class="card"><div class="ch"><h3>Zuletzt gelaufen (7 Tage)</h3></div><table class="plain"><tr><th>Wann</th><th>Wer</th><th>Was</th></tr>' + (ev.map(e => '<tr><td class="nw">' + fmtTime(e.ts) + '</td><td class="nw">' + esc(shortName(e.user)) + '</td><td style="white-space:normal">' + eventText(e) + '</td></tr>').join("") || '<tr><td colspan="3" class="mut">In den letzten 7 Tagen ist nichts gelaufen.</td></tr>') + '</table></div></div>';
  h += '<div class="card" style="margin-top:12px"><div class="ch"><h3>Übersteuert (letzte 30 Tage)</h3></div><div id="repOvr"><p class="mut small">Wird geladen …</p></div></div>';
  $("mRep").innerHTML = h; fillRepOvr();
  const t = $("mRep").querySelector(".ch h3"); t.textContent = "Stand";
}
$("mRep").addEventListener("change", e => { if (e.target.id === "repGrp") { S.grp = e.target.value; renderRep(); } });
$("mRep").addEventListener("click", e => {
  const q = s => e.target.closest(s); let b;
  if ((b = q("button[data-rk]"))) { const k = S.repPick.kpi[+b.dataset.rk]; if (+b.dataset.rk === 0) { S.pick = null; S.lief = ""; S.phase = ""; setMode("list"); renderPlan(); } else pickRows(k[0], k[1]); }
  else if ((b = q("button[data-bar]"))) pickRows(...S.repPick.bar[b.dataset.bar]);
  else if ((b = q("button[data-st]"))) pickRows(S.repPick.st[+b.dataset.st][0], S.repPick.st[+b.dataset.st][1]);
  else if (q("#repAll")) { S.repAll = !S.repAll; renderRep(); }
  else if (q("#repLate")) pickRows("In Verzug", lateList().map(l => l.r));
});
/* Termine: Wochenraster mit Status je Modell */
const monday = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); };
const kw = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const y = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - y) / DAY - 3 + (y.getDay() + 6) % 7) / 7); };
function termCols(unit, off) {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const at = i => { const d = new Date(unit === "m" ? new Date(now.getFullYear(), now.getMonth(), 1) : monday(now)); if (unit === "m") d.setMonth(d.getMonth() + i); else d.setDate(d.getDate() + 7 * i); return d.getTime(); };
  const cols = [];
  for (let i = off; i < off + 8; i++) { const t = at(i), e = at(i + 1) - DAY; cols.push({ k: String(t), t, end: at(i + 1), now: i === 0, label: unit === "m" ? new Date(t).toLocaleDateString("de-CH", { month: "long", year: "numeric" }) : "KW " + kw(t), sub: unit === "m" ? "" : fmtDate(t).slice(0, 6) + "–" + fmtDate(e).slice(0, 6) }); }
  return cols;
}
function renderTerm() {
  const dc = dueCols(), has = c => S.rows.some(r => r.due >= c[0].t && r.due < c[7].end);
  if (!S.termUnit) { S.termOff = -2; S.termUnit = has(termCols("w", -2)) ? "w" : "m"; if (S.termUnit === "m") S.termOff = -1; }
  const mid = termCols(S.termUnit, S.termOff), first = mid[0].t, last = mid[7].end;
  const cols = [["old", "früher"]].concat(mid.map(c => [c.k, c.label, c.now ? (c.sub ? c.sub + " · heute" : "heute") : c.sub, c.now]), [["new", "später"]]), now = (mid.find(c => c.now) || {}).k;
  const colOf = r => r.due === null || r.due === undefined ? null : r.due < first ? "old" : r.due >= last ? "new" : mid.find(c => r.due < c.end).k;
  const cell = {}; let none = 0;
  for (const r of S.rows) { const k = colOf(r); if (!k) { none++; continue; } (cell[grpOf(r) + "\n" + k] = cell[grpOf(r) + "\n" + k] || []).push(r); }
  S.termCell = cell;
  let h = '<div class="filters">' + (dc.length > 1 ? '<select id="termDue" aria-label="Termin">' + dc.map(c => '<option value="' + esc(c) + '"' + (c === S.cfg.dueCol ? " selected" : "") + '>Termin: ' + esc(c) + '</option>').join("") + '</select>' : '<span class="small"><b>Termin:</b> ' + esc(S.cfg.dueCol || "") + '</span>') + grpSel("termGrp") +
    '<select id="termUnit" aria-label="Raster"><option value="w"' + (S.termUnit === "w" ? " selected" : "") + '>Wochen</option><option value="m"' + (S.termUnit === "m" ? " selected" : "") + '>Monate</option></select><span class="seg"><button id="termPrev" title="Früher" aria-label="Früher">‹</button><button id="termNow">Heute</button><button id="termNext" title="Später" aria-label="Später">›</button></span>' +
    '<label class="chk" style="margin:0"><input type="checkbox" id="termOne"' + (S.termOne ? " checked" : "") + '> Dokumente einzeln anzeigen</label><span class="leg">' + CATS.map(c => '<span class="pill ' + c[2] + '">' + c[1] + '</span>').join(" ") + '</span></div>';
  h += '<div class="tblwrap" style="max-height:none"><table class="wk' + (S.termOne ? " one" : "") + '"><tr><th></th>' + cols.map(c => '<th' + (c[0] === now ? ' class="now"' : '') + '>' + esc(c[1]) + (c[2] ? '<br><span class="mut small">' + esc(c[2]) + '</span>' : '') + '</th>').join("") + '</tr>';
  for (const g of grpVals()) {
    if (!cols.some(c => cell[g + "\n" + c[0]])) continue;
    h += '<tr><th class="gl">' + esc(g) + '</th>' + cols.map(c => {
      const key = g + "\n" + c[0], rs = cell[key] || [], on = S.termSel === key;
      let inner = "";
      if (S.termOne && c[0] !== "old" && c[0] !== "new") inner = rs.slice(0, 8).map(r => { const k = catOf(r); return '<span class="tl" title="' + esc(r.datei + " – " + k[1] + " – Termin " + fmtDate(r.due)) + '"><i class="d ' + k[3] + '"></i><span class="tn">' + esc(r.modell || r.datei) + '</span><span class="ts">' + esc(k[1]) + '</span></span>'; }).join("") + (rs.length > 8 ? '<span class="mut small">+ ' + (rs.length - 8) + ' weitere</span>' : '');
      else inner = CATS.map(k => { const n = rs.filter(r => catOf(r)[0] === k[0]).length; return n ? '<span class="pill ' + k[2] + '">' + n + ' ' + k[1] + '</span>' : ''; }).join(" ");
      return '<td class="' + (c[0] === now ? "now" : "") + (on ? " on" : "") + '">' + (rs.length ? '<button class="wc" data-cell="' + esc(key) + '" aria-pressed="' + on + '" title="' + PLUR(rs.length + ' Dokumente') + ' – Klick zeigt ' + (rs.length === 1 ? 'es' : 'sie') + ' unten mit Status">' + inner + '</button>' : '') + '</td>';
    }).join("") + '</tr>';
  }
  h += '</table></div>';
  if (none) h += '<p class="mut small">' + (none === 1 ? '1 Dokument ohne Datum in dieser Terminspalte ist' : none + ' Dokumente ohne Datum in dieser Terminspalte sind') + ' nicht dargestellt.</p>';
  const sel = S.termSel && cell[S.termSel];
  if (sel) {
    const [g, k] = S.termSel.split("\n"), cl = cols.find(c => c[0] === k) || [k, ""];
    h += '<div class="card" style="margin-top:12px"><div class="ch"><h3>' + esc(g + " · " + cl[1] + (cl[2] ? " (" + cl[2] + ")" : "")) + ' – ' + PLUR(sel.length + ' Dokumente') + '</h3><button class="sm" id="termList">In der Liste zeigen</button></div><table class="plain"><tr><th>Dokument</th><th>Fachmodell</th><th>Termin</th><th>Status</th><th>Freigabe</th><th></th></tr>' +
      sel.slice().sort((a, b) => a.due - b.due).map(r => { const c = catOf(r); return '<tr><td>' + esc(r.datei) + '</td><td>' + esc(r.modell) + '</td><td class="nw">' + fmtDate(r.due) + '</td><td class="nw"><span class="pill ' + c[2] + '">' + esc(c[1]) + '</span></td><td class="nw">' + procPill(r.proc) + '</td><td>' + (r.file ? '<button class="sm det" data-n="' + r.n + '">Details</button>' : '') + '</td></tr>'; }).join("") + '</table></div>';
  } else h += '<p class="mut small">Klick auf ein Feld zeigt die Dokumente dieses Zeitraums mit ihrem Status.</p>';
  $("mTerm").innerHTML = h;
}
$("mTerm").addEventListener("change", e => {
  if (e.target.id === "termGrp") { S.grp = e.target.value; S.termSel = null; renderTerm(); }
  else if (e.target.id === "termOne") { S.termOne = e.target.checked; try { localStorage.setItem("fgTermOne", S.termOne ? "1" : "0"); } catch (x) { /* egal */ } renderTerm(); }
  else if (e.target.id === "termUnit") { S.termUnit = e.target.value; S.termOff = S.termUnit === "m" ? -1 : -2; S.termSel = null; renderTerm(); }
  else if (e.target.id === "termDue") { $("fDue").value = e.target.value; S.termSel = null; $("fDue").onchange(); }
});
$("mTerm").addEventListener("click", e => {
  const b = e.target.closest("button[data-cell]");
  if (b) { S.termSel = S.termSel === b.dataset.cell ? null : b.dataset.cell; renderTerm(); }
  else if (e.target.closest("#termList")) { const [g, k] = S.termSel.split("\n"); pickRows(g + " · " + (k === "old" ? "früher" : k === "new" ? "später" : S.termUnit === "m" ? new Date(+k).toLocaleDateString("de-CH", { month: "long", year: "numeric" }) : "KW " + kw(+k)), S.termCell[S.termSel]); }
  else if (e.target.closest("#termPrev")) { S.termOff -= 4; S.termSel = null; renderTerm(); }
  else if (e.target.closest("#termNext")) { S.termOff += 4; S.termSel = null; renderTerm(); }
  else if (e.target.closest("#termNow")) { S.termOff = S.termUnit === "m" ? -1 : -2; S.termSel = null; renderTerm(); }
});
/* Personen: eine Kachel je Person */
function renderPers() {
  const P = {}, get = u => P[u] || (P[u] = { open: [], late: 0, v: { ok: 0, nok: 0 }, last: null });
  for (const r of S.rows) {
    if (!r.file || r.mit) continue; const p = r.proc;
    for (const st of p.stages) for (const u of st.persons) get(u);
    if (p.status === "running") { const cur = p.stages[p.index]; for (const u of cur.persons) if (!cur.votes[u]) { get(u).open.push(r); if (PROC.isLate(r)) get(u).late++; } }
  }
  for (const e of PROC.events) {
    if (e.type !== "vote" || !rowOfEvent(e)) continue; const s = get(e.user);
    { const w = e.value === "okb" ? "ok" : e.value; if (e.ts > Date.now() - 30 * DAY && s.v[w] !== undefined) s.v[w]++; } /* älteres «okb» zählt als akzeptiert */
    if (!s.last || e.ts > s.last.ts) s.last = e;
  }
  const ids = Object.keys(P).sort((a, b) => P[b].open.length - P[a].open.length || nameOf(a).localeCompare(nameOf(b), "de"));
  S.persPick = P;
  $("mPers").innerHTML = '<p class="mut small">Jede Person hat eine Kachel mit ihrer Bilanz: was bei ihr offen ist, was verspätet ist, wie sie in den letzten 30 Tagen geprüft hat und was sie zuletzt gemacht hat. Klick auf die Kachel zeigt die offenen Dokumente in der Liste.</p><div class="pgrid">' +
    (ids.map(u => { const s = P[u], n = s.v.ok + s.v.nok; return '<button class="pcard" data-pers="' + esc(u) + '"' + (s.open.length ? "" : " disabled") + '><b class="pn">' + esc(nameOf(u)) + (PROC.isTest(u) ? ' <span class="pill p-n">Test</span>' : '') + '</b>' +
      '<span class="pr big"><span>offen bei dieser Person</span><b>' + s.open.length + '</b></span><span class="pr"><span>davon verspätet</span><b' + (s.late ? ' style="color:var(--bad)"' : ' class="mut"') + '>' + s.late + '</b></span><span class="pr"><span>geprüft (30 Tage)</span><b>' + n + '</b></span>' +
      '<span class="pv"><span class="pill p-ok">' + s.v.ok + ' akzeptiert</span> <span class="pill p-bad">' + s.v.nok + ' abgelehnt</span></span>' +
      '<span class="mut small pl">' + (s.last ? "Zuletzt: " + fmtDate(s.last.ts).slice(0, 6) + " " + esc(stageName(s.last.stage) + " «" + ((rowOfEvent(s.last) || {}).modell || (rowOfEvent(s.last) || {}).datei || "") + "» · " + (PROC.VOTES[s.last.value] || "")) : "Noch keine Prüfung") + '</span></button>'; }).join("") || '<p class="mut">Noch sind keine Personen einer Stufe zugewiesen.</p>') + '</div>';
}
$("mPers").addEventListener("click", e => { const b = e.target.closest("button[data-pers]"); if (b) pickRows("offen bei " + nameOf(b.dataset.pers), S.persPick[b.dataset.pers].open); });
function renderModes() {
  if (!modeOn(S.mode)) S.mode = "list"; /* gemerkte Ansicht ist ausgeschaltet: zurück zur Liste */
  $("viewRow").hidden = !S.can.ansichten || MODES.filter(m => modeOn(m[0])).length < 2;
  $("modeSeg").innerHTML = MODES.filter(m => modeOn(m[0])).map(m => '<button type="button" data-mode="' + m[0] + '"' + (S.mode === m[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + m[1] + '</button>').join("");
  MODES.forEach(m => $(m[2]).hidden = S.mode !== m[0]);
  if (!S.plan) return;
  if (S.mode === "rep") renderRep(); else if (S.mode === "term") renderTerm(); else if (S.mode === "pers") renderPers();
}
renderModes();
/* ---- Einführung im laufenden Projekt: Bestand übernehmen (Einstellungen › Einführung) ----
   Ein Assistent gibt jedem bestehenden Dokument einen Anfangsstand (PROC.bestWrite). Bis zum Schritt «Übernehmen» ist nichts gespeichert. */
S.cardOpen.einf = true;
function bestStand() {
  let n = 0, last = null;
  for (const r of S.rows || []) { if (r.mit) continue; const l = PROC.bestList(r); if (!l.length) continue; n++; for (const e of l) if (!last || e.ts > last.ts) last = e; }
  return { n, last };
}
function renderEinfSet() {
  const s = bestStand(), el = $("einfStand"); if (!el) return;
  el.innerHTML = s.n ? '<b>' + s.n + (s.n === 1 ? " Dokument" : " Dokumente") + ' als Bestand übernommen</b> – zuletzt am ' + fmtDate(s.last.ts) + ' von ' + esc(nameOf(s.last.user)) + ((S.cfg.einfuehrung || {}).stichtag ? ' · Stichtag ' + fmtDate(tagTs(S.cfg.einfuehrung.stichtag)) : '') + '.' : '<b>Noch nicht übernommen.</b>';
  const st = $("stEinf"); st.className = "st " + (s.n ? "ok" : "mut2"); st.textContent = s.n ? "✓ " + s.n + " übernommen" : "noch nicht übernommen";
  $("bEinf").disabled = !S.can.einstellungen || !S.plan; $("bEinf").textContent = s.n ? "Weitere Dokumente übernehmen …" : "Bestand übernehmen …";
}
/* «JJJJ-MM-TT» → Beginn des Tages (Ortszeit) */
const tagTs = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(s || "")); return m ? new Date(+m[1], m[2] - 1, +m[3]).getTime() : NaN; };
const tagIso = t => { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const einfSpalte = () => ((S.plan || {}).cols || []).find(c => /stand bei einf(ü|ue)hrung/i.test(c)) || "";
/* Versionen einer Datei (für den Vergleich mit einer Kopie im Zielordner) */
S.einfVers = {};
async function einfVersOf(file) {
  if (S.einfVers[file.id]) return S.einfVers[file.id];
  let out = [];
  try { const res = await TC.rest("files/" + encodeURIComponent(file.id) + "/versions"), list = Array.isArray(res) ? res : (res && (res.versions || res.items)) || [];
    out = list.map(v => ({ n: typeof v.revision === "number" ? v.revision : parseInt(v.revision, 10) || 0, keys: [v.hash, v.md5, v.versionId].filter(Boolean), date: v.modifiedOn || v.createdOn || null, versionId: v.versionId || null, size: v.size })).filter(v => v.keys.length); } catch (e) { console.warn("Versionen nicht lesbar", file.name, e); }
  return (S.einfVers[file.id] = out);
}
const EINF_ART = [["abg", "abgegeben (Bestand)"], ["frei", "freigegeben (Bestand)"], ["pruef", "normal prüfen"], ["nicht", "aus der Prüfung nehmen"]];
/* Vorschlag als Text («Vorschlag: abgegeben (Bestand) · Vorabzug») */
const einfVorTxt = x => { const v = x.vor || {}, l = []; if (v.alt && v.alt.art === "abg") l.push(einfAltLbl(v.alt) + ": " + EINF_ART[0][1] + " · " + abName(v.alt.abgKey)); if (v.art) l.push((v.alt ? "Version " + VNR(x.r.rev || 1) + ": " : "") + ((EINF_ART.find(a => a[0] === v.art) || [])[1] || v.art) + ((v.art === "abg" || (v.art === "frei" && v.abgKey && !v.alt)) && v.abgKey ? " · " + abName(v.abgKey) : "")); return l.join(" / "); };
/* Entspricht die Wahl dem Vorschlag? */
const einfWieVor = x => { const v = x.vor || {}; return x.art === v.art && (x.art !== "abg" || x.abgKey === v.abgKey) && (!x.alt || (x.alt.art || "") === ((v.alt && v.alt.art) || "")); };
/* Vorschlag setzen (Knopf in der Zeile oder Sammeländerung) */
const einfVorSetzen = x => { const v = x.vor || {}; x.art = v.art; if (v.abgKey) x.abgKey = v.abgKey; if (x.alt) { x.alt.art = (v.alt && v.alt.art) || ""; if (v.alt && v.alt.abgKey) x.alt.abgKey = v.alt.abgKey; } x.manuell = true; };
/* ---- Ergebnis der Projektübernahme (Werkzeug tools/migration/Projektuebernahme.html) einlesen ----
   Format «pf-projektuebernahme», Version 1: { format, version, erstellt, modellplan: { name }, abgabe: Name der Vorabzug-Abgabe oder leer,
   dokumente: [{ datei, objekt?, haupt, aktuell: Fundort | null, vorabzug: Fundort | null, zustand, zustandText }] }, Fundort = { name, datum (ISO), groesse, sha256, md5, pfad }.
   Zugeordnet wird über den Dateinamen (Gross-/Kleinschreibung egal). Der Vorschlag im Assistenten wird vorbelegt; gespeichert wird erst im letzten Schritt. */
const PU = {
  FORMAT: "pf-projektuebernahme", VERSION: 1,
  /* Fingerabdruck von Trimble Connect (Feld hash): Trimble nennt die Art nicht. Erkannt werden MD5 und SHA-256, hexadezimal oder Base64; sonst «nicht vergleichbar» */
  art(h) { h = String(h || "").trim(); return /^[0-9a-f]{32}$/i.test(h) ? "md5" : /^[0-9a-f]{64}$/i.test(h) ? "sha256" : /^[A-Za-z0-9+/]{22}==$/.test(h) ? "md5b64" : /^[A-Za-z0-9+/]{43}=$/.test(h) ? "sha256b64" : ""; },
  b64(hex) { let s = ""; for (let i = 0; i + 1 < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.substr(i, 2), 16)); return btoa(s); },
  /* Ergebnis { gleich: true | false | null, art: "hash" (Inhalt verglichen) | "groesse" (nur Name und Grösse) | "" } */
  vergleich(hash, size, fp) {
    if (!fp) return { gleich: null, art: "" };
    const a = this.art(hash), h = String(hash || "").trim();
    if (a) { const ref = a === "md5" ? fp.md5 : a === "sha256" ? fp.sha256 : a === "md5b64" ? fp.md5 && this.b64(fp.md5) : fp.sha256 && this.b64(fp.sha256);
      if (ref) return { gleich: a.endsWith("b64") ? ref === h : ref.toLowerCase() === h.toLowerCase(), art: "hash" }; }
    if (size != null && fp.groesse != null) return { gleich: Number(size) === Number(fp.groesse), art: "groesse" };
    return { gleich: null, art: "" };
  },
  lesen(text) {
    let d; try { d = JSON.parse(text); } catch (e) { throw new Error("Die Datei ist kein gültiges Ergebnis der Projektübernahme (kein JSON)."); }
    if (!d || d.format !== this.FORMAT || !Array.isArray(d.dokumente)) throw new Error("Die Datei ist kein Ergebnis der Projektübernahme (Format «" + this.FORMAT + "» erwartet).");
    if (!(d.version >= 1)) throw new Error("Unbekannte Version der Importdatei.");
    if (d.version > this.VERSION) throw new Error("Die Importdatei stammt von einem neueren Werkzeug (Version " + d.version + "). Bitte die Extension aktualisieren.");
    return d;
  }
};
const einfAltLbl = a => a.extern ? "Frühere Fassung (Vorabzug)" : "Version " + VNR(a.rev) + (a.unbekannt ? " (vermutet)" : "");
/* Datei gewählt: lesen, Dokumente den Zeilen des Modellplans zuordnen, Abgabe vorschlagen */
async function einfImpDatei(inp) {
  const f = inp.files && inp.files[0]; inp.value = ""; if (!f) return;
  try {
    const d = PU.lesen(await f.text()), rows = S.rows.filter(r => !r.mit), by = new Map(rows.map(r => [r.datei.toLowerCase(), r])), docs = new Map();
    let ohne = 0, begl = 0;
    for (const x of d.dokumente) { const k = String(x.datei || "").toLowerCase(); if (!k) continue; if (by.has(k)) docs.set(k, x); else if (x.haupt === false) begl++; else ohne++; }
    const abg = PROC.abgaben(S.cfg), low = s => String(s || "").trim().toLowerCase();
    const a = abg.find(x => d.abgabe && low(x.name) === low(d.abgabe)) || abg.find(x => low(x.name) === "vorabzug") || abg[0] || null;
    W.imp = { datei: f.name, d, docs, ohne, begl, abgKey: a ? a.key : "", nVor: [...docs.values()].filter(x => x.vorabzug).length };
  } catch (e) { W.imp = null; einfImpBox(String((e && e.message) || e)); return; }
  einfImpBox();
}
function einfImpBox(fehler) {
  const el = $("eImpBox"); if (!el) return; const m = W.imp, abg = PROC.abgaben(S.cfg);
  el.innerHTML = '<div class="btns" style="margin:0"><button class="sm" id="eImp" type="button">' + (m ? "Andere Datei einlesen …" : "Ergebnis der Projektübernahme einlesen …") + '</button><input type="file" id="eImpF" accept=".json,application/json" hidden>' + (m ? '<button class="sm" id="eImpX" type="button">Entfernen</button>' : '') + '</div>' +
    (fehler ? '<div class="hint abwarn small">' + esc(fehler) + '</div>' : '') +
    (m ? '<div class="small" id="eImpInfo" style="margin-top:6px"><b>' + esc(m.datei) + '</b>' + (m.d.erstellt ? ' · erstellt ' + fmtDate(m.d.erstellt) : '') + (m.d.modellplan && m.d.modellplan.name ? ' · Modellplan «' + esc(m.d.modellplan.name) + '»' : '') + '<br>' +
      m.docs.size + (m.docs.size === 1 ? " Dokument" : " Dokumente") + ' zugeordnet, davon ' + m.nVor + ' im Vorabzug' + (m.ohne ? ' · <span class="abw">' + m.ohne + ' nicht im Modellplan der Extension</span> (' + (m.ohne === 1 ? 'wird' : 'werden') + ' nicht übernommen)' : '') + (m.begl ? ' · ' + m.begl + (m.begl === 1 ? ' Begleitdatei (folgt ihrem Hauptdokument)' : ' Begleitdateien (folgen ihrem Hauptdokument)') : '') + '</div>' +
      (abg.length ? '<div style="margin-top:6px"><label class="small">Der Vorabzug-Ordner entspricht der Abgabe <select id="eImpAbg" aria-label="Abgabe des Vorabzugs" style="width:auto;max-width:260px">' + abg.map(a => '<option value="' + esc(a.key) + '"' + (a.key === m.abgKey ? " selected" : "") + '>' + esc(a.name || "Abgabe") + '</option>').join("") + '</select></label></div>'
        : '<div class="hint abwarn small">Es sind keine Abgaben eingerichtet: Der Vorabzug kann nicht als abgegeben übernommen werden. Die Hinweise aus der Projektübernahme erscheinen trotzdem.</div>') : '');
}
/* Vorschlag aus der Projektübernahme je Dokument (nach dem üblichen Vorschlag; überschreibt ihn nur, wo ein Vorabzug vorliegt) */
async function einfImpAnwenden(say) {
  const m = W.imp, abgAll = PROC.abgaben(S.cfg), abgA = abgAll.find(a => a.key === m.abgKey), tt = iso => { const t = Date.parse(iso); return isFinite(t) ? fmtDate(t).slice(0, 10) : ""; };
  let k = 0;
  for (const x of W.rows) {
    const d = m.docs.get(x.r.datei.toLowerCase()); if (!d || x.done) continue;
    x.pu = { text: d.zustandText || d.zustand || "", zustand: d.zustand || "" };
    if (!x.r.file) { x.pu.hochladen = true; continue; } /* noch nicht in Trimble Connect: erst hochladen, nichts übernehmen */
    const vz = d.vorabzug; if (!vz || !abgA) continue; /* ohne Vorabzug: Vorschlag wie bisher */
    say("Projektübernahme: vergleiche … " + (++k));
    const f = x.r.file, cmp = PU.vergleich(f.hash, f.size, vz), datum = tt(vz.datum), tag = isFinite(Date.parse(vz.datum)) ? tagIso(Date.parse(vz.datum)) : W.stichtag;
    /* Die Abgabe des Vorabzugs muss in der Auswahl stehen, auch wenn der Modellplan für dieses Dokument keinen Termin dafür nennt (Reihenfolge wie in den Einstellungen) */
    if (!x.abgs.some(a => a.key === abgA.key)) x.abgs = abgAll.filter(a => a.key === abgA.key || x.abgs.some(b => b.key === a.key)).map(a => x.abgs.find(b => b.key === a.key) || { key: a.key, name: a.name || "Abgabe" });
    Object.assign(x.pu, { vergleich: cmp.art, tag, abgKey: abgA.key, info: { datei: d.datei, vorabzug: vz, vergleich: cmp.art || "keiner", zustand: d.zustand || "", importdatei: m.datei } });
    const wie = cmp.art === "hash" ? "gleicher Inhalt (Fingerabdruck)" : "gleicher Name und gleiche Grösse – Inhalt nicht verglichen";
    if (cmp.gleich === true) {
      /* Unsere aktuelle Version ist die abgegebene: abgegeben (Bestand) für diese Version */
      x.art = "abg"; x.abgKey = abgA.key; x.alt = null; x.sicher = cmp.art === "hash"; x.pu.lage = "gleich";
      x.v = Object.assign({}, x.v, { fund: "Vorabzug vom " + datum + ": " + wie + " wie unsere Version " + VNR(x.r.rev || 1), hinweis: "", fundDatei: null, abgAbgeleitet: false, lage: "gleich" });
      continue;
    }
    /* Anderer Inhalt: Der Vorabzug war eine frühere Fassung. Passt sie zu einer älteren Version in Trimble Connect, gilt der Bestand für diese; sonst für die Fassung des Vorabzugs selbst
       (Kennung «pu:…», die es in Trimble Connect nicht gibt). Unsere aktuelle Version läuft normal durch die Prüfung – für die nächste Abgabe. */
    const vers = await einfVersOf(f), tr = vers.find(v => !v.keys.some(q => x.r.fassungen.includes(q)) && v.keys.some(q => { const c = PU.vergleich(q, null, vz); return c.art === "hash" && c.gleich; }));
    x.alt = tr ? { art: "abg", abgKey: abgA.key, fassung: tr.keys[0], rev: tr.n, tcVersionId: tr.versionId || null, date: tr.date }
      : { art: "abg", abgKey: abgA.key, fassung: "pu:" + (vz.sha256 || vz.md5 || (vz.groesse + "@" + vz.datum)), rev: null, tcVersionId: null, date: vz.datum || null, extern: true };
    const i = x.abgs.findIndex(a => a.key === abgA.key); x.art = "pruef"; x.abgKey = (x.abgs[i + 1] || x.abgs[i]).key;
    x.sicher = cmp.art === "hash"; x.pu.lage = "frueher"; x.pu.zusatz = "Vorabzug am " + datum + " mit früherer Fassung abgegeben";
    x.v = Object.assign({}, x.v, { fund: "Vorabzug vom " + datum + ": anderer Inhalt als unsere Version " + VNR(x.r.rev || 1) + (cmp.art === "groesse" ? " (andere Grösse; Inhalt nicht verglichen)" : cmp.art ? "" : " (nicht vergleichbar)") + (tr ? " – entspricht unserer Version " + VNR(tr.n) : " – frühere Fassung, nicht in Trimble Connect"), hinweis: "", fundDatei: null, abgAbgeleitet: false, lage: "aelter" });
  }
}
let W = null;
async function einfOpen() {
  if (!S.can.einstellungen) return;
  if (S.dirty) { toast("Bitte zuerst die geänderten Einstellungen speichern oder verwerfen."); return; }
  const e = S.cfg.einfuehrung || {};
  /* Schon einmal übernommen (zweites Öffnen): nichts vorwählen, ausser bei Dokumenten, deren Übernahme im letzten Lauf scheiterte */
  W = { wieder: !!e.am, gesch: new Map((e.gescheitert || []).map(g => [g.key, g])), step: 1, stichtag: e.stichtag || tagIso(Date.now()), ohneFund: e.ohneFund === "pruef" ? "pruef" : "frei", spalte: e.spalte != null && (S.plan.cols || []).includes(e.spalte) ? e.spalte : einfSpalte(), kennung: !!(e.kennungen && S.cfg.tags), rows: [], filt: "alle", fach: "", q: "", bem: "", busy: false, stop: false, res: null };
  const d = document.createElement("dialog"); d.className = "einfdlg"; d.id = "einfDlg";
  d.innerHTML = '<div class="ehead"><h2>Bestand übernehmen</h2><ol class="esteps" id="eSteps"></ol><span class="sp"></span><button class="sm" id="eX">✕ Schliessen</button></div><div class="ebody" id="eBody"></div><div class="efoot" id="eFoot"></div>';
  document.body.appendChild(d); W.d = d;
  const zu = async () => { if (W.busy) { W.stop = true; return; } if (W.step > 1 && W.step < 4 && !W.res && !await confirmDlg("Assistent schliessen?", "<p>Bis jetzt ist nichts gespeichert. Die Auswahl in der Tabelle geht verloren.</p>", "Schliessen")) return; d.close(); d.remove(); W = null; renderSetNav(); };
  d.querySelector("#eX").onclick = zu; d.addEventListener("cancel", ev => { ev.preventDefault(); zu(); });
  d.addEventListener("click", einfClick); d.addEventListener("change", einfChange); d.addEventListener("input", einfInput); d.addEventListener("focusout", einfBlur);
  einfRender(); d.showModal();
}
function einfRender() {
  const names = ["Stichtag", "Vorschlag prüfen", "Zusammenfassung", "Übernehmen"], sub = [W.stichtag ? fmtDate(tagTs(W.stichtag)) : "", W.rows.length ? PLUR(W.rows.length + " Dokumente") + "" : "", "", ""];
  $("eSteps").innerHTML = names.map((n, i) => '<li class="' + (i + 1 === W.step ? "on" : i + 1 < W.step ? "done" : "") + '"><b>' + (i + 1 < W.step ? "✓" : i + 1) + '</b><span>' + n + (sub[i] && i + 1 < W.step ? '<small>' + esc(sub[i]) + '</small>' : '') + '</span></li>').join("");
  [einfStep1, einfStep2, einfStep3, einfStep4][W.step - 1]();
}
function einfStep1() {
  const cols = (S.plan.cols || []).slice().sort((a, b) => a.localeCompare(b, "de"));
  $("eBody").innerHTML = '<div class="eform">' +
    '<p>Wird die Extension erst ab einem Zeitpunkt benutzt, erhält jedes bestehende Dokument einen Anfangsstand. Der Assistent macht dazu einen Vorschlag, den du im nächsten Schritt prüfst und änderst. <b>Gespeichert wird erst im letzten Schritt.</b></p>' +
    '<div class="srow"><div class="l">Stichtag<small>ab wann mit der Extension gearbeitet wird</small></div><div><input type="date" id="eTag" value="' + esc(W.stichtag) + '" aria-label="Stichtag"><div class="h">Dateien, die an diesem Tag oder später hochgeladen wurden, laufen normal durch die Prüfung.</div></div></div>' +
    '<div class="srow"><div class="l">Ältere Dateien ohne Kopie<small>vor dem Stichtag hochgeladen, im Zielordner nicht gefunden</small></div><div>' +
      '<label class="abopt"><input type="radio" name="eOhne" value="frei"' + (W.ohneFund === "frei" ? " checked" : "") + '> <span><b>freigegeben (Bestand)</b> – gilt als intern geprüft und kann über die Extension abgegeben werden</span></label>' +
      '<label class="abopt"><input type="radio" name="eOhne" value="pruef"' + (W.ohneFund === "pruef" ? " checked" : "") + '> <span><b>normal prüfen</b> – läuft ab der ersten Stufe durch die Prüfung</span></label><div class="h">Das ist nur die Vorgabe. Im nächsten Schritt lässt sie sich je Dokument ändern.</div></div></div>' +
    '<div class="srow"><div class="l">Spalte im Modellplan<small>freiwillig</small></div><div><select id="eSpalte" aria-label="Spalte im Modellplan mit dem Stand bei Einführung"><option value="">– keine Spalte –</option>' + cols.map(c => '<option value="' + esc(c) + '"' + (c === W.spalte ? " selected" : "") + '>' + esc(c) + '</option>').join("") + '</select>' +
      '<div class="h">Steht in dieser Spalte der Name einer Abgabe (z. B. «' + esc((PROC.abgaben(S.cfg)[0] || {}).name || "Ausführung") + '»), gilt das Dokument dafür als abgegeben (Bestand). «freigegeben» = freigegeben (Bestand), «prüfen» = normal prüfen, «nicht» oder «-» = aus der Prüfung nehmen. Ist die Zelle leer, sucht der Assistent im Zielordner. Vorgeschlagen wird eine Spalte, deren Titel «Stand bei Einführung» enthält.</div></div></div>' +
    '<div class="srow"><div class="l">Kennungen im Explorer</div><div><div class="chk"><input type="checkbox" id="eKenn"' + (W.kennung ? " checked" : "") + (S.cfg.tags ? "" : " disabled") + '><label for="eKenn">Kennungen für den Bestand setzen («Freigegeben», «abgegeben: …»)</label>' + (PROC.einrichtung ? '<span class="small mut"> – in der Einrichtung vorgemerkt, gesetzt werden sie beim Start</span>' : '') + '</div><div class="h">' + (S.cfg.tags ? "Bei vielen Dateien dauert das einige Minuten; es läuft nach dem Übernehmen im Hintergrund. Ohne Haken bleiben die Dateien des Bestands, wie sie sind." : "Kennungen sind unter «Allgemein» ausgeschaltet.") + '</div></div></div>' +
    '<div class="srow"><div class="l">Projektübernahme<small>freiwillig</small></div><div><div id="eImpBox"></div><div class="h">Ergebnis des Werkzeugs «Projektübernahme» (JSON-Datei vom Computer). Was als Vorabzug abgegeben wurde, wird als «abgegeben (Bestand)» vorgeschlagen – mit dem Datum des Vorabzugs. Hat unsere Datei in Trimble Connect einen anderen Inhalt, gilt der Bestand für die frühere Fassung und unsere Version läuft normal durch die Prüfung.</div></div></div>' +
    '<div class="hint small"><b>Was sonst geschieht:</b> Für den Bestand entstehen keine Aufgaben, es wird nichts kopiert und nichts am Zielordner verändert.' + (W.wieder ? ' <b>Schon einmal übernommen:</b> Im nächsten Schritt ist darum nichts vorgewählt – alles steht auf «normal prüfen», ausser Dokumenten, deren Übernahme beim letzten Mal scheiterte oder abgebrochen wurde. Der Vorschlag steht als Text daneben und lässt sich mit einem Klick setzen.' : '') + (PROC.abgaben(S.cfg).length ? '' : ' Es sind keine Abgaben eingerichtet: «abgegeben (Bestand)» steht darum nicht zur Wahl.') + '</div></div>';
  $("eFoot").innerHTML = '<span class="mut small" id="eMsg"></span><span class="sp"></span><button class="pri" id="eNext1">Weiter: Vorschlag erstellen</button>';
  einfImpBox();
}
/* Vorschlag für alle Dokumente; wo eine Kopie mit anderem Inhalt liegt, werden die Versionen unserer Datei nachgeschlagen (höchstens 4 gleichzeitig) */
async function einfVorschlag(say) {
  const o = { stichtag: tagTs(W.stichtag), ohneFund: W.ohneFund, spalte: W.spalte }, files = TC.lastFiles || S.files, rows = S.rows.filter(r => !r.mit), out = [];
  const eins = (r, vers) => { const v = PROC.bestVorschlag(S.cfg, r, o, files, vers), ab = abgOn() ? PROC.abgInfo(S.cfg, r) : null;
    return { r, v, art: v.art, abgKey: v.abgKey, alt: v.alt ? Object.assign({ art: "abg" }, v.alt) : null, sicher: v.sicher, manuell: false, sel: false, abgs: ab ? ab.list : [], done: PROC.bestList(r).length ? PROC.bestList(r).slice() : null }; };
  for (const r of rows) { const x = eins(r, null); if (x.art === "abg" && !x.abgs.length) { x.art = "frei"; x.sicher = false; } out.push(x); }
  const need = out.filter(x => x.v.brauchtVersionen && !x.done); let k = 0;
  await Promise.all([0, 1, 2, 3].map(async () => { while (need.length) { const x = need.shift(); say("Vergleiche Versionen … " + (++k)); const vers = await einfVersOf(x.r.file); Object.assign(x, eins(x.r, vers)); } }));
  W.rows = out;
  if (W.imp) await einfImpAnwenden(say);
  for (const x of out) { if (x.done || !x.r.file) continue;
    x.vor = { art: x.art, abgKey: x.abgKey, alt: x.alt ? { art: x.alt.art, abgKey: x.alt.abgKey, rev: x.alt.rev, extern: x.alt.extern } : null };
    if (!W.wieder || (x.pu && x.pu.lage)) continue; /* Vorschlag aus der Projektübernahme: auch beim zweiten Öffnen vorgewählt (ausdrücklich eingelesen) */
    const g = W.gesch.get(x.r.key);
    if (g) { x.gescheitert = g.abgebrochen ? "abgebrochen" : "gescheitert"; if (g.art) x.art = g.art; if (g.abgKey) x.abgKey = g.abgKey; if (x.alt) x.alt.art = g.altArt || ""; }
    else { x.art = "pruef"; if (x.alt) x.alt.art = ""; }
  }
}
/* «Inhalt bitte prüfen»: der Inhalt ist nicht sicher erkannt. «Abgabe nach Termin»: die Abgabe ist nur aus dem Termin abgeleitet. Beides entfällt, wenn von Hand gewählt. */
const einfUnsicher = x => !x.done && x.r.file && x.sicher === false && !x.manuell;
const einfAbgAbl = x => !x.done && x.r.file && !x.manuell && !!(x.v && x.v.abgAbgeleitet) && (x.art === "abg" || (x.alt && x.alt.art === "abg"));
/* Was wird mit dem Vorschlag übernommen, obwohl er unsicher ist? (für die Zusammenfassung; «normal prüfen» schreibt nichts) */
const einfUnsicherGewaehlt = x => (einfUnsicher(x) || einfAbgAbl(x)) && ((x.art && x.art !== "pruef") || (x.alt && x.alt.art === "abg"));
function einfVisible() {
  const q = W.q.trim().toLowerCase();
  return W.rows.filter(x => (W.filt !== "pruef" || einfUnsicher(x)) && (W.filt !== "abl" || einfAbgAbl(x)) && (W.filt !== "offen" || (!x.done && x.r.file)) && (!W.fach || x.r.fach === W.fach) && (!q || [x.r.datei, x.r.modell, x.r.bauteil, x.r.fach].join(" ").toLowerCase().includes(q)));
}
const einfVerTxt = (r, n, date) => "Version " + VNR(n || 1) + (date ? " · " + fmtDate(date) : "");
function einfSel(x, i, alt) {
  const o = alt ? x.alt : x, arts = alt ? [["abg", "abgegeben (Bestand)"], ["", "kein Eintrag"]] : EINF_ART.filter(a => a[0] !== "abg" || x.abgs.length);
  /* «aus der Prüfung nehmen»: die Folge steht als Hinweis an der Auswahl */
  const showAbg = (o.art === "abg" || (!alt && o.art === "frei")) && x.abgs.length;
  return '<select data-eart="' + i + '"' + (alt ? ' data-alt="1"' : '') + ' class="e-' + (o.art || "kein") + '" aria-label="Anfangsstand"' + (o.art === "nicht" ? ' title="' + esc(PROC.BEST_NICHT) + '"' : '') + '>' + arts.map(a => '<option value="' + a[0] + '"' + (a[0] === (o.art || "") ? " selected" : "") + (a[0] === "nicht" ? ' title="' + esc(PROC.BEST_NICHT) + '"' : '') + '>' + a[1] + '</option>').join("") + '</select>' +
    (showAbg ? ' <select data-eabg="' + i + '"' + (alt ? ' data-alt="1"' : '') + ' aria-label="Abgabe">' + x.abgs.map(a => '<option value="' + esc(a.key) + '"' + (a.key === o.abgKey ? " selected" : "") + '>' + esc(a.name) + '</option>').join("") + '</select>' : '');
}
function einfRowHtml(x) {
  const r = x.r, i = W.rows.indexOf(x), beg = r.begleit && r.begleit.length ? ' <span class="mut small">+ ' + esc([...new Set(r.begleit.map(f => PLAN.ext(f.name).toUpperCase()))].join(", ")) + '</span>' : '';
  const dok = '<td class="edok" title="' + esc(r.datei) + '">' + wbr(r.datei) + beg + (r.fach ? '<div class="mut small">' + esc(r.fach) + '</div>' : '') + '</td>';
  const puTxt = x.pu ? '<div class="small epu">aus Projektübernahme: ' + esc(x.pu.text) + (x.pu.vergleich === "groesse" ? ' · nur Name und Grösse verglichen' : '') + '</div>' : '';
  if (!r.file) return '<tr class="eleer"><td></td>' + dok + '<td class="mut">nicht geliefert</td><td class="mut">–</td><td class="mut">kein Anfangsstand nötig' + (x.pu ? '<div class="small abw">aus Projektübernahme: ' + esc(x.pu.text) + ' – erst hochladen, dann den Assistenten erneut öffnen</div>' : '') + '</td><td></td></tr>';
  const uns = '<td class="nw">' + esc(einfVerTxt(r, r.rev, r.file.modifiedOn)) + '</td>';
  if (x.done) return '<tr class="edone"><td></td>' + dok + uns + '<td class="mut">–</td><td>' + x.done.map(e => (isCurF(r, e.versionId) ? "" : esc(abVer(r, e.versionId)) + ": ") + esc(PROC.BEST[PROC.bestArt(e)]) + (PROC.bestArt(e) !== "nicht" && e.stage !== "all" ? " · " + esc(abName(e.stage)) : "")).join("<br>") + '<div class="mut small">ändern: im Detailfenster «Übernahme zurücknehmen»</div></td><td><span class="pill p-ok">erledigt</span></td></tr>';
  const vor = (x.alt ? '<div class="evl"><span class="mut small">' + esc(einfAltLbl(x.alt)) + ':</span> ' + einfSel(x, i, true) + '</div><div class="evl"><span class="mut small">Version ' + VNR(r.rev || 1) + ':</span> ' + einfSel(x, i, false) + '</div>' : einfSel(x, i, false)) +
    (x.v.hinweis ? '<div class="mut small">' + esc(x.v.hinweis.trim()) + '</div>' : '') + (x.v.lage === "unbekannt" && x.art === "abg" ? '<div class="mut small">Version unbekannt – gilt für unsere aktuelle Version</div>' : '') +
    (x.art === "nicht" ? '<div class="mut small">' + esc(PROC.BEST_NICHT) + '</div>' : '') + puTxt +
    /* Vorschlag als Text, wenn die Wahl davon abweicht (z. B. beim zweiten Öffnen: nichts vorgewählt) */
    (x.vor && !einfWieVor(x) && einfVorTxt(x) ? '<div class="evorx small"><span class="mut">Vorschlag: ' + esc(einfVorTxt(x)) + '</span> <button type="button" class="lk" data-evor="' + i + '" title="Den Vorschlag für dieses Dokument setzen">übernehmen</button></div>' : '');
  /* Sicherheit: Inhalt und Abgabe getrennt */
  const pills = (x.gescheitert ? '<span class="pill ' + (x.gescheitert === "abgebrochen" ? 'p-wait" title="Das letzte Übernehmen wurde abgebrochen, bevor dieses Dokument an der Reihe war; die damalige Wahl ist wieder eingesetzt">letztes Mal abgebrochen' : 'p-bad" title="Die Übernahme dieses Dokuments scheiterte beim letzten Mal; die damalige Wahl ist wieder eingesetzt">letztes Mal gescheitert') + '</span> ' : '') +
    (x.manuell ? '<span class="pill p-n" title="Von Hand geändert">von Hand</span>' : (x.sicher === true ? '<span class="pill p-ok" title="Der Inhalt ist sicher erkannt">Inhalt sicher</span>' : x.sicher === false ? '<span class="pill p-wait" title="Der Inhalt ist nicht sicher erkannt">Inhalt bitte prüfen</span>' : '') +
      (einfAbgAbl(x) ? ' <span class="pill p-wait" title="Mehrere Abgaben teilen sich den Zielordner: Die Abgabe ist nur aus dem Termin abgeleitet">Abgabe nach Termin – bitte prüfen</span>' : ''));
  return '<tr' + (x.sel ? ' class="sel"' : '') + '><td><input type="checkbox" data-esel="' + i + '"' + (x.sel ? " checked" : "") + ' aria-label="' + esc(r.datei) + ' auswählen"></td>' + dok + uns + '<td>' + esc(x.v.fund) + '</td><td class="evor">' + vor + '</td><td class="esich">' + pills + '</td></tr>';
}
function einfFootTxt() { const l = W.rows, mit = l.filter(x => !x.done && x.r.file).length, nA = l.filter(einfAbgAbl).length; return mit + " mit Vorschlag · " + l.filter(einfUnsicher).length + " Inhalt bitte prüfen · " + (nA ? nA + " Abgabe nach Termin · " : "") + l.filter(x => !x.r.file).length + " ohne Datei" + (l.some(x => x.done) ? " · " + l.filter(x => x.done).length + " schon übernommen" : ""); }
function einfStep2() {
  const fach = [...new Set(W.rows.map(x => x.r.fach).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de")), nU = W.rows.filter(einfUnsicher).length, nSel = W.rows.filter(x => x.sel).length, alle = [...new Map(W.rows.flatMap(x => x.abgs).map(a => [a.key, a])).values()];
  const vis = einfVisible(), wahlbar = vis.filter(x => !x.done && x.r.file), sc = (W.d.querySelector(".etbl") || {}).scrollTop || 0;
  $("eBody").innerHTML = '<div class="ebar"><label>Filter <select id="eFilt"><option value="alle"' + (W.filt === "alle" ? " selected" : "") + '>alle (' + W.rows.length + ')</option><option value="pruef"' + (W.filt === "pruef" ? " selected" : "") + '>nur «Inhalt bitte prüfen» (' + nU + ')</option><option value="abl"' + (W.filt === "abl" ? " selected" : "") + '>nur «Abgabe nach Termin» (' + W.rows.filter(einfAbgAbl).length + ')</option><option value="offen"' + (W.filt === "offen" ? " selected" : "") + '>nur mit Vorschlag</option></select></label>' +
    '<select id="eFach" aria-label="Fachbereich"><option value="">Fachbereich: alle</option>' + fach.map(f => '<option' + (f === W.fach ? " selected" : "") + '>' + esc(f) + '</option>').join("") + '</select><input type="search" id="eQ" placeholder="Suche (Dateiname …)" aria-label="Suche" value="' + esc(W.q) + '"><span class="sp"></span>' +
    '<span class="esam' + (nSel ? "" : " aus") + '" id="eSam"><b>Auswahl (<span id="eSelN">' + nSel + '</span>):</b> <select id="eSetArt" aria-label="Anfangsstand für die Auswahl setzen"' + (nSel ? "" : " disabled") + '><option value="">Anfangsstand setzen …</option><option value="vor">Vorschlag übernehmen</option>' + EINF_ART.filter(a => a[0] !== "abg" || alle.length).map(a => '<option value="' + a[0] + '">' + a[1] + '</option>').join("") + '</select>' +
    (alle.length ? ' <select id="eSetAbg" aria-label="Abgabe für die Auswahl setzen"' + (nSel ? "" : " disabled") + '><option value="">Abgabe setzen …</option>' + alle.map(a => '<option value="' + esc(a.key) + '">' + esc(a.name) + '</option>').join("") + '</select>' : '') + '</span></div>' +
    '<div class="tblwrap etbl"><table><thead><tr><th><input type="checkbox" id="eAll"' + (wahlbar.length && wahlbar.every(x => x.sel) ? " checked" : "") + (wahlbar.length ? "" : " disabled") + ' aria-label="Alle angezeigten auswählen" title="Alle angezeigten Dokumente auswählen"></th><th>Dokument</th><th>Unsere Datei</th><th>Im Zielordner gefunden</th><th>Vorschlag</th><th>Sicherheit</th></tr></thead><tbody>' +
    (vis.map(einfRowHtml).join("") || '<tr><td colspan="6" class="mut">Keine Einträge für diese Auswahl.</td></tr>') + '</tbody></table></div>' +
    '<p class="small mut" style="margin:6px 0 0"><b>aus der Prüfung nehmen:</b> ' + esc(PROC.BEST_NICHT) + (W.wieder ? ' · <b>Zweites Öffnen:</b> Nichts ist vorgewählt (alles «normal prüfen»), ausser «letztes Mal gescheitert» bzw. «abgebrochen». Den Vorschlag setzt «übernehmen» in der Zeile oder «Vorschlag übernehmen» für die Auswahl.' : '') + '</p>';
  if (sc) W.d.querySelector(".etbl").scrollTop = sc;
  $("eFoot").innerHTML = '<span class="mut small" id="eCnt">' + esc(einfFootTxt()) + '</span><span class="sp"></span><button class="sm" id="eXls" title="Die Liste mit dem Vorschlag als Excel-Datei herunterladen">Als Excel herunterladen</button><button id="eBack">Zurück</button><button class="pri" id="eNext2">Weiter zur Zusammenfassung</button>';
}
/* Was würde geschrieben? Je Dokument höchstens zwei Einträge (ältere Version abgegeben, aktuelle Version) */
function einfPlan() {
  const out = [];
  for (const x of W.rows) { if (x.done || !x.r.file) continue; const l = [];
    /* Aus der Projektübernahme (Vorabzug): Stichtag = Datum des Vorabzugs, Angaben zum Vorabzug im Eintrag – nur solange die Abgabe der des Vorabzugs entspricht */
    const pu = (k, lage) => x.pu && x.pu.lage === lage && k === x.pu.abgKey ? Object.assign({ stichtag: x.pu.tag, pu: x.pu.info }, x.pu.zusatz ? { zusatz: x.pu.zusatz } : {}) : {};
    if (x.alt && x.alt.art === "abg") l.push(Object.assign({ art: "abg", abgKey: x.alt.abgKey, fassung: x.alt.fassung, tcVersionId: x.alt.tcVersionId, revision: x.alt.rev }, pu(x.alt.abgKey, "frueher")));
    if (x.art && x.art !== "pruef") { let k = x.art === "nicht" ? "" : x.abgKey; /* freigegeben nach einer als Bestand abgegebenen älteren Version: gilt für die folgende Abgabe */
      if (x.art === "frei" && x.alt && x.alt.art === "abg" && k === x.alt.abgKey) k = (x.abgs[x.abgs.findIndex(a => a.key === k) + 1] || { key: k }).key;
      l.push(Object.assign({ art: x.art, abgKey: k }, x.art === "abg" ? pu(k, "gleich") : {})); }
    if (l.length) out.push({ x, l }); }
  return out;
}
function einfStep3() {
  const plan = einfPlan(), cnt = a => W.rows.filter(x => !x.done && x.r.file && x.art === a).length, uns = W.rows.filter(einfUnsicherGewaehlt);
  const jeAbg = new Map(); for (const p of plan) for (const e of p.l) if (e.art === "abg") jeAbg.set(e.abgKey, (jeAbg.get(e.abgKey) || 0) + 1);
  const nAlt = plan.filter(p => p.l.some(e => e.fassung)).length, ok = W.bem.trim().length >= 10;
  $("eBody").innerHTML = '<div class="eform"><p>Stichtag <b>' + fmtDate(tagTs(W.stichtag)) + '</b>. Bis hier ist nichts gespeichert.</p>' +
    '<div class="esum">' + EINF_ART.map(a => '<div class="ek e-' + a[0] + '"><b>' + cnt(a[0]) + '</b><span>' + a[1] + '</span></div>').join("") + '</div>' +
    (W.imp ? einfImpSum() : '') +
    (cnt("nicht") ? '<p class="small" style="margin:6px 0 0"><b>' + cnt("nicht") + ' aus der Prüfung nehmen:</b> ' + esc(PROC.BEST_NICHT) + '</p>' : '') +
    (jeAbg.size ? '<p style="margin:10px 0 4px"><b>Abgegeben (Bestand) je Abgabe</b></p><table class="plain esabg">' + [...jeAbg].map(([k, n]) => '<tr><td>' + abChip({ key: k, name: abName(k) }) + '</td><td><b>' + n + '</b> ' + (n === 1 ? "Dokument" : "Dokumente") + '</td></tr>').join("") + '</table>' + (nAlt ? '<p class="small mut">Bei ' + nAlt + (nAlt === 1 ? " Dokument gilt" : " Dokumenten gilt") + ' eine ältere Version als abgegeben; die aktuelle Version erhält ihren eigenen Anfangsstand.</p>' : '') : '') +
    '<p style="margin:12px 0 4px"><b>Unsichere Fälle' + (uns.length ? ' (' + uns.length + ')' : '') + '</b></p>' + (uns.length ? '<div class="hint abwarn small" style="margin:0">Bei diesen Dokumenten ist der Inhalt nicht sicher erkannt oder die Abgabe nur aus dem Termin abgeleitet, und sie wurden nicht von Hand bestätigt. Sie werden mit dem Vorschlag übernommen.<ul style="margin:4px 0;max-height:18vh;overflow:auto">' + uns.map(x => '<li>' + esc(x.r.datei) + ' – ' + esc(PROC.BEST[x.art] || "") + (x.art === "abg" || (x.art === "frei" && x.abgKey) ? " · " + esc(abName(x.abgKey)) : "") + '</li>').join("") + '</ul></div>' : '<p class="small mut" style="margin:0">Keine – alle Vorschläge sind sicher oder von Hand bestätigt.</p>') +
    '<p style="margin:12px 0 4px"><label for="eBem"><b>Bemerkung</b> <span class="mut small">Pflicht, mindestens 10 Zeichen – z. B. «Stand gemäss Planliste vom ' + fmtDate(tagTs(W.stichtag) - DAY) + '». Steht im Verlauf des Dokuments (nicht in der Abgabeliste).</span></label></p><textarea id="eBem" rows="3" style="width:100%;font:inherit">' + esc(W.bem) + '</textarea>' +
    '<p class="small mut">Geschrieben wird je Dokument ein Eintrag ins Protokoll, mit deinem Namen und dieser Bemerkung. Keine Aufgaben, keine Kopien' + (W.kennung && S.cfg.tags ? '; die Kennungen folgen im Hintergrund' : '') + '. «normal prüfen» erhält keinen Eintrag. Jede Übernahme lässt sich im Detailfenster zurücknehmen.</p></div>';
  $("eFoot").innerHTML = '<span class="mut small" id="eMsg">' + (plan.length ? "" : "Es gibt nichts zu übernehmen: Alle Dokumente stehen auf «normal prüfen».") + '</span><span class="sp"></span><button id="eBack">Zurück</button><button class="pri" id="eRun"' + (ok && plan.length ? "" : " disabled") + '>' + esc(einfKnopf(plan)) + '</button>';
}
/* Zusammenfassung zur Projektübernahme */
function einfImpSum() {
  const l = W.rows.filter(x => x.pu), g = l.filter(x => x.pu.lage === "gleich" && x.art === "abg").length, fr = l.filter(x => x.pu.lage === "frueher" && x.alt && x.alt.art === "abg").length, hoch = l.filter(x => x.pu.hochladen), gr = l.filter(x => x.pu.lage && x.pu.vergleich !== "hash").length;
  return '<p style="margin:10px 0 4px"><b>Aus der Projektübernahme</b> <span class="mut small">(' + esc(W.imp.datei) + ' · Vorabzug = «' + esc(abName(W.imp.abgKey)) + '»)</span></p><ul class="small" style="margin:0 0 4px;padding-left:18px">' +
    '<li>' + g + ' Dokumente: unsere aktuelle Version ist die als Vorabzug abgegebene</li><li>' + fr + ' Dokumente: Vorabzug mit früherer Fassung abgegeben – die aktuelle Version läuft normal durch die Prüfung</li>' +
    (gr ? '<li class="abw">' + gr + ' Dokumente nur über Name und Grösse verglichen (Trimble Connect liefert keinen vergleichbaren Fingerabdruck)</li>' : '') +
    (hoch.length ? '<li class="abw">' + hoch.length + ' Dokumente noch nicht in Trimble Connect – erst hochladen: ' + esc(hoch.slice(0, 6).map(x => x.r.datei).join(", ")) + (hoch.length > 6 ? " …" : "") + '</li>' : '') + '</ul>';
}
/* Knopf «Übernehmen: 5 als Bestand, 25 aus der Prüfung nehmen» */
function einfKnopf(plan) {
  const nB = plan.filter(p => p.l.some(e => e.art !== "nicht")).length, nN = plan.length - nB;
  return plan.length ? "Übernehmen: " + [nB ? nB + " als Bestand" : "", nN ? nN + " aus der Prüfung nehmen" : ""].filter(Boolean).join(", ") : "Übernehmen";
}
function einfStep4() {
  const r = W.res;
  $("eBody").innerHTML = '<div class="eform"><p id="eProgT">' + (r ? "" : "Wird übernommen …") + '</p><div class="eprog" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i id="eProgB" style="width:' + (r ? pct(r.ok + r.skip + r.errs.length, r.n) : 0) + '%"></i></div><div id="eRes">' + (r ? einfResHtml(r) : '<p class="small mut">Die Einträge werden in kleinen Gruppen geschrieben. Bitte das Fenster offen lassen.</p>') + '</div></div>';
  $("eFoot").innerHTML = '<span class="sp"></span>' + (r ? '<button class="pri" id="eDone">Schliessen</button>' : '<button id="eStop">Abbrechen</button>');
}
function einfResHtml(r) {
  const rest = r.n - r.ok - r.skip - r.errs.length;
  return '<p><b>' + r.ok + (r.ok === 1 ? " Dokument" : " Dokumente") + ' als Bestand übernommen.</b>' + (r.skip ? ' ' + r.skip + ' waren schon übernommen und wurden übersprungen.' : '') + (rest > 0 ? ' <span class="abw">Abgebrochen: ' + rest + ' noch nicht übernommen.</span> Öffne den Assistenten erneut – schon übernommene Dokumente erscheinen als erledigt, der Rest wird fortgesetzt.' : '') + '</p>' +
    (r.errs.length ? '<div class="hint abwarn small"><b>' + r.errs.length + ' nicht gelungen</b> – bitte den Assistenten erneut öffnen und wiederholen.<ul style="margin:4px 0;max-height:20vh;overflow:auto">' + r.errs.map(e => '<li>' + esc(e) + '</li>').join("") + '</ul></div>' : '') +
    '<p class="small mut">Es wurden keine Aufgaben erstellt und nichts kopiert.' + (r.kenn ? ' Die Kennungen werden im Hintergrund gesetzt.' : '') + (r.cfgErr ? ' <span class="abw">Der Stichtag konnte nicht in den Einstellungen gespeichert werden: ' + esc(r.cfgErr) + '</span>' : '') + ' Die Übersicht zeigt den neuen Stand; Bestand ist grau gekennzeichnet.</p>';
}
async function einfRun() {
  const plan = einfPlan(), res = { n: plan.length, ok: 0, skip: 0, errs: [], kenn: !!(W.kennung && S.cfg.tags), cfgErr: "" }, lauf = PROC.stamp(), bem = W.bem.trim(), stichtag = W.stichtag;
  W.step = 4; W.busy = true; W.stop = false; W.res = null; einfRender();
  const say = () => { const k = res.ok + res.skip + res.errs.length; const t = $("eProgT"), b = $("eProgB"); if (t) t.textContent = "Wird übernommen … " + k + " von " + res.n; if (b) b.style.width = pct(k, res.n) + "%"; };
  /* Stichtag und Vorgaben in den Einstellungen festhalten (die Einstellung zu Aufgaben der ersten Stufe bleibt unberührt) */
  const ein = () => ({ stichtag, ohneFund: W.ohneFund, spalte: W.spalte || "", kennungen: res.kenn, bemerkung: bem, am: new Date().toISOString(), von: (TC.user || {}).email || "", gescheitert: res.fails || [] });
  try { S.cfg.einfuehrung = ein(); await saveCfg(); } catch (e) { res.cfgErr = String((e && e.message) || e).slice(0, 200); }
  /* Stand anderer mitlesen: schon übernommene Dokumente überspringen (zweiter Lauf nach einem Abbruch, gleichzeitiges Arbeiten) */
  try { await PROC.load(); } catch (e) { console.warn(e); }
  const queue = plan.slice();
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length && !W.stop) { const p = queue.shift(), r = p.x.r;
    if (PROC.bestList(r).length) { res.skip++; say(); continue; }
    try { for (const e of p.l) await PROC.bestWrite(S.cfg, r, Object.assign({ stichtag, bemerkung: bem, kennung: res.kenn, lauf, sicherheit: p.x.manuell ? "von Hand" : p.x.sicher === true ? "sicher" : "bitte prüfen", fund: p.x.v.fundDatei }, e, e.zusatz ? { bemerkung: bem + " · " + e.zusatz } : {})); res.ok++; p.x.done = PROC.bestList(r).slice(); }
    catch (e) { res.errs.push(r.datei + ": " + String((e && e.message) || e).slice(0, 200)); (res.fails = res.fails || []).push({ key: r.key, datei: r.datei, art: p.x.art, abgKey: p.x.abgKey || "", altArt: p.x.alt ? p.x.alt.art || "" : "" }); }
    say(); } }));
  /* Abgebrochen: Was noch nicht an der Reihe war, gilt beim nächsten Öffnen wie gescheitert (behält seine Wahl, damit der Rest fortgesetzt werden kann) */
  for (const p of queue) if (!PROC.bestList(p.x.r).length) (res.fails = res.fails || []).push({ key: p.x.r.key, datei: p.x.r.datei, art: p.x.art, abgKey: p.x.abgKey || "", altArt: p.x.alt ? p.x.alt.art || "" : "", abgebrochen: true });
  /* Gescheiterte merken: Beim nächsten Öffnen behalten nur sie ihre damalige Wahl */
  if (!res.cfgErr && (res.fails || (S.cfg.einfuehrung.gescheitert || []).length)) { try { S.cfg.einfuehrung = Object.assign(ein(), { am: S.cfg.einfuehrung.am }); await saveCfg(); } catch (e) { console.warn("Gescheiterte Übernahmen merken", e); } }
  W.busy = false; W.res = res;
  abRefresh(); renderLists(); renderSetNav();
  const gesch = (res.fails || []).filter(x => !x.abgebrochen).map(x => "«" + x.datei + "»");
  if (res.ok || gesch.length) meldung((res.ok ? "Bestand übernommen: " + res.ok + (res.ok === 1 ? " Dokument" : " Dokumente") + (res.skip ? ", " + res.skip + " schon übernommen" : "") : "Bestand nicht übernommen") +
    (gesch.length ? ". Nicht gelungen: " + gesch.length + " (" + gesch.slice(0, 8).join(", ") + (gesch.length > 8 ? " …" : "") + ") – bitte den Assistenten erneut öffnen und wiederholen" : "") + ". Es wurden keine Aufgaben erstellt und nichts kopiert.", gesch.length ? (res.ok ? "warn" : "err") : "");
  if (res.kenn && res.ok) PROC.bg("Kennungen für den Bestand", async () => { const t = await PROC.syncTags(S.cfg, S.rows); if (t) throw new Error(t.trim()); });
  if (W) einfRender();
}
function einfXls() {
  const aoa = [["Dokument", "Fachbereich", "Unsere Version", "Hochgeladen am", "Im Zielordner gefunden", "Ältere Version", "Anfangsstand ältere Version", "Abgabe ältere Version", "Anfangsstand", "Abgabe", "Sicherheit", "Hinweis", "Projektübernahme"]];
  for (const x of W.rows) { const r = x.r, an = a => (EINF_ART.find(y => y[0] === a) || ["", ""])[1];
    const puX = x.pu ? x.pu.text + (x.pu.hochladen ? " – erst hochladen" : "") + (x.pu.vergleich === "groesse" ? " (nur Name und Grösse verglichen)" : "") : "";
    if (!r.file) aoa.push([r.datei, r.fach, "nicht geliefert", "", "", "", "", "", "kein Anfangsstand nötig", "", "", "", puX]);
    else if (x.done) aoa.push([r.datei, r.fach, "Version " + VNR(r.rev || 1), fmtDate(r.file.modifiedOn), "", "", "", "", x.done.map(e => PROC.BEST[PROC.bestArt(e)]).join(" / "), x.done.map(e => e.stage !== "all" ? abName(e.stage) : "").filter(Boolean).join(" / "), "schon übernommen", "", puX]);
    else aoa.push([r.datei, r.fach, "Version " + VNR(r.rev || 1), fmtDate(r.file.modifiedOn), x.v.fund, x.alt ? einfAltLbl(x.alt) : "", x.alt ? (x.alt.art === "abg" ? an("abg") : "kein Eintrag") : "", x.alt && x.alt.art === "abg" ? abName(x.alt.abgKey) : "", an(x.art), x.art === "abg" || (x.art === "frei" && x.abgKey) ? abName(x.abgKey) : "", x.manuell ? "von Hand" : x.sicher === true ? "sicher" : x.sicher === false ? "bitte prüfen" : "", (x.v.hinweis || "").trim(), puX]); }
  const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new(); ws["!cols"] = [48, 16, 14, 14, 44, 14, 22, 18, 22, 18, 14, 50, 40].map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, "Bestand"); XLSX.writeFile(wb, "Bestand-Vorschlag " + W.stichtag + ".xlsx");
}
async function einfClick(e) {
  const t = e.target.closest("button"); if (!t || !W) return;
  try {
    if (t.id === "eNext1") { const ts = tagTs($("eTag").value); if (!isFinite(ts)) { PFLICHT($("eMsg"), "Bitte einen Stichtag wählen.", $("eTag")); return; } PFLICHT($("eMsg"));
      W.stichtag = $("eTag").value; W.ohneFund = (W.d.querySelector("input[name=eOhne]:checked") || {}).value || "frei"; W.spalte = $("eSpalte").value; W.kennung = $("eKenn").checked;
      t.disabled = true; $("eMsg").textContent = "Vorschlag wird erstellt …"; await einfVorschlag(x => { const m = $("eMsg"); if (m) m.textContent = x; }); W.step = 2; einfRender(); return; }
    if (t.id === "eBack") { if (W.step === 2 && W.rows.some(x => x.manuell) && !await confirmDlg("Zurück zum Stichtag?", "<p>Der Vorschlag wird danach neu erstellt. Was du in der Tabelle von Hand geändert hast, geht verloren.</p>", "Zurück")) return; W.step--; einfRender(); return; }
    if (t.id === "eNext2") { W.step = 3; einfRender(); return; }
    if (t.id === "eImp") { $("eImpF").click(); return; }
    if (t.id === "eImpX") { W.imp = null; einfImpBox(); return; }
    if (t.id === "eXls") return einfXls();
    if (t.id === "eRun") { if (W.bem.trim().length < 10) return; t.disabled = true; return await einfRun(); }
    if (t.id === "eStop") { W.stop = true; t.disabled = true; t.textContent = "Wird abgebrochen …"; return; }
    if (t.id === "eDone") { W.d.close(); W.d.remove(); W = null; renderSetNav(); return; }
    if (t.dataset.evor && W.step === 2) { einfVorSetzen(W.rows[+t.dataset.evor]); return einfStep2(); }
  } catch (err) { console.error(err); const m = $("eMsg"); if (m) m.textContent = "Fehler: " + ((err && err.message) || err); else toast("Fehler: " + ((err && err.message) || err)); }
}
function einfChange(e) {
  const t = e.target; if (W && W.step === 1) { if (t.id === "eImpF") return einfImpDatei(t); if (t.id === "eImpAbg" && W.imp) W.imp.abgKey = t.value; return; }
  if (!W || W.step !== 2) return;
  const upd = () => { $("eCnt").textContent = einfFootTxt(); };
  if (t.id === "eFilt") { W.filt = t.value; return einfStep2(); }
  if (t.id === "eFach") { W.fach = t.value; return einfStep2(); }
  if (t.id === "eAll") { for (const x of einfVisible()) if (!x.done && x.r.file) x.sel = t.checked; return einfStep2(); }
  if (t.dataset.esel) { W.rows[+t.dataset.esel].sel = t.checked; return einfStep2(); }
  if (t.dataset.eart) { const x = W.rows[+t.dataset.eart], o = t.dataset.alt ? x.alt : x; o.art = t.value; if (!o.abgKey && x.abgs.length) o.abgKey = x.abgs[0].key; x.manuell = true; return einfStep2(); }
  if (t.dataset.eabg) { const x = W.rows[+t.dataset.eabg]; (t.dataset.alt ? x.alt : x).abgKey = t.value; x.manuell = true; einfStep2(); return upd(); }
  /* Sammeländerung für die angekreuzten Dokumente */
  if (t.id === "eSetArt" && t.value === "vor") { for (const x of W.rows.filter(y => y.sel && y.vor)) einfVorSetzen(x); return einfStep2(); }
  if (t.id === "eSetArt" && t.value) { for (const x of W.rows.filter(y => y.sel)) { if (t.value === "abg" && !x.abgs.length) continue; x.art = t.value; if (!x.abgKey && x.abgs.length) x.abgKey = x.abgs[0].key; x.manuell = true; } return einfStep2(); }
  if (t.id === "eSetAbg" && t.value) { for (const x of W.rows.filter(y => y.sel)) { if (!x.abgs.some(a => a.key === t.value)) continue; if (x.alt && x.alt.art === "abg") x.alt.abgKey = t.value; else x.abgKey = t.value; x.manuell = true; } return einfStep2(); }
}
let einfDeb = null;
function einfInput(e) {
  if (!W) return;
  if (e.target.id === "eQ") { W.q = e.target.value; clearTimeout(einfDeb); einfDeb = setTimeout(() => { if (W && W.step === 2) { einfStep2(); const q = $("eQ"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 200); }
  if (e.target.id === "eBem") { W.bem = e.target.value; const b = $("eRun"); if (b) b.disabled = !(W.bem.trim().length >= 10 && einfPlan().length); if (W.bem.trim().length >= 10 && $("eMsg") && $("eMsg").classList.contains("pfl-err")) PFLICHT($("eMsg")); }
}
/* Pflichtfeld «Bemerkung» im Assistenten: rot, sobald das Feld verlassen wird und noch nicht reicht (der Knopf bleibt bis dahin gesperrt) */
function einfBlur(e) { if (W && e.target.id === "eBem" && $("eMsg") && einfPlan().length && W.bem.trim().length < 10) { const m = $("eMsg"); m.textContent = "Bitte eine Bemerkung mit mindestens 10 Zeichen schreiben."; m.classList.add("pfl-err"); e.target.classList.add("pfl-bad"); e.target.addEventListener("input", function weg() { if (e.target.value.trim().length >= 10) { e.target.classList.remove("pfl-bad"); e.target.removeEventListener("input", weg); } }); } }
$("bEinf").onclick = () => einfOpen().catch(fail);
/* Einzelnes Dokument im Detailfenster als Bestand übernehmen: Anfangsstand, Abgabe, Bemerkung */
function bestDlg(row) {
  return new Promise(res => {
    const ab = abgOn() ? PROC.abgInfo(S.cfg, row) : null, abgs = ab ? ab.list.filter(a => !a.done) : [], arts = EINF_ART.filter(a => a[0] !== "pruef" && (a[0] !== "abg" || abgs.length)), e = S.cfg.einfuehrung || {};
    const d = document.createElement("dialog"); d.id = "bestDlg";
    d.innerHTML = '<h2 style="margin-top:0">Als Bestand übernehmen</h2><p class="mut small">' + esc(row.datei) + ' · ' + esc(revTxt(row.rev)) + ' vom ' + fmtDate(row.file.modifiedOn) + '</p>' +
      arts.map((a, i) => '<label class="abopt"><input type="radio" name="bArt" value="' + a[0] + '"' + (i ? "" : " checked") + '> <span><b>' + a[1] + '</b> – ' + (a[0] === "abg" ? "liegt schon beim Empfänger; frühere Abgaben gelten als erledigt" : a[0] === "frei" ? "intern geprüft, noch nicht abgegeben; kann über die Extension abgegeben werden" : PROC.BEST_NICHT) + '</span></label>').join("") +
      (abgs.length ? '<p style="margin:8px 0 4px" id="bAbgP"><label>Abgabe <select id="bAbg">' + abgs.map(a => '<option value="' + esc(a.key) + '"' + (ab.cur && ab.cur.key === a.key ? " selected" : "") + '>' + esc(a.name) + '</option>').join("") + '</select></label></p>' : '') +
      '<p style="margin:8px 0 4px"><label>Stichtag <input type="date" id="bTag" value="' + esc(e.stichtag || tagIso(Date.now())) + '"></label> <span class="mut small">«vor diesem Tag» steht danach in der Übersicht</span></p>' +
      '<p style="margin:8px 0 4px"><label for="bBem"><b>Bemerkung</b> <span class="mut small">Pflicht, mindestens 10 Zeichen. Steht im Verlauf des Dokuments (nicht in der Abgabeliste).</span></label></p><textarea id="bBem" rows="3" style="width:100%;font:inherit"></textarea>' +
      '<p class="small mut">Es entstehen keine Aufgaben und es wird nichts kopiert. Der Eintrag steht mit deinem Namen im Verlauf und lässt sich zurücknehmen.</p>' +
      '<div class="btns"><button class="pri" id="bOk" disabled>Übernehmen</button><button id="bNo">Abbrechen</button><span class="mut small" id="bMsg"></span></div>';
    document.body.appendChild(d);
    const fin = v => { d.close(); d.remove(); res(v); }, art = () => (d.querySelector("input[name=bArt]:checked") || {}).value;
    const upd = () => { d.querySelector("#bOk").disabled = d.querySelector("#bBem").value.trim().length < 10 || !isFinite(tagTs(d.querySelector("#bTag").value)); const p = d.querySelector("#bAbgP"); if (p) p.hidden = art() === "nicht"; };
    d.addEventListener("input", upd); d.addEventListener("change", upd);
    /* Pflichtfeld sichtbar machen, sobald das Feld verlassen wird und noch nicht reicht (der Knopf bleibt bis dahin gesperrt) */
    const bPf = () => { const b = d.querySelector("#bBem"), t = d.querySelector("#bTag"), m = d.querySelector("#bMsg"); if (!isFinite(tagTs(t.value))) PFLICHT(m, "Bitte einen Stichtag wählen.", t); else if (b.value.trim().length < 10) PFLICHT(m, "Bitte eine Bemerkung mit mindestens 10 Zeichen schreiben.", b); else PFLICHT(m); };
    d.querySelector("#bBem").addEventListener("blur", bPf); d.querySelector("#bTag").addEventListener("change", bPf); d.querySelector("#bBem").addEventListener("input", () => { if (d.querySelector("#bBem").value.trim().length >= 10) PFLICHT(d.querySelector("#bMsg")); });
    d.querySelector("#bOk").onclick = () => fin({ art: art(), abgKey: abgs.length ? d.querySelector("#bAbg").value : "", stichtag: d.querySelector("#bTag").value, bemerkung: d.querySelector("#bBem").value.trim(), kennung: !!S.cfg.tags, sicherheit: "von Hand" });
    d.querySelector("#bNo").onclick = () => fin(null); d.addEventListener("cancel", ev => { ev.preventDefault(); fin(null); });
    d.showModal(); upd();
  });
}
$("bRefresh").onclick = refresh;
$("bPop").onclick = () => { if (!TC.openPopout("project", "app.html")) fail(new Error("Das Fenster wurde blockiert (Popup-Blocker).")); };
$("lTest").href = "test.html?v=" + Date.now();
setInterval(() => { if (!S.noAccess && $("tab-set") && !$("tab-set").hidden && S.cfgSaved !== undefined) updDirty(); }, 1000);
/* Hinweise › Nicht im Modellplan: «ignorieren» / «wieder zeigen» je Datei; Vermutung «Meinst du …?» führt dorthin */
$("tExtra").addEventListener("click", e => { const t = e.target.closest("button"); if (!t) return; if (t.id === "ignTog") { S.ignZeigen = !S.ignZeigen; return renderLists(); } if (!t.dataset.ign) return; t.disabled = true; ignSetzen(t.dataset.ign); });
$("tPlan").addEventListener("click", e => { const t = e.target.closest("button[data-aehn]"); if (!t) return; e.stopPropagation(); hinTab("extra"); showTab("extra"); });
/* ==== BCF-Themen in der Übersicht (Spalte «BCF»), Rückmeldungen der Empfänger (Spalten «Rückmeldung …»), Abschnitt im Detailfenster – Daten aus shared/bcfstand.js ==== */
const bcfCtx = () => ({ rows: S.rows, revList: S.revList, cfg: S.cfg, onStep: bcfStep });
const bcfBereit = () => typeof BCFSTAND !== "undefined" && BCFSTAND.stand === "ok";
const bcfLaedt = () => typeof BCFSTAND !== "undefined" && (BCFSTAND.stand === "leer" || BCFSTAND.stand === "laedt");
/* Name zu einer E-Mail (Projektmitglied), sonst die E-Mail */
function bcfWer(mail) { const m = String(mail || "").toLowerCase(); if (!m) return ""; const x = S.members.find(y => String(y.email || "").toLowerCase() === m); return x ? nameOf(x.id) : mail; }
const bcfEmpName = k => { const e = BCFSTAND.empf(S.cfg).find(x => x.key === k); return e ? e.name || BCFSTAND.kurz(e) : "Empfänger"; };
/* Internes Team (Einstellungen): Namen der Gruppen und Personen; Titel der Spalte «BCF <erste Gruppe> [+n]» */
const bcfInternNamen = () => { const b = BCFSTAND.intern(S.cfg); return b.gruppen.map(g => (PROC.groups.find(x => x.id === g) || {}).name || "Gruppe ?").concat(b.personen.map(p => nameOf(p) || p)); };
function bcfInternKurz() { const b = BCFSTAND.intern(S.cfg); if (!b.gruppen.length) return b.personen.length ? "intern" : ""; return bcfInternNamen()[0] + (b.gruppen.length > 1 ? " +" + (b.gruppen.length - 1) : ""); }
const bcfInternTitel = () => BCFSTAND.internAktiv(S.cfg) ? "BCF " + bcfInternKurz() : "BCF";
/* Herkunft eines Themas: intern (Team) | Empfänger «UN» | andere – dazu, falls von der Extension erstellt, wo (Prüfung, Kollision, Planfenster) */
function bcfKlName(kl, z) {
  if (kl === "emp") { const e = z && z.emp ? BCFSTAND.empf(S.cfg).find(x => x.key === z.emp) : null; return e ? "Empfänger «" + BCFSTAND.kurz(e) + "»" : "Empfänger"; }
  if (kl === "andere") return "andere";
  const k = bcfInternKurz(); return k && k !== "intern" ? "intern (" + k + ")" : "intern";
}
const bcfHerkunft = z => bcfKlName(z.kl || (z.emp ? "emp" : "intern"), z) + (z.herkunft && z.herkunft !== "team" && BCFSTAND.HERKUNFT[z.herkunft] ? " · " + BCFSTAND.HERKUNFT[z.herkunft] : "");
const bcfVer = z => z.rev ? (z.cur ? revTxt(z.rev) : "aus " + revTxt(z.rev)) : z.cur ? "aktuelle Version" : "Version unbekannt";
/* Lesen beim Öffnen und bei «Aktualisieren», im Hintergrund; die Spalte zeigt so lange «BCF wird geladen …» */
function bcfLaden() {
  if (!S.plan || typeof BCFSTAND === "undefined") return Promise.resolve();
  return (async () => { try { await S.revsP; } catch (e) { /* ohne Versionsliste weiter */ } await BCFSTAND.laden(bcfCtx()); bcfZeigen(); rmAbgleich(); })().catch(e => console.warn("BCF", e));
}
/* Nach dem Speichern der Einstellungen (Empfänger geändert): neu zuordnen, ohne die Themen nochmals zu lesen */
function bcfNeu() {
  if (!bcfBereit()) return;
  (async () => { await BCFSTAND.empfMitglieder(S.cfg); await BCFSTAND.neuZuordnen(bcfCtx()); try { await BCFSTAND.kommentareLaden(bcfCtx(), () => {}); } catch (e) { console.warn(e); } bcfZeigen(); })().catch(e => console.warn("BCF", e));
}
let bcfStepT = 0;
function bcfStep(t) { const now = Date.now(); if (t && now - bcfStepT < 300) return; bcfStepT = now; document.querySelectorAll("#tPlan .bcfl").forEach(e => { e.textContent = t || "BCF wird geladen …"; }); }
function bcfZeigen() { if (!S.plan || !$("tPlan").tBodies[0]) return; try { renderBody(); renderLists(); applyTabs(); } catch (e) { console.warn(e); } if (detailZeigt(detailRow)) detailNachfuehren(); }
/* ---- Spalte «BCF» ---- */
function bcfZahl(r, kl) {
  if (r.mit || !r.file || typeof BCFSTAND === "undefined") return null;
  if (bcfLaedt()) return { laedt: true };
  if (BCFSTAND.stand === "fehler") return { fehler: true };
  const l = BCFSTAND.fuerKl(r, kl || "intern"), off = l.filter(x => !x.t.erledigt);
  return { l, off, erl: l.length - off.length, mir: off.filter(x => BCFSTAND.mir(x.t)).length, ueb: off.filter(x => BCFSTAND.ueberfaellig(x.t)).length, alt: off.filter(x => !x.z.cur).length };
}
/* Spalte «BCF <internes Team>» (kl «intern», id «bcf») oder «BCF andere» (kl «andere», id «bcfa»); Themen der Empfänger stehen nur in «Rückmeldung …» */
function bcfSpalte(kl) {
  const andere = kl === "andere", an = BCFSTAND.internAktiv(S.cfg), hin = " (auch aus früheren Versionen, bis sie erledigt sind). Klick: Liste im Detailfenster";
  const tip = andere ? "Offene BCF-Themen von Personen, die weder zum internen Team noch zu einem Empfänger gehören (z. B. Fachplaner, Bauherr)" + hin
    : an ? "Offene BCF-Themen des internen Teams: " + bcfInternNamen().join(", ") + hin + ". Rückmeldungen der Empfänger stehen unter «Rückmeldung …», Themen anderer unter «BCF andere»."
    : "Offene BCF-Themen zu diesem Dokument, ohne die Rückmeldungen der Empfänger" + hin + ".\nInternes Team in den Einstellungen festlegen (Abgaben › Empfänger und Rückmeldungen): dann zählen hier nur dessen Themen, die übrigen unter «BCF andere».";
  const zahl = r => bcfZahl(r, kl), kla = ' data-bcfkl="' + kl + '"';
  return { id: andere ? "bcfa" : "bcf", title: andere ? "BCF andere" : bcfInternTitel(), tip,
    fv: r => { const s = zahl(r); return !s || s.laedt || s.fehler ? [] : [s.off.length ? "offen" : "", s.mir ? "dir zugewiesen" : "", s.ueb ? "überfällig" : "", s.alt ? "aus früherer Version" : "", s.erl ? "erledigt" : ""].filter(Boolean); },
    text: r => { const s = zahl(r); if (!s || s.laedt || s.fehler) return ""; return [s.off.length ? s.off.length + " offen" : "", s.mir ? s.mir + " dir zugewiesen" : "", s.ueb ? s.ueb + " überfällig" : "", s.erl ? s.erl + " erledigt" : ""].filter(Boolean).join(" "); },
    html: r => { const s = zahl(r); if (!s) return "";
      if (s.laedt) return '<span class="mut small bcfl">BCF wird geladen …</span>';
      if (s.fehler) return '<span class="mut small" title="' + esc(BCFSTAND.fehler) + '">nicht lesbar</span>';
      if (!s.off.length) return s.erl ? '<button class="lk small mut" data-bcfn="' + r.n + '"' + kla + ' title="Keine offenen BCF-Themen. Erledigte im Detailfenster mit «erledigte zeigen».">' + s.erl + ' erledigt</button>' : '';
      const tip = s.off.slice(0, 15).map(x => "• " + x.t.title).join("\n") + (s.off.length > 15 ? "\n… +" + (s.off.length - 15) : "");
      return '<button class="lk bcfc" data-bcfn="' + r.n + '"' + kla + ' title="' + esc(tip) + '"><b>' + s.off.length + ' offen</b></button>' +
        (s.mir || s.ueb ? '<div class="small">' + [s.mir ? s.mir + " dir zugewiesen" : "", s.ueb ? '<span class="bcfueb">' + s.ueb + " überfällig</span>" : ""].filter(Boolean).join(" · ") + '</div>' : '') +
        (s.alt ? '<div class="small mut">' + (s.alt === s.off.length ? (s.alt === 1 ? "aus früherer Version" : "aus früheren Versionen") : "davon " + s.alt + " aus früherer Version") + '</div>' : '') +
        (s.erl ? '<div class="small mut">' + s.erl + ' erledigt</div>' : ''); } };
}
/* ---- Spalten «Rückmeldung <Kürzel>» ---- */
function rmSpalte(e) {
  const k = BCFSTAND.kurz(e), stat = r => { if (r.mit || !r.file) return null; if (bcfLaedt()) return { laedt: true }; if (BCFSTAND.stand === "fehler") return { fehler: true }; const l = BCFSTAND.rueck(r, e.key), off = l.filter(x => !x.erledigt); return { off, erl: l.length - off.length, abg: [...new Set(off.map(x => x.abg).filter(Boolean))] }; };
  return { id: "rm:" + e.key, title: "Rückmeldung " + k, fv: r => { const s = stat(r); return !s || s.laedt || s.fehler ? [] : [s.off.length ? "offen" : ""].concat(s.abg.map(a => "zu " + abName(a)), s.erl ? ["erledigt"] : []).filter(Boolean); }, tip: "Rückmeldungen von «" + (e.name || k) + "»: BCF-Themen und Kommentare an der abgegebenen Datei. Klick: Liste im Detailfenster",
    text: r => { const s = stat(r); if (!s || s.laedt || s.fehler) return ""; return [s.off.length ? s.off.length + " offen" : "", s.abg.length ? "zu " + s.abg.map(abName).join(", ") : "", s.erl ? s.erl + " erledigt" : ""].filter(Boolean).join(" "); },
    html: r => { const s = stat(r); if (!s) return ""; if (s.laedt) return '<span class="mut small bcfl">BCF wird geladen …</span>'; if (s.fehler) return '<span class="mut small">nicht lesbar</span>';
      if (!s.off.length) return s.erl ? '<button class="lk small mut" data-bcfn="' + r.n + '" data-bcfkl="emp">' + s.erl + ' erledigt</button>' : '';
      return '<button class="lk bcfc rmc" data-bcfn="' + r.n + '" data-bcfkl="emp" title="' + esc(s.off.slice(0, 15).map(x => "• " + x.titel).join("\n")) + '"><b>' + s.off.length + ' offen</b></button>' + (s.abg.length ? ' <span class="small">· zu ' + esc(s.abg.map(abName).join(", ")) + '</span>' : '') + (s.erl ? '<div class="small mut">' + s.erl + ' erledigt</div>' : ''); } };
}
/* ---- Detailfenster: Abschnitt «BCF-Themen» ---- */
S.bcfErl = false; S.bcfKl = "";
function bcfDetail(row) {
  if (row.mit || typeof BCFSTAND === "undefined") return "";
  let kl = "";
  const kopf = n => '<div id="dBcf"' + (S.bcfErl ? ' class="erl"' : '') + ' data-kl="' + kl + '"><h2>BCF-Themen' + (n || "") + '</h2>';
  if (bcfLaedt()) return kopf() + '<p class="small mut">BCF wird geladen …</p></div>';
  if (BCFSTAND.stand === "fehler") return kopf() + '<p class="small mut">Die BCF-Themen konnten nicht gelesen werden: ' + esc(BCFSTAND.fehler) + '</p></div>';
  const l = BCFSTAND.fuer(row), off = l.filter(x => !x.t.erledigt), erl = l.length - off.length, ko = BCFSTAND.kommentare.filter(k => k.key === row.key), koOff = ko.filter(k => !BCFSTAND.kommentarErledigt(k));
  let h = kopf(' <span class="mut small">· ' + (off.length ? off.length + " offen" : "keine offenen") + (erl ? " · " + erl + " erledigt" : "") + '</span>');
  if (!l.length && !ko.length) return h + '<p class="small mut">Zu diesem Dokument gibt es keine BCF-Themen in Trimble Connect' + (BCFSTAND.ohne().length ? ' (oder sie lassen sich ihm nicht zuordnen – siehe «Hinweise › BCF ohne Zuordnung»)' : '') + '.</p></div>';
  /* Herkunft: intern | Empfänger | andere – Filter (Knöpfe) und Gruppen in der Tabelle; der Klick in einer Spalte wählt deren Herkunft vor */
  const klOf = x => x.z.kl || (x.z.emp ? "emp" : "intern"), da = BCFSTAND.KL.filter(k => l.some(x => klOf(x) === k) || (k === "emp" && ko.length));
  kl = da.length > 1 && da.includes(S.bcfKl) ? S.bcfKl : "";
  h = h.replace(' data-kl=""', ' data-kl="' + kl + '"');
  const nOff = k => l.filter(x => klOf(x) === k && !x.t.erledigt).length + (k === "emp" ? koOff.length : 0), klTit = k => k === "emp" ? "Empfänger" : bcfKlName(k);
  if (da.length > 1) h += '<div class="bcfklf small" role="group" aria-label="Herkunft"><span class="mut">Herkunft:</span> <button class="sm' + (kl ? "" : " on") + '" data-bcfklf="" aria-pressed="' + !kl + '">alle</button>' +
    da.map(k => '<button class="sm' + (kl === k ? " on" : "") + '" data-bcfklf="' + k + '" aria-pressed="' + (kl === k) + '" title="' + esc(k === "intern" ? (BCFSTAND.internAktiv(S.cfg) ? "Themen des internen Teams: " + bcfInternNamen().join(", ") : "Themen, die nicht von Empfängern stammen (internes Team in den Einstellungen nicht festgelegt)") : k === "emp" ? "Rückmeldungen der Empfänger (BCF-Themen und Kommentare)" : "Themen von Personen, die weder zum internen Team noch zu einem Empfänger gehören") + '">' + esc(klTit(k)) + ' <span class="mut">' + nOff(k) + '</span></button>').join("") + '</div>';
  if (erl || koOff.length < ko.length) h += '<label class="small bcferl"><input type="checkbox" id="dBcfErl"' + (S.bcfErl ? " checked" : "") + '> erledigte zeigen</label>';
  const tr = x => { const t = x.t, z = x.z, ueb = BCFSTAND.ueberfaellig(t), aend = bcfZuDarf() && /^(hand|name|bauteile)$/.test(z.weg);
    return '<tr data-kl="' + klOf(x) + '" class="' + (t.erledigt ? "berl" : "") + (z.cur ? "" : " balt") + '"><td><b>' + esc(t.title) + '</b>' + (z.emp && z.abg ? '<div class="small mut">zu «' + esc(abName(z.abg)) + '»</div>' : '') + '</td>' +
      '<td><span class="pill ' + (t.erledigt ? "p-ok" : ueb ? "p-bad" : "p-wait") + '">' + esc(t.status ? BCF.label(t.status) : t.erledigt ? "erledigt" : "offen") + '</span></td>' +
      '<td>' + (t.assigned ? esc(bcfWer(t.assigned)) + (BCFSTAND.mir(t) ? ' <span class="pill p-n">du</span>' : '') : '<span class="mut">–</span>') + '</td>' +
      '<td class="nw' + (ueb ? ' bcfueb' : '') + '">' + (t.due ? fmtDate(t.due) + (ueb ? '<br><span class="small">überfällig</span>' : '') : '<span class="mut">–</span>') + '</td>' +
      '<td>' + esc(bcfWer(t.author) || "–") + '<div class="small mut">' + fmtDate(t.created) + '</div></td>' +
      '<td class="nw">' + esc(bcfVer(z)) + '</td><td>' + esc(bcfHerkunft(z)) + '<div class="small mut" title="Wie die Extension das Thema diesem Dokument zugeordnet hat">' + esc(BCFSTAND.WEG[z.weg] || z.weg) + (z.anteil ? " (" + esc(z.anteil) + ")" : "") + '</div></td>' +
      '<td class="nw"><button class="sm" data-bcfopen="' + esc(t.guid) + '" title="' + (/\.ifc$/i.test(row.file.name) ? "Modell und Thema im 3D-Viewer öffnen" : "Datei im 2D-Viewer von Trimble Connect öffnen (neues Fenster); das Thema steht dort unter «BCF-Themen»") + '">Im Viewer öffnen</button>' + (aend ? '<br><button class="lk small" data-bcfzu="' + esc(t.guid) + '" title="Das Thema einem anderen Dokument zuweisen">anders zuweisen …</button>' : '') + '</td></tr>'; };
  /* nach Herkunft gruppiert (intern, Empfänger, andere), je Gruppe neuste zuerst; Gruppenkopf nur bei mehr als einer Herkunft */
  const body = BCFSTAND.KL.map(k => { const g = l.filter(x => klOf(x) === k); if (!da.includes(k)) return "";
    const go = g.filter(x => !x.t.erledigt).length, ge = g.length - go;
    return (da.length > 1 && g.length ? '<tr class="bklh' + (go ? "" : " berl") + '" data-kl="' + k + '"><td colspan="8">' + esc(k === "emp" ? "Rückmeldungen der Empfänger" : bcfKlName(k)) + ' <span class="mut">· ' + (go ? go + " offen" : "keine offenen") + (ge ? " · " + ge + " erledigt" : "") + '</span></td></tr>' : '') + g.map(tr).join("") +
      (go || da.length < 2 ? '' : '<tr class="bkl0" data-kl="' + k + '"><td colspan="8" class="mut small">Keine offenen Themen (' + esc(klTit(k)) + ').</td></tr>'); }).join("");
  if (l.length) h += '<div class="tblwrap" style="min-height:0;max-height:340px"><table class="plain bcft"><tr><th>Titel</th><th>Status</th><th>Zugewiesen</th><th>Fällig</th><th>Erstellt</th><th>Version</th><th>Herkunft</th><th></th></tr>' + body + (off.length ? '' : '<tr class="bkeine"><td colspan="8" class="mut small">Keine offenen Themen.</td></tr>') + '</table></div>';
  if (ko.length) h += '<div class="bko" data-kl="emp"><h3 style="margin:10px 0 4px">Kommentare der Empfänger an der abgegebenen Datei</h3><table class="plain bcft">' + ko.map(k => { const ok = BCFSTAND.kommentarErledigt(k);
    return '<tr class="' + (ok ? "berl" : "") + '"><td>' + esc(k.text || "(ohne Text)") + '<div class="small mut">zu «' + esc(abName(k.abg)) + '»</div></td><td>' + esc(bcfWer(k.author)) + '<div class="small mut">' + fmtDate(k.created) + '</div></td><td>' + esc("Empfänger «" + BCFSTAND.kurz(BCFSTAND.empf(S.cfg).find(e => e.key === k.emp)) + "»") + '</td><td class="nw">' + (ok ? '<span class="pill p-ok">erledigt</span><div class="small mut">' + esc(nameOf(ok.user)) + ', ' + fmtDate(ok.ts) + '</div>' : '<span class="pill p-wait">offen</span> <button class="sm" data-bcfok="' + esc(k.okId) + '" title="Die Rückmeldung gilt danach als erledigt (für alle; steht im Verlauf)">erledigt</button>') + '</td></tr>'; }).join("") + '</table></div>';
  if (BCFSTAND.kommentarApi === false && BCFSTAND.empfAktiv(S.cfg).length && PROC.eventsOf(row).some(e => e.type === "adone")) h += '<p class="small mut">Kommentare an den abgegebenen Dateien lassen sich in diesem Projekt nicht lesen; es zählen nur BCF-Themen.</p>';
  return h + '</div>';
}
$("dlg").addEventListener("change", e => { if (e.target.id !== "dBcfErl") return; S.bcfErl = e.target.checked; const d = $("dBcf"); if (d) d.classList.toggle("erl", S.bcfErl); });
$("dlg").addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-bcfklf]"), d = $("dBcf"); if (!b || !d || !d.contains(b)) return; S.bcfKl = b.dataset.bcfklf; d.dataset.kl = S.bcfKl;
  d.querySelectorAll("[data-bcfklf]").forEach(x => { const on = x.dataset.bcfklf === S.bcfKl; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); }); });
/* Verlauf: Erstellen und Erledigen der Themen (Erledigen mit dem letzten Änderungsdatum des Themas) */
function bcfLogEvs(row) {
  if (!bcfBereit() || row.mit) return [];
  const out = [];
  for (const { t, z } of BCFSTAND.fuer(row)) { const c = { guid: t.guid, titel: t.title, status: t.status ? BCF.label(t.status) : "", herkunft: bcfHerkunft(z), version: bcfVer(z), emp: z.emp ? BCFSTAND.kurz(BCFSTAND.empf(S.cfg).find(e => e.key === z.emp)) : "" }, v = z.cur ? row.fassung : "alt";
    if (t.created) out.push({ ts: t.created, type: "bcfx", value: "neu", user: null, _wer: bcfWer(t.author) || "–", fileId: row.key, versionId: v, stage: "bcf", content: c });
    if (t.erledigt && t.modified) out.push({ ts: t.modified, type: "bcfx", value: "erl", user: null, _wer: bcfWer(t.modBy) || "–", fileId: row.key, versionId: v, stage: "bcf", content: c }); }
  return out;
}
/* Thema im Viewer öffnen: Modell im 3D-Viewer (wie bei BCF aus der Prüfung); Pläne und übrige Dateien im 2D-Viewer in einem neuen Fenster (das eigene Fenster bleibt) */
async function bcfOpen(row, guid) {
  const z = (typeof BCFSTAND !== "undefined" && BCFSTAND.zu.get(guid)) || {}, r = (z.key && S.rows.find(x => x.key === z.key)) || row, fid = z.fileId || r.file.id;
  if (/\.ifc$/i.test(r.file.name) || r.art === "Modell") {
    const o = { projectId: TC.project.id, modelId: fid, topicId: guid }, vid = z.versionId || (fid === r.file.id ? r.file.versionId : null); if (vid) o.versionId = vid;
    let ok = false; try { ok = await TC.api.extension.goTo("3dviewer", o); } catch (e) { ok = false; console.warn(e); }
    if (ok === false) toast("Trimble Connect hat das BCF nicht geöffnet. Du findest es links unter «BCF-Themen».");
    return;
  }
  const w = window.open("https://web.connect.trimble.com/projects/" + encodeURIComponent(TC.project.id) + "/viewer/2D?id=" + encodeURIComponent(fid), "_blank", "noopener");
  if (!w) toast("Der Browser hat das neue Fenster blockiert. Das Thema steht in Trimble Connect unter «BCF-Themen».");
}
/* ---- Von Hand zuweisen (Einstellungen/bcf-zuordnung.json) ---- */
const bcfZuDarf = () => !!(S.can && (S.can.verwalten || S.can.einstellungen));
async function bcfZuDlg(guid) {
  if (!bcfZuDarf()) return toast("Zuweisen darf, wer Prüfende verwalten oder die Einstellungen bearbeiten darf.");
  const t = BCFSTAND.topics.get(guid); if (!t) return;
  const z = BCFSTAND.zu.get(guid) || {}, cur = (BCFSTAND.hand[guid] || {}).key || "", rows = S.rows.filter(r => r.file && !r.mit).sort((a, b) => String(a.datei).localeCompare(String(b.datei), "de"));
  const val = await new Promise(res => { const d = document.createElement("dialog");
    d.innerHTML = '<h2 style="margin-top:0">BCF-Thema einem Dokument zuweisen</h2><p><b>' + esc(t.title) + '</b><br><span class="small mut">' + esc([t.status ? BCF.label(t.status) : "", bcfWer(t.author), fmtDate(t.created)].filter(Boolean).join(" · ")) + '</span></p>' +
      (z.key && z.weg !== "hand" ? '<p class="small">Bisher: «' + esc((S.rows.find(r => r.key === z.key) || {}).datei || "") + '» (' + esc(BCFSTAND.WEG[z.weg] || z.weg) + ')</p>' : '') +
      '<label class="f">Dokument<select id="bzSel"><option value="">– keine Zuweisung von Hand –</option>' + rows.map(r => '<option value="' + esc(r.key) + '"' + (r.key === cur ? " selected" : "") + '>' + esc(r.datei) + '</option>').join("") + '</select></label>' +
      '<p class="small mut">Die Zuweisung gilt für alle und steht in «' + esc(TC.DATA_PATH) + '/Einstellungen/' + esc(BCFSTAND.HAND_DATEI) + '». Am Thema in Trimble Connect ändert sich nichts.</p><div class="btns"><button class="pri" id="bzOk">Zuweisen</button><button id="bzNo">Abbrechen</button></div>';
    document.body.appendChild(d); const fin = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#bzOk").onclick = () => fin(d.querySelector("#bzSel").value); d.querySelector("#bzNo").onclick = () => fin(null); d.addEventListener("cancel", e => { e.preventDefault(); fin(null); }); d.showModal(); });
  if (val === null || val === cur) return;
  try {
    const h = (await TC.readJson(BCFSTAND.HAND_DATEI)) || {}; h.themen = h.themen || {};
    const r = S.rows.find(x => x.key === val);
    if (val) h.themen[guid] = { key: val, datei: r ? r.datei : "", titel: t.title, von: (TC.user || {}).email || "", am: new Date().toISOString() }; else delete h.themen[guid];
    await TC.writeJson(BCFSTAND.HAND_DATEI, h); BCFSTAND.hand = h.themen;
    await BCFSTAND.neuZuordnen(bcfCtx()); bcfZeigen();
    toast(val ? "Das BCF-Thema ist jetzt «" + (r ? r.datei : "") + "» zugewiesen." : "Die Zuweisung von Hand ist aufgehoben.");
  } catch (e) { fail(new Error("Die Zuweisung wurde nicht gespeichert: " + ((e && e.message) || e))); }
}
/* Kommentar eines Empfängers als erledigt setzen (Protokoll «bcfok»; gilt für alle) */
async function bcfOkSetzen(row, okId, btn) {
  const k = BCFSTAND.kommentare.find(x => x.okId === okId && x.key === row.key); if (!k || BCFSTAND.kommentarErledigt(k)) return;
  btn.disabled = true;
  try { await PROC.write({ fileId: row.key, versionId: okId, stage: k.emp, type: "bcfok" }, { datei: row.datei, titel: String(k.text || "").slice(0, 300), empfaenger: bcfEmpName(k.emp), kommentarId: k.id, abgabe: abName(k.abg) });
    bcfZeigen(); rmAbgleich(); await renderDetail("Die Rückmeldung gilt jetzt als erledigt.", row); }
  catch (e) { btn.disabled = false; await renderDetail("Nicht gespeichert: " + ((e && e.message) || e), row); }
}
/* ---- Hinweise › BCF ohne Zuordnung ---- */
/* «ignorieren» gilt für alle im Projekt: Einstellungen/bcf-zuordnung.json, Feld «ignoriert» (GUID → titel, von, am); ändern darf, wer auch zuweisen darf */
S.bcfIgnZeigen = false;
const bcfIgn = g => !!(BCFSTAND.ignoriert || {})[g];
const bcfOhneAlle = () => bcfBereit() ? BCFSTAND.ohne().filter(x => !x.t.erledigt) : [];
const bcfOhneOffen = () => bcfOhneAlle().filter(x => !bcfIgn(x.t.guid));
/* guids: eines oder mehrere Themen; weg = true: wieder zeigen. Mehrere werden mit einem einzigen Schreiben gespeichert. */
async function bcfIgnSetzen(guids, weg) {
  if (!bcfZuDarf()) return toast("Ignorieren darf, wer Prüfende verwalten oder die Einstellungen bearbeiten darf.");
  guids = [].concat(guids).filter(Boolean); if (!guids.length) return; if (weg === undefined) weg = bcfIgn(guids[0]);
  try {
    const h = (await TC.readJson(BCFSTAND.HAND_DATEI)) || {}; h.ignoriert = h.ignoriert || {};
    for (const guid of guids) { const t = BCFSTAND.topics.get(guid) || {}; if (weg) delete h.ignoriert[guid]; else if (!h.ignoriert[guid]) h.ignoriert[guid] = { titel: t.title || "", von: (TC.user || {}).email || "", am: new Date().toISOString() }; }
    await TC.writeJson(BCFSTAND.HAND_DATEI, h); BCFSTAND.ignoriert = h.ignoriert; if (h.themen) BCFSTAND.hand = h.themen;
    for (const g of guids) S.hSel.bcf.delete(g); renderLists(); applyTabs();
    const n = guids.length; toast(weg ? (n === 1 ? "Das BCF-Thema wird wieder gezeigt." : n + " BCF-Themen werden wieder gezeigt.") : (n === 1 ? "Das BCF-Thema ist für alle ausgeblendet." : n + " BCF-Themen sind für alle ausgeblendet.") + " Unter «ignorierte Themen zeigen» lassen sie sich wieder zeigen.");
  } catch (e) { fail(new Error("Nicht gespeichert: " + ((e && e.message) || e))); renderLists(); }
}
function bcfOhneRender() {
  const alle = bcfOhneAlle(), l = alle.filter(x => !bcfIgn(x.t.guid)), ig = alle.filter(x => bcfIgn(x.t.guid)), n0 = bcfBereit() ? BCFSTAND.ohne().length - alle.length : 0, el = $("tBcf"); if (!el) return;
  hinZaehl("cBcf", l.length, l.length + " offen" + (ig.length ? ", " + ig.length + " ignoriert" : ""));
  $("hmBcfErl").textContent = n0 ? " " + n0 + (n0 === 1 ? " erledigtes Thema ohne Zuordnung wird" : " erledigte Themen ohne Zuordnung werden") + " nicht gezeigt." : "";
  const darf = bcfZuDarf();
  const zeile = x => { const g = x.t.guid, ig = bcfIgn(g), an = (BCFSTAND.ignoriert || {})[g];
    const menu = [hinItem('data-bcf0="' + esc(g) + '"', "Im 3D-Viewer öffnen", "Das Thema im 3D-Viewer von Trimble Connect öffnen")].concat(darf && !ig ? [hinItem('data-bcfign="' + esc(g) + '"', "ignorieren", "Dieses Thema hier für alle ausblenden. Am Thema in Trimble Connect ändert sich nichts; es lässt sich wieder zeigen.")] : []);
    return hinZeile({ id: g, name: x.t.title, mut: ig, sel: darf && !ig ? "bcf" : "",
      det: [esc(x.t.status ? BCF.label(x.t.status) : "offen"), esc(bcfWer(x.t.author) || ""), fmtDate(x.t.created), esc(x.z.hinweis || "Kein Hinweis auf ein Dokument gefunden.")].filter(Boolean).join(" · ") + (x.t.labels.length ? ' · ' + esc(x.t.labels.join(", ")) : '') + (ig ? ' · ' + ignTxt(an) : ''),
      btn: !darf ? '<button class="sm" data-bcf0="' + esc(g) + '" title="Das Thema im 3D-Viewer von Trimble Connect öffnen">Im 3D-Viewer öffnen</button>' : ig ? '<button class="sm" data-bcfign="' + esc(g) + '" title="Das Thema wieder als Hinweis zeigen (für alle)">wieder zeigen</button>' : '<button class="sm" data-bcfzu="' + esc(g) + '" title="Das Thema von Hand einem Dokument im Modellplan zuweisen (gilt für alle)">Zuweisen …</button>',
      menu: darf ? hinMenu(x.t.title, menu) : '' }); };
  el.innerHTML = (l.map(zeile).join("") || '<p class="mut small hleer">' + (ig.length ? "Keine weiteren Themen." : "Alle offenen BCF-Themen sind einem Dokument zugeordnet.") + '</p>') +
    (ig.length ? '<div class="ignk"><button class="lk small" id="bcfIgnTog" aria-expanded="' + S.bcfIgnZeigen + '">' + (S.bcfIgnZeigen ? "▾ " : "▸ ") + ig.length + (ig.length === 1 ? " ignoriertes Thema" : " ignorierte Themen") + (S.bcfIgnZeigen ? " ausblenden" : " zeigen") + '</button></div>' + (S.bcfIgnZeigen ? ig.map(zeile).join("") : '') : '');
  hinBar("bcf");
}
$("tBcf").addEventListener("click", async e => { const t = e.target.closest("button"); if (!t) return;
  if (t.id === "bcfIgnTog") { S.bcfIgnZeigen = !S.bcfIgnZeigen; return renderLists(); }
  if (t.dataset.bcfign) return bcfIgnSetzen(t.dataset.bcfign);
  if (t.dataset.bcfzu) return bcfZuDlg(t.dataset.bcfzu);
  if (t.dataset.bcf0) { let ok = false; try { ok = await TC.api.extension.goTo("3dviewer", { projectId: TC.project.id, topicId: t.dataset.bcf0 }); } catch (x) { ok = false; } if (ok === false) toast("Trimble Connect hat das BCF nicht geöffnet. Du findest es im 3D-Viewer links unter «BCF-Themen»."); } });
/* Klick auf die Zahl in der Spalte «BCF» oder «Rückmeldung …»: Detailfenster beim Abschnitt «BCF-Themen» */
document.addEventListener("click", e => { const b = e.target.closest("[data-bcfn]"); if (!b) return; e.preventDefault(); e.stopPropagation(); const row = S.rows.find(x => String(x.n) === b.dataset.bcfn); if (row) { S.bcfFokus = true; S.bcfKl = b.dataset.bcfkl || ""; openDetail(row); } }, true);
/* ---- Rückmeldungen: Hinweis unter «Meine Aufgaben» für die Personen der ersten Stufe (neue: erstellt nach dem Erfassen des Empfängers, ohne dieses Datum in den letzten 14 Tagen) ---- */
const rmSeit = e => Date.parse(e.seit || "") || Date.now() - 14 * DAY;
function rmMeine() {
  if (!bcfBereit()) return []; const emps = BCFSTAND.empfAktiv(S.cfg), me = myId(), out = []; if (!emps.length) return out;
  for (const r of S.rows) { if (r.mit || !r.file || !PROC.wahlPersons(S.cfg, r).includes(me)) continue;
    for (const e of emps) { const ab = rmSeit(e); for (const x of BCFSTAND.rueck(r, e.key)) if (!x.erledigt && x.created >= ab) out.push({ r, e, x }); } }
  return out.sort((a, b) => (b.x.created || 0) - (a.x.created || 0));
}
function rmMineRender(l) {
  const box = $("mineRm"); if (!box) return; box.hidden = !l.length; if (!l.length) { box.innerHTML = ""; return; }
  box.innerHTML = '<b>' + (l.length === 1 ? "1 Rückmeldung eines Empfängers ist offen" : l.length + " Rückmeldungen von Empfängern sind offen") + '.</b> <span class="small">Zu Dokumenten, bei denen du in der ersten Stufe stehst. Sie bleiben hier, bis sie erledigt sind.</span>' +
    l.slice(0, 30).map(({ r, e, x }) => '<div class="mw"><span>Neue Rückmeldung von <b>' + esc(e.name || BCFSTAND.kurz(e)) + '</b>: «' + esc(x.titel) + '» · ' + esc(r.datei) + (x.abg ? ' <span class="small mut">· zu «' + esc(abName(x.abg)) + '»</span>' : '') + (x.created ? ' <span class="small mut">· ' + fmtDate(x.created) + '</span>' : '') + '</span><button class="sm" data-bcfn="' + r.n + '">Ansehen</button></div>').join("") + (l.length > 30 ? '<div class="small mut">… und ' + (l.length - 30) + ' weitere</div>' : '');
}
/* ---- Neue Rückmeldung: Aufgabe in Trimble Connect an die Personen der ersten Stufe, einmal je Thema bzw. Kommentar (Protokoll «bcfneu»).
   Nur ausgeführt von Personen mit dem Recht «verwalten» oder von den Personen der ersten Stufe selbst. Neu heisst: erstellt nach dem Erfassen des Empfängers
   (ohne dieses Datum: in den letzten 14 Tagen). Vor dem Anlegen wird das Protokoll neu gelesen; der Eintrag folgt erst nach dem Anlegen. ---- */
function rmAbgleich() {
  if (TC.isPopout || rmAbgleich.busy || !bcfBereit() || !S.can.nutzen || !PROC.aussen("Abgleich der Rückmeldungen")) return; const emps = BCFSTAND.empfAktiv(S.cfg); if (!emps.length) return;
  const kand = [], hat = (r, vid) => PROC.eventsOf(r).some(v => v.type === "bcfneu" && v.versionId === vid);
  for (const r of S.rows) { if (r.mit || !r.file) continue; const first = PROC.wahlPersons(S.cfg, r); if (!first.length || !(S.can.verwalten || first.includes(myId()))) continue;
    for (const e of emps) { const ab = rmSeit(e);
      for (const x of BCFSTAND.rueck(r, e.key)) { if (x.erledigt || !(x.created >= ab)) continue; const vid = x.kind === "bcf" ? String(x.id).replace(/[^A-Za-z0-9_-]/g, "_") : x.okId; if (!hat(r, vid)) kand.push({ key: r.key, e, x, vid }); } } }
  /* Erledigte Rückmeldungen: ihre Aufgaben schliessen (einmal, Protokoll «bcfzu») */
  const zu = [];
  for (const r of S.rows) { if (r.mit || !r.file) continue; const evs = PROC.eventsOf(r), neu = evs.filter(v => v.type === "bcfneu"); if (!neu.length) continue;
    const first = PROC.wahlPersons(S.cfg, r); if (!(S.can.verwalten || first.includes(myId()))) continue;
    for (const v of neu) { if (evs.some(w => w.type === "bcfzu" && w.versionId === v.versionId)) continue; const x = BCFSTAND.rueck(r, v.stage).find(y => (y.kind === "bcf" ? String(y.id).replace(/[^A-Za-z0-9_-]/g, "_") : y.okId) === v.versionId); if (x && x.erledigt) zu.push({ key: r.key, v, x }); } }
  if (!kand.length && !zu.length) return; rmAbgleich.busy = true;
  PROC.bg("Rückmeldungen nachführen", async () => { let n = 0; const errs = [];
    try { await PROC.load();
      for (const k of zu) { const r = S.rows.find(y => y.key === k.key); if (!r || PROC.eventsOf(r).some(w => w.type === "bcfzu" && w.versionId === k.v.versionId)) continue;
        const c = await PROC.content(k.v); let cnt = 0, ok = true;
        for (const id of Object.values(c.todos || {})) { if (!id) continue; try { await TC.rest("todos/" + id, { method: "PATCH", body: { status: "CLOSED", percentComplete: 100 } }); cnt++; } catch (e) { ok = false; errs.push(r.datei + ": " + e.message); } }
        if (ok) await PROC.write({ fileId: r.key, versionId: k.v.versionId, stage: k.v.stage, type: "bcfzu", value: "n" + cnt }, { datei: r.datei, titel: k.x.titel, grund: "Rückmeldung erledigt – Aufgaben geschlossen" }); }
      for (const k of kand.slice(0, 20)) { const r = S.rows.find(y => y.key === k.key); if (!r || hat(r, k.vid)) continue;
        const echte = PROC.wahlPersons(S.cfg, r).filter(u => !PROC.isTest(u)), todos = {};
        const title = "Rückmeldung " + BCFSTAND.kurz(k.e) + ": " + r.datei, text = "Neue Rückmeldung von «" + (k.e.name || BCFSTAND.kurz(k.e)) + "» zu «" + r.datei + "»" + (k.x.abg ? " (Abgabe «" + abName(k.x.abg) + "»)" : "") + ":\n" + k.x.titel + "\n\n" + (k.x.kind === "bcf" ? "Das BCF-Thema steht in Trimble Connect im Viewer unter «BCF-Themen»." : "Kommentar an der abgegebenen Datei: " + String(k.x.text || "").slice(0, 1000)) + "\nIn «Prüfung & Freigabe» steht die Rückmeldung im Detailfenster des Dokuments.";
        await Promise.all(echte.map(async u => { try { const t = await PROC.todo(title, text, u, 7); todos[u] = t && t.id; } catch (x) { errs.push(nameOf(u) + ": " + x.message); } }));
        if (echte.length && !Object.keys(todos).length) continue; /* keine Aufgabe angelegt: beim nächsten Öffnen nochmals */
        await PROC.write({ fileId: r.key, versionId: k.vid, stage: k.e.key, type: "bcfneu", value: k.x.kind === "bcf" ? "t" : "k" }, { datei: r.datei, titel: k.x.titel, empfaenger: k.e.name || BCFSTAND.kurz(k.e), autor: k.x.author || "", abgabe: k.x.abg ? abName(k.x.abg) : "", todos, bcfGuid: k.x.kind === "bcf" ? k.x.id : null, kommentarId: k.x.kind === "kommentar" ? k.x.id : null });
        n++; }
      if (n) toast(PLUR(n + " neue Rückmeldung(en) gemeldet: Aufgaben in Trimble Connect erstellt."));
      if (errs.length) console.warn("Aufgaben zu Rückmeldungen", errs);
    } finally { rmAbgleich.busy = false; } });
}
/* ---- Abgeben: Warnung bei offenen Rückmeldungen desselben Empfängers (sperrt nicht) ---- */
function abBcfWarn(items, kurz) {
  if (!bcfBereit()) return ""; const li = [];
  for (const x of items || []) { const e = BCFSTAND.empfFuer(S.cfg, x.a && x.a.key); if (!e) continue; const r = x.r.mit || x.r, l = BCFSTAND.rueck(r, e.key).filter(y => !y.erledigt); if (!l.length) continue;
    const nm = e.name || BCFSTAND.kurz(e);
    li.push('<li><b>' + esc(r.datei) + '</b>: ' + (l.length === 1 ? "1 Rückmeldung von " + esc(nm) + " ist noch offen" : l.length + " Rückmeldungen von " + esc(nm) + " sind noch offen") + ': ' + l.slice(0, 6).map(y => '«' + esc(y.titel) + '»').join(", ") + (l.length > 6 ? " …" : "") + '</li>'); }
  if (kurz) return li.length ? '<div class="hint abwarn bcfwarn kurz small">' + li.map(x => '<div>' + x.slice(4, -5) + '.</div>').join("") + '</div>' : "";
  return li.length ? '<div class="hint abwarn bcfwarn"><b>Offene Rückmeldungen</b><ul class="small" style="margin:4px 0">' + li.join("") + '</ul><span class="small">Du kannst trotzdem abgeben.</span></div>' : "";
}
/* ---- Einstellungen › Abgaben › Empfänger ---- */
const empfUnvollst = e => !String(e.name || "").trim() || !((e.gruppen || []).length || (e.personen || []).length);
function empfSel(a, dis) {
  const l = S.cfg.empfaenger || []; if (!l.length) return '<span class="mut small" title="Zuerst unten unter «Empfänger und Rückmeldungen» einen Empfänger erfassen">–</span>';
  const cur = a.empfaenger === "-" ? "-" : a.empfaenger && l.some(e => e.key === a.empfaenger) ? a.empfaenger : l[0].key;
  return '<select data-abf="empfaenger"' + dis + '>' + l.map((e, i) => '<option value="' + esc(e.key) + '"' + (e.key === cur ? " selected" : "") + '>' + esc((e.name || "(ohne Bezeichnung)") + (e.kuerzel ? " (" + e.kuerzel + ")" : "")) + '</option>').join("") + '<option value="-"' + (cur === "-" ? " selected" : "") + '>– kein Empfänger –</option></select>';
}
function renderEmpfSet() {
  const l = S.cfg.empfaenger = S.cfg.empfaenger || [], dis = S.can.einstellungen ? "" : " disabled", ab = (S.cfg.abgaben || []).filter(a => a && a.key);
  const wer = e => (e.gruppen || []).map(g => "Gruppe " + ((PROC.groups.find(x => x.id === g) || {}).name || "?")).concat((e.personen || []).map(nameOf));
  $("tEmpf").innerHTML = '<tr><th>Bezeichnung</th><th>Kürzel</th><th>Wer gehört dazu (Trimble Connect)</th><th>Abgaben und Spalte</th><th></th></tr>' + (l.map(e => { const abl = ab.filter(a => (BCFSTAND.empfFuer(S.cfg, a.key) || {}).key === e.key).map(a => a.name || "?"), w = wer(e);
    return '<tr data-em="' + esc(e.key) + '"><td><input class="txt' + (S.emMark && !String(e.name || "").trim() ? " inv" : "") + '" data-ef="name" style="width:11em" value="' + esc(e.name || "") + '" placeholder="z. B. Unternehmer"' + dis + '></td><td><input class="txt" data-ef="kuerzel" maxlength="12" style="width:6em" value="' + esc(e.kuerzel || "") + '" placeholder="z. B. UN"' + dis + '></td>' +
      '<td><span class="chips">' + (w.map(n => '<span class="chip">' + esc(n) + '</span>').join("") || '<span class="miss">noch niemand gewählt</span>') + '</span><div style="margin-top:4px"><button class="sm" data-epick="1"' + dis + '>Gruppen und Personen wählen …</button></div></td>' +
      '<td>' + (abl.length ? esc(abl.join(", ")) + '<div class="small mut">Spalte «Rückmeldung ' + esc(BCFSTAND.kurz(e)) + '»</div>' : '<span class="mut">keine Abgabe – keine Spalte</span>') + '</td><td><button class="sm" data-edel="1"' + dis + '>Entfernen</button></td></tr>'; }).join("") || '<tr><td colspan="5" class="mut">Noch kein Empfänger erfasst – es gibt keine Spalte «Rückmeldung …».</td></tr>');
  $("bAddEmpf").disabled = !S.can.einstellungen; $("bBcfDiag").disabled = !S.can.einstellungen;
  renderBcfInt(); renderEmpfStatus();
}
/* ---- Einstellungen › Abgaben › Internes Team: wessen BCF-Themen in der Spalte «BCF <Gruppe>» stehen (cfg.bcfIntern = { gruppen, personen }) ---- */
function renderBcfInt() {
  const b = S.cfg.bcfIntern = S.cfg.bcfIntern || { gruppen: [], personen: [] }, dis = S.can.einstellungen ? "" : " disabled", an = BCFSTAND.internAktiv(S.cfg);
  const w = (b.gruppen || []).map(g => "Gruppe " + ((PROC.groups.find(x => x.id === g) || {}).name || "?")).concat((b.personen || []).map(nameOf));
  $("bcfInt").innerHTML = '<div class="bcfint-k"><b>Internes Team</b> <span class="mut small">– Spalte «' + esc(bcfInternTitel()) + '»</span></div>' +
    '<div><span class="chips">' + (w.map(n => '<span class="chip">' + esc(n) + '</span>').join("") || '<span class="mut">noch nicht festgelegt</span>') + '</span> <button class="sm" id="bIntPick"' + dis + '>Gruppen und Personen wählen …</button></div>' +
    '<p class="small mut" style="margin:4px 0 0">' + (an ? 'BCF-Themen, die eine dieser Personen erstellt (auch über die Extension: Prüfung, Kollision, Planfenster), stehen in «Alle Dokumente» in der Spalte «' + esc(bcfInternTitel()) + '». Themen der Empfänger stehen unter «Rückmeldung …», alle übrigen (z. B. Fachplaner, Bauherr) unter «BCF andere».'
      : 'Noch nicht festgelegt: Die Spalte heisst «BCF» und zählt alle Themen, die nicht von Empfängern stammen. Wähle die Gruppe deines Teams; dann erhält die Spalte ihren Namen (z. B. «BCF B+S Team») und Themen anderer (z. B. Fachplaner, Bauherr) stehen in einer eigenen Spalte «BCF andere».') +
    ' Ist jemand in mehreren Gruppen, gilt: <b>intern vor Empfänger vor andere</b>.</p>';
  $("bIntPick").onclick = async () => {
    const items = [{ head: "Gruppen" }].concat(PROC.groups.length ? PROC.groups.map(g => ({ id: "g:" + g.id, label: g.name })) : [{ head: "(im Projekt sind keine Gruppen angelegt)" }], [{ head: "Personen" }], S.members.filter(m => !m.test).map(m => ({ id: "p:" + m.id, label: nameOf(m.id) + (m.email ? " · " + m.email : "") })));
    const sel = await pickItems("Wer gehört zum internen Team?", items, (b.gruppen || []).map(g => "g:" + g).concat((b.personen || []).map(p => "p:" + p))); if (!sel) return;
    b.gruppen = sel.filter(s => s.startsWith("g:")).map(s => s.slice(2)); b.personen = sel.filter(s => s.startsWith("p:")).map(s => s.slice(2));
    updDirty(); renderAbgSet(); renderSetNav(); };
}
function renderEmpfStatus() { const l = S.cfg.empfaenger || [], bad = l.filter(empfUnvollst).length, st = $("stEmpf"); st.className = "st " + (bad ? "miss" : l.length ? "ok" : "mut2"); st.textContent = (bad ? "! " + bad + " unvollständig" : l.length ? "✓ " + l.length + " Empfänger" : "keine Empfänger") + (BCFSTAND.internAktiv(S.cfg) ? " · intern: " + bcfInternKurz() : ""); }
$("tEmpf").addEventListener("input", e => { const k = e.target.dataset.ef, tr = e.target.closest("[data-em]"); if (!k || !tr) return; const x = (S.cfg.empfaenger || []).find(y => y.key === tr.dataset.em); if (x) x[k] = e.target.value; $("tEmpf").dataset.alt = "1"; updDirty(); });
/* nach dem Ändern eines Felds neu zeichnen, aber erst, wenn die Eingabe die Tabelle verlassen hat (sonst ginge beim Weiterspringen mit Tab der Fokus verloren) */
$("tEmpf").addEventListener("change", e => { if (e.target.dataset.ef) setTimeout(() => { if (!$("tEmpf").contains(document.activeElement)) renderAbgSet(); renderEmpfStatus(); }, 0); });
$("tEmpf").addEventListener("focusout", () => setTimeout(() => { if (!$("tEmpf").contains(document.activeElement) && $("tEmpf").dataset.alt) { delete $("tEmpf").dataset.alt; renderAbgSet(); } }, 0));
$("tEmpf").addEventListener("click", async e => {
  const tr = e.target.closest("[data-em]"), b = e.target.closest("button"); if (!tr || !b) return; const l = S.cfg.empfaenger, i = l.findIndex(x => x.key === tr.dataset.em), x = l[i]; if (!x) return;
  if (b.dataset.epick) { const items = [{ head: "Gruppen" }].concat(PROC.groups.length ? PROC.groups.map(g => ({ id: "g:" + g.id, label: g.name })) : [{ head: "(im Projekt sind keine Gruppen angelegt)" }], [{ head: "Personen" }], S.members.filter(m => !m.test).map(m => ({ id: "p:" + m.id, label: nameOf(m.id) + (m.email ? " · " + m.email : "") })));
    const sel = await pickItems("Wer gehört zu «" + (x.name || "Empfänger") + "»?", items, (x.gruppen || []).map(g => "g:" + g).concat((x.personen || []).map(p => "p:" + p))); if (!sel) return;
    x.gruppen = sel.filter(s => s.startsWith("g:")).map(s => s.slice(2)); x.personen = sel.filter(s => s.startsWith("p:")).map(s => s.slice(2)); }
  else if (b.dataset.edel) { if (!await confirmDlg("Empfänger entfernen?", "<p>«" + esc(x.name || "") + "» wird entfernt. Die Spalte «Rückmeldung " + esc(BCFSTAND.kurz(x)) + "» verschwindet; Abgaben an diesen Empfänger erhalten den ersten verbleibenden Empfänger. Wirksam wird es mit «Speichern».</p>", "Entfernen")) return;
    l.splice(i, 1); for (const a of S.cfg.abgaben || []) if (a.empfaenger === x.key) delete a.empfaenger; }
  else return;
  updDirty(); renderAbgSet(); renderSetNav();
});
$("bAddEmpf").onclick = () => { (S.cfg.empfaenger = S.cfg.empfaenger || []).push({ key: "e" + Date.now().toString(36), name: "", kuerzel: "", gruppen: [], personen: [], seit: new Date().toISOString() }); S.cardOpen.empf = true; updDirty(); renderAbgSet(); renderSetNav(); const i = $("tEmpf").querySelectorAll('input[data-ef="name"]'); if (i.length) i[i.length - 1].focus(); };
/* ---- Diagnose: bis zu 10 Themen roh zeigen (ohne Bilddaten), mit der gefundenen Zuordnung. Nur lesen. ---- */
$("bBcfDiag").onclick = () => bcfDiag().catch(fail);
async function bcfDiag() {
  const d = document.createElement("dialog"); d.className = "bcfdiag";
  d.innerHTML = '<h2 style="margin-top:0">BCF-Themen auslesen (Diagnose)</h2><p class="small mut">Liest die 10 zuletzt geänderten BCF-Themen des Projekts mit allen Feldern (ohne Bilddaten) und zeigt, welchem Dokument die Extension sie zuordnet und auf welchem Weg. Es wird nichts geändert. Den Text bitte kopieren und weitergeben.</p><p id="bdSt" class="small">Lese …</p><textarea id="bdTxt" readonly rows="22" style="width:100%;font:12px/1.35 ui-monospace,Consolas,monospace" hidden></textarea><div class="btns"><button id="bdCopy" class="pri" hidden>Text kopieren</button><button id="bdX">Schliessen</button></div>';
  document.body.appendChild(d); const fin = () => { d.close(); d.remove(); }; d.querySelector("#bdX").onclick = fin; d.addEventListener("cancel", e => { e.preventDefault(); fin(); }); d.showModal();
  const st = d.querySelector("#bdSt"), out = [];
  try {
    if (!bcfBereit()) { st.textContent = "BCF wird geladen …"; await bcfLaden(); }
    if (BCFSTAND.stand === "fehler") throw new Error(BCFSTAND.fehler);
    const all = [...BCFSTAND.topics.values()], l = all.slice().sort((a, b) => (b.modified || 0) - (a.modified || 0)).slice(0, 10), wege = {};
    for (const z of BCFSTAND.zu.values()) wege[z.weg] = (wege[z.weg] || 0) + 1;
    let gl = []; try { gl = await TC.guidLists(); } catch (e) { /* ohne */ }
    out.push("Diagnose BCF-Themen · Projekt «" + ((TC.project || {}).name || "") + "» (" + ((TC.project || {}).id || "") + ") · " + new Date().toLocaleString("de-CH") + " · Version " + TC.appVersionText(),
      "BCF-Schnittstelle: " + (BCF.base || "?"), "Themen gesamt: " + all.length + " · Zuordnung: " + Object.entries(wege).map(([k, n]) => (BCFSTAND.WEG[k] || k) + " " + n).join(", "),
      "GUID-Listen im Datenordner: " + gl.length + " · Kommentar-Schnittstelle: " + (BCFSTAND.kommentarApi === false ? "nicht vorhanden" : BCFSTAND.kommentarApi ? "lesbar" : "nicht geprüft") + " (" + PLUR(BCFSTAND.kommentare.length + " Kommentar(e)") + " von Empfängern)",
      "Internes Team: " + (BCFSTAND.internAn ? bcfInternNamen().join(", ") + " → " + PLUR(BCFSTAND.internIdx.size + " Person(en)") + " mit E-Mail" : "nicht festgelegt") + " · Spalten: " + ["intern", "emp", "andere"].map(k => k + " " + [...BCFSTAND.zu.values()].filter(z => z.key && z.kl === k).length).join(", "),
      "Empfänger: " + (BCFSTAND.empf(S.cfg).map(e => (e.name || "?") + " → " + PLUR([...BCFSTAND.empIdx.entries()].filter(([, k]) => k.includes(e.key)).length + " Person(en)") + " mit E-Mail").join(", ") || "keine"), "");
    let i = 0;
    for (const t of l) { i++; st.textContent = "Lese Thema " + i + " von " + l.length + " …"; const dt = BCFSTAND.detail(t);
      try { if (!dt.fd) { dt.files = await BCF.topicFiles(t.guid); dt.docs = await BCF.topicDocRefs(t.guid); dt.fd = true; } if (!dt.vp) { dt.vps = await BCF.topicViewpoints(t.guid, 3); dt.guids = BCF.guidsOf(dt.vps); dt.vp = true; } } catch (e) { dt.fehler = String(e.message || e); }
      const z = BCFSTAND.zu.get(t.guid) || {}, r = z.key ? S.rows.find(x => x.key === z.key) : null;
      out.push("=== Thema " + i + ": " + t.title, "Zuordnung: " + (BCFSTAND.WEG[z.weg] || z.weg || "?") + (r ? " → «" + r.datei + "» · " + bcfVer(z) + " · Herkunft " + bcfHerkunft(z) + (z.kopie ? " · Kopie für «" + abName(z.kopie) + "»" : "") + (z.abg ? " · Abgabe «" + abName(z.abg) + "»" : "") : "") + (z.hinweis ? " · " + z.hinweis : "") + (dt.fehler ? " · Fehler beim Lesen: " + dt.fehler : ""),
        "Erstellt von " + (t.author || "?") + (BCFSTAND.empfVon(t.author) ? " (Empfänger «" + bcfEmpName(BCFSTAND.empfVon(t.author)) + "»)" : BCFSTAND.istIntern(t.author) ? " (internes Team)" : BCFSTAND.internAn ? " (andere)" : "") + " · Status " + (t.status || "?") + (t.erledigt ? " (gilt als erledigt)" : " (gilt als offen)"),
        JSON.stringify(BCFSTAND.roh(t), null, 1), ""); }
    st.textContent = l.length ? l.length + " von " + all.length + " Themen ausgelesen." : "Im Projekt gibt es keine BCF-Themen (oder sie sind für dich nicht sichtbar).";
  } catch (e) { st.textContent = "Nicht lesbar: " + ((e && e.message) || e); out.push("Fehler: " + ((e && e.message) || e)); }
  const ta = d.querySelector("#bdTxt"); ta.value = out.join("\n"); ta.hidden = false; const cb = d.querySelector("#bdCopy"); cb.hidden = false;
  cb.onclick = async () => { try { await navigator.clipboard.writeText(ta.value); cb.textContent = "Kopiert ✓"; } catch (e) { ta.select(); document.execCommand("copy"); cb.textContent = "Kopiert ✓"; } };
}
start();
}
