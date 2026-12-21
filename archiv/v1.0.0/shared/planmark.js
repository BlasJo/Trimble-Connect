/* Bemerkungen auf Plänen (PDF): Speicherung getrennt vom Plan – nie in der PDF-Datei.
   Je Dokument und Fassung eine JSON-Datei in «00_BS-Extensions/Prüfung und Freigabe/Bemerkungen»:
   bem.<Schlüssel des Dokuments>.<Fassung>.json
   { version, key, fassung, datei, massstab: { n, user, mod } | null, marks: [ … ] }
   Eine Bemerkung: { id, nr, typ: punkt | wolke | pfeil | text | mass, seite, x, y, x2, y2, g, text, user, name, ts, mod, stand: offen | erledigt, erledigtVon, erledigtAm }
   x, y, x2, y2 sind Anteile der Seitenbreite bzw. -höhe (0 … 1) und damit unabhängig vom Zoom; g = Schriftgrösse als Anteil der Seitenbreite (nur Text).
   Gelöschte Bemerkungen bleiben als Vermerk { id, nr, geloescht: true, mod } stehen, damit sie beim Zusammenführen nicht wieder auftauchen.
   Ein Mass (typ «mass») ist ein Hilfsmittel und hat keinen Stand; es zählt nicht als offene Bemerkung.
   Antworten zu einer Bemerkung: antworten: [ { id, user, name, ts, mod, text } ]; eine gelöschte Antwort bleibt als { id, user, ts, mod, geloescht: true } stehen.
   Bemerkungen früherer Fassungen bleiben in ihrer eigenen Datei. Wird eine dort in einer neueren Version abgehakt, steht bei ihr
   behobenIn: { fassung, version } (zusammen mit stand «erledigt») oder uebernommen: { fassung, id, von, am, version }; die übernommene, neue Bemerkung trägt aus: { fassung, id, nr, version }.
   Auf oberster Ebene stehen wenn bekannt tcVersionId und revision der Datei in Trimble Connect (für den Vermerk «aus Version n»). */
"use strict";
const PLANMARK = {
  FOLDER: "Bemerkungen",
  FARBEN: ["#D0021B", "#1C4F86", "#8E24AA", "#C25400", "#00838F", "#6D4C41", "#AD1457", "#455A64"], OK: "#2E7D32",
  _id: {}, _w: {},

  sauber(s) { return String(s == null ? "" : s).replace(/[^A-Za-z0-9_-]/g, "_"); },
  name(row) { return "bem." + this.sauber(row.key) + "." + this.sauber(row.fassung) + ".json"; },
  leer(row) { return { version: 1, key: row.key, fassung: row.fassung, datei: row.datei || "", massstab: null, marks: [] }; },
  neueId(user) { return String(user || "x").replace(/[^A-Za-z0-9]/g, "").slice(-8) + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); },

  /* Sichtbare Bemerkungen (ohne Gelöschte); offen = noch nicht erledigt, ohne Masse */
  liste(data) { return ((data && data.marks) || []).filter(m => !m.geloescht); },
  istOffen(m) { return !m.geloescht && m.typ !== "mass" && m.stand !== "erledigt"; },
  /* Bemerkung einer früheren Fassung, die in der neuen Version noch abzuhaken ist */
  istAltOffen(m) { return this.istOffen(m) && !m.uebernommen; },
  antworten(m) { return ((m && m.antworten) || []).filter(a => a && !a.geloescht); },
  anzahlOffen(data, user) { return this.liste(data).filter(m => this.istOffen(m) && (!user || m.user === user)).length; },
  /* Farbe je Person: in der Reihenfolge, in der die Personen ihre erste Bemerkung angebracht haben (bei allen gleich) */
  farben(data) {
    const out = {}; let i = 0;
    for (const m of ((data && data.marks) || []).slice().sort((a, b) => (a.ts || 0) - (b.ts || 0) || (a.id < b.id ? -1 : 1))) if (m.user && !out[m.user]) out[m.user] = this.FARBEN[i++ % this.FARBEN.length];
    return out;
  },
  /* Länge einer gemessenen Strecke in Metern: Seitenmasse in PDF-Punkten (1/72 Zoll), Massstab 1:n. Ohne Massstab null. */
  laenge(m, pw, ph, data) {
    const n = data && data.massstab && data.massstab.n; if (!(n > 0)) return null;
    return Math.hypot((m.x2 - m.x) * pw, (m.y2 - m.y) * ph) / 72 * 0.0254 * n;
  },
  /* «1:50», «1 : 50», «50» → 50; sonst null */
  massstabZahl(t) { const m = /^\s*(?:1\s*[:\/]\s*)?(\d+(?:[.,]\d+)?)\s*$/.exec(String(t || "")), n = m ? parseFloat(m[1].replace(",", ".")) : 0; return n > 0 ? n : null; },

  norm(row, d) {
    const out = Object.assign(this.leer(row), d && typeof d === "object" ? d : {});
    out.marks = Array.isArray(out.marks) ? out.marks.filter(m => m && m.id) : [];
    return out;
  },

  /* Aktuellen Stand lesen. Gibt es die Datei noch nicht, kommt ein leerer Stand zurück. */
  async load(row) {
    const name = this.name(row); let id = this._id[name];
    if (!id) {
      const f = await TC.dataSub([this.FOLDER], false); if (!f) return this.leer(row);
      const hit = (await TC.items(f.id) || []).find(i => i.type !== "FOLDER" && i.name === name); if (!hit) return this.leer(row);
      id = this._id[name] = hit.id;
    }
    const res = await fetch(await TC.downloadUrl(id)); if (!res.ok) throw new Error("Download HTTP " + res.status);
    let d; try { d = JSON.parse(await res.text()); } catch (e) { throw new Error("Die Datei «" + name + "» mit den Bemerkungen ist nicht lesbar."); }
    return this.norm(row, d);
  },

  /* Zwei Stände zusammenführen: je Bemerkung (ID) gewinnt der neuere Zeitstempel «mod»; bei Gleichstand der gespeicherte Stand.
     Haben zwei Personen gleichzeitig dieselbe Nummer vergeben, bekommt die später angelegte Bemerkung die nächste freie Nummer. */
  merge(lokal, fern) {
    lokal = lokal || {}; fern = fern || {};
    const out = Object.assign({}, lokal, fern), by = new Map();
    for (const m of fern.marks || []) by.set(m.id, m);
    for (const m of lokal.marks || []) {
      const o = by.get(m.id); let w = !o || (m.mod || 0) > (o.mod || 0) ? m : o;
      /* Antworten beider Stände vereinen (je Antwort-ID gewinnt der neuere «mod»), damit zwei Personen sich nicht überschreiben */
      if (o && !w.geloescht && ((m.antworten && m.antworten.length) || (o.antworten && o.antworten.length))) {
        const ab = new Map(); for (const a of o.antworten || []) if (a && a.id) ab.set(a.id, a);
        for (const a of m.antworten || []) { if (!a || !a.id) continue; const x = ab.get(a.id); if (!x || (a.mod || 0) > (x.mod || 0)) ab.set(a.id, a); }
        w = Object.assign({}, w, { antworten: [...ab.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0) || (a.id < b.id ? -1 : 1)) });
      }
      by.set(m.id, w);
    }
    const list = [...by.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0) || (a.id < b.id ? -1 : 1)), seen = new Set();
    let max = Math.max(0, ...list.map(m => m.nr || 0));
    out.marks = list.map(m => { if (m.nr && !seen.has(m.nr)) { seen.add(m.nr); return m; } const c = Object.assign({}, m, { nr: ++max }); seen.add(c.nr); return c; });
    const a = lokal.massstab, b = fern.massstab; out.massstab = a && (!b || (a.mod || 0) > (b.mod || 0)) ? a : (b || null);
    return out;
  },

  /* Speichern: zuerst den gespeicherten Stand neu lesen und zusammenführen, damit zwei Personen sich nicht überschreiben. Ergebnis: der zusammengeführte Stand. */
  async save(row, data) {
    const neu = this.merge(data, await this.load(row)); neu.version = 1; neu.key = row.key; neu.fassung = row.fassung; neu.datei = row.datei || neu.datei || "";
    const f = await TC.dataSub([this.FOLDER], true);
    try { await TC.uploadText(f.id, this.name(row), JSON.stringify(neu, null, 1)); }
    catch (e) {
      if ((TC.istStatus && TC.istStatus(e, 403)) || /^HTTP 403/.test(String(e && e.message))) throw new Error("Trimble Connect hat das Speichern im Ordner «" + TC.DATA_PATH + "/" + this.FOLDER + "» abgelehnt. Meist fehlt dem Konto das Schreibrecht in diesem Ordner.");
      throw e;
    }
    return neu;
  },

  /* Entprellt speichern: «holen» liefert den Stand im Moment des Speicherns, «fertig(fehler, stand)» meldet das Ergebnis. Speicherungen laufen nacheinander. */
  speichernBald(row, holen, fertig, ms) {
    const k = this.name(row), w = this._w[k] || (this._w[k] = { t: 0, lauf: Promise.resolve(), n: 0, wartet: false });
    clearTimeout(w.t); w.wartet = true;
    w.t = setTimeout(() => {
      w.wartet = false; w.n++;
      w.lauf = w.lauf.then(() => this.save(row, holen())).then(d => { w.n--; if (fertig) fertig(null, d); }, e => { w.n--; if (fertig) fertig(e); });
    }, ms == null ? 1000 : ms);
  },
  ungespeichert(row) { const w = this._w[this.name(row)]; return !!w && (w.wartet || w.n > 0); },

  /* Bemerkungsdateien der anderen (früheren) Fassungen desselben Dokuments: [{ row: { key, fassung, datei }, data }].
     Erkannt am Dateinamen «bem.<Schlüssel>.<andere Fassung>.json»; «row» dient zum Speichern in genau dieser Datei. */
  async fruehere(row) {
    const f = await TC.dataSub([this.FOLDER], false); if (!f) return [];
    const pre = "bem." + this.sauber(row.key) + ".", cur = this.name(row), out = [];
    for (const i of await TC.items(f.id) || []) {
      if (i.type === "FOLDER" || i.name === cur || i.name.slice(0, pre.length) !== pre || !/\.json$/.test(i.name)) continue;
      const fs = i.name.slice(pre.length, -5); this._id[i.name] = i.id;
      try { const d = await this.load({ key: row.key, fassung: fs, datei: row.datei }); out.push({ row: { key: row.key, fassung: this.sauber(d.fassung) === fs ? d.fassung : fs, datei: d.datei || row.datei || "" }, data: d }); }
      catch (e) { console.warn("Frühere Bemerkungen", i.name, e); }
    }
    return out;
  },

  /* Anzahl offener Bemerkungen der aktuellen Fassung eines Dokuments (für den Hinweis beim Abgeben) */
  async offen(row) {
    if (!row || !row.key || !row.fassung) return 0;
    return this.anzahlOffen(await this.load(row));
  }
};
