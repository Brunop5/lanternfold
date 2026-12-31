// TrueType reading: text widths for the layout, and a subset of the font for embedding in the PDF.
(function (FT) {
  'use strict';
  class Font {
    constructor(bytes, name) {
      this.b = bytes; this.name = name; const d = this.d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); this.t = {};
      for (let i = 0, n = d.getUint16(4); i < n; i++) { const o = 12 + i * 16; this.t[String.fromCharCode(...bytes.subarray(o, o + 4))] = { off: d.getUint32(o + 8), len: d.getUint32(o + 12) }; }
      const h = this.t.head.off; this.upm = d.getUint16(h + 18); this.longLoca = d.getInt16(h + 50) === 1; this.bbox = [0, 1, 2, 3].map(i => d.getInt16(h + 36 + i * 2));
      const hh = this.t.hhea.off; this.ascent = d.getInt16(hh + 4); this.descent = d.getInt16(hh + 6); this.nh = d.getUint16(hh + 34); this.num = d.getUint16(this.t.maxp.off + 4); this.map = this.cmap(); this.cache = new Map();
    }
    cmap() {
      const d = this.d, c = this.t.cmap.off, m = new Map(); let best = 0, fmt = 0;
      for (let i = 0, n = d.getUint16(c + 2); i < n; i++) { const o = c + d.getUint32(c + 8 + i * 8), f = d.getUint16(o), p = d.getUint16(c + 4 + i * 8); if ((p === 3 || p === 0) && (f === 12 || (f === 4 && fmt !== 12))) { best = o; fmt = f; } }
      if (fmt === 12) { for (let i = 0, n = d.getUint32(best + 12); i < n; i++) { const o = best + 16 + i * 12, a = d.getUint32(o), z = d.getUint32(o + 4), g = d.getUint32(o + 8); for (let u = a; u <= z; u++) m.set(u, g + u - a); } return m; }
      const n = d.getUint16(best + 6) / 2; for (let i = 0; i < n; i++) { const end = d.getUint16(best + 14 + i * 2), st = d.getUint16(best + 16 + n * 2 + i * 2), dl = d.getInt16(best + 16 + n * 4 + i * 2), ro = best + 16 + n * 6 + i * 2, r = d.getUint16(ro); for (let u = st; u <= end && u < 0xffff; u++) { let g = r ? d.getUint16(ro + r + (u - st) * 2) : u; if (r && !g) continue; g = (g + dl) & 0xffff; if (g) m.set(u, g); } }
      return m;
    }
    glyph(cp) { return this.map.get(cp) || 0; }
    advance(g) { return this.d.getUint16(this.t.hmtx.off + Math.min(g, this.nh - 1) * 4) * 1000 / this.upm; }
    width(s, size) { let w = 0; for (const ch of s) { let a = this.cache.get(ch); if (a === undefined) { a = this.advance(this.glyph(ch.codePointAt(0))); this.cache.set(ch, a); } w += a; } return w * size / 1000; }
    loca(i) { const o = this.t.loca.off; return this.longLoca ? this.d.getUint32(o + i * 4) : this.d.getUint16(o + i * 2) * 2; }
    // Same glyph numbers, but only the outlines that are used: small and simple.
    subset(used) {
      const keep = new Set([0, ...used]), g0 = this.t.glyf.off, stack = [...keep];
      while (stack.length) { const g = stack.pop(), a = this.loca(g), z = this.loca(g + 1); if (z <= a || this.d.getInt16(g0 + a) >= 0) continue; let p = g0 + a + 10, fl; do { fl = this.d.getUint16(p); const c = this.d.getUint16(p + 2); if (!keep.has(c)) { keep.add(c); stack.push(c); } p += 4 + (fl & 1 ? 4 : 2) + (fl & 8 ? 2 : fl & 64 ? 4 : fl & 128 ? 8 : 0); } while (fl & 32); }
      const parts = [], loca = new DataView(new ArrayBuffer((this.num + 1) * 4)); let at = 0; for (let g = 0; g < this.num; g++) { loca.setUint32(g * 4, at); if (keep.has(g)) { const a = this.loca(g), z = this.loca(g + 1); if (z > a) { parts.push([at, this.b.subarray(g0 + a, g0 + z)]); at += (z - a + 3) & ~3; } } } loca.setUint32(this.num * 4, at);
      const glyf = new Uint8Array(at); parts.forEach(([o, p]) => glyf.set(p, o)); const T = {}; for (const k of ['cvt ', 'fpgm', 'hhea', 'hmtx', 'maxp', 'prep']) if (this.t[k]) T[k] = this.b.slice(this.t[k].off, this.t[k].off + this.t[k].len); T.glyf = glyf; T.loca = new Uint8Array(loca.buffer); T.head = this.b.slice(this.t.head.off, this.t.head.off + this.t.head.len); new DataView(T.head.buffer).setInt16(50, 1); new DataView(T.head.buffer).setUint32(8, 0);
      const names = Object.keys(T).sort(), n = names.length, e = Math.floor(Math.log2(n)); let off = 12 + n * 16; const total = names.reduce((s, k) => s + ((T[k].length + 3) & ~3), off), out = new Uint8Array(total), v = new DataView(out.buffer); v.setUint32(0, 0x10000); v.setUint16(4, n); v.setUint16(6, 16 << e); v.setUint16(8, e); v.setUint16(10, n * 16 - (16 << e));
      const sum = (a, l) => { let s = 0; for (let i = 0; i < l; i += 4) s = (s + v.getUint32(a + i)) >>> 0; return s; };
      names.forEach((k, i) => { out.set(T[k], off); const r = 12 + i * 16; for (let j = 0; j < 4; j++) out[r + j] = k.charCodeAt(j); v.setUint32(r + 4, sum(off, (T[k].length + 3) & ~3)); v.setUint32(r + 8, off); v.setUint32(r + 12, T[k].length); off += (T[k].length + 3) & ~3; }); return out;
    }
  }
  const un64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0)); let set = null;
  FT.fonts = () => set || (set = { regular: new Font(un64(FT.fontRegular), 'LiberationSans'), bold: new Font(un64(FT.fontBold), 'LiberationSans-Bold') });
})(globalThis.FT = globalThis.FT || {});
