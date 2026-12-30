/* SHA-256 in chunks (so large exports do not have to fit in memory) and a small ZIP reader. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChatFiles = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var K = new Uint32Array(64);
  (function () { // first 32 bits of the fractional parts of the cube roots of the first 64 primes
    var n = 2, i = 0;
    while (i < 64) {
      var prime = true;
      for (var f = 2; f * f <= n; f++) if (n % f === 0) { prime = false; break; }
      if (prime) { var r = Math.cbrt(n); K[i++] = Math.floor((r - Math.floor(r)) * 4294967296); }
      n++;
    }
  })();
  function Sha256() {
    this.h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    this.buf = new Uint8Array(64); this.used = 0; this.len = 0; this.w = new Uint32Array(64);
  }
  Sha256.prototype._block = function (p, o) {
    var w = this.w, h = this.h, i;
    for (i = 0; i < 16; i++, o += 4) w[i] = (p[o] << 24) | (p[o + 1] << 16) | (p[o + 2] << 8) | p[o + 3];
    for (; i < 64; i++) {
      var x = w[i - 15], y = w[i - 2];
      w[i] = (w[i - 16] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ (x >>> 3)) + w[i - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ (y >>> 10))) | 0;
    }
    var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (i = 0; i < 64; i++) {
      var t1 = (k + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      var t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
  };
  Sha256.prototype.update = function (d) {
    var o = 0; this.len += d.length;
    if (this.used) {
      var n = Math.min(64 - this.used, d.length);
      this.buf.set(d.subarray(0, n), this.used); this.used += n; o = n;
      if (this.used === 64) { this._block(this.buf, 0); this.used = 0; }
    }
    for (; o + 64 <= d.length; o += 64) this._block(d, o);
    if (o < d.length) { this.buf.set(d.subarray(o), 0); this.used = d.length - o; }
    return this;
  };
  Sha256.prototype.hex = function () {
    var bits = this.len * 8, pad = new Uint8Array((this.used < 56 ? 56 : 120) - this.used + 8);
    pad[0] = 0x80;
    var dv = new DataView(pad.buffer);
    dv.setUint32(pad.length - 8, Math.floor(bits / 4294967296)); dv.setUint32(pad.length - 4, bits >>> 0);
    this.update(pad);
    return Array.prototype.map.call(this.h, function (x) { return ('00000000' + x.toString(16)).slice(-8); }).join('');
  };
  function sha256(bytes) { return new Sha256().update(bytes).hex(); }
  async function sha256Blob(blob, progress) {
    var s = new Sha256(), step = 4 << 20;
    for (var o = 0; o < blob.size; o += step) {
      s.update(new Uint8Array(await blob.slice(o, o + step).arrayBuffer()));
      if (progress) progress(Math.min(1, (o + step) / blob.size));
    }
    return s.hex();
  }

  async function bytes(blob, a, b) { return new Uint8Array(await blob.slice(a, b).arrayBuffer()); }
  function big(dv, o) { return dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296; }

  /* Returns [{name, size, read(maxBytes) -> Promise<Uint8Array>}]. Reads only the parts it needs. */
  async function readZip(blob) {
    var tail = await bytes(blob, Math.max(0, blob.size - 65557), blob.size), base = blob.size - tail.length, e = -1;
    var dv = new DataView(tail.buffer);
    for (var i = tail.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('This ZIP file is damaged or incomplete (no directory at the end).');
    var count = dv.getUint16(e + 10, true), size = dv.getUint32(e + 12, true), off = dv.getUint32(e + 16, true);
    if (off === 0xffffffff || count === 0xffff || size === 0xffffffff) {
      var lp = e - 20;
      if (lp >= 0 && dv.getUint32(lp, true) === 0x07064b50) {
        var z = await bytes(blob, big(dv, lp + 8), big(dv, lp + 8) + 56), zd = new DataView(z.buffer);
        count = big(zd, 32); size = big(zd, 40); off = big(zd, 48);
      }
    }
    if (off + size > base + tail.length) throw new Error('This ZIP file is damaged or incomplete.');
    var dir = await bytes(blob, off, off + size), d = new DataView(dir.buffer), p = 0, out = [];
    var u8 = new TextDecoder('utf-8');
    for (var n = 0; n < count && p + 46 <= dir.length; n++) {
      if (d.getUint32(p, true) !== 0x02014b50) break;
      var flags = d.getUint16(p + 8, true), method = d.getUint16(p + 10, true);
      var cs = d.getUint32(p + 20, true), us = d.getUint32(p + 24, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), lo = d.getUint32(p + 42, true);
      var name = u8.decode(dir.subarray(p + 46, p + 46 + nl));
      for (var x = p + 46 + nl, xe = x + xl; x + 4 <= xe;) {
        var id = d.getUint16(x, true), sz = d.getUint16(x + 2, true), q = x + 4;
        if (id === 1) { if (us === 0xffffffff) { us = big(d, q); q += 8; } if (cs === 0xffffffff) { cs = big(d, q); q += 8; } if (lo === 0xffffffff) lo = big(d, q); }
        x += 4 + sz;
      }
      p += 46 + nl + xl + cl;
      if (/\/$/.test(name) || /(^|\/)__MACOSX\//.test(name)) continue;
      out.push(entry(blob, name, method, flags, cs, us, lo));
    }
    return out;
  }
  function entry(blob, name, method, flags, cs, us, lo) {
    return {
      name: name, size: us,
      read: async function (max) {
        if (flags & 1) throw new Error('The ZIP file is password protected.');
        if (us > (max || 300 << 20)) throw new Error('too large');
        var lh = new DataView((await bytes(blob, lo, lo + 30)).buffer);
        var s = lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true), part = blob.slice(s, s + cs);
        if (method === 0) return new Uint8Array(await part.arrayBuffer());
        if (method !== 8) throw new Error('Unknown ZIP compression method ' + method);
        // Stop once the size promised by the directory is exceeded: a crafted file cannot fill the memory.
        var rd = part.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), res = new Uint8Array(us), at = 0;
        for (;;) {
          var r = await rd.read(); if (r.done) break;
          if (at + r.value.length > us) { rd.cancel(); throw new Error('damaged entry in ZIP: ' + name); }
          res.set(r.value, at); at += r.value.length;
        }
        if (at !== us) throw new Error('damaged entry in ZIP: ' + name);
        return res;
      }
    };
  }
  function decodeText(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
    catch (e) { return new TextDecoder('utf-8').decode(b); }
  }
  return { Sha256: Sha256, sha256: sha256, sha256Blob: sha256Blob, readZip: readZip, decodeText: decodeText };
});
