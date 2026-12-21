/* Fenster zum Ausarbeiten eines BCF-Themas. Es wird nie ohne Bestätigung ein Thema erstellt. */
"use strict";
const BCFUI = {
  /* d: { title, description, assignedTo (E-Mail), dueDays, intro, people [{email, name}], view: { count, attach(topicGuid, was) } }
     view.bild = true: nur ein Bild (kein 3D); view.label = eigener Text am Haken; view.wahl = [{ key, label, checked }] zusätzliche Haken – attach erhält sie als was.wahl[key].
     Gibt attach { hinweis: "…" } zurück, steht dieser Text im Hinweis anstelle von «mit Ansicht».
     Ergebnis: erstelltes Thema ({guid, title, hinweis}) oder null bei Abbruch */
  async open(d) {
    const esc = TC.esc, dlg = document.createElement("dialog"); dlg.className = "bcfdlg";
    let ext = {}; try { ext = await BCF.extensions() || {}; } catch (e) { ext = {}; }
    const opts = (list, cur, none) => (none ? '<option value="">' + none + '</option>' : "") + (list || []).map(x => '<option value="' + esc(x) + '"' + (x === cur ? " selected" : "") + '>' + esc(BCF.label(x)) + '</option>').join(""); // Anzeige deutsch, gesendet wird der Wert aus dem Projekt
    const type = BCF.pick(ext.topic_type, /issue|fehler|fault|problem|mangel/i), stat = BCF.pick(ext.topic_status, /^(open|offen|new|neu)/i), prio = BCF.pick(ext.priority, /normal|mittel|medium/i);
    const due = new Date(Date.now() + (d.dueDays || 7) * 864e5).toISOString().slice(0, 10);
    const people = (d.people || []).filter(p => p.email);
    dlg.innerHTML = '<form method="dialog"><h2 style="margin-top:0">BCF erstellen</h2>' + (d.intro ? '<p class="mut small">' + esc(d.intro) + '</p>' : '') +
      '<label class="f">Titel<input class="txt" id="bcT" maxlength="250"></label>' +
      '<label class="f">Beschreibung<textarea id="bcD" rows="9"></textarea></label><div class="small mut" id="bcLen" style="margin:-4px 0 6px;text-align:right"></div>' +
      '<div class="grid2"><label class="f">Zugewiesen an<select id="bcA"><option value="">– niemand –</option>' + people.map(p => '<option value="' + esc(p.email) + '"' + (p.email === d.assignedTo ? " selected" : "") + '>' + esc(p.name) + '</option>').join("") + '</select></label>' +
      '<label class="f">Fällig am<input class="txt" type="date" id="bcDue" value="' + due + '"></label>' +
      '<label class="f">Art<select id="bcTy">' + opts(ext.topic_type, type, "– Standard –") + '</select></label>' +
      '<label class="f">Priorität<select id="bcP">' + opts(ext.priority, prio, "– keine –") + '</select></label>' +
      '<label class="f">Status<select id="bcS">' + opts(ext.topic_status, stat, "– Standard –") + '</select></label></div>' +
      (d.view && d.view.bild ? '<div class="chk small"><input type="checkbox" id="bcV" checked><label for="bcV">' + esc(d.view.label || "Bildausschnitt anhängen") + '</label></div>' + (d.view.wahl || []).map((w, i) => '<div class="chk small"><input type="checkbox" id="bcW' + i + '"' + (w.checked ? " checked" : "") + '><label for="bcW' + i + '">' + esc(w.label) + '</label></div>').join("") : d.view ? '<div class="chk small"><input type="checkbox" id="bcV" checked><label for="bcV">Aktuelle Ansicht mit Bild anhängen</label></div>' +
        '<div class="chk small"><input type="checkbox" id="bcC" checked><label for="bcC">' + (d.view.count ? PLUR(d.view.count + " Bauteile anhängen") : "Im Viewer ausgewählte Bauteile anhängen") + '</label></div>' : '') +
      '<div class="btns"><button type="button" class="pri" id="bcOk">BCF erstellen</button><button type="button" id="bcNo">Abbrechen</button><span class="mut small" id="bcMsg"></span></div></form>';
    document.body.appendChild(dlg);
    const q = id => dlg.querySelector("#" + id);
    /* Trimble Connect nimmt höchstens 2048 Zeichen Beschreibung an: Vorschlag an Zeilengrenzen kürzen, Länge anzeigen, zu langen Text nicht senden */
    const MAXD = 2048, NOTE = "\n… (gekürzt – die Beschreibung darf höchstens " + MAXD + " Zeichen haben)";
    let text = String(d.description || "");
    if (text.length > MAXD) { const cut = text.slice(0, MAXD - NOTE.length), nl = cut.lastIndexOf("\n"); text = (nl > MAXD / 2 ? cut.slice(0, nl) : cut) + NOTE; }
    q("bcT").value = d.title || ""; q("bcD").value = text;
    const len = () => { const n = q("bcD").value.length, over = n > MAXD; q("bcLen").textContent = n + " / " + MAXD + " Zeichen" + (over ? " – bitte um " + (n - MAXD) + " Zeichen kürzen" : ""); q("bcLen").style.color = over ? "var(--bad)" : ""; return !over; };
    q("bcD").addEventListener("input", len); len();
    return new Promise(res => {
      const done = v => { dlg.close(); dlg.remove(); res(v); };
      q("bcNo").onclick = () => done(null);
      dlg.addEventListener("cancel", e => { e.preventDefault(); done(null); });
      q("bcOk").onclick = async () => {
        const title = q("bcT").value.trim(); PFLICHT(q("bcMsg")); if (!title) { PFLICHT(q("bcMsg"), "Bitte einen Titel eintragen.", q("bcT")); return; }
        if (!len()) { PFLICHT(q("bcMsg"), "Die Beschreibung ist zu lang (höchstens " + MAXD + " Zeichen). Bitte kürzen.", q("bcD")); return; }
        q("bcOk").disabled = true; q("bcMsg").textContent = "Erstelle Thema…";
        try {
          const t = await BCF.createTopic({ title, description: q("bcD").value, assignedTo: q("bcA").value, dueDate: q("bcDue").value ? new Date(q("bcDue").value + "T12:00:00").toISOString() : null,
            topicType: q("bcTy").value, topicStatus: q("bcS").value, priority: q("bcP").value });
          let hinweis = t._hinweis || "";
          const bcC = q("bcC") || { checked: false };
          if (d.view && (q("bcV").checked || bcC.checked)) {
            q("bcMsg").textContent = "Hänge Ansicht an…";
            const wahl = {}; (d.view.wahl || []).forEach((w, i) => { const el = q("bcW" + i); wahl[w.key] = !!(el && el.checked); });
            try { const r = await d.view.attach(t.guid, { ansicht: q("bcV").checked, bauteile: bcC.checked, wahl }); hinweis += (hinweis ? "; " : "") + (r && typeof r === "object" && typeof r.hinweis === "string" && r.hinweis ? r.hinweis : "mit Ansicht"); }
            catch (e) { hinweis += (hinweis ? "; " : "") + "ohne Ansicht: " + String(e.message).slice(0, 80); }
          }
          done({ guid: t.guid, title: t.title || title, hinweis });
        } catch (e) { q("bcOk").disabled = false; q("bcMsg").textContent = e && e.stoerung ? e.message + " Deine Angaben bleiben stehen." : "Fehler: " + ((e && e.message) || e); }
      };
      dlg.showModal(); q("bcT").focus();
    });
  }
};
