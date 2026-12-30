'use strict';
/* ===== PAID PART: the only switch. A stub; no payment code. For testing: open index.html?pro=1 =====
 * Free: all checks, advert comparison, builder and PDF. Paid: DOCX export and several saved versions. */
function isPro() { return true; }

const $ = s => document.querySelector(s), C = window.cvcore, KEY = 'cv-check';
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(KEY + k)) || d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }, del(k) { try { localStorage.removeItem(KEY + k); } catch (e) { /* */ } } };
let ui = store.get('ui', (navigator.language || '').startsWith('sk') ? 'sk' : 'en'), L = T[ui], meta = null, metaText = '', last = null;
const EMPTY = () => ({ name: '', title: '', email: '', phone: '', city: '', link: '', summary: '', experience: [], education: [], skills: '', languages: '', other: [] });
let cv = Object.assign(EMPTY(), store.get('cv', {})), cvlang = store.get('cvlang', ui);
const el = (t, p, ...k) => { const e = document.createElement(t); Object.assign(e, p || {}); e.append(...k); return e; };
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v[k] === undefined ? m : v[k]));

function tab(id) { for (const b of document.querySelectorAll('nav button')) { const on = b.id === 'tb-' + id; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('#' + b.getAttribute('aria-controls')).hidden = !on; } }
document.querySelectorAll('nav button').forEach((b, i, a) => { b.onclick = () => tab(b.id.slice(3)); b.onkeydown = e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = a[(i + d + a.length) % a.length]; tab(n.id.slice(3)); n.focus(); } }; });

function language() {
  L = T[ui]; document.documentElement.lang = ui; $('#ui').value = ui; document.title = L.h1;
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = L[e.dataset.t]; });
  $('#docx').textContent = isPro() ? L.docx : L.docxLock; $('#docx').disabled = !isPro(); $('#saveVer').disabled = $('#ver').disabled = $('#delVer').disabled = !isPro(); $('#saveVer').textContent = isPro() ? L.saveVer : L.verLock;
  $('#known').replaceChildren(...L.known.map(([t, s]) => el(t === 'h' ? 'h2' : t === 'li' ? 'li' : 'p', { textContent: s })));
  drawForm(); drawVer(); if (last) show(last);
}
$('#ui').onchange = e => { ui = e.target.value; store.set('ui', ui); language(); };

/* ---------- reading files ---------- */
let pdfjs = null;
async function readPdf(bytes) {
  if (!pdfjs) { try { pdfjs = await import('./lib/pdf.min.mjs'); } catch (e) { throw Error(location.protocol === 'file:' ? L.eFile : e.message); } pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.mjs', location.href).href; }
  const task = pdfjs.getDocument({ data: bytes, verbosity: 0 }); let doc;
  try { doc = await task.promise; } catch (e) { throw Error(e.name === 'PasswordException' ? L.ePass : e.message); }
  const items = [], links = [], max = Math.min(doc.numPages, 30);
  for (let p = 1; p <= max; p++) {
    const page = await doc.getPage(p), tc = await page.getTextContent({ disableNormalization: true });
    tc.items.forEach(i => { if (i.str !== undefined) items.push({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.hypot(i.transform[2], i.transform[3]) || i.height, page: p }); });
    (await page.getAnnotations()).forEach(a => { if (a.url || a.unsafeUrl) links.push(a.url || a.unsafeUrl); });
  }
  const mark = await doc.getMarkInfo().catch(() => null), r = { pages: doc.numPages, layout: C.layout(items), links, tagged: !!(mark && (mark instanceof Map ? mark.get('Marked') : mark.Marked)) };
  await task.destroy(); return r;
}
async function load(name, buf) {
  if (/\.pdf$/i.test(name)) { const m = await readPdf(new Uint8Array(buf)); return { text: C.clean(m.layout.stored), meta: m }; }
  if (/\.docx$/i.test(name)) { const d = await C.docxText(buf); return { text: d.text, meta: { docx: d } }; }
  if (/\.(txt|md)$/i.test(name)) return { text: C.clean(new TextDecoder().decode(buf)), meta: null };
  throw Error(L.eType);
}
$('#file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return; const msg = $('#fmsg');
  try { if (f.size > 2e7) throw Error(L.eBig); msg.textContent = L.reading; const r = await load(f.name, await f.arrayBuffer()); setText(r.text, r.meta); run(); msg.textContent = `${L.loaded} ${r.text.split(/\s+/).filter(Boolean).length} ${L.words}`; } catch (x) { msg.textContent = `${L.eOpen} ${x.message}`; setText('', null); $('#res').replaceChildren(); $('#views').hidden = true; last = null; }
  e.target.value = '';
};
function setText(t, m) { $('#text').value = t; meta = m; metaText = t; }
function run() { const t = $('#text').value; show({ text: t, meta: t === metaText ? meta : null }); }
$('#run').onclick = run;
function results(s) {
  const r = C.check(s.text, s.meta && !s.meta.docx ? s.meta : {}).results, d = s.meta && s.meta.docx;
  if (d) { if (d.header) r.push({ id: 'docxHeader', level: 'warn', v: { x: d.header.slice(0, 80) } }); if (d.textBoxes) r.push({ id: 'docxBoxes', level: 'warn', v: {} }); if (d.tables) r.push({ id: 'docxTables', level: 'info', v: { n: d.tables } }); }
  const o = { bad: 0, warn: 1, info: 2, ok: 3 }; return r.map((x, i) => [x, i]).sort((a, b) => o[a[0].level] - o[b[0].level] || a[1] - b[1]).map(x => x[0]);
}
function show(s) {
  last = s; const ul = el('ul', { className: 'r' });
  results(s).forEach(r => { const v = Object.assign({}, r.v); if (v.k) v.k = L.k[v.k]; const li = el('li', { className: r.level }, el('span', { className: 'tag', textContent: L.lv[r.level] }), el('span', { textContent: fill(L.m[r.id], v) })); li.dataset.id = r.id; ul.append(li); });
  $('#res').replaceChildren(el('div', { className: 'card' }, ul));
  const y = s.meta && s.meta.layout; $('#views').hidden = !y; if (y) { $('#v1').textContent = y.stored; $('#v2').textContent = y.rows; }
}
$('#toBuild').onclick = () => { const t = $('#text').value; if (!t.trim()) return; if ((cv.name || cv.experience.length) && !confirm(L.confirmMove)) return; cv = C.parse(t); save(); drawForm(); tab('build'); $('#bmsg').textContent = L.moved; };

/* ---------- builder ---------- */
const save = () => store.set('cv', cv);
function field(o, k, label, big, w) { const i = el(big ? 'textarea' : 'input', { value: o[k] || '' }); if (big) i.rows = Math.min(14, Math.max(3, (o[k] || '').split('\n').length + 1)); i.dataset.k = k; i.oninput = () => { o[k] = i.value; save(); }; return el('label', { className: big || w ? 'w' : '' }, label, i); }
function drawForm() {
  const F = L.f, form = $('#form'), card = (h, ...k) => el('div', { className: 'card' }, el('h2', { textContent: h }), ...k);
  const list = (k, fields) => { const box = card(F[k]); box.id = 'c-' + k; cv[k].forEach((o, i) => { const b = el('div', { className: 'bar' }); if (i) b.append(el('button', { type: 'button', textContent: F.up, onclick: () => { [cv[k][i - 1], cv[k][i]] = [cv[k][i], cv[k][i - 1]]; save(); drawForm(); } })); b.append(el('button', { type: 'button', textContent: F.del, onclick: () => { cv[k].splice(i, 1); save(); drawForm(); } })); box.append(el('div', { className: 'entry' }, el('div', { className: 'f' }, ...fields.map(([n, l, big]) => field(o, n, F[l], big))), b)); }); box.append(el('button', { type: 'button', textContent: F.add, className: 'add', onclick: () => { cv[k].push(k === 'other' ? { head: '', text: '' } : { role: '', org: '', from: '', to: '', text: '' }); save(); drawForm(); $('#c-' + k).querySelectorAll('.entry:last-of-type input')[0].focus(); } })); return box; };
  const ent = q => [['role', 'role' + q], ['org', 'org' + q], ['from', 'from'], ['to', 'to'], ['text', 'text', true]];
  form.replaceChildren(el('div', { className: 'card' }, el('div', { className: 'f' }, ...['name', 'title', 'email', 'phone', 'city', 'link'].map(k => field(cv, k, F[k])), field(cv, 'summary', F.summary, true))), list('experience', ent('')), list('education', ent('2')), el('div', { className: 'card' }, field(cv, 'skills', F.skills, true), field(cv, 'languages', F.languages, true)), list('other', [['head', 'head'], ['text', 'body', true]]));
  $('#cvlang').value = cvlang;
}
$('#form').onsubmit = e => e.preventDefault();
$('#cvlang').onchange = e => { cvlang = e.target.value; store.set('cvlang', cvlang); };
const out = () => { const c = JSON.parse(JSON.stringify(cv)); c.experience.forEach(e => { if (e.from && !e.to) e.to = 'now'; }); return C.toDoc(c, cvlang); };
const fname = ext => (C.strip(cv.name || 'cv').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cv') + (cv.name ? '-cv' : '') + '.' + ext;
function dl(bytes, name, type) { const a = el('a', { href: URL.createObjectURL(new Blob([bytes], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const note = d => { const m = docgen.missing(d); $('#bmsg').textContent = L.made + (m.length ? ` ${L.miss} ${m.join(' ')}` : ''); };
$('#pdf').onclick = async () => { const d = out(); dl((await docgen.pdf(d)).bytes, fname('pdf'), 'application/pdf'); note(d); };
$('#docx').onclick = () => { if (!isPro()) return; const d = out(); dl(docgen.docx(d), fname('docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); note(d); };
$('#self').onclick = async () => { try { const p = await docgen.pdf(out()), r = await load('x.pdf', p.bytes); setText(r.text, r.meta); show(r); tab('check'); $('#fmsg').textContent = ''; } catch (e) { $('#bmsg').textContent = e.message; } };
$('#clear').onclick = () => { if (!confirm(L.confirmClear)) return; cv = EMPTY(); store.del('cv'); drawForm(); };
/* versions (paid) */
function drawVer() { const v = store.get('vers', {}); $('#ver').replaceChildren(new Option(L.current, ''), ...Object.keys(v).map(n => new Option(n, n))); }
$('#saveVer').onclick = () => { if (!isPro()) return; const n = (prompt(L.verName) || '').trim(); if (!n) return; const v = store.get('vers', {}); v[n] = { cv, cvlang }; store.set('vers', v); drawVer(); $('#ver').value = n; };
$('#ver').onchange = e => { const v = store.get('vers', {})[e.target.value]; if (v) { cv = Object.assign(EMPTY(), JSON.parse(JSON.stringify(v.cv))); cvlang = v.cvlang; save(); drawForm(); } };
$('#delVer').onclick = () => { const v = store.get('vers', {}); delete v[$('#ver').value]; store.set('vers', v); drawVer(); };

/* ---------- advert ---------- */
$('#cmp').onclick = () => {
  const src = $('#adsrc').value === 'build' ? C.toText(out()) : $('#text').value, ad = $('#ad').value, box = $('#adres');
  if (!src.trim() || !ad.trim()) { box.textContent = L.adNone; return; }
  const r = C.compare(src, ad), part = st => { const a = r.filter(x => x.state === st).slice(0, 80), ul = el('ul', { className: 'words' }); ul.id = 'w-' + st; a.forEach(x => { const li = el('li', { textContent: x.word }); if (x.state === 'form') li.append(' ', el('small', { textContent: `(${x.as})` })); if (x.n > 1) li.append(' ', el('small', { textContent: x.n + L.times })); ul.append(li); }); return [el('h3', { textContent: `${L[st]} (${a.length})` }), ul]; };
  box.replaceChildren(el('div', { className: 'card' }, ...part('no'), ...part('form'), ...part('same')));
};
language(); tab('check');
