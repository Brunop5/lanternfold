(function () {
  'use strict';
  var B = window.Bingo, $ = function (id) { return document.getElementById(id); }, KEY = 'bingo-v1', g = null, seed = 1 + Math.floor(Math.random() * 1e9);
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; }
  function opts() { var w = B.words($('words').value), m = $('mode').value; return { mode: m, words: w.words, dup: w.duplicates, size: m === '75' ? 5 : +$('size').value, free: $('free').checked, count: +$('count').value }; }
  function info() {
    var o = opts(), odd = o.size % 2 === 1, need = o.size * o.size - (odd && o.free ? 1 : 0); $('wbox').hidden = $('szl').hidden = o.mode === '75'; $('wbox').hidden = o.mode === '75'; $('frl').hidden = !odd;
    $('wcount').textContent = o.words.length + ' entries, a card needs ' + need + '.' + (o.dup.length ? ' Left out as repeated: ' + o.dup.slice(0, 5).join(', ') + '.' : '');
    $('limit').textContent = isPro() ? '' : 'Free: up to ' + FREE.bingoCards + ' cards at once. The paid version makes up to 1,000.';
  }
  function card(c, i, size, title, seedNo) {
    var d = el('div', 'bcard s' + size); d.append(el('h3', '', title)); var t = el('table'), tb = el('tbody');
    if (g.mode === '75') { var h = el('tr'); 'BINGO'.split('').forEach(function (x) { h.append(el('th', '', x)); }); var th = el('thead'); th.append(h); t.append(th); }
    for (var r = 0; r < size; r++) { var tr = el('tr'); for (var k = 0; k < size; k++) { var v = c[r * size + k], long = v ? Math.max(v.length / 2.2, Math.max.apply(null, v.split(/[\s-]/).map(function (x) { return x.length; }))) : 0; tr.append(el('td', v === null ? 'free' : g.mode === '75' ? 'num' : long > 13 ? 'xs' : long > 9 ? 'sm' : '', v === null ? 'Free' : v)); } tb.append(tr); }
    t.append(tb); d.append(t, el('p', '', 'Card ' + (i + 1) + (seedNo ? ', set ' + seedNo : ''))); return d;
  }
  function make(e) {
    if (e) e.preventDefault(); var o = opts(); $('err').hidden = true; $('out').hidden = true;
    try {
      if (!isPro() && o.count > FREE.bingoCards) throw new Error('The free version makes up to ' + FREE.bingoCards + ' cards at once.');
      o.seed = seed; var cards = B.make(o); g = { cards: cards, size: o.size, mode: o.mode, items: o.mode === '75' ? Array.from({ length: 75 }, function (_, i) { return String(i + 1); }) : o.words, rule: $('rule').value, title: $('title').value.trim() || 'Bingo', set: (seed % 46656).toString(36).toUpperCase().padStart(3, '0') };
      var s = B.simulate(cards, g.items, g.size, g.rule, Math.max(200, Math.min(2000, Math.round(200000 / cards.length))), 7);
      $('stats').textContent = 'With all ' + cards.length + ' cards in play, the first bingo usually comes after ' + s.median + ' calls (in 8 of 10 games between ' + s.low + ' and ' + s.high + '). In about ' + Math.round(s.shared * 100) + '% of games two or more cards win on the same call.';
      var p = $('preview'); p.textContent = ''; cards.slice(0, 4).forEach(function (c, i) { p.append(card(c, i, g.size, g.title, g.set)); });
      $('out').hidden = false; reset(); try { localStorage.setItem(KEY, JSON.stringify({ words: $('words').value, title: $('title').value })); } catch (x) { /* not kept */ }
    } catch (x) { $('err').hidden = false; $('err').textContent = x.message; }
  }
  function reset() { g.order = B.pick(Math.random, g.items, g.items.length); g.n = 0; $('now').textContent = 'Nothing called yet'; $('called').textContent = ''; $('verdict').textContent = ''; $('next').disabled = false; }
  function name(x) { return g.mode === '75' ? 'BINGO'[Math.ceil(+x / 15) - 1] + ' ' + x : x; }
  $('next').onclick = function () { if (g.n >= g.order.length) return; g.n++; $('now').textContent = name(g.order[g.n - 1]); $('called').textContent = 'Called (' + g.n + '): ' + g.order.slice(0, g.n).map(name).reverse().join(' · '); $('verdict').textContent = ''; if (g.n === g.order.length) $('next').disabled = true; };
  $('reset').onclick = reset; $('shuffle').onclick = function () { seed++; make(); };
  $('checkForm').onsubmit = function (e) { e.preventDefault(); var n = +$('cardNo').value, c = g.cards[n - 1]; $('verdict').textContent = !c ? 'There is no card ' + n + ' in this set.' : B.wins(c, new Set(g.order.slice(0, g.n)), g.size, g.rule) ? 'Card ' + n + ' wins.' : 'Card ' + n + ' does not win yet.'; };
  $('printCards').onclick = function () { var P = $('print'), per = +$('per').value; P.textContent = ''; P.className = 'bprint per' + per; for (var i = 0; i < g.cards.length; i += per) { var s = el('section', 'bpage'); g.cards.slice(i, i + per).forEach(function (c, k) { s.append(card(c, i + k, g.size, g.title, g.set)); }); P.append(s); } window.print(); };
  $('printCall').onclick = function () { var P = $('print'); P.textContent = ''; P.className = 'clist'; P.append(el('h1', '', g.title + ': caller\'s list, set ' + g.set), el('p', '', 'Cut into slips and draw, or tick entries off as you call them.')); var d = el('div', 'slips'); (g.mode === '75' ? g.items : g.items.slice().sort(function (a, b) { return a.localeCompare(b); })).forEach(function (x) { d.append(el('span', '', name(x))); }); P.append(d); window.print(); };
  $('form').addEventListener('input', info); $('form').addEventListener('submit', make);
  try { var o = JSON.parse(localStorage.getItem(KEY)); if (o && typeof o.words === 'string') { $('words').value = o.words; $('title').value = o.title || 'Bingo'; } } catch (e) { /* defaults */ }
  info(); make();
})();
