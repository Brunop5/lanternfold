// MT940 reader (German structured :86:, Czech/Slovak bank variants, Dutch /CODE/ style, free text) and writer
// (structure of field :86: per DFÜ-Abkommen Anlage 3, chapter 5.1).
(function (BF) {
  'use strict';
  const { money, model, codes, enc } = BF;
  const TAG = /^:(\d{2}[A-Z]?|NS):/;
  function fields(text) {
    const msgs = []; let cur = [], bic = '';
    const flush = () => { if (cur.length) msgs.push({ fields: cur, bic }); cur = []; };
    for (let line of text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/)) {
      // SWIFT envelope: {1:F01BANKBICAXXX...}{2:I940...}{4:   ...   -}
      const env = /\{1:[A-Z]\d\d([A-Z0-9]{8})[A-Z0-9]?([A-Z0-9]{3})?/.exec(line);
      if (env) { flush(); bic = env[1] + (env[2] && env[2] !== 'XXX' ? env[2] : ''); }
      line = line.replace(/^-\}\$?/, '').replace(/^\$?(\{\d:[^{}]*\})*(\{4:)?(?=$|:|\{)/, '');
      if (/^\{[1-5]:/.test(line) || line === '-}' || line === '-') { flush(); continue; }
      if (/^:20:/.test(line)) flush();
      const m = TAG.exec(line);
      if (m) cur.push({ tag: m[1], lines: [line.slice(m[0].length)] });
      else if (cur.length && line !== '') cur[cur.length - 1].lines.push(line);
    }
    flush();
    return msgs.filter(m => m.fields.some(f => f.tag === '61' || /^6[02]/.test(f.tag) || f.tag === '25'));
  }
  function balance(s, tag, ccy) {
    let m = /^\s*([CD])(\d{6})([A-Z]{3})\s*(-?[\d., ]+)$/.exec(s.trim()); // a few banks write D and a minus sign
    if (!m && ccy) { m = /^\s*([CD])(\d{6})()(\d+,\d*)$/.exec(s.trim()); if (m) m[3] = ccy; } // currency missing: use the one of the opening balance
    if (!m) throw new Error('Field :' + tag + ': is not a balance: "' + s.trim().slice(0, 40) + '"');
    const v = money.abs(money.parse(m[4].replace(/ /g, '')));
    return { amount: m[1] === 'D' ? -v : v, date: model.yymmdd(m[2]), currency: m[3], intermediate: /M$/.test(tag) };
  }
  // :61: YYMMDD [MMDD] [R|E]C|D [currency letter or code] amount type reference [//bank reference] [line 2]
  const LINE = /^\s*(\d{6})(\d{4}|\s{4})?\s*(E|R)?([CD])([A-Z]{3}|[A-Z])?\s*(-?\d*[.,]?\d*)\s*(?:([NSF])([A-Z0-9]{3}))?(.*)$/;
  function line61(lines, ccy, warn) {
    if (lines.length > 1 && /^\s*\d{6}(\d{4})?\s*[ER]?[CD][A-Z]{0,3}\s*$/.test(lines[0])) lines = [lines[0] + lines[1], ...lines.slice(2)]; // amount wrapped to the next line
    const m = LINE.exec(lines[0]);
    if (!m || !/\d/.test(m[6])) throw new Error('Field :61: cannot be read: "' + lines[0].slice(0, 60) + '"');
    const e = model.entry(); e.currency = ccy;
    e.valueDate = model.yymmdd(m[1]);
    if (!e.valueDate) { const y = +m[1].slice(0, 2), mm = +m[1].slice(2, 4), full = (y > 79 ? 1900 : 2000) + y; if (mm < 1 || mm > 12 || +m[1].slice(4) < 28 || +m[1].slice(4) > 31) throw new Error('Impossible date in :61: "' + m[1] + '"'); e.valueDate = new Date(Date.UTC(full, mm, 0)).toISOString().slice(0, 10); warn('Value date ' + m[1] + ' does not exist (30-day interest calendar); the last day of the month was used.'); }
    if (m[2] && m[2].trim()) {
      const vy = +e.valueDate.slice(0, 4), vm = +e.valueDate.slice(5, 7), bm = +m[2].slice(0, 2);
      let y = vy; if (vm - bm > 6) y++; else if (bm - vm > 6) y--; // booking around New Year
      e.bookDate = model.iso(y, bm, +m[2].slice(2)); if (!e.bookDate) { e.bookDate = e.valueDate; warn('Booking date ' + m[2] + ' does not exist; the value date was used.'); }
    } else e.bookDate = e.valueDate;
    const v = money.abs(money.parse(m[6]));
    e.reversal = m[3] === 'R'; e.status = m[3] === 'E' ? 'PDNG' : 'BOOK';
    e.amount = ((m[4] === 'C') !== e.reversal) ? v : -v; // RC = reversal of a credit = money out
    e.swift = m[8] || '';
    const ref = m[9] || '', cut = ref.indexOf('//');
    e.customerRef = (cut < 0 ? ref : ref.slice(0, cut)).trim(); e.bankRef = cut < 0 ? '' : ref.slice(cut + 2).trim();
    if (/^NONREF$/i.test(e.customerRef)) e.customerRef = '';
    const extra = lines.slice(1).join(' ').trim();
    if (extra) {
      const oc = /\/OCMT\/([A-Z]{3})([\d,.]+)/.exec(extra), ch = /\/CHGS\/([A-Z]{3})([\d,.]+)/.exec(extra);
      if (oc) e.original = { value: money.parse(oc[2]), currency: oc[1] };
      if (ch) e.charges = { value: money.parse(ch[2]), currency: ch[1] };
      if (!oc && !ch) e.text = extra;
    }
    return e;
  }
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const nothing = (s) => /^[.\-0\s]*$/.test(s || '');
  const sym = (s) => { const d = (s || '').replace(/\D/g, '').replace(/^0+/, ''); return d; };
  // Which bank's reading of the ?xx subfields applies
  function dialect(st, bic) {
    const id = [bic, st.account.bic, st.account.iban, st.account.bankCode].join(' ');
    if (/PMBPCZ|CZ\d\d6000/.test(id)) return 'ppf';
    if (/FIOB|FIOZ|(CZ|SK)\d\d(2010|8330)/.test(id)) return 'fio';
    if (/RZBCCZ|CZ\d\d5500/.test(id) || st.account.bankCode === '5500') return 'rbcz';
    if (/GIBASK|GIBACZ|(CZ|SK)\d\d0[89]00/.test(id)) return 'erste';
    return 'dk';
  }
  const SEPA = { EREF: 'endToEndId', KREF: 'customerRef', MREF: 'mandateId', CRED: 'creditorId', DEBT: 'creditorId', SVWZ: 'remittance', ABWA: 'ultimate', ABWE: 'ultimate', COAM: '', OAMT: '', RREF: '', IBAN: 'account', BIC: 'bic', ANAM: 'party', PURP: '' };
  function sepaTags(s, e) {
    const re = /(?:^|\s|(?<=[^A-Z]))(EREF|KREF|MREF|CRED|DEBT|SVWZ|ABWA|ABWE|COAM|OAMT|RREF|PURP|IBAN|BIC|ANAM)\+/g; const hits = []; let m;
    while ((m = re.exec(s))) hits.push({ k: m[1], from: m.index, to: re.lastIndex });
    if (!hits.length) return false;
    const before = clean(s.slice(0, hits[0].from)); let rem = before;
    hits.forEach((h, i) => {
      const v = clean(s.slice(h.to, i + 1 < hits.length ? hits[i + 1].from : s.length)), key = SEPA[h.k];
      if (!key || !v) return;
      if (key === 'remittance') rem = clean(rem + ' ' + v); else if (key === 'endToEndId' && /^NOTPROVIDED$/i.test(v)) return; else e[key] = v;
    });
    e.remittance = rem; return true;
  }
  function info86(lines, e, dia) {
    let raw = lines.join('');
    const m = /^(\d{3})([^A-Za-z0-9\s:/.,+\-])(?=\d\d)/.exec(raw);
    if (!m) {
      const joined = lines.join('\n').replace(/\n(?=\/)/g, '').replace(/\n/g, lines.every((l, i) => i === lines.length - 1 || l.length >= 64) ? '' : ' ');
      if (/^\/[A-Z]{3,4}\//.test(joined)) return dutch(joined, e);
      if (!sepaTags(joined, e)) e.remittance = clean([e.remittance, joined].filter(Boolean).join(' '));
      return;
    }
    e.gvc = m[1];
    const sf = {}; const sep = m[2] === '?' ? '\\?' : m[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = raw.slice(3).split(new RegExp(sep + '(?=\\d\\d)')); parts.forEach(p => { if (/^\d\d/.test(p)) sf[p.slice(0, 2)] = (sf[p.slice(0, 2)] || '') + p.slice(2); });
    // Fields 20..29 and 60..63 are cut at 27 characters: a full field continues without a space.
    const join = (keys) => { let s = '', last = ''; for (const k of keys) if (sf[k] !== undefined) { if (dia !== 'dk' && nothing(sf[k])) continue; const glue = last && (last.length < 27 || /^(EREF|KREF|MREF|CRED|DEBT|SVWZ|ABWA|ABWE)\+/.test(sf[k])) ? ' ' : ''; s += glue + sf[k]; last = sf[k]; } return s; };
    const range = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(String(i).padStart(2, '0')); return r; };
    const symbolsFrom = () => { for (const k of range(20, 23)) { const x = /^(VS|SS|KS)[: ]*([\d.]*)$/.exec((sf[k] || '').trim()); if (x) { e[x[1].toLowerCase()] = sym(x[2]); sf[k] = ''; } } };
    e.text = clean(sf['00'] || e.text);
    if (dia === 'ppf') {
      e.gvc = ''; e.bankCode = m[1];
      const bk = clean((sf['01'] || '') + (sf['02'] || '')), ac = clean((sf['03'] || '') + (sf['04'] || ''));
      if (/^\d{4}$/.test(bk)) e.accountBank = bk; else e.bic = bk;
      e.account = ac.replace(/^0+(?=\d)/, ''); e.party = clean((sf['05'] || '') + (sf['06'] || '')); symbolsFrom();
      e.remittance = clean([join(range(7, 12)), join(range(21, 29))].filter(Boolean).join(' '));
    } else if (dia === 'fio') {
      e.gvc = ''; e.bankCode = e.text;
      const ac = (sf['20'] || '').trim(); if (/^[\d-]+\/\d{4}$/.test(ac)) { e.account = ac; sf['20'] = ''; } else if (model.ibanOk(ac.replace(/ /g, ''))) { e.account = ac.replace(/ /g, ''); sf['20'] = ''; }
      if (m[1] === '020') { e.bic = (sf['21'] || '').trim(); sf['21'] = ''; }
      symbolsFrom(); e.remittance = clean(join(range(20, 29))); e.party = clean((sf['32'] || '') + (sf['33'] || ''));
    } else if (dia === 'rbcz' || dia === 'erste') {
      e.gvc = ''; e.bankCode = clean(sf['00'] || sf['20'] || ''); e.text = clean([sf['20'] && !/^(KS|VS|SS)/.test(sf['20']) ? sf['20'] : '', sf['00']].filter(Boolean).join(' - ')); if (dia === 'rbcz') sf['20'] = '';
      symbolsFrom(); delete sf['24' + '']; if (dia === 'rbcz') { delete sf['25']; }
      const long = (sf['38'] || '').replace(/^\//, '').replace(/ /g, ''), ac = (sf['31'] || '').replace(/^\//, '').trim(), bk = (sf['30'] || '').trim();
      e.account = !nothing(long) ? long : nothing(ac) ? '' : ac.replace(/^0+-?(?=\d)/, '');
      if (e.account) { if (/^\d{4}$/.test(bk)) e.accountBank = bk; else if (!nothing(bk)) e.bic = bk; }
      e.party = nothing(sf['32']) ? '' : clean(sf['32'] + (nothing(sf['33']) ? '' : sf['33']));
      e.remittance = clean(join([...range(20, 29), ...range(60, 63)]));
    } else {
      e.prima = clean(sf['10']); e.textKey = clean(sf['34']); e.bic = clean(sf['30']); e.account = clean(sf['31']).replace(/^\//, '').replace(/ /g, ''); e.party = clean((sf['32'] || '') + ((sf['32'] || '').length < 27 && sf['33'] ? ' ' : '') + (sf['33'] || ''));
      if (/^\d{8}$/.test(e.bic)) { e.accountBank = e.bic; e.bic = ''; }
      symbolsFrom(); const s = join([...range(20, 29), ...range(60, 63)]);
      if (!sepaTags(s, e)) e.remittance = clean(s);
      e.btc = codes.btcFor(e.gvc, e.amount >= 0n);
    }
  }
  // /TRTP/.../IBAN/.../NAME/.../REMI/.../EREF/...  (Dutch banks and others)
  function dutch(s, e) {
    const re = /\/(TRTP|IBAN|BIC|NAME|REMI|EREF|MARF|CSID|ORDP|BENM|ISDT|CNTP|USTD|ADDR|ID|KREF|IREF|RTRN|PREF|PURP|ULTD|ULTC|OCMT|TRCD|INIT|ULTB|SVCL|ACCW|NRTX|CDTRREFTP|CDTRREF|STRD)\//g; const hits = []; let m;
    while ((m = re.exec(s))) { hits.push({ k: m[1], from: m.index, to: re.lastIndex }); re.lastIndex--; }
    const map = { TRTP: 'text', IBAN: 'account', BIC: 'bic', NAME: 'party', EREF: 'endToEndId', MARF: 'mandateId', CSID: 'creditorId', KREF: 'customerRef' }; let rem = '';
    hits.forEach((h, i) => { let v = clean(s.slice(h.to, i + 1 < hits.length ? hits[i + 1].from : s.length)); if (h.k !== 'CNTP') v = v.replace(/\/$/, ''); if (h.k === 'CNTP') { const p = v.split('/'); e.account = p[0] || e.account; e.bic = p[1] || e.bic; e.party = p[2] || e.party; return; } if (h.k === 'REMI' || h.k === 'USTD' || h.k === 'CDTRREF') { v = v.replace(/^(USTD|STRD)\/+/, ''); rem = clean(rem + ' ' + v); return; } const key = map[h.k]; if (key && v && !/^NOTPROVIDED$/i.test(v)) e[key] = v; });
    e.remittance = rem || (hits.length ? '' : clean(s));
  }
  function account(s, st) {
    let v = s.trim().replace(/\s+/g, ' ');
    let m = /^([A-Z]{2}\d{2}[A-Z0-9]{11,30}?)([A-Z]{3})?$/.exec(v.replace(/ /g, ''));
    if (m && model.ibanOk(m[1] + (m[2] || ''))) { st.account.iban = m[1] + (m[2] || ''); return; }
    if (m && m[2] && model.ibanOk(m[1])) { st.account.iban = m[1]; return; }
    m = /^([A-Z0-9]{4,11})\/(.+)$/.exec(v);
    if (m) { if (/^\d+$/.test(m[1])) st.account.bankCode = m[1]; else st.account.bic = m[1]; v = m[2]; }
    v = v.trim(); if (model.ibanOk(v.replace(/ /g, ''))) { st.account.iban = v.replace(/ /g, ''); return; }
    m = /^(\d[\d.\-]*)\s?([A-Z]{3})$/.exec(v); st.account.number = m ? m[1] : v;
  }
  function parse(text) {
    const list = [];
    for (const msg of fields(text)) {
      const st = model.statement(); st.account.bic = msg.bic || '';
      const warn = (w) => { if (!st.warnings.includes(w)) st.warnings.push(w); };
      const f = (t) => msg.fields.find(x => x.tag === t);
      if (f('20')) st.id = f('20').lines[0].trim();
      const acc = f('25') || f('25P'); if (acc) account(acc.lines[0], st);
      const no = f('28C') || f('28'); if (no) { const p = no.lines[0].trim().split('/'); st.seq = p[0]; st.page = p[1] || ''; }
      const op = f('60F') || f('60M'), cl = [...msg.fields].reverse().find(x => x.tag === '62F' || x.tag === '62M'), av = f('64');
      if (op) st.opening = balance(op.lines[0], op.tag); if (cl) st.closing = balance(cl.lines[0], cl.tag, st.opening && st.opening.currency); if (av) { try { st.available = balance(av.lines[0], '64'); } catch (e) { warn(e.message); } }
      st.account.currency = (st.opening || st.closing || {}).currency || '';
      if (!st.account.currency && f('34F')) st.account.currency = f('34F').lines[0].trim().slice(0, 3);
      if (op) st.from = st.opening.date; if (cl) st.to = st.closing.date;
      const dia = dialect(st, msg.bic); st.dialect = dia;
      let cur = null, closed = false;
      for (const x of msg.fields) {
        if (/^62/.test(x.tag)) { closed = true; cur = null; }
        if (x.tag === '61') { if (closed) warn('Entries after the closing balance were found and included.'); cur = line61(x.lines, st.account.currency, warn); st.entries.push(cur); cur.has86 = false; }
        else if (x.tag === '86') { if (cur && !cur.has86) { info86(x.lines, cur, dia); cur.has86 = true; } else if (cur) cur.remittance = clean(cur.remittance + ' ' + x.lines.join(' ')); else st.notes = clean([st.notes, ...x.lines].join(' ')); }
      }
      st.entries.forEach(e => { delete e.has86; model.symbols(e); });
      const pend = st.entries.filter(e => e.status !== 'BOOK').length; if (pend) warn(pend + ' expected (not yet booked) entries are left out of the balance check and of the exports.');
      if (!op && !cl) warn('No balances: this looks like MT942 (intraday), not a full statement.');
      list.push(st);
    }
    if (!list.length) throw new Error('No MT940 statement found in this file.');
    return { format: 'MT940', version: '', statements: model.joinPages(list) };
  }

  // ---- writer ----
  const y6 = (d) => d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10);
  function write(statements, opt) {
    const keep = !!opt.umlauts, tr = (s) => enc.swift(clean(s), keep), out = []; let truncated = 0, noCode = 0; const warnings = [];
    statements.forEach((st, si) => {
      const ccy = st.account.currency;
      if (!/^[A-Z]{3}$/.test(ccy)) throw new Error('The account currency is unknown. Set it in the options.');
      if (!st.opening || !st.closing) throw new Error('MT940 needs an opening and a closing balance, and the source has none.');
      const amt = (v) => { let t = money.format(money.abs(v), ccy, ','); if (!t.includes(',')) t += ','; if (t.length > 15) throw new Error('Amount too long for MT940: ' + t); return t; };
      const last = st.closing.date || st.to || (st.entries.length ? st.entries[st.entries.length - 1].bookDate : '');
      const bal = (b) => (b.amount < 0n ? 'D' : 'C') + (b.date || last ? y6(b.date || last) : '000000') + ccy + amt(b.amount);
      let acc = st.account.iban || [st.account.bankCode || st.account.bic, st.account.number].filter(Boolean).join('/');
      const de = /^DE\d\d(\d{8})(\d{10})$/.exec(st.account.iban); if (de && opt.account !== 'iban') acc = de[1] + '/' + de[2];
      if (!acc) throw new Error('The account number is unknown.');
      const ref = tr(st.id).replace(/^\/+|\/+$/g, '').replace(/\/\/+/g, '/').slice(0, 16).replace(/\/+$/, '') || 'STARTUMS';
      const seq = (st.seq.replace(/\D/g, '').slice(-5) || '0').replace(/^0+(?=\d)/, '');
      out.push('', ':20:' + ref, ':25:' + tr(acc).slice(0, 35), ':28C:' + seq + '/1', ':60F:' + bal(st.opening));
      for (const e of st.entries.filter(x => x.status === 'BOOK')) {
        if (e.currency && e.currency !== ccy) throw new Error('An entry is in ' + e.currency + ' but the account is in ' + ccy + '. MT940 cannot express that.');
        const credit = e.amount >= 0n, val = e.valueDate || e.bookDate, book = e.bookDate || val;
        if (!val) throw new Error('An entry has no date.');
        const btc = e.btc && e.btc.domain ? e.btc : null, coll = e.batchCount > 1 && e.txs.length !== 0;
        let gvc = e.gvc || codes.gvcFor(btc, credit, coll) || ''; if (!gvc) { gvc = '835'; noCode++; }
        const clean16 = (s) => tr(s).replace(/\/\/+/g, '/').replace(/^\/+|\/+$/g, '');
        const kref = clean16(e.customerRef), bref = clean16(e.bankRef).slice(0, 16).replace(/\/+$/, '');
        const mark = e.reversal ? (credit ? 'RD' : 'RC') : (credit ? 'C' : 'D');
        out.push(':61:' + y6(val) + book.slice(5, 7) + book.slice(8, 10) + mark + amt(e.amount) + 'N' + (e.swift || codes.swiftFor(btc)) + (kref && kref.length <= 16 ? kref : 'NONREF') + (bref ? '//' + bref : ''));
        const extra = (e.original ? '/OCMT/' + e.original.currency + fmt(e.original) + '/' : '') + (e.charges && e.charges.value ? '/CHGS/' + e.charges.currency + fmt(e.charges) + '/' : ''); if (extra && extra.length <= 34) out.push(extra);
        // :86: purpose: each identifier starts a new subfield, continues without repeating it
        const purpose = []; const add = (tag, v) => { v = tr(v); if (!v) return; let s = tag + v; while (s) { purpose.push(s.slice(0, 27)); s = s.slice(27); } };
        const sy = [e.vs && 'VS' + e.vs, e.ss && 'SS' + e.ss, e.ks && 'KS' + e.ks].filter(Boolean).join(' ');
        const text = clean([e.structuredRef && !(e.remittance || '').includes(e.structuredRef) ? e.structuredRef : '', e.remittance, !e.endToEndId && !/\bVS/.test(e.remittance) ? sy : '', e.returnReason].filter(Boolean).join(' '));
        add('EREF+', e.endToEndId); if (kref.length > 16) add('KREF+', e.customerRef); add('MREF+', e.mandateId); add('CRED+', e.creditorId); add('SVWZ+', text); add(credit !== e.reversal ? 'ABWA+' : 'ABWE+', e.ultimate);
        const slots = ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '60', '61', '62', '63'];
        let s = gvc; const sub = (k, v) => { if (v) s += '?' + k + v; };
        sub('00', tr(e.text).slice(0, 27)); sub('10', tr(e.prima).slice(0, 10));
        if (purpose.length > slots.length) truncated++;
        purpose.slice(0, 10).forEach((p, i) => sub(slots[i], p));
        sub('30', tr(e.bic || e.accountBank).slice(0, 12)); sub('31', tr(e.account).slice(0, 34)); const nm = tr(e.party); sub('32', nm.slice(0, 27)); sub('33', nm.slice(27, 54)); if (/^\d{3}$/.test(e.textKey)) sub('34', e.textKey);
        purpose.slice(10, 14).forEach((p, i) => sub(slots[10 + i], p));
        const rows = []; for (let i = 0; i < s.length;) { let piece = s.slice(i, i + 65); // a line must not start with ":" or "-"
          while (piece.length > 1 && /^[:\-]/.test(s.slice(i + piece.length, i + piece.length + 1))) piece = piece.slice(0, -1);
          rows.push(piece); i += piece.length; }
        out.push(':86:' + rows[0], ...rows.slice(1));
      }
      out.push(':62F:' + bal(st.closing)); if (st.available) out.push(':64:' + bal(st.available)); out.push('-');
    });
    if (truncated) warnings.push(truncated + ' payment text(s) are longer than the 14 × 27 characters MT940 allows and were cut.');
    if (noCode) warnings.push(noCode + ' entries have no transaction code that maps to a German GVC; 835 ("other") was written.');
    return { text: out.join('\r\n') + '\r\n', warnings };
  }
  const fmt = (o) => { let t = money.format(money.abs(o.value), o.currency, ','); return t.includes(',') ? t : t + ','; };
  BF.mt940 = { parse, write };
})(globalThis.BF = globalThis.BF || {});
