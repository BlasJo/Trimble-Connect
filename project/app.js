/* Projekt-Extension: Übersicht nach Modellplan (Etappe 2) */
"use strict";
{
const $ = id => document.getElementById(id), esc = s => TC.esc(s);
const S = { cfg: {}, files: [], wb: null, plan: null, rows: [], extra: [], dups: [] };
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
    let status = "offen";
    if (f) status = "geliefert"; else if (t !== null && t < today) status = "ueberfaellig"; else if (t !== null && t - today <= SOON_DAYS * DAY) status = "bald";
    return Object.assign({}, it, { due: t, file: f, copies: hits.length, status });
  });
  S.extra = ifc.filter(f => !planned.has(f.name.toLowerCase()));
  S.dups = [...byName.values()].filter(v => v.length > 1);
}
const STATUS = { geliefert: ["geliefert", "p-ok"], ueberfaellig: ["überfällig", "p-bad"], bald: ["bald fällig", "p-wait"], offen: ["nicht geliefert", "p-n"] };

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
  fillSelect($("fStat"), "Status: alle", Object.entries(STATUS).map(([k, v]) => [k, v[0]]), true);
}
function renderPlan() {
  const q = $("fQ").value.trim().toLowerCase(), o = $("fObj").value, f = $("fFach").value, st = $("fStat").value;
  const rows = S.rows.filter(r => (!o || r.objekt === o) && (!f || r.fach === f) && (!st || r.status === st) &&
    (!q || [r.datei, r.modell, r.bauteil, r.z, r.ing, r.buero, r.objekt].join(" ").toLowerCase().includes(q)));
  const cnt = k => S.rows.filter(r => r.status === k).length;
  $("kpis").innerHTML = [["Modelle im Plan", S.rows.length], ["geliefert", cnt("geliefert")], ["überfällig", cnt("ueberfaellig")], ["bald fällig (" + SOON_DAYS + " Tage)", cnt("bald")], ["nicht geliefert", cnt("offen")]]
    .map(k => '<div class="kpi"><b>' + k[1] + '</b><span class="small mut">' + esc(k[0]) + '</span></div>').join("");
  $("count").textContent = rows.length + " von " + S.rows.length + " angezeigt";
  let html = '<tr><th>Modell (Dateiname gemäss Modellplan)</th><th>Fachbereich</th><th>Fachmodell</th><th>Bauteil</th><th>Z</th><th>ING</th><th>' + esc(S.cfg.dueCol || "Termin") + '</th><th>Status</th><th>Im Projekt seit</th><th>Ordner</th></tr>', last = null;
  for (const r of rows) {
    if (r.objekt !== last) { last = r.objekt; html += '<tr class="grp"><td colspan="10">' + esc(r.objekt) + '</td></tr>'; }
    const s = STATUS[r.status];
    html += '<tr><td>' + (r.file ? '<a href="#" class="open3d" data-n="' + r.n + '" title="Im 3D-Viewer öffnen">' + esc(r.datei) + '</a>' : esc(r.datei)) + '</td><td>' + esc(r.fach) + '</td><td>' + esc(r.modell) + '</td><td>' + esc(r.bauteil) + '</td><td>' + esc(r.z) + '</td><td>' + esc(r.ing) +
      '</td><td class="nw">' + fmtDate(r.due) + '</td><td class="nw"><span class="pill ' + s[1] + '">' + s[0] + '</span>' + (r.copies > 1 ? ' <span class="pill p-wait">' + r.copies + '× abgelegt</span>' : '') +
      '</td><td class="nw">' + (r.file ? fmtDate(r.file.modifiedOn) : "") + '</td><td>' + esc(r.file ? r.file.path || "/" : "") + '</td></tr>';
  }
  if (!rows.length) html += '<tr><td colspan="10" class="mut">Keine Modelle für diese Auswahl.</td></tr>';
  $("tPlan").innerHTML = html;
}
function renderLists() {
  $("nExtra").textContent = "(" + S.extra.length + ")"; $("nDup").textContent = "(" + S.dups.length + ")";
  $("tExtra").innerHTML = '<tr><th>Datei</th><th>Ordner</th><th>Geändert</th></tr>' + (S.extra.map(f => '<tr><td>' + esc(f.name) + '</td><td>' + esc(f.path || "/") + '</td><td class="nw">' + fmtDate(f.modifiedOn) + '</td></tr>').join("") || '<tr><td colspan="3" class="mut">Alle IFC-Dateien im Projekt stehen im Modellplan.</td></tr>');
  $("tDup").innerHTML = '<tr><th>Datei</th><th>Ordner</th><th>Geändert</th></tr>' + (S.dups.map(g => g.map((f, i) => '<tr><td>' + (i ? "" : esc(f.name)) + '</td><td>' + esc(f.path || "/") + '</td><td class="nw">' + fmtDate(f.modifiedOn) + '</td></tr>').join("")).join("") || '<tr><td colspan="3" class="mut">Keine Doppelablagen gefunden.</td></tr>');
}
function showTab(name) {
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  ["plan", "extra", "dup", "set"].forEach(t => $("tab-" + t).hidden = t !== name);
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
    const f = S.files.find(x => x.id === S.cfg.planFileId);
    await TC.writeJson("config.json", { version: 1, planFileId: S.cfg.planFileId, planName: f ? f.name : "", sheet: S.cfg.sheet, dueCol: S.cfg.dueCol, geaendertVon: TC.user && TC.user.email, geaendertAm: new Date().toISOString() });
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
    const cfg = await TC.readJson("config.json"); if (cfg) S.cfg = { planFileId: cfg.planFileId, sheet: cfg.sheet, dueCol: cfg.dueCol };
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
