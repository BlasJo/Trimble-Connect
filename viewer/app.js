/* Prüf-Panel im 3D-Viewer: Auftrag (Freigabe), Farbansichten, IDS-Prüfung */
"use strict";
{
const $ = id => document.getElementById(id), esc = s => TC.esc(s);
const V = { models: [], model: null, fileId: null, versionId: null, read: null /* Modell-ID des eingelesenen Modells */, runtime: [] /* Bauteil-Index -> Viewer-ID */, byRuntime: new Map(),
  ctx: null, row: null, rowNote: "", key: null, fassung: null, svViews: [], svView: null, svRes: null, ids: null, idsName: "", res: null, sum: null, accept: {}, isolated: null, svH: 0, open: -1, failIndex: null, local: {} };
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const fmtDate = d => d ? new Date(d).toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
const fmtTime = d => new Date(d).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
/* Statuszeile: eine Zeile; der volle Text erscheint auf Klick (und als Tooltip) */
const status = t => { t = PLUR(t); const el = $("status"); el.textContent = t; el.title = String(t).length > 60 ? t + " (Klick zeigt den ganzen Text)" : ""; el.classList.remove("full"); statusUnten(t); };
/* Ist die Statuszeile aus dem Bild gerollt, erscheint dieselbe Meldung kurz unten im Panel – dort, wo man gerade arbeitet */
let stTimer = null;
function statusUnten(t) {
  let b = $("stToast"); const el = $("status"), weg = !!t && el.getBoundingClientRect().bottom < 0;
  if (!weg) { if (b) b.hidden = true; return; }
  if (!b) { b = document.createElement("div"); b.id = "stToast"; b.className = "sttoast"; b.setAttribute("role", "status"); b.title = "Klick schliesst die Meldung"; b.onclick = () => { b.hidden = true; }; document.body.appendChild(b); }
  b.textContent = t; b.hidden = false; clearTimeout(stTimer); stTimer = setTimeout(() => { b.hidden = true; }, 8000);
}
document.documentElement.classList.add("vpanel"); // Platz für den Rollbalken fest vorsehen: die Reiter springen nicht, wenn er erscheint
$("status").onclick = () => $("status").classList.toggle("full");
const bar = f => { $("bar").hidden = f === null; if (f !== null) $("bar").firstElementChild.style.width = Math.round(f * 100) + "%"; };
const fail = e => { const b = $("err"); b.hidden = false; b.textContent = "Fehler: " + PLUR((e && e.message) || e); console.error(e); };
const clearErr = () => { $("err").hidden = true; };
const sel = idx => ({ modelObjectIds: [{ modelId: V.read, objectRuntimeIds: idx }] });
const rtOf = els => els.map(e => V.runtime[typeof e === "number" ? e : e.i]).filter(x => x !== undefined && x !== null);

/* ---------- Reiter ---------- */
document.querySelector(".tabs").addEventListener("click", e => {
  const b = e.target.closest("button[data-tab]"); if (!b) return;
  for (const x of document.querySelectorAll(".tabs button[data-tab]")) { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", String(x === b)); }
  tabMoreMark();
  for (const t of ["job", "sv", "ids", "rev", "docs", "clash"]) $("tab-" + t).hidden = t !== b.dataset.tab;
  if (b.dataset.tab === "docs") DOCSUI.show().catch(fail); // Dokumente: viewer/docsui.js
  if (b.dataset.tab === "rev") revVersions().catch(fail);
  if (b.dataset.tab === "clash") CLASHUI.show(); // Kollisionen: viewer/clashui.js
  layoutSv();
});

/* Mehr als 4 Reiter im schmalen Panel: die selten gebrauchten (Vergleich, Dokumente) kommen ins Menü «…» */
const TAB_SELTEN = ["rev", "docs"], TAB_SCHMAL = 560;
function tabsLayout() {
  const all = [...document.querySelectorAll(".tabs button[data-tab]")], sicht = all.filter(b => !b.hidden);
  const mehr = document.documentElement.clientWidth < TAB_SCHMAL && sicht.length > 4 ? sicht.filter(b => TAB_SELTEN.includes(b.dataset.tab)) : [];
  for (const b of all) b.classList.toggle("ovf", mehr.includes(b));
  $("tabMore").hidden = !mehr.length; if (!mehr.length) tabMenu(false);
  $("tabMoreM").innerHTML = mehr.map(b => '<button type="button" role="menuitem" tabindex="-1" data-mtab="' + b.dataset.tab + '" title="' + esc(b.title) + '">' + esc(b.textContent) + '</button>').join("");
  tabMoreMark();
}
/* Knopf «…» zeigt den gewählten Reiter aus dem Menü */
function tabMoreMark() {
  const a = document.querySelector(".tabs button.ovf.on"), mb = $("tabMoreB"); if (!mb) return;
  mb.classList.toggle("on", !!a); mb.textContent = a ? a.textContent + " ▾" : "…"; mb.setAttribute("aria-label", a ? "Weitere Reiter (gewählt: " + a.textContent + ")" : "Weitere Reiter");
  for (const x of $("tabMoreM").querySelectorAll("button")) x.setAttribute("aria-current", String(!!a && x.dataset.mtab === a.dataset.tab));
}
function tabMenu(auf) {
  const m = $("tabMoreM"), b = $("tabMoreB"); if (!m) return;
  m.hidden = !auf; b.setAttribute("aria-expanded", String(!!auf));
  if (auf) { const x = m.querySelector('[aria-current="true"]') || m.querySelector("button"); if (x) x.focus(); }
}
$("tabMoreB").onclick = () => tabMenu($("tabMoreM").hidden);
$("tabMoreB").addEventListener("keydown", e => { if (e.key === "ArrowDown") { e.preventDefault(); tabMenu(true); } });
$("tabMoreM").addEventListener("click", e => {
  const x = e.target.closest("button[data-mtab]"); if (!x) return;
  tabMenu(false); const tb = document.querySelector('.tabs button[data-tab="' + x.dataset.mtab + '"]'); if (tb) tb.click(); $("tabMoreB").focus();
});
$("tabMoreM").addEventListener("keydown", e => {
  const l = [...$("tabMoreM").querySelectorAll("button")], i = l.indexOf(document.activeElement);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length]; if (n) n.focus(); }
  else if (e.key === "Home" || e.key === "End") { e.preventDefault(); const n = e.key === "Home" ? l[0] : l[l.length - 1]; if (n) n.focus(); }
  else if (e.key === "Tab") tabMenu(false);
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("tabMoreM").hidden) { e.preventDefault(); tabMenu(false); $("tabMoreB").focus(); } });
document.addEventListener("click", e => { if (!$("tabMoreM").hidden && !e.target.closest("#tabMore")) tabMenu(false); });
window.addEventListener("resize", () => tabsLayout());
tabsLayout();

/* ---------- Modelle im Viewer ---------- */
/* Sicherung (Testbericht Runde 2, F56): Der Viewer zeigt von einer Datei nur EINE Version – toggleModelVersion ersetzt die geladene Version.
   Das Panel lädt darum nie eine andere Version der geöffneten Datei. Sollte der Viewer kurz nach einem eigenen Ladebefehl (Partnermodell der
   Kollisionsprüfung) die geöffnete Version trotzdem austauschen oder entladen, wird sie wieder geladen; der Reiter «Prüfung» bleibt stehen.
   Wechselt jemand die Version von Hand, gilt das als neu gewähltes Modell (pickModel). */
const EIGEN_MS = 20000;
function eigenerEingriff() { V.eigen = Date.now(); }
async function versionRetten() {
  const m = V.model, v = TC.api.viewer; let ok = false;
  const da = async () => { try { return ((await v.getModels("loaded")) || []).some(x => x.id === m.id && x.versionId === m.versionId); } catch (e) { return false; } };
  status("Der Viewer hat die geöffnete Version ausgetauscht. Sie wird wieder geladen …");
  try { await v.toggleModelVersion({ id: m.id, versionId: m.versionId }, true, false); for (let t = 0; t < 12 && !(ok = await da()); t++) await new Promise(r => setTimeout(r, 500)); } catch (e) { console.warn("Version nicht wiederhergestellt", e); }
  if (ok) { V.read = null; status("Der Viewer hatte die geöffnete Version ausgetauscht. Sie ist wieder geladen."); } // Viewer-IDs der Bauteile neu zuordnen
  else status("Im Viewer ist nicht mehr die Version geladen, mit der du gestartet bist (siehe Reiter «Prüfung»).");
  return ok;
}
async function loadModels() {
  if (V.rettet) return;
  let list = []; const lesen = async () => { try { list = await TC.api.viewer.getModels("loaded") || []; } catch (e) { list = []; } }; await lesen();
  if (V.model && V.model.versionId) {
    const da = list.find(m => m.id === V.model.id), weg = !da || !!(da.versionId && da.versionId !== V.model.versionId), war = !!V.versWeg;
    if (!weg) V.versWeg = false;
    else if (!V.versWeg && Date.now() - (V.eigen || 0) < EIGEN_MS) { V.rettet = true; try { V.versWeg = !(await versionRetten()); } finally { V.rettet = false; V.eigen = 0; } await lesen(); }
    if (war !== !!V.versWeg) renderJob();
  }
  V.models = list.filter(m => /\.ifc$/i.test(m.name || "") && !CLASHUI.istPartner(m));
  /* Wiederherstellen misslungen: Das geöffnete Modell bleibt gewählt (mit Hinweis), bis die richtige Version wieder da ist oder ein anderes Modell gewählt wird */
  if (V.versWeg && V.model) { V.models = V.models.filter(m => m.id !== V.model.id); V.models.unshift(V.model); }
  const prev = $("model").value, known = V.known || [];
  /* Neu eingeblendet und als Prüfmodell gemeint – nicht aber das Partnermodell des offenen Kollisionslaufs, das jemand von Hand dazulädt:
     Sonst spränge das Panel auf dieses Modell und der Lauf wäre weg. Wählbar bleibt es in der Liste. */
  const fresh = V.models.filter(m => !known.includes(m.id) && !CLASHUI.zumLauf(m)); V.known = V.models.map(m => m.id);
  $("model").innerHTML = V.models.length ? V.models.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>').join("") : '<option value="">Kein IFC-Modell eingeblendet</option>';
  if (known.length && fresh.length) $("model").value = fresh[fresh.length - 1].id; // neu eingeblendetes Modell direkt wählen
  else if (V.models.some(m => m.id === prev)) $("model").value = prev;
  await pickModel();
}
async function pickModel() {
  const m = V.models.find(x => x.id === $("model").value) || null;
  /* gleiches Modell – ausser der Viewer zeigt inzwischen eine andere Version derselben Datei (von Hand gewechselt): Dann beginnt das Panel neu */
  if ((m && m.id) === (V.model && V.model.id) && (!m || !m.versionId || !V.model.versionId || m.versionId === V.model.versionId)) return;
  if (V.auto && V.auto.laeuft) { V.auto.stopp = true; CLASHUI.stopp(); } // «Alles Offene prüfen» gilt dem bisherigen Modell
  V.model = m; V.versWeg = false; V.read = null; V.res = null; V.ro = null; V.sum = null; V.svRes = null; V.failIndex = null; V.fileId = null; V.versionId = null;
  $("idsOut").hidden = true; $("svLegend").innerHTML = ""; markView(null); V.svAll = null; $("svBcfAll").hidden = true;
  V.rev = null; V.revList = null; V.revFor = null; $("revOut").hidden = true; $("revMsg").textContent = ""; $("revRun").disabled = true; if (!$("tab-rev").hidden) setTimeout(() => revVersions().catch(fail), 0);
  if (!m) { status("Bitte im Viewer ein IFC-Modell einblenden."); renderJob(); updateButtons(); return; }
  let lf = null; try { lf = await TC.api.viewer.getLoadedModel(m.id); } catch (e) { /* ohne Angaben weiter */ }
  V.cand = [[lf && lf.file && lf.file.id, lf && lf.versionId], [lf && lf.id, lf && lf.versionId], [m.id, m.versionId], [m.id, null]].filter(c => c[0]);
  V.fileId = V.cand[0][0]; V.versionId = (lf && lf.versionId) || m.versionId || null;
  status("Modell gewählt. Es wird eingelesen, sobald eine Prüfung gestartet wird.");
  matchRow(); renderJob(); updateButtons(); pendingView(); checkDraft();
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
    TC.guidListSave(V.fileId, V.versionId, MODEL.elements.map(el => el.guid), m.name); /* GUID-Liste dieser Version für die Zuordnung von BCF-Themen in der Übersicht (im Hintergrund, Fehler still) */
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
/* Ausblenden: übergeordnete Bauteile (Gelände, Geschosse, Baugruppen) bleiben stehen, sonst verschwinden im Viewer auch ihre Teile */
async function hide(els) { els = els.filter(e => !MODEL.containers.has((typeof e === "number" ? MODEL.elements[e] : e).id)); for (const part of chunk(rtOf(els), 4000)) await TC.api.viewer.setObjectState(sel(part), { visible: false }); }
async function select(els) {
  const ids = rtOf(els);
  await TC.api.viewer.setSelection(sel(ids.slice(0, 20000)), "set");
  return ids.length;
}
const ORANGE = { r: 230, g: 162, b: 60, a: 255 }, RED = { r: 214, g: 60, b: 50, a: 255 }, GREEN = { r: 58, g: 163, b: 90, a: 255 }, GREY = { r: 200, g: 200, b: 200, a: 60 };

/* ---------- Freigabestand (Auftrag) ---------- */
function matchRow() {
  V.row = null; V.rowNote = ""; V.key = null; V.fassung = null;
  if (!V.ctx || !V.model) return;
  const ids = (V.cand || []).map(c => c[0]), f = V.ctx.files.find(x => ids.includes(x.id)) || V.ctx.files.find(x => x.name.toLowerCase() === String(V.model.name).toLowerCase());
  const name = (f && f.name) || V.model.name;
  V.key = PROC.nameKey(name); V.fassung = (f && (f.hash || f.versionId)) || V.versionId || "unbekannt";
  const row = V.ctx.rows.find(r => f && r.keys.includes(f.id)) || V.ctx.rows.find(r => r.datei.toLowerCase() === String(name).toLowerCase());
  if (!row) { V.rowNote = V.ctx.plan ? "Dieses Modell steht nicht im Modellplan. Prüfungen sind möglich, eine Freigabe nicht." : "Es ist noch kein Modellplan eingerichtet (Projekt-Extension «Prüfung & Freigabe» → Einstellungen)."; return; }
  V.row = row; V.key = row.key;
  const same = f && row.file && (f.id === row.file.id || (f.hash && f.hash === row.file.hash));
  if (!same) V.rowNote = "Achtung: Im Viewer ist nicht die massgebende Version dieses Modells geöffnet (massgebend: Ordner " + ((row.file && row.file.path) || "/") + "). Eine Freigabe-Prüfung kann nur für die massgebende Version gemeldet werden.";
  else { V.fassung = row.fassung; if (f && V.versionId && f.versionId && V.versionId !== f.versionId) V.rowNote = "Achtung: Im Viewer ist eine ältere Version dieser Datei geöffnet. Bitte die neueste Version laden, bevor du die Prüfung meldest."; }
}
$("testBar").addEventListener("change", e => { if (e.target.id !== "actAs") return; PROC.actAs(e.target.value); renderJob(); });
/* PROC.stepsHtml mit den Texten der Projekt-Extension: übersteuerte Stufe «übersteuert – nicht geprüft» (statt «undefined»),
   und bei ihren Personen nicht «noch offen» (Testbericht Runde 2, Kleinigkeiten) */
function stufenHtml(p, fmtDate, checks) {
  const UE = "übersteuert – nicht geprüft";
  return PROC.stepsHtml(p, fmtDate, checks).replace(/(<span class="mut">|: )undefined(?= · \d|<|")/g, "$1" + UE)
    .split('<div class="st" ').map(s => /^title="[^"]*übersteuert/.test(s) ? s.replace(/: noch offen"/g, ": " + UE + '"') : s).join('<div class="st" ');
}
async function renderJob(msg) {
  if (V.ctx) { const tb = PROC.testBar(V.ctx.cfg); $("testBar").hidden = !tb; if ($("testBar").dataset.h !== tb) { $("testBar").innerHTML = tb; $("testBar").dataset.h = tb; } }
  const box = $("job");
  if (!V.model) { box.innerHTML = "Kein IFC-Modell eingeblendet."; return; }
  if (!V.ctx) { box.innerHTML = "Lade Freigabestand…"; return; }
  let h = msg ? '<div class="hint">' + esc(msg) + '</div>' : "";
  if (V.rowNote) h += '<div class="warn">' + esc(V.rowNote) + '</div>';
  if (V.versWeg) h += '<div class="warn" id="jVersWeg"><b>Im Viewer ist nicht mehr die Version geladen, mit der du gestartet bist.</b> Sie liess sich nicht wieder laden. Deine Prüfung bleibt hier stehen. Bitte das Modell neu öffnen («Zur Übersicht» › Modell im 3D-Viewer öffnen) oder in Trimble Connect bei der Datei die richtige Version einblenden.</div>';
  const last = V.key && PROC.lastCheck(V.row ? V.row.keys : [V.key], V.row ? V.row.fassungen.concat(V.fassung) : [V.fassung]);
  const row = V.row, me = TC.user.id;
  const p = row ? (row.proc = PROC.state(V.ctx.cfg, row)) : null, cur = p ? p.stages[Math.min(p.index, p.stages.length - 1)] : null;
  const canVote = !!p && p.status === "running" && cur.persons.includes(me) && !/^Achtung/.test(V.rowNote);
  V.canVote = canVote; updateButtons();
  const lastTxt = last && PROC.viewerOn(V.ctx.cfg, "ids") ? '<p><b>Letzte gespeicherte IDS-Prüfung:</b> <button class="lk" data-ids="' + last.ts + '|' + esc(last.user) + '" title="Gespeichertes Ergebnis ansehen (nur Ansicht)">ansehen</button> ' + fmtTime(last.ts) + ' · ' + esc(PROC.shortName(last.user)) + ' · ' + last.pass + ' erfüllt, ' + last.fail + ' nicht erfüllt</p>' : "";
  /* Eigener Prüfstand dieser Modellversion (bleibt über Tage erhalten) */
  /* Nur was in den Einstellungen eingeschaltet ist (Testbericht Runde 2, F59); «Farbansichten» zudem nur, wenn welche hinterlegt oder geladen sind */
  const cfgV = V.ctx.cfg || {}, idsOn = PROC.viewerOn(cfgV, "ids"), svOn = PROC.viewerOn(cfgV, "sv") && ((cfgV.svFileIds || []).length > 0 || !!cfgV.svFileId || (V.svViews || []).length > 0);
  let stand = "", allDone = false, auftrag = "";
  if (V.key && PROC.viewerOn(cfgV, "clash")) await CLASHUI.standLaden();
  if (V.key) {
    const mc = PROC.myChecks(row ? row.keys : [V.key], row ? row.fassungen.concat(V.fassung) : [V.fassung], me), li = (done, t) => '<li class="' + (done ? "y" : "n") + '">' + t + '</li>', os = V.res && !V.ro ? sum() : null;
    allDone = (svOn || idsOn) && !!((!svOn || mc.sv) && (!idsOn || mc.ids || os));
    const zeilen = (!svOn ? '' : li(mc.sv, 'Farbansichten: ' + (mc.sv ? mc.sv.ok + ' vollständig, ' + (mc.sv.bad ? '<b style="color:var(--bad)">' + mc.sv.bad + ' mit fehlenden Werten</b>' : '0 mit fehlenden Werten') + ' <button class="lk" data-go="sv">ansehen</button>' : 'noch nicht geprüft'))) +
      (!idsOn ? '' : li(mc.ids || os, 'IDS: ' + (mc.ids ? mc.ids.pass + ' erfüllt, ' + (mc.ids.fail ? '<b style="color:var(--bad)">' + mc.ids.fail + ' nicht erfüllt</b>' : '0 nicht erfüllt') + ' <span class="mut">(gespeichert ' + fmtTime(mc.ids.ts) + ')</span> <button class="lk" data-ids="' + mc.ids.ts + '|' + esc(mc.ids.user) + '">ansehen</button>'
        : os ? os.pass + ' erfüllt, ' + (os.fail ? '<b style="color:var(--bad)">' + os.fail + ' nicht erfüllt</b>' : '0 nicht erfüllt') + ' <button class="lk" data-go="ids">ansehen</button>' : 'noch nicht geprüft'))) + CLASHUI.standZeile();
    stand = zeilen ? '<div class="stand"><ul>' + zeilen + '</ul></div>' : "";
    auftrag = auftragHtml(mc, os, svOn, idsOn);
  }
  if (!row) { box.className = "small"; box.innerHTML = h + (stand ? '<p style="margin-bottom:0"><b>Mein Prüfstand für diese Modellversion</b></p>' + stand : "") + lastTxt; return; }
  for (const st of p.stages) for (const v of Object.values(st.votes)) await PROC.content(v);
  const nSt = p.stages.length, openP = cur ? cur.persons.filter(u => !cur.votes[u]).map(u => u === me ? "du" : PROC.shortName(u)) : [], doneP = cur ? cur.persons.filter(u => cur.votes[u]).map(u => u === me ? "du" : PROC.shortName(u)) : [], due = PROC.stageDue(row);
  if (p.status === "running") h += '<div class="dban"><div><b>' + (canVote && !cur.votes[me] ? "Du bist dran: " : "Wartet auf ") + esc(cur.name) + '</b> (Stufe ' + (p.index + 1) + ' von ' + nSt + ')' + (due ? ' · fällig bis ' + fmtDate(due) : '') + '<br>Bereits gemeldet: ' + (esc(doneP.join(", ")) || "niemand") + ' · offen: ' + (esc(openP.join(", ")) || "niemand") + (cur.eine ? ' · <b>eine Person genügt</b>' : '') + '</div></div>';
  if (p.status === "released") h += '<div class="dban ' + (p.bestand ? "best" : "ok") + '"><div>' + (p.bestand ? '<b>Bestand.</b> Vor der Einführung übernommen – nicht in der Extension geprüft.' : '<b>Freigegeben.</b> Alle Stufen sind für diese Version abgeschlossen.') + '</div></div>';
  if (p.nicht) h += '<div class="dban best"><div><b>Nicht übernommen.</b> Diese Version wurde bei der Einführung nicht übernommen und wird nicht geprüft.</div></div>';
  if (p.status === "rejected") h += '<div class="dban bad"><div><b>Zurückgewiesen in «' + esc(cur.name) + '».</b> Die Prüfung beginnt neu, sobald eine neue Version hochgeladen ist.</div></div>';
  if (p.status === "unassigned") h += '<div class="dban"><div><b>Für «' + esc(cur.name) + '» ist niemand zugewiesen.</b> Zuweisung in der Extension «Prüfung &amp; Freigabe».</div></div>';
  h += '<p class="mut" style="margin:4px 0">' + esc([row.objekt, row.modell, row.bauteil].filter(Boolean).join(" · ")) + (row.due ? ' · Termin ' + fmtDate(row.due) : '') + '</p>';
  /* Wer bin ich in dieser Stufe nicht dran, aber habe weitere Aufgaben? */
  const waits = r => r.file && !r.mit && r !== row && r.proc && r.proc.status === "running" && r.proc.stages[r.proc.index].persons.includes(me) && !r.proc.stages[r.proc.index].votes[me];
  const next = (V.ctx.rows || []).filter(waits).sort((x, y) => (PROC.stageDue(x) || 9e15) - (PROC.stageDue(y) || 9e15));
  V.next = next[0] || null;
  if ((!canVote || cur.votes[me]) && next.length) h += '<div class="hint">Du hast noch ' + next.length + (next.length === 1 ? " offene Aufgabe" : " offene Aufgaben") + '. <button class="sm pri" id="jNext" title="' + esc(next[0].datei) + '">Nächste Aufgabe ›</button></div>';
  if (canVote) {
    const mine = cur.votes[me], nSv = svOn ? (V.svViews || []).length : 0, nIds = idsOn && V.ids ? V.ids.specs.length : 0, locked = !!myCheck() && !(PROC.can && PROC.can.superadmin);
    const st = (n, cls, body) => '<div class="dst"><span class="ci ' + cls + '">' + (cls === "g" ? "✓" : n) + '</span><div>' + body + '</div></div>';
    h += '<h2 style="margin:10px 0 0">So gehst du vor</h2>' + auftrag +
      st(1, allDone ? "g" : "c", '<b>Automatisch prüfen</b><div class="mut">' + (nSv || nIds ? [nSv ? PLUR(nSv + " Farbansichten") : "", nIds ? nIds + (nIds === 1 ? " IDS-Regel" : " IDS-Regeln") : ""].filter(Boolean).join(" und ") + " in einem Durchgang" : svOn || idsOn ? "Es sind noch keine Prüfdateien geladen" + ($("srcBox").hidden ? "." : " (unten «Prüfdateien»).") : "Farbansichten und IDS-Prüfung sind in diesem Projekt ausgeschaltet.") + '</div>' + (!allDone && /id="jAuto"/.test(auftrag) ? '<div class="mut">Startet mit «Alles Offene prüfen» oben.</div>' : '<div class="btns" style="margin:6px 0 0"><button class="' + (allDone ? "sm" : "pri") + '" id="jAll"' + (!(nSv || nIds) || (locked && !nSv) ? " disabled" : "") + '>' + (allDone ? "Erneut prüfen" : "Alles prüfen") + '</button><span class="mut" id="jAllMsg"></span></div>')) +
      st(2, allDone ? "g" : "", '<b>Auffälliges ansehen</b>' + (stand || '<div class="mut">Ergebnisse erscheinen hier.</div>')) +
      st(3, mine ? "g" : allDone ? "c" : "", '<b>Ergebnis melden</b>' + (mine ? ' <span class="mut">(bereits gemeldet, änderbar bis alle gemeldet haben)</span>' : '') + '<div class="form" style="margin:6px 0 0"><div class="vwahl" role="radiogroup" aria-label="Ergebnis">' +
        PROC.voteWahlHtml(mine, "j") +
        '</div><p id="jWhat" style="margin:6px 0 0">' + esc(PROC.voteHint(p, mine && mine.value)) + '</p><textarea id="jComment" placeholder="' + esc(PROC.BEM_PLATZ) + '">' + esc(mine && mine.content && mine.content.kommentar || "") + '</textarea>' +
        '<div class="btns"><button class="pri" id="jVote"' + (PROC.einrMelden() ? '' : ' disabled') + '>Melden</button><span class="mut" id="jMsg">' + (PROC.einrMelden() ? '' : 'Melden ist ' + PROC.EINR_AB + '.') + '</span></div></div>');
  } else {
    const erl = PROC.erledigtDurch(p, me);
    if (erl) h += '<div class="hint">' + esc(PROC.erledigtText(erl)) + '</div>';
    else if (p.status === "running") h += '<p class="mut">Du bist in dieser Stufe nicht als prüfende Person eingetragen.</p>';
    if (stand) h += '<p style="margin-bottom:0"><b>Mein Prüfstand für diese Modellversion</b></p>' + stand;
  }
  h += '<details class="fold" id="jSteps"' + (V.jSteps ? " open" : "") + ' style="margin-top:10px;border-top:1px solid var(--line)"><summary>Alle Stufen <span class="mut small">· wer hat was gemeldet</span></summary>' + stufenHtml(p, null, PROC.checksByUser(row.keys, row.fassungen.concat(V.fassung))) +
    (cur && p.status !== "released" ? cur.persons.map(u => { const v = cur.votes[u], c = v && v.content && v.content.kommentar;
      return '<div class="vote"><span><b>' + esc(u === me ? "Du" : PROC.nameOf(u)) + '</b></span><span class="pill ' + (!v ? "p-n" : v.value === "nok" ? "p-bad" : v.value === "okb" ? "p-wait" : "p-ok") + '">' + (v ? PROC.VOTES[v.value] : cur.complete ? (cur.durch ? "nicht nötig" : "nicht geprüft") : "offen") + '</span>' + (c ? '<span class="c">' + esc(c) + '</span>' : '') + (v && v.content && v.content.ohne && v.content.ohne.length ? '<span class="c mut" style="white-space:pre-wrap">' + esc(OHNE(v.content.ohne)) + '</span>' : '') + (v && CLASHSTATE.meldeVermerk(v.content) ? '<span class="c mut">' + esc(CLASHSTATE.meldeVermerk(v.content)) + '</span>' : '') + '</div>'; }).join("") : "") + '</details>';
  box.className = "small"; box.innerHTML = h + lastTxt;
  const nach = $("jWhat") ? PROC.voteWahlWire(box, p, "j", $("jWhat")) : null;
  { const d = $("jSteps"); if (d) d.ontoggle = () => { V.jSteps = d.open; }; }
  if (canVote && !cur.votes[me]) { // angefangene Meldung (Ergebnis, BCF-Wunsch, Bemerkung) wiederherstellen
    const d = draft(); if (d) { const r = d.v && box.querySelector('input[name=vote][value="' + (d.v === "okb" ? "ok" : d.v) + '"]'); if (r) r.checked = true; if (d.b && $("jVBcf")) $("jVBcf").checked = true; if (nach) nach(); if (d.c && $("jComment")) $("jComment").value = d.c; if ($("jMsg") && (d.v || d.c)) $("jMsg").textContent = "Entwurf vom " + fmtTime(d.t) + " wiederhergestellt."; }
  }
}
/* «Zu prüfen»: kurze Liste, was für dieses Modell geprüft wird (nur was in den Einstellungen eingeschaltet ist), je mit Stand und Sprung in den Reiter.
   mc = eigene gespeicherte Prüfungen (PROC.myChecks), os = offenes IDS-Ergebnis (noch nicht gespeichert) */
function auftragHtml(mc, os, svOn, idsOn) {
  const cfg = V.ctx.cfg || {}, items = [], namen = l => l.length ? (l.length <= 2 ? l.join(", ") : l.length + " Dateien") : "";
  const n = (k, ein, mehr) => k + " " + (k === 1 ? ein : mehr);
  if (svOn) { /* wie im Prüfstand: nur, wenn Farbansichten hinterlegt oder geladen sind */
    const f = SRC.sv.files.map(x => x.name), nv = (V.svViews || []).length;
    items.push({ tab: "sv", titel: "Farbansichten", was: f.length ? namen(f) + " · " + n(nv, "Ansicht", "Ansichten") : "Dateien werden geladen …",
      stand: mc.sv ? "erledigt: " + mc.sv.ok + " vollständig, " + mc.sv.bad + " mit fehlenden Werten" : "offen", fertig: !!mc.sv, warn: !!(mc.sv && mc.sv.bad), auto: !mc.sv && nv > 0 && !$("svAll").disabled });
  }
  if (idsOn) {
    const f = SRC.ids.files.map(x => x.name), nr = V.ids ? V.ids.specs.length : 0;
    items.push({ tab: "ids", titel: "IDS", was: f.length ? namen(f) + " · " + n(nr, "Regel", "Regeln") : "Keine Datei geladen",
      stand: mc.ids ? "erledigt: " + mc.ids.pass + " erfüllt, " + mc.ids.fail + " nicht erfüllt" : os ? "geprüft: " + os.fail + " nicht erfüllt (wird mit der Meldung gespeichert)" : "offen", fertig: !!(mc.ids || os), warn: !!((mc.ids || os || {}).fail), auto: !(mc.ids || os) && nr > 0 && !$("idsRun").disabled });
  }
  if (PROC.viewerOn(cfg, "clash")) { const a = CLASHUI.auftrag(); if (a) items.push(Object.assign({ tab: "clash", titel: "Kollisionsprüfung" }, a)); }
  if (PROC.viewerOn(cfg, "docs")) { const a = DOCSUI.auftrag(); if (a) items.push(Object.assign({ tab: "docs", titel: "Dokumente" }, a)); }
  if (!items.length) return "";
  /* «Alles Offene prüfen»: was noch offen ist und automatisch läuft; während eines Laufs zeigt jede Zeile ihren Stand */
  const A = V.auto && V.auto.fuer === autoSig() ? V.auto : null, laeuft = !!(A && A.laeuft);
  if (!laeuft) V.autoListe = items.filter(x => x.auto).map(x => x.tab);
  const AT = { warte: "wartet", lauft: "läuft …", ok: "✓ geprüft", fehler: "Fehler", weg: "übersprungen", stopp: "abgebrochen" };
  const zeile = x => { const z = A && A.zeilen[x.tab]; return z ? '<div class="jauto ja-' + z.s + '" role="status">' + esc(z.t || AT[z.s]) + '</div>' : ""; };
  const knopf = laeuft ? '<div class="btns jautob"><button class="pri sm" id="jAuto" disabled>Prüft …</button><button class="sm" id="jAutoStop"' + (A.stopp ? " disabled" : "") + '>' + (A.stopp ? "Wird abgebrochen …" : "Abbrechen") + '</button></div>'
    : V.autoListe.length ? '<div class="btns jautob"><button class="pri sm" id="jAuto" title="Prüft nacheinander: ' + esc(items.filter(x => x.auto).map(x => x.titel).join(", ")) + '">Alles Offene prüfen</button></div>' : "";
  return '<div class="stand auftrag" id="jAuftrag"><b>Zu prüfen</b><ul>' + items.map(x => { const z = A && A.zeilen[x.tab];
    return '<li class="' + (x.fertig || (z && z.s === "ok") ? "y" : z && z.s === "lauft" ? "l" : "n") + '" data-auf="' + x.tab + '"><b>' + esc(x.titel) + '</b> <span class="mut">' + esc(x.was) + '</span><br>' +
    '<span class="pill ' + (x.warn ? "p-wait" : x.fertig ? "p-ok" : "p-n") + '">' + esc(x.stand) + '</span> <button class="lk" data-go="' + x.tab + '">öffnen ›</button>' + zeile(x) + '</li>'; }).join("") + '</ul>' + knopf + '</div>';
}
/* «Alles Offene prüfen»: die offenen automatischen Prüfungen nacheinander – Farbansichten und IDS wie «Alles prüfen», danach die Kollisionsprüfung nach Regeln.
   Jede Zeile hakt sich ab, sobald ihr Schritt fertig ist; Fehler stehen auf der Zeile. «Abbrechen» stoppt die laufende Kollisionsprüfung sofort,
   Farbansichten und IDS nach dem laufenden Schritt. Braucht die Kollisionsprüfung eine Wahl (Partnermodelle), wird sie übersprungen. */
const autoSig = () => [V.model && V.model.id, V.key, V.fassung].join("|");
async function autoPruefen() {
  if (V.auto && V.auto.laeuft) return;
  const liste = (V.autoListe || []).slice(); if (!liste.length) return;
  const A = V.auto = { fuer: autoSig(), laeuft: true, stopp: false, zeilen: {} };
  for (const k of liste) A.zeilen[k] = { s: "warte" };
  clearErr(); await renderJob();
  const schritt = {
    sv: async () => { const r = await svRun(); if (/nicht festgehalten/.test(r || "")) throw new Error(String(r).trim()); },
    ids: () => idsRunNow(),
    clash: async () => { const b = await CLASHUI.autoBereit(); if (!b.ok) return "Kollisionen: " + b.grund; await CLASHUI.run(true); }
  };
  let nOk = 0, nF = 0;
  for (const k of liste) {
    const z = A.zeilen[k]; if (V.auto !== A) return; // anderes Modell gewählt
    if (A.stopp) { z.s = "stopp"; continue; }
    z.s = "lauft"; renderJob();
    try { const weg = await schritt[k](); if (weg) { z.s = "weg"; z.t = weg; } else { z.s = "ok"; nOk++; } }
    catch (e) { if (e && e.name === "AbortError") z.s = "stopp"; else { z.s = "fehler"; z.t = "Fehler: " + PLUR((e && e.message) || e); nF++; } }
  }
  A.laeuft = false;
  status("Alles Offene geprüft: " + nOk + " erledigt" + (nF ? ", " + nF + " mit Fehler" : "") + (A.stopp ? ", abgebrochen" : "") + ".");
  await renderJob();
}
/* Entwurf der eigenen Meldung je Modellversion und Person (bleibt im Browser, bis gemeldet ist) */
const draftKey = () => "bs-pf-draft|" + TC.project.id + "|" + V.key + "|" + V.fassung + "|" + TC.user.id;
function draft(set) {
  try {
    if (set === null) return localStorage.removeItem(draftKey());
    if (set) return localStorage.setItem(draftKey(), JSON.stringify(Object.assign({ t: Date.now() }, set)));
    return JSON.parse(localStorage.getItem(draftKey()) || "null");
  } catch (e) { return null; }
}
$("job").addEventListener("input", e => { if (e.target.id === "jComment" || e.target.name === "vote" || e.target.id === "jVBcf") draft({ v: ($("job").querySelector("input[name=vote]:checked") || {}).value || "", b: !!($("jVBcf") && $("jVBcf").checked), c: $("jComment") ? $("jComment").value : "" }); });
/* Aktuelle Ansicht aus dem Viewer an ein BCF-Thema hängen. guids: feste Bauteilliste; sonst die Auswahl im Viewer */
async function viewpointFor(topicGuid, guids, what) {
  what = what || { ansicht: true, bauteile: true };
  const v = TC.api.viewer; let camera = null, snapshot = null;
  if (what.ansicht) {
    try { camera = await v.getCamera(); } catch (e) { /* ohne Kamera */ }
    try { snapshot = await v.getSnapshot(); } catch (e) { /* ohne Bild */ }
  }
  if (!what.bauteile) guids = [];
  else if (!guids) {
    guids = [];
    try { for (const s of (await v.getSelection()) || []) if (s.modelId === V.read) for (const id of s.objectRuntimeIds || []) { const el = V.byRuntime.get(id); if (el) guids.push(el.guid); } } catch (e) { /* ohne Auswahl */ }
  }
  return BCF.addViewpoint(topicGuid, { camera, guids, snapshot });
}
/* BCF-Fenster öffnen (es wird nie ohne Bestätigung ein Thema erstellt) */
function askBcf(d, guids) {
  return BCFUI.open(Object.assign({ people: PROC.people(), view: { count: guids ? guids.length : 0, attach: (guid, what) => viewpointFor(guid, guids, what) } }, d));
}
$("job").addEventListener("click", async e => {
  const lk = e.target.closest("button.lk");
  if (lk && lk.dataset.note) return PROC.showNote("Bemerkung · " + lk.dataset.who, lk.dataset.note);
  if (lk && lk.dataset.bcf) { // BCF-Liste des Viewers öffnen; klappt das nicht, über die Navigation
    try { await TC.api.ui.openUITab("topics", { topicId: lk.dataset.bcf }); } catch (x) { try { await TC.api.extension.goTo("3dviewer", { projectId: TC.project.id, topicId: lk.dataset.bcf }); } catch (y) { status("Das BCF konnte nicht geöffnet werden. Du findest es links unter «BCF-Themen»."); } }
    return;
  }
  if (lk && lk.dataset.go) { const tb = document.querySelector('.tabs [data-tab="' + lk.dataset.go + '"]'); if (tb && !tb.hidden) tb.click(); return; } // nie in einen ausgeschalteten Reiter (F59)
  const t = e.target.closest("button"); if (!t) return;
  if (t.id === "jAuto") return autoPruefen().catch(fail);
  if (t.id === "jAutoStop") { if (V.auto && V.auto.laeuft) { V.auto.stopp = true; CLASHUI.stopp(); renderJob(); } return; }
  if (t.id === "jAll") { // Farbansichten und IDS in einem Durchgang
    t.disabled = true; clearErr();
    try { const c = V.ctx.cfg; if (PROC.viewerOn(c, "sv") && !$("svAll").disabled) await $("svAll").onclick(); if (PROC.viewerOn(c, "ids") && !$("idsRun").disabled) await $("idsRun").onclick(); } catch (x) { fail(x); }
    return renderJob();
  }
  if (t.id === "jNext") { // nächste eigene Aufgabe: Modell im Viewer einblenden, sonst zur Übersicht
    const n = V.next; if (!n || !n.file) return;
    if (!/\.ifc$/i.test(n.file.name)) return $("bList").click();
    t.disabled = true;
    try { await TC.api.viewer.toggleModel(n.file.id, true, true); await loadModels(); const m = V.models.find(x => x.id === n.file.id || x.name === n.file.name); if (m) { $("model").value = m.id; await pickModel(); } status("«" + n.datei + "» eingeblendet."); }
    catch (x) { status("«" + n.datei + "» konnte nicht eingeblendet werden. Bitte über «Zur Übersicht» öffnen."); t.disabled = false; }
    return;
  }
  if (t.id !== "jVote") return;
  const val = ($("job").querySelector("input[name=vote]:checked") || {}).value, com = $("jComment").value.trim(), msg = $("jMsg");
  const mitBcfWunsch = val === "nok" && !!($("jVBcf") && $("jVBcf").checked);
  PFLICHT(msg);
  { const f = PROC.voteFehlt(val, com); if (f) return PFLICHT(msg, f, !val ? $("job").querySelector("input[name=vote]").closest("div") : $("jComment")); }
  /* Ablauf: 1. offene Punkte sammeln (nichts wird gespeichert) · 2. EIN Fenster «Vor dem Melden» · 3. erst nach der letzten Bestätigung
     (bei «abgelehnt» mit angekreuztem BCF-Thema ist das das BCF-Fenster) IDS-Ergebnis und Kollisionslauf verbindlich speichern · 4. Meldung speichern.
     Bei «Abbrechen» bleibt alles Zwischenstand. */
  if (V.melden) return; V.melden = true; t.disabled = true; msg.textContent = "Prüfe, was noch offen ist …";
  const frei = text => { V.melden = false; const b = $("jVote"); if (b) b.disabled = false; const m = $("jMsg"); if (m) m.textContent = text; };
  try {
    const cfg = V.ctx.cfg, row = V.row, keys = row.keys, fs = row.fassungen.concat(V.fassung), me = TC.user.id;
    const idsOffen = !!(V.res && !V.ro && V.key && !myCheck()); // offenes IDS-Ergebnis: wird mit der Meldung gespeichert und zählt darum als gemacht
    /* Farbansichten und IDS: nach Farbansichten wird nur gefragt, wenn im Projekt welche hinterlegt sind */
    let fehlt;
    if (typeof PROC.fehlendePruefungen === "function") fehlt = (PROC.fehlendePruefungen(keys, fs, me, cfg) || []).slice();
    else { const mc = PROC.myChecks(keys, fs, me), svDa = (cfg.svFileIds || []).length > 0 || !!cfg.svFileId; fehlt = [!mc.sv && PROC.viewerOn(cfg, "sv") && svDa ? "Prüfung der Farbansichten" : null, !mc.ids && PROC.viewerOn(cfg, "ids") ? "IDS-Prüfung" : null].filter(Boolean); }
    if (idsOffen) fehlt = fehlt.filter(x => !/IDS/.test(x));
    const punkte = fehlt.map(x => ({ text: "Keine " + x, detail: "Für diese Modellversion hast du keine " + x + " gemacht. Sie ist freiwillig." }));
    const ck = PROC.viewerOn(cfg, "clash") ? await CLASHUI.vorMeldenPunkte() : { punkte: [], ohne: [], extra: null, abschliessen: async () => ({ ohne: [], extra: null }) };
    const dk = PROC.viewerOn(cfg, "docs") ? await DOCSUI.vorMeldenPunkte() : { punkte: [], ohne: [] };
    punkte.push(...ck.punkte, ...dk.punkte);
    msg.textContent = "";
    if (!await VORMELDEN.frage({ titel: "Vor dem Melden", punkte })) return frei("Nicht gemeldet.");
    /* Verbindlich speichern: IDS-Ergebnis, Kollisionslauf, Revisionsvergleich. Läuft höchstens einmal. */
    let fertig = false, ckFest = null;
    const abschluss = async () => {
      if (fertig) return; fertig = true;
      if (idsOffen) { $("jMsg").textContent = "Speichere IDS-Ergebnis…"; try { await idsFinalize(false); } catch (x) { throw new Error("Das IDS-Ergebnis konnte nicht gespeichert werden: " + x.message); } }
      try { ckFest = await ck.abschliessen(); } catch (x) { throw new Error("Die Kollisionsprüfung konnte nicht gespeichert werden: " + x.message); }
      await revLog(); // ausgeführten Revisionsvergleich im Verlauf festhalten
      const m = $("jMsg"); if (m) m.textContent = "Speichere…";
    };
    /* Fragt die Meldung noch nach einem BCF-Thema? (nur bei «abgelehnt» mit angekreuztem BCF-Thema und ohne bestehendes Thema) Dann ist das BCF-Fenster die letzte Bestätigung. */
    let mitBcf = false;
    if (mitBcfWunsch) { const p = PROC.state(cfg, row), st = p.stages[Math.min(p.index, p.stages.length - 1)], prev = st && st.votes[me]; mitBcf = !(prev && (await PROC.content(prev)).bcf); }
    if (!mitBcf) await abschluss();
    const k = ckFest || ck, ohne = fehlt.concat(k.ohne, dk.ohne);
    const s = idsSummary(), extra = Object.assign({}, s ? { ids: s } : null, ohne.length ? { ohne } : null, k.extra);
    { const b = $("jVote"), m = $("jMsg"); if (b) b.disabled = true; if (m) m.textContent = "Speichere…"; } // das Panel kann beim Abschliessen neu gezeichnet worden sein
    const r = await PROC.vote(cfg, row, val, com, { bcf: mitBcfWunsch, extra: Object.keys(extra).length ? extra : null, askBcf: async d => { const th = await askBcf(d, null); if (th) await abschluss(); return th; } });
    if (r.cancelled) return frei(r.message);
    if (r.saved !== false && !fertig) await abschluss(); // Sicherheitsnetz: die Meldung ist gespeichert, also auch die Prüfungen
    V.melden = false;
    if (r.saved !== false) draft(null);
    await renderJob(r.message);
  } catch (err) { frei("Fehler: " + err.message); }
});

/* ---------- Dateien laden (mehrere je Art; aus dem Projekt oder vom Computer) ---------- */
const SRC = { sv: { sel: "svFile", inp: "svLocal", box: "svFiles", ext: ".bcsv", parse: t => SV.parse(t), files: [] }, ids: { sel: "idsFile", inp: "idsLocal", box: "idsFiles", ext: ".ids", parse: t => IDS.parse(t), files: [] } };
function renderSrc(kind) {
  /* Wie in den Einstellungen: nur Dateien aus «Prüfdateien: Wählen aus» (Einstellungen › Ordner) und aus der Ablage beim Hochladen */
  const c = SRC[kind], oc = V.ctx ? TC.ordnerCfg(V.ctx.cfg) : {}, ab = V.ctx ? TC.pruefAblage(V.ctx.cfg) : "";
  const avail = V.ctx ? V.ctx.files.filter(f => f.name.toLowerCase().endsWith(c.ext) && !c.files.some(x => x.id === f.id) && (TC.imOrdner(f, oc.pruef) || (f.path || "").startsWith(ab))) : [];
  $(c.sel).innerHTML = '<option value="">Datei hinzufügen</option>' + avail.map(f => '<option value="' + esc(f.id) + '">' + esc((f.path || "") + f.name) + '</option>').join("") + '<option value="@pick">Vom Computer wählen (mehrere möglich)</option>';
  const n = c.files.length, open = c.open === undefined ? n <= 3 : c.open;
  $(c.box).innerHTML = !n ? "" : '<details' + (open ? " open" : "") + '><summary>' + n + (n === 1 ? " Datei" : " Dateien") + ' geladen</summary>' +
    c.files.map((f, i) => '<div class="fr"><span title="' + esc(f.name) + '">' + esc(f.name) + '</span><button class="x" data-rm="' + i + '" title="Entfernen" aria-label="' + esc(f.name) + ' entfernen">×</button></div>').join("") +
    (n > 1 ? '<button class="sm" data-rm="all">Alle entfernen</button>' : "") + '</details>';
  const d = $(c.box).querySelector("details"); if (d) d.ontoggle = () => { c.open = d.open; if (typeof layoutSv === "function") layoutSv(); };
  /* Zusammenfassung in der eingeklappten Zeile; ändern darf, wer verwalten darf (oder wenn im Projekt keine Vorgabe hinterlegt ist) */
  const cfg = (V.ctx && V.ctx.cfg) || {}, hasStd = ((cfg.svFileIds || []).length + (cfg.idsFileIds || []).length) > 0, lock = hasStd && !(PROC.can && PROC.can.verwalten);
  $("srcSum").textContent = "· " + SRC.sv.files.length + " Farbansicht-Datei" + (SRC.sv.files.length === 1 ? "" : "en") + ", " + SRC.ids.files.length + " IDS-Datei" + (SRC.ids.files.length === 1 ? "" : "en");
  $("srcNote").textContent = lock ? "Vorgabe des Projekts für die Reiter «Farben» und «IDS». Ändern kann sie, wer Prüfende zuweisen darf." : "Diese Dateien gelten für die Reiter «Farben» und «IDS».";
  $(c.sel).hidden = lock; for (const b of $(c.box).querySelectorAll("button")) b.hidden = lock;
  /* Vorgabe des Projekts und keine Berechtigung zum Ändern: Abschnitt ganz ausblenden (es gibt nichts zu tun). Sonst eingeklappt mit Zusammenfassung. */
  $("srcBox").hidden = lock;
}
async function addSrc(kind, name, text, id) {
  const c = SRC[kind];
  if (c.files.some(f => (id && f.id === id) || (!id && !f.id && f.name === name))) return;
  c.files.push({ id: id || null, name, data: c.parse(text) }); // Fehler beim Lesen: Datei wird nicht aufgenommen
}
function wireSrc(kind, rebuild) {
  const c = SRC[kind], after = () => { renderSrc(kind); rebuild(); };
  $(c.sel).onchange = async () => {
    const v = $(c.sel).value; $(c.sel).value = "";
    if (v === "@pick") return $(c.inp).click();
    const f = v && V.ctx.files.find(x => x.id === v); if (!f) return;
    try { clearErr(); status("Lade «" + f.name + "»…"); await addSrc(kind, f.name, new TextDecoder("utf-8").decode(await TC.downloadBytes(f.id)), f.id); status("«" + f.name + "» geladen."); } catch (e) { fail(new Error("«" + f.name + "»: " + e.message)); }
    after();
  };
  $(c.inp).onchange = async () => {
    clearErr();
    for (const f of $(c.inp).files) { try { await addSrc(kind, f.name, await f.text(), null); } catch (e) { fail(new Error("«" + f.name + "»: " + e.message)); } }
    $(c.inp).value = ""; after();
  };
  $(c.box).addEventListener("click", e => { const b = e.target.closest("button[data-rm]"); if (!b) return; if (b.dataset.rm === "all") c.files.length = 0; else c.files.splice(+b.dataset.rm, 1); after(); });
}
/* Vorgaben aus den Einstellungen laden */
/* Hinterlegte Prüfdateien: Angaben direkt je Datei holen (ohne auf die Dateiliste des ganzen Projekts zu warten) */
let ctxReady = Promise.resolve();
async function fileMeta(id) {
  try { const m = await TC.rest("files/" + encodeURIComponent(id)); if (m && m.name) return { id, name: m.name, versionId: m.versionId || "" }; } catch (e) { /* Ersatzweg über die Dateiliste */ }
  await ctxReady; const f = V.ctx && V.ctx.files.find(x => x.id === id);
  return f ? { id, name: f.name, versionId: f.versionId || "" } : null;
}
/* Inhalt einer Prüfdatei: je Version einmal herunterladen, danach aus dem Zwischenspeicher des Browsers */
async function cachedText(m) {
  const key = "https://bs-pf.invalid/" + encodeURIComponent(m.id) + "/" + encodeURIComponent(m.versionId); let store = null;
  if (m.versionId && window.caches) { try { store = await caches.open("bs-pf-pruefdateien-1"); const hit = await store.match(key); if (hit) return await hit.text(); } catch (e) { store = null; } }
  const text = new TextDecoder("utf-8").decode(await TC.downloadBytes(m.id));
  if (store) { try { for (const k of await store.keys()) if (k.url.startsWith("https://bs-pf.invalid/" + encodeURIComponent(m.id) + "/")) await store.delete(k); await store.put(key, new Response(text)); } catch (e) { /* ohne Zwischenspeicher */ } }
  return text;
}
async function loadDefaults(kind, ids, rebuild) {
  if (!ids.length) return;
  $(kind + "Msg").textContent = "Prüfdateien werden geladen…";
  const got = await Promise.all(ids.map(async id => { try { const m = await fileMeta(id); return m ? [m, await cachedText(m)] : null; } catch (e) { fail(new Error("Prüfdatei konnte nicht geladen werden: " + e.message)); return null; } }));
  for (const g of got) if (g) { try { await addSrc(kind, g[0].name, g[1], g[0].id); } catch (e) { fail(new Error("«" + g[0].name + "»: " + e.message)); } await new Promise(r => setTimeout(r, 0)); }
  renderSrc(kind); rebuild();
}

/* ---------- Farbansichten ---------- */
/* Alle geladenen Dateien zusammen: Sätze mit ihren Farbansichten, wie in BIMcollab Zoom */
function svLoad() {
  V.svViews = []; V.svRes = null; V.svAll = null; $("svBcfAll").hidden = true; $("svLegend").innerHTML = "";
  for (const f of SRC.sv.files) for (const set of f.data) for (const view of set.views) V.svViews.push({ view, set, file: f.name });
  const has = V.svViews.length > 0;
  $("svList").hidden = !has; $("svSplit").hidden = !has; $("svAll").disabled = !has;
  if (!has) { $("svMsg").textContent = "Datei hinzufügen. Ein Klick auf eine Farbansicht färbt das Modell ein."; return; }
  svRenderList();
}
function svRenderList() {
  const sets = new Set(V.svViews.map(x => x.set)).size;
  $("svMsg").textContent = PLUR(V.svViews.length + " Farbansichten") + " in " + sets + (sets === 1 ? " Satz" : " Sätzen") + ". Anklicken färbt das Modell ein.";
  const groups = []; for (const [i, x] of V.svViews.entries()) { let g = groups[groups.length - 1]; if (!g || g.set !== x.set) groups.push(g = { set: x.set, file: x.file, items: [] }); g.items.push([i, x]); }
  const closed = groups.length > 3;
  $("svFind").hidden = V.svViews.length < 12; $("svFind").value = "";
  V.svStat = {}; V.svHit = {}; $("svOnlyBox").hidden = true; $("svOnly").checked = false; $("svList").classList.remove("hit");
  const h = groups.map(g => '<div class="sg' + (closed ? " closed" : "") + '"><button class="grp" title="' + esc(g.file) + '" aria-expanded="' + !closed + '"><span class="gt"><span class="tw">▾</span> ' + esc(g.set.title) + ' <span class="mut">· ' + g.items.length + '</span></span><span class="v gv"></span></button>' +
    g.items.map(([i, x]) => '<button class="it" data-i="' + i + '"><span class="dot"></span><span class="n">' + esc(x.view.title) + '</span><span class="v" id="svw' + i + '"></span></button>').join("") + '</div>').join("");
  $("svList").innerHTML = h; $("svHead").hidden = !V.svViews.length;
  layoutSv();
}
/* Höhe der beiden Bereiche: Liste der Farbansichten oben (verschiebbar), Farbliste unten füllt den Rest */
function layoutSv() {
  const tab = $("tab-sv"); if (tab.hidden) return;
  tab.style.height = Math.max(320, window.innerHeight - tab.getBoundingClientRect().top - 8) + "px";
  const list = $("svList"), room = tab.clientHeight - (list.offsetTop - tab.offsetTop) - 12, max = Math.max(80, room - 90);
  let h = V.svH; if (!h) { try { h = +localStorage.getItem("svH2") || 0; } catch (e) { h = 0; } }
  if (!h) h = Math.round(room / 2); // Standard: oben die Farbansichten, unten das Ergebnis, je zur Hälfte
  list.style.height = Math.max(60, Math.min(h, max)) + "px";
  $("svHead").style.setProperty("--sbw", (list.offsetWidth - list.clientWidth) + "px");
}
window.addEventListener("resize", layoutSv);
{
  const sp = $("svSplit"); let startY = 0, startH = 0;
  const setH = h => { V.svH = Math.max(60, h); try { localStorage.setItem("svH2", String(V.svH)); } catch (e) { /* ohne Speichern */ } layoutSv(); };
  sp.addEventListener("pointerdown", e => { startY = e.clientY; startH = $("svList").offsetHeight; sp.setPointerCapture(e.pointerId); e.preventDefault(); });
  sp.addEventListener("pointermove", e => { if (sp.hasPointerCapture(e.pointerId)) setH(startH + e.clientY - startY); });
  sp.addEventListener("keydown", e => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setH($("svList").offsetHeight + (e.key === "ArrowDown" ? 30 : -30)); } });
}
function markView(i) { for (const b of $("svList").querySelectorAll(".it")) b.classList.toggle("on", String(i) === b.dataset.i); }
async function svPaint() {
  const r = V.svRes;
  await TC.api.viewer.setObjectState(undefined, { color: "reset", visible: "reset" });
  if (r.shown.size < MODEL.elements.length) await hide(MODEL.elements.filter(el => !r.shown.has(el)));
  for (const g of r.groups) if (g.color) await paint(g.els, g.color);
  V.isolated = null; V.painted = true;
}
async function svApply(i) {
  const view = V.svViews[i] && V.svViews[i].view; if (!view) return;
  await ensureModel(); markView(i);
  status("Farbansicht «" + view.title + "» wird angewendet…");
  const r = SV.evaluate(view, MODEL.elements); V.svRes = r; V.svView = view; V.svOpen = null; V.svPos = -1;
  await svPaint();
  svCount(i, r); svLegend();
  status("Farbansicht «" + view.title + "» angewendet.");
}
function svLegend() {
  const r = V.svRes, view = V.svView;
  $("svLegend").innerHTML = '<h2>' + esc(view.title) + '</h2>' + (r.unsupported.length ? '<div class="warn small">Nicht unterstützt und darum übersprungen: ' + esc(r.unsupported.join(", ")) + '</div>' : '') +
    (!r.shown.size ? '<p><span class="pill p-none">keine Elemente</span> <span class="small mut">Diese Farbansicht trifft im gewählten Modell auf kein Bauteil zu.</span></p>' : '') +
    '<p class="small mut" style="margin:2px 0">' + PLUR(r.shown.size + ' Bauteile') + (r.missing ? ' · <b style="color:var(--bad)">' + r.missing + ' ohne Wert</b>' : ' · alle mit Wert') +  ' · Klick auf eine Zeile wählt die Bauteile aus.' +
    (V.isolated !== null && V.isolated !== undefined ? ' <button class="sm" id="svUndo">Isolierung aufheben</button>' : '') + (r.missing ? ' <button class="sm" id="svBcf1" title="BCF-Thema für die Bauteile ohne Wert in dieser Farbansicht">BCF-Thema …</button>' : '') + '</p>' +
    '<div class="lst">' + r.groups.map((g, k) => '<div class="lgr"><button class="tw2" data-x="' + k + '" aria-expanded="' + (V.svOpen === k) + '" title="Bauteile dieser Gruppe einzeln durchgehen"' + (g.els.length ? '' : ' disabled') + '>' + (V.svOpen === k ? "▾" : "▸") + '</button><button class="it' + (V.isolated === k ? " on" : "") + '" data-g="' + k + '"><span class="sw" style="background:' + (g.color ? SV.hex(g.color) : "#fff") + ';opacity:' + (g.color && g.color.a < 255 ? .45 : 1) + '"></span><span class="n">' + esc(g.label) + '</span><span class="c">' + g.els.length + '</span></button><button class="ic" data-iso="' + k + '" title="' + (V.isolated === k ? "Isolierung aufheben" : "Nur diese Bauteile zeigen (isolieren)") + '" aria-label="' + (V.isolated === k ? "Isolierung aufheben" : "Isolieren") + ': ' + esc(g.label) + '"' + (g.els.length ? "" : " disabled") + '>' + (V.isolated === k ? "◉" : "◎") + '</button></div>' + (V.svOpen === k ? svElsHtml(g, k) : "")).join("") + '</div>';
}
/* Aufgeklappte Kachel: die Bauteile der Gruppe einzeln, mit Vor/Zurück */
const SVMAX = 300;
function svElsHtml(g, k) {
  const n = g.els.length, pos = V.svPos, from = Math.max(0, Math.min(pos - 20, n - SVMAX)), part = g.els.slice(from, from + SVMAX);
  return '<div class="els"><div class="nav"><button class="sm" data-step="-1" title="Vorheriges Bauteil">‹</button><span>' + (pos >= 0 ? (pos + 1) + " von " + n : n + (n === 1 ? " Bauteil" : " Bauteile")) + '</span><button class="sm" data-step="1" title="Nächstes Bauteil">›</button>' +
    '<label class="chk small"><input type="checkbox" id="svZoom"' + (V.svZoom === false ? "" : " checked") + '> heranzoomen</label></div>' +
    (from ? '<div class="mut small">… ' + from + ' davor</div>' : '') +
    part.map((el, j) => '<button class="el' + (from + j === pos ? " on" : "") + '" data-e="' + (from + j) + '"><span class="n">' + esc(el.name || "(ohne Name)") + '</span><span class="c">' + esc(el.cls || "") + '</span></button>').join("") +
    (from + SVMAX < n ? '<div class="mut small">… ' + (n - from - SVMAX) + ' weitere (mit › weitergehen)</div>' : '') + '</div>';
}
async function svPick(k, pos) {
  const g = V.svRes.groups[k], n = g.els.length; if (!n) return;
  V.svPos = ((pos % n) + n) % n; const el = g.els[V.svPos];
  await select([el]);
  if (V.svZoom !== false) { try { await TC.api.viewer.setCamera(sel(rtOf([el]))); } catch (e) { /* Viewer kann nicht auf das Bauteil zoomen: Auswahl bleibt */ } }
  svLegend(); const on = $("svLegend").querySelector(".el.on"); if (on) on.scrollIntoView({ block: "nearest" });
  status("Bauteil " + (V.svPos + 1) + " von " + n + " ausgewählt: " + (el.name || "(ohne Name)") + " · " + (el.cls || "") + " – " + g.label);
}
/* Stand je Farbansicht: none = trifft auf kein Bauteil zu, bad = Bauteile ohne Wert, ok = alle mit Wert. Färbt Zeile und Satz-Überschrift. */
function svMarks() {
  let any = false;
  for (const sg of $("svList").querySelectorAll(".sg")) {
    let ja = 0, nein = 0, open = 0;
    for (const b of sg.querySelectorAll(".it")) { const h = V.svHit[b.dataset.i]; b.classList.remove("r-ja", "r-nein"); if (h === undefined) open++; else { b.classList.add(h ? "r-ja" : "r-nein"); h ? ja++ : nein++; any = true; } }
    sg.classList.toggle("empty", !open && !ja && nein > 0);
    sg.querySelector(".gv").innerHTML = ja ? '<b class="ja">Ja</b>' : (!open && nein ? '<b class="nein">Nein</b>' : "");
    sg.querySelector(".gv").title = ja ? "Mindestens eine Farbansicht dieses Satzes hat in diesem Modell Werte gefunden" : "Keine Farbansicht dieses Satzes hat in diesem Modell Werte gefunden";
  }
  $("svOnlyBox").hidden = !any;
}
/* Je Farbansicht: Werte gefunden Ja/Nein (mindestens ein Bauteil mit Wert). svStat bleibt für die gespeicherte Farbprüfung. */
function svCount(i, r, later) {
  V.svStat[i] = !r.shown.size ? "none" : r.missing ? "bad" : "ok"; V.svHit[i] = r.shown.size - r.missing > 0; if (!later) svMarks();
  const w = $("svw" + i); if (!w) return;
  w.innerHTML = V.svHit[i] ? '<b class="ja">Ja</b>' : '<b class="nein">Nein</b>';
  w.title = V.svHit[i] ? "In diesem Modell hat mindestens ein Bauteil einen Wert" : !r.shown.size ? "Diese Farbansicht betrifft in diesem Modell kein Bauteil" : "Kein Bauteil hat in diesem Modell einen Wert";
}
async function svIsolate(k) {
  const g = V.svRes.groups[k], keep = new Set(g.els), ids = rtOf(g.els);
  let ok = false;
  try { ok = (await TC.api.viewer.isolateEntities([{ modelId: V.read, entityIds: ids }])) !== false; } catch (e) { ok = false; } // eigene Funktion des Viewers («nur Auswahl zeigen»)
  if (!ok) { // Ersatzweg: erst alle anderen ausblenden, dann die Gruppe sicher einblenden
    await hide(MODEL.elements.filter(el => !keep.has(el)));
    for (const part of chunk(ids, 4000)) await TC.api.viewer.setObjectState(sel(part), { visible: true });
  }
  V.isolated = k; svLegend(); status(g.els.length + " Bauteile isoliert: " + g.label);
}
async function svUnisolate() { if (!V.svRes) return; await svPaint(); svLegend(); status("Isolierung aufgehoben."); }
$("svList").addEventListener("click", e => {
  const g = e.target.closest(".grp"); if (g) { const c = g.parentNode.classList.toggle("closed"); g.setAttribute("aria-expanded", !c); return; }
  const b = e.target.closest(".it"); if (b) svApply(+b.dataset.i).catch(fail);
});
$("svOnly").onchange = () => $("svList").classList.toggle("hit", $("svOnly").checked);
$("svFind").addEventListener("input", () => {
  const q = $("svFind").value.trim().toLowerCase(); $("svList").classList.toggle("find", !!q);
  for (const sg of $("svList").querySelectorAll(".sg")) { let n = 0; for (const b of sg.querySelectorAll(".it")) { const hit = !q || b.textContent.toLowerCase().includes(q) || sg.querySelector(".grp").textContent.toLowerCase().includes(q); b.hidden = !hit; if (hit) n++; } sg.hidden = !n; }
});
$("svLegend").addEventListener("click", async e => {
  if (e.target.id === "svUndo") return svUnisolate().catch(fail);
  if (e.target.id === "svZoom") { V.svZoom = e.target.checked; return; }
  if (!V.svRes) return;
  const iso = e.target.closest("button[data-iso]"); if (iso) return (V.isolated === +iso.dataset.iso ? svUnisolate() : svIsolate(+iso.dataset.iso)).catch(fail);
  const x = e.target.closest(".tw2"), el = e.target.closest(".el"), st = e.target.closest("[data-step]");
  if (x) { const k = +x.dataset.x; V.svOpen = V.svOpen === k ? null : k; V.svPos = -1; svLegend(); return; }
  if (el) return svPick(V.svOpen, +el.dataset.e).catch(fail);
  if (st) return svPick(V.svOpen, V.svPos < 0 ? (+st.dataset.step > 0 ? 0 : -1) : V.svPos + +st.dataset.step).catch(fail);
  const b = e.target.closest(".it"); if (!b) return;
  try { const g = V.svRes.groups[+b.dataset.g], n = await select(g.els); status(n + " Bauteile ausgewählt: " + g.label); } catch (err) { fail(err); }
});
/* Rechtsklick auf eine Zeile der Farbliste: Menü mit Isolieren / Aufheben / Auswählen */
$("svLegend").addEventListener("contextmenu", e => {
  const b = e.target.closest(".it"); if (!b || !V.svRes) return;
  e.preventDefault();
  const m = $("ctx"); m.dataset.g = b.dataset.g; m.hidden = false;
  m.querySelector("[data-c=undo]").disabled = V.isolated === null || V.isolated === undefined;
  m.style.left = Math.max(4, Math.min(e.clientX, window.innerWidth - m.offsetWidth - 6)) + "px"; m.style.top = Math.max(4, Math.min(e.clientY, window.innerHeight - m.offsetHeight - 6)) + "px";
  m.querySelector("button").focus();
});
$("ctx").addEventListener("click", async e => {
  const c = e.target.dataset.c, k = +$("ctx").dataset.g; $("ctx").hidden = true; if (!c) return;
  try { if (c === "iso") await svIsolate(k); if (c === "undo") await svUnisolate(); if (c === "sel") { const g = V.svRes.groups[k], n = await select(g.els); status(n + " Bauteile ausgewählt: " + g.label); } } catch (err) { fail(err); }
});
document.addEventListener("click", e => { if (!e.target.closest("#ctx")) $("ctx").hidden = true; });
document.addEventListener("keydown", e => { if (e.key === "Escape") $("ctx").hidden = true; });
$("svReset").onclick = $("idsReset").onclick = () => resetColors().then(() => { markView(null); V.isolated = null; if (V.svRes) svLegend(); status("Farben zurückgesetzt."); }).catch(fail);
/* Bauteile ohne Wert einer ausgewerteten Farbansicht */
const svMissing = r => r.groups.filter(g => g.missing).reduce((a, g) => a.concat(g.els), []);
/* BCF für eine einzelne Farbansicht (Bauteile ohne Wert) */
$("svLegend").addEventListener("click", async e => {
  if (e.target.id !== "svBcf1" || !V.svRes) return;
  try {
    const els = svMissing(V.svRes), view = V.svView; await select(els);
    const t = await askBcf({ title: "Fehlende Werte: " + view.title + " – " + V.model.name, description: "Farbansicht «" + view.title + "» im Modell «" + V.model.name + "»: " + els.length + " von " + V.svRes.shown.size + " Bauteilen haben keinen Wert.\n\nGeprüft am: " + new Date().toLocaleString("de-CH") + "\nAktueller Stand: Modell im 3D-Viewer öffnen → Panel «Prüfung» → Farbansichten → «" + view.title + "».", assignedTo: modellierer(), intro: "Ein Thema für die Bauteile ohne Wert in dieser Farbansicht." }, els.slice(0, 1000).map(x => x.guid));
    status(t ? "BCF-Thema erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "." : "Abgebrochen – kein Thema erstellt.");
  } catch (err) { fail(err); }
});
/* Ein gemeinsames BCF für alles, was «Alle auswerten» ergeben hat */
$("svBcfAll").onclick = async e => {
  const b = e.currentTarget; if (!V.svAll || !V.svAll.length) return; b.disabled = true;
  try {
    const MAXL = 60, list = V.svAll.slice().sort((x, y) => y.els.length - x.els.length), all = new Set(); for (const v of list) for (const el of v.els) all.add(el);
    /* Die Beschreibung darf höchstens 2048 Zeichen haben: je Farbansicht eine Zeile, wenn das passt – sonst je Satz eine Zeile */
    const head = "Auswertung der Farbansichten für das Modell «" + V.model.name + "»: " + list.length + " von " + V.svViews.length + " Farbansichten haben Bauteile ohne Wert, " + all.size + " Bauteile sind betroffen.\n\nGeprüft am: " + new Date().toLocaleString("de-CH") + "\n\nFehlende Werte:\n",
      foot = "\n\nAktueller Stand: Modell im 3D-Viewer öffnen → Panel «Prüfung» → Farbansichten → «Alle auswerten».", room = 2000 - head.length - foot.length;
    let lines = list.slice(0, MAXL).map(v => "- " + (v.set ? v.set + " › " : "") + v.title + ": " + v.els.length + " Bauteile ohne Wert");
    if (list.length > MAXL || lines.join("\n").length > room) {
      const sets = new Map(); for (const v of list) { const g = sets.get(v.set) || { n: 0, els: new Set() }; g.n++; for (const el of v.els) g.els.add(el); sets.set(v.set, g); }
      lines = [...sets.entries()].sort((x, y) => y[1].els.size - x[1].els.size).map(([name, g]) => "- " + (name || "(ohne Satz)") + ": " + g.n + (g.n === 1 ? " Farbansicht" : " Farbansichten") + ", " + g.els.size + " Bauteile ohne Wert");
    }
    let n = lines.length, more = ""; while (n > 1 && (lines.slice(0, n).join("\n") + more).length > room) { n--; more = "\n… und " + (lines.length - n) + " weitere"; }
    const text = head + lines.slice(0, n).join("\n") + more + foot;
    await select([...all]);
    const t = await askBcf({ title: "Farbansichten: " + V.model.name + " – " + list.length + " mit fehlenden Werten", description: text, assignedTo: modellierer(), intro: "Ein gemeinsames Thema für alle Farbansichten mit fehlenden Werten. Angehängt werden die betroffenen Bauteile (höchstens 1000)." }, [...all].slice(0, 1000).map(x => x.guid));
    status(t ? "BCF-Thema für alle fehlenden Werte erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "." : "Abgebrochen – kein Thema erstellt.");
  } catch (err) { fail(err); }
  b.disabled = false;
};
/* Alle Farbansichten auswerten; Fehler gehen an den Aufrufer («Alles Offene prüfen» zeigt sie auf der Zeile) */
async function svRun() {
  await ensureModel(); const set = { views: V.svViews.map(x => x.view) }; let bad = 0;
  V.svAll = [];
  for (let i = 0; i < set.views.length; i++) { const r = SV.evaluate(set.views[i], MODEL.elements); svCount(i, r, true); if (r.missing) { bad++; V.svAll.push({ title: set.views[i].title, set: (V.svViews[i].set || {}).title || "", els: svMissing(r) }); } if (i % 3 === 2) await new Promise(x => setTimeout(x, 0)); }
  $("svBcfAll").hidden = !bad; svMarks();
  const st = Object.values(V.svStat), cnt = { ok: st.filter(x => x === "ok").length, bad: st.filter(x => x === "bad").length, none: st.filter(x => x === "none").length };
  let saved = "";
  if (V.key && V.ctx && V.ctx.files.length) { // Zwischenstand der Prüfung festhalten (nur wenn neu oder verändert)
    try {
      const keys = V.row ? V.row.keys : [V.key], fs = V.row ? V.row.fassungen.concat(V.fassung) : [V.fassung], last = PROC.myChecks(keys, fs, TC.user.id).sv;
      if (!last || last.ok !== cnt.ok || last.bad !== cnt.bad || last.none !== cnt.none) {
        await PROC.saveSv(V.key, V.fassung, cnt, { datei: V.model.name, dateien: SRC.sv.files.map(f => f.name).join(", "), ansichten: set.views.length, vollstaendig: cnt.ok, mitFehlendenWerten: cnt.bad, ohneBauteile: cnt.none,
          fehlend: V.svAll.slice().sort((x, y) => y.els.length - x.els.length).slice(0, 60).map(v => ({ satz: v.set, ansicht: v.title, bauteile: v.els.length })) });
        saved = " Ergebnis zu dieser Modellversion festgehalten.";
      } else saved = " Das Ergebnis ist bereits festgehalten (gleiches Ergebnis).";
      renderJob();
    } catch (x) { saved = " Das Ergebnis konnte nicht festgehalten werden (" + x.message + ")."; }
  }
  status(set.views.length + " Farbansichten ausgewertet: " + cnt.ok + " vollständig, " + cnt.bad + " mit fehlenden Werten, " + cnt.none + " ohne Bauteile." + saved);
  return saved;
}
$("svAll").onclick = () => svRun().catch(fail);

/* ---------- Revisionsvergleich: geöffnetes Modell gegen eine ältere Version (Vergleich über die GlobalId, dazu über die Geometrie – shared/geocmp.js) ---------- */
const VIOLET = { r: 123, g: 79, b: 214, a: 255 };
async function revVersions() {
  const sel0 = $("revOld");
  if (!V.model || !V.fileId) { sel0.innerHTML = '<option value="">Kein IFC-Modell eingeblendet</option>'; $("revRun").disabled = true; return; }
  if (V.revFor === V.model.id && V.revList) return;
  V.revFor = V.model.id; sel0.innerHTML = '<option value="">Lade Versionen…</option>'; $("revRun").disabled = true;
  let list = [];
  try { const res = await TC.rest("files/" + encodeURIComponent(V.fileId) + "/versions"); list = Array.isArray(res) ? res : (res && (res.versions || res.items)) || []; } catch (e) { $("revMsg").textContent = "Die Versionen konnten nicht gelesen werden (" + e.message + ")."; }
  list = list.filter(v => v && v.versionId).sort((a, b) => String(b.modifiedOn || "").localeCompare(String(a.modifiedOn || "")) || (parseInt(b.revision, 10) || 0) - (parseInt(a.revision, 10) || 0));
  /* geöffnete Version: die im Viewer geladene, sonst die neueste; zur Auswahl stehen nur ältere, die neueste davon zuerst (Standard) */
  let cur = list.findIndex(v => v.versionId === V.versionId); if (cur < 0) cur = 0;
  V.revCur = list[cur] || null; V.revList = list.slice(cur + 1);
  const label = v => (v.revision ? "Version " + VNR(v.revision) + " · " : "") + (v.modifiedOn ? fmtTime(v.modifiedOn) : "Version " + String(v.versionId).slice(0, 8)) + (v.modifiedBy ? " · " + ((v.modifiedBy.firstName || "") + " " + (v.modifiedBy.lastName || "")).trim() : "");
  sel0.innerHTML = V.revList.length ? V.revList.map((v, i) => '<option value="' + esc(v.versionId) + '">' + esc(label(v)) + (i === 0 ? " (vorherige Version)" : "") + '</option>').join("") : '<option value="">Keine ältere Version vorhanden</option>';
  $("revRun").disabled = !V.revList.length;
  if (!$("revMsg").textContent) $("revMsg").textContent = V.revList.length ? "Geöffnet: " + (V.revCur ? label(V.revCur) : "aktuelle Version") + ". " + (V.revList.length === 1 ? "1 ältere Version" : V.revList.length + " ältere Versionen") + " zur Auswahl." : "Von dieser Datei gibt es nur eine Version – es gibt nichts zu vergleichen.";
}
/* Rahmen der gelöschten Bauteile wieder entfernen */
async function revUnload() {
  if (V.revMarks && V.revMarks.length) { try { await TC.api.markup.removeMarkups(V.revMarks); } catch (e) { /* egal */ } } V.revMarks = [];
}
/* Gelöschte Bauteile als rote Rahmen einzeichnen (Hüllquader aus der älteren IFC-Datei, shared/geocmp.js).
   Die ältere Version wird dafür NICHT in den Viewer geladen: Der Viewer zeigt von einer Datei nur eine Version und würde das geöffnete Modell
   ersetzen (Testbericht Runde 2, F56). Rückgabe: { n: Zahl der Rahmen, grund: warum keiner oder nicht alle }. */
const REV_RAHMEN_MAX = 60;
async function revRahmen(deleted) {
  const mk = TC.api.markup; V.revMarks = [];
  if (!mk || typeof mk.addLineMarkups !== "function") return { n: 0, grund: "der Viewer kann keine Linien einzeichnen" };
  const alle = deleted.filter(e => e.geo && e.geo.min && e.geo.max), mit = alle.slice(0, REV_RAHMEN_MAX); let n = 0, grund = "";
  if (!alle.length) return { n: 0, grund: "sie haben keine Geometrie" };
  for (const e of mit) { try { const r = await mk.addLineMarkups(CLASHUI.kanten(e.geo, RED)); if (!n) console.info("Rahmen (gelöschtes Bauteil): Viewer meldet " + (r || []).length + " Linien zurück", e.geo.min, e.geo.max); V.revMarks.push(...(r || []).map(x => x && x.id).filter(x => x !== undefined && x !== null)); n++; } catch (x) { console.warn("Rahmen nicht gezeichnet", x); grund = "der Viewer hat das Einzeichnen abgelehnt"; break; } }
  if (!grund && n < deleted.length) grund = alle.length > mit.length ? "es werden höchstens " + REV_RAHMEN_MAX + " Rahmen gezeichnet" : "die übrigen haben keine Geometrie";
  return { n, grund };
}
$("revRun").onclick = async () => {
  const b = $("revRun"), versionId = $("revOld").value; if (!versionId) return;
  b.disabled = true; clearErr();
  try {
    await revUnload(); await ensureModel();
    const old = V.revList.find(v => v.versionId === versionId);
    status("Ältere Version wird heruntergeladen…"); bar(0.2);
    const bytes = await TC.downloadBytes(V.fileId, versionId);
    status("Ältere Version wird gelesen…"); bar(0.5);
    /* Zuordnung über die GUID, Attribute vergleichen; mit Haken zusätzlich Geometrie vergleichen und Bauteile mit neuer GUID über die Geometrie zuordnen */
    const useGeo = $("revGeo").checked; let tolMm = parseFloat(String($("revTol").value).replace(",", ".")); tolMm = tolMm > 0 ? Math.min(1000, Math.max(0.01, tolMm)) : 1; $("revTol").value = tolMm;
    const mitRahmen = $("revShowOld").checked, c = await GEO.run(bytes, { geometry: useGeo, tol: tolMm / 1000, status, delBoxes: mitRahmen }), oldEls = c.oldEls, { neu, chg, geo, kept, guid, del } = c;
    status("Modell wird eingefärbt…"); bar(0.8);
    await resetColors(); markView(null); V.isolated = null; V.painted = true; $("svLegend").innerHTML = ""; V.svRes = null;
    await paint(kept, GREY); await paint(guid, GREY); await paint(chg, ORANGE); await paint(geo, VIOLET); await paint(neu, GREEN);
    let rahmen = null; if (del.length && mitRahmen) rahmen = await revRahmen(del);
    /* guidMap: Zuordnung alt → neu der nur über die Geometrie zugeordneten Bauteile [{ alt, neu, gleich }] – Grundlage für spätere Vorschläge (Kollisionen, BCF, IDS) */
    V.rev = { neu, chg, geo, kept, guid, del, old, rahmen, changes: c.changes, geoChanges: c.geoChanges, pairs: c.pairs, guidMap: c.guidMap, withGeo: useGeo, tol: tolMm, ms: c.ms, open: geo.length ? "geo" : chg.length ? "chg" : null, sel: -1 }; bar(null); revRender();
    const sec = (c.ms / 1000).toFixed(c.ms < 10000 ? 1 : 0);
    $("revLegend").hidden = true; /* die Ergebnisliste zeigt dieselben Farben */
    status("Revisionsvergleich: " + neu.length + " neu, " + chg.length + " mit geänderten Attributen, " + (useGeo ? geo.length + " mit geänderter Geometrie, " : "") + kept.length + " unverändert, " + (useGeo ? guid.length + " nur mit neuer GUID, " : "") + del.length + " gelöscht." + (+sec >= 0.1 ? " Rechenzeit " + sec + " s" : "") + (useGeo ? " (Toleranz " + tolMm + " mm)." : "."));
  } catch (e) { bar(null); fail(e); }
  b.disabled = !(V.revList && V.revList.length);
};
/* Ausgeführten Revisionsvergleich im Verlauf festhalten (shared/revlog.js): beim Melden der Prüfung und beim Abschliessen der IDS- oder Kollisionsprüfung.
   Ein Fehler dabei hält die Meldung nicht auf. */
async function revLog() {
  const r = V.rev; if (!r || !V.key || !V.ctx || !V.ctx.files.length) return null;
  try {
    const e = await REVLOG.schreibe(r, { key: V.key, fassung: V.fassung, keys: V.row ? V.row.keys : [V.key], fassungen: V.row ? V.row.fassungen.concat(V.fassung) : [V.fassung], datei: V.model.name, revisionNeu: (V.revCur && V.revCur.revision) || null });
    if (!r.logged) { r.logged = true; revRender(); }
    return e;
  } catch (x) { console.warn("Revisionsvergleich nicht festgehalten", x); return null; }
}
function revRender() {
  const r = V.rev, box = $("revOut"); if (!r) { box.hidden = true; return; }
  const revName = (v, alt) => (v && v.revision ? "Version " + VNR(v.revision) : alt), ra = revName(r.old, "alt") + " (alt)", rb = revName(V.revCur, "neu") + " (neu)";
  const cell = (v, cls, none) => '<td class="' + cls + (v === undefined ? " e" : "") + '">' + (v === undefined ? none : esc(v)) + '</td>';
  const rows = (l, o, n) => l.slice(0, 200).map(c => '<tr><td>' + esc(c.k) + '</td>' + cell(c.a, "o", o) + cell(c.b, "n", n) + '</tr>').join("");
  /* Tabelle alt/neu: zuerst die Geometrie (Lage, Ausdehnung, Volumen), dann die Attribute; bei neuer GUID zuoberst die beiden GUIDs */
  const geoTable = el => { const l = r.geoChanges.get(el) || []; return l.length ? '<table class="chg geo"><tr><th>Geometrie</th><th>' + esc(ra) + '</th><th>' + esc(rb) + '</th></tr>' + rows(l, "–", "–") + '</table>' : ''; };
  const table = el => { const o = r.pairs.get(el), l = (o ? [{ k: "GlobalId (GUID neu vergeben)", a: o.guid, b: el.guid }] : []).concat(r.changes.get(el) || []); if (!l.length) return geoTable(el); return geoTable(el) + '<table class="chg"><tr><th>Merkmal</th><th>' + esc(ra) + '</th><th>' + esc(rb) + '</th></tr>' + l.slice(0, 200).map(c => '<tr><td>' + esc(c.k) + '</td>' + cell(c.a, "o", "(kein Wert)") + cell(c.b, "n", "(entfernt)") + '</tr>').join("") + (l.length > 200 ? '<tr><td colspan="3" class="mut">… ' + (l.length - 200) + ' weitere</td></tr>' : '') + '</table>'; };
  const row = (k, label, col, list, hint) => '<div class="lgr"><button class="tw2" data-rx="' + k + '"' + (list.length ? "" : " disabled") + ' title="Bauteile auflisten">' + (r.open === k ? "▾" : "▸") + '</button><button class="it" data-rg="' + k + '"><span class="sw" style="background:' + col[0] + ';opacity:' + col[1] + '"></span><span class="n">' + label + (hint ? ' <span class="mut">' + hint + '</span>' : '') + '</span><span class="c">' + list.length + '</span></button></div>' +
    (r.open === k ? '<div class="els">' + list.slice(0, 2000).map((el, n) => { const det = k === "chg" || k === "geo", nc = det ? (r.changes.get(el) || []).length : 0, on = det && r.sel === n;
      const pill = k === "geo" ? ' <span class="pill p-geo">Geometrie' + (nc ? " + " + nc + (nc === 1 ? " Attribut" : " Attribute") : "") + '</span>' : nc ? ' <span class="pill p-wait">' + nc + (nc === 1 ? " Änderung" : " Änderungen") + '</span>' : '';
      return '<button class="el' + (on ? " on" : "") + '" data-re="' + k + '|' + n + '"><span class="n">' + esc(el.name || "(ohne Name)") + pill + (k === "chg" && r.pairs.has(el) ? ' <span class="pill">GUID neu</span>' : '') + '</span><span class="c">' + esc(el.cls || "") + '</span></button>' + (on ? table(el) : ''); }).join("") + (list.length > 300 ? '<div class="mut small">… ' + (list.length - 300) + ' weitere</div>' : '') + '</div>' : '');
  const nGuid = r.guid.length, nGuidChg = r.guidMap.length - nGuid;
  const nR = r.rahmen ? r.rahmen.n : 0, delHint = !r.del.length ? "" : nR ? "(" + (nR < r.del.length ? nR + " " : "") + (nR === 1 ? "als roter Rahmen" : "als rote Rahmen") + ")" : "(nur als Liste)";
  box.hidden = false;
  /* Gelöschte Bauteile: rote Rahmen an der früheren Stelle (die ältere Version wird nie in den Viewer geladen) */
  box.innerHTML = (!r.del.length ? '' : nR ? '<div class="hint small" id="revDelHint"><b>' + (nR === 1 && r.del.length === 1 ? "Das gelöschte Bauteil ist als roter Rahmen eingezeichnet." : nR === r.del.length ? "Die " + nR + " gelöschten Bauteile sind als rote Rahmen eingezeichnet." : nR + " von " + r.del.length + " gelöschten Bauteilen " + (nR === 1 ? "ist als roter Rahmen" : "sind als rote Rahmen") + " eingezeichnet (" + esc(r.rahmen.grund) + ").") + '</b> Der Rahmen zeigt den Umriss an der früheren Stelle. Das Bauteil selbst gibt es im geöffneten Modell nicht mehr; es lässt sich darum nicht anwählen.</div>'
      : r.rahmen ? '<div class="warn small" id="revDelWarn">Die gelöschten Bauteile konnten nicht als Rahmen eingezeichnet werden (' + esc(r.rahmen.grund) + '). Sie stehen unten als Liste.</div>'
      : '<div class="hint small">Die gelöschten Bauteile stehen unten als Liste. Mit dem Haken «Gelöschte Bauteile als rote Rahmen zeigen» werden sie im Viewer eingezeichnet.</div>') +
    (nGuid ? '<div class="hint small" id="revGuidHint">' + (nGuid === 1 ? "1 Bauteil hat eine neue GUID, ist aber sonst gleich." : nGuid + " Bauteile haben eine neue GUID, sind aber sonst gleich.") + ' Vermutlich hat das CAD die GUIDs beim Export neu vergeben.' + (nGuidChg ? ' ' + (nGuidChg === 1 ? "1 weiteres Bauteil mit neuer GUID hat geänderte Attribute und steht" : nGuidChg + " weitere Bauteile mit neuer GUID haben geänderte Attribute und stehen") + ' unter «geändert (Attribute)».' : '') + '</div>'
      : nGuidChg ? '<div class="hint small" id="revGuidHint">' + (nGuidChg === 1 ? "1 Bauteil hat eine neue GUID und geänderte Attribute. Es steht" : nGuidChg + " Bauteile haben eine neue GUID und geänderte Attribute. Sie stehen") + ' unter «geändert (Attribute)».</div>' : '') +
    '<div class="lst">' + row("neu", "neu", ["#3AA35A", 1], r.neu) + row("chg", "geändert (Attribute)", ["#E6A23C", 1], r.chg) + (r.withGeo ? row("geo", "geändert (Geometrie)", ["#7B4FD6", 1], r.geo) : '') + row("kept", "bestehend (unverändert)", ["#C8C8C8", .55], r.kept) + (r.withGeo ? row("guid", "unverändert, nur GUID neu", ["#C8C8C8", .55], r.guid) : '') + row("del", "gelöscht", ["#D63C32", 1], r.del, delHint) + '</div>' +
    '<p class="small mut">Klick auf eine Zeile wählt die Bauteile im Viewer aus; der Pfeil listet sie einzeln auf. Bei «geändert» zeigt ein Klick auf ein Bauteil die Tabelle mit den Werten der alten und der neuen Version' + (r.withGeo ? '; bei «geändert (Geometrie)» stehen dort Lage, Ausdehnung und Volumen (Toleranz ' + r.tol + ' mm). «Unverändert, nur GUID neu» zählt nicht als Abweichung' : '') + '.</p>' +
    (V.key && V.ctx && V.ctx.files.length ? '<p class="small mut" id="revLogNote">' + (r.logged ? "Der Vergleich ist im Verlauf des Modells festgehalten." : "Der Vergleich wird im Verlauf des Modells festgehalten, sobald du deine Prüfung meldest oder eine Prüfung abschliesst.") + '</p>' : '');
}
async function revSelect(k, els) {
  const r = V.rev;
  if (k !== "del") { const n = await select(els); status(n + " Bauteile ausgewählt."); return; }
  status("Gelöschte Bauteile gibt es im geöffneten Modell nicht mehr; sie lassen sich darum nicht anwählen." + (r.rahmen && r.rahmen.n ? " Die roten Rahmen zeigen, wo sie waren." : ""));
}
$("revOut").addEventListener("click", async e => {
  const r = V.rev; if (!r) return;
  const x = e.target.closest("[data-rx]"), g = e.target.closest("[data-rg]"), el = e.target.closest("[data-re]");
  try {
    if (x) { r.open = r.open === x.dataset.rx ? null : x.dataset.rx; r.sel = -1; revRender(); return; }
    if (el) { const [k, n] = el.dataset.re.split("|");
      if (k === "chg" || k === "geo") { r.sel = r.sel === +n ? -1 : +n; const top = $("revOut").scrollTop; revRender(); $("revOut").scrollTop = top; if (r.sel < 0) return; }
      else { for (const o of $("revOut").querySelectorAll(".el.on")) o.classList.remove("on"); el.classList.add("on"); }
      return revSelect(k, [r[k][+n]]); }
    if (g) return revSelect(g.dataset.rg, r[g.dataset.rg]);
  } catch (err) { fail(err); }
});
$("revGeo").onchange = () => { $("revTol").disabled = !$("revGeo").checked; $("revLegend").classList.toggle("nogeo", !$("revGeo").checked); };
$("revReset").onclick = async () => { try { await revUnload(); await resetColors(); V.painted = false; V.rev = null; revRender(); status("Farben zurückgesetzt."); } catch (e) { fail(e); } };

/* ---------- IDS-Prüfung ---------- */
/* Alle geladenen IDS-Dateien zusammen prüfen */
function idsLoad() {
  V.ids = null; $("idsOut").hidden = true; V.res = null; V.ro = null; V.sum = null;
  const fl = SRC.ids.files;
  if (fl.length) {
    V.ids = { specs: [], warnings: [] };
    for (const f of fl) { for (const sp of f.data.specs) { sp.src = f.name; V.ids.specs.push(sp); } V.ids.warnings.push(...f.data.warnings); }
    V.idsName = fl.map(f => f.name).join(", ");
    $("idsMsg").textContent = (fl.length === 1 ? (fl[0].data.title || fl[0].name) + (fl[0].data.date ? " · Stand " + fl[0].data.date : "") : fl.length + " IDS-Dateien") + " · " + PLUR(V.ids.specs.length + " Regeln") + (V.ids.warnings.length ? " · " + V.ids.warnings.length + (V.ids.warnings.length === 1 ? " Hinweis beim Lesen" : " Hinweise beim Lesen") : "");
  } else $("idsMsg").textContent = "IDS-Datei hinzufügen und Prüfung starten.";
  updateButtons(); if (V.model) renderJob();
}
/* Eigene abgeschlossene IDS-Prüfung dieser Modellversion: sperrt eine weitere Prüfung (ausser für Super Admin) */
function myCheck() {
  if (!V.key || !V.ctx) return null;
  return PROC.checksOf(V.row ? V.row.keys : [V.key], V.row ? V.row.fassungen.concat(V.fassung) : [V.fassung]).filter(c => c.user === TC.user.id).pop() || null;
}
function updateButtons() {
  const mine = myCheck(), sa = !!(PROC.can && PROC.can.superadmin), locked = !!mine && !sa, ro = !!V.ro;
  $("idsRun").disabled = !(V.ids && V.model) || locked || ro;
  $("idsDone").disabled = !V.res || ro || locked || !V.key;
  $("idsDone").hidden = !!V.canVote || !V.res || ro; $("idsRun").textContent = V.res && !ro ? "Erneut prüfen" : "Prüfen"; $("idsMenu").hidden = !V.res;
  for (const id of ["oVisible", "oStruct", "oTypes"]) $(id).disabled = locked || ro;
  const box = $("idsLock"); box.hidden = !mine || ro;
  const open = !!V.res && !ro && !mine, d = V.draft, ob = $("idsOpen");
  ob.hidden = !(open || (d && !V.res && !locked));
  if (open) { ob.className = "hint small"; ob.innerHTML = (V.canVote ? '<b>Wird mit deiner Meldung gespeichert.</b> Sobald du im Reiter «Prüfung» meldest, wird dieses Ergebnis verbindlich zum Modell abgelegt. ' : '<b>Noch nicht gespeichert.</b> Für andere sichtbar wird das Ergebnis mit «Ergebnis zum Modell speichern». ') + (V.saved ? 'Bis dahin ist es auf diesem Computer zwischengespeichert.' : 'Es konnte nicht zwischengespeichert werden: Wenn du das Panel schliesst, geht es verloren.'); }
  else if (!ob.hidden) { const z = d.zusammenfassung || {}; ob.className = "hint small"; ob.innerHTML = '<b>Zwischenstand der IDS-Prüfung vom ' + fmtTime(d.zeit) + '</b> (' + (z.bestanden || 0) + ' erfüllt, ' + (z.nichtBestanden || 0) + ' nicht erfüllt). <button class="lk" id="idsDraftGo">Wiederherstellen</button> · <button class="lk" id="idsDraftNo">Verwerfen</button>'; }
  if (mine) box.innerHTML = '<b>IDS-Ergebnis gespeichert.</b> Du hast die IDS-Prüfung dieser Modellversion am ' + fmtTime(mine.ts) + ' gespeichert (' + mine.pass + ' erfüllt, ' + mine.fail + ' nicht erfüllt). ' +
    (locked ? 'Eine weitere Prüfung ist erst mit einer neuen Modellversion möglich. ' : 'Als Super Admin kannst du trotzdem erneut prüfen. ') + '<button class="lk" data-ids="' + mine.ts + '|' + esc(mine.user) + '">Gespeichertes Ergebnis ansehen</button>';
}
/* Wirksames Ergebnis einer Anforderung: zugelassene Fehler zählen nicht als Fehler (Nur-Ansicht: Stand beim Abschliessen) */
const eff = r => (V.ro ? r.saved : r.status === "fail" && V.accept[r.spec.name] ? "acc" : r.status);
function sum() {
  if (V.sum) return V.sum;
  const R = V.res, s = { pass: 0, fail: 0, acc: 0, na: 0, failedSet: new Set(), valid: [] };
  for (const r of R.results) { const e = eff(r); s[e]++; if (e === "fail") { s.valid.push(r); for (const i of r.failEls) s.failedSet.add(i); } }
  s.failedElements = s.failedSet.size;
  if (V.ro) { const z = V.ro.z, n = (a, b) => (typeof a === "number" ? a : b); s.pass = n(z.bestanden, s.pass); s.fail = n(z.nichtBestanden, s.fail); s.acc = n(z.zugelassen, s.acc); s.na = n(z.ohneBauteil, s.na); s.failedElements = n(z.bauteileMitFehlern, s.failedElements); }
  return (V.sum = s);
}
function idsSummary() { if (!V.res || (V.ro && V.ro.user !== TC.user.id)) return null; const s = sum(); return { datei: V.idsName, bestanden: s.pass, nichtBestanden: s.fail, zugelassen: s.acc, ohneBauteil: s.na, bauteile: V.res.elements, bauteileMitFehlern: s.failedElements }; }
/* Räumliche Struktur des Modells: wird mit dem Haken «Strukturelemente nicht prüfen» ausgelassen (Räume bleiben Bauteile) */
const STRUCT = /^IFC(SITE|BUILDING|BUILDINGSTOREY|FACILITY|FACILITYPART|FACILITYPARTCOMMON|BRIDGE|BRIDGEPART|ROAD|ROADPART|RAILWAY|RAILWAYPART|MARINEFACILITY|MARINEPART|SPATIALZONE)$/;
/* IDS-Prüfung starten; Fehler gehen an den Aufrufer */
async function idsRunNow() {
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
    if ($("oStruct").checked) { // Strukturelemente (Grundstück, Bauwerk, Geschoss, Anlage und deren Teile) sind keine Bauteile
      const n0 = els.length; els = els.filter(el => !STRUCT.test(el.cls));
      if (n0 > els.length) note += (note ? note.slice(0, -1) + ", " : " (") + "ohne " + (n0 - els.length) + " Strukturelement" + (n0 - els.length > 1 ? "e" : "") + ")";
      if (!els.length) throw new Error("Nach dem Ausschluss der Strukturelemente bleibt kein Bauteil zum Prüfen.");
    }
    if (V.painted) { await resetColors(); markView(null); V.isolated = null; V.painted = false; $("svLegend").innerHTML = ""; V.svRes = null; } // Einfärbung der Farbansicht nicht in die IDS-Prüfung mitnehmen
    status("IDS-Prüfung läuft…"); bar(0);
    V.res = await IDS.run(V.ids, els, { strict: false, strictTypes: $("oTypes").checked, onProgress: (d, n) => { bar(d / n); status("IDS-Prüfung läuft… " + d + " / " + n + " Anforderungen"); } });
    V.res.note = note; V.res.checked = els; V.failIndex = null; V.open = -1; V.sum = null;
    bar(null); status("IDS geprüft: " + els.length + " Bauteile" + note + ", " + V.ids.specs.length + " Regeln, " + (V.res.ms / 1000).toFixed(1) + " s.");
    $("idsFilter").value = sum().fail ? "fail" : "";
    idsRender(); renderJob();
    if (!myCheck()) { V.draft = null; V.saved = await idsDraft("save"); }
  } catch (e) { bar(null); throw e; }
  finally { updateButtons(); }
}
$("idsRun").onclick = () => idsRunNow().catch(fail);
/* Titel einer Regel in Klartext: hat sie genau einen Befund, steht dieser zuerst – der technische Regelname klein darunter */
function plainTitle(r) {
  if (r.status === "fail" && r.reasons && r.reasons.length === 1 && String(r.reasons[0]).length <= 90 && !String(r.reasons[0]).includes(" · ")) return '<b>' + esc(String(r.reasons[0]).replace(/^Merkmal\s+\S+?\.(\S+)\s+fehlt$/, "$1 fehlt")) + '</b><small>' + esc(r.spec.name) + '</small>';
  return esc(r.spec.name);
}
function idsRender() {
  const R = V.res; if (!R) return;
  const s = sum();
  $("idsOut").hidden = false; $("idsBcfAll").disabled = !s.fail;
  const ro = V.ro; for (const id of ["idsBcfAll", "idsXls", "idsXlsUp"]) $(id).hidden = !!ro; $("idsMenu").hidden = false;
  $("idsRo").hidden = !ro;
  if (ro) $("idsRo").innerHTML = '<b>Gespeichertes Ergebnis · nur Ansicht</b><br>Abgeschlossen von ' + esc(ro.von) + ' am ' + fmtTime(ro.ts) + (ro.ids ? ' · IDS: ' + esc(ro.ids) : '') + '. Es kann nichts geändert werden.' +
    (ro.lost ? '<br>' + PLUR(ro.lost + ' gespeicherte Befunde betreffen Bauteile, die im geladenen Modell nicht vorkommen (andere Version geöffnet?).') : '') +
    (ro.alt ? '<br>Älteres Ergebnis: gespeichert sind nur die nicht erfüllten Regeln.' : '') + ' <button class="lk" id="idsRoX">Ansicht schliessen</button>';
  /* Kacheln sind Filter für die Liste; «Bauteile mit Fehlern» zeigt alle fehlerhaften Bauteile im Modell */
  const cur = $("idsFilter").value;
  $("idsKpi").innerHTML = [["nicht erfüllt", s.fail, "bad", "fail"], ["erfüllt", s.pass, "ok", "pass"], ["akzeptiert", s.acc, "wait", "acc"], ["betrifft Modell nicht", s.na, "mut", "na"], ["Bauteile mit Fehlern", s.failedElements + " / " + R.elements, s.failedElements ? "bad" : "ok", "@els"]]
    .map(k => '<button type="button" class="kpi kb' + (k[3] === cur ? " on" : "") + '" data-kf="' + k[3] + '"' + (k[3] === "@els" ? (s.failedElements ? "" : " disabled") + ' title="Alle Bauteile mit Fehlern im Modell rot zeigen und auswählen"' : ' aria-pressed="' + (k[3] === cur) + '" title="Liste filtern: ' + k[0] + ' (erneuter Klick zeigt alle)"') + '><b style="color:var(--' + k[2] + ')">' + k[1] + '</b>' + k[0] + '</button>').join("");
  const flt = $("idsFilter").value, q = $("idsSearch").value.trim().toLowerCase();
  const rows = R.results.map((r, i) => [r, i]).filter(([r]) => (!flt || eff(r) === flt) && (!q || r.spec.name.toLowerCase().includes(q)));
  $("idsCount").textContent = PLUR(rows.length + " von " + R.results.length + " Regeln");
  const pill = r => ({ pass: '<span class="pill p-ok" title="erfüllt">✓</span>', fail: '<span class="pill p-bad" title="nicht erfüllt">✕</span>', acc: '<span class="pill p-wait" title="Fehler akzeptiert">akzeptiert</span>', na: '<span class="pill p-n" title="Die Regel betrifft kein Bauteil dieses Modells">–</span>' })[eff(r)];
  $("idsList").innerHTML = rows.slice(0, 600).map(([r, i]) => '<button class="it' + (i === V.open ? " on" : "") + '" data-i="' + i + '">' + pill(r) + '<span class="n"' + (r.status === "na" ? ' style="color:var(--mut)"' : '') + ' title="' + esc(r.spec.name + (r.spec.src ? " · " + r.spec.src : "")) + '">' + plainTitle(r) + '</span><span class="c">' +
    (r.status === "na" ? "" : r.failEls.length ? r.failEls.length + " / " + r.applicable : r.applicable) + '</span></button>' + (i === V.open ? idsDetail(r, i) : "")).join("") || '<div class="det2">Keine Anforderung in dieser Auswahl.</div>';
}
/* Anforderung in Worten: [gilt für, verlangt] – aus der IDS oder, in der Nur-Ansicht, aus dem gespeicherten Ergebnis */
function specTexts(sp) {
  return [sp.gilt || sp.applicability.map(f => IDS.facetText(f)), sp.verlangt || sp.requirements.map(f => IDS.facetText(f) + (f.cardinality !== "required" ? " (" + (f.cardinality === "optional" ? "freiwillig" : "verboten") + ")" : ""))];
}
function idsDetail(r, i) {
  const sp = r.spec, counts = new Array(r.reasons.length).fill(0); for (const w of r.failWhy) counts[w]++;
  const order = counts.map((c, k) => [c, k]).sort((a, b) => b[0] - a[0]), acc = V.ro ? null : V.accept[sp.name], [gilt, verlangt] = specTexts(sp);
  return '<div class="det2">' + (SRC.ids.files.length > 1 ? '<p class="mut">Aus: ' + esc(sp.src || "") + '</p>' : '') + (sp.description ? '<p>' + esc(sp.description) + '</p>' : '') +
    (gilt.length ? '<b>Gilt für</b><ul>' + gilt.map(t => '<li>' + esc(t) + '</li>').join("") + '</ul>' : '') +
    (verlangt.length ? '<b>Verlangt</b><ul>' + verlangt.map(t => '<li>' + esc(t) + '</li>').join("") + '</ul>' : '') +
    (r.status === "na" ? '<p>Die Regel betrifft kein Bauteil dieses Modells und wurde darum nicht geprüft.</p>' : '') +
    (acc ? '<p><b>Fehler akzeptiert</b> von ' + esc(acc.von || "?") + (acc.zeit ? ' am ' + fmtDate(acc.zeit) : '') + (acc.grund ? ': ' + esc(acc.grund) : '') + '. Die Anforderung zählt im Projekt nicht als Fehler.</p>' : '') +
    (V.ro && r.saved === "acc" ? '<p><b>Fehler akzeptiert</b> (Stand beim Speichern). Die Anforderung zählte nicht als Fehler.</p>' : '') +
    (r.failEls.length ? '<b>' + r.failEls.length + ' von ' + r.applicable + ' Bauteilen nicht in Ordnung</b><ul>' + order.slice(0, 30).map(([c, k]) => '<li><a href="#" data-why="' + k + '" data-i="' + i + '" title="Diese Objekte im Viewer auswählen">' + c + ' ×</a> ' + whyHtml(r, k) + '</li>').join("") + (order.length > 30 ? '<li>… ' + (order.length - 30) + ' weitere Begründungen (siehe Excel)</li>' : '') + '</ul>' +
      '<div class="btns"><button class="sm" data-act="show" data-i="' + i + '">Im Modell zeigen</button><button class="sm" data-act="select" data-i="' + i + '">Nur auswählen</button>' + (V.ro ? '' : '<button class="sm" data-act="bcf" data-i="' + i + '">BCF-Thema …</button>') +
      (PROC.can.verwalten && !V.ro ? '<button class="sm" data-act="accept" data-i="' + i + '">' + (acc ? "Akzeptieren aufheben" : "Fehler akzeptieren …") + '</button>' : '') + '</div><span class="mut" id="idsAct' + i + '"></span>'
      : (r.status === "pass" ? (r.applicable === 1 ? '<p>Das Bauteil erfüllt die Anforderung.</p>' : '<p>Alle ' + r.applicable + ' Bauteile erfüllen die Anforderung.</p>') : '')) + '</div>';
}
/* Begründung lesbar: welche Objekte (IFC-Klasse · Name) betroffen sind, darunter je Merkmal eine Zeile */
const clsName = c => String(c || "?");
function whyHtml(r, k) {
  const els = r.failEls.filter((x, n) => r.failWhy[n] === k).map(x => MODEL.elements[x]), seen = new Map();
  for (const el of els) { const key = clsName(el.cls) + (el.name ? " «" + el.name + "»" : " (ohne Name)"); seen.set(key, (seen.get(key) || 0) + 1); }
  const objs = [...seen.entries()].sort((a, b) => b[1] - a[1]), parts = String(r.reasons[k]).split(" · "), onlyType = parts.every(p => /Datentyp ist /.test(p));
  return '<span class="mut">' + objs.slice(0, 3).map(([t, n]) => esc(t) + (n > 1 ? " (" + n + ")" : "")).join(", ") + (objs.length > 3 ? " und " + (objs.length - 3) + " weitere Arten" : "") + '</span>' +
    (onlyType ? '<br><span class="pill p-wait">Wert vorhanden – nur der Datentyp weicht ab</span>' : '') +
    (parts.length > 1 ? '<ul style="margin:2px 0 4px;padding-left:16px">' + parts.map(p => '<li>' + esc(p) + '</li>').join("") + '</ul>' : '<br>' + esc(parts[0]));
}
const reasonLines = (r, max) => { const counts = new Array(r.reasons.length).fill(0); for (const w of r.failWhy) counts[w]++; return counts.map((c, k) => [c, k]).sort((x, y) => y[0] - x[0]).slice(0, max).map(([c, k]) => "- " + c + " × " + r.reasons[k]); };
const modellierer = () => (V.row ? PROC.emailOf(PROC.state(V.ctx.cfg, V.row).stages[0].persons[0]) : "");
$("idsFilter").onchange = () => { V.open = -1; idsRender(); };
$("idsMenu").addEventListener("click", e => { if (e.target.closest("div button")) $("idsMenu").open = false; });
document.addEventListener("click", e => { if (!e.target.closest("#idsMenu")) $("idsMenu").open = false; });
/* Fehlerhafte Bauteile rot, übrige geprüfte grau, und auswählen */
async function idsShow(failEls) {
  const bad = new Set(failEls);
  await resetColors(); await paint(V.res.checked.filter(el => !bad.has(el.i)), GREY); await paint(failEls, RED);
  const n = await select(failEls); status(n + " fehlerhafte Bauteile rot markiert und ausgewählt.");
}
$("idsKpi").addEventListener("click", async e => {
  const b = e.target.closest("button[data-kf]"); if (!b || !V.res) return;
  try {
    if (b.dataset.kf === "@els") { await idsShow([...sum().failedSet]); return; }
    $("idsFilter").value = $("idsFilter").value === b.dataset.kf ? "" : b.dataset.kf; V.open = -1; idsRender();
  } catch (err) { fail(err); }
});
$("idsSearch").oninput = () => { V.open = -1; idsRender(); };
$("idsList").addEventListener("click", async e => {
  const a = e.target.closest("a[data-why]"), act = e.target.closest("button[data-act]"), it = e.target.closest("button.it");
  try {
    if (a) { e.preventDefault(); const r = V.res.results[+a.dataset.i], k = +a.dataset.why, els = r.failEls.filter((x, n) => r.failWhy[n] === k); const n = await select(els); status(n + " Bauteile ausgewählt."); return; }
    if (act) {
      const i = +act.dataset.i, r = V.res.results[i], out = $("idsAct" + i);
      if (act.dataset.act === "select") { const n = await select(r.failEls); status(n + " Bauteile ausgewählt."); }
      if (act.dataset.act === "show") await idsShow(r.failEls);
      if (act.dataset.act === "bcf") {
        const text = "IDS-Anforderung «" + r.spec.name + "» ist bei " + r.failEls.length + " von " + r.applicable + " Bauteilen nicht erfüllt.\n\nModell: " + V.model.name + "\nIDS: " + V.idsName + "\n\n" + reasonLines(r, 15).join("\n");
        await select(r.failEls);
        const t = await askBcf({ title: "IDS: " + r.spec.name + " (" + V.model.name + ")", description: text, assignedTo: modellierer() }, r.failEls.slice(0, 1000).map(x => MODEL.elements[x].guid));
        out.textContent = t ? "BCF-Thema erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "." : "Abgebrochen – kein Thema erstellt.";
      }
      if (act.dataset.act === "accept") {
        const name = r.spec.name, next = Object.assign({}, V.accept);
        if (next[name]) delete next[name];
        else { const grund = await askText("Fehler akzeptieren", "Die Anforderung «" + name + "» zählt danach im ganzen Projekt, bei allen Modellen, nicht mehr als Fehler. Das lässt sich jederzeit wieder aufheben.", "Begründung (z. B. «gilt in diesem Projekt nicht»)"); if (grund === null) return; next[name] = { von: PROC.nameOf(TC.user.id), zeit: new Date().toISOString(), grund: grund.trim() }; }
        act.disabled = true; await TC.writeJson("ids-ausnahmen.json", next);
        V.accept = next; V.sum = null; V.failIndex = null; idsRender(); renderJob(); if (!V.ro && !myCheck()) idsDraft("save"); status(next[name] ? "Fehler akzeptiert: " + name : "Akzeptieren aufgehoben: " + name);
      }
      return;
    }
    if (it) { const i = +it.dataset.i; V.open = V.open === i ? -1 : i; idsRender(); const r = V.res.results[i]; if (V.open === i && r.failEls.length) await idsShow(r.failEls); } // Aufklappen zeigt die Fehler gleich im Modell
  } catch (err) { fail(err); if (act) act.disabled = false; }
});
function askText(title, text, label) {
  return new Promise(res => {
    const d = document.createElement("dialog"); d.className = "bcfdlg";
    d.innerHTML = '<h2 style="margin-top:0">' + esc(title) + '</h2><p class="small">' + esc(text) + '</p><label class="f">' + esc(label) + '<input class="txt" id="atV"></label><div class="btns"><button class="pri" id="atOk">Zulassen</button><button id="atNo">Abbrechen</button></div>';
    document.body.appendChild(d);
    const done = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#atOk").onclick = () => done(d.querySelector("#atV").value); d.querySelector("#atNo").onclick = () => done(null);
    d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
    d.showModal(); d.querySelector("#atV").focus();
  });
}
/* Ein gemeinsames BCF-Thema für alle gültigen (nicht zugelassenen) Fehler; die Detailliste liegt als Excel im Projekt */
$("idsBcfAll").onclick = async e => {
  const b = e.currentTarget; b.disabled = true;
  try {
    const s = sum(), w = workbook(), MAXL = 60;
    const lines = s.valid.slice().sort((x, y) => y.failEls.length - x.failEls.length).slice(0, MAXL).map(r => "- " + r.spec.name + ": " + r.failEls.length + " von " + r.applicable + " Bauteilen");
    /* Die Beschreibung darf höchstens 2048 Zeichen haben: so viele Zeilen, wie Platz haben; der Rest steht im Excel */
    const head = "IDS-Prüfung des Modells «" + V.model.name + "»: " + s.fail + " Anforderungen nicht erfüllt, " + s.failedElements + " von " + V.res.elements + " Bauteilen betroffen.\n\nIDS: " + V.idsName + "\nGeprüft am: " + new Date().toLocaleString("de-CH") + "\n\nNoch zu erfüllen:\n",
      foot = "\n\nVollständige Liste je Bauteil (Excel): " + TC.DATA_PATH + "/Berichte/" + w.name + "\nAktueller Stand: Modell im 3D-Viewer öffnen → Panel «Prüfung» → IDS-Prüfung starten.", room = 2000 - head.length - foot.length;
    let n = lines.length, more = s.valid.length > n ? "\n… und " + (s.valid.length - n) + " weitere" : ""; while (n > 1 && (lines.slice(0, n).join("\n") + more).length > room) { n--; more = "\n… und " + (s.valid.length - n) + " weitere"; }
    const text = head + lines.slice(0, n).join("\n") + more + foot;
    const guids = [...s.failedSet].slice(0, 1000).map(x => MODEL.elements[x].guid);
    await select([...s.failedSet]);
    const t = await askBcf({ title: "IDS-Prüfung: " + V.model.name + " – " + s.fail + " Anforderungen nicht erfüllt", description: text, assignedTo: modellierer(), intro: "Ein Thema für alle noch offenen IDS-Fehler. Zugelassene Fehler sind nicht enthalten. Der Excel-Bericht wird beim Erstellen im Projekt abgelegt." }, guids);
    if (!t) status("Abgebrochen – kein Thema erstellt.");
    else {
      let extra = "";
      try { const f = await subFolder("Berichte"); await TC.uploadText(f.id, w.name, w.bytes); extra = " Excel-Bericht abgelegt: " + TC.DATA_PATH + "/Berichte/" + w.name; } catch (err) { extra = " Der Excel-Bericht konnte nicht abgelegt werden: " + err.message; }
      status("BCF-Thema für alle Fehler erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "." + extra);
    }
  } catch (err) { fail(err); }
  b.disabled = false;
};
$("idsColor").onclick = async () => {
  try {
    const R = V.res, s = sum();
    await resetColors();
    await paint(R.checked.filter(el => !s.failedSet.has(el.i)), GREEN); await paint([...s.failedSet], RED);
    status("Eingefärbt: rot = mindestens eine Anforderung nicht erfüllt (" + s.failedElements + "), grün = in Ordnung (" + (R.elements - s.failedElements) + ").");
  } catch (e) { fail(e); }
};
/* Auswahl im Viewer: zeigen, welche Anforderungen das Bauteil nicht erfüllt */
function showSelection(data) {
  const box = $("idsSel"); if (!V.res || !V.read) { box.hidden = true; return; }
  const hit = (data || []).find(s => s.modelId === V.read && (s.objectRuntimeIds || []).length);
  if (!hit || hit.objectRuntimeIds.length !== 1) { box.hidden = true; return; }
  const el = V.byRuntime.get(hit.objectRuntimeIds[0]); if (!el) { box.hidden = true; return; }
  if (!V.failIndex) { V.failIndex = new Map(); V.res.results.forEach((r, si) => { if (eff(r) === "fail") r.failEls.forEach((x, n) => { const l = V.failIndex.get(x); l ? l.push([si, r.failWhy[n]]) : V.failIndex.set(x, [[si, r.failWhy[n]]]); }); }); }
  const f = V.failIndex.get(el.i) || [];
  box.hidden = false;
  box.innerHTML = '<b>' + esc(el.name || "(ohne Name)") + '</b> · ' + esc(el.cls) + '<br>' + (f.length ? PLUR(f.length + ' Anforderung(en)') + ' nicht erfüllt:<ul style="margin:4px 0;padding-left:18px">' + f.slice(0, 12).map(([si, w]) => '<li><b>' + esc(V.res.results[si].spec.name) + '</b>: ' + esc(V.res.results[si].reasons[w]) + '</li>').join("") + (f.length > 12 ? '<li>… ' + (f.length - 12) + ' weitere</li>' : '') + '</ul>' : 'Alle geprüften Anforderungen sind erfüllt.');
}
/* Excel-Bericht */
function workbook() {
  const R = V.res, s = sum(), wb = XLSX.utils.book_new(), st = { pass: "erfüllt", fail: "nicht erfüllt", acc: "Fehler akzeptiert", na: "betrifft Modell nicht" };
  const head = [["IDS-Prüfbericht"], ["Modell", V.model.name], ["IDS-Datei", V.idsName], ["Datum", new Date().toLocaleString("de-CH")], ["Geprüft von", PROC.nameOf(TC.user.id)],
    ["Geprüfte Bauteile" + (R.note || ""), R.elements], ["Bauteile mit Fehlern", s.failedElements], ["Regeln erfüllt", s.pass], ["Regeln nicht erfüllt", s.fail], ["Fehler akzeptiert", s.acc], ["Ohne passendes Bauteil (nichts gefunden)", s.na],
    ["Optionen", ($("oTypes").checked ? "Datentyp genau" : "Datentyp tolerant") + ($("oStruct").checked ? ", ohne Strukturelemente" : "")], [],
    ["Anforderung", "Ergebnis", "Passende Bauteile", "Fehlerhafte Bauteile", "Hinweis", "IDS-Datei"]];
  const ws1 = XLSX.utils.aoa_to_sheet(head.concat(R.results.map(r => [r.spec.name, st[eff(r)], r.applicable, r.failEls.length, eff(r) === "acc" ? "akzeptiert von " + (V.accept[r.spec.name].von || "?") + (V.accept[r.spec.name].grund ? ": " + V.accept[r.spec.name].grund : "") : r.note, r.spec.src || ""])));
  ws1["!cols"] = [{ wch: 60 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(wb, ws1, "Übersicht");
  const rows = [["Anforderung", "GlobalId", "IFC-Klasse", "Name", "Begründung"]], MAX = 200000;
  outer: for (const r of s.valid) for (let n = 0; n < r.failEls.length; n++) { const el = MODEL.elements[r.failEls[n]]; rows.push([r.spec.name, el.guid, el.cls, el.name, r.reasons[r.failWhy[n]]]); if (rows.length > MAX) { rows.push(["… gekürzt nach " + MAX + " Zeilen"]); break outer; } }
  const ws2 = XLSX.utils.aoa_to_sheet(rows); ws2["!cols"] = [{ wch: 50 }, { wch: 24 }, { wch: 22 }, { wch: 30 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, ws2, "Fehler");
  const stamp = CLASHUI.stempel(false); // Ortszeit
  return { bytes: XLSX.write(wb, { bookType: "xlsx", type: "array" }), name: "IDS-Bericht_" + String(V.model.name).replace(/\.ifc$/i, "") + "_" + stamp + ".xlsx" };
}
$("idsXls").onclick = () => {
  try { const w = workbook(), a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([w.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); a.download = w.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); status("Excel-Bericht «" + w.name + "» heruntergeladen. Falls nichts erscheint: «Excel im Projekt ablegen» verwenden."); } catch (e) { fail(e); }
};
/* Unterordner der Ablage (wird je Sitzung nur einmal gesucht) */
function subFolder(name) { return TC.dataSub([name], true); }
$("idsXlsUp").onclick = async e => {
  const b = e.currentTarget; b.disabled = true;
  try { const w = workbook(), f = await subFolder("Berichte"); await TC.uploadText(f.id, w.name, w.bytes); status("Excel-Bericht abgelegt: " + TC.DATA_PATH + "/Berichte/" + w.name); } catch (err) { fail(err); }
  b.disabled = false;
};
/* Bestätigung mit eigenem Fenster (Browser-Dialoge sind in der Extension nicht verlässlich) */
function askOk(title, text, ok) {
  return new Promise(res => {
    const d = document.createElement("dialog"); d.className = "bcfdlg";
    d.innerHTML = '<h2 style="margin-top:0">' + esc(title) + '</h2><p class="small" style="white-space:pre-line">' + esc(text) + '</p><div class="btns"><button class="pri" id="aoOk">' + esc(ok) + '</button><button id="aoNo">Abbrechen</button></div>';
    document.body.appendChild(d);
    const done = v => { d.close(); d.remove(); res(v); };
    d.querySelector("#aoOk").onclick = () => done(true); d.querySelector("#aoNo").onclick = () => done(false);
    d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
    d.showModal();
  });
}
/* Vollständiges Ergebnis als Daten: alle Anforderungen, alle betroffenen Bauteile */
function snapshot() {
  const R = V.res, s = sum(), stTxt = { pass: "bestanden", fail: "nicht bestanden", acc: "zugelassen", na: "nichts gefunden" };
  return { modell: V.model.name, version: V.fassung, ids: V.idsName, zeit: new Date().toISOString(), von: TC.user && TC.user.email, optionen: { nurSichtbare: /sichtbare/.test(R.note || ""), ohneStrukturelemente: $("oStruct").checked, datentypGenau: $("oTypes").checked }, notiz: R.note || "",
    zusammenfassung: { bestanden: s.pass, nichtBestanden: s.fail, zugelassen: s.acc, ohneBauteil: s.na, bauteile: R.elements, bauteileMitFehlern: s.failedElements },
    anforderungen: R.results.map(r => { const t = specTexts(r.spec); return { anforderung: r.spec.name, status: stTxt[eff(r)], passend: r.applicable, fehlerhaft: r.failEls.length, beschreibung: r.spec.description || "", quelle: r.spec.src || "", gilt: t[0], verlangt: t[1], gruende: r.reasons,
      bauteile: r.failEls.map((x, n) => { const el = MODEL.elements[x]; return [el.guid, el.cls, el.name || "", r.failWhy[n]]; }) }; }),
    hinweis: "bauteile: [GlobalId, IFC-Klasse, Name, Index in gruende]" };
}
/* Ergebnis-Daten wieder auf das geladene Modell legen */
function fromSnapshot(d) {
  const byGuid = new Map(MODEL.elements.map(el => [el.guid, el.i])); let lost = 0;
  const results = (d.anforderungen || []).map(a => {
    const failEls = [], failWhy = [];
    for (const b of a.bauteile || []) { const i = byGuid.get(b[0]); if (i === undefined) { lost++; continue; } failEls.push(i); failWhy.push(b[3] || 0); }
    const st = a.status === "bestanden" ? "pass" : a.status === "nichts gefunden" ? "na" : "fail";
    return { spec: { name: a.anforderung, description: a.beschreibung || "", src: a.quelle || "", gilt: a.gilt || [], verlangt: a.verlangt || [], applicability: [], requirements: [] }, status: st, saved: a.status === "zugelassen" ? "acc" : st, applicable: a.passend || 0, failEls, failWhy, reasons: a.gruende || [] };
  });
  return { results, lost };
}
/* Zwischenstand einer noch nicht abgeschlossenen IDS-Prüfung: je Modellversion und Person im Browser dieses Computers */
const DRAFTS = "bs-pf-ids-entwurf-1", idsDraftKey = () => "https://bs-pf.invalid/entwurf/" + [TC.project.id, V.key, V.fassung, TC.user.id].map(encodeURIComponent).join("/");
async function idsDraft(op) {
  try {
    if (!window.caches || !V.key) return null; const st = await caches.open(DRAFTS), key = idsDraftKey();
    if (op === "save") { await st.put(key, new Response(JSON.stringify(snapshot()))); return true; }
    if (op === "drop") { await st.delete(key); V.draft = null; return true; }
    const hit = await st.match(key); return hit ? await hit.json() : null;
  } catch (e) { return null; }
}
async function checkDraft() { V.draft = null; const d = await idsDraft(); V.draft = d; updateButtons(); }
async function restoreDraft() {
  clearErr();
  try {
    const d = V.draft || await idsDraft(); if (!d) return;
    status("Stelle Zwischenstand wieder her…"); await ensureModel();
    const r = fromSnapshot(d), o = d.optionen || {};
    $("oStruct").checked = !!o.ohneStrukturelemente; $("oTypes").checked = !!o.datentypGenau; $("oVisible").checked = !!o.nurSichtbare;
    if (!V.idsName) V.idsName = d.ids || "";
    V.ro = null; V.res = { results: r.results, elements: (d.zusammenfassung || {}).bauteile || MODEL.elements.length, checked: MODEL.elements, note: d.notiz || "", ms: 0, restored: d.zeit }; V.sum = null; V.failIndex = null; V.open = -1;
    V.saved = true; V.draft = null;
    $("idsFilter").value = sum().fail ? "fail" : ""; idsRender(); updateButtons(); renderJob();
    status("Zwischenstand vom " + fmtTime(d.zeit) + " wiederhergestellt" + (r.lost ? " (" + r.lost + " Befunde betreffen Bauteile, die im geladenen Modell fehlen)" : "") + ". Verbindlich wird er mit deiner Meldung.");
  } catch (err) { fail(err); }
}
/* Seite verlassen oder neu laden mit offener Prüfung: der Browser fragt nach */
window.addEventListener("beforeunload", e => { if (V.res && !V.ro && !myCheck()) { e.preventDefault(); e.returnValue = ""; } });
/* Prüfung abschliessen: Ergebnis endgültig zum Modell speichern; danach ist diese Modellversion für dieselbe Person gesperrt */
$("idsDone").onclick = async () => { if (!V.res || V.ro) return; $("idsDone").disabled = true; try { await idsFinalize(true); } catch (err) { fail(err); } updateButtons(); };
/* ask = true: eigener Knopf (mit Rückfrage, wartet auf den Excel-Bericht); ask = false: zusammen mit der Meldung */
async function idsFinalize(ask) {
  {
    const R = V.res, s = sum(); if (!V.key) throw new Error("Das Modell konnte keiner Datei im Projekt zugeordnet werden.");
    const sa = !!(PROC.can && PROC.can.superadmin);
    if (ask && !await askOk("Ergebnis speichern", "Das Ergebnis wird zum Modell gespeichert: " + s.pass + " erfüllt, " + s.fail + " nicht erfüllt" + (s.acc ? ", " + s.acc + " Fehler akzeptiert" : "") + ".\n\n" +
      (sa ? "Als Super Admin kannst du diese Modellversion danach trotzdem erneut prüfen." : "Danach kannst du diese Modellversion nicht noch einmal prüfen. Eine neue Prüfung ist erst mit einer neuen Modellversion möglich.") + "\n\nBCF-Themen zu den Fehlern kannst du auch danach noch erstellen.", "Speichern")) { updateButtons(); return false; }
    /* Vollständiges Ergebnis (alle Anforderungen, alle betroffenen Bauteile) als eigene Datei, dazu der Excel-Bericht */
    const stamp = CLASHUI.stempel(true), base = String(V.model.name).replace(/\.ifc$/i, "").replace(/[^\wäöüÄÖÜ .-]+/g, "_");
    const failed = R.results.filter(r => r.failEls.length), detail = snapshot();
    status("Speichere Ergebnis…");
    /* Ergebnisdatei und Excel-Bericht gleichzeitig hochladen; abgeschlossen ist die Prüfung, sobald Ergebnis und Protokolleintrag stehen – der Excel-Bericht folgt */
    const dName = "IDS-Ergebnis_" + base + "_" + stamp + ".json", ef = await subFolder("Ergebnisse"), n = failed.reduce((k, r) => k + r.failEls.length, 0);
    const pJson = TC.uploadText(ef.id, dName, JSON.stringify(detail));
    let xName = "", pXls = Promise.resolve(false);
    try { const w = workbook(); xName = w.name; pXls = subFolder("Berichte").then(bf => TC.uploadText(bf.id, w.name, w.bytes)).then(() => true, x => { console.warn("Excel-Bericht nicht abgelegt", x); return false; }); } catch (x) { console.warn("Excel-Bericht nicht erstellt", x); }
    const up = await pJson;
    await PROC.saveCheck(V.key, V.fassung, { pass: s.pass, fail: s.fail, na: s.na + s.acc }, { datei: V.model.name, ids: V.idsName, bauteile: R.elements, bauteileMitFehlern: s.failedElements, zugelassen: s.acc, nurSichtbare: detail.optionen.nurSichtbare, ohneStrukturelemente: detail.optionen.ohneStrukturelemente, datentypGenau: detail.optionen.datentypGenau,
      abgeschlossen: true, ergebnisId: (up && (up.fileId || (up.file && up.file.id) || up.id)) || "", ergebnisDatei: TC.DATA_PATH + "/Ergebnisse/" + dName, bericht: xName ? TC.DATA_PATH + "/Berichte/" + xName : "",
      nichtBestanden: s.valid.map(r => ({ anforderung: r.spec.name, passend: r.applicable, fehlerhaft: r.failEls.length })) });
    await revLog(); // ausgeführten Revisionsvergleich im Verlauf festhalten
    const done = "IDS-Ergebnis gespeichert (" + n + " Einzelbefunde)";
    status(done + (xName ? " · Excel-Bericht wird noch hochgeladen – Panel bitte kurz offen lassen…" : "")); idsDraft("drop"); updateButtons(); if (ask) renderJob();
    const tail = pXls.then(xOk => status(done + (xOk ? " · Excel-Bericht in «Berichte»" : " · Excel-Bericht konnte nicht abgelegt werden") + "."));
    if (ask) await tail;
    return true;
  }
}

/* ---------- Gespeichertes Ergebnis ansehen (nur Ansicht) ---------- */
async function idsView(ev) {
  clearErr();
  try {
    status("Lade gespeichertes Ergebnis…"); await ensureModel();
    const c = await PROC.content(ev); let id = c.ergebnisId;
    if (!id && c.ergebnisDatei) { const f = await TC.dataSub(["Ergebnisse"], false), nm = String(c.ergebnisDatei).split("/").pop(), it = f && (await TC.items(f.id)).find(i => i.name === nm); id = it && it.id; }
    if (!id) throw new Error("Zu dieser Prüfung ist kein vollständiges Ergebnis abgelegt (sie wurde mit einer älteren Version der Extension gespeichert).");
    const d = JSON.parse(new TextDecoder().decode(await TC.downloadBytes(id)));
    const { results, lost } = fromSnapshot(d);
    const z = d.zusammenfassung || {};
    V.ro = { von: PROC.nameOf(ev.user), user: ev.user, ts: ev.ts, z, ids: d.ids || c.ids || "", lost, alt: !results.some(r => r.status !== "fail") && (z.bestanden || z.ohneBauteil) > 0 };
    V.res = { results, elements: z.bauteile || MODEL.elements.length, checked: MODEL.elements, note: "", ms: 0 }; V.sum = null; V.failIndex = null; V.open = -1;
    if (V.painted) { await resetColors(); markView(null); V.isolated = null; V.painted = false; $("svLegend").innerHTML = ""; V.svRes = null; }
    const tab = document.querySelector('button[data-tab="ids"]'); if (tab) tab.click();
    $("idsFilter").value = sum().fail ? "fail" : ""; $("idsSearch").value = "";
    idsRender(); updateButtons(); renderJob();
    status("Gespeichertes Ergebnis geladen (nur Ansicht): " + PROC.nameOf(ev.user) + ", " + fmtTime(ev.ts) + ".");
  } catch (err) { fail(err); }
}
async function idsViewClose() { V.ro = null; V.res = null; V.sum = null; V.failIndex = null; $("idsOut").hidden = true; try { await resetColors(); } catch (e) { /* Viewer nicht bereit */ } updateButtons(); renderJob(); status("Ansicht geschlossen."); }
const checkEvent = (ts, user) => PROC.events.find(e => e.type === "ids" && e.ts === +ts && e.user === user);
document.addEventListener("click", e => {
  if (e.target.id === "idsDraftGo") return restoreDraft();
  if (e.target.id === "idsDraftNo") return idsDraft("drop").then(updateButtons);
  const t = e.target.closest("button[data-ids], #idsRoX"); if (!t) return;
  if (t.id === "idsRoX") return idsViewClose();
  const [ts, user] = t.dataset.ids.split("|"), ev = checkEvent(ts, user);
  if (ev) idsView(ev); else fail(new Error("Die gespeicherte Prüfung wurde im Verlauf nicht gefunden."));
});
/* Auftrag aus «Prüfung & Freigabe»: gespeichertes Ergebnis für das geöffnete Modell zeigen (15 Minuten gültig) */
function pendingView() {
  try {
    const q = JSON.parse(localStorage.getItem("bs-pf-idsview") || "null");
    if (!q || Date.now() - q.t > 15 * 60000 || !V.ctx || !V.key || q.project !== TC.project.id) return;
    if (!(V.row ? V.row.keys.concat(V.row.key) : [V.key]).includes(q.key)) return;
    const ev = checkEvent(q.ts, q.user); if (!ev) return;
    localStorage.removeItem("bs-pf-idsview"); idsView(ev);
  } catch (e) { /* kein gemeinsamer Speicher: Ergebnis über «ansehen» im Register Auftrag öffnen */ }
}
window.addEventListener("storage", e => { if (e.key === "bs-pf-idsview" && e.newValue) pendingView(); });

/* ---------- Start ---------- */
$("bList").onclick = () => { if (!TC.openPopout("project", "../project/app.html")) fail(new Error("Das Fenster wurde blockiert (Popup-Blocker). Bitte Pop-ups für diese Seite erlauben.")); };
async function start() {
  try {
    await TC.connect(); await TC.getProject(); TC.user = await TC.api.user.getUser(); await TC.getToken();
    TC.servePopout();
    TC.on((event, data) => {
      if (event === "viewer.onSelectionChanged") showSelection(data);
      if (event === "viewer.onModelStateChanged") loadModels().catch(fail);
    });
    wireSrc("sv", svLoad); wireSrc("ids", idsLoad); renderSrc("sv"); renderSrc("ids");
    await loadModels();
    /* Prüfdateien und Freigabestand gleichzeitig laden: die Prüfdateien hängen nur an den Einstellungen, nicht an der Dateiliste */
    const list = (many, one) => (many && many.length ? many : one ? [one] : []);
    const defs = (async () => { const c = (await TC.readJson("config.json")) || {}; await Promise.all([loadDefaults("sv", list(c.svFileIds, c.svFileId), svLoad), loadDefaults("ids", list(c.idsFileIds, c.idsFileId), idsLoad)]); })().catch(fail);
    ctxReady = (async () => {
      try {
        V.ctx = await PLAN.loadContext(); TC.applyLogo(V.ctx.cfg);
        V.accept = (await TC.readJson("ids-ausnahmen.json")) || {};
      } catch (e) { V.ctx = { files: [], cfg: {}, plan: null, rows: [] }; fail(new Error("Der Freigabestand konnte nicht geladen werden (" + e.message + "). Farbansichten und IDS-Prüfung funktionieren mit Dateien vom Computer trotzdem.")); }
    })();
    await ctxReady;
    /* In den Einstellungen ausgeschaltete Prüfmöglichkeiten: Reiter ausblenden */
    for (const k of Object.keys(PROC.VIEWER)) { const b = document.querySelector('.tabs button[data-tab="' + k + '"]'); if (b) b.hidden = !PROC.viewerOn(V.ctx.cfg, k); }
    tabsLayout();
    await PROC.loadRights(V.ctx.cfg);
    if (!PROC.can.nutzen) { document.querySelector("main").innerHTML = '<h1>Prüfung</h1><div class="warn">Du hast keine Berechtigung für diese Extension. Bitte wende dich an die Projektadministration.</div>'; return; }
    if (PROC.einrichtung && !PROC.einrZugang(V.ctx.cfg)) { document.querySelector("main").innerHTML = PROC.einrSeite("Prüfung"); return; }
    if (PROC.einrichtung) { const b = document.createElement("div"); b.className = "einrbar"; b.id = "einrBar"; b.innerHTML = '<b>In Einrichtung</b> – nur Administratoren sehen die Extension. Prüfen geht; Melden und BCF-Themen sind ab Start möglich.'; const t = document.querySelector("main .phead"); if (t) t.after(b); else document.querySelector("main").prepend(b); }
    matchRow(); await renderJob(); renderSrc("sv"); renderSrc("ids");
    await defs; if (V.res) { V.sum = null; idsRender(); }
    updateButtons(); pendingView(); await checkDraft();
  } catch (e) { status("Keine Verbindung."); fail(e); }
}
/* Reiter «Kollisionen» (viewer/clashui.js): bekommt, was er vom Panel braucht */
DOCSUI.init({ V, status, fail, askBcf, askOk, select, modellierer, ensureModel });
CLASHUI.init({ V, eigen: eigenerEingriff, status, bar, fail, clearErr, askBcf, askOk, resetColors, revLog, renderJob: () => renderJob(), toUuid, subFolder, fmtTime, fmtDate, modellierer, painted: () => { markView(null); V.isolated = null; V.painted = true; $("svLegend").innerHTML = ""; V.svRes = null; } });
start();
}
