/* Seating engine: guest list text, rules, table assignment, seat order. No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Seating = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6d2b79f5) | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function key(s) { return s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim(); }

  /* One line = people who sit together. Commas, "&" or "+" separate names. "Work friends:" starts a circle.
     (Text in brackets) is a note such as a diet. */
  function parseGuests(text) {
    var guests = [], warnings = [], seen = Object.create(null), circle = '', party = 0;
    text.normalize('NFC').split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim(); if (!line || line[0] === '#') return;
      // List marks from other programs: "- ", "* ", "1. ", "2) "
      line = line.replace(/^(?:[-\u2013\u2014*\u2022\u00b7\u25aa\u25cf\u2610]\s*|\d{1,3}[.)]\s+)(?=\S)/, '');
      if (/:$/.test(line)) { circle = line.slice(0, -1).trim(); return; }
      var inl = /^([^,;:&+()]{2,40}):\s+(\S.*)$/.exec(line); if (inl) { circle = inl[1].trim(); line = inl[2]; }
      // A title after a comma belongs to the name before it.
      line = line.replace(/,\s*((?:ph\.?\s?d|m\.?d|jr|sr|mba|csc|drsc|esq|ii|iii|iv)\.?)(?=\s*(?:[,;&+(]|$))/gi, ' $1');
      line = line.replace(/\s+(?:and|und)\s+(?![^(]*\))/gi, ' & ');
      party++;
      var parts = [], buf = '', depth = 0;
      for (var i = 0; i < line.length; i++) {
        var c = line[i];
        if (c === '(') depth++; if (c === ')') depth = Math.max(0, depth - 1);
        if (!depth && (c === ',' || c === ';' || c === '&' || (c === '+' && /\s|^$/.test(line[i - 1] || '')))) { parts.push(buf); buf = ''; } else buf += c;
      }
      parts.push(buf);
      parts.forEach(function (p) {
        var note = [], name = p.replace(/\(([^)]*)\)?/g, function (_, n) { if (n.trim()) note.push(n.trim()); return ' '; }).replace(/\s+/g, ' ').trim();
        if (!name) return;
        // "Mark +1" or "Mark +2 kids": companions without a name
        var plus = /^(\d{1,2})(?:\s+(.+))?$/.exec(name), host = plus && guests.length && guests[guests.length - 1].party === party ? guests.filter(function (g) { return g.party === party; })[0].name : '';
        if (host && +plus[1] >= 1 && +plus[1] <= 20) { for (var q = 1; q <= +plus[1]; q++) push(host + "'s " + (plus[2] || 'guest') + (+plus[1] > 1 ? ' ' + q : ''), note); return; }
        push(name, note);
      });
      function push(name, note) {
        var k = key(name);
        if (seen[k]) { seen[k]++; warnings.push('"' + name + '" is on the list more than once. The next one is called "' + name + ' (' + seen[k] + ')".'); name += ' (' + seen[k] + ')'; k = key(name); }
        seen[k] = 1;
        guests.push({ id: guests.length, name: name, party: party, circle: circle, note: note.join(', ') });
      }
    });
    return { guests: guests, warnings: warnings };
  }

  /* CSV or tab-separated text -> guest list text. Knows common column names. */
  function csvRows(t) {
    t = t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/^\s*"?sep=.\s*"?\n/i, ''); var first = t.split('\n')[0], sep = ['\t', ';', ','].sort(function (a, b) { return first.split(b).length - first.split(a).length; })[0];
    var rows = [[]], cell = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell) q = true;
      else if (c === sep) { rows[rows.length - 1].push(cell); cell = ''; }
      else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
      else if (c !== '\r') cell += c;
    }
    rows[rows.length - 1].push(cell);
    return rows.map(function (r) { return r.map(function (x) { return x.trim(); }); }).filter(function (r) { return r.some(Boolean); });
  }
  function fromCsv(text) {
    var rows = csvRows(text); if (!rows.length) return '';
    var h = rows[0].map(key), find = function (re) { return h.findIndex(function (x) { return re.test(x); }); };
    var fi = find(/^(first ?name|given ?name|vorname|meno|nombre)$/), la = find(/^(last ?name|surname|family ?name|nachname|priezvisko|apellidos?)$/);
    var nm = find(/^(name|full ?name|guest|guest ?name|gast|hos\u0165)$/), pa = find(/party|household|family$|famil|haushalt|invit|rodina/), ci = find(/circle|group|side|relation|category|gruppe|skupina/), no = find(/note|diet|meal|food|allerg|essen|jedlo/);
    var many = []; h.forEach(function (x, i) { if (/^(guest|name|person|gast|hos\u0165)( name)? ?\d+$/.test(x)) many.push(i); });
    var rs = find(/^(rsvp|attending|attendance|zusage|\u00fa\u010das\u0165)/), po = find(/^(plus ?(one|1)|\+ ?1|companion|begleitung)( name)?$/), gone = [];
    if (many.length && nm < 0 && fi < 0) nm = many[0];
    var head = nm >= 0 || fi >= 0; if (head) rows.shift(); else nm = 0;
    var by = new Map(), alone = 0, safe = function (s) { return (s || '').replace(/[,;&()\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(); };
    rows.forEach(function (r) {
      var name = nm >= 0 ? r[nm] : ''; if (!name) name = [r[fi], la >= 0 ? r[la] : ''].filter(Boolean).join(' ');
      var m = /^([^,]+),\s*([^,]+)$/.exec(name || ''); if (m && !/^(jr|sr|ph\.?\s?d|m\.?d|ii|iii|iv)\.?$/i.test(m[2])) name = m[2] + ' ' + m[1];
      name = safe(name).replace(/:$/, ''); if (!name) return;
      if (rs >= 0 && /^(no|n|nein|nie|declined?|not attending|regrets?)$/i.test(r[rs] || '')) { gone.push(name); return; }
      var c = ci >= 0 ? safe(r[ci]) : '', p = pa >= 0 && r[pa] ? 'p' + key(r[pa]) : 'a' + alone++;
      var n = no >= 0 ? safe(r[no]) : '';
      if (!by.has(c)) by.set(c, new Map()); var g = by.get(c); if (!g.has(p)) g.set(p, []); g.get(p).push(name + (n ? ' (' + n + ')' : ''));
      many.forEach(function (i) { var o = i === nm ? '' : safe(r[i]); if (o) g.get(p).push(o); });
      var c2 = po >= 0 ? safe(r[po]) : ''; if (/^(yes|y|1|x|true|ja|\u00e1no)$/i.test(c2)) c2 = name + "'s guest"; if (c2 && !/^(no|n|0|-|false|nein|nie)$/i.test(c2)) g.get(p).push(c2);
    });
    var out = [];
    if (gone.length) out.push('# Left out, because they are not coming: ' + gone.join(', '));
    Array.from(by.keys()).sort(function (a, b) { return (a ? 1 : 0) - (b ? 1 : 0); }).forEach(function (c) { if (c) out.push((out.length ? '\n' : '') + c + ':'); by.get(c).forEach(function (v) { out.push(v.join(', ')); }); });
    return out.join('\n');
  }

  function Union(n) { this.p = []; for (var i = 0; i < n; i++) this.p.push(i); }
  Union.prototype.find = function (x) { while (this.p[x] !== x) x = this.p[x] = this.p[this.p[x]]; return x; };
  Union.prototype.join = function (a, b) { this.p[this.find(a)] = this.find(b); };

  /* rules: [{type:'together'|'apart', a, b}] and [{type:'table', a, table}]; a and b are guest ids.
     Finds contradictions before any seating is tried. */
  function check(guests, tables, rules) {
    var bad = [], seats = tables.reduce(function (s, t) { return s + t.seats; }, 0), max = Math.max.apply(null, tables.map(function (t) { return t.seats; }).concat(0));
    var nm = function (i) { return guests[i].name; };
    if (guests.length > seats) bad.push(guests.length + ' guests but only ' + seats + ' seats. ' + (guests.length - seats) + ' will stay without a seat.');
    var u = new Union(guests.length), first = {};
    guests.forEach(function (g) { if (first[g.party] === undefined) first[g.party] = g.id; else u.join(g.id, first[g.party]); });
    rules.forEach(function (r) { if (r.type === 'together') u.join(r.a, r.b); });
    rules.forEach(function (r) { if (r.type === 'apart' && u.find(r.a) === u.find(r.b)) bad.push(nm(r.a) + ' and ' + nm(r.b) + ' should be apart, but the list or another rule puts them together. "Apart" wins.'); });
    var size = {}; guests.forEach(function (g) { var k = u.find(g.id); (size[k] = size[k] || []).push(g); });
    Object.keys(size).forEach(function (k) { if (size[k].length > max && max) bad.push('The group of ' + size[k][0].name + ' has ' + size[k].length + ' people, but the largest table has ' + max + ' seats. It will be split.'); });
    var pin = {}; rules.forEach(function (r) { if (r.type !== 'table') return; if (pin[r.a] !== undefined && pin[r.a] !== r.table) bad.push(nm(r.a) + ' is assigned to two tables. The last rule counts.'); pin[r.a] = r.table; });
    var per = {}; Object.keys(pin).forEach(function (g) { per[pin[g]] = (per[pin[g]] || 0) + 1; });
    tables.forEach(function (t) { if ((per[t.id] || 0) > t.seats) bad.push(t.name + ' has ' + t.seats + ' seats, but ' + per[t.id] + ' guests are assigned to it.'); });
    rules.forEach(function (r) { if (r.type === 'apart' && pin[r.a] !== undefined && pin[r.a] === pin[r.b]) bad.push(nm(r.a) + ' and ' + nm(r.b) + ' should be apart, but both are assigned to the same table.'); });
    return bad;
  }

  /* Simulated annealing over blocks (people who must sit together).
     opt: {spread: true = same share of free seats everywhere, false = fill few tables, seed, pins: {guestId: tableId}, effort} */
  function arrange(guests, tables, rules, opt) {
    opt = opt || {};
    var n = guests.length, T = tables.length, U = T; // table index T = "without a seat"
    var tIdx = {}; tables.forEach(function (t, i) { tIdx[t.id] = i; });
    var pin = {}; rules.forEach(function (r) { if (r.type === 'table' && tIdx[r.table] !== undefined) pin[r.a] = tIdx[r.table]; });
    Object.keys(opt.pins || {}).forEach(function (g) { if (tIdx[opt.pins[g]] !== undefined) pin[g] = tIdx[opt.pins[g]]; });
    var apart = guests.map(function () { return []; }); rules.forEach(function (r) { if (r.type === 'apart' && r.a !== r.b) { apart[r.a].push(r.b); apart[r.b].push(r.a); } });
    // Blocks: whole parties first, then "together" rules. A join is skipped when it breaks an "apart" rule or a fixed table.
    var blockOf = guests.map(function (g, i) { return i; }), blocks = guests.map(function (g, i) { return [i]; }), maxSeats = Math.max.apply(null, tables.map(function (t) { return t.seats; }).concat(1));
    function pinOf(b) { for (var i = 0; i < b.length; i++) if (pin[b[i]] !== undefined) return pin[b[i]]; return -1; }
    function tryJoin(a, b) {
      var x = blockOf[a], y = blockOf[b]; if (x === y) return;
      var X = blocks[x], Y = blocks[y];
      if (X.length + Y.length > maxSeats) return;
      var pX = pinOf(X), pY = pinOf(Y); if (pX >= 0 && pY >= 0 && pX !== pY) return;
      for (var i = 0; i < X.length; i++) for (var j = 0; j < apart[X[i]].length; j++) if (blockOf[apart[X[i]][j]] === y) return;
      Y.forEach(function (g) { blockOf[g] = x; X.push(g); }); blocks[y] = [];
    }
    rules.forEach(function (r) { if (r.type === 'together') tryJoin(r.a, r.b); });
    var byParty = {}; guests.forEach(function (g) { (byParty[g.party] = byParty[g.party] || []).push(g.id); });
    Object.keys(byParty).forEach(function (k) { byParty[k].forEach(function (g, i) { for (var j = 0; j < i; j++) tryJoin(byParty[k][j], g); }); });
    blocks = blocks.filter(function (b) { return b.length; });

    var circ = {}, nc = 0, cOf = guests.map(function (g) { var k = key(g.circle || ''); if (!k) return -1; if (circ[k] === undefined) circ[k] = nc++; return circ[k]; });
    var seatSum = tables.reduce(function (s, t) { return s + t.seats; }, 0) || 1, share = Math.min(1, n / seatSum);
    var partner = guests.map(function (g) { var s = new Set(); byParty[g.party].forEach(function (o) { if (o !== g.id) s.add(o); }); return s; });
    rules.forEach(function (r) { if (r.type === 'together' && r.a !== r.b) { partner[r.a].add(r.b); partner[r.b].add(r.a); } });

    // A seat for everybody counts more than any wish. Two people who should be apart cost 2 x 1500.
    var UNSEATED = 3500 + 3000 * Math.max(0, Math.max.apply(null, apart.map(function (a) { return a.length; }).concat(0)) - 1);
    function tableCost(t, bs) { // bs: list of block indexes at table t
      if (t === U) { var w = 0; bs.forEach(function (b) { w += UNSEATED * blocks[b].length + 40; }); return w; }
      var ppl = [], c = 0, i, j;
      for (i = 0; i < bs.length; i++) for (j = 0; j < blocks[bs[i]].length; j++) ppl.push(blocks[bs[i]][j]);
      if (!ppl.length) return 0;
      var here = new Set(ppl), cnt = {}, kinds = 0;
      if (ppl.length > tables[t].seats) c += UNSEATED * 1.2 * (ppl.length - tables[t].seats);
      for (i = 0; i < ppl.length; i++) {
        var g = ppl[i]; for (j = 0; j < apart[g].length; j++) if (here.has(apart[g][j])) c += 1500;
        if (cOf[g] >= 0) { if (!cnt[cOf[g]]) { cnt[cOf[g]] = 0; kinds++; } cnt[cOf[g]]++; }
        var miss = 0; partner[g].forEach(function (o) { if (!here.has(o)) miss++; }); c += Math.min(110, 45 * miss);
      }
      for (i = 0; i < ppl.length; i++) if (cOf[ppl[i]] >= 0 && cnt[cOf[ppl[i]]] === 1 && kinds > 1) c += 14; // knows nobody else here
      c += 9 * Math.max(0, kinds - 1);
      if (opt.spread !== false) { var d = ppl.length - tables[t].seats * share; c += 0.8 * d * d; } else c += 25;
      if (ppl.length === 1 && n > 1) c += 30; // nobody sits alone
      return c;
    }
    function run(rand, iters) {
      var B = blocks.length, at = new Array(B), list = [], fixed = blocks.map(function (b) { return pinOf(b) >= 0; }), load = new Array(T + 1).fill(0), i;
      for (i = 0; i <= T; i++) list.push([]);
      var ord = blocks.map(function (_, k) { return k; }).sort(function (a, b) { return (fixed[b] - fixed[a]) || (blocks[b].length - blocks[a].length) || (cOf[blocks[a][0]] - cOf[blocks[b][0]]); });
      ord.forEach(function (b) {
        var t = pinOf(blocks[b]);
        if (t < 0) { var best = Infinity; t = U; for (var k = 0; k < T; k++) if (load[k] + blocks[b].length <= tables[k].seats) { var c = tableCost(k, list[k].concat(b)) - tableCost(k, list[k]); if (c < best) { best = c; t = k; } } }
        at[b] = t; list[t].push(b); load[t] += blocks[b].length;
      });
      var cost = list.map(function (l, t) { return tableCost(t, l); }), sum = function () { return cost.reduce(function (a, b) { return a + b; }, 0); };
      var cur = sum(), best = cur, bestAt = at.slice(), free = ord.filter(function (b) { return !fixed[b]; });
      if (!free.length || !T) return { cost: cur, at: at };
      for (var it = 0; it < iters; it++) {
        var temp = 60 * Math.pow(0.004, it / iters), b1 = free[Math.floor(rand() * free.length)], t1 = at[b1], t2, moveBack = [];
        if (rand() < 0.45) { t2 = Math.floor(rand() * (T + (rand() < 0.05 ? 1 : 0))); if (t2 === t1) continue; }
        else { var b2 = free[Math.floor(rand() * free.length)]; t2 = at[b2]; if (t2 === t1) continue; moveBack.push(b2); 
          // two small blocks for one large one
          if (rand() < 0.4) { var b3 = list[t2][Math.floor(rand() * list[t2].length)]; if (b3 !== b2 && !fixed[b3]) moveBack.push(b3); } }
        var l1 = list[t1].filter(function (b) { return b !== b1; }).concat(moveBack), l2 = list[t2].filter(function (b) { return moveBack.indexOf(b) < 0; }).concat(b1);
        var c1 = tableCost(t1, l1), c2 = tableCost(t2, l2), dlt = c1 + c2 - cost[t1] - cost[t2];
        if (dlt <= 0 || rand() < Math.exp(-dlt / temp)) {
          list[t1] = l1; list[t2] = l2; cost[t1] = c1; cost[t2] = c2; at[b1] = t2; moveBack.forEach(function (b) { at[b] = t1; });
          cur += dlt; if (cur < best - 1e-9) { best = cur; bestAt = at.slice(); }
        }
      }
      return { cost: best, at: bestAt };
    }
    // People over the limit of a table lose their seat. The loop then breaks up groups that did not fit.
    function finish(r) {
      var seat = new Array(n).fill(U), load = new Array(T).fill(0);
      var ord = blocks.map(function (_, k) { return k; }).sort(function (a, b) { return (pinOf(blocks[b]) >= 0) - (pinOf(blocks[a]) >= 0) || blocks[b].length - blocks[a].length; });
      var out = []; ord.forEach(function (b) { var t = r.at[b]; if (t !== U && load[t] + blocks[b].length <= tables[t].seats) { load[t] += blocks[b].length; blocks[b].forEach(function (g) { seat[g] = t; }); } else out.push(b); });
      return { seat: seat, load: load, out: out };
    }
    var best = null, effort = opt.effort || 1, iters = Math.round(Math.min(60000, 6000 + blocks.length * 260) * effort), seed = opt.seed || 1;
    for (var round = 0; round < 40; round++) {
      var r = null; for (var k = 0; k < (round ? 1 : 3); k++) { var x = run(rng(seed * 7919 + round * 31 + k), round > 6 ? Math.round(iters / 3) : iters); if (!r || x.cost < r.cost) r = x; }
      var f = finish(r), left = f.out.reduce(function (s, b) { return s + blocks[b].length; }, 0);
      if (!best || left < best.left || (left === best.left && r.cost < best.cost)) best = { left: left, cost: r.cost, seat: f.seat };
      var space = f.load.reduce(function (s, l, i) { return s + tables[i].seats - l; }, 0);
      var big = f.out.filter(function (b) { return blocks[b].length > 1; }).sort(function (a, b) { return blocks[b].length - blocks[a].length; })[0];
      if (!left || !space || big === undefined) break;
      var gap = Math.max.apply(null, f.load.map(function (l, i) { return tables[i].seats - l; })), g = blocks[big];
      // Members of a fixed block stay with the fixed guest where possible.
      g.sort(function (a, b) { return (pin[b] !== undefined) - (pin[a] !== undefined); });
      var cut = gap > 0 && gap < g.length ? gap : Math.ceil(g.length / 2);
      if (g.length > 3 && cut === 1) cut = 2; // do not leave one person alone if it can be helped
      blocks.push(g.splice(cut));
    }
    var assign = best.seat.map(function (t) { return t === U ? null : tables[t].id; });
    var seating = {}; tables.forEach(function (t) { seating[t.id] = orderSeats(guests, assign.map(function (x, i) { return x === t.id ? i : -1; }).filter(function (i) { return i >= 0; }), rules, t.seats); });
    return { seating: seating, unseated: assign.map(function (x, i) { return x === null ? i : -1; }).filter(function (i) { return i >= 0; }) };
  }

  /* Order around the table: families and pairs side by side, circles next to each other. Free seats go to the end. */
  function orderSeats(guests, ids, rules, seats) {
    var pair = {}; (rules || []).forEach(function (r) { if (r.type === 'together') { pair[r.a + '-' + r.b] = pair[r.b + '-' + r.a] = 1; } });
    function d(a, b) { if (a === undefined || b === undefined) return 0; if (pair[a + '-' + b]) return 0; if (guests[a].party === guests[b].party) return 0.2 + Math.min(3, Math.abs(a - b) - 1) * 0.1; return guests[a].circle && guests[a].circle === guests[b].circle ? 3 : 6; }
    var o = ids.slice().sort(function (a, b) { return guests[a].circle < guests[b].circle ? -1 : guests[a].circle > guests[b].circle ? 1 : guests[a].party - guests[b].party || a - b; });
    var m = o.length, full = m >= seats && m > 2, better = m < 60;
    var len = function (x) { var s = full ? d(x[m - 1], x[0]) : 0; for (var i = 1; i < m; i++) s += d(x[i - 1], x[i]); return s; };
    var cur = len(o);
    for (var guard = 0; better && guard < 30; guard++) {
      better = false;
      for (var i = 0; i < m - 1; i++) for (var j = i + 1; j < m; j++) { var t = o.slice(0, i).concat(o.slice(i, j + 1).reverse(), o.slice(j + 1)), l = len(t); if (l < cur - 1e-9) { o = t; cur = l; better = true; } }
      for (i = 0; i < m; i++) for (j = 0; j < m; j++) { if (i === j) continue; t = o.slice(); t.splice(j, 0, t.splice(i, 1)[0]); l = len(t); if (l < cur - 1e-9) { o = t; cur = l; better = true; } }
    }
    var out = o.slice(); while (out.length < seats) out.push(null); return out;
  }

  /* Plain sentences about everything in a plan that breaks a wish. Also used after changes by hand. */
  function review(guests, tables, rules, seating) {
    var at = {}, res = [], name = {}; tables.forEach(function (t) { name[t.id] = t.name; (seating[t.id] || []).forEach(function (g) { if (g !== null) at[g] = t.id; }); });
    var N = function (i) { return guests[i].name; };
    rules.forEach(function (r) {
      if (r.type === 'apart' && at[r.a] !== undefined && at[r.a] === at[r.b]) res.push({ level: 'bad', text: N(r.a) + ' and ' + N(r.b) + ' share ' + name[at[r.a]] + ', but should be apart.', guests: [r.a, r.b] });
      if (r.type === 'together' && (at[r.a] !== at[r.b])) res.push({ level: 'bad', text: N(r.a) + ' and ' + N(r.b) + ' should share a table.', guests: [r.a, r.b] });
      if (r.type === 'table' && at[r.a] !== r.table && name[r.table]) res.push({ level: 'bad', text: N(r.a) + ' should sit at ' + name[r.table] + '.', guests: [r.a] });
    });
    var parties = {}; guests.forEach(function (g) { (parties[g.party] = parties[g.party] || []).push(g.id); });
    Object.keys(parties).forEach(function (k) { var p = parties[k], s = new Set(p.map(function (i) { return at[i]; })); if (p.length > 1 && s.size > 1) res.push({ level: 'warn', text: 'The group of ' + N(p[0]) + ' (' + p.length + ' people) is split over ' + s.size + ' places.', guests: p }); });
    tables.forEach(function (t) {
      var ppl = (seating[t.id] || []).filter(function (g) { return g !== null; }); if (ppl.length < 2) { if (ppl.length === 1 && guests.length > 1) res.push({ level: 'warn', text: N(ppl[0]) + ' sits alone at ' + t.name + '.', guests: ppl }); return; }
      ppl.forEach(function (g) { var c = guests[g].circle; if (c && !ppl.some(function (o) { return o !== g && (guests[o].circle === c || guests[o].party === guests[g].party); })) res.push({ level: 'info', text: N(g) + ' has nobody else from "' + c + '" at ' + t.name + '.', guests: [g] }); });
    });
    guests.forEach(function (g) { if (at[g.id] === undefined) res.push({ level: 'bad', text: g.name + ' has no seat.', guests: [g.id] }); });
    return res;
  }
  return { parseGuests: parseGuests, fromCsv: fromCsv, check: check, arrange: arrange, orderSeats: orderSeats, review: review, rng: rng, key: key };
});
