(function () {
  'use strict';
  const $ = (id) => document.getElementById(id), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  let data = null, bytes = null, fileName = '', root = '', chart = null, zoom = 0, titleTouched = false, hidden = new Set(), order = [];
  const CREDIT = 'Made with Family Tree Chart', FREE = ['A4', 'A3', 'Letter', 'Tabloid'];
  for (const [k, w] of [['fontRegular', 'normal'], ['fontBold', 'bold']]) { const f = new FontFace('Liberation Sans', 'url(data:font/ttf;base64,' + FT[k] + ')', { weight: w }); f.load().then(x => { document.fonts.add(x); }, () => {}); }
  for (let i = 2; i <= 12; i++) $('generations').append(new Option(i, i)); $('generations').append(new Option('All', 100)); $('generations').value = 5;
  if (isPro()) document.querySelectorAll('option').forEach(o => { o.textContent = o.textContent.replace(' (Pro)', ''); }), $('svg').textContent = 'Save SVG';

  function fail(t) { $('error').textContent = t || ''; $('error').hidden = !t; }
  function read() {
    fail(''); try { data = FT.gedcom.parse(bytes, $('encoding').value); } catch (e) { data = null; $('work').hidden = true; fail(e.message); return; }
    order = [...data.people.values()].map(p => ({ id: p.id, text: [p.surname, p.given].filter(Boolean).join(', ') || p.full || '(no name)', year: (p.birth && p.birth.date && p.birth.date.short) || '' })).sort((a, b) => a.text.localeCompare(b.text));
    if (!data.people.has(root)) root = data.people.keys().next().value; hidden = new Set(); $('about').textContent = fileName + ': ' + data.people.size.toLocaleString('en') + ' people, ' + data.families.size.toLocaleString('en') + ' families' + (data.version ? ', GEDCOM ' + data.version : '') + ', ' + data.encoding;
    const w = $('warnings'); w.textContent = ''; data.warnings.forEach(x => w.append(el('li', '', x))); $('warnBox').hidden = !data.warnings.length; $('work').hidden = false; $('search').value = ''; people(); titleTouched = false; draw(true);
  }
  function people() {
    const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), q = plain($('search').value).split(/[\s,]+/).filter(Boolean), s = $('people'); s.textContent = ''; let n = 0;
    const add = (p) => { const o = new Option(p.text + (p.year ? ' (' + p.year + ')' : ''), p.id); s.append(o); n++; }; const cur = order.find(p => p.id === root); if (!q.length && cur) add(cur);
    for (const p of order) { if (n >= 200) { const o = new Option('… type more of the name', ''); o.disabled = true; s.append(o); break; } if (p === cur && !q.length) continue; const t = plain(p.text + ' ' + p.year); if (q.every(x => t.includes(x))) add(p); } s.value = root;
  }
  // The person with the most ancestors or descendants in the file
  function suggest() {
    const down = $('type').value === 'descendants', next = (id) => { const p = data.people.get(id); if (down) return p.fams.flatMap(f => data.families.get(f).children); const f = FT.gedcom.parentsOf(data, p); return f ? f.family.parents : []; };
    const ids = [...data.people.keys()], start = ids.filter(i => { const p = data.people.get(i); return down ? !p.famc.length : !p.fams.some(f => data.families.get(f).children.length); }); let best = null; const t0 = Date.now();
    for (const id of start.length ? start : ids) { const seen = new Set([id]), st = [id]; while (st.length) for (const k of next(st.pop())) if (!seen.has(k)) { seen.add(k); st.push(k); } if (!best || seen.size > best.n) best = { id, n: seen.size }; if (Date.now() - t0 > 3000) break; }
    root = best.id; $('search').value = ''; people(); titleTouched = false; draw(true);
  }
  function options() {
    const type = $('type').value; if ($('living').checked) { if (!hidden.size) hidden = FT.gedcom.living(data, new Date().getFullYear()); } else hidden = new Set();
    if (!titleTouched) $('title').value = hidden.has(root) || !data.people.get(root).full ? 'Family tree' : (type === 'descendants' ? 'Descendants of ' : 'Ancestors of ') + data.people.get(root).full;
    return { type, generations: +$('generations').value, direction: $('direction').value, angle: +$('angle').value, dates: $('dates').value, places: $('places').checked, colors: $('colors').checked ? 'branch' : 'none', hidden, title: $('title').value.trim(), footer: isPro() ? '' : CREDIT };
  }
  function draw(refit) {
    if (!data) return; const type = $('type').value; document.querySelectorAll('[data-for]').forEach(l => { l.hidden = !l.dataset.for.split(' ').includes(type); });
    try { chart = FT.chart(data, root, options()); } catch (e) { fail(e.message); return; } const st = $('stage'); 
    const doc = new DOMParser().parseFromString(FT.out.svg(chart, $('title').value), 'image/svg+xml'); st.replaceChildren(document.importNode(doc.documentElement, true)); if (refit || !zoom) fit(); else size();
    const i = chart.info; $('info').textContent = i.people.toLocaleString('en') + ' people, ' + i.generations + ' generations' + (i.hidden ? ', ' + i.hidden + ' living hidden' : '') + (i.more ? '. More generations exist for ' + i.more + ' line' + (i.more > 1 ? 's' : '') + '.' : '.') + (i.repeats ? ' [1], [2]… mark people who appear twice.' : ''); estimate(); $('notes').textContent = '';
  }
  function size() { const s = $('stage').firstElementChild; s.setAttribute('width', chart.w * zoom); s.setAttribute('height', chart.h * zoom); }
  function fit() { const st = $('stage'); zoom = Math.min((st.clientWidth - 4) / chart.w, (st.clientHeight - 4) / chart.h, 3); size(); }
  const setZoom = (k) => { const st = $('stage'), cx = (st.scrollLeft + st.clientWidth / 2) / zoom, cy = (st.scrollTop + st.clientHeight / 2) / zoom; zoom = Math.min(8, Math.max(0.01, zoom * k)); size(); st.scrollLeft = cx * zoom - st.clientWidth / 2; st.scrollTop = cy * zoom - st.clientHeight / 2; };
  function plan() { const v = $('paper').value, t = $('tiles').value; return { paper: v === 'natural' ? 'A4' : v, natural: v === 'natural', tiles: v === 'natural' ? null : t || null, title: $('title').value }; }
  function estimate() {
    const p = plan(), s = FT.out.SIZES[p.paper], MM = 72 / 25.4, land = chart.w > chart.h, m = p.tiles ? 0 : 20, k = p.natural ? 1 : Math.min(((land ? s[1] : s[0]) - m) * MM / chart.w, ((land ? s[0] : s[1]) - m) * MM / chart.h), pt = chart.minText * k;
    $('estimate').textContent = 'Smallest text on paper: ' + pt.toFixed(1) + ' pt' + (pt < 4 ? ', too small to read. Choose larger paper, fewer generations or cut sheets.' : pt < 5.5 ? ', small but readable from close up.' : ', readable.') + (p.natural ? ' Page: ' + Math.round(chart.w / MM + 20) + ' × ' + Math.round(chart.h / MM + 20) + ' mm.' : ''); $('estimate').className = pt < 4 ? 'badtext' : 'soft';
  }
  function note(c, list) { const n = $('notes'); n.textContent = ''; if (list.length) { const d = el('div', 'msg ' + c); list.forEach(t => d.append(el('div', '', t))); n.append(d); } }
  function download(data, name, type) { const u = URL.createObjectURL(new Blob([data], { type })), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000); }
  const base = () => ($('title').value || 'family-tree').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'family-tree';
  $('pdf').onclick = async () => {
    const p = plan(); if (!isPro() && (p.natural || p.tiles || !FREE.includes(p.paper))) { note('', ['Posters larger than A3 and posters cut into sheets are part of the Pro version. One page in A4, A3, Letter or Tabloid is free.']); return; }
    $('pdf').disabled = true; try { const r = await FT.out.pdf(chart, p), name = base() + '.pdf'; download(r.bytes, name, 'application/pdf'); note(r.missing.length ? '' : 'good', ['Saved as ' + name + (r.tiles ? ': ' + r.tiles.sheets + ' sheets and an overview page.' : '.'), ...(r.missing.length ? ['The font has no sign for: ' + r.missing.slice(0, 20).join(' ') + '. These are empty boxes in the PDF; the SVG shows them.'] : [])]); } catch (e) { note('bad', [e.message]); } $('pdf').disabled = false;
  };
  $('svg').onclick = () => { if (!isPro()) { note('', ['SVG for editing and for print shops is part of the Pro version.']); return; } download(FT.out.svg(chart, $('title').value), base() + '.svg', 'image/svg+xml'); note('good', ['Saved.']); };
  $('form').onsubmit = (e) => e.preventDefault(); $('search').oninput = people; $('people').onchange = () => { if ($('people').value) { root = $('people').value; titleTouched = false; draw(true); } }; $('most').onclick = suggest;
  for (const id of ['type', 'generations', 'direction', 'angle', 'dates', 'places', 'colors', 'living']) $(id).onchange = () => draw(true); $('title').oninput = () => { titleTouched = true; draw(false); }; $('encoding').onchange = read; $('paper').onchange = $('tiles').onchange = estimate; $('fit').onclick = fit; $('in').onclick = () => setZoom(1.4); $('outz').onclick = () => setZoom(1 / 1.4);
  async function take(f) { if (!f) return; fileName = f.name; bytes = new Uint8Array(await f.arrayBuffer()); root = ''; $('encoding').value = 'auto'; read(); }
  $('file').onchange = (e) => take(e.target.files[0]).then(() => { e.target.value = ''; }); $('demo').onclick = () => take(new File([DEMO_GED], 'demo.ged'));
  for (const t of ['dragover', 'dragenter']) document.addEventListener(t, e => { e.preventDefault(); $('drop').classList.add('over'); }); for (const t of ['dragleave', 'drop']) document.addEventListener(t, e => { e.preventDefault(); $('drop').classList.remove('over'); }); document.addEventListener('drop', e => take(e.dataTransfer.files[0]));
})();
