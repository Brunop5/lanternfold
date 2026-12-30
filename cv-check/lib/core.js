/* CV analysis, import and document model. No DOM, no network. Tested with Node. */
(function (g) {
  'use strict';
  const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const clean = s => String(s || '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ').replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  /* ---------- section headings ---------- */
  const HEAD = {
    summary: ['summary', 'profile', 'about me', 'about', 'objective', 'personal statement', 'professional summary', 'career summary', 'profil', 'o mne', 'zhrnutie', 'suhrn', 'ciel', 'profesijny profil', 'osobny profil', 'executive summary', 'career objective', 'career profile', 'professional profile', 'personal profile', 'summary of qualifications'],
    experience: ['experience', 'work experience', 'professional experience', 'employment', 'employment history', 'work history', 'career history', 'relevant experience', 'pracovne skusenosti', 'pracovna prax', 'prax', 'odborna prax', 'priebeh zamestnani', 'zamestnanie', 'skusenosti', 'doterajsia prax', 'profesijna prax', 'professional background', 'internships', 'internship experience', 'work and internship experience', 'research experience', 'teaching experience', 'professional history', 'industry experience', 'clinical experience'],
    education: ['education', 'education and training', 'qualifications', 'academic background', 'studies', 'vzdelanie', 'vzdelanie a kurzy', 'vzdelanie a priprava', 'studium', 'dosiahnute vzdelanie', 'education and certifications', 'education and qualifications', 'academic qualifications', 'academic history', 'educational background', 'vzdelanie a odborna priprava'],
    skills: ['skills', 'key skills', 'technical skills', 'core skills', 'competencies', 'skills and tools', 'tools', 'technologies', 'zrucnosti', 'schopnosti', 'znalosti', 'technicke zrucnosti', 'pocitacove znalosti', 'odborne znalosti', 'zrucnosti a znalosti', 'schopnosti a zrucnosti', 'pc znalosti', 'technologie', 'core competencies', 'key competencies', 'areas of expertise', 'expertise', 'additional skills', 'computer skills', 'it skills', 'digital skills', 'professional skills', 'soft skills', 'hard skills', 'skills and interests', 'skills and abilities', 'skills summary', 'technical proficiencies', 'digitalne zrucnosti'],
    languages: ['languages', 'language skills', 'jazyky', 'jazykove znalosti', 'cudzie jazyky', 'jazykove schopnosti', 'jazykove zrucnosti'],
    other: ['certificates', 'certifications', 'courses', 'courses and certificates', 'training', 'projects', 'publications', 'volunteering', 'interests', 'hobbies', 'references', 'awards', 'additional information', 'other', 'driving licence', 'contact', 'contacts', 'personal details', 'certifikaty', 'kurzy', 'kurzy a certifikaty', 'skolenia', 'projekty', 'publikacie', 'dobrovolnictvo', 'zaujmy', 'konicky', 'referencie', 'ocenenia', 'dalsie informacie', 'doplnujuce informacie', 'ine', 'volunteer experience', 'volunteer work', 'leadership experience', 'extracurricular activities', 'certifications and licenses', 'licenses and certifications', 'licenses', 'professional development', 'selected projects', 'personal projects', 'key projects', 'awards and honors', 'honors and awards', 'honours and awards', 'awards and achievements', 'memberships', 'professional memberships', 'affiliations', 'hobbies and interests', 'interests and hobbies', 'conferences', 'patents', 'vodicsky preukaz', 'kontakt', 'kontaktne udaje', 'osobne udaje'],
  };
  const HM = new Map(); for (const k in HEAD) HEAD[k].forEach(h => HM.set(h, k));
  function heading(line) { const t = strip(line).replace(/[^a-z& ]/g, ' ').replace(/&/g, ' and ').replace(/\s+/g, ' ').trim(); if (!t || line.length > 45 || /[.,;]\s*$/.test(line) || /\d/.test(line)) return null; const sp = /^(\S )+\S$/.test(line.trim()) ? strip(line).replace(/\s/g, '') : null; if (sp) for (const [h, k] of HM) if (h.replace(/ /g, '') === sp) return k; return HM.get(t) || HM.get(t.replace(/ a /g, ' and ')) || null; }

  /* ---------- dates ---------- */
  const MON = [['january', 'jan', 'januar', 'januara'], ['february', 'feb', 'februar', 'februara'], ['march', 'mar', 'marec', 'marca'], ['april', 'apr', 'aprila'], ['may', 'maj', 'maja'], ['june', 'jun', 'juna'], ['july', 'jul', 'jula'], ['august', 'aug', 'augusta'], ['september', 'sep', 'sept', 'septembra'], ['october', 'oct', 'oktober', 'oktobra', 'okt'], ['november', 'nov', 'novembra'], ['december', 'dec', 'decembra']];
  const MM = {}; MON.forEach((a, i) => a.forEach(x => { MM[x] = i + 1; }));
  const mn = Object.keys(MM).sort((a, b) => b.length - a.length).join('|');
  const SEAS = 'spring|summer|autumn|fall|winter';
  const ONE = `(?:(?:${mn})\\.? (?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?,? (?:19|20)\\d\\d|(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th|\\.)? (?:${mn})\\.?,? (?:19|20)\\d\\d|(?:${mn})\\.? ?['\u2019]\\d\\d(?!\\d)|(?:${SEAS}) (?:19|20)\\d\\d|(?:(?:0?[1-9]|[12]\\d|3[01])\\. ?)?(?:0?[1-9]|1[0-2])(?: ?[./] ?|-)(?:19|20)\\d\\d|(?:${mn})\\.?,? (?:19|20)\\d\\d|(?:19|20)\\d\\d-(?:0[1-9]|1[0-2])(?!\\d)|(?:19|20)\\d\\d)`;
  const NOW = '(?:date|present|now|current|currently|today|ongoing|sucasnost|sucasnosti|doteraz|dnes|trva|teraz)';
  const RANGE = new RegExp(`(?<![\\d.])(?:(?:od|from) )?(${ONE}) ?(?:-|–|—|to|do|until|till|az) ?(?:do )?(${ONE}|${NOW}|\\d{1,2}(?![\\d./-]?\\d))(?![\\d])`, 'g');
  const SHORT = new RegExp(`(?<![\\d./-])(0?[1-9]|1[0-2])/(\\d\\d) ?(?:-|–|—|to|do) ?(?:(0?[1-9]|1[0-2])/(\\d\\d)|${NOW})(?![\\d./-])`, 'g');
  const SINCE = new RegExp(`(?<![\\d.])(?:od|since) (${ONE})(?![\\d])`, 'g');
  const SINGLE = new RegExp(`(?<![\\d./-])(${ONE})(?![\\d]|[./-]\\d)`, 'g');
  const stripKeep = s => { let o = ''; for (const c of s) { const n = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); o += n.length === c.length ? n : c; } return o; };
  function pd(s, year) {
    s = s.trim(); if (new RegExp(`^${NOW}$`).test(s)) return { now: true };
    let m;
    if ((m = /^((?:19|20)\d\d)-(\d\d)$/.exec(s))) return { y: +m[1], m: +m[2] };
    if ((m = /(\d{1,2})(?: ?[./] ?|-)((?:19|20)\d\d)$/.exec(s))) return { y: +m[2], m: +m[1] };
    if ((m = new RegExp(`^(${mn})\\.? ?['\u2019](\\d\\d)$`).exec(s))) return { y: (+m[2] > 50 ? 1900 : 2000) + +m[2], m: MM[m[1]] };
    if ((m = new RegExp(`^(?:${SEAS}) (\\d{4})$`).exec(s))) return { y: +m[1], m: null };
    if ((m = new RegExp(`^(${mn})\\.? \\d{1,2}(?:st|nd|rd|th)?,? (\\d{4})$`).exec(s))) return { y: +m[2], m: MM[m[1]] };
    if ((m = new RegExp(`^(?:\\d{1,2}(?:st|nd|rd|th|\\.)? )?(${mn})\\.?,? ((?:19|20)\\d\\d)$`).exec(s))) return { y: +m[2], m: MM[m[1]] };
    if ((m = /^((?:19|20)\d\d)$/.exec(s))) return { y: +m[1], m: null };
    if (/^\d{1,2}$/.test(s) && year) return { y: year, m: +s };
    return null;
  }
  function ranges(line) {
    const t = stripKeep(line), r = [], cut = m => ({ start: m.index, end: m.index + m[0].length, raw: line.slice(m.index, m.index + m[0].length) });
    /* 06/19 - 08/21 is month and year only when both sides fit; 2019 - 22 only when 22 can be the end year */
    for (const m of t.matchAll(SHORT)) { const y = v => (+v > 50 ? 1900 : 2000) + +v, a = { y: y(m[2]), m: +m[1] }, b = m[4] ? { y: y(m[4]), m: +m[3] } : { now: true }; if (b.now || b.y * 12 + b.m >= a.y * 12 + a.m) r.push({ from: a, to: b, ...cut(m) }); }
    for (const m of t.matchAll(RANGE)) { const from = pd(m[1]); if (!from) continue; if (/^\d\d$/.test(m[2]) && /^\d{4}$/.test(m[1]) && +m[2] > 12) { const y = Math.floor(from.y / 100) * 100 + +m[2]; if (y >= from.y && y <= new Date().getFullYear() + 1) r.push({ from, to: { y, m: null }, ...cut(m) }); continue; } if (/^\d{1,2}$/.test(m[2]) && from.m !== null && /-/.test(m[1])) continue; if (/^\d{1,2}$/.test(m[2])) continue; const to = pd(m[2]); if (to) r.push({ from, to, start: m.index, end: m.index + m[0].length, raw: line.slice(m.index, m.index + m[0].length) }); }
    for (const m of t.matchAll(SINCE)) if (!r.some(x => m.index < x.end && m.index + m[0].length > x.start)) r.push({ from: pd(m[1]), to: { now: true }, start: m.index, end: m.index + m[0].length, raw: line.slice(m.index, m.index + m[0].length) });
    return r;
  }
  function singles(line) { const t = stripKeep(line), r = []; for (const m of t.matchAll(SINGLE)) { const d = pd(m[1]); if (d) r.push({ d, start: m.index, end: m.index + m[0].length, raw: line.slice(m.index, m.index + m[0].length) }); } return r; }
  const val = d => (d.now ? 1e6 : d.y * 12 + (d.m || 1) - 1);

  /* ---------- contacts ---------- */
  const EMAIL = /[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.\p{L}{2,}/u;
  const PHONE = /(?:\+|00)\d{1,3}[ ()./-]{0,2}(?:\d[ ()./-]{0,2}){7,12}\d|(?<![\d.])0\d{2,3}[ /-]?\d{3}[ -]?\d{2,3}(?:[ -]?\d{2,3})?(?!\d)|\(\d{3}\) ?\d{3}[ .-]\d{4}|(?<![\d.])\d{3}([ .-])\d{3}\1\d{4}(?!\d)|(?<![\d.])0\d{4} ?\d{3} ?\d{3}(?!\d)|(?<![\d.])0\d{2,3} \d{3,4} \d{4}(?!\d)/;
  const LINK = /(?:https?:\/\/|www\.)[^\s,;|]+|(?:linkedin\.com|github\.com|gitlab\.com)\/[^\s,;|]+/i;
  const contacts = t => ({ email: (t.match(EMAIL) || [''])[0], phone: (t.match(PHONE) || [''])[0].trim(), link: (t.match(LINK) || [''])[0] });

  /* ---------- import: text -> form. Nothing is dropped; what is not recognised goes to a text field. ---------- */
  const BUL = /^\s*(?:[•●▪■◦‣⁃∙·*–—-]|\uf0b7|o(?= ))\s+/;
  function sections(text) {
    const out = [{ kind: 'top', head: '', lines: [] }];
    clean(text).split('\n').forEach(l => { const k = l && heading(l); if (k) out.push({ kind: k, head: l.replace(/:\s*$/, ''), lines: [] }); else out[out.length - 1].lines.push(l); });
    return out;
  }
  function entries(lines) {
    const L = lines.filter(l => l.trim()), at = []; L.forEach((l, i) => { if (!BUL.test(l)) { const r = ranges(l); const s = r[0] || (l.length < 90 && singles(l).length === 1 && { from: singles(l)[0].d, to: null, single: true, ...singles(l)[0] }); if (s && l.length - (s.end - s.start) < 120) at.push({ i, r: s, l }); } });
    if (!at.length) return { pre: L, list: [] };
    const list = [], used = new Set();
    const items = at.map((a, k) => {
      const rest = (a.l.slice(0, a.r.start) + ' ' + a.l.slice(a.r.end)).replace(/\(\s*\)/g, '').replace(/^[\s,;:|–—-]+|[\s,;:|–—(-]+$/g, '').trim();
      let start = a.i; const heads = rest ? [rest] : [];
      if (!rest) { const low = k ? at[k - 1].i + 1 : 0; const prev = []; for (let j = a.i - 1; j >= low && prev.length < 2; j--) { if (BUL.test(L[j]) || L[j].length > 80 || /[.!?]$/.test(L[j])) break; prev.unshift(L[j]); start = j; }
        if (k && prev.length && start === low) { /* do not take the body of the previous entry when it has no other text */ const free = a.i - low; if (free <= prev.length && free > 1) { prev.shift(); start++; } }
        heads.push(...prev); }
      return { ...a, heads, start };
    });
    items.forEach((a, k) => {
      const end = k + 1 < items.length ? items[k + 1].start : L.length, body = L.slice(a.i + 1, end), heads = a.heads.slice();
      for (let q = heads.length ? 1 : 2; q > 0 && heads.length < 2 && body.length; q--) if (!BUL.test(body[0]) && body[0].length < 70 && (!/[.!?;]$/.test(body[0]) || /(s\. ?r\. ?o\.|a\. ?s\.|inc\.|ltd\.|co\.)$/i.test(body[0]))) heads.push(body.shift());
      let role = heads[0] || '', org = heads[1] || '';
      if (heads.length < 2 && role) { const m = /^(.{2,60}?)(?: \| | – | — | - |, | at | @ )(.{2,})$/.exec(role); if (m) { role = m[1]; org = m[2]; } }
      list.push({ role, org, from: a.r.single ? '' : fmt(a.r.from), to: a.r.single ? fmt(a.r.from) : fmt(a.r.to), text: body.map(x => x.replace(BUL, '• ')).join('\n') });
      for (let j = a.start; j < end; j++) used.add(j);
    });
    return { pre: L.slice(0, items[0].start), list };
  }
  const fmt = d => (!d ? '' : d.now ? 'now' : d.m ? `${String(d.m).padStart(2, '0')}/${d.y}` : String(d.y));
  function parse(text) {
    const cv = { name: '', title: '', email: '', phone: '', city: '', link: '', summary: '', experience: [], education: [], skills: '', languages: '', other: [] };
    const S = sections(text), add = (k, t) => { if (t) cv[k] += (cv[k] ? '\n' : '') + t; }, left = [];
    S.forEach(s => {
      const body = s.lines.join('\n').trim();
      if (s.kind === 'top') {
        s.lines.filter(Boolean).forEach((l, i) => {
          let r = l; for (const [k, re] of [['email', EMAIL], ['link', LINK], ['phone', PHONE]]) { const m = r.match(re); if (m && !cv[k]) { cv[k] = m[0].trim(); r = r.replace(m[0], ' '); } }
          if (r !== l) { r = r.replace(/\b(e-?mail|tel(?:ef[oó]n)?|phone|mobil(?:e)?|t|m|e)\b\.?\s*:?/gi, ' ').replace(/[\s|•·,;:/]+$|^[\s|•·,;:/]+/g, '').replace(/\s*[|•·]\s*(?=[|•·])/g, '').trim(); }
          if (!r) return;
          if (!cv.name && i < 4 && /^\p{Lu}/u.test(r) && r.split(' ').length <= 6 && !/\d/.test(r) && !/^(curriculum vitae|cv|resume|životopis|zivotopis|európsky|štruktúrovaný)/i.test(r)) { cv.name = r; return; }
          if (/^(curriculum vitae|cv|resume|résumé|[a-záéíó ]*životopis)$/i.test(r)) return;
          if (r !== l && !cv.city && r.length < 70) { cv.city = r; return; }
          if (cv.name && !cv.title && i < 5 && r.length < 80 && !/[.!?]$/.test(r)) { cv.title = r; return; }
          left.push(r);
        });
      } else if (s.kind === 'experience' || s.kind === 'education') { const e = entries(s.lines); cv[s.kind].push(...e.list); if (e.pre.length) { if (e.list.length || s.kind === 'education') cv.other.push({ head: s.head, text: e.pre.join('\n') }); else cv.other.push({ head: s.head, text: body }); } }
      else if (s.kind === 'other') {
        const c = contacts(body); let r = body; if (/kontakt|contact|osobne|personal/.test(strip(s.head))) for (const k of ['email', 'link', 'phone']) if (c[k] && !cv[k]) { cv[k] = c[k]; r = r.replace(c[k], '').replace(/^(e-?mail|tel(?:ef[oó]n)?|phone|mobil(?:e)?|web)\.?\s*:?\s*$/gim, ''); }
        r = r.replace(/\n{2,}/g, '\n').trim(); if (r) cv.other.push({ head: s.head, text: r });
      } else add(s.kind, body);
    });
    if (left.length) cv.summary = left.join('\n') + (cv.summary ? '\n' + cv.summary : '');
    return cv;
  }

  /* ---------- PDF layout: items = [{str,x,y,w,h,page}] in stored order ---------- */
  function layout(items) {
    const segs = []; let cur = null;
    items.forEach(i => { if (!i.str.trim()) { if (cur && i.str) cur.text += ' '; return; } const same = cur && cur.page === i.page && Math.abs(cur.y - i.y) < Math.max(2, i.h * 0.4) && i.x - cur.x1 < i.h * 1.6 && i.x - cur.x1 > -i.h; if (same) { if (i.x - cur.x1 > i.h * 0.18 && !/\s$/.test(cur.text) && !/^\s/.test(i.str)) cur.text += ' '; cur.text += i.str; cur.x1 = Math.max(cur.x1, i.x + i.w); } else { cur = { page: i.page, x0: i.x, x1: i.x + i.w, y: i.y, h: i.h || 8, text: i.str }; segs.push(cur); } });
    segs.forEach(s => { s.text = s.text.replace(/\s+/g, ' ').trim(); s.words = s.text.split(' ').length; });
    let up = 0, pairs = 0, near = 0; const lines = new Set();
    segs.forEach((s, i) => {
      const p = segs[i - 1]; if (p && p.page === s.page && s.y - p.y > s.h * 2.5) up++;
      lines.add(s.page + ':' + Math.round(s.y / 3));
      const isDate = t => ranges(t).length || (singles(t).length && t.length < 25);
      segs.forEach((q, j) => { if (j !== i && q.page === s.page && Math.abs(q.y - s.y) < s.h * 0.6 && q.x0 - s.x1 > s.h && s.words >= 2 && q.words >= 2 && !isDate(q.text) && !isDate(s.text)) { pairs++; if (Math.abs(i - j) <= 2) near++; } });
    });
    const columns = pairs >= 4 && pairs / Math.max(1, lines.size) > 0.12;
    const rows = []; [...segs].sort((a, b) => a.page - b.page || b.y - a.y || a.x0 - b.x0).forEach(s => { const r = rows[rows.length - 1]; if (r && r.page === s.page && Math.abs(r.y - s.y) < s.h * 0.5) r.s.push(s); else rows.push({ page: s.page, y: s.y, s: [s] }); });
    return { stored: segs.map(s => s.text).join('\n'), rows: rows.map(r => r.s.sort((a, b) => a.x0 - b.x0).map(s => s.text).join('   ')).join('\n'), columns, mixed: columns && near / pairs > 0.6, jumps: up, segs: segs.length };
  }

  /* ---------- checks. Result: [{id, level: ok|warn|bad|info, v:{}}] ---------- */
  function check(text, meta) {
    meta = meta || {}; const R = [], add = (id, level, v) => R.push({ id, level, v: v || {} }), T = clean(text), words = T.split(/\s+/).filter(w => /[\p{L}\d]/u.test(w)).length, now = meta.today || new Date(), nowV = now.getFullYear() * 12 + now.getMonth();
    if (meta.pages) {
      if (words < 20 * meta.pages) { add('noText', 'bad', { words, pages: meta.pages }); return { results: R, words, dates: [] }; }
      add('hasText', 'ok', { words });
      const junk = [...T].filter(c => /[\ufffd\ue000-\uf8ff]/.test(c) && c !== '\uf0b7').length, lig = (T.match(/[\ufb00-\ufb06]/g) || []).length;
      if (junk > 3) add('junk', junk > T.length * 0.02 ? 'bad' : 'warn', { n: junk }); else if (lig) add('ligatures', 'info', { n: lig });
      if (meta.layout) { if (meta.layout.mixed) add('orderMixed', 'bad'); else if (meta.layout.columns) add('orderColumns', 'warn'); else if (meta.layout.jumps > meta.pages) add('orderJumps', 'warn', { n: meta.layout.jumps }); else add('orderOk', 'ok'); }
      if (meta.tagged === false) add('untagged', 'info');
    } else if (!words) { add('empty', 'bad'); return { results: R, words, dates: [] }; }
    const spaced = (T.match(/(?:^|\s)(?:\p{L} ){4,}\p{L}(?=\s|$)/gu) || []); if (spaced.length) add('spaced', 'warn', { x: spaced[0].trim() });
    const c = contacts(T);
    c.email ? add('email', 'ok', { x: c.email }) : add('noEmail', 'bad');
    c.phone ? add('phone', 'ok', { x: c.phone }) : add('noPhone', 'warn');
    if (meta.links && !c.email) { const m = meta.links.find(l => /^mailto:/i.test(l)); if (m) add('emailOnlyLink', 'bad', { x: m.slice(7) }); }
    const S = sections(T), kinds = new Set(S.map(s => s.kind));
    for (const k of ['experience', 'education', 'skills']) kinds.has(k) ? 0 : add('noSection', k === 'skills' ? 'info' : 'warn', { k });
    if (['experience', 'education', 'skills'].every(k => kinds.has(k))) add('sectionsOk', 'ok');
    /* dates */
    const all = []; S.forEach(s => s.lines.forEach(l => ranges(l).forEach(r => all.push({ ...r, kind: s.kind, line: l }))));
    const ex = all.filter(r => r.kind === 'experience');
    if (kinds.has('experience')) {
      if (!ex.length) add('noDates', 'bad'); else add('datesFound', 'ok', { n: ex.length });
      const yo = ex.filter(r => r.from.m === null || r.to.m === null).length; if (yo && yo < ex.length) add('mixedDates', 'warn', { n: yo, all: ex.length }); else if (yo) add('yearsOnly', 'info');
      const e = entries(S.filter(s => s.kind === 'experience').flatMap(s => s.lines)); const nd = undated(S.filter(s => s.kind === 'experience').flatMap(s => s.lines)); if (e.list.length && nd.length) add('undated', 'warn', { x: nd.slice(0, 3).join(' · ') });
      let bad = false; for (let i = 1; i < ex.length; i++) if (val(ex[i].to) > val(ex[i - 1].to) && val(ex[i].from) > val(ex[i - 1].from)) bad = true; if (bad) add('notReverse', 'info');
      const sorted = ex.map(r => [val(r.from), r.to.now ? nowV : val(r.to) + (r.to.m === null ? 11 : 0)]).sort((a, b) => a[0] - b[0]); let end = null; for (const [a, b] of sorted) { if (end !== null && a - end > 7) add('gap', 'info', { from: ymS(end), to: ymS(a), n: a - end - 1 }); end = Math.max(end === null ? b : end, b); }
    }
    all.forEach(r => { if (!r.to.now && val(r.to) < val(r.from)) add('endBeforeStart', 'bad', { x: r.raw }); if (val(r.from) > nowV) add('future', 'warn', { x: r.raw }); });
    /* length */
    if (words < 120) add('short', 'warn', { words }); else if (words > 1100) add('long', 'warn', { words }); else add('length', 'ok', { words });
    if (meta.pages > 3) add('pages', 'warn', { n: meta.pages });
    const lp = T.split(/\n/).filter(l => l.split(' ').length > 75).length; if (lp) add('longPara', 'info', { n: lp });
    /* personal data */
    const st = strip(T);
    if (/\b\d{6} ?\/ ?\d{3,4}\b/.test(T)) add('rc', 'bad');
    if (/\b(datum narodenia|date of birth|born|narodeny|narodena|dob)\b/.test(st)) add('birth', 'info');
    if (/\b(rodinny stav|marital status|zenaty|vydata|slobodny|slobodna|rozvedeny|rozvedena|married|children|deti)\b/.test(st)) add('family', 'info');
    return { results: R, words, dates: all };
  }
  const ymS = v => `${String(v % 12 + 1).padStart(2, '0')}/${Math.floor(v / 12)}`;
  function undated(lines) { /* blocks separated by an empty line, with no date, that look like an entry heading followed by bullets */
    const out = []; let b = []; const fl = () => { const h = b[0]; if (b.length > 1 && h && !BUL.test(h) && h.length < 80 && b.some(l => BUL.test(l)) && !b.some(l => ranges(l).length || singles(l).length)) out.push(h); b = []; };
    lines.forEach(l => (l.trim() ? b.push(l) : fl())); fl(); return out;
  }

  /* ---------- comparison with a job advert ---------- */
  const STOP = new Set(('a an and are as at be been but by can could do does for from had has have he her his how i if in into is it its may more most must no not of on one or our out over own per she should so some such than that the their them then there these they this those through to too under up us very via was we were what when where which who will with within would you your yours also any all each other both about across after before between during while including include includes etc eg ie job role work working position company team candidate candidates applicant apply application looking offer offers join ideal required requirements requirement responsibilities responsible duties preferred plus need needs strong good great excellent new day days week year years month months time full part well able ability ensure based make using use used help support environment opportunity benefits salary please experience knowledge skills skill ' +
    'aj ak ako ale alebo ani asi az bez bola bolo boli bol by byt cez co cize dalsi dalsie do este ho ich ina ine iny iba ja je jeho jej jemu ju k ked kde kto ktora ktore ktori ktory ku len ma mal mame mat mate medzi moze mozes mozete na nad nam nami nas nasa nase nasej nasich nasu ne nej nemu nie niektore nim o od okrem on ona oni ono po pod podla pokial popri potom pre pred pri proti s sa si sme so ste su svoj svoje ta tak takze tam tato te ten tento ti tie tieto to toho tom tomu toto tu tuto ty tym tymto u uz v va vam vas vasa vase vam vasej viac vo vsak vsetko vsetky vy z za zo ze praca prace pracu praci pracovna pracovne pozicia pozicie poziciu spolocnost spolocnosti firma firmy hladame ponukame ponuka uchadzac uchadzaci uchadzaca nastup plat mzda eur mesiac rok roky rokov dni tyzden vyhodou vyhoda vyhody poziadavky napln zodpovednost minimalne aspon pozadujeme ocakavame zabezpecenie vykon praca prac schopnost ochota dobra dobre dobry vyborna moznost znalost znalosti skusenosti skusenost prax praxe zrucnosti').split(' '));
  const TOK = /[\p{L}\d][\p{L}\d+#./&-]*[\p{L}\d+#]|\p{L}|\d+/gu;
  const toks = t => (clean(t).match(TOK) || []).flatMap(w => { const p = w.split('/'); return p.length > 1 && p.every(x => x.length > 2) ? p : [w]; });
  const SUF = ['ovaniami', 'ovaniach', 'ovaniam', 'ostiam', 'ostiach', 'ostami', 'ovanie', 'ovania', 'ovaniu', 'ovani', 'ments', 'ment', 'ings', 'ing', 'osti', 'ostou', 'ost', 'eho', 'emu', 'ymi', 'imi', 'ich', 'ych', 'ami', 'och', 'iam', 'ej', 'om', 'ov', 'am', 'ach', 'ou', 'ym', 'im', 'ed', 'es', 'er', 'ers', 'ie', 'ia', 'iu', 'ii', 'at', 'it', 's', 'a', 'e', 'i', 'o', 'u', 'y'].sort((a, b) => b.length - a.length);
  function stem(w) { let s = strip(w); if (/[\d+#.]/.test(s) || s.length < 5) return s; for (const x of SUF) if (s.endsWith(x) && s.length - x.length >= 4) { s = s.slice(0, -x.length); break; } return s.replace(/(.)\1$/, '$1'); }
  function compare(cvText, ad) {
    const cv = toks(cvText), exact = new Set(cv.map(strip)), stems = new Map(); cv.forEach(w => { const s = stem(w); if (!stems.has(s)) stems.set(s, w); });
    const m = new Map(); toks(ad).forEach(w => { const l = strip(w); if (STOP.has(l) || STOP.has(stem(w)) || /^\d+$/.test(l) || l.length < 2 && !/^[cr]$/i.test(l) || /^\p{Ll}$/u.test(w)) return; const s = stem(w), o = m.get(s) || { word: w, n: 0, tech: false, forms: new Set() }; o.n++; o.forms.add(l); if (/[+#]|\d|^\p{Lu}{2,}$|\p{Ll}\p{Lu}|\p{L}\.\p{L}/u.test(w)) o.tech = true; m.set(s, o); });
    const list = [...m].map(([s, o]) => ({ word: o.word, n: o.n, tech: o.tech, state: [...o.forms].some(f => exact.has(f)) ? 'same' : stems.has(s) ? 'form' : 'no', as: stems.get(s) || '' }));
    return list.sort((a, b) => (b.tech - a.tech) || b.n - a.n || a.word.localeCompare(b.word));
  }

  /* ---------- document ---------- */
  const LAB = { en: { summary: 'Profile', experience: 'Work experience', education: 'Education', skills: 'Skills', languages: 'Languages', now: 'present' }, sk: { summary: 'Profil', experience: 'Pracovné skúsenosti', education: 'Vzdelanie', skills: 'Zručnosti', languages: 'Jazyky', now: 'súčasnosť' } };
  function toDoc(cv, lang) {
    const L = LAB[lang] || LAB.en, rows = [], put = (style, text) => rows.push({ style, cells: [{ text, lang }] });
    const body = t => clean(t).split('\n').filter(Boolean).forEach(l => (BUL.test(l) ? put('li', l.replace(BUL, '')) : put('p', l)));
    const d = s => (String(s || '').trim() === 'now' ? L.now : String(s || '').trim());
    if (cv.name) put('title', cv.name); if (cv.title) put('sub', [{ t: cv.title, b: true }]);
    [[cv.email, cv.phone].filter(Boolean).join(' | '), [cv.city, cv.link].filter(Boolean).join(' | ')].filter(Boolean).forEach(t => put('p', t));
    if ((cv.summary || '').trim()) { put('h', L.summary); body(cv.summary); }
    for (const k of ['experience', 'education']) {
      const a = (cv[k] || []).filter(e => e.role || e.org || e.text || e.from || e.to); if (!a.length) continue; put('h', L[k]);
      a.forEach((e, i) => { const dt = [d(e.from), d(e.to)].filter(Boolean).join(' – '), hd = [e.role, e.org].filter(Boolean).join(', '); if (i) rows.push({ style: 'small', cells: [{ text: '' }] }); rows.push({ style: 'p', keep: true, cells: [{ text: hd ? [{ t: hd, b: true }] : dt, lang }] }); if (hd && dt) put('p', dt); if (e.text) body(e.text); });
    }
    for (const k of ['skills', 'languages']) if ((cv[k] || '').trim()) { put('h', L[k]); body(cv[k]); }
    (cv.other || []).forEach(o => { if (!o.head && !o.text) return; if (o.head) put('h', o.head); body(o.text || ''); });
    return { title: (cv.name || 'CV') + (cv.title ? ' – ' + cv.title : ''), lang, footer: '', rows, scale: 1.08 };
  }
  const toText = doc => doc.rows.map(r => r.cells.map(c => (r.style === 'li' ? '• ' : '') + (Array.isArray(c.text) ? c.text.map(x => x.t).join('') : c.text)).join(' ')).join('\n');

  /* ---------- DOCX import ---------- */
  async function docxText(buf) {
    const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength); let e = -1;
    for (let i = u.length - 22; i >= Math.max(0, u.length - 65600); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw Error('not a DOCX'); let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true); const files = {};
    for (let k = 0; k < n; k++) { if (v.getUint32(p, true) !== 0x02014b50) throw Error('damaged file'); const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), us = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), o = v.getUint32(p + 42, true), nm = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)); files[nm] = { m, cs, us, o }; p += 46 + nl + xl + cl; }
    const get = async nm => { const f = files[nm]; if (!f) return ''; if (f.us > 3e7) throw Error('file too large'); const s = f.o + 30 + v.getUint16(f.o + 26, true) + v.getUint16(f.o + 28, true), raw = u.subarray(s, s + f.cs); if (f.m === 0) return new TextDecoder().decode(raw); return new TextDecoder().decode(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); };
    const main = await get('word/document.xml'); if (!main) throw Error('not a DOCX');
    const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&#x([\da-f]+);/gi, (m, d) => String.fromCodePoint(parseInt(d, 16))).replace(/&amp;/g, '&');
    const toT = xml => { const x = xml.replace(/<mc:Fallback>[^]*?<\/mc:Fallback>/g, '').replace(/<w:(?:del|instrText)\b[^>]*>[^]*?<\/w:(?:del|instrText)>/g, ''); let o = ''; for (const m of x.matchAll(/<w:p[ >]|<\/w:p>|<w:numPr>|<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<\/w:tc>/g)) { const s = m[0]; if (m[1] !== undefined) o += un(m[1]); else if (s === '<w:numPr>') o += '• '; else if (s === '<w:tab/>') o += ' '; else if (s.startsWith('<w:br')) o += '\n'; else if (s === '</w:p>') o += '\n'; } return o; };
    const hf = []; for (const nm of Object.keys(files)) if (/^word\/header\d*\.xml$/.test(nm)) { const t = toT(await get(nm)).trim(); if (t) hf.push(t); }
    const listStyle = [...(await get('word/styles.xml')).matchAll(/<w:style [^>]*w:styleId="([^"]+)"[^>]*>(?:(?!<\/w:style>)[^])*<w:numPr>/g)].map(m => m[1]);
    const xml = main.replace(/<w:pStyle w:val="([^"]+)"\/>/g, (m, id) => (listStyle.includes(id) ? m + '<w:numPr>' : m)).replace(/<w:numPr><w:numPr>/g, '<w:numPr>');
    return { text: clean(toT(xml)), header: hf.join('\n'), textBoxes: /<w:txbxContent>/.test(main), tables: (main.match(/<w:tbl>/g) || []).length };
  }
  const api = { parse, check, compare, layout, sections, ranges, singles, heading, contacts, toDoc, toText, docxText, clean, strip, stem, entries };
  g.cvcore = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
