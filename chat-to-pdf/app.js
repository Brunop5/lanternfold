(function () {
  'use strict';
  var FREE_MESSAGES = 200;
  /* The ONE switch between the free and the paid version. Stub: replace with a real licence check. */
  function isPro() { return true; }

  var P = window.ChatParser, Fi = window.ChatFiles, R = window.ChatReport, $ = function (id) { return document.getElementById(id); };
  var st = null, url = null;

  // ---- text drawing for emoji, Arabic, Hebrew, Chinese and so on
  var FAMILY = '"Noto Sans",system-ui,"Segoe UI","Helvetica Neue",Arial,"Noto Sans Arabic","Noto Sans Hebrew","Noto Sans CJK SC","Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  function makeRaster() {
    var c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), S = 3, cache = new Map();
    return {
      measure: function (s, size, bold) {
        var k = (bold ? 'b' : '') + s, v = cache.get(k);
        if (v === undefined) { x.font = (bold ? 'bold ' : '') + '100px ' + FAMILY; x.direction = 'ltr'; v = x.measureText(s).width / 100; if (cache.size > 50000) cache.clear(); cache.set(k, v); }
        return v * size;
      },
      draw: function (s, size, bold, rgb, dir) {
        var w = this.measure(s, size, bold), pad = 1.5, asc = size * 1.15, h = size * 1.6;
        c.width = Math.ceil((w + 2 * pad) * S); c.height = Math.ceil(h * S);
        x.setTransform(S, 0, 0, S, 0, 0); x.font = (bold ? 'bold ' : '') + size + 'px ' + FAMILY;
        x.direction = dir; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
        x.fillStyle = 'rgb(' + rgb.map(function (v) { return Math.round(v * 255); }).join() + ')';
        x.fillText(s, pad, asc);
        return { data: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, ax: pad, asc: asc, wpt: c.width / S, hpt: c.height / S };
      }
    };
  }
  function b64(s) { var b = atob(s), r = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) r[i] = b.charCodeAt(i); return r; }
  function base(n) { return n.replace(/^.*[\\/]/, ''); }
  function show(id, t) { $(id).hidden = !t; $(id).textContent = t || ''; }
  var idle = function () { return new Promise(function (r) { setTimeout(r, 0); }); };

  async function open(file) {
    show('error', ''); show('busy', 'Reading ' + file.name + '\u2026'); $('work').hidden = true; clearResult();
    try {
      var s = { file: file, name: file.name, media: null, entries: {} }, bytes;
      var sig = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      s.sha256 = await Fi.sha256Blob(file, function (v) { show('busy', 'Calculating SHA-256: ' + Math.round(v * 100) + '%'); });
      if (sig[0] === 0x50 && sig[1] === 0x4b) {
        var es = await Fi.readZip(file), txt = es.filter(function (e) { return /\.txt$/i.test(e.name); });
        var pick = txt.filter(function (e) { return base(e.name) === '_chat.txt'; })[0] || txt.filter(function (e) { return /whatsapp/i.test(base(e.name)); })[0] || txt.sort(function (a, b) { return b.size - a.size; })[0];
        if (!pick) throw new Error('There is no chat text (.txt) in this ZIP file. Choose the file that WhatsApp made when you exported the chat.');
        es.forEach(function (e) { if (e !== pick) s.entries[base(e.name).normalize('NFC')] = e; });
        bytes = await pick.read(); s.textName = base(pick.name); s.textSha256 = Fi.sha256(bytes); s.media = s.entries;
      } else {
        if (file.size > 200 << 20) throw new Error('This text file is larger than 200 MB, too large for the browser.');
        bytes = new Uint8Array(await file.arrayBuffer());
      }
      s.text = Fi.decodeText(bytes); s.order = null; s.mediaCache = {};
      s.parsed = P.parse(s.text, { media: s.media });
      if (!s.parsed.messages.length) throw new Error('No WhatsApp messages were found in ' + (s.textName || s.name) + '. Choose the .txt or .zip that WhatsApp made when you exported the chat. If it is one, its date format is new to this tool.');
      st = s; document.body.classList.add('loaded'); $('tryit').hidden = true;
      var t = (s.textName && s.textName !== '_chat.txt' ? s.textName : s.name).replace(/\.(zip|txt)$/i, '');
      $('title').value = t; $('from').value = $('to').value = '';
      people(); dates(); refresh(); $('work').hidden = false; show('busy', '');
    } catch (e) { show('busy', ''); show('error', e.message || String(e)); }
  }
  function dates() {
    var o = st.parsed.order, box = $('datebox'), ch = $('dateChoices'), ask = o.certainty === 'ambiguous' || o.certainty === 'conflict';
    box.hidden = o.certainty === 'certain'; box.classList.toggle('ask', ask && !st.order);
    $('dateReason').textContent = o.reason + (ask ? ' Choose the right one before you create the PDF.' : ' If it looks wrong, change it here.');
    ch.textContent = '';
    var ex = st.parsed.messages[0].stamp;
    ['DMY', 'MDY', 'YMD'].filter(function (x) { return o.options.indexOf(x) >= 0; }).forEach(function (x) {
      var d = P.parse(st.text.slice(0, 5000), { order: x }).messages[0], l = document.createElement('label'), r = document.createElement('input');
      r.type = 'radio'; r.name = 'order'; r.value = x; r.checked = st.order ? st.order === x : (!ask && o.order === x);
      r.onchange = function () { st.order = x; st.parsed = P.parse(st.text, { media: st.media, order: x }); box.classList.remove('ask'); refresh(); };
      l.append(r, { DMY: 'Day first', MDY: 'Month first', YMD: 'Year first' }[x] + ': ' + ex + ' is ' + (d && d.t !== null ? new Date(d.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'not a real date'));
      ch.append(l);
    });
  }
  function people() {
    var b = $('people'); b.textContent = '';
    st.parsed.participants.forEach(function (p) {
      var l = document.createElement('label'), c = document.createElement('input'), n = document.createElement('span');
      c.type = 'checkbox'; c.checked = true; c.value = p.name; n.textContent = p.count.toLocaleString('en-US'); var nm = document.createElement('bdi'); nm.textContent = p.name;
      l.append(c, nm, n); b.append(l);
    });
  }
  function selected() {
    var hide = Object.create(null); $('people').querySelectorAll('input:not(:checked)').forEach(function (c) { hide[c.value] = 1; });
    return { from: $('from').value, to: $('to').value, hideSenders: hide, system: $('system').checked, hidden: Object.keys(hide).length };
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function stamp(t) { return t === null ? 'unknown' : P.fmtDate(t) + ' ' + P.fmtTime(t); }
  function refresh() {
    clearResult();
    var a = st.parsed.messages, f = selected(); st.sel = P.filter(a, f);
    var n = st.sel.length, days = null, list = $('messages'), fr = document.createDocumentFragment();
    $('selection').textContent = n.toLocaleString('en-US') + ' of ' + a.length.toLocaleString('en-US') + ' messages selected';
    show('limit', !isPro() && n > FREE_MESSAGES ? 'The free version puts the first ' + FREE_MESSAGES + ' selected messages into the PDF. Use the dates to choose which ones.' : '');
    var need = !st.order && /ambiguous|conflict/.test(st.parsed.order.certainty);
    $('make').disabled = !n || need || (f.from && f.to && f.from > f.to); $('make').textContent = need ? 'First choose day or month first' : 'Create PDF';
    var facts = $('facts'); facts.textContent = '';
    var ts = a.map(function (m) { return m.t; }).filter(function (t) { return t !== null; }), lo = Infinity, hi = -Infinity; ts.forEach(function (t) { lo = Math.min(lo, t); hi = Math.max(hi, t); });
    [['Source', st.name + (st.textName ? ' (' + st.textName + ')' : '')], ['Whole chat', ts.length ? stamp(lo) + ' to ' + stamp(hi) : 'unknown'], ['Media files', st.media ? String(Object.keys(st.media).length) : 'none (text only)'], ['SHA-256', st.sha256]].forEach(function (r) { facts.append(el('dt', '', r[0]), el('dd', r[0] === 'SHA-256' ? 'hash' : '', r[1])); });
    var ul = $('notes'); ul.textContent = ''; st.parsed.warnings.forEach(function (w) { ul.append(el('li', '', w)); });
    st.sel.slice(0, 200).forEach(function (m) {
      var d = m.t === null ? 'Date not readable' : P.fmtDate(m.t);
      if (d !== days) { var dl = el('li', 'day', d); dl.style.display = 'block'; fr.append(dl); days = d; }
      var li = el('li'), b = el('div'); li.append(el('span', 'no', '#' + m.n), b);
      var tm = el('time', '', m.t === null ? m.stamp : P.fmtTime(m.t, m.hasSeconds));
      if (m.type === 'system') { var sy = el('div', 'sys txt', m.text); sy.append(tm); b.append(sy); }
      else { var w = el('div', 'who'); var bd = el('bdi', '', m.sender); w.append(bd, tm); b.append(w); if (m.attachment) b.append(el('div', 'sys', 'Attachment: ' + m.attachment + (has(m.attachment) ? '' : ' (not in the file)'))); if (m.text) { var tx = el('div', 'txt', m.text); tx.dir = 'auto'; b.append(tx); } }
      fr.append(li);
    });
    list.textContent = ''; list.append(fr);
    $('more').textContent = n > 200 ? 'The preview shows the first 200 messages.' : '';
  }
  function has(n) { return !!(st.media && Object.prototype.hasOwnProperty.call(st.media, n.normalize('NFC'))); }
  function clearResult() { if (url) URL.revokeObjectURL(url); url = null; $('result').textContent = ''; $('progress').hidden = true; }

  async function media(s, name, thumbs) {
    var k = name.normalize('NFC'); if (s.mediaCache[k]) return s.mediaCache[k];
    var e = s.media && Object.prototype.hasOwnProperty.call(s.media, k) ? s.media[k] : null;
    if (!e) return (s.mediaCache[k] = { missing: true, size: 0, jpeg: null });
    var r = { size: e.size, sha256: '', jpeg: null }, by;
    try { by = await e.read(); } catch (x) { r.sha256 = 'could not be read: ' + x.message; return (s.mediaCache[k] = r); }
    r.sha256 = Fi.sha256(by);
    if (thumbs && /\.(jpe?g|png|webp|gif|avif|bmp|heic)$/i.test(k)) {
      try {
        var bm = await createImageBitmap(new Blob([by])), q = Math.min(1, 700 / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bm.width * q)); c.height = Math.max(1, Math.round(bm.height * q));
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(bm, 0, 0, c.width, c.height); bm.close();
        var j = await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.8); });
        r.jpeg = { bytes: new Uint8Array(await j.arrayBuffer()), w: c.width, h: c.height };
      } catch (x2) { /* The browser cannot show this format: the file is still listed with its hash. */ }
    }
    return (s.mediaCache[k] = r);
  }
  async function create(ev) {
    ev.preventDefault(); clearResult(); show('error', '');
    var s = st, f = selected(), ms = s.sel, limited = false;
    if (!isPro() && ms.length > FREE_MESSAGES) { ms = ms.slice(0, FREE_MESSAGES); limited = true; }
    var parts = [];
    if (f.from || f.to) parts.push((f.from || 'start') + ' to ' + (f.to || 'end')); else parts.push('All dates');
    if (f.hidden) parts.push(f.hidden + ' people left out'); if (!f.system) parts.push('system notes left out');
    $('make').disabled = true; $('progress').hidden = false; $('progress').value = 0; s.mediaCache = {};
    try {
      var out = await R.build({
        parsed: s.parsed, messages: ms, title: $('title').value.trim() || 'Chat', filterText: parts.join(', '), limited: limited,
        source: { name: s.name, size: s.file.size, sha256: s.sha256, textName: s.textName, textSha256: s.textSha256 }, paper: $('paper').value,
        options: { thumbs: $('thumbs').checked, stamps: $('stamps').checked }, orderChosenByUser: !!s.order, created: Date.now(),
        missingMedia: s.media ? ms.filter(function (m) { return m.attachment && !has(m.attachment); }).length : 0, withoutMedia: ms.filter(function (m) { return m.omitted || (m.attachment && !s.media); }).length,
        fonts: { regular: b64(window.CHAT_FONTS.regular), bold: b64(window.CHAT_FONTS.bold) }, raster: makeRaster(),
        getMedia: function (n, t) { return media(s, n, t); }, progress: function (v) { $('progress').value = v; return idle(); }
      });
      var blob = new Blob(out.parts, { type: 'application/pdf' }), a = el('a', 'save', 'Save the PDF (' + out.pages + (out.pages === 1 ? ' page, ' : ' pages, ') + (blob.size > 1e6 ? (blob.size / 1e6).toFixed(1) + ' MB' : Math.ceil(blob.size / 1e3) + ' kB') + ')');
      url = URL.createObjectURL(blob); a.href = url; a.download = ($('title').value.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'chat') + '.pdf';
      var h = el('p'); h.append('SHA-256 of this PDF: ', el('span', 'hash', await Fi.sha256Blob(blob)));
      $('result').append(a, h);
    } catch (e) { show('error', 'The PDF could not be made: ' + (e.message || e)); console.error(e); }
    $('progress').hidden = true; $('make').disabled = false;
  }

  $('file').addEventListener('change', function () { if (this.files[0]) open(this.files[0]); this.value = ''; });
  var dz = $('drop');
  ['dragover', 'dragenter'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); dz.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); dz.classList.remove('over'); }); });
  document.addEventListener('drop', function (e) { if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]); });
  ['from', 'to', 'system', 'people'].forEach(function (id) { $(id).addEventListener('change', refresh); });
  ['title', 'paper', 'thumbs', 'stamps'].forEach(function (id) { $(id).addEventListener('input', clearResult); });
  $('settings').addEventListener('submit', create);
  $('sample').addEventListener('click', function () {
    var t = '\u200e[14.03.25, 08:58:10] Lake trip: \u200eMessages and calls are end-to-end encrypted.\n[14.03.25, 09:02:41] Mia Example: Morning! Who has the keys to the cabin? \ud83d\udd11\n[14.03.25, 09:04:03] Jonas Beispiel: I do. Ich bringe sie mit.\nTwo sets, one is spare.\n[14.03.25, 09:05:55] Zuzana Vzorov\u00e1: V\u00fdborne, pr\u00eddem o \u0161tvrtej \ud83d\udc4d\ud83c\udffd\n[14.03.25, 09:07:12] \u0644\u064a\u0644\u0649: \u0635\u0628\u0627\u062d \u0627\u0644\u062e\u064a\u0631\u060c \u0633\u0623\u0635\u0644 \u0627\u0644\u0633\u0627\u0639\u0629 17:30\n[15.03.25, 18:20:00] Mia Example: \u200eimage omitted\n[15.03.25, 18:21:30] Jonas Beispiel: Great photo \u2764\ufe0f See you next month: 12.04.\n';
    open(new File([t], 'Made-up sample chat.txt', { type: 'text/plain' }));
  });
})();
