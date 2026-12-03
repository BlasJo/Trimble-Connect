/* Prüf-Panel im 3D-Viewer: Auftrag (Freigabe), SmartViews, IDS-Prüfung */
"use strict";
{
const $ = id => document.getElementById(id), esc = s => TC.esc(s);
const V = { models: [], model: null, fileId: null, versionId: null, read: null /* Modell-ID des eingelesenen Modells */, runtime: [] /* Bauteil-Index -> Viewer-ID */, byRuntime: new Map(),
  ctx: null, row: null, rowNote: "", key: null, fassung: null, svSets: [], svView: null, svRes: null, ids: null, idsName: "", res: null, open: -1, failIndex: null, local: {} };
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const fmtDate = d => d ? new Date(d).toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
const fmtTime = d => new Date(d).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const status = t => { $("status").textContent = t; };
const bar = f => { $("bar").hidden = f === null; if (f !== null) $("bar").firstElementChild.style.width = Math.round(f * 100) + "%"; };
const fail = e => { const b = $("err"); b.hidden = false; b.textContent = "Fehler: " + ((e && e.message) || e); console.error(e); };
const clearErr = () => { $("err").hidden = true; };
const sel = idx => ({ modelObjectIds: [{ modelId: V.read, objectRuntimeIds: idx }] });
const rtOf = els => els.map(e => V.runtime[typeof e === "number" ? e : e.i]).filter(x => x !== undefined && x !== null);

/* ---------- Reiter ---------- */
document.querySelector(".tabs").addEventListener("click", e => {
  const b = e.target.closest("button[data-tab]"); if (!b) return;
  for (const x of document.querySelectorAll(".tabs button")) x.classList.toggle("on", x === b);
  for (const t of ["job", "sv", "ids"]) $("tab-" + t).hidden = t !== b.dataset.tab;
});

/* ---------- Modelle im Viewer ---------- */
async function loadModels() {
  let list = []; try { list = await TC.api.viewer.getModels("loaded") || []; } catch (e) { list = []; }
  V.models = list.filter(m => /\.ifc$/i.test(m.name || ""));
  const prev = $("model").value;
  $("model").innerHTML = V.models.length ? V.models.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>').join("") : '<option value="">Kein IFC-Modell eingeblendet</option>';
  if (V.models.some(m => m.id === prev)) $("model").value = prev;
  await pickModel();
}
async function pickModel() {
  const m = V.models.find(x => x.id === $("model").value) || null;
  if ((m && m.id) === (V.model && V.model.id)) return;
  V.model = m; V.read = null; V.res = null; V.svRes = null; V.failIndex = null; V.fileId = null; V.versionId = null;
  $("idsOut").hidden = true; $("svLegend").innerHTML = ""; markView(null);
  if (!m) { status("Bitte im Viewer ein IFC-Modell einblenden."); renderJob(); updateButtons(); return; }
  let lf = null; try { lf = await TC.api.viewer.getLoadedModel(m.id); } catch (e) { /* ohne Angaben weiter */ }
  V.cand = [[lf && lf.file && lf.file.id, lf && lf.versionId], [lf && lf.id, lf && lf.versionId], [m.id, m.versionId], [m.id, null]].filter(c => c[0]);
  V.fileId = V.cand[0][0]; V.versionId = (lf && lf.versionId) || m.versionId || null;
  status("Modell gewählt. Es wird eingelesen, sobald eine Prüfung gestartet wird.");
  matchRow(); renderJob(); updateButtons();
}
$("model").onchange = () => pickModel().catch(fail);

/* IFC herunterladen, lesen und den Bauteilen im Viewer zuordnen (einmal je Modell) */
let reading = null;
function ensureModel() {
  if (V.read && V.model && V.read === V.model.id) return Promise.resolve();
  if (reading) return reading;
  return (reading = (async () => {
    const m = V.model; if (!m) throw new Error("Kein IFC-Modell gewählt.");
    clearErr(); bar(0.05); status("IFC-Datei wird heruntergeladen…");
    let url = null, err = null;
    for (const [fid, vid] of V.cand) { try { url = await TC.downloadUrl(fid, vid); V.fileId = fid; break; } catch (e) { err = e; } }
    if (!url) throw err || new Error("Die Datei zum Modell wurde nicht gefunden.");
    const res = await fetch(url); if (!res.ok) throw new Error("Download fehlgeschlagen (HTTP " + res.status + ").");
    const bytes = new Uint8Array(await res.arrayBuffer());
    bar(0.3);
    const info = await MODEL.read(bytes, t => status(t));
    bar(0.7); status("Bauteile werden dem Viewer zugeordnet…");
    V.runtime = new Array(MODEL.elements.length); V.byRuntime = new Map();
    const convert = async conv => {
      let n = 0;
      for (const part of chunk(MODEL.elements, 1000)) {
        let ids = []; try { ids = await TC.api.viewer.convertToObjectRuntimeIds(m.id, part.map(el => conv(el.guid))); } catch (e) { ids = []; }
        part.forEach((el, i) => { if (ids[i] !== undefined && ids[i] !== null) { V.runtime[el.i] = ids[i]; V.byRuntime.set(ids[i], el); n++; } });
      }
      return n;
    };
    let n = await convert(g => g);
    if (!n) n = await convert(g => toUuid(g) || g);
    V.read = m.id; bar(null);
    status(info.elements + " Bauteile eingelesen (" + info.schema + ", " + (bytes.length / 1048576).toFixed(1) + " MB)" + (n < info.elements ? " · " + (info.elements - n) + " ohne Darstellung im Viewer" : ""));
  })().finally(() => { reading = null; bar(null); }));
}
function toUuid(g) {
  const C = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"; if (!g || g.length !== 22) return null;
  let n = 0n; for (const ch of g) { const i = C.indexOf(ch); if (i < 0) return null; n = n * 64n + BigInt(i); }
  const h = n.toString(16).padStart(32, "0").slice(-32);
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

/* ---------- Viewer: Farben und Auswahl ---------- */
async function resetColors() { await TC.api.viewer.setObjectState(undefined, { color: "reset", visible: "reset" }); }
async function paint(els, color) { for (const part of chunk(rtOf(els), 4000)) await TC.api.viewer.setObjectState(sel(part), { color }); }
async function hide(els) { for (const part of chunk(rtOf(els), 4000)) await TC.api.viewer.setObjectState(sel(part), { visible: false }); }
async function select(els) {
  const ids = rtOf(els);
  await TC.api.viewer.setSelection(sel(ids.slice(0, 20000)), "set");
  return ids.length;
}
const RED = { r: 214, g: 60, b: 50, a: 255 }, GREEN = { r: 58, g: 163, b: 90, a: 255 }, GREY = { r: 200, g: 200, b: 200, a: 60 };

/* ---------- Freigabestand (Auftrag) ---------- */
function matchRow() {
  V.row = null; V.rowNote = ""; V.key = null; V.fassung = null;
  if (!V.ctx || !V.model) return;
  const ids = (V.cand || []).map(c => c[0]), f = V.ctx.files.find(x => ids.includes(x.id)) || V.ctx.files.find(x => x.name.toLowerCase() === String(V.model.name).toLowerCase());
  const name = (f && f.name) || V.model.name;
  V.key = PROC.nameKey(name); V.fassung = (f && (f.hash || f.versionId)) || V.versionId || "unbekannt";
  const row = V.ctx.rows.find(r => f && r.keys.includes(f.id)) || V.ctx.rows.find(r => r.datei.toLowerCase() === String(name).toLowerCase());
  if (!row) { V.rowNote = V.ctx.plan ? "Dieses Modell steht nicht im Modellplan. Prüfungen sind möglich, eine Freigabe nicht." : "Es ist noch kein Modellplan eingerichtet (Projekt-Extension «Freigabe» → Einstellungen)."; return; }
  V.row = row; V.key = row.key;
  const same = f && row.file && (f.id === row.file.id || (f.hash && f.hash === row.file.hash));
  if (!same) V.rowNote = "Achtung: Im Viewer ist nicht die massgebende Fassung dieses Modells geöffnet (massgebend: Ordner " + ((row.file && row.file.path) || "/") + "). Ein Votum ist nur für die massgebende Fassung möglich.";
  else { V.fassung = row.fassung; if (f && V.versionId && f.versionId && V.versionId !== f.versionId) V.rowNote = "Achtung: Im Viewer ist eine ältere Version dieser Datei geöffnet. Bitte die neueste Version laden, bevor du abstimmst."; }
}
function idsSummary() { return V.res ? { datei: V.idsName, bestanden: V.res.pass, nichtBestanden: V.res.fail, nichtAnwendbar: V.res.na, bauteile: V.res.elements, bauteileMitFehlern: V.res.failedElements } : null; }
async function renderJob(msg) {
  const box = $("job");
  if (!V.model) { box.innerHTML = "Kein IFC-Modell eingeblendet."; return; }
  if (!V.ctx) { box.innerHTML = "Lade Freigabestand…"; return; }
  let h = msg ? '<div class="hint">' + esc(msg) + '</div>' : "";
  if (V.rowNote) h += '<div class="warn">' + esc(V.rowNote) + '</div>';
  const last = V.key && PROC.lastCheck(V.row ? V.row.keys : [V.key], V.row ? V.row.fassungen.concat(V.fassung) : [V.fassung]);
  const lastTxt = last ? '<p><b>Letzte gespeicherte IDS-Prüfung:</b> ' + fmtTime(last.ts) + ' · ' + esc(PROC.shortName(last.user)) + ' · ' + last.pass + ' bestanden, ' + last.fail + ' nicht bestanden, ' + last.na + ' nicht anwendbar</p>' : "";
  const row = V.row;
  if (!row) { box.className = "small"; box.innerHTML = h + lastTxt; return; }
  const p = row.proc = PROC.state(V.ctx.cfg, row), cur = p.stages[Math.min(p.index, p.stages.length - 1)], me = TC.user.id;
  for (const st of p.stages) for (const v of Object.values(st.votes)) await PROC.content(v);
  h += '<p><b>' + esc(row.objekt) + '</b> · ' + esc(row.modell) + (row.bauteil ? ' · ' + esc(row.bauteil) : '') + (row.due ? '<br>Termin: ' + fmtDate(row.due) : '') + '</p>';
  h += '<div class="steps">' + p.stages.map((st, i) => '<div class="st ' + (st.complete ? (st.result === "nok" ? "bad" : "done") : (i === p.index ? "cur" : "")) + '"><b>' + (i + 1) + ' ' + esc(st.name) + '</b>' +
    (st.complete ? (st.result === "nok" ? "zurückgewiesen" : "abgeschlossen") : (i === p.index ? Object.keys(st.votes).length + " von " + st.persons.length + " Stimmen" : "offen")) + '</div>').join("") + '</div>';
  if (p.status === "released") h += '<div class="hint"><b>Freigegeben.</b> Alle Stufen sind für diese Fassung abgeschlossen.</div>';
  if (p.status === "rejected") h += '<div class="warn"><b>Zurückgewiesen in «' + esc(cur.name) + '».</b> Die Prüfung beginnt neu, sobald eine neue Version hochgeladen ist.</div>';
  if (p.status === "unassigned") h += '<div class="warn"><b>Für «' + esc(cur.name) + '» ist niemand zugewiesen.</b> Zuweisung in der Extension «Freigabe».</div>';
  if (cur && p.status !== "released") {
    h += '<h2>' + esc(cur.name) + '</h2>' + (cur.persons.map(u => { const v = cur.votes[u], c = v && v.content && v.content.kommentar;
      return '<div class="vote"><span><b>' + esc(u === me ? "Du" : PROC.nameOf(u)) + '</b></span><span class="pill ' + (!v ? "p-n" : v.value === "nok" ? "p-bad" : v.value === "okb" ? "p-wait" : "p-ok") + '">' + (v ? PROC.VOTES[v.value] : "offen") + '</span>' + (c ? '<span class="c">' + esc(c) + '</span>' : '') + '</div>'; }).join("") || '<p class="mut">Niemand zugewiesen.</p>');
  }
  const canVote = p.status === "running" && cur.persons.includes(me) && !/^Achtung/.test(V.rowNote);
  if (canVote) {
    const mine = cur.votes[me], s = idsSummary();
    h += '<div class="form"><b>Mein Votum · ' + esc(cur.name) + '</b>' + (mine ? ' <span class="mut">(bereits abgegeben, änderbar bis alle abgestimmt haben)</span>' : '') + '<div style="margin-top:6px">' +
      Object.entries(PROC.VOTES).map(([k, t]) => '<label><input type="radio" name="vote" value="' + k + '"' + (mine && mine.value === k ? " checked" : "") + '> ' + t + '</label>').join("") +
      '</div><textarea id="jComment" placeholder="Bemerkungen / Befunde (Pflicht bei «mit Bemerkungen» und «nicht i.O.»)">' + esc(mine && mine.content && mine.content.kommentar || "") + '</textarea>' +
      '<p class="mut" style="margin:6px 0 0">' + (s ? "Das Ergebnis der IDS-Prüfung (" + s.bestanden + " bestanden, " + s.nichtBestanden + " nicht bestanden) wird mit dem Votum gespeichert. " : "Tipp: zuerst unter «IDS-Prüfung» prüfen; das Ergebnis wird dann mit dem Votum gespeichert. ") +
      'Bei «nicht i.O.» entsteht automatisch ein BCF-Thema mit der aktuellen Ansicht und den ausgewählten Bauteilen.</p>' +
      '<div class="btns"><button class="pri" id="jVote">Votum abgeben</button><span class="mut" id="jMsg"></span></div></div>';
  } else if (p.status === "running" && !cur.persons.includes(me)) h += '<p class="mut">Du bist in dieser Stufe nicht als prüfende Person eingetragen.</p>';
  box.className = "small"; box.innerHTML = h + lastTxt;
}
/* Aktuelle Ansicht aus dem Viewer für ein BCF-Thema */
async function viewpointFor(topicGuid, guids) {
  const v = TC.api.viewer; let camera = null, snapshot = null;
  try { camera = await v.getCamera(); } catch (e) { /* ohne Kamera */ }
  try { snapshot = await v.getSnapshot(); } catch (e) { /* ohne Bild */ }
  if (!guids) {
    guids = [];
    try { for (const s of (await v.getSelection()) || []) if (s.modelId === V.read) for (const id of s.objectRuntimeIds || []) { const el = V.byRuntime.get(id); if (el) guids.push(el.guid); } } catch (e) { /* ohne Auswahl */ }
  }
  return BCF.addViewpoint(topicGuid, { camera, guids, snapshot });
}
$("job").addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t || t.id !== "jVote") return;
  const val = ($("job").querySelector("input[name=vote]:checked") || {}).value, com = $("jComment").value.trim(), msg = $("jMsg");
  if (!val) { msg.textContent = "Bitte ein Votum wählen."; return; }
  if (val !== "ok" && !com) { msg.textContent = "Bitte eine Bemerkung bzw. den Befund eintragen."; return; }
  t.disabled = true; msg.textContent = "Speichere…";
  try {
    const s = idsSummary();
    const r = await PROC.vote(V.ctx.cfg, V.row, val, com, { extra: s ? { ids: s } : null, viewpoint: guid => viewpointFor(guid) });
    await renderJob(r.message);
  } catch (err) { t.disabled = false; msg.textContent = "Fehler: " + err.message; }
});

/* ---------- Dateien wählen (Projekt oder Computer) ---------- */
function fillFiles(selId, ext, defId, localKey) {
  const s = $(selId), files = V.ctx ? V.ctx.files.filter(f => f.name.toLowerCase().endsWith(ext)) : [], prev = s.value;
  s.innerHTML = '<option value="">– bitte wählen –</option>' + files.map(f => '<option value="' + esc(f.id) + '">' + esc((f.path || "") + f.name) + '</option>').join("") +
    (V.local[localKey] ? '<option value="@local">Vom Computer: ' + esc(V.local[localKey].name) + '</option>' : "") + '<option value="@pick">Datei vom Computer wählen…</option>';
  s.value = prev && [...s.options].some(o => o.value === prev) ? prev : (defId && files.some(f => f.id === defId) ? defId : "");
  return s.value;
}
async function fileText(selId, localKey) {
  const v = $(selId).value;
  if (v === "@local") return V.local[localKey];
  const f = V.ctx.files.find(x => x.id === v); if (!f) return null;
  return { name: f.name, text: new TextDecoder("utf-8").decode(await TC.downloadBytes(f.id)) };
}
function wireFile(selId, inputId, localKey, ext, onReady) {
  $(selId).onchange = async () => { if ($(selId).value === "@pick") { $(selId).value = ""; $(inputId).click(); return; } try { clearErr(); await onReady(); } catch (e) { fail(e); } };
  $(inputId).onchange = async () => {
    const f = $(inputId).files[0]; if (!f) return;
    try { clearErr(); V.local[localKey] = { name: f.name, text: await f.text() }; fillFiles(selId, ext, null, localKey); $(selId).value = "@local"; await onReady(); } catch (e) { fail(e); }
    $(inputId).value = "";
  };
}

/* ---------- SmartViews ---------- */
async function svLoad() {
  V.svSets = []; V.svRes = null; $("svList").hidden = true; $("svLegend").innerHTML = ""; $("svSetWrap").hidden = true; $("svAll").disabled = true;
  if (!$("svFile").value) { $("svMsg").textContent = "Datei wählen. Ein Klick auf eine SmartView färbt das Modell ein."; return; }
  $("svMsg").textContent = "Lese SmartViews…";
  const f = await fileText("svFile", "sv"); if (!f) return;
  V.svSets = SV.parse(f.text);
  $("svSet").innerHTML = V.svSets.map((s, i) => '<option value="' + i + '">' + esc(s.title) + ' (' + s.views.length + ')</option>').join("");
  $("svSetWrap").hidden = V.svSets.length < 2;
  svRenderList();
}
function svRenderList() {
  const set = V.svSets[+$("svSet").value || 0]; if (!set) return;
  $("svMsg").textContent = set.views.length + " SmartViews" + (set.description ? " · " + set.description : "") + ". Anklicken färbt das Modell ein.";
  $("svList").hidden = false; $("svAll").disabled = false;
  $("svList").innerHTML = set.views.map((v, i) => '<button class="it" data-i="' + i + '"><span></span><span class="n">' + esc(v.title) + '</span><span class="c" id="svc' + i + '"></span></button>').join("");
}
function markView(i) { for (const b of $("svList").querySelectorAll(".it")) b.classList.toggle("on", String(i) === b.dataset.i); }
async function svApply(i) {
  const set = V.svSets[+$("svSet").value || 0], view = set && set.views[i]; if (!view) return;
  await ensureModel(); markView(i);
  status("SmartView «" + view.title + "» wird angewendet…");
  const r = SV.evaluate(view, MODEL.elements); V.svRes = r; V.svView = view;
  await TC.api.viewer.setObjectState(undefined, { color: "reset", visible: "reset" });
  if (r.shown.size < MODEL.elements.length) await hide(MODEL.elements.filter(el => !r.shown.has(el)));
  for (const g of r.groups) if (g.color) await paint(g.els, g.color);
  svCount(i, r);
  $("svLegend").innerHTML = '<h2>' + esc(view.title) + '</h2>' + (r.unsupported.length ? '<div class="warn small">Nicht unterstützt und darum übersprungen: ' + esc(r.unsupported.join(", ")) + '</div>' : '') +
    '<p class="small mut">' + r.shown.size + ' Bauteile' + (r.missing ? ' · <b style="color:var(--bad)">' + r.missing + ' ohne Wert</b>' : ' · alle mit Wert') + '. Klick auf eine Zeile wählt die Bauteile im Modell aus.</p>' +
    '<div class="lst">' + r.groups.map((g, k) => '<button class="it" data-g="' + k + '"><span class="sw" style="background:' + (g.color ? SV.hex(g.color) : "#fff") + ';opacity:' + (g.color && g.color.a < 255 ? .45 : 1) + '"></span><span class="n">' + esc(g.label) + '</span><span class="c">' + g.els.length + '</span></button>').join("") + '</div>';
  status("SmartView «" + view.title + "» angewendet.");
}
function svCount(i, r) { const c = $("svc" + i); if (c) c.innerHTML = r.missing ? '<span class="pill p-bad">' + r.missing + ' ohne Wert</span>' : '<span class="pill p-ok">vollständig</span>'; }
$("svList").addEventListener("click", e => { const b = e.target.closest(".it"); if (b) svApply(+b.dataset.i).catch(fail); });
$("svLegend").addEventListener("click", async e => {
  const b = e.target.closest(".it"); if (!b || !V.svRes) return;
  try { const g = V.svRes.groups[+b.dataset.g], n = await select(g.els); status(n + " Bauteile ausgewählt: " + g.label); } catch (err) { fail(err); }
});
$("svSet").onchange = svRenderList;
$("svReset").onclick = $("idsReset").onclick = () => resetColors().then(() => { markView(null); status("Farben zurückgesetzt."); }).catch(fail);
$("svAll").onclick = async () => {
  try {
    await ensureModel(); const set = V.svSets[+$("svSet").value || 0]; let bad = 0;
    for (let i = 0; i < set.views.length; i++) { const r = SV.evaluate(set.views[i], MODEL.elements); svCount(i, r); if (r.missing) bad++; if (i % 3 === 2) await new Promise(x => setTimeout(x, 0)); }
    status(set.views.length + " SmartViews ausgewertet: " + (set.views.length - bad) + " vollständig, " + bad + " mit fehlenden Werten.");
  } catch (e) { fail(e); }
};

/* ---------- IDS-Prüfung ---------- */
async function idsLoad() {
  V.ids = null; $("idsRun").disabled = true; $("idsOut").hidden = true; V.res = null;
  if (!$("idsFile").value) { $("idsMsg").textContent = "IDS-Datei wählen und Prüfung starten."; return; }
  $("idsMsg").textContent = "Lese IDS-Datei…";
  const f = await fileText("idsFile", "ids"); if (!f) return;
  V.ids = IDS.parse(f.text); V.idsName = f.name;
  $("idsMsg").textContent = (V.ids.title || f.name) + " · " + V.ids.specs.length + " Anforderungen" + (V.ids.date ? " · Stand " + V.ids.date : "") + (V.ids.warnings.length ? " · " + V.ids.warnings.length + " Hinweise beim Lesen" : "");
  updateButtons();
}
function updateButtons() { $("idsRun").disabled = !(V.ids && V.model); }
$("idsRun").onclick = async () => {
  const b = $("idsRun"); b.disabled = true; clearErr();
  try {
    await ensureModel();
    let els = MODEL.elements, note = "";
    if ($("oVisible").checked) {
      const vis = new Set();
      const list = await TC.api.viewer.getObjects(undefined, { visible: true }) || [];
      for (const mo of list) if (mo.modelId === V.read) for (const o of mo.objects || []) vis.add(o.id);
      els = els.filter(el => vis.has(V.runtime[el.i])); note = " (nur sichtbare)";
      if (!els.length) throw new Error("Es ist kein Bauteil dieses Modells sichtbar.");
    }
    status("IDS-Prüfung läuft…"); bar(0);
    V.res = await IDS.run(V.ids, els, { strict: $("oStrict").checked, strictTypes: $("oTypes").checked, onProgress: (d, n) => { bar(d / n); status("IDS-Prüfung läuft… " + d + " / " + n + " Anforderungen"); } });
    V.res.note = note; V.res.checked = els; V.failIndex = null; V.open = -1;
    bar(null); status("IDS-Prüfung abgeschlossen: " + els.length + " Bauteile" + note + ", " + V.ids.specs.length + " Anforderungen, " + (V.res.ms / 1000).toFixed(1) + " s.");
    $("idsFilter").value = V.res.fail ? "fail" : "";
    idsRender(); renderJob();
  } catch (e) { bar(null); fail(e); }
  b.disabled = false;
};
function idsRender() {
  const R = V.res; if (!R) return;
  $("idsOut").hidden = false;
  $("idsKpi").innerHTML = [["bestanden", R.pass, "ok"], ["nicht bestanden", R.fail, "bad"], ["nicht anwendbar", R.na, "mut"], ["Bauteile mit Fehlern", R.failedElements + " / " + R.elements, R.failedElements ? "bad" : "ok"]]
    .map(k => '<div class="kpi"><b style="color:var(--' + k[2] + ')">' + k[1] + '</b>' + k[0] + '</div>').join("");
  const flt = $("idsFilter").value, q = $("idsSearch").value.trim().toLowerCase();
  const rows = R.results.map((r, i) => [r, i]).filter(([r]) => (!flt || r.status === flt) && (!q || r.spec.name.toLowerCase().includes(q)));
  $("idsCount").textContent = rows.length + " von " + R.results.length + " Anforderungen";
  const pill = r => r.status === "pass" ? '<span class="pill p-ok">ok</span>' : r.status === "fail" ? '<span class="pill p-bad">Fehler</span>' : '<span class="pill p-n">n. a.</span>';
  $("idsList").innerHTML = rows.slice(0, 600).map(([r, i]) => '<button class="it' + (i === V.open ? " on" : "") + '" data-i="' + i + '">' + pill(r) + '<span class="n">' + esc(r.spec.name) + '</span><span class="c">' +
    (r.status === "na" ? "" : r.failEls.length ? r.failEls.length + " / " + r.applicable : r.applicable) + '</span></button>' + (i === V.open ? idsDetail(r, i) : "")).join("") || '<div class="det2">Keine Anforderung in dieser Auswahl.</div>';
}
function idsDetail(r, i) {
  const sp = r.spec, counts = new Array(r.reasons.length).fill(0); for (const w of r.failWhy) counts[w]++;
  const order = counts.map((c, k) => [c, k]).sort((a, b) => b[0] - a[0]);
  return '<div class="det2">' + (sp.description ? '<p>' + esc(sp.description) + '</p>' : '') +
    '<b>Gilt für</b><ul>' + sp.applicability.map(f => '<li>' + esc(IDS.facetText(f)) + '</li>').join("") + '</ul>' +
    '<b>Verlangt</b><ul>' + sp.requirements.map(f => '<li>' + esc(IDS.facetText(f)) + (f.cardinality !== "required" ? " (" + (f.cardinality === "optional" ? "freiwillig" : "verboten") + ")" : "") + '</li>').join("") + '</ul>' +
    (r.note ? '<p>' + esc(r.note) + '</p>' : '') +
    (r.failEls.length ? '<b>' + r.failEls.length + ' von ' + r.applicable + ' Bauteilen nicht in Ordnung</b><ul>' + order.slice(0, 30).map(([c, k]) => '<li><a href="#" data-why="' + k + '" data-i="' + i + '">' + c + ' ×</a> ' + esc(r.reasons[k]) + '</li>').join("") + (order.length > 30 ? '<li>… ' + (order.length - 30) + ' weitere Begründungen (siehe Excel)</li>' : '') + '</ul>' +
      '<div class="btns"><button class="sm" data-act="show" data-i="' + i + '">Im Modell zeigen</button><button class="sm" data-act="select" data-i="' + i + '">Nur auswählen</button><button class="sm" data-act="bcf" data-i="' + i + '">BCF-Thema erstellen</button></div><span class="mut" id="idsAct' + i + '"></span>'
      : (r.status === "pass" ? '<p>Alle ' + r.applicable + ' Bauteile erfüllen die Anforderung.</p>' : '')) + '</div>';
}
$("idsFilter").onchange = () => { V.open = -1; idsRender(); };
$("idsSearch").oninput = () => { V.open = -1; idsRender(); };
$("idsList").addEventListener("click", async e => {
  const a = e.target.closest("a[data-why]"), act = e.target.closest("button[data-act]"), it = e.target.closest("button.it");
  try {
    if (a) { e.preventDefault(); const r = V.res.results[+a.dataset.i], k = +a.dataset.why, els = r.failEls.filter((x, n) => r.failWhy[n] === k); const n = await select(els); status(n + " Bauteile ausgewählt."); return; }
    if (act) {
      const i = +act.dataset.i, r = V.res.results[i], out = $("idsAct" + i);
      if (act.dataset.act === "select") { const n = await select(r.failEls); status(n + " Bauteile ausgewählt."); }
      if (act.dataset.act === "show") {
        const bad = new Set(r.failEls);
        await resetColors(); await paint(V.res.checked.filter(el => !bad.has(el.i)), GREY); await paint(r.failEls, RED);
        const n = await select(r.failEls); status(n + " fehlerhafte Bauteile rot markiert und ausgewählt.");
      }
      if (act.dataset.act === "bcf") {
        act.disabled = true; out.textContent = "Erstelle BCF-Thema…";
        const counts = new Array(r.reasons.length).fill(0); for (const w of r.failWhy) counts[w]++;
        const text = "IDS-Anforderung «" + r.spec.name + "» ist bei " + r.failEls.length + " von " + r.applicable + " Bauteilen nicht erfüllt.\n\nModell: " + V.model.name + "\nIDS: " + V.idsName + "\n\n" +
          counts.map((c, k) => [c, k]).sort((x, y) => y[0] - x[0]).slice(0, 15).map(([c, k]) => "- " + c + " × " + r.reasons[k]).join("\n") + "\n\nErstellt durch die Prüf-Extension.";
        const t = await BCF.createTopic({ title: "IDS: " + r.spec.name + " (" + V.model.name + ")", description: text });
        let extra = "";
        try { await select(r.failEls); await viewpointFor(t.guid, r.failEls.slice(0, 500).map(x => MODEL.elements[x].guid)); extra = " mit Ansicht und " + Math.min(500, r.failEls.length) + " Bauteilen"; } catch (err) { extra = " (ohne Ansicht: " + err.message.slice(0, 80) + ")"; }
        out.textContent = "BCF-Thema erstellt" + extra + "."; act.disabled = false;
      }
      return;
    }
    if (it) { const i = +it.dataset.i; V.open = V.open === i ? -1 : i; idsRender(); }
  } catch (err) { fail(err); if (act) act.disabled = false; }
});
$("idsColor").onclick = async () => {
  try {
    const R = V.res;
    await resetColors();
    await paint(R.checked.filter(el => !R.failedSet.has(el.i)), GREEN); await paint([...R.failedSet], RED);
    status("Eingefärbt: rot = mindestens eine Anforderung nicht erfüllt (" + R.failedElements + "), grün = in Ordnung (" + (R.elements - R.failedElements) + ").");
  } catch (e) { fail(e); }
};
/* Auswahl im Viewer: zeigen, welche Anforderungen das Bauteil nicht erfüllt */
function showSelection(data) {
  const box = $("idsSel"); if (!V.res || !V.read) { box.hidden = true; return; }
  const hit = (data || []).find(s => s.modelId === V.read && (s.objectRuntimeIds || []).length);
  if (!hit || hit.objectRuntimeIds.length !== 1) { box.hidden = true; return; }
  const el = V.byRuntime.get(hit.objectRuntimeIds[0]); if (!el) { box.hidden = true; return; }
  if (!V.failIndex) { V.failIndex = new Map(); V.res.results.forEach((r, si) => r.failEls.forEach((x, n) => { const l = V.failIndex.get(x); l ? l.push([si, r.failWhy[n]]) : V.failIndex.set(x, [[si, r.failWhy[n]]]); })); }
  const f = V.failIndex.get(el.i) || [];
  box.hidden = false;
  box.innerHTML = '<b>' + esc(el.name || "(ohne Name)") + '</b> · ' + esc(el.cls) + '<br>' + (f.length ? f.length + ' Anforderung(en) nicht erfüllt:<ul style="margin:4px 0;padding-left:18px">' + f.slice(0, 12).map(([si, w]) => '<li><b>' + esc(V.res.results[si].spec.name) + '</b>: ' + esc(V.res.results[si].reasons[w]) + '</li>').join("") + (f.length > 12 ? '<li>… ' + (f.length - 12) + ' weitere</li>' : '') + '</ul>' : 'Alle geprüften Anforderungen sind erfüllt.');
}
/* Excel-Bericht */
function workbook() {
  const R = V.res, wb = XLSX.utils.book_new(), st = { pass: "bestanden", fail: "nicht bestanden", na: "nicht anwendbar" };
  const head = [["IDS-Prüfbericht"], ["Modell", V.model.name], ["IDS-Datei", V.idsName], ["Datum", new Date().toLocaleString("de-CH")], ["Geprüft von", PROC.nameOf(TC.user.id)],
    ["Geprüfte Bauteile" + (R.note || ""), R.elements], ["Bauteile mit Fehlern", R.failedElements], ["Anforderungen bestanden", R.pass], ["Anforderungen nicht bestanden", R.fail], ["Anforderungen nicht anwendbar", R.na],
    ["Optionen", ($("oStrict").checked ? "IDS streng; " : "") + ($("oTypes").checked ? "Datentyp genau" : "Datentyp tolerant")], [],
    ["Anforderung", "Ergebnis", "Passende Bauteile", "Fehlerhafte Bauteile", "Hinweis"]];
  const ws1 = XLSX.utils.aoa_to_sheet(head.concat(R.results.map(r => [r.spec.name, st[r.status], r.applicable, r.failEls.length, r.note])));
  ws1["!cols"] = [{ wch: 60 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(wb, ws1, "Übersicht");
  const rows = [["Anforderung", "GlobalId", "IFC-Klasse", "Name", "Begründung"]], MAX = 200000;
  outer: for (const r of R.results) for (let n = 0; n < r.failEls.length; n++) { const el = MODEL.elements[r.failEls[n]]; rows.push([r.spec.name, el.guid, el.cls, el.name, r.reasons[r.failWhy[n]]]); if (rows.length > MAX) { rows.push(["… gekürzt nach " + MAX + " Zeilen"]); break outer; } }
  const ws2 = XLSX.utils.aoa_to_sheet(rows); ws2["!cols"] = [{ wch: 50 }, { wch: 24 }, { wch: 22 }, { wch: 30 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, ws2, "Fehler");
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "_");
  return { bytes: XLSX.write(wb, { bookType: "xlsx", type: "array" }), name: "IDS-Bericht_" + String(V.model.name).replace(/\.ifc$/i, "") + "_" + stamp + ".xlsx" };
}
$("idsXls").onclick = () => {
  try { const w = workbook(), a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([w.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); a.download = w.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); status("Excel-Bericht «" + w.name + "» heruntergeladen. Falls nichts erscheint: «Excel im Projekt ablegen» verwenden."); } catch (e) { fail(e); }
};
async function subFolder(name) {
  const data = await TC.getDataFolder(true); let f = (await TC.items(data.id)).find(i => i.type === "FOLDER" && i.name === name);
  if (!f) f = await TC.rest("folders", { method: "POST", body: { name, parentId: data.id } });
  return f;
}
$("idsXlsUp").onclick = async e => {
  const b = e.currentTarget; b.disabled = true;
  try { const w = workbook(), f = await subFolder("Berichte"); await TC.uploadText(f.id, w.name, w.bytes); status("Excel-Bericht abgelegt: " + TC.DATA_FOLDER + "/Berichte/" + w.name); } catch (err) { fail(err); }
  b.disabled = false;
};
$("idsSave").onclick = async e => {
  const b = e.currentTarget; b.disabled = true;
  try {
    const R = V.res; if (!V.key) throw new Error("Das Modell konnte keiner Datei im Projekt zugeordnet werden.");
    await PROC.saveCheck(V.key, V.fassung, R, { datei: V.model.name, ids: V.idsName, bauteile: R.elements, bauteileMitFehlern: R.failedElements, nurSichtbare: !!R.note, streng: $("oStrict").checked, datentypGenau: $("oTypes").checked,
      nichtBestanden: R.results.filter(r => r.status === "fail").slice(0, 300).map(r => ({ anforderung: r.spec.name, passend: r.applicable, fehlerhaft: r.failEls.length, hinweis: r.note || undefined })) });
    status("Ergebnis gespeichert. Es erscheint beim Modell in der Extension «Freigabe»."); renderJob();
  } catch (err) { fail(err); }
  b.disabled = false;
};

/* ---------- Start ---------- */
async function start() {
  try {
    await TC.connect(); await TC.getProject(); TC.user = await TC.api.user.getUser(); await TC.getToken();
    TC.on((event, data) => {
      if (event === "viewer.onSelectionChanged") showSelection(data);
      if (event === "viewer.onModelStateChanged") loadModels().catch(fail);
    });
    wireFile("svFile", "svLocal", "sv", ".bcsv", svLoad); wireFile("idsFile", "idsLocal", "ids", ".ids", idsLoad);
    fillFiles("svFile", ".bcsv", null, "sv"); fillFiles("idsFile", ".ids", null, "ids");
    await loadModels();
    try {
      V.ctx = await PLAN.loadContext();
    } catch (e) { V.ctx = { files: [], cfg: {}, plan: null, rows: [] }; fail(new Error("Der Freigabestand konnte nicht geladen werden (" + e.message + "). SmartViews und IDS-Prüfung funktionieren mit Dateien vom Computer trotzdem.")); }
    matchRow(); await renderJob();
    if (fillFiles("svFile", ".bcsv", V.ctx.cfg.svFileId, "sv")) svLoad().catch(fail);
    if (fillFiles("idsFile", ".ids", V.ctx.cfg.idsFileId, "ids")) idsLoad().catch(fail);
  } catch (e) { status("Keine Verbindung."); fail(e); }
}
start();
}
