/* Fenster zum Ausarbeiten eines BCF-Themas. Es wird nie ohne Bestätigung ein Thema erstellt. */
"use strict";
const BCFUI = {
  /* d: { title, description, assignedTo (E-Mail), dueDays, intro, people [{email, name}], view: { count, attach(topicGuid, mitBauteilen) } }
     Ergebnis: erstelltes Thema ({guid, title, hinweis}) oder null bei Abbruch */
  async open(d) {
    const esc = TC.esc, dlg = document.createElement("dialog"); dlg.className = "bcfdlg";
    let ext = {}; try { ext = await BCF.extensions() || {}; } catch (e) { ext = {}; }
    const opts = (list, cur, none) => (none ? '<option value="">' + none + '</option>' : "") + (list || []).map(x => '<option' + (x === cur ? " selected" : "") + '>' + esc(x) + '</option>').join("");
    const type = BCF.pick(ext.topic_type, /issue|fehler|fault|problem|mangel/i), stat = BCF.pick(ext.topic_status, /^(open|offen|new|neu)/i), prio = BCF.pick(ext.priority, /normal|mittel|medium/i);
    const due = new Date(Date.now() + (d.dueDays || 7) * 864e5).toISOString().slice(0, 10);
    const people = (d.people || []).filter(p => p.email);
    dlg.innerHTML = '<form method="dialog"><h2 style="margin-top:0">BCF-Thema erstellen</h2>' + (d.intro ? '<p class="mut small">' + esc(d.intro) + '</p>' : '') +
      '<label class="f">Titel<input class="txt" id="bcT" maxlength="250"></label>' +
      '<label class="f">Beschreibung<textarea id="bcD" rows="9"></textarea></label>' +
      '<div class="grid2"><label class="f">Zugewiesen an<select id="bcA"><option value="">– niemand –</option>' + people.map(p => '<option value="' + esc(p.email) + '"' + (p.email === d.assignedTo ? " selected" : "") + '>' + esc(p.name) + '</option>').join("") + '</select></label>' +
      '<label class="f">Fällig am<input class="txt" type="date" id="bcDue" value="' + due + '"></label>' +
      '<label class="f">Typ<select id="bcTy">' + opts(ext.topic_type, type, "– Standard –") + '</select></label>' +
      '<label class="f">Priorität<select id="bcP">' + opts(ext.priority, prio, "– keine –") + '</select></label>' +
      '<label class="f">Status<select id="bcS">' + opts(ext.topic_status, stat, "– Standard –") + '</select></label></div>' +
      (d.view ? '<div class="chk small"><input type="checkbox" id="bcV" checked><label for="bcV">Aktuelle Ansicht mit Bild anhängen</label></div>' +
        '<div class="chk small"><input type="checkbox" id="bcC" checked><label for="bcC">' + (d.view.count ? d.view.count + " Bauteile anhängen" : "Im Viewer ausgewählte Bauteile anhängen") + '</label></div>' : '') +
      '<div class="btns"><button type="button" class="pri" id="bcOk">Thema erstellen</button><button type="button" id="bcNo">Abbrechen</button><span class="mut small" id="bcMsg"></span></div></form>';
    document.body.appendChild(dlg);
    const q = id => dlg.querySelector("#" + id);
    q("bcT").value = d.title || ""; q("bcD").value = d.description || "";
    return new Promise(res => {
      const done = v => { dlg.close(); dlg.remove(); res(v); };
      q("bcNo").onclick = () => done(null);
      dlg.addEventListener("cancel", e => { e.preventDefault(); done(null); });
      q("bcOk").onclick = async () => {
        const title = q("bcT").value.trim(); if (!title) { q("bcMsg").textContent = "Bitte einen Titel eintragen."; return; }
        q("bcOk").disabled = true; q("bcMsg").textContent = "Erstelle Thema…";
        try {
          const t = await BCF.createTopic({ title, description: q("bcD").value, assignedTo: q("bcA").value, dueDate: q("bcDue").value ? new Date(q("bcDue").value + "T12:00:00").toISOString() : null,
            topicType: q("bcTy").value, topicStatus: q("bcS").value, priority: q("bcP").value });
          let hinweis = t._hinweis || "";
          if (d.view && (q("bcV").checked || q("bcC").checked)) {
            q("bcMsg").textContent = "Hänge Ansicht an…";
            try { await d.view.attach(t.guid, { ansicht: q("bcV").checked, bauteile: q("bcC").checked }); hinweis += (hinweis ? "; " : "") + "mit Ansicht"; }
            catch (e) { hinweis += (hinweis ? "; " : "") + "ohne Ansicht: " + String(e.message).slice(0, 80); }
          }
          done({ guid: t.guid, title: t.title || title, hinweis });
        } catch (e) { q("bcOk").disabled = false; q("bcMsg").textContent = "Fehler: " + ((e && e.message) || e); }
      };
      dlg.showModal(); q("bcT").focus();
    });
  }
};
