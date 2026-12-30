/* Bingo cards: unique cards from words or numbers, simulation, checking. No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Bingo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6d2b79f5) | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function pick(rand, arr, k) { var a = arr.slice(); for (var i = 0; i < k; i++) { var j = i + Math.floor(rand() * (a.length - i)), t = a[i]; a[i] = a[j]; a[j] = t; } return a.slice(0, k); }
  function words(text) {
    var seen = Object.create(null), out = [], dup = [];
    text.split(/\r?\n|;/).forEach(function (w) { w = w.normalize('NFC').replace(/\s+/g, ' ').trim(); if (!w) return; var k = w.toLowerCase(); if (seen[k]) { dup.push(w); return; } seen[k] = 1; out.push(w); });
    return { words: out, duplicates: dup };
  }
  function choose(n, k) { if (k > n) return 0; var r = 1; for (var i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; }

  /* o: {mode:'words'|'75', words, size, free, count, seed}. Cards are arrays of size*size items, null = free square.
     Every card has a different SET of items, so no two cards can fill up at the same moment by being copies. */
  function make(o) {
    var size = o.mode === '75' ? 5 : o.size, mid = o.free && size % 2 ? (size * size - 1) / 2 : -1, need = size * size - (mid >= 0 ? 1 : 0), rand = rng(o.seed || 1), items = o.mode === '75' ? Array.from({ length: 75 }, function (_, i) { return String(i + 1); }) : o.words;
    if (items.length < need) throw new Error('A card needs ' + need + ' different entries. The list has ' + items.length + '.');
    var max = o.mode === '75' ? Infinity : choose(items.length, need);
    if (o.count > max + 0.5) throw new Error('With ' + items.length + ' entries only ' + Math.round(max) + ' different card' + (max < 1.5 ? ' is' : 's are') + ' possible. Add more entries or use a smaller card.');
    var seen = new Set(), cards = [], tries = 0;
    // When nearly all combinations are used, random drawing gets slow: list them all instead.
    if (max < 20000 && o.count > max / 3) {
      var all = [], c = []; (function go(s) { if (c.length === need) { all.push(c.slice()); return; } for (var i = s; i <= items.length - (need - c.length); i++) { c.push(items[i]); go(i + 1); c.pop(); } })(0);
      return pick(rand, all, o.count).map(function (x) { x = pick(rand, x, need); if (mid >= 0) x.splice(mid, 0, null); return x; });
    }
    while (cards.length < o.count) {
      if (++tries > o.count * 200 + 10000) throw new Error('Not enough different cards found. Add more entries.');
      var card;
      if (o.mode === '75') { var cols = [0, 1, 2, 3, 4].map(function (k) { return pick(rand, items.slice(k * 15, k * 15 + 15), 5); }); card = []; for (var r = 0; r < 5; r++) for (var q = 0; q < 5; q++) card.push(cols[q][r]); if (mid >= 0) card[mid] = null; }
      else { card = pick(rand, items, need); if (mid >= 0) card.splice(mid, 0, null); }
      var k2 = card.filter(function (x) { return x !== null; }).sort().join('\u0001'); if (seen.has(k2)) continue; seen.add(k2); cards.push(card);
    }
    return cards;
  }
  function lines(size) {
    var L = [], i, j, a, b, d1 = [], d2 = [];
    for (i = 0; i < size; i++) { a = []; b = []; for (j = 0; j < size; j++) { a.push(i * size + j); b.push(j * size + i); } L.push(a, b); d1.push(i * size + i); d2.push(i * size + size - 1 - i); }
    return L.concat([d1, d2]);
  }
  /* rule: 'line' or 'full' */
  function wins(card, called, size, rule) {
    var hit = card.map(function (x) { return x === null || called.has(x); });
    if (rule === 'full') return hit.every(Boolean);
    return lines(size).some(function (l) { return l.every(function (i) { return hit[i]; }); });
  }
  /* Plays many games: how many calls until someone wins, and how often several win on the same call. */
  function simulate(cards, items, size, rule, games, seed) {
    var rand = rng(seed || 1), calls = [], shared = 0, idx = new Map(), L = rule === 'full' ? [Array.from({ length: size * size }, function (_, i) { return i; })] : lines(size);
    items.forEach(function (w, i) { idx.set(w, i); });
    var need = cards.map(function (c) { return L.map(function (l) { return l.filter(function (i) { return c[i] !== null; }).map(function (i) { return idx.get(c[i]); }); }); });
    for (var g = 0; g < games; g++) {
      var order = pick(rand, items.map(function (_, i) { return i; }), items.length), pos = new Array(items.length); order.forEach(function (x, i) { pos[x] = i + 1; });
      var best = Infinity, n = 0;
      need.forEach(function (ls) { var t = Infinity; ls.forEach(function (l) { var m = 0; for (var i = 0; i < l.length; i++) if (pos[l[i]] > m) m = pos[l[i]]; if (m < t) t = m; }); if (t < best) { best = t; n = 1; } else if (t === best) n++; });
      calls.push(best); if (n > 1) shared++;
    }
    calls.sort(function (a, b) { return a - b; });
    return { median: calls[Math.floor(games / 2)], low: calls[Math.floor(games * 0.1)], high: calls[Math.floor(games * 0.9)], shared: shared / games };
  }
  return { words: words, make: make, wins: wins, lines: lines, simulate: simulate, choose: choose, rng: rng, pick: pick };
});
