/* Small PDF writer: embedded TrueType fonts, JPEG and RGBA images, invisible searchable text. No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PdfWriter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var enc = new TextEncoder();
  function f(n) { return String(Math.round(n * 1000) / 1000); }
  function hex4(n) { return ('0000' + n.toString(16)).slice(-4); }
  function utf16(s) { var r = ''; for (var i = 0; i < s.length; i++) r += hex4(s.charCodeAt(i)); return r; }
  function infoStr(s) { return '<feff' + utf16(s) + '>'; }

  async function deflate(b) {
    var cs = new CompressionStream('deflate'), w = cs.writable.getWriter();
    w.write(b); w.close();
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }

  /* Reads the few TrueType tables needed to measure and embed a font. */
  function Font(bytes, name) {
    var d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), t = {}, i, n = d.getUint16(4);
    for (i = 0; i < n; i++) {
      var o = 12 + i * 16;
      t[String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3])] = d.getUint32(o + 8);
    }
    this.bytes = bytes; this.name = name;
    this.upm = d.getUint16(t.head + 18);
    this.bbox = [36, 38, 40, 42].map(function (x) { return d.getInt16(t.head + x); });
    this.asc = d.getInt16(t.hhea + 4); this.desc = d.getInt16(t.hhea + 6);
    var nh = d.getUint16(t.hhea + 34), ng = d.getUint16(t.maxp + 4);
    this.adv = [];
    for (i = 0; i < ng; i++) this.adv.push(d.getUint16(t.hmtx + 4 * Math.min(i, nh - 1)));
    this.map = new Map(); this.used = new Map();
    var sub = d.getUint16(t.cmap + 2);
    for (i = 0; i < sub; i++) {
      var so = t.cmap + d.getUint32(t.cmap + 4 + i * 8 + 4);
      if (d.getUint16(so) !== 4) continue;
      var sc = d.getUint16(so + 6) / 2;
      for (var s = 0; s < sc; s++) {
        var end = d.getUint16(so + 14 + s * 2), st = d.getUint16(so + 16 + sc * 2 + s * 2), dl = d.getUint16(so + 16 + sc * 4 + s * 2), rp = so + 16 + sc * 6 + s * 2, ro = d.getUint16(rp);
        for (var c = st; c <= end && c < 0xffff; c++) {
          var g = ro ? d.getUint16(rp + ro + (c - st) * 2) : c;
          if (ro && !g) continue;
          g = (g + dl) & 0xffff;
          if (g) this.map.set(c, g);
        }
      }
      break;
    }
  }
  Font.prototype.has = function (cp) { return this.map.has(cp); };
  Font.prototype.width = function (s, size) {
    var w = 0;
    for (var i = 0; i < s.length; i++) w += this.adv[this.map.get(s.charCodeAt(i)) || 0];
    return w * size / this.upm;
  };
  Font.prototype.encode = function (s) {
    var r = '';
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i), g = this.map.get(c) || 0; if (!this.used.has(g)) this.used.set(g, c); r += hex4(g); }
    return r;
  };

  function Pdf(opt) {
    this.w = opt.width; this.h = opt.height; this.info = opt.info || {};
    this.parts = []; this.size = 0; this.off = []; this.pages = []; this.page = null;
    this.fonts = {}; this.images = new Map(); this.clusters = new Map(); this.clusterList = [];
    this._put(enc.encode('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n'));
    this.rootId = this._id(); this.pagesId = this._id(); this.resId = this._id(); this.ghostId = this._id();
  }
  Pdf.prototype._put = function (b) { this.parts.push(b); this.size += b.length; };
  Pdf.prototype._id = function () { this.off.push(0); return this.off.length; };
  Pdf.prototype._obj = function (id, body) { this.off[id - 1] = this.size; this._put(enc.encode(id + ' 0 obj\n' + body + '\nendobj\n')); };
  Pdf.prototype._stream = async function (id, dict, bytes, raw) {
    if (!raw) { bytes = await deflate(bytes); dict += ' /Filter /FlateDecode'; }
    this.off[id - 1] = this.size;
    this._put(enc.encode(id + ' 0 obj\n<<' + dict + ' /Length ' + bytes.length + '>>\nstream\n'));
    this._put(bytes); this._put(enc.encode('\nendstream\nendobj\n'));
  };
  Pdf.prototype.addFont = function (key, bytes, name) { var x = new Font(bytes, name); x.id = this._id(); x.key = key; this.fonts[key] = x; return x; };
  Pdf.prototype.newPage = async function () { await this.flush(); this.page = []; };
  // Writes the open page out, so that only finished bytes stay in memory.
  Pdf.prototype.flush = async function () {
    if (!this.page) return;
    var c = this._id(), p = this._id();
    await this._stream(c, '', enc.encode(this.page.join('\n')));
    this._obj(p, '<</Type/Page/Parent ' + this.pagesId + ' 0 R/MediaBox[0 0 ' + f(this.w) + ' ' + f(this.h) + ']/Resources ' + this.resId + ' 0 R/Contents ' + c + ' 0 R>>');
    this.pages.push(p); this.page = null;
  };
  // y counts from the top of the page to the baseline.
  Pdf.prototype.text = function (key, size, x, y, s, rgb) {
    if (!s) return;
    this.page.push('BT /' + key + ' ' + f(size) + ' Tf ' + rgb.map(f).join(' ') + ' rg 1 0 0 1 ' + f(x) + ' ' + f(this.h - y) + ' Tm <' + this.fonts[key].encode(s) + '> Tj ET');
  };
  Pdf.prototype.rect = function (x, y, w, h, rgb) { this.page.push(rgb.map(f).join(' ') + ' rg ' + f(x) + ' ' + f(this.h - y - h) + ' ' + f(w) + ' ' + f(h) + ' re f'); };
  /* Invisible but searchable text on top of a picture of it. items: [{s, x, w}] in reading order. */
  Pdf.prototype.ghost = function (size, y, items) {
    var r = 'BT 3 Tr /G ' + f(size) + ' Tf', self = this;
    items.forEach(function (it) {
      var id = self.clusters.get(it.s);
      if (id === undefined) { id = self.clusterList.length + 1; self.clusters.set(it.s, id); self.clusterList.push(it.s); }
      r += ' ' + f(Math.max(0.05, it.w / size)) + ' 0 0 1 ' + f(it.x) + ' ' + f(self.h - y) + ' Tm <' + hex4(id) + '> Tj';
    });
    this.page.push(r + ' 0 Tr ET');
  };
  Pdf.prototype.image = function (name, x, y, w, h) { this.page.push('q ' + f(w) + ' 0 0 ' + f(h) + ' ' + f(x) + ' ' + f(this.h - y - h) + ' cm /' + name + ' Do Q'); };
  Pdf.prototype.addJpeg = async function (key, bytes, w, h) {
    var id = this._id(), name = 'I' + id;
    await this._stream(id, '/Type/XObject/Subtype/Image/Width ' + w + '/Height ' + h + '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode', bytes, true);
    this.images.set(key, { name: name, id: id }); return name;
  };
  Pdf.prototype.addRgba = async function (key, data, w, h) {
    var rgb = new Uint8Array(w * h * 3), a = new Uint8Array(w * h);
    for (var i = 0, j = 0, k = 0; i < data.length; i += 4, k++) {
      a[k] = data[i + 3];
      if (a[k]) { rgb[j] = data[i]; rgb[j + 1] = data[i + 1]; rgb[j + 2] = data[i + 2]; }
      j += 3;
    }
    var m = this._id(), id = this._id(), name = 'I' + id;
    await this._stream(m, '/Type/XObject/Subtype/Image/Width ' + w + '/Height ' + h + '/ColorSpace/DeviceGray/BitsPerComponent 8', a);
    await this._stream(id, '/Type/XObject/Subtype/Image/Width ' + w + '/Height ' + h + '/ColorSpace/DeviceRGB/BitsPerComponent 8/SMask ' + m + ' 0 R', rgb);
    this.images.set(key, { name: name, id: id }); return name;
  };
  function cmap(pairs) {
    var r = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo <</Registry (Adobe) /Ordering (UCS) /Supplement 0>> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n';
    for (var i = 0; i < pairs.length; i += 100) {
      var part = pairs.slice(i, i + 100);
      r += part.length + ' beginbfchar\n' + part.map(function (p) { return '<' + hex4(p[0]) + '> <' + utf16(p[1]) + '>'; }).join('\n') + '\nendbfchar\n';
    }
    return enc.encode(r + 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend');
  }
  Pdf.prototype._font = async function (x, id, pairs, widths, mapZero) {
    var u = this._id(), de = this._id(), cid = this._id();
    await this._stream(u, '', cmap(pairs));
    if (!x.fileId) { x.fileId = this._id(); await this._stream(x.fileId, '/Length1 ' + x.bytes.length, x.bytes); }
    var k = 1000 / x.upm, sc = function (v) { return Math.round(v * k); };
    this._obj(de, '<</Type/FontDescriptor/FontName/' + x.name + '/Flags 4/FontBBox[' + x.bbox.map(sc).join(' ') + ']/ItalicAngle 0/Ascent ' + sc(x.asc) + '/Descent ' + sc(x.desc) + '/CapHeight 714/StemV 80/FontFile2 ' + x.fileId + ' 0 R>>');
    var map = '/Identity';
    if (mapZero) { var z = this._id(); await this._stream(z, '', new Uint8Array(131072)); map = ' ' + z + ' 0 R'; }
    this._obj(cid, '<</Type/Font/Subtype/CIDFontType2/BaseFont/' + x.name + '/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/DW 1000/W[' + widths + ']/FontDescriptor ' + de + ' 0 R/CIDToGIDMap' + map + '>>');
    this._obj(id, '<</Type/Font/Subtype/Type0/BaseFont/' + x.name + '/Encoding/Identity-H/DescendantFonts[' + cid + ' 0 R]/ToUnicode ' + u + ' 0 R>>');
  };
  Pdf.prototype.finish = async function () {
    await this.flush();
    var self = this, keys = Object.keys(this.fonts), res = '';
    for (var i = 0; i < keys.length; i++) {
      var x = this.fonts[keys[i]], gl = Array.from(x.used.entries()).sort(function (a, b) { return a[0] - b[0]; });
      await this._font(x, x.id, gl.map(function (g) { return [g[0], String.fromCharCode(g[1])]; }), gl.map(function (g) { return g[0] + '[' + Math.round(x.adv[g[0]] * 1000 / x.upm) + ']'; }).join(' '), false);
      res += '/' + keys[i] + ' ' + x.id + ' 0 R';
    }
    await this._font(this.fonts[keys[0]], this.ghostId, this.clusterList.map(function (s, n) { return [n + 1, s]; }), '', true);
    var xo = ''; this.images.forEach(function (v) { xo += '/' + v.name + ' ' + v.id + ' 0 R'; });
    this._obj(this.resId, '<</Font<<' + res + '/G ' + this.ghostId + ' 0 R>>/XObject<<' + xo + '>>>>');
    this._obj(this.pagesId, '<</Type/Pages/Count ' + this.pages.length + '/Kids[' + this.pages.map(function (p) { return p + ' 0 R'; }).join(' ') + ']>>');
    this._obj(this.rootId, '<</Type/Catalog/Pages ' + this.pagesId + ' 0 R/ViewerPreferences<</DisplayDocTitle true>>>>');
    var inf = this._id();
    this._obj(inf, '<<' + Object.keys(this.info).map(function (k) { return '/' + k + ' ' + (k === 'CreationDate' ? '(' + self.info[k] + ')' : infoStr(self.info[k])); }).join('') + '>>');
    var at = this.size, x2 = 'xref\n0 ' + (this.off.length + 1) + '\n0000000000 65535 f \n';
    this.off.forEach(function (o) { x2 += ('0000000000' + o).slice(-10) + ' 00000 n \n'; });
    this._put(enc.encode(x2 + 'trailer\n<</Size ' + (this.off.length + 1) + '/Root ' + this.rootId + ' 0 R/Info ' + inf + ' 0 R>>\nstartxref\n' + at + '\n%%EOF'));
    return this.parts;
  };
  return { Pdf: Pdf, Font: Font };
});
