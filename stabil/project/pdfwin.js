/* Planfenster für PDF: alle Seiten untereinander zum Scrollen, Versionsvergleich (überlagert: orange entfernt, blau neu;
   nebeneinander mit gemeinsamem Scrollen und Zoom), Bemerkungen auf dem Plan und die Prüfschritte am Rand. */
"use strict";
const $ = id => document.getElementById(id), esc = TC.esc, QS = new URLSearchParams(location.search);
const fmtTime = t => t ? new Date(t).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const fmtDate = d => d ? new Date(d).toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
/* z = Bildpunkte je PDF-Punkt · P[n] = Seitenmasse in PDF-Punkten · base[n] = Vorschau der Seite je Art (alt, neu, diff) · pages[n] = Seite hat Unterschiede */
const W = { file: { id: QS.get("file"), versionId: QS.get("ver") || "", name: QS.get("name") || "PDF" }, ctx: null, row: null, neu: null, alt: null, old: null, versions: null,
  n: 1, first: 1, last: 1, mode: "diff", tint: false, z: 1, auto: true, dpr: 1, P: [], pgA: [], pgB: [], base: {}, share: {}, pages: {}, scanned: false, epoch: 0, sharpDue: false, timer: 0, pumping: false, raf: 0 };
const A = () => $("pcScrA"), B = () => $("pcScrB");
const msg = t => { $("pcMsg").textContent = t; };
function fail(e) { const el = $("err"); el.hidden = false; el.textContent = (e && e.message) || String(e); console.error(e); }
const count = () => Math.max(W.neu ? W.neu.numPages : 0, W.alt ? W.alt.numPages : 0);
const mode = () => (W.alt ? W.mode : "neu");
const oldLabel = () => { const v = W.versions && W.versions.older.find(x => x.versionId === W.old); return v ? PDFCMP.label(v, fmtTime) : ""; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- Anzeige: je Teil ein scrollbarer Bereich mit allen Seiten; bei «Nebeneinander» laufen beide Teile gemeinsam ---------- */
function panes() {
  const m = mode(), alt = "Alt" + (oldLabel() ? " · " + oldLabel() : "");
  if (m === "side") return [{ el: A(), pg: W.pgA, lab: $("pcLabA"), kind: "alt", label: alt }, { el: B(), pg: W.pgB, lab: $("pcLabB"), kind: W.tint ? "diff" : "neu", label: W.tint ? "Neu — orange entfernt, blau neu" : "Neu" }];
  return [{ el: B(), pg: W.pgB, lab: $("pcLabB"), kind: m, label: m === "diff" ? "Überlagerung — orange entfernt, blau neu" : m === "alt" ? alt : "Neu" }];
}
/* Gibt es die Seite in dieser Art? Fehlt sie in einer Version, bleibt die Stelle leer. */
const has = (kind, i) => kind === "diff" ? true : kind === "alt" ? !!W.alt && i <= W.alt.numPages : !!W.neu && i <= W.neu.numPages;
const needKinds = () => { const m = mode(); return m === "diff" || (m === "side" && W.tint) ? ["alt", "neu", "diff"] : m === "side" ? ["alt", "neu"] : [m]; };
const fitZoom = n => { const s = B(), p = W.P[n || W.n]; return p ? Math.max(.01, Math.min((s.clientWidth - 24) / p.w, (s.clientHeight - 44) / p.h)) : 1; };

/* Seitenmasse lesen und die Platzhalter in beiden Teilen anlegen */
async function measure() {
  const P = [null];
  for (let i = 1; i <= count(); i++) { const v = (i <= W.neu.numPages ? await W.neu.getPage(i) : await W.alt.getPage(i)).getViewport({ scale: 1 }); P.push({ w: v.width, h: v.height }); }
  W.P = P;
  for (const [s, key] of [[A(), "pgA"], [B(), "pgB"]]) {
    const box = s.firstElementChild, list = [null]; box.textContent = "";
    for (let i = 1; i < P.length; i++) { const d = document.createElement("div"); d.className = "pc-pg"; d.dataset.n = i; d.innerHTML = '<span class="pc-nr">Seite ' + i + '</span>'; box.appendChild(d); list.push(d); }
    W[key] = list;
  }
}
/* Grösse der Platzhalter gemäss Zoom setzen */
function layout() {
  const side = mode() === "side", a = A(), b = B(); $("pcPaneA").hidden = !side;
  a.style.paddingRight = (b.offsetWidth - b.clientWidth) + "px"; a.style.paddingBottom = (b.offsetHeight - b.clientHeight) + "px"; // links ohne Bildlaufleiste, aber gleich breit
  for (const v of $("pcStage").querySelectorAll("canvas.pc-sharp")) v.remove();
  for (const p of panes()) {
    p.lab.textContent = p.label;
    for (let i = 1; i < W.P.length; i++) { const d = p.pg[i], none = !has(p.kind, i); d.style.width = W.P[i].w * W.z + "px"; d.style.height = W.P[i].h * W.z + "px"; d.classList.toggle("none", none); d.dataset.none = none ? "In dieser Version gibt es keine Seite " + i + "." : ""; }
  }
  if (side) { a.scrollTop = b.scrollTop; a.scrollLeft = b.scrollLeft; }
  $("pcZoom").textContent = W.P.length > 1 ? Math.round(W.z / fitZoom() * 100) + " %" : "–";
  drawMarks();
}
/* Was ist sichtbar? Aktuelle Seite bestimmen, Vorschauen einhängen, weit Entferntes freigeben, Zeichnen anstossen */
function view() {
  W.raf = 0; if (W.P.length < 2) return;
  const s = B(), top = s.scrollTop, bot = top + s.clientHeight; let first = 0, last = 0, cur = W.n, best = 0;
  for (let i = 1; i < W.P.length; i++) {
    const t = W.pgB[i].offsetTop, b = t + W.pgB[i].offsetHeight;
    if (b > top && t < bot) { if (!first) first = i; last = i; }
    const vis = Math.min(b, bot) - Math.max(t, top); if (vis > best + .5) { best = vis; cur = i; } // aktuelle Seite: die mit dem grössten sichtbaren Teil
  }
  W.first = first || cur; W.last = last || cur;
  const ch = cur !== W.shown; W.n = W.shown = cur; if (ch) { msgPage(); pagesInfo(); }
  const ind = $("pcPage"); ind.hidden = false; ind.textContent = "Seite " + W.n + " von " + count();
  for (const k of Object.keys(W.base)) if (+k < W.first - 2 || +k > W.last + 2) drop(+k);
  attach();
  clearTimeout(W.timer); W.timer = setTimeout(() => { W.sharpDue = true; pump(); }, 140);
  pump();
}
const later = () => { if (!W.raf) W.raf = requestAnimationFrame(view); };
function drop(i) {
  const b = W.base[i]; delete W.base[i]; if (!b) return;
  for (const k of ["alt", "neu", "diff"]) if (b[k]) { b[k].remove(); b[k].width = b[k].height = 0; }
  for (const pg of [W.pgA, W.pgB]) if (pg[i]) for (const v of pg[i].querySelectorAll("canvas.pc-sharp")) v.remove();
}
/* Vorschau der Seiten in die Platzhalter hängen (je Teil die passende Art) */
function attach() {
  const ps = panes();
  if (ps.length === 1) for (const v of A().querySelectorAll("canvas")) v.remove();
  for (const p of ps) for (const k of Object.keys(W.base)) {
    const d = p.pg[k], want = (has(p.kind, +k) && W.base[k][p.kind]) || null, cur = d && d.querySelector("canvas.pc-base"); if (!d || cur === want) continue;
    if (cur) cur.remove(); for (const v of d.querySelectorAll("canvas.pc-sharp")) v.remove();
    if (want) { want.className = "pc-base"; d.insertBefore(want, d.children[1] || null); }
  }
}
/* ---------- Zeichnen: eines nach dem andern – zuerst die sichtbaren Seiten (plus je eine davor und danach), dann scharf, dann der Vergleich der übrigen Seiten ---------- */
function nextTask() {
  if (!W.neu || W.P.length < 2) return null;
  const need = needKinds(), near = []; for (let i = Math.max(1, W.first - 1); i <= Math.min(count(), W.last + 1); i++) near.push(i);
  near.sort((x, y) => Math.abs(x - W.n) - Math.abs(y - W.n));
  for (const i of near) { const b = W.base[i]; if (!b || (!b.err && need.some(k => !b[k]))) return () => buildBase(i, need); }
  if (W.sharpDue) return renderSharp;
  if (W.alt && !W.scanned) { for (let i = 1; i <= Math.min(count(), 60); i++) if (W.pages[i] === undefined) return () => scanPage(i); return scanDone; }
  return null;
}
async function pump() {
  if (W.pumping) return; W.pumping = true;
  try { for (let t; (t = nextTask());) await t(); } catch (e) { console.warn(e); setTimeout(pump, 2000); } finally { W.pumping = false; }
}
/* Vorschau einer ganzen Seite; die Überlagerung wird erst gerechnet, wenn die Seite ins Bild kommt */
async function buildBase(i, need) {
  const ep = W.epoch, s = W.P[i], b = W.base[i] || { k: Math.min(2, 2600 / s.w, Math.sqrt(6e6 / (s.w * s.h))) }, w = s.w * b.k, h = s.h * b.k;
  try {
    if ((need.includes("neu") || need.includes("diff")) && !b.neu) b.neu = await PDFCMP.region(W.neu, i, 0, 0, b.k, w, h);
    if (ep !== W.epoch) return;
    if ((need.includes("alt") || need.includes("diff")) && !b.alt) b.alt = await PDFCMP.region(W.alt, i, 0, 0, b.k, w, h);
    if (ep !== W.epoch) return;
    if (need.includes("diff") && !b.diff) { const o = PDFCMP.overlay(b.alt, b.neu); b.diff = o.canvas; b.share = o.share; }
  } catch (e) { b.err = true; console.warn(e); }
  if (ep !== W.epoch) return;
  W.base[i] = b;
  if (b.share !== undefined) { W.share[i] = b.share; if (W.pages[i] === undefined) { W.pages[i] = b.share > 0.00002; pagesInfo(); } }
  attach(); if (i === W.n) msgPage();
}
const sharpKey = () => [W.epoch, W.z, mode(), W.tint].join("|");
/* Scharf nachzeichnen, sobald die Ansicht 140 ms ruht – nur der sichtbare Ausschnitt jeder sichtbaren Seite */
async function renderSharp() {
  W.sharpDue = false; const key = sharpKey(), z = W.z, k = z * W.dpr, R = 160, jobs = [];
  for (const p of panes()) for (let i = W.first; i <= W.last; i++) {
    const b = W.base[i], d = p.pg[i], s = p.el; if (!b || !b[p.kind] || b.k >= k * .98 || !has(p.kind, i)) continue;
    const x0 = Math.max(0, s.scrollLeft - d.offsetLeft - R), y0 = Math.max(0, s.scrollTop - d.offsetTop - R), x1 = Math.min(d.offsetWidth, s.scrollLeft + s.clientWidth - d.offsetLeft + R), y1 = Math.min(d.offsetHeight, s.scrollTop + s.clientHeight - d.offsetTop + R);
    if (x1 > x0 && y1 > y0) jobs.push({ kind: p.kind, i, d, x0, y0, w: x1 - x0, h: y1 - y0 });
  }
  for (const j of jobs) {
    const r = doc => PDFCMP.region(doc, j.i, j.x0 / z, j.y0 / z, k, j.w * W.dpr, j.h * W.dpr);
    const c = j.kind === "diff" ? PDFCMP.overlay(await r(W.alt), await r(W.neu)).canvas : await r(j.kind === "alt" ? W.alt : W.neu);
    if (key !== sharpKey()) return;
    for (const v of j.d.querySelectorAll("canvas.pc-sharp")) v.remove();
    c.className = "pc-sharp"; c.style.cssText = "left:" + j.x0 + "px;top:" + j.y0 + "px;width:" + j.w + "px;height:" + j.h + "px";
    j.d.insertBefore(c, j.d.querySelector("svg"));
  }
}
/* Übrige Seiten im Hintergrund klein vergleichen, damit «n von m Seiten mit Unterschieden» stimmt */
async function scanPage(i) {
  const ep = W.epoch, s = W.P[i], k = Math.min(1.5, 1100 / s.w), w = s.w * k, h = s.h * k; let diff = false;
  try { diff = PDFCMP.overlay(await PDFCMP.region(W.alt, i, 0, 0, k, w, h), await PDFCMP.region(W.neu, i, 0, 0, k, w, h)).share > 0.00002; } catch (e) { console.warn(e); }
  if (ep !== W.epoch) return;
  if (W.pages[i] === undefined) W.pages[i] = diff;
  pagesInfo(); if (i === W.n) msgPage();
}
/* Alle Seiten sind verglichen: Vergleich im Protokoll festhalten (einmal je Person, Fassung und Vergleichsversion) */
async function scanDone() {
  W.scanned = true; pagesInfo(); const key = W.old, n = count();
  (async () => {
    await ctxReady; const row = W.row; if (!row || !massgebend() || key !== W.old) return;
    const mine = PROC.cmpsOf(row.keys, row.fassungen).filter(c => c.user === TC.user.id);
    for (const c of mine) { const x = await PROC.content(c.event); if (x.versionId === key) return; }
    await PROC.saveCmp(row, { text: oldLabel(), versionId: key, seiten: n, mitUnterschied: diffPages().length });
    await PROC.load(); await renderProc(); tellOpener();
  })().catch(e => console.warn(e));
}
const diffPages = () => Object.keys(W.pages).filter(k => W.pages[k]).map(Number).sort((x, y) => x - y);
function msgPage() {
  if (!W.neu) return;
  if (!W.alt) return msg("Es gibt keine ältere Version – angezeigt wird die aktuelle.");
  const sh = W.share[W.n], d = W.pages[W.n], t = "Seite " + W.n + ": ";
  msg(d === undefined ? t + "wird verglichen…" : d ? t + "hat Unterschiede" + (sh !== undefined ? " (" + (sh * 100 < 0.1 ? "< 0,1" : (sh * 100).toFixed(1).replace(".", ",")) + " % der Fläche)." : ".") : t + "keine Unterschiede.");
}
function pagesInfo() {
  const l = diffPages(), nb = $("pcDiffNext"), m = Math.min(count(), 60), done = Object.keys(W.pages).length;
  $("pcPages").innerHTML = !W.alt ? "" : l.length ? '<span class="pill p-wait">Änderungen auf Seite ' + l.map(n => '<button class="lk" data-go="' + n + '">' + n + '</button>').join(", ") + (W.scanned ? "" : " …") + '</span>' : W.scanned ? '<span class="pill p-ok">Keine Seite hat Unterschiede</span>' : '<span class="mut">Vergleiche Seiten… ' + done + ' von ' + m + '</span>';
  nb.hidden = !l.length; nb.disabled = l.length === 1 && l[0] === W.n;
  if (!$("pcPageList").hidden) pageList();
}
/* Seitenliste unten rechts: direkt zu einer Seite springen; Seiten mit Unterschieden sind markiert */
function pageList() {
  $("pcPageList").innerHTML = '<b>Zu Seite springen</b>' + W.P.slice(1).map((p, k) => { const i = k + 1, d = W.pages[i];
    return '<button data-go="' + i + '"' + (i === W.n ? ' class="on" aria-current="true"' : '') + '><span>Seite ' + i + '</span>' + (d ? '<span class="pill p-wait">mit Unterschieden</span>' : W.alt && d === undefined ? '<span class="mut">…</span>' : '') + '</button>'; }).join("");
}
function togglePageList(on) { const l = $("pcPageList"); l.hidden = !on; $("pcPage").setAttribute("aria-expanded", on ? "true" : "false"); if (on) { pageList(); const c = l.querySelector(".on"); if (c) c.scrollIntoView({ block: "nearest" }); } }
/* Zu einer Seite springen. Bei ungleich grossen Seiten (z. B. A4 und A0) sind alle Seiten zur breitesten hin eingemittet; eine schmale Seite
   liegt dann neben dem Bild. Darum auch waagrecht hinrollen: immer bei «Ganze Seite» (mitte), sonst nur, wenn von der Seite weniger als die
   Hälfte zu sehen wäre – wer hineingezoomt von Seite zu Seite springt, behält seinen Ausschnitt. */
function goPage(n, mitte) {
  n = clamp(n, 1, count()); const s = B(), d = W.pgB[n]; if (!d) return;
  s.scrollTop = d.offsetTop - Math.max(22, (s.clientHeight - d.offsetHeight) / 2);
  const sicht = Math.min(d.offsetLeft + d.offsetWidth, s.scrollLeft + s.clientWidth) - Math.max(d.offsetLeft, s.scrollLeft);
  if (mitte || sicht < Math.min(d.offsetWidth, s.clientWidth) / 2) s.scrollLeft = Math.max(0, d.offsetLeft - Math.max(12, (s.clientWidth - d.offsetWidth) / 2));
  sync(s); view(); W.jump = n; W.jumpTop = s.scrollTop;
}

/* ---------- Zoom, Verschieben, gemeinsames Scrollen ---------- */
/* Zoom setzen; der Punkt (cx, cy) im sichtbaren Bereich bleibt an seiner Stelle (ohne Angabe: die Mitte) */
function setZoom(z, cx, cy) {
  if (W.P.length < 2) return;
  const s = B(); if (cx === undefined) { cx = s.clientWidth / 2; cy = s.clientHeight / 2; }
  const x = s.scrollLeft + cx, y = s.scrollTop + cy; let i = 1; for (let j = 1; j < W.P.length; j++) if (y >= W.pgB[j].offsetTop - 13) i = j;
  const d = W.pgB[i], fx = (x - d.offsetLeft) / d.offsetWidth, fy = (y - d.offsetTop) / d.offsetHeight;
  W.z = clamp(z, fitZoom() * .3, 40); layout();
  s.scrollLeft = d.offsetLeft + fx * d.offsetWidth - cx; s.scrollTop = d.offsetTop + fy * d.offsetHeight - cy;
  sync(s); view();
}
function zoomBy(f, cx, cy) { W.auto = false; setZoom(W.z * f, cx, cy); }
/* Ganze Seite zeigen */
function fit(n) { if (W.P.length < 2) return; W.auto = true; if (n) W.n = n; W.z = fitZoom(); layout(); goPage(W.n, true); }
function sync(from) {
  if (mode() !== "side") return; const to = from === A() ? B() : A();
  if (Math.abs(to.scrollTop - from.scrollTop) > 1) to.scrollTop = from.scrollTop;
  if (Math.abs(to.scrollLeft - from.scrollLeft) > 1) to.scrollLeft = from.scrollLeft;
}
function resize() { W.dpr = Math.min(2, window.devicePixelRatio || 1); if (W.P.length < 2) return; if (W.auto) setZoom(fitZoom()); else { layout(); view(); } }
async function loadOld() {
  W.old = $("pcOld").value || null; W.alt = null;
  if (W.old) { msg("Ältere Version wird geladen…"); try { W.alt = await PDFCMP.doc(W.file.id, W.old); } catch (e) { msg("Die ältere Version konnte nicht geladen werden: " + e.message); } }
  W.epoch++; for (const k of Object.keys(W.base)) drop(+k); W.pages = {}; W.share = {}; W.scanned = false;
  $("pcMode").hidden = !W.alt; setMode(W.mode);
  await measure(); W.n = clamp(W.n, 1, count() || 1);
  if (W.alt) msg("Seite wird gezeichnet…"); else msgPage();
  pagesInfo(); toolsUi(); renderList(); fit();
}
function setMode(m) { W.mode = m; for (const x of $("pcMode").children) x.classList.toggle("on", x.dataset.m === m); $("pcTintL").hidden = mode() !== "side"; }
function changeMode(m) { const side = mode() === "side"; setMode(m); toolsUi(); if (side !== (mode() === "side")) fit(); else { layout(); view(); } }
/* Bild des sichtbaren Ausschnitts (für das BCF-Thema); mit = Bemerkungen einzeichnen, so wie sie auf dem Plan zu sehen sind */
function snapshot(mit) {
  const st = $("pcStage").getBoundingClientRect(), k = Math.min(W.dpr, 1600 / st.width), c = document.createElement("canvas"); c.width = Math.round(st.width * k); c.height = Math.round(st.height * k);
  const g = c.getContext("2d"); g.scale(k, k); g.fillStyle = "#dfe0e4"; g.fillRect(0, 0, st.width, st.height);
  for (const p of panes()) {
    const r = p.el.getBoundingClientRect(), px = r.left - st.left, py = r.top - st.top;
    g.save(); g.beginPath(); g.rect(px, py, p.el.clientWidth, p.el.clientHeight); g.clip();
    for (let i = W.first; i <= W.last; i++) {
      const d = p.pg[i]; if (!d || d.classList.contains("none")) continue; const q = d.getBoundingClientRect();
      g.fillStyle = "#fff"; g.fillRect(q.left - st.left, q.top - st.top, q.width, q.height);
      for (const cv of d.querySelectorAll("canvas")) { const cr = cv.getBoundingClientRect(); if (cv.width && cv.height) g.drawImage(cv, cr.left - st.left, cr.top - st.top, cr.width, cr.height); }
      if (mit && p.el === B() && p.kind !== "alt" && M.data) {
        const col = PLANMARK.farben(M.data); g.save(); g.translate(q.left - st.left, q.top - st.top);
        if (M.alte) for (const o of alteOffen()) if (o.m.seite === i && !o.fehlt) markCv(g, o.m, q.width, q.height, PLANMARK.farben(o.e.data)[o.m.user] || PLANMARK.FARBEN[0], 1, true);
        for (const m of marks()) if (m.seite === i) markCv(g, m, q.width, q.height, col[m.user] || PLANMARK.FARBEN[0], 1);
        g.restore();
      }
    }
    g.font = "600 11px sans-serif"; const tw = g.measureText(p.label).width;
    g.fillStyle = "rgba(28,28,30,.72)"; g.fillRect(px + 8, py + 8, tw + 14, 20); g.fillStyle = "#fff"; g.textBaseline = "middle"; g.fillText(p.label, px + 15, py + 18);
    g.restore();
  }
  return c.toDataURL("image/jpeg", .85);
}

/* ---------- Bemerkungen auf dem Plan: liegen getrennt vom Plan (PLANMARK), gezeichnet als SVG-Ebene über jeder Seite ---------- */
const M = { alt: [], alte: true, entw: {}, vorschlag: "", retry: null, data: null, on: true, tool: "sel", sel: null, pulse: null, pt: 0, fOpen: false, fMine: false, can: false, rw: false, first: [], draft: null, why: "Lade Bemerkungen…", note: "", err: "" };
const TYP = { punkt: "Bemerkung", wolke: "Wolke", pfeil: "Pfeil", text: "Text", mass: "Mass" };
const me = () => TC.user && TC.user.id;
const marks = () => PLANMARK.liste(M.data);
const markById = id => marks().find(m => m.id === id);
/* Rechte: ändern und löschen nur die eigene Bemerkung; «erledigt» setzt, wer sie geschrieben hat oder in der ersten Stufe prüft */
const mayEdit = m => M.rw && m.user === me();
const mayDone = m => M.rw && m.typ !== "mass" && (m.user === me() || M.first.includes(me()));
/* Antworten darf, wer die Extension benutzen darf – auch wer nicht prüft (z. B. die Zeichnerin). Fehlt das Schreibrecht im Datenordner, meldet das Speichern den Fehler. */
const mayReply = () => M.rw && PROC.can.nutzen !== false;
/* ---------- Bemerkungen früherer Versionen: M.alt = [{ row, data }] je frühere Fassung; Schlüssel einer solchen Bemerkung: «alt|Fassung|ID» ---------- */
const altKey = (e, m) => "alt|" + e.row.fassung + "|" + m.id;
function altBy(key) {
  if (typeof key !== "string" || key.slice(0, 4) !== "alt|") return null;
  for (const e of M.alt) { const p = "alt|" + e.row.fassung + "|"; if (key.slice(0, p.length) === p) { const m = PLANMARK.liste(e.data).find(x => x.id === key.slice(p.length)); if (m) return { e, m }; } }
  return null;
}
/* Versionsnummer einer früheren Fassung: aus der Bemerkungsdatei, sonst aus der Versionsliste von Trimble Connect (Prüfsumme oder Versionskennung); null = unbekannt */
function verNr(e) {
  if (e.data && e.data.revision) return e.data.revision;
  const c = PLANMARK.sauber, f = c(e.row.fassung), v = W.versions && W.versions.older.find(v => (v.hash && c(v.hash) === f) || c(v.versionId) === f || (e.data && e.data.tcVersionId && v.versionId === e.data.tcVersionId));
  return v && v.revision ? v.revision : null;
}
const verText = e => verNr(e) ? "Version " + verNr(e) : "früherer Version";
const curRev = () => (W.row && W.row.file && typeof W.row.file.revision === "number" && W.row.file.revision) || (W.versions && W.versions.cur && W.versions.cur.revision) || null;
const seiteFehlt = m => !!W.neu && m.seite > W.neu.numPages;
/* Offene Bemerkungen früherer Versionen, die in dieser Version noch nicht abgehakt sind (ohne solche, die schon übernommen wurden) */
function alteOffen() {
  if (!M.data) return [];
  const da = new Set(M.data.marks.filter(m => m.aus).map(m => m.aus.fassung + "|" + m.aus.id)), out = [];
  for (const e of M.alt) for (const m of PLANMARK.liste(e.data)) if (PLANMARK.istAltOffen(m) && !da.has(e.row.fassung + "|" + m.id)) out.push({ e, m, key: altKey(e, m), fehlt: seiteFehlt(m) });
  return out.sort((a, b) => (verNr(a.e) || 0) - (verNr(b.e) || 0) || a.m.nr - b.m.nr);
}
/* Bemerkungen gehören zur aktuellen Version: Sie liegen auf dem rechten bzw. einzigen Teil, ausser dort ist nur die alte Version zu sehen */
const markPane = () => { const p = panes().find(q => q.el === B()); return p && p.kind !== "alt" ? p : null; };
const whoOf = m => PROC.members.some(x => x.id === m.user) ? PROC.shortName(m.user) : (m.name || "Unbekannt");
/* Wer eine übernommene Bemerkung ursprünglich verfasst hat: steht bei der Übernahme dabei (aus.user / aus.name); bei älteren Einträgen aus der früheren Version nachgeschlagen */
function verfasser(m) {
  const a = m.aus || {}; if (a.user || a.name) return a.user === me() ? "dir" : whoOf({ user: a.user, name: a.name });
  for (const e of M.alt || []) if (e.row && e.row.fassung === a.fassung) { const q = ((e.data && e.data.marks) || []).find(x => x.id === a.id); if (q) return q.user === me() ? "dir" : whoOf(q); }
  return "unbekannt";
}
/* «von <Verfasser>, übernommen durch <Person>»; hat dieselbe Person verfasst und übernommen, steht nur sie */
const werText = m => (m.aus && m.aus.user && m.aus.user === m.user ? (m.user === me() ? "Du" : whoOf(m)) : "von " + verfasser(m) + ", übernommen durch " + (m.user === me() ? "dich" : whoOf(m)));
function massText(m) { const p = W.P[m.seite], l = p ? PLANMARK.laenge(m, p.w, p.h, M.data) : null; return l === null ? "Massstab fehlt" : l.toFixed(2).replace(".", ",") + " m"; }
const toolWhy = () => M.why || (!M.on ? "Die Bemerkungen sind ausgeblendet." : !markPane() ? "Bemerkungen gehören zur aktuellen Version. In der Ansicht «Nur alt» sind sie ausgeblendet." : !M.can ? "Bemerkungen anbringen können die Prüfenden dieses Dokuments und wer verwalten darf. Du kannst sie lesen." : "");

/* Eine Bemerkung als SVG; w, h = Seitengrösse in Bildpunkten. Punkte und Strichstärken bleiben beim Zoomen gleich gross. */
function markSvg(m, w, h, col, o) {
  const draft = !!(o && o.draft), alt = o && o.alt, key = alt ? alt.key : m.id;
  const f = v => v.toFixed(1), X = m.x * w, Y = m.y * h, X2 = (m.x2 === undefined ? m.x : m.x2) * w, Y2 = (m.y2 === undefined ? m.y : m.y2) * h;
  const c = draft ? "#1C1C1E" : m.stand === "erledigt" ? PLANMARK.OK : col, ln = (a, b, d, e, cls) => '<line x1="' + f(a) + '" y1="' + f(b) + '" x2="' + f(d) + '" y2="' + f(e) + '" class="' + cls + '"' + (cls === "hit" ? "" : ' stroke="' + c + '"') + '/>';
  let s = "", px = X, py = Y;
  if (m.typ === "wolke") {
    const x = Math.min(X, X2), y = Math.min(Y, Y2), rw = Math.abs(X2 - X), rh = Math.abs(Y2 - Y), r = '<rect x="' + f(x) + '" y="' + f(y) + '" width="' + f(rw) + '" height="' + f(rh) + '" rx="' + f(Math.min(14, rw / 4, rh / 4)) + '"';
    s = r + ' class="hit"/>' + r + ' class="wo" stroke="' + c + '"/>'; px = x + rw; py = y;
  } else if (m.typ === "pfeil") {
    const a = Math.atan2(Y2 - Y, X2 - X), L = 13, B2 = 5.5, bx = X2 - L * Math.cos(a), by = Y2 - L * Math.sin(a);
    s = ln(X, Y, X2, Y2, "hit") + ln(X, Y, bx, by, "li") + '<polygon points="' + [X2, Y2, bx + B2 * Math.sin(a), by - B2 * Math.cos(a), bx - B2 * Math.sin(a), by + B2 * Math.cos(a)].map(f).join(" ") + '" fill="' + c + '"/>';
  } else if (m.typ === "mass") {
    const a = Math.atan2(Y2 - Y, X2 - X), tx = 6 * Math.sin(a), ty = -6 * Math.cos(a);
    s = ln(X, Y, X2, Y2, "hit") + ln(X, Y, X2, Y2, "ma") + ln(X - tx, Y - ty, X + tx, Y + ty, "ma") + ln(X2 - tx, Y2 - ty, X2 + tx, Y2 + ty, "ma") +
      '<text class="ml" x="' + f((X + X2) / 2) + '" y="' + f((Y + Y2) / 2 - 7) + '" text-anchor="middle" fill="' + c + '">' + esc(massText(m)) + '</text>';
  } else if (m.typ === "text") {
    const fs = Math.max(5, (m.g || 0.02) * w);
    s = '<text class="tx" x="' + f(X) + '" y="' + f(Y) + '" font-size="' + f(fs) + '" fill="' + c + '">' + String(m.text || "").split("\n").map((t, i) => '<tspan x="' + f(X) + '" dy="' + (i ? "1.25em" : ".9em") + '">' + esc(t) + '</tspan>').join("") + '</text>'; px = X - 14;
  }
  if (!draft && m.typ !== "mass") s += '<circle class="pin" cx="' + f(px) + '" cy="' + f(py) + '" r="11" fill="' + c + '"/><text class="pn" x="' + f(px) + '" y="' + f(py) + '" dy=".35em" text-anchor="middle">' + m.nr + '</text>';
  else if (draft && (m.typ === "punkt" || m.typ === "text")) s += '<circle class="pin" cx="' + f(X) + '" cy="' + f(Y) + '" r="11" fill="' + c + '" opacity=".6"/>';
  if (draft) return '<g class="mk draft">' + s + '</g>';
  return '<g class="mk mk-' + m.typ + (alt ? " alt" : "") + (key === M.sel ? " sel" : "") + (key === M.pulse ? " pulse" : "") + '" data-id="' + esc(key) + '"><title>' + esc(m.nr + " · " + (!alt && m.aus ? werText(m) : whoOf(m)) + (alt ? " · aus " + verText(alt.e) : "") + (m.typ === "mass" ? ": " + massText(m) : m.text ? ": " + m.text : "")) + '</title>' + s + '</g>';
}
/* Filter der Liste («nur offene», «nur meine»): gilt für die Liste und für den Plan. Masse sind nie «offen» und verschwinden bei «nur offene». */
const passtFilter = m => (!M.fOpen || PLANMARK.istOffen(m)) && (!M.fMine || m.user === me());
function drawMarks() {
  for (const v of $("pcStage").querySelectorAll("svg.pc-svg")) v.remove();
  if (!markPane() || !M.on || !M.data) return;
  const by = {}, col = PLANMARK.farben(M.data), opt = new Map();
  /* zuunterst und blass: offene Bemerkungen früherer Versionen an derselben Stelle */
  if (M.alte) for (const o of alteOffen()) if (!o.fehlt && (!M.fMine || o.m.user === me() || o.key === M.sel)) { (by[o.m.seite] = by[o.m.seite] || []).push(o.m); opt.set(o.m, { alt: o, col: PLANMARK.farben(o.e.data)[o.m.user] }); }
  for (const m of marks()) if (passtFilter(m) || m.id === M.sel) (by[m.seite] = by[m.seite] || []).push(m); // Filter «nur offene» / «nur meine» gilt auch auf dem Plan
  if (M.draft) { (by[M.draft.seite] = by[M.draft.seite] || []).push(M.draft); opt.set(M.draft, { draft: true }); }
  for (const n of Object.keys(by)) {
    const d = W.pgB[n], p = W.P[n]; if (!d || !p || d.classList.contains("none")) continue; const w = p.w * W.z, h = p.h * W.z;
    d.insertAdjacentHTML("beforeend", '<svg class="pc-svg" xmlns="http://www.w3.org/2000/svg">' + by[n].map(m => { const o = opt.get(m); return markSvg(m, w, h, (o && o.alt ? o.col : col[m.user]) || PLANMARK.FARBEN[0], o); }).join("") + '</svg>');
  }
}
function toolsUi() {
  const ok = M.can && M.on && !!markPane(); if (!ok && M.tool !== "sel") M.tool = "sel";
  for (const b of $("pcTools").querySelectorAll("[data-tool]")) { b.classList.toggle("on", b.dataset.tool === M.tool); b.setAttribute("aria-pressed", b.dataset.tool === M.tool); b.disabled = b.dataset.tool !== "sel" && !ok; }
  const sc = $("pcScale"), n = M.data && M.data.massstab && M.data.massstab.n; sc.textContent = n ? "1:" + String(n).replace(".", ",") : "1:?"; sc.disabled = !ok;
  $("pcTools").classList.toggle("off", !ok); $("pcTools").dataset.why = ok ? "" : toolWhy();
  $("pcStage").classList.toggle("t-draw", M.tool !== "sel");
  const mb = $("pcMarks"); mb.classList.toggle("on", M.on); mb.setAttribute("aria-pressed", M.on ? "true" : "false"); mb.textContent = "Bemerkungen " + (M.on ? "ein" : "aus");
}
/* Kleines Rückfrage-Fenster; Ergebnis null = abgebrochen. Mit Eingabefeld (#akIn) liefert o.value(text) das Ergebnis, null = Eingabe fehlt. */
function ask(o) {
  return new Promise(res => {
    const d = document.createElement("dialog"); d.className = "bcfdlg";
    d.innerHTML = '<h2 style="margin-top:0">' + esc(o.title) + '</h2>' + (o.body || "") + '<p class="small" id="akMsg" style="color:var(--bad)" hidden></p><div class="btns"><button class="pri" id="akOk">' + esc(o.ok) + '</button><button id="akNo">Abbrechen</button></div>';
    document.body.appendChild(d);
    const done = v => { d.close(); d.remove(); res(v); }, inp = d.querySelector("#akIn");
    const go = () => { const v = o.value ? o.value(inp ? inp.value : "") : true; if (v === null || v === undefined) { PFLICHT(d.querySelector("#akMsg"), o.need || "Bitte ausfüllen.", inp); return; } done(v); };
    d.querySelector("#akOk").onclick = go; d.querySelector("#akNo").onclick = () => done(null);
    if (inp) inp.addEventListener("keydown", e => { if (e.key === "Enter" && (inp.tagName === "INPUT" || e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
    d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
    d.showModal(); (inp || d.querySelector(o.safe ? "#akNo" : "#akOk")).focus(); if (inp && inp.tagName === "INPUT") inp.select();
  });
}
function askText(typ, text, neu) {
  const req = typ === "punkt" || typ === "text";
  return ask({ title: (neu ? "Neu: " : "Ändern: ") + TYP[typ], ok: "Speichern", need: "Bitte einen Text eingeben.", value: v => { v = v.trim(); return v || !req ? v : null; },
    body: '<textarea id="akIn" rows="4" placeholder="' + (typ === "text" ? "Text, der auf dem Plan steht" : req ? "Was ist zu ändern oder zu klären?" : "Text zur Stelle (freiwillig)") + '">' + esc(text || "") + '</textarea><p class="small mut">Strg + Enter speichert. Die Bemerkung liegt neben dem Plan, nicht in der PDF-Datei.</p>' });
}
/* strecke: Die Frage kommt nach dem ersten Messen – die gezogene Strecke bleibt und wird danach umgerechnet (Testbericht Runde 2, U61) */
async function askScale(strecke) {
  if (!M.can) return false; const cur = M.data.massstab && M.data.massstab.n;
  const n = await ask({ title: "Massstab des Plans", ok: "Speichern", need: "Bitte den Massstab in der Form «1:50» eingeben.", value: v => PLANMARK.massstabZahl(v),
    body: (strecke ? '<p><b>Deine Strecke bleibt erhalten.</b> Damit ihre Länge in Metern erscheint, braucht es den Massstab des Plans.</p>' : '') + '<p>Der Massstab gilt für das Messen auf diesem Plan und wird mit den Bemerkungen gespeichert. Die Längen erscheinen in Metern.</p><label class="f">Massstab <input type="text" id="akIn" value="1:' + esc(String(cur || 50).replace(".", ",")) + '" inputmode="numeric" style="width:120px"></label>' });
  if (!n) return false;
  M.data.massstab = { n, user: me(), mod: Date.now() }; if (!strecke) changed(); return true;
}
async function setTool(t) {
  if (t !== "sel" && !(M.can && M.on && markPane())) return;
  M.tool = t; toolsUi(); // Messen ohne Massstab: Gefragt wird nach der ersten Strecke (addMark), nicht schon hier
}
/* Nach jeder Änderung: neu zeichnen und nach etwa einer Sekunde speichern (vorher wird der gespeicherte Stand gelesen und zusammengeführt) */
function changed() {
  const row = W.row; M.note = "Speichere…"; M.err = ""; drawMarks(); renderList(); toolsUi();
  if (row.file && row.file.versionId) { M.data.tcVersionId = row.file.versionId; if (curRev()) M.data.revision = curRev(); } // für den Vermerk «aus Version n» in späteren Versionen
  PLANMARK.speichernBald(row, () => M.data, (e, d) => {
    if (e) { console.warn(e); M.err = "Nicht gespeichert: " + e.message; M.note = ""; M.retry = changed; }
    else { M.data = PLANMARK.merge(M.data, d); if (!offenesSpeichern()) M.note = savedNote(); drawMarks(); }
    renderList(); toolsUi();
  });
}
const savedNote = () => "Gespeichert um " + new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" }) + ".";
const offenesSpeichern = () => !!W.row && (PLANMARK.ungespeichert(W.row) || M.alt.some(e => PLANMARK.ungespeichert(e.row)));
/* Änderung an einer Bemerkung einer früheren Version: gespeichert wird in der Datei jener Fassung */
function changedAlt(e) {
  M.note = "Speichere…"; M.err = ""; drawMarks(); renderList();
  PLANMARK.speichernBald(e.row, () => e.data, (err, d) => {
    if (err) { console.warn(err); M.err = "Nicht gespeichert: " + err.message; M.note = ""; M.retry = () => changedAlt(e); }
    else { e.data = PLANMARK.merge(e.data, d); if (!offenesSpeichern()) M.note = savedNote(); drawMarks(); }
    renderList();
  }, 300);
}
/* Frühere Bemerkung abhaken: «fix» = in dieser Version behoben, «take» = als neue Bemerkung in diese Version übernehmen */
function altAction(a, key) {
  const x = altBy(key); if (!x || !M.can || !PLANMARK.istAltOffen(x.m)) return;
  const m = x.m, now = Date.now(), ver = curRev();
  if (a === "fix") { m.stand = "erledigt"; m.erledigtVon = me(); m.erledigtAm = now; m.behobenIn = { fassung: W.row.fassung, version: ver }; M.sel = null; }
  else if (a === "take" && !seiteFehlt(m)) {
    const n = { id: PLANMARK.neueId(me()), nr: Math.max(0, ...M.data.marks.map(q => q.nr || 0)) + 1, typ: m.typ, seite: m.seite, x: m.x, y: m.y };
    for (const k of ["x2", "y2", "g"]) if (m[k] !== undefined) n[k] = m[k];
    Object.assign(n, { text: m.text || "", user: me(), name: PROC.nameOf(me()), ts: now, mod: now, stand: "offen", aus: { fassung: x.e.row.fassung, id: m.id, nr: m.nr, version: verNr(x.e), user: m.user, name: whoOf(m) } });
    if (PLANMARK.antworten(m).length) n.antworten = PLANMARK.antworten(m).map(q => Object.assign({}, q));
    M.data.marks.push(n); m.uebernommen = { fassung: W.row.fassung, id: n.id, von: me(), am: now, version: ver }; M.sel = n.id;
  } else return;
  m.mod = now; changedAlt(x.e); if (a === "take") { changed(); revealRow(); }
}
/* Antworten: gelten für Bemerkungen dieser und früherer Versionen; gespeichert wird in der Datei der jeweiligen Fassung */
function markCtx(key) { const x = altBy(key); if (x) return { m: x.m, save: () => changedAlt(x.e) }; const m = markById(key); return m ? { m, save: changed } : null; }
function replyAdd(key, text) {
  const c = markCtx(key); text = String(text || "").trim(); if (!c || !mayReply() || !text) return;
  const now = Date.now(); (c.m.antworten = c.m.antworten || []).push({ id: PLANMARK.neueId(me()), user: me(), name: PROC.nameOf(me()), ts: now, mod: now, text: text.slice(0, 1000) });
  delete M.entw[key]; c.save();
}
function replyDel(key, rid) {
  const c = markCtx(key), l = c && c.m.antworten, i = l ? l.findIndex(a => a.id === rid) : -1; if (i < 0 || !M.rw || l[i].user !== me() || l[i].geloescht) return;
  l[i] = { id: rid, user: l[i].user, ts: l[i].ts, mod: Date.now(), geloescht: true }; c.save();
}
async function addMark(d) {
  let text = "";
  if (d.typ !== "mass") { M.draft = d; drawMarks(); text = await askText(d.typ, "", true); M.draft = null; if (text === null || !M.rw) return drawMarks(); }
  /* erstes Messen ohne Massstab: Strecke stehen lassen, nach dem Massstab fragen, dann umrechnen. Bei «Abbrechen» bleibt die Strecke («Massstab fehlt», Knopf «1:?»). */
  else if (!(M.data.massstab && M.data.massstab.n)) { M.draft = d; drawMarks(); await askScale(true); M.draft = null; if (!M.rw) return drawMarks(); }
  const now = Date.now(), m = Object.assign({ id: PLANMARK.neueId(me()), nr: Math.max(0, ...M.data.marks.map(x => x.nr || 0)) + 1 }, d, { text, user: me(), name: PROC.nameOf(me()), ts: now, mod: now });
  if (d.typ !== "mass") m.stand = "offen";
  if (d.typ === "text") m.g = 14 / (W.P[d.seite].w * W.z);
  M.data.marks.push(m); M.sel = m.id; changed(); showTab("pm"); revealRow();
}
async function markAction(a, id) {
  const m = markById(id), now = Date.now(); if (!m) return;
  if (a === "done" && mayDone(m)) { m.stand = "erledigt"; m.erledigtVon = me(); m.erledigtAm = now; }
  else if (a === "open" && mayDone(m)) { m.stand = "offen"; delete m.erledigtVon; delete m.erledigtAm; }
  else if (a === "edit" && mayEdit(m) && m.typ !== "mass") { const t = await askText(m.typ, m.text, false); if (t === null) return; m.text = t; }
  else if (a === "del" && mayEdit(m)) {
    if (!await ask({ title: TYP[m.typ] + " " + m.nr + " löschen?", ok: "Ja, löschen", safe: true, body: m.text ? '<p style="white-space:pre-wrap">«' + esc(m.text) + '»</p>' : "" })) return;
    const i = M.data.marks.findIndex(x => x.id === id); if (i < 0) return;
    M.data.marks[i] = { id: m.id, nr: m.nr, seite: m.seite, user: m.user, ts: m.ts, mod: Date.now(), geloescht: true }; M.sel = null; return changed();
  } else return;
  m.mod = Date.now(); changed();
}
function showTab(t) { for (const b of $("pcTabs").children) b.classList.toggle("on", b.dataset.t === t); $("pp").hidden = t !== "pp"; $("pm").hidden = t !== "pm"; }
function revealRow() { const r = $("pm").querySelector(".pm-li.sel"); if (r) r.scrollIntoView({ block: "nearest" }); }
/* Auswählen: o.scroll = im Plan zur Stelle scrollen und hervorheben, o.list = Zeile in der Liste zeigen */
function select(id, o) {
  o = o || {}; M.sel = id || null; const alt = altBy(id), m = alt ? alt.m : id && markById(id);
  if (m && o.scroll && !(alt && seiteFehlt(m))) {
    if (!M.on) M.on = true; if (alt) M.alte = true; if (!markPane()) changeMode("diff");
    M.pulse = id; clearTimeout(M.pt); M.pt = setTimeout(() => { M.pulse = null; drawMarks(); }, 1800);
    const s = B(), d = W.pgB[m.seite];
    if (d) { const x = (m.x2 === undefined ? m.x : (m.x + m.x2) / 2), y = (m.y2 === undefined ? m.y : (m.y + m.y2) / 2); s.scrollTop = d.offsetTop + y * d.offsetHeight - s.clientHeight / 2; s.scrollLeft = d.offsetLeft + x * d.offsetWidth - s.clientWidth / 2; sync(s); view(); }
  }
  drawMarks(); renderList(); toolsUi();
  if (m && o.list) { showTab("pm"); revealRow(); }
}
/* Verlauf der Antworten unter einer Bemerkung, mit Eingabefeld */
function threadHtml(key, m) {
  const l = PLANMARK.antworten(m), can = mayReply();
  if (!l.length && !can) return "";
  return '<div class="pm-th">' + l.map(a => '<div class="pm-an"><span class="pm-aw"><strong>' + esc(a.user === me() ? "Du" : PROC.members.some(x => x.id === a.user) ? PROC.shortName(a.user) : (a.name || "Unbekannt")) + '</strong> · ' + fmtTime(a.ts) +
    (a.user === me() && M.rw ? ' · <button class="lk" data-rd="' + esc(a.id) + '" title="Eigene Antwort löschen">löschen</button>' : '') + '</span><span class="pm-at">' + esc(a.text) + '</span></div>').join("") +
    (can ? '<div class="pm-rf"><input type="text" class="pm-re" data-re="' + esc(key) + '" placeholder="Antworten …" aria-label="Antwort zu Bemerkung ' + m.nr + '" maxlength="1000" value="' + esc(M.entw[key] || "") + '"><button class="sm" data-rs title="Antwort speichern (Enter)">Senden</button></div>' : '') + '</div>';
}
function rowHtml(m, col, o) {
  const alt = o && o.alt, key = alt ? alt.key : m.id, done = m.stand === "erledigt", sel = key === M.sel, t = m.typ === "mass" ? "Mass: " + massText(m) : (m.text || TYP[m.typ] + " ohne Text"), act = [], n = PLANMARK.antworten(m).length;
  if (alt) { if (sel && M.can) act.push('<button class="sm" data-o="fix" title="Die Stelle ist in dieser Version in Ordnung. Die Bemerkung wird in der früheren Version als erledigt vermerkt.">Behoben</button>', '<button class="sm" data-o="take"' + (alt.fehlt ? ' disabled title="Seite ' + m.seite + ' gibt es in dieser Version nicht mehr."' : ' title="Legt die Bemerkung in dieser Version neu an (gleiche Stelle). Sie bleibt offen."') + '>In diese Version übernehmen</button>'); }
  else {
    if (sel && mayDone(m)) act.push(done ? '<button class="sm" data-a="open">Wieder öffnen</button>' : '<button class="sm" data-a="done">Erledigt</button>');
    if (sel && mayEdit(m)) act.push(m.typ === "mass" ? "" : '<button class="sm" data-a="edit">Ändern</button>', '<button class="sm" data-a="del">Löschen</button>');
  }
  return '<div class="pm-li' + (alt ? " alt" : "") + (sel ? " sel" : "") + '" data-id="' + esc(key) + '" tabindex="0" role="button" aria-pressed="' + sel + '"><span class="pm-pin" style="background:' + (done ? PLANMARK.OK : col) + '">' + m.nr + (n ? '<i class="pm-cnt" title="' + (n === 1 ? "1 Antwort" : n + " Antworten") + '">' + n + '</i>' : '') + '</span><b>' + esc(t) + '</b>' +
    '<small>' + esc([alt ? "aus " + verText(alt.e) : "", m.typ === "punkt" || m.typ === "mass" ? "" : TYP[m.typ], "S. " + m.seite, !alt && m.aus ? werText(m) : m.user === me() ? "Du" : whoOf(m), fmtDate(m.ts)].filter(Boolean).join(" · ")) +
    (alt || m.typ === "mass" ? "" : ' · <span class="pill ' + (done ? "p-ok" : "p-bad") + '"' + (done && m.erledigtVon ? ' title="' + esc("Erledigt von " + PROC.nameOf(m.erledigtVon) + " am " + fmtDate(m.erledigtAm)) + '"' : "") + '>' + (done ? "erledigt" : "offen") + '</span>') +
    (alt && alt.fehlt ? ' · <span class="pill p-wait">Seite ' + m.seite + ' gibt es nicht mehr</span>' : '') +
    (!alt && m.aus ? ' · <span class="pm-aus">übernommen aus ' + (m.aus.version ? "Version " + m.aus.version : "früherer Version") + ' (Nr. ' + m.aus.nr + ')</span>' : '') + '</small>' +
    (act.length ? '<div class="pm-act">' + act.join("") + '</div>' : "") + threadHtml(key, m) + '</div>';
}
function renderList() {
  const box = $("pm"), all = marks(); $("pmN").textContent = all.filter(m => m.typ !== "mass").length;
  if (!M.data) { box.innerHTML = '<div class="hint">' + esc(M.why) + '</div>'; befundUi(); return; }
  const fe = document.activeElement, fk = fe && fe.classList && fe.classList.contains("pm-re") ? fe.dataset.re : null, fp = fk ? [fe.selectionStart, fe.selectionEnd] : null; // Eingabe einer Antwort bleibt beim Neuzeichnen erhalten
  const col = PLANMARK.farben(M.data), list = all.filter(passtFilter).sort((a, b) => a.nr - b.nr), fb = (k, t, ti) => '<button class="sm' + (M[k] ? " on" : "") + '" data-f="' + k + '" aria-pressed="' + (M[k] ? "true" : "false") + '"' + (ti ? ' title="' + ti + '"' : '') + '>' + t + '</button>';
  const altAll = alteOffen(), altList = altAll.filter(o => !M.fMine || o.m.user === me());
  let h = '<div class="pm-bar">' + fb("fOpen", "nur offene") + fb("fMine", "nur meine") + (altAll.length ? fb("alte", "Frühere einblenden", "Offene Bemerkungen aus früheren Versionen blass auf dem Plan und in der Liste zeigen") : "") + '<button class="sm" id="pmReload" title="Bemerkungen neu lesen – zeigt, was andere inzwischen angebracht haben">Neu lesen</button></div>';
  if (M.err) h += '<div class="warn">' + esc(M.err) + ' <button class="lk" id="pmRetry">Nochmals speichern</button></div>'; else if (M.note) h += '<p class="mut pm-note">' + esc(M.note) + '</p>';
  if (!M.can) h += '<p class="mut">' + esc(toolWhy()) + (mayReply() ? " Antworten kannst du trotzdem." : "") + '</p>';
  h += list.map(m => rowHtml(m, col[m.user])).join("") || '<p class="mut">' + (all.length ? "Keine Bemerkung passt zum Filter." : M.can ? "Noch keine Bemerkungen. Links ein Werkzeug wählen und auf den Plan klicken." : "Noch keine Bemerkungen.") + '</p>';
  if (altAll.length) {
    h += '<h2 class="pm-gh">Aus früherer Version (' + altAll.length + ')</h2>';
    if (!M.alte) h += '<p class="mut">' + (altAll.length === 1 ? "1 offene Bemerkung aus einer früheren Version ist" : altAll.length + " offene Bemerkungen aus früheren Versionen sind") + ' ausgeblendet.</p>';
    else h += '<p class="mut pm-gi">Diese Bemerkungen waren in einer früheren Version noch offen. Bitte abhaken: ' + (M.can ? "«Behoben» oder «In diese Version übernehmen»." : "Das können die Prüfenden dieses Dokuments und wer verwalten darf.") + '</p>' +
      (altList.map(o => rowHtml(o.m, PLANMARK.farben(o.e.data)[o.m.user] || PLANMARK.FARBEN[0], { alt: o })).join("") || '<p class="mut">Keine Bemerkung passt zum Filter.</p>');
  }
  box.innerHTML = h;
  if (fk) { const el = [...box.querySelectorAll(".pm-re")].find(x => x.dataset.re === fk); if (el) { el.focus(); try { el.setSelectionRange(fp[0], fp[1]); } catch (e) { /* ohne Bedeutung */ } } }
  befundUi();
}
async function loadMarks() {
  const row = W.row; M.why = "";
  if (!W.ctx) M.why = "Die Projektdaten konnten nicht geladen werden. Bemerkungen sind darum nicht verfügbar.";
  else if (!row) M.why = "Dieses Dokument steht nicht im Modellplan. Bemerkungen sind nur für Dokumente im Modellplan möglich.";
  else if (!row.fassung || !massgebend()) M.why = "Geöffnet ist nicht die massgebende, neueste Version dieses Dokuments. Bemerkungen gehören zur massgebenden Version und werden hier nicht gezeigt.";
  if (M.why) { M.data = null; M.can = M.rw = false; }
  else {
    try { const d = await PLANMARK.load(row); M.data = M.data ? PLANMARK.merge(M.data, d) : d; M.err = ""; }
    catch (e) { console.warn(e); if (M.data) M.err = "Neu lesen fehlgeschlagen: " + e.message; else M.why = "Die Bemerkungen konnten nicht gelesen werden (" + e.message + ")."; }
    const cfg = W.ctx.cfg, st = PROC.stages(cfg).find(s => !s.arten || !s.arten.length || s.arten.includes(row.art || "Modell"));
    M.first = st ? PROC.persons(cfg, row, st) : []; M.rw = !!M.data; M.can = M.rw && (PROC.docPersons(cfg, row).includes(me()) || !!PROC.can.verwalten);
    /* Bemerkungen früherer Fassungen desselben Dokuments (geöffnet ist die massgebende Version) */
    if (M.data) try {
      const l = await PLANMARK.fruehere(row);
      M.alt = l.map(n => { const o = M.alt.find(e => e.row.fassung === n.row.fassung); return o ? { row: o.row, data: PLANMARK.merge(o.data, n.data) } : n; });
    } catch (e) { console.warn("Frühere Bemerkungen", e); }
  }
  if (!M.data) M.alt = [];
  drawMarks(); renderList(); toolsUi();
}
/* Maus im Plan: Ziehen verschiebt den Ausschnitt oder die eigene Bemerkung; mit einem Werkzeug wird gezeichnet */
function wirePointer(s) {
  let act = null, last = {};
  const frac = (e, d) => { const r = d.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; };
  s.addEventListener("pointerdown", e => {
    const r = s.getBoundingClientRect(); if (e.button !== 0 || e.clientX - r.left > s.clientWidth || e.clientY - r.top > s.clientHeight) return; // Bildlaufleiste
    const g = e.target.closest("g[data-id]"), d = e.target.closest(".pc-pg");
    if (M.tool !== "sel" && s === B()) {
      if (!d || d.classList.contains("none")) return;
      const p = frac(e, d); act = { kind: "draw", d, x: e.clientX, y: e.clientY }; M.draft = { typ: M.tool, seite: +d.dataset.n, x: p.x, y: p.y, x2: p.x, y2: p.y }; drawMarks();
    } else if (g) {
      if (altBy(g.dataset.id)) return select(g.dataset.id, { list: true }); // frühere Bemerkung: nur auswählen, nicht verschieben
      const m = markById(g.dataset.id); if (!m) return; select(m.id, { list: true }); // zeichnet die Ebene neu: darum folgt kein «dblclick», der Doppelklick wird beim Loslassen erkannt
      if (!mayEdit(m)) return; act = { kind: "move", id: m.id, d, x: e.clientX, y: e.clientY, orig: { x: m.x, y: m.y, x2: m.x2, y2: m.y2 }, moved: false };
    } else { act = { kind: "pan", x: e.clientX, y: e.clientY, sl: s.scrollLeft, st: s.scrollTop, moved: false }; s.classList.add("grab"); }
    s.setPointerCapture(e.pointerId);
  });
  s.addEventListener("pointermove", e => {
    if (!act) return; const dx = e.clientX - act.x, dy = e.clientY - act.y;
    if (act.kind === "pan") { s.scrollLeft = act.sl - dx; s.scrollTop = act.st - dy; if (Math.abs(dx) + Math.abs(dy) > 3) act.moved = true; }
    else if (act.kind === "draw") { const p = frac(e, act.d); M.draft.x2 = p.x; M.draft.y2 = p.y; drawMarks(); }
    else {
      const m = markById(act.id), r = act.d.getBoundingClientRect(), o = act.orig; if (!m || (!act.moved && Math.abs(dx) + Math.abs(dy) < 4)) return; act.moved = true;
      const xs = [o.x, o.x2 === undefined ? o.x : o.x2], ys = [o.y, o.y2 === undefined ? o.y : o.y2], fx = clamp(dx / r.width, -Math.min(...xs), 1 - Math.max(...xs)), fy = clamp(dy / r.height, -Math.min(...ys), 1 - Math.max(...ys));
      m.x = o.x + fx; m.y = o.y + fy; if (o.x2 !== undefined) { m.x2 = o.x2 + fx; m.y2 = o.y2 + fy; } drawMarks();
    }
  });
  const up = e => {
    const a = act; act = null; s.classList.remove("grab"); if (!a) return;
    if (a.kind === "pan") { if (!a.moved && M.sel && e.type === "pointerup") select(null); }
    else if (a.kind === "move") {
      const m = markById(a.id); if (!m || e.type !== "pointerup") return;
      if (a.moved) { last = {}; m.mod = Date.now(); changed(); }
      else if (last.id === m.id && e.timeStamp - last.t < 500 && m.typ !== "mass") { last = {}; markAction("edit", m.id); }
      else last = { id: m.id, t: e.timeStamp };
    }
    else {
      const d = M.draft; M.draft = null; if (!d || e.type !== "pointerup") return drawMarks();
      if (d.typ === "punkt" || d.typ === "text") { delete d.x2; delete d.y2; addMark(d); }
      else if (Math.hypot(e.clientX - a.x, e.clientY - a.y) >= 6) addMark(d); else drawMarks();
    }
  };
  s.addEventListener("pointerup", up); s.addEventListener("pointercancel", up);
  s.addEventListener("dblclick", e => {
    const t = document.elementFromPoint(e.clientX, e.clientY) || e.target, d = t.closest(".pc-pg"); if (t.closest("g[data-id]")) return;
    if (M.tool === "sel" || s !== B()) fit(d ? +d.dataset.n : undefined);
  });
  s.addEventListener("wheel", e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = s.getBoundingClientRect(); zoomBy(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  s.addEventListener("scroll", () => { sync(s); later(); });
}
function nextDiff() { const l = diffPages(); if (!l.length) return; const from = W.jump && Math.abs(B().scrollTop - W.jumpTop) < 2 ? W.jump : W.n; goPage(l.find(n => n > from) || l[0]); }
function wire() {
  $("pcOld").onchange = () => loadOld().catch(fail);
  $("pcMode").onclick = e => { const b = e.target.closest("button[data-m]"); if (b) changeMode(b.dataset.m); };
  $("pcTint").onchange = () => { W.tint = $("pcTint").checked; layout(); view(); };
  $("pcIn").onclick = () => zoomBy(1.4); $("pcOut").onclick = () => zoomBy(1 / 1.4); $("pcFit").onclick = () => fit();
  $("pcPages").onclick = e => { const b = e.target.closest("[data-go]"); if (b) goPage(+b.dataset.go); };
  $("pcPage").onclick = () => togglePageList($("pcPageList").hidden);
  $("pcPageList").onclick = e => { const b = e.target.closest("[data-go]"); if (b) { togglePageList(false); goPage(+b.dataset.go); } };
  document.addEventListener("pointerdown", e => { if (!$("pcPageList").hidden && !e.target.closest("#pcPageList,#pcPage")) togglePageList(false); });
  $("pcSide").onclick = () => { const h = !$("pcProc").hidden, b = $("pcSide"); $("pcProc").hidden = h; b.textContent = h ? "‹" : "›"; b.title = "Seitenleiste " + (h ? "einblenden" : "ausblenden"); b.setAttribute("aria-label", b.title); };
  $("pcTabs").onclick = e => { const b = e.target.closest("[data-t]"); if (b) showTab(b.dataset.t); };
  $("pcDiffNext").onclick = nextDiff;
  $("pcMarks").onclick = () => { M.on = !M.on; toolsUi(); drawMarks(); };
  $("pcTools").onclick = e => { const b = e.target.closest("[data-tool]"); if (b && !b.disabled) setTool(b.dataset.tool); };
  $("pcScale").onclick = () => askScale();
  wirePointer(A()); wirePointer(B());
  new ResizeObserver(resize).observe($("pcStage"));
  document.addEventListener("keydown", e => {
    const el = e.target, box = el.tagName === "INPUT" && /^(checkbox|radio)$/.test(el.type); // Ankreuzfelder nehmen keine Buchstaben entgegen
    if ((/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !(box && e.key.length === 1 && e.key !== " ")) || document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "q") fit();
    else if (k === "n") nextDiff();
    else if (k === "s" && W.alt) changeMode(mode() === "side" ? "diff" : "side");
    else if (k === "v" && W.alt && mode() !== "side") { const o = ["neu", "alt", "diff"]; changeMode(o[(o.indexOf(mode()) + 1) % 3]); }
    else if (e.key === "ArrowRight") { e.preventDefault(); goPage(W.n + 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); goPage(W.n - 1); }
    else if (e.key === "Escape") { if (!$("pcPageList").hidden) togglePageList(false); else if (M.tool !== "sel") setTool("sel"); else if (M.sel) select(null); }
  });
  $("pm").addEventListener("click", e => {
    const f = e.target.closest("[data-f]"), a = e.target.closest("[data-a]"), li = e.target.closest(".pm-li"), o = e.target.closest("[data-o]"), rd = e.target.closest("[data-rd]"), rs = e.target.closest("[data-rs]");
    if (f) { M[f.dataset.f] = !M[f.dataset.f]; if (f.dataset.f === "alte") { if (!M.alte && altBy(M.sel)) M.sel = null; } else { const m = marks().find(x => x.id === M.sel); if (m && !passtFilter(m)) M.sel = null; } drawMarks(); renderList(); }
    else if (rd && li) replyDel(li.dataset.id, rd.dataset.rd);
    else if (rs && li) { const inp = li.querySelector(".pm-re"); if (inp && inp.value.trim()) replyAdd(li.dataset.id, inp.value); else if (inp) inp.focus(); }
    else if (e.target.closest(".pm-th")) return; // Klick im Verlauf oder ins Eingabefeld: nicht zur Stelle springen
    else if (o && li) { if (!o.disabled) altAction(o.dataset.o, li.dataset.id); }
    else if (e.target.closest("#pmReload")) { M.note = "Lese…"; renderList(); loadMarks().then(() => { M.note = "Neu gelesen."; renderList(); }); }
    else if (e.target.closest("#pmRetry")) (M.retry || changed)();
    else if (a && li) markAction(a.dataset.a, li.dataset.id);
    else if (li) select(li.dataset.id, { scroll: true });
  });
  $("pm").addEventListener("input", e => { if (e.target.classList.contains("pm-re")) M.entw[e.target.dataset.re] = e.target.value; });
  $("pm").addEventListener("keydown", e => { if (e.target.classList.contains("pm-re") && e.key === "Enter") { e.preventDefault(); if (e.target.value.trim()) replyAdd(e.target.dataset.re, e.target.value); } });
  $("pm").addEventListener("keydown", e => { const li = e.target.closest(".pm-li"); if (li && e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(li.dataset.id, { scroll: true }); const n = $("pm").querySelector(".pm-li.sel"); if (n) n.focus(); } });
  window.addEventListener("beforeunload", e => { if (offenesSpeichern()) { e.preventDefault(); e.returnValue = ""; } });
  /* BCF mit dem sichtbaren Bildausschnitt */
  $("pcBcf").onclick = async () => {
    const snap = snapshot(), mitB = !!(markPane() && M.data && (marks().length || (M.alte && alteOffen().length))), snapB = mitB ? snapshot(true) : null, ol = oldLabel(), first = W.row && PROC.state(W.ctx.cfg, W.row).stages[0];
    const t = await BCFUI.open({ title: "Planvergleich: " + W.file.name + " (Seite " + W.n + ")", description: "Befund aus dem Versionsvergleich von «" + W.file.name + "», Seite " + W.n + "." + (ol ? "\nVerglichen mit: " + ol : "") + "\n\nIm Bild: blau = neu, orange = entfernt, grau = unverändert.\n\nBefund: ",
      assignedTo: first && first.persons[0] ? PROC.emailOf(first.persons[0]) : "", people: PROC.people(), intro: "Das Thema bekommt den aktuell sichtbaren Bildausschnitt des Vergleichs angehängt.", view: { bild: true, wahl: mitB ? [{ key: "bem", label: "mit Bemerkungen im Bild", checked: false }] : [], attach: (guid, was) => BCF.addViewpoint(guid, { camera: null, guids: [], snapshot: was && was.wahl && was.wahl.bem && snapB ? snapB : snap }) } });
    msg(t ? "BCF-Thema erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "." : "Abgebrochen – kein Thema erstellt.");
    /* Im Protokoll festhalten, damit die Übersicht das Thema sicher diesem Dokument zuordnet (Spalte «BCF») */
    if (t && t.guid && W.row) PROC.bg("BCF-Thema im Protokoll festhalten", () => PROC.write({ fileId: W.row.key, versionId: massgebend() ? W.row.fassung : (W.file.versionId || W.row.fassung || "x"), stage: "bcf", type: "bcf", value: "p" }, { datei: W.row.datei, bcf: { guid: t.guid, titel: t.title }, herkunft: "planfenster", tcFileId: W.file.id, tcVersionId: W.file.versionId || null, seite: W.n }));
  };
}

/* ---------- Prüfschritte ---------- */
let ctxReady = Promise.resolve();
const massgebend = () => !!(W.row && W.row.file && W.row.file.id === W.file.id && (!W.file.versionId || !W.row.file.versionId || W.row.file.versionId === W.file.versionId));
function tellOpener() { try { if (window.opener && !window.opener.closed) window.opener.postMessage({ src: "freigabe-pdf", fileId: W.file.id }, location.origin); } catch (e) { /* Hauptfenster geschlossen */ } }
/* PROC.stepsHtml mit den Texten der Projekt-Extension: übersteuerte Stufe «übersteuert – nicht geprüft» (statt «undefined»),
   und bei ihren Personen nicht «noch offen» (Testbericht Runde 2, Kleinigkeiten) */
function stufenHtml(p, fmtDate, checks) {
  const UE = "übersteuert – nicht geprüft";
  return PROC.stepsHtml(p, fmtDate, checks).replace(/(<span class="mut">|: )undefined(?= · \d|<|")/g, "$1" + UE)
    .split('<div class="st" ').map(s => /^title="[^"]*übersteuert/.test(s) ? s.replace(/: noch offen"/g, ": " + UE + '"') : s).join('<div class="st" ');
}
async function renderProc(text) {
  const box = $("pp"), row = W.row;
  if (!W.ctx) { box.innerHTML = '<p class="mut">Lade Prüfung…</p>'; return; }
  if (!row) { box.innerHTML = '<div class="hint">' + (W.ctx.plan ? "Dieses Dokument steht nicht im Modellplan. Der Vergleich ist möglich, eine Prüfung im Prozess nicht." : "Es ist noch kein Modellplan eingerichtet.") + '</div>'; return; }
  const p = row.proc = PROC.state(W.ctx.cfg, row), cur = p.stages[Math.min(p.index, p.stages.length - 1)], me = TC.user.id;
  for (const st of p.stages) for (const v of Object.values(st.votes)) await PROC.content(v);
  let h = text ? '<div class="hint">' + esc(text) + '</div>' : '';
  if (PROC.realId && me !== PROC.realId) h += '<div class="warn"><b>Testmodus</b> · du handelst als «' + esc(PROC.nameOf(me)) + '».</div>';
  h += '<p><b>' + esc(row.dateiText || row.datei) + '</b><br>' + esc([row.objekt, row.modell, row.bauteil].filter(Boolean).join(" · ")) + (row.due ? '<br>Termin: ' + fmtDate(row.due) : '') + '</p>';
  if (!massgebend()) h += '<div class="warn">Achtung: Geöffnet ist nicht die massgebende, neueste Version dieses Dokuments. Eine Prüfung kann nur für die massgebende Version gemeldet werden.</div>';
  h += stufenHtml(p, fmtDate, []); // übersteuerte Stufe mit den Texten der Projekt-Extension
  if (p.status === "released") h += '<div class="hint">' + (p.bestand ? '<b>Bestand.</b> Vor der Einführung übernommen – nicht in der Extension geprüft.' : '<b>Freigegeben.</b> Alle Stufen sind für diese Version abgeschlossen.') + '</div>';
  if (p.nicht) h += '<div class="hint"><b>Nicht übernommen.</b> Diese Version wurde bei der Einführung nicht übernommen und wird nicht geprüft.</div>';
  if (p.status === "rejected") h += '<div class="warn"><b>Zurückgewiesen in «' + esc(cur.name) + '».</b> Die Prüfung beginnt neu, sobald eine neue Version hochgeladen ist.</div>';
  if (p.status === "unassigned") h += '<div class="warn"><b>Für «' + esc(cur.name) + '» ist niemand zugewiesen.</b> Zuweisung in der Übersicht «Prüfung &amp; Freigabe».</div>';
  for (const st of p.stages.slice(0, p.status === "released" ? p.stages.length : p.index + 1)) {
    const isCur = st === cur && p.status !== "released", list = isCur ? st.persons : Object.keys(st.votes); if (!list.length && !isCur) continue;
    h += '<h2>' + esc(st.name) + (isCur ? ' <span class="mut small">· aktuelle Stufe</span>' : '') + '</h2>' + (list.map(u => { const v = st.votes[u], c = v && v.content && v.content.kommentar;
      return '<div class="vote"><span><b>' + esc(u === me ? "Du" : PROC.nameOf(u)) + '</b>' + (v ? ' <span class="mut small">' + fmtTime(v.ts) + '</span>' : '') + '</span><span class="pill ' + (!v ? "p-n" : v.value === "nok" ? "p-bad" : v.value === "okb" ? "p-wait" : "p-ok") + '">' + (v ? PROC.VOTES[v.value] : st.complete ? "nicht geprüft" : "offen") + '</span>' + (c ? '<span class="c">' + esc(c) + '</span>' : '') + (v && v.content && v.content.ohne && v.content.ohne.length ? '<span class="c mut" style="white-space:pre-wrap">' + esc(OHNE(v.content.ohne)) + '</span>' : '') + '</div>'; }).join("") || '<p class="mut">Niemand zugewiesen.</p>');
  }
  const cm = new Map(); for (const x of PROC.cmpsOf(row.keys, row.fassungen)) cm.set(x.user, x);
  h += '<h2>Versionsvergleich</h2>' + ([...cm.values()].reverse().map(x => '<div class="vote"><span><b>' + esc(x.user === me ? "Du" : PROC.nameOf(x.user)) + '</b> <span class="mut small">' + fmtTime(x.ts) + '</span></span><span class="pill ' + (x.diff ? "p-wait" : "p-ok") + '">' + (x.diff ? PLUR(x.diff + ' von ' + x.pages + ' Seiten mit Unterschieden') : 'keine Unterschiede') + '</span></div>').join("") || '<p class="mut">Noch niemand hat diese Fassung mit einer älteren verglichen.</p>');
  const canVote = p.status === "running" && cur.persons.includes(me) && massgebend();
  if (canVote) {
    const mine = cur.votes[me];
    h += '<div class="form"><b>Meine Prüfung · ' + esc(cur.name) + '</b>' + (mine ? ' <span class="mut">(bereits gemeldet, änderbar bis alle geprüft haben)</span>' : '') + '<div style="margin-top:6px">' +
      Object.entries(PROC.VOTES).map(([k, t]) => '<label><input type="radio" name="vote" value="' + k + '"' + (mine && mine.value === k ? " checked" : "") + '> ' + t + '</label>').join("") +
      '</div><textarea id="pComment" placeholder="Bemerkungen / Befunde (Pflicht bei «mit Bemerkungen» und «nicht i.O.»)">' + esc(mine && mine.content && mine.content.kommentar || "") + '</textarea>' +
      '<div class="pp-bem" id="pBemRow" hidden><button type="button" class="sm" id="pBem" title="Schreibt deine offenen Bemerkungen vom Plan als Zeilen in den Befund. Was schon dort steht, bleibt.">Offene Bemerkungen übernehmen</button><span class="mut" id="pBemMsg"></span></div>' +
      '<p id="pWhat" style="margin:6px 0 0">' + esc(PROC.voteHint(p, mine && mine.value)) + '</p>' +
      '<div class="btns"><button class="pri" id="pVote">Prüfung melden</button><span class="mut" id="pMsg"></span></div></div>';
  } else if (p.status === "running" && !cur.persons.includes(me)) h += '<p class="mut">Du bist in dieser Stufe nicht als prüfende Person eingetragen.</p>';
  box.innerHTML = h;
  const w = $("pWhat"); if (w) box.querySelectorAll("input[name=vote]").forEach(r => r.onchange = () => { w.textContent = PROC.voteHint(p, r.value); befundVorschlag(r.value); });
  befundUi();
}
/* ---------- Bemerkungen im Befund und im BCF-Thema ---------- */
const eigeneOffen = () => marks().filter(m => PLANMARK.istOffen(m) && m.user === me()).sort((a, b) => a.nr - b.nr);
const befundZeile = m => "Nr. " + m.nr + " (S. " + m.seite + "): " + String(m.text || TYP[m.typ] + " ohne Text").replace(/\s*\n\s*/g, " / ");
/* Knopf «Offene Bemerkungen übernehmen» zeigen, sobald es eigene offene Bemerkungen gibt */
function befundUi() {
  const r = $("pBemRow"); if (!r) return; const n = eigeneOffen().length; r.hidden = !n;
  if (n && !/übernommen|stehen schon/.test($("pBemMsg").textContent)) $("pBemMsg").textContent = n === 1 ? "1 eigene offene Bemerkung auf dem Plan" : n + " eigene offene Bemerkungen auf dem Plan";
}
/* Bei «mit Bemerkungen» oder «nicht i.O.» und leerem Feld die eigenen offenen Bemerkungen vorschlagen; der unveränderte Vorschlag verschwindet bei «i.O.» wieder */
function befundVorschlag(val) {
  const t = $("pComment"); if (!t) return;
  if (val === "ok") { if (M.vorschlag && t.value === M.vorschlag) t.value = ""; M.vorschlag = ""; return; }
  const l = eigeneOffen(); if (t.value.trim() || !l.length) return;
  t.value = M.vorschlag = l.map(befundZeile).join("\n");
}
function befundUebernehmen() {
  const t = $("pComment"), neu = eigeneOffen().map(befundZeile).filter(z => !t.value.includes(z)); if (!t) return;
  if (!neu.length) { $("pBemMsg").textContent = "Alle offenen Bemerkungen stehen schon im Befund."; return; }
  const alt = t.value.replace(/\s+$/, ""); t.value = (alt ? alt + "\n" : "") + neu.join("\n"); M.vorschlag = "";
  $("pBemMsg").textContent = (neu.length === 1 ? "1 Bemerkung" : neu.length + " Bemerkungen") + " übernommen."; t.scrollTop = t.scrollHeight;
}
const BCF_WO = "Bemerkungen im Plan ansehen: in Trimble Connect unter «Prüfung & Freigabe» unter «Meine Aufgaben» oder «Alle Dokumente» beim Dokument «Plan prüfen» bzw. «Bemerkungen im Plan ansehen» wählen › Reiter «Bemerkungen».";
/* Beschreibung des BCF-Themas: Befund, dann die Bemerkungen, die im Befund noch nicht stehen, dann der Hinweis, wo sie zu finden sind (höchstens 2048 Zeichen) */
function bcfText(befund, list) {
  let t = String(befund || ""); const rest = list.map(befundZeile).filter(z => !t.includes(z)), MAX = 2048 - BCF_WO.length - 2;
  if (rest.length) {
    const kopf = "\n\nBemerkungen auf dem Plan:"; let n = 0, add = "";
    for (const z of rest) { const mehr = rest.length - n - 1, schluss = mehr ? "\n… und " + mehr + " weitere (siehe Plan)" : ""; if ((t + kopf + add + "\n" + z + schluss).length > MAX) break; add += "\n" + z; n++; }
    if (n < rest.length) add += "\n… und " + (rest.length - n) + " weitere (siehe Plan)";
    if ((t + kopf + add).length <= MAX) t += kopf + add;
  }
  return t + "\n\n" + BCF_WO;
}
/* Eine Bemerkung auf eine Leinwand zeichnen (wie markSvg); w, h = Seitengrösse in Bildpunkten, s = Massfaktor für Strich, Punkt und Schrift */
function markCv(g, m, w, h, col, s, blass) {
  const X = m.x * w, Y = m.y * h, X2 = (m.x2 === undefined ? m.x : m.x2) * w, Y2 = (m.y2 === undefined ? m.y : m.y2) * h, c = m.stand === "erledigt" ? PLANMARK.OK : col;
  const line = (a, b, d, e) => { g.beginPath(); g.moveTo(a, b); g.lineTo(d, e); g.stroke(); }, sans = 'system-ui,"Segoe UI",Arial,sans-serif';
  const halo = (t, x, y) => { g.lineJoin = "round"; g.strokeStyle = "#fff"; g.lineWidth = 3.5 * s; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y); };
  let px = X, py = Y;
  g.save(); if (blass) g.globalAlpha = .5; g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 2.5 * s; g.lineCap = "round";
  if (m.typ === "wolke") {
    const x = Math.min(X, X2), y = Math.min(Y, Y2), rw = Math.abs(X2 - X), rh = Math.abs(Y2 - Y), r = Math.min(14 * s, rw / 4, rh / 4);
    g.setLineDash([9 * s, 5 * s]); g.beginPath(); if (g.roundRect) g.roundRect(x, y, rw, rh, r); else g.rect(x, y, rw, rh); g.stroke(); g.setLineDash([]); px = x + rw; py = y;
  } else if (m.typ === "pfeil") {
    const a = Math.atan2(Y2 - Y, X2 - X), L = 13 * s, B2 = 5.5 * s, bx = X2 - L * Math.cos(a), by = Y2 - L * Math.sin(a);
    line(X, Y, bx, by); g.beginPath(); g.moveTo(X2, Y2); g.lineTo(bx + B2 * Math.sin(a), by - B2 * Math.cos(a)); g.lineTo(bx - B2 * Math.sin(a), by + B2 * Math.cos(a)); g.closePath(); g.fill();
  } else if (m.typ === "mass") {
    const a = Math.atan2(Y2 - Y, X2 - X), tx = 6 * s * Math.sin(a), ty = -6 * s * Math.cos(a); g.lineWidth = 1.8 * s;
    line(X, Y, X2, Y2); line(X - tx, Y - ty, X + tx, Y + ty); line(X2 - tx, Y2 - ty, X2 + tx, Y2 + ty);
    g.font = "700 " + 12.5 * s + "px " + sans; g.textAlign = "center"; g.textBaseline = "alphabetic"; halo(massText(m), (X + X2) / 2, (Y + Y2) / 2 - 7 * s);
  } else if (m.typ === "text") {
    const fs = Math.max(5, (m.g || 0.02) * w); g.font = "600 " + fs + "px " + sans; g.textAlign = "left"; g.textBaseline = "alphabetic";
    String(m.text || "").split("\n").forEach((t, i) => halo(t, X, Y + fs * (.9 + 1.25 * i))); px = X - 14 * s;
  }
  if (m.typ !== "mass") {
    g.beginPath(); g.arc(px, py, 11 * s, 0, 2 * Math.PI); g.fillStyle = c; g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 3 * s; g.shadowOffsetY = s; g.fill();
    g.shadowColor = "transparent"; g.strokeStyle = "#fff"; g.lineWidth = 2 * s; g.stroke();
    g.fillStyle = "#fff"; g.font = "700 " + 12 * s + "px " + sans; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(m.nr), px, py + .5 * s);
  }
  g.restore();
}
function bildTitel(g, t, s) { g.save(); g.font = "600 " + 13 * s + "px sans-serif"; const tw = g.measureText(t).width; g.fillStyle = "rgba(28,28,30,.78)"; g.fillRect(8 * s, 8 * s, tw + 16 * s, 24 * s); g.fillStyle = "#fff"; g.textBaseline = "middle"; g.fillText(t, 16 * s, 20.5 * s); g.restore(); }
/* Bild einer ganzen Seite der aktuellen Version mit den Bemerkungen der Liste */
async function seitenBild(n, list) {
  const p = W.P[n], k = Math.min(3, 1700 / Math.max(p.w, p.h)), c = await PDFCMP.region(W.neu, n, 0, 0, k, p.w * k, p.h * k), g = c.getContext("2d"), s = Math.max(1, c.width / 800), col = PLANMARK.farben(M.data), auf = list.filter(m => m.seite === n);
  for (const m of auf) markCv(g, m, c.width, c.height, col[m.user] || PLANMARK.FARBEN[0], s);
  bildTitel(g, W.file.name + " · Seite " + n + " · Bemerkung" + (auf.length === 1 ? "" : "en") + " Nr. " + auf.map(m => m.nr).join(", "), s);
  return c.toDataURL("image/jpeg", .85);
}
/* Ausschnitt um eine Bemerkung (Seitenverhältnis 4:3); die übrigen Bemerkungen der Seite sind mit eingezeichnet */
async function stellenBild(m, list) {
  const p = W.P[m.seite], xs = [m.x, m.x2 === undefined ? m.x : m.x2].map(v => v * p.w), ys = [m.y, m.y2 === undefined ? m.y : m.y2].map(v => v * p.h);
  let cw = Math.max((Math.max(...xs) - Math.min(...xs)) * 1.8, p.w * .42, (Math.max(...ys) - Math.min(...ys)) * 1.8 * 4 / 3), ch = cw * 3 / 4;
  if (cw > p.w) { cw = p.w; ch = Math.min(p.h, cw * 3 / 4); } if (ch > p.h) { ch = p.h; cw = Math.min(p.w, ch * 4 / 3); }
  const x0 = clamp((xs[0] + xs[1]) / 2 - cw / 2, 0, p.w - cw), y0 = clamp((ys[0] + ys[1]) / 2 - ch / 2, 0, p.h - ch), k = Math.min(5, 1200 / cw);
  const c = await PDFCMP.region(W.neu, m.seite, x0, y0, k, cw * k, ch * k), g = c.getContext("2d"), s = Math.max(1, c.width / 800), col = PLANMARK.farben(M.data);
  g.save(); g.translate(-x0 * k, -y0 * k);
  for (const q of list) if (q.seite === m.seite && q !== m) markCv(g, q, p.w * k, p.h * k, col[q.user] || PLANMARK.FARBEN[0], s);
  markCv(g, m, p.w * k, p.h * k, col[m.user] || PLANMARK.FARBEN[0], s); g.restore();
  bildTitel(g, "Nr. " + m.nr + " · Seite " + m.seite + (m.text ? " · " + String(m.text).replace(/\s+/g, " ").slice(0, 70) : ""), s);
  return c.toDataURL("image/jpeg", .85);
}
/* Bilder für das BCF-Thema der Prüfung: zuerst je betroffene Seite ein Bild der ganzen Seite mit allen Bemerkungen (höchstens 4), dann je Bemerkung ein Ausschnitt (höchstens 8) */
const BCF_SEITEN = 4, BCF_STELLEN = 8;
function bcfBilder(list) {
  list = list.filter(m => W.neu && m.seite <= W.neu.numPages && W.P[m.seite]);
  const seiten = [...new Set(list.map(m => m.seite))].sort((a, b) => a - b).slice(0, BCF_SEITEN);
  return seiten.map(n => () => seitenBild(n, list)).concat(list.slice(0, BCF_STELLEN).map(m => () => stellenBild(m, list)));
}
/* Bilder nacheinander als Ansichten ans Thema hängen; gelingt nur ein Teil, steht das im Hinweis */
async function bcfAnhaengen(guid, bilder) {
  let ok = 0, err = null;
  for (const b of bilder) { try { await BCF.addViewpoint(guid, { camera: null, guids: [], snapshot: await b() }); ok++; } catch (e) { err = e; console.warn("BCF-Bild", e); } }
  if (!ok) throw err || new Error("kein Bild vorhanden");
  return { hinweis: ok === bilder.length ? "mit " + (ok === 1 ? "1 Bild" : ok + " Bildern") : "mit " + ok + " von " + bilder.length + " Bildern" };
}
/* BCF-Fenster der Prüfung: Liste der eigenen offenen Bemerkungen in der Beschreibung, Bilder des Plans mit den Bemerkungen */
function askBcfMitBemerkungen(d) {
  const list = eigeneOffen(), o = { people: PROC.people() };
  if (list.length) {
    const bilder = bcfBilder(list); o.description = bcfText(d.description, list);
    o.intro = (d.intro ? d.intro + " " : "") + "Die offenen Bemerkungen vom Plan stehen in der Beschreibung.";
    if (bilder.length) o.view = { bild: true, label: (bilder.length === 1 ? "1 Bild" : bilder.length + " Bilder") + " des Plans mit den Bemerkungen anhängen", attach: guid => bcfAnhaengen(guid, bilder) };
  }
  return BCFUI.open(Object.assign(d, o));
}
$("pp").addEventListener("click", async e => {
  const lk = e.target.closest("[data-note]"); if (lk) { e.preventDefault(); return PROC.showNote("Bemerkung · " + (lk.dataset.who || ""), lk.dataset.note); }
  const t = e.target.closest("button"); if (t && t.id === "pBem") return befundUebernehmen();
  if (!t || t.id !== "pVote") return;
  const row = W.row, val = ($("pp").querySelector("input[name=vote]:checked") || {}).value, com = $("pComment").value.trim(), m = $("pMsg");
  PFLICHT(m);
  if (!val) return PFLICHT(m, "Bitte ein Ergebnis wählen.", $("pp").querySelector("input[name=vote]").closest("div"));
  if (val !== "ok" && !com) return PFLICHT(m, "Bitte eine Bemerkung bzw. den Befund eintragen.", $("pComment"));
  /* Ein Fenster «Vor dem Melden» mit allen offenen Punkten (statt mehrerer Rückfragen nacheinander); der Knopf ist dabei gesperrt (kein doppeltes Melden) */
  if (W.melden) return; W.melden = true; t.disabled = true;
  const ohne = [], punkte = [], extra = {};
  if (W.versions && W.versions.older.length && !PROC.cmpsOf(row.keys, row.fassungen).some(c => c.user === TC.user.id)) {
    ohne.push("Versionsvergleich"); punkte.push({ text: "Kein Versionsvergleich", detail: "Von diesem Dokument gibt es eine ältere Version, du hast sie aber nicht verglichen. Der Vergleich ist freiwillig." });
  }
  /* Eigene Bemerkungen auf dem Plan, die noch offen sind – die Person entscheidet */
  const offen = val === "ok" ? PLANMARK.anzahlOffen(M.data, TC.user.id) : 0;
  if (offen) {
    punkte.push({ text: (offen === 1 ? "1 eigene Bemerkung ist" : offen + " eigene Bemerkungen sind") + " noch offen", detail: "Du meldest «i.O.», obwohl " + (offen === 1 ? "deine Bemerkung auf dem Plan noch nicht erledigt ist" : "deine Bemerkungen auf dem Plan noch nicht erledigt sind") + ". Sie " + (offen === 1 ? "bleibt" : "bleiben") + " offen, bis sie jemand als erledigt kennzeichnet." });
    extra.offeneBemerkungen = offen;
  }
  if (!await VORMELDEN.frage({ titel: "Vor dem Melden", punkte })) { W.melden = false; t.disabled = false; m.textContent = "Nicht gemeldet."; return; }
  if (ohne.length) extra.ohne = ohne;
  t.disabled = true; m.textContent = "Speichere…";
  try {
    const r = await PROC.vote(W.ctx.cfg, row, val, com, { extra: Object.keys(extra).length ? extra : null, askBcf: askBcfMitBemerkungen });
    W.melden = false;
    if (r.cancelled) { t.disabled = false; m.textContent = r.message; return; }
    await renderProc(r.message); tellOpener();
  } catch (err) { W.melden = false; t.disabled = false; m.textContent = "Fehler: " + err.message; }
});

/* ---------- Start ---------- */
async function start() {
  try {
    $("pcTitle").textContent = W.file.name; document.title = "Planvergleich · " + W.file.name;
    wire(); resize(); toolsUi(); renderList();
    if (!W.file.id) throw new Error("Es wurde kein Dokument übergeben. Bitte das Fenster aus der Übersicht «Prüfung & Freigabe» öffnen.");
    await TC.connect(); await TC.getProject(); TC.user = await TC.api.user.getUser(); await TC.getToken();
    /* Prüfschritte und Plan gleichzeitig laden: der Vergleich ist sichtbar, bevor die Projektdaten gelesen sind */
    ctxReady = (async () => {
      try {
        W.ctx = await PLAN.loadContext(); await PROC.loadRights(W.ctx.cfg);
        if (QS.get("as")) PROC.actAs(QS.get("as"));
        W.row = W.ctx.rows.find(r => r.file && r.file.id === W.file.id) || W.ctx.rows.find(r => r.keys.includes(W.file.id)) || null;
        await renderProc();
      } catch (e) { W.ctx = null; $("pp").innerHTML = '<div class="warn">Die Prüfung konnte nicht geladen werden (' + esc(e.message) + '). Der Vergleich funktioniert trotzdem.</div>'; }
      loadMarks().catch(e => console.warn(e));
    })();
    await PDFCMP.lib(); msg("Aktuelle Version wird geladen…");
    const [neu, vs] = await Promise.all([PDFCMP.doc(W.file.id, W.file.versionId || undefined), PDFCMP.versions(W.file)]);
    W.neu = neu; W.versions = vs;
    $("pcOld").innerHTML = vs.older.length ? vs.older.map((v, i) => '<option value="' + esc(v.versionId) + '">' + esc(PDFCMP.label(v, fmtTime)) + (i === 0 ? " (vorherige Version)" : "") + '</option>').join("") : '<option value="">Keine ältere Version vorhanden</option>';
    $("pcOld").disabled = !vs.older.length;
    await loadOld();
  } catch (e) { msg(""); fail(e); }
}
start();
