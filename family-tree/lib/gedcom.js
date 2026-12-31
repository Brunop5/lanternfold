// GEDCOM reader: 5.5, 5.5.1, 5.5.5 and 7.0, tolerant of the mistakes real programs make.
(function (FT) {
  'use strict';
  const CP850 = "\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u00ec\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u00ff\u00d6\u00dc\u00f8\u00a3\u00d8\u00d7\u0192\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u00aa\u00ba\u00bf\u00ae\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u00c1\u00c2\u00c0\u00a9\u2563\u2551\u2557\u255d\u00a2\u00a5\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u00e3\u00c3\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u00a4\u00f0\u00d0\u00ca\u00cb\u00c8\u0131\u00cd\u00ce\u00cf\u2518\u250c\u2588\u2584\u00a6\u00cc\u2580\u00d3\u00df\u00d4\u00d2\u00f5\u00d5\u00b5\u00fe\u00de\u00da\u00db\u00d9\u00fd\u00dd\u00af\u00b4\u00ad\u00b1\u2017\u00be\u00b6\u00a7\u00f7\u00b8\u00b0\u00a8\u00b7\u00b9\u00b3\u00b2\u25a0\u00a0";
  // ---------- encodings ----------
  const SPACING = { 0xA1: 'Ł', 0xA2: 'Ø', 0xA3: 'Đ', 0xA4: 'Þ', 0xA5: 'Æ', 0xA6: 'Œ', 0xA7: 'ʹ', 0xA8: '·', 0xA9: '♭', 0xAA: '®', 0xAB: '±', 0xAC: 'Ơ', 0xAD: 'Ư', 0xAE: 'ʼ', 0xB0: 'ʻ', 0xB1: 'ł', 0xB2: 'ø', 0xB3: 'đ', 0xB4: 'þ', 0xB5: 'æ', 0xB6: 'œ', 0xB7: 'ʺ', 0xB8: 'ı', 0xB9: '£', 0xBA: 'ð', 0xBC: 'ơ', 0xBD: 'ư', 0xBE: '□', 0xBF: '■', 0xC0: '°', 0xC1: 'ℓ', 0xC2: '℗', 0xC3: '©', 0xC4: '♯', 0xC5: '¿', 0xC6: '¡', 0xC7: 'ß', 0xC8: '€', 0xCD: 'e', 0xCE: 'o', 0xCF: 'ß' };
  const COMBINING = { 0xE0: 0x309, 0xE1: 0x300, 0xE2: 0x301, 0xE3: 0x302, 0xE4: 0x303, 0xE5: 0x304, 0xE6: 0x306, 0xE7: 0x307, 0xE8: 0x308, 0xE9: 0x30C, 0xEA: 0x30A, 0xEB: 0x361, 0xEC: 0, 0xED: 0x315, 0xEE: 0x30B, 0xEF: 0x310, 0xF0: 0x327, 0xF1: 0x328, 0xF2: 0x323, 0xF3: 0x324, 0xF4: 0x325, 0xF5: 0x333, 0xF6: 0x332, 0xF7: 0x326, 0xF8: 0x31C, 0xF9: 0x32E, 0xFA: 0x360, 0xFB: 0, 0xFE: 0x313 };
  // ANSEL puts accents before the letter, Unicode after it.
  function ansel(b) {
    const out = []; let marks = '', part = '';
    for (let i = 0; i < b.length; i++) {
      const c = b[i];
      if (c in COMBINING) { if (COMBINING[c]) marks += String.fromCharCode(COMBINING[c]); continue; }
      part += c < 128 ? String.fromCharCode(c) : SPACING[c] || '\ufffd';
      if (marks) { if (c === 10 || c === 13) part = part.slice(0, -1) + marks + String.fromCharCode(c); else part += marks; marks = ''; }
      if (part.length > 8000) { out.push(part); part = ''; }
    }
    out.push(part + marks); return out.join('').normalize('NFC');
  }
  function table(b, t) { const out = []; let s = ''; for (const c of b) { s += c < 128 ? String.fromCharCode(c) : t[c - 128]; if (s.length > 8000) { out.push(s); s = ''; } } out.push(s); return out.join(''); }
  function decode(bytes, forced) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), td = (e) => new TextDecoder(e).decode(b);
    const by = (e) => ({ text: e === 'ansel' ? ansel(b) : e === 'cp850' ? table(b, CP850) : td(e), encoding: e });
    if (forced && forced !== 'auto') return by(forced);
    if (b[0] === 0xff && b[1] === 0xfe) return by('utf-16le'); if (b[0] === 0xfe && b[1] === 0xff) return by('utf-16be');
    if (b[0] === 0x30 && b[1] === 0) return by('utf-16le'); if (b[0] === 0 && b[1] === 0x30) return by('utf-16be');
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return by('utf-8');
    const high = b.some(c => c > 127); if (!high) return by('utf-8');
    // Many programs write UTF-8 but declare something else; real multi-byte UTF-8 hardly ever happens by chance.
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'utf-8' }; } catch (e) { /* other */ }
    const head = String.fromCharCode.apply(null, b.subarray(0, 4000)), m = /^\s*1\s+CHAR\s+(.+?)\s*$/mi.exec(head), name = (m ? m[1] : '').toUpperCase();
    if (/ANSEL/.test(name)) return by('ansel'); if (/1250|EASTERN|LATIN-?2|8859-2/.test(name)) return by('windows-1250'); if (/1251|CYRILLIC/.test(name)) return by('windows-1251');
    if (/IBM\s?PC|IBMPC|OEM|DOS|CP850|CP437|IBM$/.test(name)) return by('cp850'); if (/MAC/.test(name)) return by('macintosh');
    if (/ANSI|1252|LATIN-?1|8859-1|WINDOWS/.test(name)) return by('windows-1252');
    if (/UTF|UNICODE/.test(name)) return by('windows-1252'); // declared UTF-8, but broken
    return by(looksAnsel(b) ? 'ansel' : 'windows-1252'); // nothing declared
  }
  // In ANSEL an accent is followed by a letter it can sit on; compare the two readings by unlikely capital/small mixes.
  function looksAnsel(b) { let vowel = 0, n = 0; for (let i = 0; i < b.length - 1; i++) if (b[i] >= 0xe0) { n++; if (/[aeiouyAEIOUYcnszrtdlCNSZRTDLgG]/.test(String.fromCharCode(b[i + 1]))) vowel++; } return n && vowel / n > 0.95 && n > 3; }

  // ---------- lines -> records ----------
  function records(text) {
    const roots = [], stack = []; let last = null, broken = 0, version = '';
    for (const raw of text.replace(/^\ufeff/, '').split(/\r\n|\n\r|\n|\r/)) {
      const m = /^\s*(\d{1,2})\s+(?:@([^@\s][^@]*)@\s+)?([A-Za-z0-9_]+)(?: (.*))?$/.exec(raw);
      if (!m || +m[1] > stack.length) { if (!raw.trim()) continue; if (last) { last.value += (m ? ' ' : '\n') + (m && m[4] !== undefined ? m[4] : raw.trim()); broken++; continue; } throw new Error('This is not a GEDCOM file (it does not begin with "0 HEAD").'); }
      const level = +m[1], tag = m[3].toUpperCase(), value = m[4] || '';
      if (!last && tag !== 'HEAD') throw new Error('This is not a GEDCOM file (it does not begin with "0 HEAD").');
      if ((tag === 'CONC' || tag === 'CONT') && level > 0) { const p = stack[level - 1]; if (p) { p.value += (tag === 'CONT' ? '\n' : '') + value; stack.length = level; stack[level] = { tag, value: '', kids: [] }; stack.length = level + 1; last = p; continue; } }
      const n = { tag, id: m[2] || '', value, kids: [] }; if (level === 0) roots.push(n); else stack[level - 1].kids.push(n);
      stack.length = level; stack[level] = n; last = n;
    }
    if (!roots.length) throw new Error('This is not a GEDCOM file (it is empty).');
    const head = roots[0], g = kid(head, 'GEDC'); version = g ? val(g, 'VERS') : ''; const src = kid(head, 'SOUR');
    return { roots, broken, version, program: src ? val(src, 'NAME') || src.value : '' };
  }
  const kid = (n, ...tags) => n.kids.find(k => tags.includes(k.tag)), kidsOf = (n, t) => n.kids.filter(k => k.tag === t), val = (n, t) => { const k = kid(n, t); return k ? k.value.trim() : ''; };

  // ---------- dates ----------
  const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 }, NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const HEB = ['TSH', 'CSH', 'KSL', 'TVT', 'SHV', 'ADR', 'ADS', 'NSN', 'IYR', 'SVN', 'TMZ', 'AAV', 'ELL'], FR = ['VEND', 'BRUM', 'FRIM', 'NIVO', 'PLUV', 'VENT', 'GERM', 'FLOR', 'PRAI', 'MESS', 'THER', 'FRUC', 'COMP'];
  function oneDate(s) { // -> { text, year } year = Gregorian year or null
    let cal = 'GREGORIAN'; s = s.trim().replace(/^@#D([^@]*)@\s*/i, (m, c) => { cal = c.trim().toUpperCase().replace('FRENCH R', 'FRENCH_R'); return ''; }).replace(/^(GREGORIAN|JULIAN|FRENCH_R|HEBREW)\s+/i, (m, c) => { cal = c.toUpperCase(); return ''; });
    const bc = /\s*(B\.?\s?C\.?|BCE|B\.C\.E\.)$/i.test(s); if (bc) s = s.replace(/\s*(B\.?\s?C\.?|BCE|B\.C\.E\.)$/i, '');
    if (cal === 'HEBREW' || cal === 'FRENCH_R') { const y = /(\d{1,4})$/.exec(s); return { text: s + (cal === 'HEBREW' ? ' (Hebrew)' : ' (French Rep.)'), year: y ? (cal === 'HEBREW' ? +y[1] - 3760 : +y[1] + 1791) : null }; }
    let m = /^(?:(\d{1,2})\s+)?(?:([A-Z]{3})[A-Z]*\.?\s+)?(\d{1,4})(?:\/(\d{2,4}))?$/i.exec(s);
    if (m && (!m[2] || MON[m[2].toUpperCase()])) { const mo = m[2] ? NAMES[MON[m[2].toUpperCase()]] + ' ' : ''; const y = +m[3]; return { text: (m[1] && mo ? +m[1] + ' ' : '') + mo + y + (m[4] ? '/' + m[4] : '') + (bc ? ' BC' : ''), year: bc ? -y : y, y: y + (m[4] ? '/' + m[4] : '') + (bc ? ' BC' : '') }; }
    // not allowed by the standard, but common
    if ((m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s)) || (m = /^()()(\d{4})-\d\d-\d\d$/.exec(s))) return { text: s, year: +m[3] };
    m = /(?:^|\D)(1\d{3}|20\d\d)(?:\D|$)/.exec(s); return { text: s, year: m ? +m[1] : null, loose: true };
  }
  function date(v, phrase) {
    v = (v || '').replace(/\s+/g, ' ').trim(); if (!v) return phrase ? { text: phrase, short: '', year: null } : null; let m; const yr = (d) => d.y || (d.year !== null ? String(Math.abs(d.year)) + (d.year < 0 ? ' BC' : '') : d.loose ? '' : d.text);
    if ((m = /^\((.*)\)$/.exec(v))) { const d = oneDate(m[1]); return { text: m[1], short: d.year ? String(d.year) : '', year: d.year }; }
    v = v.replace(/^INT\s+/i, '').replace(/\s*\(.*\)$/, '');
    if ((m = /^(?:BET|FROM)\.?\s+(.+?)\s+(?:AND|TO)\s+(.+)$/i.exec(v))) { const a = oneDate(m[1]), b = oneDate(m[2]); return { text: a.text + ' – ' + b.text, short: yr(a) === yr(b) ? yr(a) : yr(a) + '–' + yr(b), year: a.year !== null ? a.year : b.year, max: b.year }; }
    const pre = [[/^(?:ABT|ABOUT|CAL|EST|CIRCA|CA|C)\.?\s+/i, 'c. '], [/^(?:BEF|BEFORE|TO)\.?\s+/i, 'bef. '], [/^(?:AFT|AFTER|FROM)\.?\s+/i, 'aft. ']]; for (const [re, p] of pre) if (re.test(v)) { const d = oneDate(v.replace(re, '')); return { text: p + d.text, short: yr(d) ? p + yr(d) : '', year: d.year, open: p === 'aft. ' }; }
    const d = oneDate(v); return { text: d.text, short: yr(d), year: d.year };
  }

  // ---------- people and families ----------
  function event(n) { if (!n) return null; const d = kid(n, 'DATE'), p = kid(n, 'PLAC'); return { date: d ? date(d.value, val(d, 'PHRASE')) : null, place: p ? p.value.replace(/\s*,\s*/g, ', ').replace(/^(, )+|(, )+$/g, '').replace(/(, ){2,}/g, ', ').trim() : '' }; }
  const useful = (e) => e && (e.date || e.place);
  function name(n) {
    const un = (s) => s.replace(/@@/g, '@').replace(/\s+/g, ' ').trim(); const x = kid(n, 'NAME'); if (!x) return { full: '', given: '', surname: '' };
    const v = un(x.value), m = /^([^/]*)\/([^/]*)\/?(.*)$/.exec(v); let given = m ? un(m[1]) : v, surname = m ? un(m[2]) : '', suffix = m ? un(m[3]) : '';
    if (!given) given = un(val(x, 'GIVN')); if (!surname && !v) { surname = un([val(x, 'SPFX'), val(x, 'SURN')].filter(Boolean).join(' ')); }
    return { full: [given, surname, suffix].filter(Boolean).join(' '), given, surname };
  }
  function build(rec) {
    const people = new Map(), families = new Map(), warnings = []; let anon = 0, dup = 0;
    for (const r of rec.roots) {
      if (r.tag === 'INDI') {
        const id = r.id || '?' + ++anon; if (people.has(id)) { dup++; continue; } const nm = name(r), first = (...t) => { for (const x of t) for (const k of kidsOf(r, x)) { const e = event(k); if (useful(e)) return { ...e, kind: x }; } return null; };
        const years = r.kids.flatMap(k => { const e = kid(k, 'DATE'); const d = e && !['CHAN', 'CREA'].includes(k.tag) && date(e.value); return d && d.year ? [d.max || d.year] : []; });
        people.set(id, { id, ...nm, sex: (val(r, 'SEX')[0] || 'U').toUpperCase(), birth: first('BIRT', 'CHR', 'BAPM'), death: first('DEAT', 'BURI', 'CREM'), dead: r.kids.some(k => ['DEAT', 'BURI', 'CREM', 'PROB'].includes(k.tag) && k.value.trim().toUpperCase() !== 'N'), private: /CONFIDENTIAL|PRIVACY/i.test(val(r, 'RESN')), years,
          famc: kidsOf(r, 'FAMC').map(k => ({ id: ref(k.value), pedi: val(k, 'PEDI').toLowerCase() })).filter(k => k.id), fams: kidsOf(r, 'FAMS').map(k => ref(k.value)).filter(Boolean) });
      } else if (r.tag === 'FAM') {
        const id = r.id || '?F' + ++anon; if (families.has(id)) { dup++; continue; }
        families.set(id, { id, parents: r.kids.filter(k => k.tag === 'HUSB' || k.tag === 'WIFE').map(k => ref(k.value)).filter(Boolean), children: kidsOf(r, 'CHIL').map(k => ref(k.value)).filter(Boolean), marriage: event(kid(r, 'MARR')), married: !!kid(r, 'MARR'), divorced: !!kid(r, 'DIV') });
      }
    }
    if (!people.size) throw new Error('The file contains no people (INDI records).');
    // links are stored twice in GEDCOM and often disagree: use the union, drop dangling ones
    let dangling = 0, repaired = 0;
    for (const f of families.values()) { const ok = (l) => [...new Set(l)].filter(i => people.has(i) || (dangling++, false)); f.parents = ok(f.parents); f.children = ok(f.children); }
    for (const p of people.values()) { p.famc = p.famc.filter(c => { const f = families.get(c.id); if (!f) { dangling++; return false; } if (!f.children.includes(p.id)) { f.children.push(p.id); repaired++; } return true; }); p.fams = [...new Set(p.fams)].filter(i => { const f = families.get(i); if (!f) { dangling++; return false; } if (!f.parents.includes(p.id)) { f.parents.push(p.id); repaired++; } return true; }); }
    for (const f of families.values()) { for (const i of f.parents) { const p = people.get(i); if (!p.fams.includes(f.id)) { p.fams.push(f.id); repaired++; } } for (const i of f.children) { const p = people.get(i); if (!p.famc.some(c => c.id === f.id)) { p.famc.push({ id: f.id, pedi: '' }); repaired++; } if (f.parents.includes(i)) { f.children = f.children.filter(x => x !== i); p.famc = p.famc.filter(c => c.id !== f.id); warnings.push((p.full || i) + ' is recorded as their own parent; that link was ignored.'); } } }
    if (dup) warnings.push(dup + ' record(s) with an identifier that was already used were skipped.'); if (dangling) warnings.push(dangling + ' link(s) lead to people or families that are not in the file.'); if (repaired) warnings.push(repaired + ' one-sided family link(s) were completed.'); if (rec.broken) warnings.push(rec.broken + ' damaged line(s) were joined to the line before.');
    const data = { people, families, version: rec.version, program: rec.program, warnings }; const loops = findLoops(data); if (loops.length) warnings.push(loops.length + ' loop(s) in which someone is their own ancestor: ' + loops.slice(0, 3).map(i => people.get(i).full || i).join(', ') + '. The charts stop there.');
    return data;
  }
  const ref = (v) => { const m = /@([^@]+)@/.exec(v || ''); return m && m[1] !== 'VOID' ? m[1] : ''; };
  // birth family first; adoptive/foster families only if nothing else is known
  function parentsOf(data, p) { const c = p.famc.find(x => !x.pedi || x.pedi === 'birth') || p.famc[0]; return c ? { family: data.families.get(c.id), pedi: c.pedi } : null; }
  function findLoops(data) { // depth-first with an explicit stack
    const state = new Map(), found = []; for (const start of data.people.keys()) { if (state.has(start)) continue; const st = [[start, 0, null]]; while (st.length) { const top = st[st.length - 1]; if (top[1] === 0) { state.set(top[0], 1); top[2] = data.people.get(top[0]).famc.flatMap(c => data.families.get(c.id).parents); } if (top[1] >= top[2].length) { state.set(top[0], 2); st.pop(); continue; } const n = top[2][top[1]++], s = state.get(n); if (s === 1) found.push(n); else if (!s) st.push([n, 0, null]); } } return [...new Set(found)];
  }

  // ---------- who may still be alive ----------
  // latest[p] = latest year in which p can have been born, from every known date in the family.
  function living(data, now, span) {
    span = span || 110; const latest = new Map(), queue = []; const set = (id, y) => { if (y < (latest.has(id) ? latest.get(id) : Infinity)) { latest.set(id, y); queue.push(id); } };
    for (const p of data.people.values()) { const b = p.birth && p.birth.date; if (b && b.year && !b.open) set(p.id, b.max || b.year); for (const y of p.years) if (!(b && b.open && b.year === y)) set(p.id, y); }
    for (const f of data.families.values()) { const m = f.marriage && f.marriage.date; if (m && m.year && !m.open) f.parents.forEach(i => set(i, (m.max || m.year) - 12)); }
    let guard = 0; const limit = data.people.size * 200; while (queue.length && guard++ < limit) { const id = queue.pop(), y = latest.get(id), p = data.people.get(id); if (y < -5000) continue; for (const c of p.famc) if (!c.pedi || c.pedi === 'birth') data.families.get(c.id).parents.forEach(i => set(i, y - 12)); for (const f of p.fams) data.families.get(f).children.forEach(i => { const c = data.people.get(i).famc.find(x => x.id === f); if (!c.pedi || c.pedi === 'birth') set(i, y + (p.sex === 'F' ? 60 : 95)); }); }
    const out = new Set(); for (const p of data.people.values()) if (p.private || (!p.dead && !(latest.has(p.id) && latest.get(p.id) <= now - span))) out.add(p.id); return out;
  }
  function parse(bytes, encoding) { const d = decode(bytes, encoding); if (/^PK\x03\x04/.test(d.text.slice(0, 4))) throw new Error('This is a GEDZIP or ZIP file. Unpack it and open the .ged file inside.'); const r = build(records(d.text)); r.encoding = d.encoding; return r; }
  FT.gedcom = { parse, decode, date, living, parentsOf, ansel };
})(globalThis.FT = globalThis.FT || {});
