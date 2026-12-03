/* Projekt-Extension: Übersicht nach Modellplan (Etappe 2) */
"use strict";
{
const $ = id => document.getElementById(id), esc = s => TC.esc(s);
const S = { cfg: {}, files: [], wb: null, plan: null, rows: [], extra: [], dups: [], sameContent: [], noHash: false, members: [], isAdmin: false };
const nameOf = id => { const m = S.members.find(x => x.id === id); return m ? ([m.firstName, m.lastName].filter(Boolean).join(" ") || m.email || id) : "Unbekannt (" + id + ")"; };
const fmtTime = t => t ? new Date(t).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const myId = () => TC.user && TC.user.id;
const shortName = id => { const m = S.members.find(x => x.id === id); return m && m.lastName ? ((m.firstName ? m.firstName[0] + ". " : "") + m.lastName) : nameOf(id); };
const emailOf = id => (S.members.find(x => x.id === id) || {}).email || "";
const DAY = 864e5, SOON_DAYS = 14;
const fmtDate = d => d ? new Date(d).toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
const norm = h => String(h ?? "").split("\n")[0].trim().toLowerCase();
const isIfc = f => /\.ifc$/i.test(f.name) && !f.path.startsWith(TC.DATA_FOLDER + "/");

function fail(e) { const el = $("err"); el.hidden = false; el.textContent = (e && e.message) || String(e); console.error(e); }

/* ---- Modellplan lesen ---- */
function parsePlan(wb, sheetName) {
  const ws = wb.Sheets[sheetName]; if (!ws) throw new Error("Tabellenblatt «" + sheetName + "» fehlt im Modellplan.");
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const hi = rows.findIndex(r => r && r.some(c => norm(c).startsWith("dateiname modell")));
  if (hi < 0) throw new Error("Im Blatt «" + sheetName + "» wurde keine Spalte «Dateiname Modell» gefunden.");
  const head = rows[hi].map(norm), col = pred => head.findIndex(pred);
  const c = {
    objekt: col(h => h === "objekt"), fach: col(h => h.startsWith("fachbereich")), modell: col(h => h.startsWith("fachmodell")),
    bauteil: col(h => h === "bauteil"), datei: col(h => h.startsWith("dateiname modell")), buero: col(h => h === "büro" || h === "buero"),
    z: col(h => h === "z"), ing: col(h => h === "ing")
  };
  const data = rows.slice(hi + 1).filter(r => r && typeof r[c.datei] === "string" && r[c.datei].trim().length > 5 && r[c.objekt]);
  const dateCols = head.map((h, i) => ({ i, title: String(rows[hi][i] ?? "").replace(/\s+/g, " ").trim() }))
    .filter(x => x.title && data.some(r => r[x.i] instanceof Date));
  return {
    dateCols,
    items: data.map((r, n) => ({
      n, objekt: String(r[c.objekt] ?? ""), fach: String(r[c.fach] ?? ""), modell: String(r[c.modell] ?? ""), bauteil: String(r[c.bauteil] ?? ""),
      datei: r[c.datei].trim(), buero: String(r[c.buero] ?? ""), z: String(r[c.z] ?? ""), ing: String(r[c.ing] ?? ""),
      dates: Object.fromEntries(dateCols.map(d => [d.title, r[d.i] instanceof Date ? r[d.i].getTime() : null]))
    }))
  };
}
const planSheets = wb => wb.SheetNames.filter(n => { try { parsePlan(wb, n); return true; } catch (e) { return false; } });
const defaultDue = plan => (plan.dateCols.find(d => /geplante modellauslieferung/i.test(d.title)) || plan.dateCols[0] || {}).title || "";

/* ---- Abgleich Modellplan <-> Dateien im Projekt ---- */
function match() {
  const ifc = S.files.filter(isIfc), byName = new Map();
  for (const f of ifc) { const k = f.name.toLowerCase(); byName.has(k) ? byName.get(k).push(f) : byName.set(k, [f]); }
  const planned = new Set(), today = new Date().setHours(0, 0, 0, 0), due = S.cfg.dueCol;
  S.rows = S.plan.items.map(it => {
    const k = it.datei.toLowerCase(), hits = (byName.get(k) || []).slice().sort((a, b) => String(b.modifiedOn).localeCompare(String(a.modifiedOn)));
    planned.add(k);
    const t = it.dates[due] ?? null, f = hits[0] || null;
    const same = f ? hits.filter(h => h === f || (f.hash && h.hash === f.hash)) : [], other = hits.filter(h => !same.includes(h));
    const key = PROC.nameKey(it.datei), fassung = f ? (f.hash || f.versionId) : null;
    let status = "offen";
    if (f) status = "geliefert"; else if (t !== null && t < today) status = "ueberfaellig"; else if (t !== null && t - today <= SOON_DAYS * DAY) status = "bald";
    return Object.assign({}, it, { due: t, file: f, copies: hits.length, identical: Math.max(0, same.length - 1), others: other.length, status,
      key, keys: [key].concat(hits.map(h => h.id)), fassung, fassungen: f ? [...new Set([fassung].concat(same.map(h => h.versionId)))] : [] });
  });
  for (const row of S.rows) row.proc = PROC.state(S.cfg, row);
  S.extra = ifc.filter(f => !planned.has(f.name.toLowerCase()));
  S.dups = [...byName.values()].filter(v => v.length > 1).map(v => v.slice().sort((a, b) => String(b.modifiedOn).localeCompare(String(a.modifiedOn))));
  const byHash = new Map();
  for (const f of ifc) if (f.hash) byHash.has(f.hash) ? byHash.get(f.hash).push(f) : byHash.set(f.hash, [f]);
  S.sameContent = [...byHash.values()].map(v => v.filter((f, i) => v.findIndex(x => x.name.toLowerCase() === f.name.toLowerCase()) === i)).filter(v => v.length > 1);
  S.noHash = ifc.length > 0 && ifc.every(f => !f.hash);
}
const STATUS = { geliefert: ["geliefert", "p-ok"], ueberfaellig: ["überfällig", "p-bad"], bald: ["bald fällig", "p-wait"], offen: ["nicht geliefert", "p-n"] };
const PFILTER = { mine: "Freigabe: bei mir offen", running: "Freigabe: in Prüfung", unassigned: "Freigabe: niemand zugewiesen", rejected: "Freigabe: zurückgewiesen", released: "Freigabe: freigegeben" };
const waitsForMe = row => row.proc.status === "running" && row.proc.stages[row.proc.index].persons.includes(myId()) && !row.proc.stages[row.proc.index].votes[myId()];
function procPill(p) {
  if (p.status === "none") return "";
  const dots = '<span class="dots">' + p.stages.map((s, i) => '<i class="d ' + (s.complete ? (s.result === "nok" ? "r" : "g") : (i === p.index ? "a" : "")) + '" title="' + esc(s.name) + '"></i>').join("") + '</span> ';
  const cur = p.stages[p.index];
  if (p.status === "released") return dots + '<span class="pill p-ok">freigegeben</span>';
  if (p.status === "rejected") return dots + '<span class="pill p-bad">zurückgewiesen</span>';
  if (p.status === "unassigned") return dots + '<span class="pill p-wait">' + esc(cur.name) + ': niemand zugewiesen</span>';
  const open = cur.persons.filter(u => !cur.votes[u]).map(u => u === myId() ? "du" : shortName(u));
  return dots + '<span class="pill p-n">' + esc(cur.name) + ' ' + Object.keys(cur.votes).length + '/' + cur.persons.length + '</span>' +
    (open.length ? ' <span class="mut small" title="' + esc(open.join(", ")) + '">offen: ' + esc(open.slice(0, 3).join(", ")) + (open.length > 3 ? " +" + (open.length - 3) : "") + '</span>' : '');
}

/* ---- Anzeige ---- */
function fillSelect(el, label, values, keep) {
  const cur = keep ? el.value : "";
  el.innerHTML = '<option value="">' + esc(label) + '</option>' + values.map(v => Array.isArray(v) ? v : [v, v]).map(v => '<option value="' + esc(v[0]) + '">' + esc(v[1]) + '</option>').join("");
  if (cur && [...el.options].some(o => o.value === cur)) el.value = cur;
}
function renderFilters() {
  const uniq = k => [...new Set(S.rows.map(r => r[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
  fillSelect($("fObj"), "Objekt: alle", uniq("objekt"), true);
  fillSelect($("fFach"), "Fachbereich: alle", uniq("fach"), true);
  fillSelect($("fStat"), "Status: alle", Object.entries(STATUS).map(([k, v]) => [k, v[0]]).concat(Object.entries(PFILTER)), true);
}
function renderPlan() {
  const q = $("fQ").value.trim().toLowerCase(), o = $("fObj").value, f = $("fFach").value, st = $("fStat").value;
  const rows = S.rows.filter(r => (!o || r.objekt === o) && (!f || r.fach === f) && (!st || r.status === st || r.proc.status === st || (st === "mine" && waitsForMe(r))) &&
    (!q || [r.datei, r.modell, r.bauteil, r.z, r.ing, r.buero, r.objekt].join(" ").toLowerCase().includes(q)));
  const cnt = k => S.rows.filter(r => r.status === k).length;
  $("kpis").innerHTML = [["Modelle im Plan", S.rows.length], ["geliefert", cnt("geliefert")], ["überfällig", cnt("ueberfaellig")], ["bald fällig (" + SOON_DAYS + " Tage)", cnt("bald")], ["nicht geliefert", cnt("offen")]]
    .map(k => '<div class="kpi"><b>' + k[1] + '</b><span class="small mut">' + esc(k[0]) + '</span></div>').join("");
  $("count").textContent = rows.length + " von " + S.rows.length + " angezeigt";
  let html = '<tr><th>Modell (Dateiname gemäss Modellplan)</th><th>Fachbereich</th><th>Fachmodell</th><th>Bauteil</th><th>Z</th><th>ING</th><th>' + esc(S.cfg.dueCol || "Termin") + '</th><th>Lieferung</th><th>Freigabe</th><th></th></tr>', last = null;
  for (const r of rows) {
    if (r.objekt !== last) { last = r.objekt; html += '<tr class="grp"><td colspan="10">' + esc(r.objekt) + '</td></tr>'; }
    const s = STATUS[r.status];
    html += '<tr><td>' + (r.file ? '<a href="#" class="open3d" data-n="' + r.n + '" title="Im 3D-Viewer öffnen">' + esc(r.datei) + '</a>' : esc(r.datei)) + '</td><td>' + esc(r.fach) + '</td><td>' + esc(r.modell) + '</td><td>' + esc(r.bauteil) + '</td><td>' + esc(r.z) + '</td><td>' + esc(r.ing) +
      '</td><td class="nw">' + fmtDate(r.due) + '</td><td class="nw"><span class="pill ' + s[1] + '">' + s[0] + '</span>' + (r.others ? ' <span class="pill p-wait" title="Gleicher Name, anderer Inhalt in einem anderen Ordner. Massgebend ist die neueste Datei.">andere Fassung vorhanden</span>' : '') + (r.identical ? ' <span class="pill p-n" title="Inhaltlich identische Datei in einem anderen Ordner. Der Freigabestand gilt für beide.">' + r.identical + ' identische Kopie' + (r.identical > 1 ? "n" : "") + '</span>' : '') +
      '</td><td class="nw">' + procPill(r.proc) + '</td><td class="nw">' + (r.file ? '<button class="sm det" data-n="' + r.n + '">' + (waitsForMe(r) ? "Votum" : "Details") + '</button>' : "") + '</td></tr>';
  }
  if (!rows.length) html += '<tr><td colspan="10" class="mut">Keine Modelle für diese Auswahl.</td></tr>';
  $("tPlan").innerHTML = html;
}
function renderMine() {
  const mine = S.rows.filter(waitsForMe);
  $("nMine").textContent = "(" + mine.length + ")";
  $("tMine").innerHTML = '<tr><th>Modell</th><th>Stufe</th><th>Stand</th><th></th></tr>' + (mine.map(r => '<tr><td><a href="#" class="open3d" data-n="' + r.n + '">' + esc(r.datei) + '</a></td><td>' + esc(r.proc.stages[r.proc.index].name) +
    '</td><td class="nw">' + procPill(r.proc) + '</td><td><button class="sm det pri" data-n="' + r.n + '">Votum</button></td></tr>').join("") || '<tr><td colspan="4" class="mut">Im Moment wartet kein Modell auf dein Votum.</td></tr>');
}
function renderLists() {
  renderMine();
  $("nExtra").textContent = "(" + S.extra.length + ")";
  $("tExtra").innerHTML = '<tr><th>Datei</th><th>Ordner</th><th>Geändert</th></tr>' + (S.extra.map(f => '<tr><td>' + esc(f.name) + '</td><td>' + esc(f.path || "/") + '</td><td class="nw">' + fmtDate(f.modifiedOn) + '</td></tr>').join("") || '<tr><td colspan="3" class="mut">Alle IFC-Dateien im Projekt stehen im Modellplan.</td></tr>');
  const kind = (g, f, i) => i === 0 ? '<span class="pill p-ok">massgebend (neueste)</span>' : (f.hash && f.hash === g[0].hash ? '<span class="pill p-n">identische Kopie</span>' : (f.hash && g[0].hash ? '<span class="pill p-wait">andere Fassung</span>' : '<span class="pill p-n">nicht vergleichbar</span>'));
  $("nDup").textContent = "(" + (S.dups.length + S.sameContent.length) + ")";
  $("tDup").innerHTML = '<tr><th>Datei</th><th>Ordner</th><th>Geändert</th><th>Art</th></tr>' + (S.dups.map(g => g.map((f, i) => '<tr><td>' + (i ? "" : esc(f.name)) + '</td><td>' + esc(f.path || "/") + '</td><td class="nw">' + fmtDate(f.modifiedOn) + '</td><td>' + kind(g, f, i) + '</td></tr>').join("")).join("") +
    S.sameContent.map(g => g.map((f, i) => '<tr><td>' + esc(f.name) + '</td><td>' + esc(f.path || "/") + '</td><td class="nw">' + fmtDate(f.modifiedOn) + '</td><td>' + (i ? "" : '<span class="pill p-wait">gleicher Inhalt, anderer Name</span>') + '</td></tr>').join("")).join("") || '<tr><td colspan="4" class="mut">Keine Doppelablagen gefunden.</td></tr>') +
    (S.noHash ? '<tr><td colspan="4" class="mut">Hinweis: Trimble Connect liefert für diese Dateien keinen Fingerabdruck. Identische Kopien können deshalb nicht erkannt werden.</td></tr>' : '');
}
function showTab(name) {
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  ["plan", "mine", "extra", "dup", "set"].forEach(t => $("tab-" + t).hidden = t !== name);
}

/* ---- Einstellungen ---- */
function renderSettings() {
  const xl = S.files.filter(f => /\.xls[xm]$/i.test(f.name));
  fillSelect($("sFile"), xl.length ? "– bitte wählen –" : "Keine Excel-Datei im Projekt gefunden", xl.map(f => [f.id, (f.path || "/") + f.name]));
  $("sFile").value = S.cfg.planFileId && xl.some(f => f.id === S.cfg.planFileId) ? S.cfg.planFileId : "";
  const sheets = S.wb ? planSheets(S.wb) : [];
  fillSelect($("sSheet"), sheets.length ? "– bitte wählen –" : "zuerst Modellplan wählen", sheets); $("sSheet").value = sheets.includes(S.cfg.sheet) ? S.cfg.sheet : "";
  const dues = S.plan ? S.plan.dateCols.map(d => d.title) : [];
  fillSelect($("sDue"), dues.length ? "– bitte wählen –" : "zuerst Tabellenblatt wählen", dues); $("sDue").value = dues.includes(S.cfg.dueCol) ? S.cfg.dueCol : "";
  renderProcSettings();
}
const personNames = ids => (ids || []).map(nameOf).join(", ") || "–";
function pickPersons(title, current) {
  return new Promise(res => {
    const d = $("pick"); $("pickTitle").textContent = title;
    $("pickList").innerHTML = S.members.map(m => '<label class="chk"><input type="checkbox" value="' + esc(m.id) + '"' + ((current || []).includes(m.id) ? " checked" : "") + '> ' + esc(nameOf(m.id)) + ' <span class="mut small">' + esc(m.email || "") + '</span></label>').join("") || "Keine Projektmitglieder gefunden.";
    d.onclose = () => res(d.returnValue === "ok" ? [...d.querySelectorAll("input:checked")].map(i => i.value) : null);
    d.returnValue = ""; d.showModal();
  });
}
function allKuerzel() {
  const set = new Set(); if (S.plan) for (const it of S.plan.items) for (const k of PROC.kuerzel(it.z).concat(PROC.kuerzel(it.ing))) set.add(k);
  return [...set].sort((a, b) => a.localeCompare(b, "de"));
}
function renderProcSettings() {
  if (!S.cfg.stufen || !S.cfg.stufen.length) S.cfg.stufen = JSON.parse(JSON.stringify(PROC.DEFAULT_STAGES));
  S.cfg.kuerzel = S.cfg.kuerzel || {}; S.cfg.objekt = S.cfg.objekt || {}; S.cfg.modell = S.cfg.modell || {};
  const dis = S.isAdmin ? "" : " disabled";
  $("tStages").innerHTML = '<tr><th>Nr.</th><th>Bezeichnung</th><th>Personen aus Modellplan</th><th>Feste Personen</th><th>Frist (Tage)</th><th></th></tr>' + S.cfg.stufen.map((st, i) =>
    '<tr><td>' + (i + 1) + '</td><td><input class="txt" data-i="' + i + '" data-f="name" value="' + esc(st.name) + '"' + dis + '></td><td><select data-i="' + i + '" data-f="rolle"' + dis + '>' +
    [["", "keine"], ["Z", "Spalte Z (Modellierende)"], ["ING", "Spalte ING"]].map(o => '<option value="' + o[0] + '"' + (st.rolle === o[0] ? " selected" : "") + '>' + o[1] + '</option>').join("") +
    '</select></td><td>' + esc(personNames(st.personen)) + ' <button class="sm" data-pick="stage" data-i="' + i + '"' + dis + '>ändern</button></td><td><input class="txt" style="width:70px" type="number" min="1" data-i="' + i + '" data-f="frist" value="' + esc(st.frist || 7) + '"' + dis + '></td><td>' +
    (S.cfg.stufen.length > 1 ? '<button class="sm" data-del="' + i + '"' + dis + '>entfernen</button>' : "") + '</td></tr>').join("");
  const ks = allKuerzel();
  $("tKuerzel").innerHTML = '<tr><th>Kürzel</th><th>Projektmitglied</th></tr>' + (ks.map(k => '<tr><td>' + esc(k) + '</td><td><select data-k="' + esc(k) + '"' + dis + '><option value="">– nicht zugeordnet –</option>' +
    S.members.map(m => '<option value="' + esc(m.id) + '"' + (S.cfg.kuerzel[k] === m.id ? " selected" : "") + '>' + esc(nameOf(m.id)) + '</option>').join("") + '</select></td></tr>').join("") || '<tr><td colspan="2" class="mut">Zuerst einen Modellplan wählen.</td></tr>');
  const objs = S.plan ? [...new Set(S.plan.items.map(i => i.objekt))] : [];
  $("tObjekt").innerHTML = '<tr><th>Objekt</th>' + S.cfg.stufen.map(st => '<th>' + esc(st.name) + '</th>').join("") + '</tr>' + (objs.map(o => '<tr><td>' + esc(o) + '</td>' + S.cfg.stufen.map(st =>
    '<td>' + esc(personNames((S.cfg.objekt[o] || {})[st.key])) + ' <button class="sm" data-pick="obj" data-o="' + esc(o) + '" data-s="' + esc(st.key) + '"' + dis + '>ändern</button></td>').join("") + '</tr>').join("") || '<tr><td class="mut">Zuerst einen Modellplan wählen.</td></tr>');
  $("bSave").disabled = !S.isAdmin; $("bAddStage").disabled = !S.isAdmin; ["sFile", "sSheet", "sDue"].forEach(id => $(id).disabled = !S.isAdmin);
  if (!S.isAdmin) $("saveMsg").textContent = "Nur Projekt-Admins können die Einstellungen ändern.";
}
$("tab-set").addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.f) { const st = S.cfg.stufen[+t.dataset.i]; st[t.dataset.f] = t.dataset.f === "frist" ? Math.max(1, +t.value || 7) : t.value; if (t.dataset.f !== "frist") renderProcSettings(); }
  if (t.dataset.k !== undefined) { if (t.value) S.cfg.kuerzel[t.dataset.k] = t.value; else delete S.cfg.kuerzel[t.dataset.k]; }
});
$("tab-set").addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.pick === "stage") { const st = S.cfg.stufen[+t.dataset.i], sel = await pickPersons("Feste Personen: " + st.name, st.personen); if (sel) { st.personen = sel; renderProcSettings(); } }
  if (t.dataset.pick === "obj") { const o = t.dataset.o, k = t.dataset.s, sel = await pickPersons("Zusätzliche Prüfende: " + o, (S.cfg.objekt[o] || {})[k]); if (sel) { (S.cfg.objekt[o] = S.cfg.objekt[o] || {})[k] = sel; renderProcSettings(); } }
  if (t.dataset.del !== undefined) { S.cfg.stufen.splice(+t.dataset.del, 1); renderProcSettings(); }
});
$("bAddStage").onclick = () => {
  let n = 1; while (S.cfg.stufen.some(st => st.key === "s" + n)) n++;
  S.cfg.stufen.push({ key: "s" + n, name: "Neue Stufe", rolle: "", personen: [], frist: 7 }); renderProcSettings();
};
function cfgForSave() {
  const f = S.files.find(x => x.id === S.cfg.planFileId);
  return { version: 2, planFileId: S.cfg.planFileId, planName: f ? f.name : "", sheet: S.cfg.sheet, dueCol: S.cfg.dueCol, stufen: S.cfg.stufen, kuerzel: S.cfg.kuerzel, objekt: S.cfg.objekt, modell: S.cfg.modell, geaendertVon: TC.user && TC.user.email, geaendertAm: new Date().toISOString() };
}

async function loadWorkbook() {
  S.wb = null; S.plan = null;
  const f = S.files.find(x => x.id === S.cfg.planFileId); if (!f) return;
  S.wb = XLSX.read(await TC.downloadBytes(f.id), { type: "array", cellDates: true });
  const sheets = planSheets(S.wb);
  if (!sheets.length) throw new Error("In «" + f.name + "» wurde kein Blatt mit der Spalte «Dateiname Modell» gefunden.");
  if (!sheets.includes(S.cfg.sheet)) S.cfg.sheet = sheets[0];
  S.plan = parsePlan(S.wb, S.cfg.sheet);
  if (!S.plan.dateCols.some(d => d.title === S.cfg.dueCol)) S.cfg.dueCol = defaultDue(S.plan);
}
$("sFile").onchange = async () => { try { S.cfg.planFileId = $("sFile").value; S.cfg.sheet = ""; S.cfg.dueCol = ""; await loadWorkbook(); renderSettings(); } catch (e) { fail(e); } };
$("sSheet").onchange = () => { try { S.cfg.sheet = $("sSheet").value; S.plan = parsePlan(S.wb, S.cfg.sheet); S.cfg.dueCol = defaultDue(S.plan); renderSettings(); } catch (e) { fail(e); } };
$("sDue").onchange = () => { S.cfg.dueCol = $("sDue").value; };
$("bSave").onclick = async () => {
  const msg = $("saveMsg");
  if (!S.cfg.planFileId || !S.plan) { msg.textContent = "Bitte zuerst einen Modellplan wählen."; return; }
  try {
    msg.textContent = "Speichere…";
    if (S.cfg.stufen.some(st => !String(st.name).trim())) { msg.textContent = "Jede Stufe braucht eine Bezeichnung."; return; }
    await TC.writeJson("config.json", cfgForSave());
    msg.textContent = "Gespeichert."; show(); showTab("plan");
  } catch (e) { msg.textContent = ""; fail(e); }
};

/* ---- Ablauf ---- */
function show() {
  $("err").hidden = true;
  if (!S.plan) { $("sub").textContent = TC.project.name + " · noch kein Modellplan gewählt"; $("tPlan").innerHTML = '<tr><td class="mut">Bitte unter «Einstellungen» den Modellplan wählen und speichern.</td></tr>'; $("kpis").innerHTML = ""; renderLists(); showTab("set"); return; }
  match(); renderFilters(); renderPlan(); renderLists();
  const f = S.files.find(x => x.id === S.cfg.planFileId);
  $("sub").textContent = TC.project.name + " · Modellplan: " + (f ? f.name : "?") + " (Stand " + (f ? fmtDate(f.modifiedOn) : "?") + ") · Blatt «" + S.cfg.sheet + "» · abgeglichen " + new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" });
}
async function refresh() {
  $("bRefresh").disabled = true;
  try {
    $("sub").textContent = "Lese Dateien im Projekt…";
    S.files = await TC.listAllFiles((folders, files) => { $("sub").textContent = "Lese Dateien im Projekt… " + folders + " Ordner, " + files + " Dateien"; });
    const cfg = await TC.readJson("config.json"); if (cfg) S.cfg = cfg;
    try { S.members = await TC.rest("projects/" + TC.project.id + "/users", { headers: { Range: "items=0-499" } }) || []; } catch (e) { S.members = []; }
    try { const me = await TC.rest("projects/" + TC.project.id + "/users/me"); S.isAdmin = !!me && me.role === "ADMIN"; if (me && me.id) TC.user.id = me.id; } catch (e) { S.isAdmin = false; }
    await PROC.load();
    if (S.cfg.planFileId && !S.files.some(f => f.id === S.cfg.planFileId)) throw new Error("Der gespeicherte Modellplan wurde im Projekt nicht mehr gefunden. Bitte unter «Einstellungen» neu wählen.");
    await loadWorkbook();
    renderSettings(); show();
  } catch (e) { fail(e); renderSettings(); showTab("set"); $("sub").textContent = TC.project ? TC.project.name : ""; }
  $("bRefresh").disabled = false;
}
async function start() {
  try {
    await TC.connect();
    if (!TC.isPopout) { TC.servePopout(); $("bPop").disabled = false; try { await TC.api.ui.setMenu({ title: "Freigabe", icon: new URL("../icon.png", location.href).href, command: "freigabe_main" }); } catch (e) { /* optional */ } }
    else $("bPop").hidden = true;
    await TC.getProject(); TC.user = await TC.api.user.getUser(); await TC.getToken();
    await refresh();
  } catch (e) { fail(e); $("sub").textContent = "Keine Verbindung"; }
}
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => showTab(b.dataset.tab));
["fObj", "fFach", "fStat"].forEach(id => $(id).onchange = renderPlan);
let deb = null; $("fQ").oninput = () => { clearTimeout(deb); deb = setTimeout(renderPlan, 150); };
/* ---- Modelldetail: Prozess, Voten, Stimmabgabe ---- */
let detailRow = null;
const votePill = v => '<span class="pill ' + (v ? (v.value === "nok" ? "p-bad" : "p-ok") : "p-wait") + '">' + (v ? PROC.VOTES[v.value] : "offen") + '</span>';
async function renderDetail(msg) {
  const row = detailRow, p = row.proc = PROC.state(S.cfg, row), cur = p.stages[Math.min(p.index, p.stages.length - 1)], me = myId();
  for (const st of p.stages) for (const v of Object.values(st.votes)) await PROC.content(v);
  let h = '<div class="top"><h2 style="margin:0">' + esc(row.datei) + '</h2><button class="sm" id="dClose">Schliessen</button></div>' +
    '<p class="mut small">' + esc(row.objekt + " · " + row.modell + " · " + row.bauteil) + ' · Ordner ' + esc(row.file.path || "/") + ' · aktuelle Version vom ' + fmtDate(row.file.modifiedOn) + ' · <a href="#" id="d3d">im 3D-Viewer öffnen</a></p>';
  if (msg) h += '<div class="hint">' + esc(msg) + '</div>';
  h += '<div class="steps">' + p.stages.map((st, i) => '<div class="st ' + (st.complete ? (st.result === "nok" ? "bad" : "done") : (i === p.index ? "cur" : "")) + '"><b>' + (i + 1) + ' ' + esc(st.name) + '</b>' +
    (st.complete ? (st.result === "nok" ? "zurückgewiesen" : "abgeschlossen") + " " + fmtDate(st.doneTs) : (i === p.index ? Object.keys(st.votes).length + " von " + st.persons.length + " Stimmen" : "offen")) + '</div>').join("") + '</div>';
  if (p.status === "released") h += '<div class="hint"><b>Freigegeben.</b> Alle Stufen sind für diese Version abgeschlossen.</div>';
  if (p.status === "rejected") h += '<div class="warn"><b>Zurückgewiesen in «' + esc(cur.name) + '».</b> Die Prüfung beginnt wieder bei der ersten Stufe, sobald eine neue Version hochgeladen ist.</div>';
  if (p.status === "unassigned") h += '<div class="warn"><b>Für «' + esc(cur.name) + '» ist niemand zugewiesen.</b> ' + (S.isAdmin ? "Bitte unten Personen zuweisen oder die Kürzel in den Einstellungen zuordnen." : "Bitte an die Projektadministration wenden.") + '</div>';
  p.stages.forEach((st, i) => {
    if (i > p.index && p.status !== "released") return;
    h += '<h2>' + (i + 1) + ' ' + esc(st.name) + (st.closedEarly ? ' <span class="pill p-wait">vorzeitig abgeschlossen</span>' : '') + '</h2>';
    h += st.persons.map(u => { const v = st.votes[u], c = v && v.content && v.content.kommentar; return '<div class="vote"><span><b>' + esc(nameOf(u)) + '</b>' + (v ? ' <span class="mut small">' + fmtTime(v.ts) + '</span>' : '') + '</span>' + votePill(v) + (c ? '<span class="c">' + esc(c) + '</span>' : '') + (v && v.content && v.content.bcf ? '<span class="c">BCF-Thema: ' + esc(v.content.bcf.titel || v.content.bcf.guid || "erstellt") + '</span>' : '') + '</div>'; }).join("") || '<p class="mut small">Niemand zugewiesen.</p>';
    if (S.isAdmin && !st.complete) h += '<div class="btns"><button class="sm" data-assign="' + esc(st.key) + '">Prüfende für dieses Modell ändern</button>' + (i === p.index && Object.keys(st.votes).length && Object.keys(st.votes).length < st.persons.length ? '<button class="sm" data-early="' + esc(st.key) + '">Stufe ohne fehlende Stimmen abschliessen</button>' : '') + '</div>';
  });
  if (p.status === "running" && cur.persons.includes(me)) {
    const mine = cur.votes[me];
    h += '<div class="form"><b>Mein Votum · ' + esc(cur.name) + '</b>' + (mine ? ' <span class="mut small">(bereits abgegeben, änderbar bis alle abgestimmt haben)</span>' : '') + '<div style="margin-top:6px">' +
      Object.entries(PROC.VOTES).map(([k, t]) => '<label><input type="radio" name="vote" value="' + k + '"' + (mine && mine.value === k ? " checked" : "") + '> ' + t + '</label>').join("") +
      '</div><textarea id="dComment" placeholder="Bemerkungen / Befunde (Pflicht bei «mit Bemerkungen» und «nicht i.O.»)">' + esc(mine && mine.content && mine.content.kommentar || "") + '</textarea><div class="btns"><button class="pri" id="dVote">Votum abgeben</button><span class="mut small" id="dMsg"></span></div></div>';
  }
  const old = PROC.otherVersions(row);
  if (old.length) h += '<h2>Frühere Versionen</h2>' + old.map(vid => { const o = PROC.state(S.cfg, row, vid), last = o.stages[Math.min(o.index, o.stages.length - 1)];
    return '<div class="vote"><span>Fassung ' + esc(String(vid).slice(0, 10)) + '</span><span class="pill ' + (o.status === "rejected" ? "p-bad" : o.status === "released" ? "p-ok" : "p-n") + '">' + (o.status === "rejected" ? "zurückgewiesen in " + esc(last.name) : o.status === "released" ? "freigegeben" : "nicht abgeschlossen (" + esc(last.name) + ")") + '</span></div>'; }).join("");
  $("dlgBody").innerHTML = h;
}
async function openDetail(row) { detailRow = row; $("dlgBody").textContent = "Lade…"; if (!$("dlg").open) $("dlg").showModal(); try { await renderDetail(); } catch (e) { $("dlgBody").textContent = "Fehler: " + e.message; } }
async function afterChange(text) {
  const n = await PROC.notifyNext(S.cfg, detailRow, nameOf);
  let msg = text;
  if (n.sent) msg += n.stage === "rej" ? " Die Modellierenden wurden per ToDo über die Rückweisung informiert." : " " + n.sent + " ToDo(s) für die nächste Stufe angelegt.";
  if (n.errors.length) msg += " Nicht benachrichtigt: " + n.errors.join("; ");
  detailRow.proc = PROC.state(S.cfg, detailRow);
  renderPlan(); renderMine(); await renderDetail(msg);
}
$("dlg").addEventListener("click", async e => {
  const t = e.target.closest("button, a"); if (!t) return;
  const row = detailRow;
  try {
    if (t.id === "dClose") return $("dlg").close();
    if (t.id === "d3d") { e.preventDefault(); $("dlg").close(); return open3d(row.file); }
    if (t.id === "dVote") {
      const val = ($("dlg").querySelector("input[name=vote]:checked") || {}).value, com = $("dComment").value.trim(), msg = $("dMsg");
      if (!val) { msg.textContent = "Bitte ein Votum wählen."; return; }
      if (val !== "ok" && !com) { msg.textContent = "Bitte eine Bemerkung bzw. den Befund eintragen."; return; }
      t.disabled = true; msg.textContent = "Speichere…";
      await PROC.load(); // neuesten Stand holen, bevor geschrieben wird
      const before = PROC.state(S.cfg, row), st = before.stages[before.index];
      if (before.status !== "running" || !st.persons.includes(myId())) { await renderDetail("Der Stand hat sich in der Zwischenzeit geändert; dein Votum wurde nicht gespeichert."); return; }
      const content = { kommentar: com, datei: row.datei, stufe: st.name }, prev = st.votes[myId()];
      let bcfMsg = "";
      if (val === "nok") {
        const old = prev && prev.content && prev.content.bcf;
        if (old) { content.bcf = old; bcfMsg = " Das bestehende BCF-Thema bleibt bestehen."; }
        else try {
          msg.textContent = "Erstelle BCF-Thema…";
          const t = await BCF.createTopic({ title: "Nicht i.O.: " + row.datei + " (" + st.name + ")", description: com + "\n\nModell: " + row.datei + "\nStufe: " + st.name + "\nGeprüft von: " + nameOf(myId()) + "\nErstellt durch die Freigabe-Extension.",
            assignedTo: emailOf(before.stages[0].persons[0]), dueDate: new Date(Date.now() + 7 * 864e5).toISOString() });
          content.bcf = { guid: t.guid, titel: t.title };
          bcfMsg = " Ein BCF-Thema wurde erstellt" + (t._hinweis ? " (" + t._hinweis + ")" : "") + ".";
        } catch (err) { bcfMsg = " Das BCF-Thema konnte nicht erstellt werden: " + ((err && err.message) || err); }
      }
      await PROC.write({ fileId: row.key, versionId: row.fassung, stage: st.key, type: "vote", value: val }, content);
      await PROC.closeOwnTodo(st);
      return afterChange("Dein Votum ist gespeichert." + bcfMsg);
    }
    if (t.dataset.early) {
      t.disabled = true;
      await PROC.write({ fileId: row.key, versionId: row.fassung, stage: t.dataset.early, type: "close" }, { datei: row.datei, grund: "Vorzeitiger Abschluss durch Admin" });
      return afterChange("Die Stufe wurde ohne die fehlenden Stimmen abgeschlossen.");
    }
    if (t.dataset.assign) {
      const key = t.dataset.assign, st = row.proc.stages.find(x => x.key === key), sel = await pickPersons("Prüfende für dieses Modell: " + st.name, st.persons);
      if (!sel) return;
      S.cfg.modell = S.cfg.modell || {}; const k = row.datei.toLowerCase(); S.cfg.modell[k] = S.cfg.modell[k] || {};
      if (sel.length) S.cfg.modell[k][key] = sel; else delete S.cfg.modell[k][key];
      await TC.writeJson("config.json", cfgForSave());
      return afterChange("Die Zuweisung ist gespeichert.");
    }
  } catch (err) { await renderDetail("Fehler: " + ((err && err.message) || err)); }
});
document.addEventListener("click", e => {
  const b = e.target.closest("button.det"); if (b) { const row = S.rows.find(x => String(x.n) === b.dataset.n); if (row) openDetail(row); return; }
  const a = e.target.closest("#tMine a.open3d"); if (a) { e.preventDefault(); const row = S.rows.find(x => String(x.n) === a.dataset.n); if (row && row.file) open3d(row.file); }
});

async function open3d(file) {
  try {
    const ok = await TC.api.extension.goTo("3dviewer", { projectId: TC.project.id, modelId: file.id, versionId: file.versionId });
    if (ok === false) throw new Error("Trimble Connect hat den 3D-Viewer nicht geöffnet.");
  } catch (e) { fail(new Error("«" + file.name + "» konnte nicht im 3D-Viewer geöffnet werden: " + ((e && e.message) || e))); }
}
$("tPlan").addEventListener("click", e => {
  const a = e.target.closest("a.open3d"); if (!a) return;
  e.preventDefault();
  const row = S.rows.find(x => String(x.n) === a.dataset.n); if (row && row.file) open3d(row.file);
});
$("bRefresh").onclick = refresh;
$("bPop").onclick = () => { if (!TC.openPopout("project", "app.html")) fail(new Error("Das Fenster wurde blockiert (Popup-Blocker).")); };
$("lTest").href = "test.html?v=" + Date.now();
start();
}
