/* ZIP-Schreiber für das Werkzeug «Projektübernahme» – ohne Bibliothek, wird von build.sh eingebettet.
   - Einträge werden nacheinander geschrieben und stückweise gelesen (8 MB): auch sehr grosse Dateien brauchen wenig Speicher.
   - Ohne Komprimierung («store») oder mit Deflate über CompressionStream("deflate-raw"), falls der Browser es kann.
   - ZIP64 automatisch: Datei oder Archiv > 4 GB, mehr als 65 535 Einträge.
   - Dateinamen in UTF-8 (Bit 11), Datum = Änderungsdatum der Quelle (DOS-Zeit lokal, dazu genau in UTC im Feld 0x5455).
   - CRC-32 selbst berechnet (Slicing-by-8).
   Senken: «PlatteSenke» schreibt in eine Datei auf der Festplatte (showSaveFilePicker), «BlobSenke» baut im Browser einen Blob
   zum Herunterladen; Dateien ohne Komprimierung werden dort nur als Verweis auf die Originaldatei eingefügt (kein Kopieren in den Speicher). */
const ZIP = (() => {
  "use strict";
  /* ---- CRC-32 ---- */
  const T = new Int32Array(256 * 8);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c; }
  for (let n = 0; n < 256; n++) { let c = T[n]; for (let s = 1; s < 8; s++) { c = T[c & 255] ^ (c >>> 8); T[s * 256 + n] = c; } }
  function crc32(crc, d) {
    let c = ~crc, i = 0; const n = d.length;
    for (; i + 8 <= n; i += 8) {
      c ^= d[i] | d[i + 1] << 8 | d[i + 2] << 16 | d[i + 3] << 24;
      c = T[1792 + (c & 255)] ^ T[1536 + ((c >>> 8) & 255)] ^ T[1280 + ((c >>> 16) & 255)] ^ T[1024 + (c >>> 24)] ^ T[768 + d[i + 4]] ^ T[512 + d[i + 5]] ^ T[256 + d[i + 6]] ^ T[d[i + 7]];
    }
    for (; i < n; i++) c = T[(c ^ d[i]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  }
  /* ---- Grenzen (für Tests verkleinerbar) ---- */
  const GRENZE = { z64: 0xFFFFFFFF, n: 0xFFFF };
  const STUECK = 8 << 20;
  const enc = new TextEncoder();
  const u64 = (v, o, x) => { v.setUint32(o, x % 4294967296, true); v.setUint32(o + 4, Math.floor(x / 4294967296), true); };
  function dos(t) {
    let d = new Date(t);
    if (!(d.getFullYear() >= 1980)) d = new Date(1980, 0, 1); else if (d.getFullYear() > 2107) d = new Date(2107, 11, 31, 23, 59, 58);
    return { zeit: d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, datum: (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate() };
  }
  async function lies(blob, pos, n) {
    const b = blob.slice(pos, pos + n);
    if (b.arrayBuffer) return new Uint8Array(await b.arrayBuffer());
    return new Uint8Array(await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsArrayBuffer(b); }));
  }
  const kannDeflate = (() => { try { new CompressionStream("deflate-raw"); return true; } catch (e) { return false; } })();
  class Abbruch extends Error { constructor() { super("abgebrochen"); this.abbruch = true; } }

  class Schreiber {
    constructor(senke) { this.s = senke; this.pos = 0; this.cd = []; }
    /* Ein Eintrag. datei: File/Blob (size, slice). beiStueck(Uint8Array) erhält die gelesenen Daten (Prüfsumme, Fortschritt).
       Ist die Datei nicht lesbar, wird der Eintrag zurückgenommen und der Fehler weitergegeben – das Archiv bleibt gültig. */
    async eintrag({ name, datum, datei, deflate, beiStueck, abbruch }) {
      name = String(name).normalize("NFC").replace(/\\/g, "/").replace(/^\/+/, "");
      const nb = enc.encode(name), size = datei.size, t = datum != null ? datum : (datei.lastModified || Date.now()), dd = dos(t);
      deflate = !!deflate && kannDeflate && size > 0 && size < GRENZE.z64 / 2;
      const erst = size ? await lies(datei, 0, Math.min(size, STUECK)) : new Uint8Array(0); /* vor dem Kopf: nicht lesbar = nichts geschrieben */
      const z64 = size >= GRENZE.z64, x64 = z64 ? 20 : 0, xl = x64 + 9;
      const kopf = new Uint8Array(30 + nb.length + xl), v = new DataView(kopf.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, z64 ? 45 : 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, deflate ? 8 : 0, true);
      v.setUint16(10, dd.zeit, true); v.setUint16(12, dd.datum, true);
      if (z64) { v.setUint32(18, 0xFFFFFFFF, true); v.setUint32(22, 0xFFFFFFFF, true); }
      v.setUint16(26, nb.length, true); v.setUint16(28, xl, true); kopf.set(nb, 30);
      let o = 30 + nb.length;
      if (z64) { v.setUint16(o, 1, true); v.setUint16(o + 2, 16, true); o += 20; }
      v.setUint16(o, 0x5455, true); v.setUint16(o + 2, 5, true); v.setUint8(o + 4, 1); v.setUint32(o + 5, Math.max(0, Math.floor(t / 1000)) >>> 0, true);
      const start = this.pos;
      await this.s.schreib(kopf); this.pos += kopf.length;
      let crc = 0, csize = 0, gelesen = 0;
      const stuecke = async function* () {
        for (let p = 0; p < size;) {
          if (abbruch && abbruch()) throw new Abbruch();
          const d = p === 0 ? erst : await lies(datei, p, Math.min(STUECK, size - p));
          if (!d.length) throw new Error("Datei ist kürzer als erwartet (während des Lesens geändert?)");
          crc = crc32(crc, d); gelesen += d.length; if (beiStueck) beiStueck(d); p += d.length;
          yield d;
        }
      };
      try {
        if (!deflate) {
          if (this.s.lazy) { for await (const d of stuecke()) void d; await this.s.schreib(datei); }
          else for await (const d of stuecke()) await this.s.schreib(d);
          csize = gelesen;
        } else {
          const cs = new CompressionStream("deflate-raw"), w = cs.writable.getWriter(), r = cs.readable.getReader();
          const pumpe = (async () => { for (;;) { const { done, value } = await r.read(); if (done) return; csize += value.length; await this.s.schreib(value); } })();
          pumpe.catch(() => {});
          try { for await (const d of stuecke()) await w.write(d); await w.close(); }
          catch (e) { try { await w.abort(e); } catch (e2) { /* schon zu */ } await pumpe.catch(() => {}); throw e; }
          await pumpe;
        }
        if (gelesen !== size) throw new Error("Grösse hat sich während des Lesens geändert");
      } catch (e) { await this.s.kuerze(start); this.pos = start; throw e; }
      this.pos += csize;
      /* Prüfsumme und Grössen in den Kopf nachtragen */
      const n = new Uint8Array(12), nv = new DataView(n.buffer);
      nv.setUint32(0, crc, true);
      if (z64) { await this.s.flick(start + 14, n.subarray(0, 4)); const g = new Uint8Array(16), gv = new DataView(g.buffer); u64(gv, 0, size); u64(gv, 8, csize); await this.s.flick(start + 30 + nb.length + 4, g); }
      else { nv.setUint32(4, csize, true); nv.setUint32(8, size, true); await this.s.flick(start + 14, n); }
      this.cd.push({ nb, crc, csize, size, start, dd, t, methode: deflate ? 8 : 0, z64 });
      return { crc, csize, size, start };
    }
    /* Inhaltsverzeichnis und Abschluss schreiben */
    async fertig() {
      const G = GRENZE.z64, cdStart = this.pos, teile = []; let laenge = 0;
      for (const e of this.cd) {
        const f = [e.size >= G ? e.size : null, e.csize >= G ? e.csize : null, e.start >= G ? e.start : null].filter(x => x !== null);
        const x64 = f.length ? 4 + 8 * f.length : 0, z = x64 || e.z64;
        const b = new Uint8Array(46 + e.nb.length + x64 + 9), v = new DataView(b.buffer);
        v.setUint32(0, 0x02014b50, true); v.setUint16(4, z ? 45 : 20, true); v.setUint16(6, z ? 45 : 20, true); v.setUint16(8, 0x0800, true); v.setUint16(10, e.methode, true);
        v.setUint16(12, e.dd.zeit, true); v.setUint16(14, e.dd.datum, true); v.setUint32(16, e.crc, true);
        v.setUint32(20, e.csize >= G ? 0xFFFFFFFF : e.csize, true); v.setUint32(24, e.size >= G ? 0xFFFFFFFF : e.size, true);
        v.setUint16(28, e.nb.length, true); v.setUint16(30, x64 + 9, true); v.setUint32(42, e.start >= G ? 0xFFFFFFFF : e.start, true);
        b.set(e.nb, 46); let o = 46 + e.nb.length;
        if (x64) { v.setUint16(o, 1, true); v.setUint16(o + 2, 8 * f.length, true); f.forEach((x, i) => u64(v, o + 4 + 8 * i, x)); o += x64; }
        v.setUint16(o, 0x5455, true); v.setUint16(o + 2, 5, true); v.setUint8(o + 4, 1); v.setUint32(o + 5, Math.max(0, Math.floor(e.t / 1000)) >>> 0, true);
        teile.push(b); laenge += b.length;
      }
      const n = this.cd.length, z64 = n >= GRENZE.n || cdStart >= G || laenge >= G || this.cd.some(e => e.z64);
      const ende = new Uint8Array((z64 ? 56 + 20 : 0) + 22), v = new DataView(ende.buffer); let o = 0;
      if (z64) {
        const z64Pos = cdStart + laenge;
        v.setUint32(0, 0x06064b50, true); u64(v, 4, 44); v.setUint16(12, 45, true); v.setUint16(14, 45, true); v.setUint32(16, 0, true); v.setUint32(20, 0, true);
        u64(v, 24, n); u64(v, 32, n); u64(v, 40, laenge); u64(v, 48, cdStart);
        v.setUint32(56, 0x07064b50, true); v.setUint32(60, 0, true); u64(v, 64, z64Pos); v.setUint32(72, 1, true); o = 76;
      }
      v.setUint32(o, 0x06054b50, true);
      v.setUint16(o + 8, n >= GRENZE.n ? 0xFFFF : n, true); v.setUint16(o + 10, n >= GRENZE.n ? 0xFFFF : n, true);
      v.setUint32(o + 12, laenge >= G ? 0xFFFFFFFF : laenge, true); v.setUint32(o + 16, cdStart >= G ? 0xFFFFFFFF : cdStart, true);
      /* in Blöcken von etwa 4 MB schreiben */
      let blk = [], bl = 0;
      const raus = async () => { if (!bl) return; const u = new Uint8Array(bl); let p = 0; for (const t of blk) { u.set(t, p); p += t.length; } await this.s.schreib(u); this.pos += bl; blk = []; bl = 0; };
      for (const t of teile.concat([ende])) { blk.push(t); bl += t.length; if (bl >= 4 << 20) await raus(); }
      await raus();
      return this.pos;
    }
  }

  /* Senke für die Festplatte: FileSystemWritableFileStream (showSaveFilePicker), Schreiben mit fester Position */
  class PlatteSenke {
    constructor(w) { this.w = w; this.pos = 0; this.lazy = false; }
    async schreib(d) { await this.w.write({ type: "write", position: this.pos, data: d }); this.pos += d.size != null ? d.size : d.length; }
    async flick(p, d) { await this.w.write({ type: "write", position: p, data: d }); }
    async kuerze(p) { await this.w.truncate(p); this.pos = p; }
    async schliess() { await this.w.close(); return null; }
    async abbrechen() { try { await this.w.abort(); } catch (e) { /* schon zu */ } }
  }
  /* Senke im Browser: sammelt Teile und gibt am Schluss einen Blob zurück */
  class BlobSenke {
    constructor() { this.teile = []; this.pos = 0; this.lazy = true; }
    async schreib(d) { this.teile.push({ p: this.pos, d }); this.pos += d.size != null ? d.size : d.length; }
    async flick(p, d) {
      for (let i = this.teile.length - 1; i >= 0; i--) { const t = this.teile[i]; if (t.d instanceof Uint8Array && t.p <= p && p + d.length <= t.p + t.d.length) { t.d.set(d, p - t.p); return; } }
      throw new Error("ZIP: Kopf nicht gefunden");
    }
    async kuerze(p) { while (this.teile.length && this.teile[this.teile.length - 1].p >= p) this.teile.pop(); this.pos = p; }
    async schliess() { const b = new Blob(this.teile.map(t => t.d), { type: "application/zip" }); this.teile = []; return b; }
    async abbrechen() { this.teile = []; }
  }
  return { Schreiber, PlatteSenke, BlobSenke, crc32, GRENZE, kannDeflate, Abbruch };
})();
if (typeof module !== "undefined") module.exports = ZIP;
