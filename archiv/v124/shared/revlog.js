/* Revisionsvergleich im Verlauf: schlanker Eintrag im Protokoll, wenn die prüfende Person den Vergleich im 3D-Viewer ausgeführt hat
   und danach ihre Prüfung meldet oder eine Prüfung abschliesst (gleiches Muster wie Farbansichten «sv» und IDS «ids»).
   Braucht: project/process.js (PROC).
   Ereignis:  Typ «rev», Stufe «rev», Wert «n<neu>a<geändert Attribute>g<geändert Geometrie>u<nur GUID neu>d<gelöscht>z<über die Geometrie zugeordnet>»
   Inhalt:    { datei, verglichenMit, versionId, revisionAlt, revisionNeu, mitGeometrie, toleranzMm, zahlen: {...} } */
"use strict";
const REVLOG = {
  TYPE: "rev",
  /* Zahlen aus dem Ergebnis des Vergleichs (V.rev in viewer/app.js) */
  zahlen(rev) {
    const g = !!rev.withGeo;
    return { neu: rev.neu.length, attribute: rev.chg.length, geometrie: g ? rev.geo.length : 0, nurGuid: g ? rev.guid.length : 0, geloescht: rev.del.length, unveraendert: rev.kept.length, ueberGeometrie: g ? (rev.guidMap || []).length : 0 };
  },
  value(z) { return "n" + z.neu + "a" + z.attribute + "g" + z.geometrie + "u" + z.nurGuid + "d" + z.geloescht + "z" + z.ueberGeometrie; },
  parse(v) { const m = /^n(\d+)a(\d+)g(\d+)u(\d+)d(\d+)z(\d+)$/.exec(String(v || "")); return m ? { neu: +m[1], attribute: +m[2], geometrie: +m[3], nurGuid: +m[4], geloescht: +m[5], ueberGeometrie: +m[6] } : null; },
  eintraege(keys, fassungen) { return PROC.events.filter(e => e.type === this.TYPE && keys.includes(e.fileId) && fassungen.includes(e.versionId)); },
  /* Schreibt den Eintrag, wenn dieselbe Person denselben Vergleich (gleiche ältere Version, gleiche Zahlen, gleiche Toleranz) noch nicht festgehalten hat.
     o = { key, fassung, keys, fassungen, datei, revisionNeu }. Liefert das Ereignis oder null. */
  async schreibe(rev, o) {
    if (!rev || !o || !o.key) return null;
    const z = this.zahlen(rev), value = this.value(z), alt = rev.old || {}, tol = rev.withGeo ? rev.tol : null;
    for (const e of this.eintraege(o.keys || [o.key], o.fassungen || [o.fassung]).filter(e => e.user === TC.user.id && e.value === value)) {
      const c = await PROC.content(e); if ((c.versionId || "") === (alt.versionId || "") && (c.toleranzMm ?? null) === tol) return null;
    }
    return PROC.write({ fileId: o.key, versionId: o.fassung, stage: "rev", type: this.TYPE, value }, { datei: o.datei, verglichenMit: alt.revision ? "Version " + VNR(alt.revision) : "frühere Version", versionId: alt.versionId || "",
      revisionAlt: alt.revision || null, revisionNeu: o.revisionNeu || null, mitGeometrie: !!rev.withGeo, toleranzMm: tol, zahlen: z });
  },
  /* Klartext für den Verlauf (Projekt-Extension): [Was, Ergebnis, Bemerkung] */
  logLine(e) {
    const c = e.content || {}, z = this.parse(e.value) || c.zahlen || null, geo = c.mitGeometrie !== false && (c.mitGeometrie || (z && (z.geometrie || z.nurGuid || z.ueberGeometrie)));
    const n = z && (z.ueberGeometrie ?? 0);
    return ["Revisionsvergleich ausgeführt", z ? z.neu + " neu · " + z.attribute + " geändert (Attribute)" + (geo ? " · " + z.geometrie + " geändert (Geometrie) · " + z.nurGuid + " nur GUID neu" : "") + " · " + z.geloescht + " gelöscht" : "",
      [c.verglichenMit ? "verglichen mit " + c.verglichenMit : "", geo ? "Geometrie verglichen" + (c.toleranzMm ? ", Toleranz " + c.toleranzMm + " mm" : "") : "ohne Geometrievergleich", geo && z ? (n === 1 ? "1 Bauteil" : n + " Bauteile") + " nur über die Geometrie zugeordnet" : ""].filter(Boolean).join(" · ")];
  }
};
