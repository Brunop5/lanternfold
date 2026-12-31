// Charts as a list of simple shapes: { w, h, items: [rect | path | text], info }. Units are points (1/72 inch), y points down.
(function (FT) {
  'use strict';
  const G = FT.gedcom, PALETTE = ['#dbe9f6', '#fbe3d0', '#dff0dc', '#f3def0', '#fdf3c8', '#d8f0ef', '#f7d9dc', '#e4e1f5'], INK = '#1d2329', LINE = '#6b7681', MARRIAGE = ['#b3541e', '#2f6f9f', '#3c7d3c', '#7a4a9c', '#a08000'];
  const wOf = (s, size, bold) => FT.fonts()[bold ? 'bold' : 'regular'].width(s, size);
  // shrink a little, then cut with an ellipsis
  function fit(s, max, size, bold, least) { let w = wOf(s, size, bold); if (w <= max) return { s, size }; const k = Math.max(least || 0.78, max / w); size *= k; if (w * k <= max + 0.01) return { s, size }; const c = [...s]; while (c.length > 1 && wOf(c.join('').trimEnd() + '…', size, bold) > max) c.pop(); return { s: c.join('').trimEnd() + '…', size, cut: true }; }
  function wrap2(s, max, size, bold) { if (wOf(s, size, bold) <= max) return [s]; const w = s.split(' '); let best = null; for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '), m = Math.max(wOf(a, size, bold), wOf(b, size, bold)); if (!best || m < best.m) best = { m, l: [a, b] }; } return best ? best.l : [s]; }

  // what may be printed about a person
  function texts(data, id, o) {
    const p = data.people.get(id); if (o.hidden.has(id)) return { name: 'Living', lines: [], years: '', hidden: true };
    const ev = (e, sym) => { if (!e) return ''; const d = e.date ? (o.dates === 'full' ? e.date.text : e.date.short || e.date.text) : '', pl = o.places ? (o.shortPlaces ? e.place.split(', ')[0] : e.place) : ''; const t = [d, pl].filter(Boolean).join(', '); return t ? sym + ' ' + t : ''; };
    const b = o.dates === 'none' && !o.places ? '' : ev(p.birth && (o.dates === 'none' ? { place: p.birth.place } : p.birth), p.birth && p.birth.kind !== 'BIRT' ? 'bap.' : '*'), d = o.dates === 'none' && !o.places ? '' : ev(p.death && (o.dates === 'none' ? { place: p.death.place } : p.death), p.death && p.death.kind !== 'DEAT' ? 'bur.' : '†');
    const by = p.birth && p.birth.date ? p.birth.date.short : '', dy = p.death && p.death.date ? p.death.date.short : ''; const years = o.dates === 'none' ? '' : by && dy ? by + ' – ' + dy : by ? '* ' + by : dy ? '† ' + dy : p.dead ? '†' : '';
    return { name: p.full || '?', given: p.given, surname: p.surname, lines: [b, d || (p.dead && o.dates !== 'none' && !d ? '†' : '')].filter(Boolean), years };
  }
  const marriage = (data, f, o, ids) => { if (!f || ids.some(i => o.hidden.has(i))) return ''; const m = f.marriage; if (o.dates === 'none' || !m || !(m.date || m.place)) return f.divorced ? 'divorced' : ''; return 'm. ' + [m.date ? (o.dates === 'full' ? m.date.text : m.date.short || m.date.text) : '', o.places ? (o.shortPlaces ? m.place.split(', ')[0] : m.place) : ''].filter(Boolean).join(', ') + (f.divorced ? ' (div.)' : ''); };

  // ---------- trees made of boxes ----------
  function ancestors(data, root, o) {
    const first = { id: root, depth: 0, kids: [], boxes: [{ id: root }], line: -1 }, all = [first], shown = new Map([[root, first]]), refs = new Map(); let more = 0;
    for (let i = 0; i < all.length; i++) {
      const n = all[i]; if (n.repeat) continue; const f = G.parentsOf(data, data.people.get(n.id)); if (!f || !f.family.parents.length) continue; if (n.depth + 1 >= o.generations) { more++; continue; }
      const order = (x) => { const s = data.people.get(x).sex; return s === 'M' ? 0 : s === 'F' ? 2 : 1; }; f.family.parents.slice().sort((a, b) => order(a) - order(b)).forEach((id, k) => { const c = { id, depth: n.depth + 1, kids: [], boxes: [{ id }], line: n.depth === 0 ? k * 2 : n.depth === 1 ? n.line + k : n.line, link: f.pedi && f.pedi !== 'birth' ? f.pedi : '' }; if (shown.has(id)) { c.repeat = true; if (!refs.has(id)) refs.set(id, refs.size + 1); } else shown.set(id, c); n.kids.push(c); all.push(c); });
    }
    return { nodes: all, refs, more, people: shown.size };
  }
  function descendants(data, root, o) {
    const node = (id, depth, line) => ({ id, depth, kids: [], boxes: [{ id }], line }), first = node(root, 0, -1), all = [first], shown = new Map([[root, first]]), families = new Map(), refs = new Map(), people = new Set([root]); let more = 0;
    const mark = (id) => { if (!refs.has(id)) refs.set(id, refs.size + 1); };
    for (let i = 0; i < all.length; i++) {
      const n = all[i], p = data.people.get(n.id); if (n.repeat) continue;
      const fams = p.fams.map(f => data.families.get(f)), y = (f) => (f.marriage && f.marriage.date && f.marriage.date.year) || 9999; const list = fams.map((f, k) => [f, k]).sort((a, b) => y(a[0]) - y(b[0]) || a[1] - b[1]).map(x => x[0]);
      const fork = list.reduce((a, f) => a + f.children.length, 0) > 1; // colours begin where the family first branches
      for (const f of list) {
        const partners = f.parents.filter(x => x !== n.id); let slot = 0; for (const s of partners) { n.boxes.push({ id: s, family: f }); people.add(s); slot = n.boxes.length - 1; }
        if (!f.children.length) continue; if (families.has(f.id)) { n.boxes[slot].note = 'children shown at the partner'; continue; } if (n.depth + 1 >= o.generations) { more++; continue; } families.set(f.id, n);
        const by = (id) => { const b = data.people.get(id).birth; return b && b.date && b.date.year !== null ? b.date.year : null; }; const kids = f.children.slice(); if (kids.every(k => by(k) !== null)) kids.sort((a, b) => by(a) - by(b));
        for (const id of kids) { const c = node(id, n.depth + 1, n.line < 0 && fork ? n.kids.length : n.line); c.slot = slot; const fc = data.people.get(id).famc.find(x => x.id === f.id); if (fc && fc.pedi && fc.pedi !== 'birth') c.link = fc.pedi; if (shown.has(id)) { c.repeat = true; mark(id); } else shown.set(id, c); people.add(id); n.kids.push(c); all.push(c); }
      }
    }
    return { nodes: all, refs, more, people: people.size };
  }
  // Tidy tree: every subtree is as close to its neighbour as the outlines allow. No recursion, so depth does not matter.
  function tidy(nodes, size, gap) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i], own = size(n); n.size = own; if (!n.kids.length) { n.L = [0]; n.R = [own]; continue; }
      let L = n.kids[0].L, R = n.kids[0].R; n.kids[0].rel = 0;
      for (let k = 1; k < n.kids.length; k++) { const c = n.kids[k]; let s = -Infinity; for (let d = 0; d < Math.min(R.length, c.L.length); d++) s = Math.max(s, R[d] - c.L[d] + gap); c.rel = s; const nl = L.slice(), nr = R.slice(); for (let d = 0; d < c.L.length; d++) { if (d >= nl.length) nl[d] = c.L[d] + s; nr[d] = d < R.length ? Math.max(R[d], c.R[d] + s) : c.R[d] + s; if (d < L.length) nl[d] = Math.min(L[d], c.L[d] + s); } L = nl; R = nr; }
      const a = n.kids[0], z = n.kids[n.kids.length - 1], mid = (a.rel + a.boxMid + z.rel + z.boxMid) / 2; const start = mid - own / 2; n.kids.forEach(c => { c.rel -= start; }); n.L = [0, ...L.map(x => x - start)]; n.R = [own, ...R.map(x => x - start)]; n.kids.forEach(c => { c.L = c.R = null; });
    }
    nodes[0].pos = 0; let min = 0; for (const n of nodes) for (const c of n.kids) { c.pos = n.pos + c.rel; min = Math.min(min, c.pos); } for (const n of nodes) n.pos -= min;
  }
  function boxes(data, tree, o) {
    const vertical = o.direction === 'down' || o.direction === 'up', NS = 9.5, TS = 7.6, PAD = 6, BW = o.boxWidth || 140, items = []; let lines = 0; const hiddenShown = new Set();
    for (const n of tree.nodes) for (const [k, b] of n.boxes.entries()) {
      const t = texts(data, b.id, o); if (t.hidden) hiddenShown.add(b.id); const r = tree.refs.get(b.id), name = t.name + (r ? ' [' + r + ']' : ''); b.name = wrap2(name, BW - 2 * PAD, NS, true); b.lines = k && b.family ? [marriage(data, b.family, o, [n.id, b.id]), ...t.lines].filter(Boolean) : t.lines.slice(); if (n.link && !k && !t.hidden) b.lines.unshift(n.link); if (n.repeat && !k) b.lines.push('see the other [' + r + ']'); if (b.note) b.lines.push(b.note); lines = Math.max(lines, b.name.length * 1.25 + b.lines.length);
    }
    const BH = Math.ceil(PAD * 2 + lines * TS * 1.28 + 1), CG = vertical ? 16 : 7, one = vertical ? BW : BH, gap = vertical ? 14 : 10, GG = vertical ? 34 : 38, step = (vertical ? BH : BW) + GG;
    for (const n of tree.nodes) n.boxMid = (n.boxes.length * one + (n.boxes.length - 1) * CG) / 2; tidy(tree.nodes, n => n.boxes.length * one + (n.boxes.length - 1) * CG, gap);
    const maxB = tree.nodes.reduce((m, n) => Math.max(m, n.pos + n.size), 0), deep = tree.nodes.reduce((m, n) => Math.max(m, n.depth), 0), D = deep * step + (vertical ? BH : BW), flip = o.direction === 'up' || o.direction === 'left';
    const W = vertical ? maxB : D, H = vertical ? D : maxB; const pt = (b, d) => { const e = flip ? D - d : d; return vertical ? [b, e] : [e, b]; }; let ink = LINE; const path = (...p) => items.push({ t: 'path', d: p.map(([b, d], i) => [i ? 'L' : 'M', ...pt(b, d)]), stroke: ink, sw: 0.9 });
    for (const n of tree.nodes) {
      const d0 = n.depth * step, thick = step - GG; for (let k = 1; k < n.boxes.length; k++) { const b = n.pos + k * (one + CG); path([b - CG, d0 + thick / 2], [b, d0 + thick / 2]); }
      const groups = new Map(); n.kids.forEach(c => { const s = c.slot || 0; if (!groups.has(s)) groups.set(s, []); groups.get(s).push(c); }); let g = 0;
      for (const [slot, kids] of groups) { const from = slot ? n.pos + slot * (one + CG) - CG / 2 : n.pos + one / 2, bus = d0 + thick + GG * (g + 1) / (groups.size + 1); ink = groups.size > 1 ? MARRIAGE[g % 5] : LINE; g++; /* children of different marriages get lines of different colours */ path([from, slot ? d0 + thick / 2 : d0 + thick], [from, bus]); const at = kids.map(c => c.pos + one / 2), lo = Math.min(from, ...at), hi = Math.max(from, ...at); if (hi - lo > 0.01) path([lo, bus], [hi, bus]); at.forEach(a => path([a, bus], [a, d0 + step])); }
      ink = LINE;
    }
    for (const n of tree.nodes) for (const [k, b] of n.boxes.entries()) {
      const [x0, y0] = pt(n.pos + k * (one + CG), n.depth * step + (flip ? step - GG : 0)), x = x0, y = y0, fill = o.colors === 'none' || (k && o.type !== 'ancestors') ? '#ffffff' : n.line < 0 ? '#eef1f4' : PALETTE[n.line % 8]; items.push({ t: 'rect', x, y, w: BW, h: BH, r: 4, fill, stroke: k ? '#a4adb6' : '#7b8791', sw: 0.8, id: b.id });
      const block = (b.name.length * 1.25 + b.lines.length) * TS * 1.28; let ty = y + (BH - block) / 2; for (const l of b.name) { const f = fit(l, BW - 2 * PAD, NS, true); ty += TS * 1.6; items.push({ t: 'text', x: x + BW / 2, y: ty - 2.2, s: f.s, size: f.size, bold: true, fill: INK, anchor: 'middle' }); } for (const l of b.lines) { const f = fit(l, BW - 2 * PAD, TS); ty += TS * 1.28; items.push({ t: 'text', x: x + BW / 2, y: ty - 2, s: f.s, size: f.size, fill: '#3a444d', anchor: 'middle' }); }
    }
    return { w: W, h: H, items, info: { people: tree.people, more: tree.more, generations: deep + 1, hidden: hiddenShown.size, repeats: tree.refs.size } };
  }

  // ---------- fan ----------
  function fan(data, root, o) {
    const S = (o.angle || 270) * Math.PI / 180, gens = Math.min(o.generations, 11); let ring = [root]; const rings = [ring]; let more = 0;
    const order = (x) => { const s = data.people.get(x).sex; return s === 'M' ? 0 : s === 'F' ? 1 : -1; };
    for (let g = 1; g <= gens; g++) { const next = new Array(ring.length * 2).fill(null); let any = false; ring.forEach((id, i) => { if (!id) return; const f = G.parentsOf(data, data.people.get(id)); if (!f || !f.family.parents.length) return; if (g === gens) { more++; return; } const free = [2 * i, 2 * i + 1], rest = []; for (const p of f.family.parents) { const w = order(p); if (w >= 0 && next[2 * i + w] === null) next[2 * i + w] = p; else rest.push(p); } for (const p of rest) { const s = free.find(q => next[q] === null); if (s !== undefined) next[s] = p; } any = true; }); if (!any) break; rings.push(next); ring = next; }
    const R0 = 52, items = [], people = new Set(), hidden = new Set(); const span = (g) => S / 2 ** g; let r = R0; const radii = [0, R0];
    const curved = (g) => span(g) * (r + 22) > 88; const plan = [null]; for (let g = 1; g < rings.length; g++) { const c = curved(g), th = c ? (g < 3 ? 46 : 42) : 104; plan.push({ c, r0: r, r1: r + th }); r += th; radii.push(r); } const R = r;
    const P = (rad, a) => [R + rad * Math.sin(a), R - rad * Math.cos(a)]; const arc = (rad, a, b) => { const n = Math.max(1, Math.ceil(Math.abs(b - a) / (Math.PI / 4))), st = (b - a) / n, k = 4 / 3 * Math.tan(st / 4) * rad, out = []; for (let i = 0; i < n; i++) { const p = a + i * st, q = p + st, A = P(rad, p), B = P(rad, q); out.push(['C', A[0] + k * Math.cos(p), A[1] + k * Math.sin(p), B[0] - k * Math.cos(q), B[1] - k * Math.sin(q), B[0], B[1]]); } return out; };
    const DEG = 180 / Math.PI; const along = (s, rad, mid, size, bold, fill) => { const down = Math.abs(mid) > Math.PI / 2, dir = down ? -1 : 1, base = down ? rad + size * 0.36 : rad - size * 0.36; let a = mid - dir * wOf(s, size, bold) / 2 / base; for (const ch of s) { const w = wOf(ch, size, bold), c = a + dir * w / 2 / base, [x, y] = P(base, c); if (ch !== ' ') items.push({ t: 'text', x, y, s: ch, size, bold, fill, anchor: 'middle', rot: c * DEG + (down ? 180 : 0) }); a += dir * w / base; } };
    rings.forEach((list, g) => list.forEach((id, i) => {
      if (!id) return; people.add(id); const t = texts(data, id, o); if (t.hidden) hidden.add(id);
      if (g === 0) { items.push({ t: 'path', d: [['M', ...P(R0, 0)], ...arc(R0, 0, 2 * Math.PI), ['Z']], fill: '#eef1f4', stroke: LINE, sw: 0.9, id }); const n = wrap2(t.name, 80, 11, true), l = [...n.map(s => [s, 11, true]), ...(t.years ? [[t.years, 8.5, false]] : [])]; let y = R - l.length * 6.5 + 9; for (const [s, z, b] of l) { const f = fit(s, 88, z, b); items.push({ t: 'text', x: R, y, s: f.s, size: f.size, bold: b, fill: INK, anchor: 'middle' }); y += 13; } return; }
      const { c, r0, r1 } = plan[g], sp = span(g), a = -S / 2 + i * sp, b = a + sp, m = (a + b) / 2, line = g === 1 ? i * 2 : i >> (g - 2); items.push({ t: 'path', d: [['M', ...P(r0, a)], ...arc(r0, a, b), ['L', ...P(r1, b)], ...arc(r1, b, a), ['Z']], fill: o.colors === 'none' ? '#ffffff' : PALETTE[line % 8], stroke: LINE, sw: 0.7, id });
      const full = t.name;
      if (c) { const two = !t.hidden && t.given && t.surname ? [t.given, t.surname] : wrap2(full, sp * (r0 + 10), 9, true), rows = [...two.map(s => [s, 9, true]), ...(t.years ? [[t.years, 7.5, false]] : [])], h = 11.5; rows.forEach(([s, z, bd], k) => { const down = Math.abs(m) > Math.PI / 2, off = ((rows.length - 1) / 2 - k) * h * (down ? -1 : 1), rad = (r0 + r1) / 2 + off, f = fit(s, sp * rad - 8, z, bd, 0.6); along(f.s, rad, m, f.size, bd, INK); }); return; }
      const room = sp * (r0 + 4), rows = room > 15 && t.years ? [[full, true], [t.years, false]] : [[full + (t.years ? '  ' + t.years : ''), room > 9]], size = Math.min(8.2, room / rows.length / 1.18), left = m < 0; const dir = left ? m + Math.PI / 2 : m - Math.PI / 2, [x, y] = P((r0 + r1) / 2, m);
      rows.forEach(([s, bd], k) => { const f = fit(s, r1 - r0 - 8, size, bd, 0.6), lower = (k - (rows.length - 1) / 2) * size * 1.18 + f.size * 0.36; items.push({ t: 'text', x: x - Math.sin(dir) * lower, y: y + Math.cos(dir) * lower, s: f.s, size: f.size, bold: bd, fill: INK, anchor: 'middle', rot: dir * DEG }); });
    }));
    const H = S >= 2 * Math.PI - 0.01 ? 2 * R : R + Math.max(R0, -R * Math.cos(S / 2)); return { w: 2 * R, h: H, items, info: { people: people.size, more, generations: rings.length, hidden: hidden.size, repeats: 0 } };
  }

  function chart(data, root, opt) {
    const o = { type: 'ancestors', generations: 5, dates: 'full', places: true, shortPlaces: true, colors: 'branch', direction: 'right', hidden: new Set(), title: '', footer: '', ...opt }; if (!data.people.has(root)) throw new Error('Choose a person first.');
    const c = o.type === 'fan' ? fan(data, root, o) : boxes(data, o.type === 'ancestors' ? ancestors(data, root, o) : descendants(data, root, o), o);
    // title, footer and a margin, in proportion to the size of the chart
    const big = Math.max(18, Math.min(90, Math.sqrt(c.w * c.h) / 38)), m = 16, top = o.title ? big * 1.9 : 0, small = Math.max(7, big * 0.32), bottom = o.footer ? small * 2.4 : 0; let W = c.w, title = null; if (o.title) { title = fit(o.title, Math.max(c.w, 260), big, true, 0.3); W = Math.max(W, wOf(title.s, title.size, true)); }
    const dx = m + (W - c.w) / 2, dy = m + top; for (const i of c.items) { if (i.t === 'path') i.d = i.d.map(s => s.map((v, k) => k === 0 ? v : v + (k % 2 ? dx : dy))); else { i.x += dx; i.y += dy; } }
    if (title) c.items.unshift({ t: 'text', x: m + W / 2, y: m + big * 0.95, s: title.s, size: title.size, bold: true, fill: INK, anchor: 'middle' }); const w = W + 2 * m, h = c.h + 2 * m + top + bottom; if (o.footer) c.items.push({ t: 'text', x: w / 2, y: h - m * 0.7, s: o.footer, size: small, fill: '#5d6871', anchor: 'middle' });
    return { ...c, w, h, minText: c.items.reduce((a, i) => i.t === 'text' ? Math.min(a, i.size) : a, 99) };
  }
  FT.chart = chart;
})(globalThis.FT = globalThis.FT || {});
