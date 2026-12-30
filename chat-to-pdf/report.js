/* Lays out the chat as pages. Needs a "raster" helper for text the embedded font cannot draw. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./parser.js'), require('./pdf.js'));
  else root.ChatReport = factory(root.ChatParser, root.PdfWriter);
})(typeof self !== 'undefined' ? self : this, function (P, W) {
  'use strict';
  var RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]|\ud802|\ud803|\ud83a|\ud83b/;
  var CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\ufeff]/g;
  var CJK = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|[\ud840-\ud87f]/;
  var seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  function graphemes(s) { return seg ? Array.from(seg.segment(s), function (x) { return x.segment; }) : Array.from(s); }
  function clean(s) { return s.replace(/\t/g, '    ').replace(/[\u00a0\u202f\u2009\u2007]/g, ' ').replace(CONTROL, '').normalize('NFC'); }

  /* Splits text into lines of at most width points.
     Each line: {rtl, runs:[{s, x, w, r}]}  r = true when a picture is needed. */
  function wrap(font, raster, text, size, width, bold) {
    var lines = [];
    clean(text).split('\n').forEach(function (para) {
      if (!para) { lines.push({ runs: [], text: '' }); return; }
      var rtl = RTL.test(para);
      var units = [], word = '';
      if (rtl) units = para.split(/( +)/).filter(Boolean);
      else {
        para.split(/( +)/).forEach(function (w) {
          if (!w) return;
          if (!CJK.test(w)) { units.push(w); return; }
          graphemes(w).forEach(function (g) { if (CJK.test(g)) { if (word) units.push(word); word = ''; units.push(g); } else word += g; });
          if (word) units.push(word); word = '';
        });
      }
      var measure = function (s) {
        if (rtl) return raster.measure(s, size, bold);
        var w = 0; split(font, s).forEach(function (r) { w += r.r ? raster.measure(r.s, size, bold) : font.width(r.s, size); }); return w;
      };
      var cur = '', cw = 0;
      function push() { lines.push(build(font, raster, cur.replace(/ +$/, ''), size, bold, rtl, width)); cur = ''; cw = 0; }
      units.forEach(function (u) {
        var uw = measure(u);
        if (cw + uw <= width || (/^ +$/.test(u))) { if (!(cur === '' && /^ +$/.test(u) && lines.length)) { cur += u; cw += uw; } return; }
        if (cur.trim()) push(); else { cur = ''; cw = 0; }
        if (uw <= width) { cur = u; cw = uw; return; }
        graphemes(u).forEach(function (g) { var gw = measure(g); if (cw + gw > width && cur) push(); cur += g; cw += gw; });
      });
      if (cur) push();
    });
    return lines;
  }
  function split(font, s) {
    var out = [], plain = '', i, simple = true;
    for (i = 0; i < s.length; i++) if (!font.has(s.charCodeAt(i))) { simple = false; break; }
    if (simple) return [{ s: s, r: false }];
    graphemes(s).forEach(function (g) {
      if (g.length === 1 && font.has(g.charCodeAt(0))) { plain += g; return; }
      if (plain) { out.push({ s: plain, r: false }); plain = ''; }
      out.push({ s: g, r: true });
    });
    if (plain) out.push({ s: plain, r: false });
    return out;
  }
  function build(font, raster, s, size, bold, rtl, width) {
    if (!rtl) {
      var x = 0;
      return { text: s, runs: split(font, s).map(function (r) { var w = r.r ? raster.measure(r.s, size, bold) : font.width(r.s, size), o = { s: r.s, r: r.r, x: x, w: w }; x += w; return o; }) };
    }
    // Right-to-left line: one picture made by the browser, with searchable letters placed at their visual position.
    var first = /[A-Za-z\u00c0-\u024f\u0370-\u052f]|[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.exec(s), dirR = !first || RTL.test(first[0]);
    var total = raster.measure(s, size, bold), left = dirR ? Math.max(0, width - total) : 0;
    var parts = [], re = dirR ? /[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\s](?:[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]*[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\s])?/g : /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc](?:[^A-Za-z\u00c0-\u052f]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc])?/g, m, at = 0;
    while ((m = re.exec(s))) { if (m.index > at) parts.push({ s: s.slice(at, m.index), alt: false }); parts.push({ s: m[0], alt: true }); at = m.index + m[0].length; }
    if (at < s.length) parts.push({ s: s.slice(at), alt: false });
    var sum = 0; parts.forEach(function (p) { p.w = raster.measure(p.s, size, bold); sum += p.w; });
    var k = sum ? total / sum : 1, pos = dirR ? left + total : left, ghosts = [];
    parts.forEach(function (p) {
      var w = p.w * k, g = graphemes(p.s), gw = w / g.length, isR = dirR ? !p.alt : p.alt;
      var a = dirR ? pos - w : pos;
      g.forEach(function (c, i) { ghosts.push({ s: c, x: isR ? a + w - (i + 1) * gw : a + i * gw, w: gw }); });
      pos += dirR ? -w : w;
    });
    return { text: s, runs: [{ s: s, r: true, x: left, w: total, ghosts: ghosts, dir: dirR ? 'rtl' : 'ltr' }] };
  }

  var INK = [0.11, 0.13, 0.16], DIM = [0.40, 0.43, 0.47], LINE = [0.82, 0.84, 0.86];
  var NAMES = [[0.05, 0.36, 0.55], [0.60, 0.22, 0.10], [0.13, 0.42, 0.20], [0.45, 0.20, 0.55], [0.52, 0.36, 0.02], [0.02, 0.40, 0.42], [0.62, 0.12, 0.34], [0.28, 0.30, 0.62]];
  var ORDER = { DMY: 'day, month, year', MDY: 'month, day, year', YMD: 'year, month, day' };

  /* o: {parsed, messages, source:{name,size,sha256,textName,textSha256}, paper, title, options:{thumbs, stamps, system},
         filterText, getMedia(name) -> {size, sha256, jpeg:{bytes,w,h}|null, missing}, fonts, raster, progress, created, limited, orderChosenByUser} */
  async function make(o) {
    var size = o.paper === 'letter' ? [612, 792] : [595.28, 841.89], L = 48, R = size[0] - 48, TOP = 64, BOT = size[1] - 56;
    var pdf = new W.Pdf({ width: size[0], height: size[1], info: { Title: clean(o.title), Creator: 'Chat to PDF (made with AI)', Producer: 'Chat to PDF', CreationDate: pdfDate(o.created) } });
    var F = pdf.addFont('F', o.fonts.regular, 'CHATAA+NotoSans'), B = pdf.addFont('B', o.fonts.bold, 'CHATAB+NotoSans-Bold');
    var y = 0, pageNo = 0, total = o.totalPages || null, order = o.parsed.usedOrder, curDay = null;

    async function drawLine(ln, fs, x, base, rgb, bold) {
      for (var i = 0; i < ln.runs.length; i++) {
        var r = ln.runs[i];
        if (!r.r) { pdf.text(bold ? 'B' : 'F', fs, x + r.x, base, r.s, rgb); continue; }
        if (!r.s.trim()) continue;
        var key = [r.s, fs, bold ? 1 : 0, rgb.join(), r.dir || ''].join('|'), im = o.imgCache.get(key);
        if (im === undefined) {
          im = o.raster.draw(r.s, fs, bold, rgb, r.dir || 'ltr'); // {data,w,h, ax, asc, wpt, hpt}
          if (im) im.name = await pdf.addRgba(key, im.data, im.w, im.h);
          if (im) im.data = null;
          o.imgCache.set(key, im);
        }
        if (im) pdf.image(im.name, x + r.x - im.ax, base - im.asc, im.wpt, im.hpt);
        pdf.ghost(fs, base, (r.ghosts || [{ s: r.s, x: r.x, w: r.w }]).map(function (g) { return { s: g.s, x: x + g.x, w: g.w }; }));
      }
    }
    async function put(text, fs, x, w, rgb, bold, lead) {
      var ls = wrap(bold ? B : F, o.raster, text, fs, w, bold);
      for (var i = 0; i < ls.length; i++) {
        if (y + lead > BOT) await page();
        await drawLine(ls[i], fs, x, y + fs, rgb, bold); y += lead;
      }
      return ls.length;
    }
    async function one(text, fs, x, w, base, rgb, bold, right) { // one line, cut with an ellipsis
      var fnt = bold ? B : F, ls = wrap(fnt, o.raster, text.replace(/\n/g, ' '), fs, w, bold), ln = ls[0];
      if (!ln) return 0;
      if (ls.length > 1) ln = wrap(fnt, o.raster, ln.text.replace(/.{1,2}$/, '') + '\u2026', fs, w + 10, bold)[0];
      var lw = ln.runs.reduce(function (a, r) { return Math.max(a, r.x + r.w); }, 0);
      var x0 = ln.runs.length ? ln.runs[0].x : 0; lw -= x0; // names in Arabic or Hebrew start at the left like all others
      await drawLine(ln, fs, (right ? x + w - lw : x) - x0, base, rgb, bold); return lw;
    }
    async function page() {
      await pdf.newPage(); pageNo++;
      if (pageNo > 1) { await one(o.title, 8, L, 330, 40, DIM, false); await one(o.filterText, 8, R - 160, 160, 40, DIM, false, true); }
      if (pageNo > 1) pdf.rect(L, 48, R - L, 0.5, LINE);
      pdf.rect(L, size[1] - 46, R - L, 0.5, LINE);
      pdf.text('F', 7, L, size[1] - 34, 'Source SHA-256 ' + o.source.sha256, DIM);
      var pn = 'Page ' + pageNo + (total ? ' of ' + total : '');
      pdf.text('F', 8, R - F.width(pn, 8), size[1] - 34, pn, DIM);
      y = TOP;
    }
    function row(k, v) { return async function () {
      if (y + 16 > BOT) await page();
      var y0 = y; await put(k, 9, L, 120, DIM, false, 13); var y1 = y; y = y0;
      await put(v, 9, L + 128, R - L - 128, INK, false, 13); y = Math.max(y, y1) + 3;
    }; }
    async function head(t) { if (y + 60 > BOT) await page(); y += 12; await put(t, 12, L, R - L, INK, true, 17); y += 3; }

    var ms = o.messages, s = o.source, firstT = null, lastT = null;
    ms.forEach(function (m) { if (m.t !== null) { if (firstT === null || m.t < firstT) firstT = m.t; if (lastT === null || m.t > lastT) lastT = m.t; } });
    var stampOf = function (t) { return t === null ? 'unknown' : P.fmtDate(t) + ' ' + P.fmtTime(t); };

    await page();
    y = 60; await put(o.title, 20, L, R - L, INK, true, 27);
    await put('Printed form of an exported WhatsApp chat', 10, L, R - L, DIM, false, 15); y += 8;
    var rows = [
      row('Messages shown', ms.length + ' of ' + o.parsed.messages.length + (ms.length ? ' (numbers ' + ms[0].n + ' to ' + ms[ms.length - 1].n + ')' : '')),
      row('Period shown', stampOf(firstT) + '  to  ' + stampOf(lastT)),
      row('Selection', o.filterText + (o.limited ? '. Cut after ' + ms.length + ' messages (free version).' : ''))
    ];
    for (var i = 0; i < rows.length; i++) await rows[i]();
    await head('Source file');
    rows = [row('Name', s.name), row('Size', s.size.toLocaleString('en-US') + ' bytes'), row('SHA-256', s.sha256)];
    if (s.textName) rows.push(row('Chat text inside', s.textName), row('SHA-256 of the text', s.textSha256));
    rows.push(row('PDF created', new Date(o.created).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'));
    for (i = 0; i < rows.length; i++) await rows[i]();
    await head('How dates were read');
    var det = o.parsed.order;
    await put('Order used: ' + ORDER[order] + '. ' + (o.orderChosenByUser ? 'This order was chosen by the person who made this PDF. ' + (det.certainty === 'certain' && det.order === order ? 'The file supports it: ' : 'Automatic check (' + det.certainty + ', suggested ' + ORDER[det.order] + '): ') : (det.certainty === 'certain' ? 'Certain: ' : 'Likely, not certain: ')) + det.reason, 9, L, R - L, INK, false, 13); y += 3;
    await put('Times are the local times written by the phone that exported the chat. The export does not name the time zone. Dates are shown as year-month-day.', 9, L, R - L, INK, false, 13);
    var notes = o.parsed.warnings.slice();
    if (o.missingMedia) notes.push(o.missingMedia + ' attachment(s) named in the chat are not in the source file.');
    if (o.withoutMedia) notes.push(o.withoutMedia + ' message(s) say that media was left out of the export.');
    if (notes.length) { await head('Notes from reading the file'); for (i = 0; i < notes.length; i++) { await put('\u2022 ' + notes[i], 9, L, R - L, INK, false, 13); y += 2; } }
    await head('People');
    var shown = Object.create(null); ms.forEach(function (m) { if (m.sender) shown[m.sender] = (shown[m.sender] || 0) + 1; });
    for (i = 0; i < o.parsed.participants.length; i++) {
      var pp = o.parsed.participants[i]; if (!shown[pp.name]) continue;
      if (y + 15 > BOT) await page();
      await one(pp.name, 9, L, 230, y + 10, INK, true);
      await one(shown[pp.name] + ' shown, ' + pp.count + ' in the whole file', 9, L + 250, R - L - 250, y + 10, INK, false); y += 15;
    }
    await head('What this document does not prove');
    await put('This PDF is a readable copy. It does not prove that the chat is real, complete or unchanged. An exported chat is a plain text file and can be edited before it is converted. The SHA-256 value only shows whether a file you hold is identical to the one used here. Keep the original export and the phone. A court or authority decides what it accepts. This is not legal advice.', 9, L, R - L, INK, false, 13);

    await page();
    var colour = Object.create(null); o.parsed.participants.forEach(function (p, i) { colour[p.name] = NAMES[i % NAMES.length]; });
    var X = L + 46, WID = R - X, index = [];
    for (i = 0; i < ms.length; i++) {
      var m = ms[i], day = m.t === null ? 'Date not readable' : P.fmtDate(m.t);
      if (day !== curDay) {
        if (y + 62 > BOT) await page();
        y += 6; pdf.rect(L, y, R - L, 17, [0.93, 0.94, 0.95]);
        pdf.text('B', 9, L + 6, y + 12, day + (m.t === null ? '' : '  ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(m.t).getUTCDay()]), INK);
        y += 25; curDay = day;
      }
      if (y + 30 > BOT) await page();
      var no = '#' + m.n; pdf.text('F', 7.5, L, y + 9, no, DIM);
      var time = m.t === null ? m.stamp : P.fmtTime(m.t, m.hasSeconds);
      if (m.type === 'system') {
        pdf.text('F', 8, X, y + 9, time, DIM); y += 0;
        var off = F.width(time, 8) + 8; y += 0; var yb = y; await put('System: ' + m.text, 8.5, X + off, WID - off, DIM, false, 12); if (y === yb) y += 12;
      } else {
        var nw = await one(m.sender, 9.5, X, WID - 150, y + 9, colour[m.sender] || INK, true);
        pdf.text('F', 8, X + nw + 8, y + 9, time, DIM);
        if (o.options.stamps && m.t !== null) await one('[' + m.stamp + ']', 7, R - 120, 120, y + 9, DIM, false, true);
        y += 13;
        if (m.attachment) {
          var a = await o.getMedia(m.attachment, o.options.thumbs);
          index.push([m.n, m.attachment, a]);
          if (a.jpeg) {
            var k = Math.min(170 / a.jpeg.w, 170 / a.jpeg.h, 1), iw = a.jpeg.w * k, ih = a.jpeg.h * k;
            if (y + ih + 30 > BOT) { await page(); pdf.text('F', 7.5, L, y + 9, no + ' (continued)', DIM); y += 14; }
            var key = 'm:' + m.attachment, nm = pdf.images.get(key); nm = nm ? nm.name : await pdf.addJpeg(key, a.jpeg.bytes, a.jpeg.w, a.jpeg.h);
            pdf.image(nm, X, y + 2, iw, ih); y += ih + 6;
          }
          await put('Attachment: ' + m.attachment + (a.missing ? ' (not in the source file)' : ' (' + a.size.toLocaleString('en-US') + ' bytes)'), 8, X, WID, DIM, false, 11);
        }
        if (m.text) await put(m.text, 10, X, WID, m.omitted ? DIM : INK, false, 14);
      }
      y += 6;
      if (o.progress && i % 100 === 0) { await o.progress(i / ms.length); }
    }
    if (!ms.length) await put('No messages match the selection.', 10, L, R - L, INK, false, 14);
    if (index.length) {
      await page(); await put('Attachments with SHA-256', 14, L, R - L, INK, true, 20); y += 4;
      for (i = 0; i < index.length; i++) {
        if (y + 26 > BOT) await page();
        pdf.text('F', 7.5, L, y + 8, '#' + index[i][0], DIM);
        await one(index[i][1], 8.5, X, WID, y + 8, INK, false); y += 12;
        pdf.text('F', 7.5, X, y + 8, index[i][2].missing ? 'not in the source file' : index[i][2].sha256, DIM); y += 14;
      }
    }
    var parts = await pdf.finish();
    return { parts: parts, pages: pageNo };
  }
  function pdfDate(t) { return 'D:' + new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z'; }
  /* "Page x of y" needs the number of pages, so the document is laid out twice. */
  async function build2(o) {
    o.imgCache = new Map();
    var p1 = o.progress; o.progress = p1 && function (v) { return p1(v / 2); };
    var a = await make(o); o.imgCache = new Map(); o.totalPages = a.pages; a = null;
    o.progress = p1 && function (v) { return p1(0.5 + v / 2); };
    return make(o);
  }
  return { build: build2, wrap: wrap, clean: clean };
});
