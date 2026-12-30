(function () {
  'use strict';
  var S = window.Seating, $ = function (id) { return document.getElementById(id); }, NS = 'http://www.w3.org/2000/svg', KEY = 'seating-plan-v1';
  var EXAMPLE = "Bride's family:\nAnna Example, Peter Example\nMaria Sample, Josef Sample\nAunt Olga (vegetarian)\nEma Sample, Leo Sample (child), Tina Sample (child)\n\nGroom's family:\nHelen Demo, Karl Demo\nUncle Bert\nSofia Demo, Marco Demo (gluten-free)\nGrandma Rose\n\nWork friends:\nTom Test, Lucy Test\nPriya Mock (vegan)\nDaniel Mock, Yuki Mock\nOmar Pattern\n\nOld friends:\nNina Model, Paul Model\nZuzana Vzorov\u00e1, J\u00e1n Vzor\nFrank Dummy";
  var blank = function () { return { title: '', text: '', tables: [], rules: [], seats: {}, pins: {}, spread: true, seed: 1, next: 1 }; };
  var st = blank(), guests = [], byName = {}, picked = null, undo = [], zoom = 1, view = null, timer = 0;

  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; }
  function sv(t, a, x) { var e = document.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); if (x !== undefined) e.textContent = x; return e; }
  function gid(n) { var g = byName[S.key(n || '')]; return g ? g.id : -1; }
  function table(id) { return st.tables.find(function (t) { return t.id === id; }); }
  function snap() { undo.push(JSON.stringify(st)); if (undo.length > 40) undo.shift(); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode: the plan lives until the page closes */ } }

  /* Seats and rules store names, because guest numbers change whenever the list is edited. */
  function readGuests() {
    var p = S.parseGuests(st.text); guests = p.guests; byName = Object.create(null); guests.forEach(function (g) { byName[S.key(g.name)] = g; });
    var seen = {}; st.tables.forEach(function (t) {
      var a = (st.seats[t.id] || []).slice(0, t.seats); while (a.length < t.seats) a.push(null);
      st.seats[t.id] = a.map(function (n) { var i = gid(n); if (i < 0 || seen[i]) return null; seen[i] = 1; return guests[i].name; });
    });
    Object.keys(st.seats).forEach(function (k) { if (!table(k)) delete st.seats[k]; });
    Object.keys(st.pins).forEach(function (n) { if (gid(n) < 0 || !where(n)) delete st.pins[n]; });
    return p.warnings;
  }
  function liveRules() { return st.rules.map(function (r) { return r.type === 'table' ? { type: 'table', a: gid(r.a), table: r.table } : { type: r.type, a: gid(r.a), b: gid(r.b) }; }).filter(function (r) { return r.a >= 0 && (r.type === 'table' ? table(r.table) : r.b >= 0); }); }
  function where(n) { for (var i = 0; i < st.tables.length; i++) { var k = st.seats[st.tables[i].id].indexOf(n); if (k >= 0) return { t: st.tables[i].id, i: k }; } return null; }
  function unseated() { return guests.filter(function (g) { return !where(g.name); }); }
  function msgs(id, list) { var u = $(id); u.textContent = ''; list.slice(0, 12).forEach(function (m) { u.append(el('li', m.level || 'warn', m.text || m)); }); if (list.length > 12) u.append(el('li', 'info', 'and ' + (list.length - 12) + ' more')); }

  // ---- sizes of tables on the plan
  function shape(t) {
    var n = t.seats, seats = [], i, a, R, w, h, per;
    if (t.shape === 'round') {
      R = Math.max(34, n * 30 / (2 * Math.PI)); for (i = 0; i < n; i++) { a = (i + 0.5) / n * 2 * Math.PI - Math.PI / 2; seats.push({ x: Math.cos(a) * (R + 13), y: Math.sin(a) * (R + 13), lx: Math.cos(a) * (R + 27) + (Math.cos(a) > 0 ? 3 : -3), ly: Math.sin(a) * (R + 26) + 4, an: Math.cos(a) > 0.01 ? 'start' : 'end', rot: 0 }); }
      return { round: R, seats: seats, bw: 2 * (R + 172), bh: 2 * (R + 42) };
    }
    per = t.shape === 'head' ? n : Math.ceil(n / 2); w = per * 34 + 14; h = 46;
    for (i = 0; i < n; i++) {
      var top = i < per, k = top ? i : n - 1 - i, x = -w / 2 + 24 + k * 34; if (t.shape === 'head') top = true;
      seats.push({ x: x, y: top ? -h / 2 - 13 : h / 2 + 13, lx: x + 2, ly: top ? -h / 2 - 27 : h / 2 + 30, an: 'start', rot: top ? -48 : 48 });
    }
    return { w: w, h: h, seats: seats, bw: w + 130, bh: h + (t.shape === 'head' ? 150 : 250), up: t.shape === 'head' ? 40 : 0 };
  }
  function place() { // give a position to tables that have none: rows, one-sided tables first
    var cols = Math.max(1, Math.ceil(Math.sqrt(st.tables.length * 0.9))), todo = st.tables.filter(function (t) { return t.x === undefined; });
    if (!todo.length) return;
    var y = 0; st.tables.forEach(function (t) { if (t.x !== undefined) y = Math.max(y, t.y + shape(t).bh / 2 + 10); });
    var rows = [], cur = []; todo.slice().sort(function (a, b) { return (b.shape === 'head') - (a.shape === 'head'); }).forEach(function (t) { if (t.shape === 'head') { rows.push([t]); return; } if (cur.length >= cols) { rows.push(cur); cur = []; } cur.push(t); }); if (cur.length) rows.push(cur);
    var W = Math.max.apply(null, rows.map(function (r) { return r.reduce(function (s, t) { return s + shape(t).bw; }, 0); }));
    rows.forEach(function (r) { var h = Math.max.apply(null, r.map(function (t) { return shape(t).bh; })), w = r.reduce(function (s, t) { return s + shape(t).bw; }, 0), x = (W - w) / 2; r.forEach(function (t) { var s = shape(t); t.x = Math.round(x + s.bw / 2); t.y = Math.round(y + h / 2 + (s.up || 0)); x += s.bw; }); y += h; });
  }
  function draw(forPrint) {
    place();
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, bad = {};
    st.tables.forEach(function (t) { var s = shape(t); x0 = Math.min(x0, t.x - s.bw / 2); x1 = Math.max(x1, t.x + s.bw / 2); y0 = Math.min(y0, t.y - s.bh / 2 - (s.up || 0)); y1 = Math.max(y1, t.y + s.bh / 2 - (s.up || 0)); });
    if (!st.tables.length) return null;
    var g = sv('svg', { viewBox: [x0, y0, x1 - x0, y1 - y0].join(' '), role: 'group', 'aria-label': 'Floor plan' });
    review().forEach(function (r) { if (r.level === 'bad') r.guests.forEach(function (i) { bad[i] = 1; }); });
    st.tables.forEach(function (t) {
      var s = shape(t), G = sv('g', { transform: 'translate(' + t.x + ' ' + t.y + ')', 'data-table': t.id, 'class': 'tbl' }), used = st.seats[t.id].filter(Boolean).length;
      G.append(s.round ? sv('circle', { r: s.round, 'class': 'top' }) : sv('rect', { x: -s.w / 2, y: -s.h / 2, width: s.w, height: s.h, rx: 5, 'class': 'top' }));
      var label = t.name.length > 16 ? t.name.slice(0, 15) + '\u2026' : t.name;
      G.append(sv('text', { y: -2, 'class': 'tn' }, label), sv('text', { y: 13, 'class': 'tu' }, used + ' of ' + t.seats));
      s.seats.forEach(function (p, i) {
        var n = st.seats[t.id][i], gg = n ? byName[S.key(n)] : null, cls = 'seat' + (n ? ' on' : '') + (n && st.pins[n] ? ' pin' : '') + (gg && bad[gg.id] ? ' alert' : '') + (n && picked === n ? ' sel' : '');
        var e = sv('g', { 'class': cls, 'data-seat': t.id + '|' + i });
        if (!forPrint) { e.setAttribute('tabindex', '0'); e.setAttribute('role', 'button'); e.setAttribute('aria-label', (n || 'Free seat') + ', ' + t.name + ', seat ' + (i + 1) + (n && st.pins[n] ? ', pinned' : '')); }
        e.append(sv('circle', { cx: p.x, cy: p.y, r: 8.5 }));
        if (n) { var nm = n.length > 20 ? n.slice(0, 19) + '\u2026' : n; e.append(sv('text', { x: p.lx, y: p.ly, 'text-anchor': p.an, transform: p.rot ? 'rotate(' + p.rot + ' ' + p.lx + ' ' + p.ly + ')' : '' }, nm + (gg && gg.note ? ' *' : ''))); }
        G.append(e);
      });
      g.append(G);
    });
    view = { w: x1 - x0, h: y1 - y0 };
    return g;
  }
  function review() { var s = {}; st.tables.forEach(function (t) { s[t.id] = st.seats[t.id].map(function (n) { return n ? gid(n) : null; }); }); return st.tables.length ? S.review(guests, st.tables, liveRules(), s) : []; }

  function render() {
    var w = readGuests(), seats = st.tables.reduce(function (a, t) { return a + t.seats; }, 0), started = guests.some(function (g) { return where(g.name); });
    $('gcount').textContent = guests.length + (guests.length === 1 ? ' guest' : ' guests'); msgs('gwarn', w);
    $('tcount').textContent = st.tables.length ? st.tables.length + (st.tables.length === 1 ? ' table, ' : ' tables, ') + seats + ' seats' : 'No tables yet.';
    var ul = $('tables'); ul.textContent = '';
    st.tables.forEach(function (t) {
      var li = el('li'), n = el('input'), c = el('input'), s = el('select'), x = el('button', 'x', '\u00d7'); n.value = t.name; n.maxLength = 30; n.setAttribute('aria-label', 'Table name'); c.type = 'number'; c.min = 1; c.max = 60; c.value = t.seats; c.setAttribute('aria-label', 'Seats at ' + t.name);
      ['round', 'long', 'head'].forEach(function (k) { var o = el('option', '', k === 'head' ? 'one-sided' : k); o.value = k; s.append(o); }); s.value = t.shape; s.setAttribute('aria-label', 'Shape of ' + t.name);
      n.onchange = function () { snap(); t.name = n.value.trim() || t.name; done(); };
      c.onchange = function () { var v = Math.round(+c.value); if (!(v >= 1 && v <= 60)) { c.value = t.seats; return; } snap(); t.seats = v; done(); };
      s.onchange = function () { snap(); t.shape = s.value; done(); };
      x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + t.name); x.onclick = function () { snap(); st.tables = st.tables.filter(function (o) { return o !== t; }); st.rules = st.rules.filter(function (r) { return r.table !== t.id; }); done(); };
      li.append(n, s, c, x); ul.append(li);
    });
    var dl = $('names'); dl.textContent = ''; guests.forEach(function (g) { var o = el('option'); o.value = g.name; dl.append(o); });
    var rs = $('rtab'), old = rs.value; rs.textContent = ''; st.tables.forEach(function (t) { var o = el('option', '', t.name); o.value = t.id; rs.append(o); }); if (table(old)) rs.value = old;
    var rl = $('rules'); rl.textContent = '';
    st.rules.forEach(function (r) {
      var gone = gid(r.a) < 0 || (r.type !== 'table' && gid(r.b) < 0), li = el('li', gone ? 'gone' : ''), x = el('button', 'x', '\u00d7');
      li.append(el('span', '', r.a + { apart: ' not with ', together: ' with ', table: ' at ' }[r.type] + (r.type === 'table' ? (table(r.table) || {}).name : r.b) + (gone ? ' (no longer on the list)' : ''))); x.type = 'button'; x.setAttribute('aria-label', 'Remove rule'); x.onclick = function () { snap(); st.rules = st.rules.filter(function (o) { return o !== r; }); done(); }; li.append(x); rl.append(li);
    });
    msgs('conflicts', guests.length && st.tables.length ? S.check(guests, st.tables, liveRules()) : []);
    msgs('review', started ? review().filter(function (r) { return !/has no seat/.test(r.text); }).sort(function (a, b) { var o = { bad: 0, warn: 1, info: 2 }; return o[a.level] - o[b.level]; }) : []);
    if (started && !unseated().length && !$('review').querySelector('.bad,.warn')) { $('review').prepend(el('li', 'good', 'Everybody has a seat, all rules are kept and no group is split.')); }
    var tray = $('tray'); tray.textContent = ''; var un = unseated();
    if (un.length && st.tables.length) { tray.append(el('b', '', un.length + ' without a seat')); un.forEach(function (g) { var b = el('button', 'chip' + (picked === g.name ? ' sel' : ''), g.name); b.type = 'button'; b.dataset.guest = g.name; tray.append(b); }); }
    var room = $('room'), svg = draw(), sx = room.scrollLeft, sy = room.scrollTop; room.textContent = '';
    if (svg) { room.append(svg); size(); room.scrollLeft = sx; room.scrollTop = sy; } else room.append(el('p', 'empty', 'Add guests and tables on the left, then arrange them.'));
    $('arrange').disabled = $('again').disabled = !guests.length || !st.tables.length; $('undo').disabled = !undo.length; $('unpin').disabled = !Object.keys(st.pins).length;
    var over = !isPro() && guests.length > FREE.guests; ['az', 'cards', 'signs'].forEach(function (k) { document.querySelector('[data-print=' + k + ']').disabled = over || !started; }); ['plan', 'tables'].forEach(function (k) { document.querySelector('[data-print=' + k + ']').disabled = !started; });
    $('limit').textContent = over ? 'Free for any size: planning, floor plan and table lists. The A to Z list, place cards and table signs are free up to ' + FREE.guests + ' guests and need the paid version for larger events.' : '';
  }
  function size() { var s = $('room').firstChild; if (!view || !s.style) return; var fit = Math.max(0.55, Math.min(1.25, ($('room').clientWidth - 4) / view.w)); s.style.width = Math.round(view.w * fit * zoom) + 'px'; s.style.height = Math.round(view.h * fit * zoom) + 'px'; }
  function done() { render(); save(); }

  function flush() { clearTimeout(timer); st.text = $('guests').value; readGuests(); } // typed text may still be waiting
  function run(newSeed) {
    if (newSeed) st.seed++; snap(); flush();
    var pins = {}; Object.keys(st.pins).forEach(function (n) { var w = where(n); if (w && gid(n) >= 0) pins[gid(n)] = w.t; });
    var old = {}; Object.keys(st.pins).forEach(function (n) { old[n] = where(n); });
    var r = S.arrange(guests, st.tables, liveRules(), { seed: st.seed, spread: st.spread, pins: pins });
    st.tables.forEach(function (t) { st.seats[t.id] = r.seating[t.id].map(function (i) { return i === null ? null : guests[i].name; }); });
    // Pinned guests also keep their chair.
    Object.keys(old).forEach(function (n) { var o = old[n], a = o && st.seats[o.t]; if (!a) return; var k = a.indexOf(n); if (k >= 0 && k !== o.i) { a[k] = a[o.i]; a[o.i] = n; } });
    picked = null; $('hint').textContent = 'Drag a guest to another seat, or select a guest and then a seat. Guests you move are pinned and stay there when you arrange again. Drag a table to move it.'; done();
  }
  function move(name, tid, i) {
    var t = table(tid); if (!t) return; var from = where(name), a = st.seats[tid];
    if (i === null) { if (from && from.t === tid) return; i = a.indexOf(null); if (i < 0) { $('hint').textContent = t.name + ' is full. Drop the guest on a person to swap seats.'; return; } }
    if (from && from.t === tid && from.i === i) return;
    snap(); var other = a[i]; if (from) st.seats[from.t][from.i] = other; a[i] = name; st.pins[name] = 1; if (other && from) st.pins[other] = 1; if (other && !from) delete st.pins[other];
    $('hint').textContent = name + ' now sits at ' + t.name + (other ? (from ? ' and swapped with ' + other : '. ' + other + ' lost the seat') : '') + '.'; picked = null; done();
  }

  // ---- pointer: drag a guest or a table; a press without movement selects
  var drag = null;
  function target(x, y) { var e = document.elementFromPoint(x, y); if (!e || !e.closest) return null; var s = e.closest('[data-seat]'), t = e.closest('[data-table]'); if (s) { var k = s.dataset.seat.split('|'); return { t: k[0], i: +k[1] }; } return t ? { t: t.dataset.table, i: null } : (e.closest('#tray') ? { tray: true } : null); }
  function nameAt(e) { var s = e.closest('[data-seat]'), c = e.closest('[data-guest]'); if (c) return c.dataset.guest; if (s) { var k = s.dataset.seat.split('|'); return st.seats[k[0]][+k[1]]; } return null; }
  function choose(e) {
    var n = nameAt(e), s = e.closest('[data-seat]'), t = e.closest('[data-table]');
    if (picked && (s || t)) { if (picked === n) { picked = null; render(); return; } var k = s ? s.dataset.seat.split('|') : [t.dataset.table, null]; move(picked, k[0], k[1] === null ? null : +k[1]); return; }
    picked = n && n !== picked ? n : null; if (picked) $('hint').textContent = picked + ' is selected. Now choose a seat.'; render();
  }
  function down(e) {
    if (e.button) return; var n = nameAt(e.target), t = e.target.closest('[data-table]'), s = e.target.closest('[data-seat]');
    if (!n && !t) return;
    drag = { name: n, table: !s && t ? t.dataset.table : null, x: e.clientX, y: e.clientY, el: e.target, moved: false, id: e.pointerId };
    if (e.pointerType !== 'touch') e.preventDefault(); else if (e.target.releasePointerCapture && e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
  }
  $('room').addEventListener('pointerdown', down); $('tray').addEventListener('pointerdown', down);
  document.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return; var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) { drag.moved = true; if (drag.name) { drag.ghost = el('div', 'ghost', drag.name); document.body.append(drag.ghost); } else if (drag.table) snap(); }
    if (drag.ghost) { drag.ghost.style.transform = 'translate(' + (e.clientX + 10) + 'px,' + (e.clientY + 8) + 'px)'; document.querySelectorAll('.over').forEach(function (o) { o.classList.remove('over'); }); var o = document.elementFromPoint(e.clientX, e.clientY); o = o && o.closest && (o.closest('[data-seat]') || o.closest('[data-table]')); if (o) o.classList.add('over'); }
    else if (drag.table) { var t = table(drag.table), k = view.w / $('room').firstChild.getBoundingClientRect().width; if (drag.tx === undefined) { drag.tx = t.x; drag.ty = t.y; } t.x = Math.round(drag.tx + dx * k); t.y = Math.round(drag.ty + dy * k); var G = $('room').querySelector('[data-table="' + t.id + '"]'); G.setAttribute('transform', 'translate(' + t.x + ' ' + t.y + ')'); }
  });
  document.addEventListener('pointerup', function (e) {
    if (!drag || e.pointerId !== drag.id) return; var d = drag; drag = null; if (d.ghost) d.ghost.remove();
    if (!d.moved) { choose(d.el); return; }
    if (d.name) { var to = target(e.clientX, e.clientY); if (to && to.tray) { var w = where(d.name); if (w) { snap(); st.seats[w.t][w.i] = null; delete st.pins[d.name]; } done(); } else if (to) move(d.name, to.t, to.i); else render(); }
    else done();
  });
  document.addEventListener('pointercancel', function () { if (drag && drag.ghost) drag.ghost.remove(); drag = null; });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && picked) { picked = null; render(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('[data-seat],[data-guest]')) { e.preventDefault(); var s = e.target.dataset.seat; choose(e.target); if (s) { var q = $('room').querySelector('[data-seat="' + s + '"]'); if (q) q.focus(); } }
  });

  // ---- print sheets
  function people(t) { return st.seats[t.id].filter(Boolean).map(function (n) { return byName[S.key(n)]; }); }
  function sheet(kind) {
    var P = $('print'), title = st.title || 'Seating plan', d; P.textContent = ''; P.className = 'k-' + kind;
    if (kind === 'plan') { d = el('section', 'landscape'); d.append(el('h1', '', title), draw(true)); if (guests.some(function (g) { return g.note; })) d.append(el('p', '', '* has a note, see the table lists')); P.append(d); }
    if (kind === 'tables') {
      P.append(el('h1', '', title)); d = el('div', 'cols');
      st.tables.forEach(function (t) { var b = el('section', 'box'), ol = el('ol'); b.append(el('h2', '', t.name)); people(t).forEach(function (g) { var li = el('li', '', g.name); if (g.note) li.append(el('span', 'nt', ' (' + g.note + ')')); ol.append(li); }); b.append(ol); d.append(b); }); P.append(d);
      var notes = {}; guests.forEach(function (g) { g.note.split(',').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (x) { var w = where(g.name); (notes[x] = notes[x] || []).push(g.name + (w ? ', ' + table(w.t).name : '')); }); });
      if (Object.keys(notes).length) { var b = el('section', 'box wide'); b.append(el('h2', '', 'Notes for the kitchen')); Object.keys(notes).sort().forEach(function (k) { b.append(el('p', '', k + ' (' + notes[k].length + '): ' + notes[k].join('; '))); }); P.append(b); }
      var un = unseated(); if (un.length) P.append(el('p', '', 'Without a seat: ' + un.map(function (g) { return g.name; }).join(', ')));
    }
    if (kind === 'az') { P.append(el('h1', '', title)); d = el('div', 'az'); guests.filter(function (g) { return where(g.name); }).sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (g) { var p = el('p'); p.append(el('span', '', g.name), el('b', '', table(where(g.name).t).name)); d.append(p); }); P.append(d); }
    if (kind === 'cards') { var fold = $('fold').checked, per = fold ? 4 : 10, list = []; st.tables.forEach(function (t) { people(t).forEach(function (g) { list.push([g, t]); }); }); for (var i = 0; i < list.length; i += per) { d = el('section', 'cardpage'); list.slice(i, i + per).forEach(function (x) { var c = el('div', fold ? 'card fold' : 'card'), f = function (cls) { var h = el('div', cls); h.append(el('strong', x[0].name.length > 18 ? 'small' : '', x[0].name), el('span', '', x[1].name)); if ($('mark').checked && x[0].note) h.append(el('em', '', x[0].note)); return h; }; if (fold) c.append(f('half back')); c.append(f('half')); d.append(c); }); P.append(d); } }
    if (kind === 'signs') st.tables.forEach(function (t) { d = el('section', 'sign'); d.append(el('h1', '', t.name)); people(t).forEach(function (g) { d.append(el('p', '', g.name)); }); P.append(d); });
    P.append(el('p', 'made', ''));
    window.print();
  }
  document.querySelectorAll('[data-print]').forEach(function (b) { b.onclick = function () { sheet(b.dataset.print); }; });

  // ---- inputs
  $('guests').addEventListener('input', function () { var v = this.value; clearTimeout(timer); timer = setTimeout(function () { snap(); st.text = v; done(); }, 250); });
  function sync() { $('guests').value = st.text; $('title').value = st.title; $('spread').checked = st.spread; }
  $('title').oninput = function () { st.title = this.value.trim(); save(); }; $('spread').onchange = function () { st.spread = this.checked; save(); };
  function addTables(n, shape, seats) { for (var i = 0; i < n && st.tables.length < 100; i++) { var k = st.tables.length + 1, nm; do nm = 'Table ' + k++; while (st.tables.some(function (t) { return t.name === nm; })); if (shape === 'head' && !st.tables.some(function (t) { return t.name === 'Head table'; })) nm = 'Head table'; st.tables.push({ id: 't' + st.next++, name: nm, seats: seats, shape: shape }); } }
  $('addTables').onsubmit = function (e) { e.preventDefault(); snap(); addTables(+$('tn').value, $('ts').value, +$('tc').value); done(); };
  $('rt').onchange = function () { var t = this.value === 'table'; $('rbl').hidden = t; $('rtl').hidden = !t; };
  $('addRule').onsubmit = function (e) {
    e.preventDefault(); flush(); var type = $('rt').value, a = gid($('ra').value), b = gid($('rb').value), err = '';
    if (a < 0) err = 'Choose a first guest from the list.'; else if (type === 'table') { if (!$('rtab').value) err = 'Add a table first.'; } else if (b < 0) err = 'Choose a second guest from the list.'; else if (a === b) err = 'Choose two different guests.';
    $('rerr').hidden = !err; $('rerr').textContent = err; if (err) return;
    var r = type === 'table' ? { type: type, a: guests[a].name, table: $('rtab').value } : { type: type, a: guests[a].name, b: guests[b].name };
    snap(); if (type === 'table') st.rules = st.rules.filter(function (o) { return !(o.type === 'table' && o.a === r.a); }); if (!st.rules.some(function (o) { return o.type === r.type && r.type !== 'table' && ((o.a === r.a && o.b === r.b) || (o.a === r.b && o.b === r.a)); })) st.rules.push(r); $('ra').value = $('rb').value = ''; $('ra').focus(); done();
  };
  $('arrange').onclick = function () { run(false); }; $('again').onclick = function () { run(true); };
  $('undo').onclick = function () { if (undo.length) { st = JSON.parse(undo.pop()); picked = null; sync(); done(); } };
  $('unpin').onclick = function () { snap(); st.pins = {}; done(); };
  $('zi').onclick = function () { zoom = Math.min(3, zoom * 1.25); size(); }; $('zo').onclick = function () { zoom = Math.max(0.4, zoom / 1.25); size(); }; window.addEventListener('resize', size);
  $('csv').onchange = async function () { var f = this.files[0]; this.value = ''; if (!f) return; var b = new Uint8Array(await f.arrayBuffer()), t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { t = new TextDecoder('windows-1250').decode(b); } snap(); st.text = (st.text.trim() ? st.text.trim() + '\n\n' : '') + S.fromCsv(t); sync(); done(); };
  $('sample').onclick = function () { snap(); st = blank(); st.text = EXAMPLE; addTables(1, 'head', 4); addTables(3, 'round', 8); st.title = 'Example party'; st.rules = [{ type: 'apart', a: 'Aunt Olga', b: 'Uncle Bert' }, { type: 'table', a: 'Anna Example', table: 't1' }]; sync(); run(false); };
  $('clear').onclick = function () { snap(); st = blank(); picked = null; sync(); done(); };
  $('save').onclick = function () { var a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(st, null, 1)], { type: 'application/json' })); a.download = (st.title || 'seating plan').replace(/[\\/:*?"<>|]+/g, ' ') + '.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); };
  function adopt(o) { // take only what is understood, so that a damaged file cannot break the page
    if (!o || typeof o.text !== 'string' || !Array.isArray(o.tables)) throw new Error('This is not a saved seating plan.');
    var n = blank(); n.text = o.text; n.title = String(o.title || ''); n.spread = o.spread !== false; n.seed = +o.seed || 1;
    o.tables.slice(0, 100).forEach(function (t, i) { var s = Math.round(+t.seats); if (!(s >= 1 && s <= 60)) return; var x = { id: /^t\d+$/.test(t.id) ? t.id : 't' + (9000 + i), name: String(t.name || 'Table').slice(0, 30), seats: s, shape: ['round', 'long', 'head'].indexOf(t.shape) >= 0 ? t.shape : 'round' }; if (isFinite(t.x) && isFinite(t.y) && t.x !== null && t.y !== null) { x.x = +t.x; x.y = +t.y; } n.tables.push(x); n.next = Math.max(n.next, +x.id.slice(1) + 1); });
    n.tables.forEach(function (t) { var a = o.seats && o.seats[t.id]; n.seats[t.id] = Array.isArray(a) ? a.map(function (v) { return typeof v === 'string' ? v : null; }) : []; });
    (Array.isArray(o.rules) ? o.rules : []).forEach(function (r) { if (r && ['apart', 'together', 'table'].indexOf(r.type) >= 0 && typeof r.a === 'string') n.rules.push(r.type === 'table' ? { type: 'table', a: r.a, table: String(r.table) } : { type: r.type, a: r.a, b: String(r.b) }); });
    Object.keys(o.pins || {}).forEach(function (k) { n.pins[k] = 1; }); return n;
  }
  $('load').onchange = async function () { var f = this.files[0]; this.value = ''; if (!f) return; try { var n = adopt(JSON.parse(await f.text())); snap(); st = n; sync(); done(); } catch (e) { $('hint').textContent = 'The file could not be opened: ' + e.message; } };
  try { var old = JSON.parse(localStorage.getItem(KEY)); if (old) st = adopt(old); } catch (e) { /* start empty */ }
  sync(); render();
})();
