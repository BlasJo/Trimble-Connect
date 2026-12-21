/* Prüfsummen SHA-256 und MD5, stückweise (für grosse Dateien) und ohne crypto.subtle: Das Werkzeug läuft per Doppelklick (file://),
   dort ist crypto.subtle nicht in jedem Browser verfügbar, und es kann nicht stückweise rechnen. */
"use strict";
const HASH = (() => {
  const K2 = new Int32Array([0x428a2f98, 0x71374491, -0x4a3f0431, -0x164a245b, 0x3956c25b, 0x59f111f1, -0x6dc07d5c, -0x54e3a12b, -0x27f85568, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, -0x7f214e02, -0x6423f959, -0x3e640e8c,
    -0x1b64963f, -0x1041b87a, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, -0x67c1aeae, -0x57ce3993, -0x4ffcd838, -0x40a68039, -0x391ff40d, -0x2a586eb9, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, -0x7e3d36d2, -0x6d8dd37b, -0x5d40175f, -0x57e599b5, -0x3db47490, -0x3893ae5d, -0x2e6d17e7, -0x2966f9dc, -0xbf1ca7b, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, -0x7b3787ec, -0x7338fdf8, -0x6f410006, -0x5baf9315, -0x41065c09, -0x398e870e]);
  const K5 = new Int32Array(64); for (let i = 0; i < 64; i++) K5[i] = (Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296)) | 0;
  const R5 = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const hex = (u8) => Array.from(u8, b => b.toString(16).padStart(2, "0")).join("");
  /* Beide Verfahren zugleich: jeder 64-Byte-Block wird einmal gelesen */
  class Doppel {
    constructor() { this.h = new Int32Array([0x6a09e667, -0x4498517b, 0x3c6ef372, -0x5ab00ac6, 0x510e527f, -0x64fa9774, 0x1f83d9ab, 0x5be0cd19]); this.m = new Int32Array([0x67452301, -0x10325477, -0x67452302, 0x10325476]);
      this.w = new Int32Array(64); this.x = new Int32Array(16); this.buf = new Uint8Array(64); this.bl = 0; this.len = 0; }
    block(d, o) {
      const w = this.w, x = this.x, h = this.h, m = this.m;
      for (let i = 0; i < 16; i++) { const j = o + i * 4; w[i] = (d[j] << 24) | (d[j + 1] << 16) | (d[j + 2] << 8) | d[j + 3]; x[i] = d[j] | (d[j + 1] << 8) | (d[j + 2] << 16) | (d[j + 3] << 24); }
      /* SHA-256 */
      for (let i = 16; i < 64; i++) { const a = w[i - 15], b = w[i - 2]; w[i] = (w[i - 16] + (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + w[i - 7] + (((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10))) | 0; }
      let a = h[0], b = h[1], c = h[2], dd = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (let i = 0; i < 64; i++) {
        const t1 = (hh + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K2[i] + w[i]) | 0;
        const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (dd + t1) | 0; dd = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + dd) | 0; h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
      /* MD5 */
      let A = m[0], B = m[1], C = m[2], D = m[3];
      for (let i = 0; i < 64; i++) {
        let F, k;
        if (i < 16) { F = (B & C) | (~B & D); k = i; } else if (i < 32) { F = (D & B) | (~D & C); k = (5 * i + 1) & 15; } else if (i < 48) { F = B ^ C ^ D; k = (3 * i + 5) & 15; } else { F = C ^ (B | ~D); k = (7 * i) & 15; }
        const t = (A + F + K5[i] + x[k]) | 0, s = R5[i]; A = D; D = C; C = B; B = (B + ((t << s) | (t >>> (32 - s)))) | 0;
      }
      m[0] = (m[0] + A) | 0; m[1] = (m[1] + B) | 0; m[2] = (m[2] + C) | 0; m[3] = (m[3] + D) | 0;
    }
    update(d) {
      let o = 0; const n = d.length; this.len += n;
      if (this.bl) { const k = Math.min(64 - this.bl, n); this.buf.set(d.subarray(0, k), this.bl); this.bl += k; o = k; if (this.bl < 64) return this; this.block(this.buf, 0); this.bl = 0; }
      for (; o + 64 <= n; o += 64) this.block(d, o);
      if (o < n) { this.buf.set(d.subarray(o), 0); this.bl = n - o; }
      return this;
    }
    digest() {
      const bits = this.len * 8, hi = Math.floor(bits / 4294967296), lo = bits >>> 0, p = new Uint8Array(((this.bl + 9 + 63) >> 6) << 6);
      p.set(this.buf.subarray(0, this.bl)); p[this.bl] = 0x80; const L = p.length;
      /* Die Länge steht bei SHA-256 big-endian, bei MD5 little-endian: zwei Abschlüsse */
      const ps = p.slice(), pm = p.slice();
      for (let i = 0; i < 4; i++) { ps[L - 1 - i] = (lo >>> (8 * i)) & 255; ps[L - 5 - i] = (hi >>> (8 * i)) & 255; pm[L - 8 + i] = (lo >>> (8 * i)) & 255; pm[L - 4 + i] = (hi >>> (8 * i)) & 255; }
      const hs = new Int32Array(this.h), ms = new Int32Array(this.m);
      for (let o = 0; o < L; o += 64) this.block(ps, o);
      const sha = new Uint8Array(32); for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) sha[i * 4 + j] = (this.h[i] >>> (24 - 8 * j)) & 255;
      this.h.set(hs); this.m.set(ms);
      for (let o = 0; o < L; o += 64) this.block(pm, o);
      const md = new Uint8Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) md[i * 4 + j] = (this.m[i] >>> (8 * j)) & 255;
      return { sha256: hex(sha), md5: hex(md) };
    }
  }
  return { Doppel, hex };
})();
if (typeof module !== "undefined") module.exports = HASH;
