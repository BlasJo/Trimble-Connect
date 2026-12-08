/* Planvergleich und Prüfung für PDF in einem eigenen Fenster:
   Überlagert (orange entfernt, blau neu), Nebeneinander mit gemeinsamem Zoom, dazu die Prüfschritte. */
"use strict";
const $ = id => document.getElementById(id), esc = TC.esc, QS = new URLSearchParams(location.search);
const fmtTime = t => t ? new Date(t).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const fmtDate = d => d ? new Date(d).toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
const W = { file: { id: QS.get("file"), versionId: QS.get("ver") || "", name: QS.get("name") || "PDF" }, ctx: null, row: null, neu: null, alt: null, old: null, versions: null,
  n: 1, mode: "diff", tint: false, x0: 0, y0: 0, z: 1, pw: 1, ph: 1, cw: 1, ch: 1, dpr: 1, base: null, sharp: null, gen: 0, timer: 0, pages: {}, scanned: false, queue: Promise.resolve() };
const msg = t => { $("pcMsg").textContent = t; };
function fail(e) { const el = $("err"); el.hidden = false; el.textContent = (e && e.message) || String(e); console.error(e); }
const count = () => Math.max(W.neu ? W.neu.numPages : 0, W.alt ? W.alt.numPages : 0);
const mode = () => (W.alt ? W.mode : "neu");
const oldLabel = () => { const v = W.versions && W.versions.older.find(x => x.versionId === W.old); return v ? PDFCMP.label(v, fmtTime) : ""; };

/* ---------- Anzeige: eine Leinwand, eine gemeinsame Kamera für alle Teile ---------- */
function panes() {
  const m = mode();
  if (m === "side") { const half = Math.floor(W.cw / 2); return [{ kind: "alt", x: 0, w: half - 1, label: "Alt" + (oldLabel() ? " · " + oldLabel() : "") }, { kind: W.tint ? "diff" : "neu", x: half + 1, w: W.cw - half - 1, label: W.tint ? "Neu — orange entfernt, blau neu" : "Neu" }]; }
  return [{ kind: m, x: 0, w: W.cw, label: m === "diff" ? "Überlagerung — orange entfernt, blau neu" : m === "alt" ? "Alt" + (oldLabel() ? " · " + oldLabel() : "") : "Neu" }];
}
const fitZoom = () => Math.max(.01, Math.min((panes()[0].w - 24) / W.pw, (W.ch - 24) / W.ph));
function fit() { const pw = panes()[0].w; W.z = fitZoom(); W.x0 = -(pw / W.z - W.pw) / 2; W.y0 = -(W.ch / W.z - W.ph) / 2; draw(); }
const sharpKey = () => [W.n, W.old, W.x0, W.y0, W.z, W.cw, W.ch, mode(), W.tint].join("|");
function draw() {
  const cv = $("pcCanvas"), g = cv.getContext("2d"), ps = panes();
  g.setTransform(W.dpr, 0, 0, W.dpr, 0, 0); g.fillStyle = "#dfe0e4"; g.fillRect(0, 0, W.cw, W.ch);
  const sharp = W.sharp && W.sharp.key === sharpKey() ? W.sharp : null;
  for (const p of ps) {
    g.save(); g.beginPath(); g.rect(p.x, 0, p.w, W.ch); g.clip();
    const sx = p.x - W.x0 * W.z, sy = -W.y0 * W.z;
    g.fillStyle = "#fff"; g.fillRect(sx, sy, W.pw * W.z, W.ph * W.z);
    if (sharp && sharp[p.kind]) { g.save(); g.beginPath(); g.rect(sx, sy, W.pw * W.z, W.ph * W.z); g.clip(); g.drawImage(sharp[p.kind], p.x, 0, sharp[p.kind].width / W.dpr, sharp[p.kind].height / W.dpr); g.restore(); }
    else if (W.base && W.base[p.kind]) { g.imageSmoothingQuality = "high"; g.drawImage(W.base[p.kind], sx, sy, W.pw * W.z, W.ph * W.z); }
    g.font = "600 11px sans-serif"; const tw = g.measureText(p.label).width;
    g.fillStyle = "rgba(28,28,30,.72)"; g.fillRect(p.x + 8, 8, tw + 14, 20); g.fillStyle = "#fff"; g.textBaseline = "middle"; g.fillText(p.label, p.x + 15, 18);
    g.restore();
  }
  if (ps.length > 1) { g.fillStyle = "#8E8E93"; g.fillRect(ps[0].w, 0, 2, W.ch); }
  $("pcZoom").textContent = Math.round(W.z / fitZoom() * 100) + " %";
  if (!sharp) scheduleSharp();
}
/* Scharf nachzeichnen, sobald die Ansicht 140 ms ruht – nur der sichtbare Ausschnitt, in jedem Teil dieselben Blattkoordinaten */
function scheduleSharp() {
  clearTimeout(W.timer);
  W.timer = setTimeout(() => {
    const key = sharpKey(), gen = ++W.gen, kinds = panes().map(p => p.kind), pw = Math.max(...panes().map(p => p.w));
    W.queue = W.queue.then(async () => {
      if (gen !== W.gen || !W.neu) return;
      const k = W.z * W.dpr, w = pw * W.dpr, h = W.ch * W.dpr, n = W.n, out = { key };
      const needA = kinds.includes("alt") || kinds.includes("diff"), needB = kinds.includes("neu") || kinds.includes("diff");
      if (needA) out.alt = await PDFCMP.region(W.alt, n, W.x0, W.y0, k, w, h);
      if (gen !== W.gen) return;
      if (needB) out.neu = await PDFCMP.region(W.neu, n, W.x0, W.y0, k, w, h);
      if (gen !== W.gen) return;
      if (kinds.includes("diff")) out.diff = PDFCMP.overlay(out.alt, out.neu).canvas;
      if (key !== sharpKey()) return;
      W.sharp = out; draw();
    }).catch(e => console.warn(e));
  }, 140);
}
/* Vorschau des ganzen Blatts: sofort sichtbar beim Zoomen und Verschieben */
async function buildBase() {
  const my = ++W.gen; W.sharp = null; W.base = null; if (!W.neu) return;
  const n = W.n, ref = n <= W.neu.numPages ? await W.neu.getPage(n) : await W.alt.getPage(n), v1 = ref.getViewport({ scale: 1 });
  W.pw = v1.width; W.ph = v1.height;
  const k = Math.min(2600 / W.pw, Math.sqrt(12e6 / (W.pw * W.ph))), w = W.pw * k, h = W.ph * k;
  msg("Seite wird gezeichnet…");
  const neu = await PDFCMP.region(W.neu, n, 0, 0, k, w, h), base = { neu };
  if (W.alt) { base.alt = await PDFCMP.region(W.alt, n, 0, 0, k, w, h); const o = PDFCMP.overlay(base.alt, neu); base.diff = o.canvas; base.share = o.share; }
  if (my !== W.gen) return;
  W.base = base; fit();
  if (W.alt) { W.pages[n] = base.share > 0.00002; msg(W.pages[n] ? "Diese Seite hat Unterschiede (" + (base.share * 100 < 0.1 ? "< 0,1" : (base.share * 100).toFixed(1).replace(".", ",")) + " % der Fläche)." : "Auf dieser Seite gibt es keine Unterschiede."); }
  else msg("Es gibt keine ältere Version – angezeigt wird die aktuelle.");
  $("pcPage").textContent = "Seite " + n + " / " + count(); $("pcPrev").disabled = n <= 1; $("pcNext").disabled = n >= count();
  pagesInfo();
}
const diffPages = () => Object.keys(W.pages).filter(k => W.pages[k]).map(Number).sort((x, y) => x - y);
function pagesInfo() {
  const l = diffPages(), nb = $("pcDiffNext");
  $("pcPages").innerHTML = W.scanned ? (l.length ? '<span class="pill p-wait">Änderungen auf Seite ' + l.map(n => '<button class="lk" data-go="' + n + '">' + n + '</button>').join(", ") + '</span>' : '<span class="pill p-ok">Keine Seite hat Unterschiede</span>') : "";
  nb.hidden = !W.scanned || !l.length; nb.disabled = l.length === 1 && l[0] === W.n;
}
/* Alle Seiten klein vergleichen: betroffene Seiten direkt anspringen, Vergleich im Protokoll festhalten */
async function scan() {
  W.scanned = false; W.pages = {}; const n = count(), key = W.old; if (!W.alt) return;
  for (let i = 1; i <= Math.min(n, 60); i++) {
    if (key !== W.old) return;
    const ref = i <= W.neu.numPages ? await W.neu.getPage(i) : await W.alt.getPage(i), v1 = ref.getViewport({ scale: 1 }), k = Math.min(1.5, 1100 / v1.width), w = v1.width * k, h = v1.height * k;
    W.pages[i] = PDFCMP.overlay(await PDFCMP.region(W.alt, i, 0, 0, k, w, h), await PDFCMP.region(W.neu, i, 0, 0, k, w, h)).share > 0.00002;
  }
  if (key !== W.old) return;
  W.scanned = true; pagesInfo();
  await ctxReady; const row = W.row; if (!row || !massgebend()) return;
  try { // einmal je Person, Fassung und Vergleichsversion festhalten
    const mine = PROC.cmpsOf(row.keys, row.fassungen).filter(c => c.user === TC.user.id);
    for (const c of mine) { const x = await PROC.content(c.event); if (x.versionId === key) return; }
    await PROC.saveCmp(row, { text: oldLabel(), versionId: key, seiten: n, mitUnterschied: Object.keys(W.pages).filter(k => W.pages[k]).length });
    await PROC.load(); await renderProc(); tellOpener();
  } catch (e) { console.warn(e); }
}
async function loadOld() {
  W.old = $("pcOld").value || null; W.alt = null;
  if (W.old) { msg("Ältere Version wird geladen…"); try { W.alt = await PDFCMP.doc(W.file.id, W.old); } catch (e) { msg("Die ältere Version konnte nicht geladen werden: " + e.message); } }
  $("pcMode").hidden = !W.alt; setMode(W.mode); W.n = Math.min(W.n, count() || 1);
  await buildBase(); scan().catch(e => console.warn(e));
}
function setMode(m) { W.mode = m; for (const x of $("pcMode").children) x.classList.toggle("on", x.dataset.m === m); $("pcTintL").hidden = mode() !== "side"; }
function resize() { const st = $("pcStage"), cv = $("pcCanvas"); W.dpr = Math.min(2, window.devicePixelRatio || 1); W.cw = Math.max(50, st.clientWidth); W.ch = Math.max(50, st.clientHeight); cv.width = Math.round(W.cw * W.dpr); cv.height = Math.round(W.ch * W.dpr); cv.style.width = W.cw + "px"; cv.style.height = W.ch + "px"; draw(); }
function zoomAt(px, py, f) {
  let p = panes()[0]; for (const q of panes()) if (px >= q.x) p = q;
  const sx = W.x0 + (px - p.x) / W.z, sy = W.y0 + py / W.z, z = Math.max(fitZoom() * .5, Math.min(40, W.z * f));
  W.z = z; W.x0 = sx - (px - p.x) / z; W.y0 = sy - py / z; draw();
}
function wire() {
  const cv = $("pcCanvas");
  $("pcOld").onchange = () => loadOld().catch(fail);
  $("pcMode").onclick = e => { const b = e.target.closest("button[data-m]"); if (!b) return; const side = mode() === "side"; setMode(b.dataset.m); if (side !== (mode() === "side")) fit(); else draw(); };
  $("pcTint").onchange = () => { W.tint = $("pcTint").checked; draw(); };
  $("pcPrev").onclick = () => { if (W.n > 1) { W.n--; buildBase().catch(fail); } }; $("pcNext").onclick = () => { if (W.n < count()) { W.n++; buildBase().catch(fail); } };
  $("pcIn").onclick = () => zoomAt(panes()[0].w / 2, W.ch / 2, 1.4); $("pcOut").onclick = () => zoomAt(panes()[0].w / 2, W.ch / 2, 1 / 1.4); $("pcFit").onclick = fit;
  $("pcPages").onclick = e => { const b = e.target.closest("[data-go]"); if (b) { W.n = +b.dataset.go; buildBase().catch(fail); } };
  $("pcSide").onclick = () => { const h = !$("pcProc").hidden, b = $("pcSide"); $("pcProc").hidden = h; b.textContent = h ? "‹" : "›"; b.title = "Seitenleiste «Prüfung» " + (h ? "einblenden" : "ausblenden"); b.setAttribute("aria-label", b.title); };
  $("pcDiffNext").onclick = () => { const l = diffPages(); if (!l.length) return; W.n = l.find(n => n > W.n) || l[0]; buildBase().catch(fail); };
  cv.addEventListener("wheel", e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
  let drag = null;
  cv.addEventListener("pointerdown", e => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, x0: W.x0, y0: W.y0 }; cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing"; });
  cv.addEventListener("pointermove", e => { if (!drag) return; W.x0 = drag.x0 - (e.clientX - drag.x) / W.z; W.y0 = drag.y0 - (e.clientY - drag.y) / W.z; draw(); });
  const up = () => { drag = null; cv.style.cursor = ""; }; cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("dblclick", fit);
  new ResizeObserver(resize).observe($("pcStage"));
  document.addEventListener("keydown", e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "q") fit();
    else if (k === "n") $("pcDiffNext").click();
    else if (k === "s" && W.alt) { setMode(mode() === "side" ? "diff" : "side"); fit(); }
    else if (k === "v" && W.alt && mode() !== "side") { const o = ["neu", "alt", "diff"]; setMode(o[(o.indexOf(mode()) + 1) % 3]); draw(); }
    else if (e.key === "ArrowRight") $("pcNext").click(); else if (e.key === "ArrowLeft") $("pcPrev").click();
  });
  /* BCF mit dem sichtbaren Bildausschnitt */
  $("pcBcf").onclick = async () => {
    const k = Math.min(1, 1600 / cv.width), cut = document.createElement("canvas"); cut.width = Math.round(cv.width * k); cut.height = Math.round(cv.height * k); cut.getContext("2d").drawImage(cv, 0, 0, cut.width, cut.height);
    const snap = cut.toDataURL("image/jpeg", .85), ol = oldLabel(), first = W.row && PROC.state(W.ctx.cfg, W.row).stages[0];
    const t = await BCFUI.open({ title: "Planvergleich: " + W.file.name + " (Seite " + W.n + ")", description: "Befund aus dem Versionsvergleich von «" + W.file.name + "», Seite " + W.n + "." + (ol ? "\nVerglichen mit: " + ol : "") + "\n\nIm Bild: blau = neu, orange = entfernt, grau = unverändert.\n\nBefund: ",
      assignedTo: first && first.persons[0] ? PROC.emailOf(first.persons[0]) : "", people: PROC.people(), intro: "Das Thema bekommt den aktuell sichtbaren Bildausschnitt des Vergleichs angehängt.", view: { bild: true, attach: guid => BCF.addViewpoint(guid, { camera: null, guids: [], snapshot: snap }) } });
    msg(t ? "BCF-Thema erstellt" + (t.hinweis ? " (" + t.hinweis + ")" : "") + "." : "Abgebrochen – kein Thema erstellt.");
  };
}

/* ---------- Prüfschritte ---------- */
let ctxReady = Promise.resolve();
const massgebend = () => !!(W.row && W.row.file && W.row.file.id === W.file.id && (!W.file.versionId || !W.row.file.versionId || W.row.file.versionId === W.file.versionId));
function tellOpener() { try { if (window.opener && !window.opener.closed) window.opener.postMessage({ src: "freigabe-pdf", fileId: W.file.id }, location.origin); } catch (e) { /* Hauptfenster geschlossen */ } }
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
  h += PROC.stepsHtml(p, fmtDate, []);
  if (p.status === "released") h += '<div class="hint"><b>Freigegeben.</b> Alle Stufen sind für diese Version abgeschlossen.</div>';
  if (p.status === "rejected") h += '<div class="warn"><b>Zurückgewiesen in «' + esc(cur.name) + '».</b> Die Prüfung beginnt neu, sobald eine neue Version hochgeladen ist.</div>';
  if (p.status === "unassigned") h += '<div class="warn"><b>Für «' + esc(cur.name) + '» ist niemand zugewiesen.</b> Zuweisung in der Übersicht «Prüfung &amp; Freigabe».</div>';
  for (const st of p.stages.slice(0, p.status === "released" ? p.stages.length : p.index + 1)) {
    const isCur = st === cur && p.status !== "released", list = isCur ? st.persons : Object.keys(st.votes); if (!list.length && !isCur) continue;
    h += '<h2>' + esc(st.name) + (isCur ? ' <span class="mut small">· aktuelle Stufe</span>' : '') + '</h2>' + (list.map(u => { const v = st.votes[u], c = v && v.content && v.content.kommentar;
      return '<div class="vote"><span><b>' + esc(u === me ? "Du" : PROC.nameOf(u)) + '</b>' + (v ? ' <span class="mut small">' + fmtTime(v.ts) + '</span>' : '') + '</span><span class="pill ' + (!v ? "p-n" : v.value === "nok" ? "p-bad" : v.value === "okb" ? "p-wait" : "p-ok") + '">' + (v ? PROC.VOTES[v.value] : "offen") + '</span>' + (c ? '<span class="c">' + esc(c) + '</span>' : '') + (v && v.content && v.content.ohne && v.content.ohne.length ? '<span class="c mut">Gemeldet ohne ' + esc(v.content.ohne.join(" und ")) + '</span>' : '') + '</div>'; }).join("") || '<p class="mut">Niemand zugewiesen.</p>');
  }
  const cm = new Map(); for (const x of PROC.cmpsOf(row.keys, row.fassungen)) cm.set(x.user, x);
  h += '<h2>Versionsvergleich</h2>' + ([...cm.values()].reverse().map(x => '<div class="vote"><span><b>' + esc(x.user === me ? "Du" : PROC.nameOf(x.user)) + '</b> <span class="mut small">' + fmtTime(x.ts) + '</span></span><span class="pill ' + (x.diff ? "p-wait" : "p-ok") + '">' + (x.diff ? x.diff + ' von ' + x.pages + ' Seiten mit Unterschieden' : 'keine Unterschiede') + '</span></div>').join("") || '<p class="mut">Noch niemand hat diese Fassung mit einer älteren verglichen.</p>');
  const canVote = p.status === "running" && cur.persons.includes(me) && massgebend();
  if (canVote) {
    const mine = cur.votes[me];
    h += '<div class="form"><b>Meine Prüfung · ' + esc(cur.name) + '</b>' + (mine ? ' <span class="mut">(bereits gemeldet, änderbar bis alle geprüft haben)</span>' : '') + '<div style="margin-top:6px">' +
      Object.entries(PROC.VOTES).map(([k, t]) => '<label><input type="radio" name="vote" value="' + k + '"' + (mine && mine.value === k ? " checked" : "") + '> ' + t + '</label>').join("") +
      '</div><textarea id="pComment" placeholder="Bemerkungen / Befunde (Pflicht bei «mit Bemerkungen» und «nicht i.O.»)">' + esc(mine && mine.content && mine.content.kommentar || "") + '</textarea>' +
      '<p id="pWhat" style="margin:6px 0 0">' + esc(PROC.voteHint(p, mine && mine.value)) + '</p>' +
      '<div class="btns"><button class="pri" id="pVote">Prüfung melden</button><span class="mut" id="pMsg"></span></div></div>';
  } else if (p.status === "running" && !cur.persons.includes(me)) h += '<p class="mut">Du bist in dieser Stufe nicht als prüfende Person eingetragen.</p>';
  box.innerHTML = h;
  const w = $("pWhat"); if (w) box.querySelectorAll("input[name=vote]").forEach(r => r.onchange = () => { w.textContent = PROC.voteHint(p, r.value); });
}
$("pp").addEventListener("click", async e => {
  const lk = e.target.closest("[data-note]"); if (lk) { e.preventDefault(); return PROC.showNote("Bemerkung · " + (lk.dataset.who || ""), lk.dataset.note); }
  const t = e.target.closest("button"); if (!t || t.id !== "pVote") return;
  const row = W.row, val = ($("pp").querySelector("input[name=vote]:checked") || {}).value, com = $("pComment").value.trim(), m = $("pMsg");
  if (!val) { m.textContent = "Bitte ein Ergebnis wählen."; return; }
  if (val !== "ok" && !com) { m.textContent = "Bitte eine Bemerkung bzw. den Befund eintragen."; return; }
  let ohne = [];
  if (W.versions && W.versions.older.length && !PROC.cmpsOf(row.keys, row.fassungen).some(c => c.user === TC.user.id)) { if (!await PROC.askNoCompare()) { m.textContent = "Nicht gemeldet."; return; } ohne = ["Versionsvergleich"]; }
  t.disabled = true; m.textContent = "Speichere…";
  try {
    const r = await PROC.vote(W.ctx.cfg, row, val, com, { extra: ohne.length ? { ohne } : null, askBcf: d => BCFUI.open(Object.assign(d, { people: PROC.people() })) });
    if (r.cancelled) { t.disabled = false; m.textContent = r.message; return; }
    await renderProc(r.message); tellOpener();
  } catch (err) { t.disabled = false; m.textContent = "Fehler: " + err.message; }
});

/* ---------- Start ---------- */
async function start() {
  try {
    $("pcTitle").textContent = W.file.name; document.title = "Planvergleich · " + W.file.name;
    wire(); resize();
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
