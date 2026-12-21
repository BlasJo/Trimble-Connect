/* Ein Fenster «Vor dem Melden»: alle offenen Punkte auf einmal, statt mehrerer Rückfragen nacheinander.
   VORMELDEN.frage({ titel, punkte: [{ text, detail }] }) → Promise<boolean>
     true  = «Trotzdem melden» (oder es gibt keinen Punkt: dann erscheint kein Fenster)
     false = «Abbrechen» (auch Escape)
   Braucht nur shared/style.css (Klassen bcfdlg, btns, pri, small, mut). */
"use strict";
const VORMELDEN = {
  esc(s) { return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); },
  frage(o) {
    o = o || {};
    const punkte = (o.punkte || []).map(p => (typeof p === "string" ? { text: p } : p)).filter(p => p && (p.text || p.detail)), esc = this.esc;
    if (!punkte.length) return Promise.resolve(true);
    return new Promise(res => {
      const d = document.createElement("dialog"); d.className = "bcfdlg vmdlg";
      d.innerHTML = '<h2 style="margin-top:0">' + esc(o.titel || "Vor dem Melden") + '</h2>' +
        '<p class="small">' + (punkte.length === 1 ? "Ein Punkt ist noch offen:" : punkte.length + " Punkte sind noch offen:") + '</p>' +
        '<ul class="vmlist">' + punkte.map(p => '<li><b>' + esc(p.text || "") + '</b>' + (p.detail ? '<div class="small mut">' + esc(p.detail).replace(/\n/g, "<br>") + '</div>' : '') + '</li>').join("") + '</ul>' +
        '<p class="small mut">Wenn du trotzdem meldest, wird das bei deiner Prüfung im Verlauf vermerkt.</p>' +
        '<div class="btns"><button class="pri" id="vmOk">Trotzdem melden</button><button id="vmNo">Abbrechen</button></div>';
      document.body.appendChild(d);
      let fertig = false;
      const done = v => { if (fertig) return; fertig = true; try { d.close(); } catch (e) { /* schon zu */ } d.remove(); res(v); };
      d.querySelector("#vmOk").onclick = () => done(true);
      d.querySelector("#vmNo").onclick = () => done(false);
      d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
      d.showModal(); d.querySelector("#vmNo").focus();
    });
  }
};
