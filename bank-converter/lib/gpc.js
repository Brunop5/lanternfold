// ABO/GPC statements (Czech and Slovak banks): records 074 (statement), 075 (entry), 076-079 (texts).
// Layout: Fio "Struktura GPC formátu" and PPF banka "Formáty datových výpisů", 128 characters + CR LF.
(function (BF) {
  'use strict';
  const { money, model, codes } = BF;
  const ddmmyy = (s) => /^\d{6}$/.test(s) && s !== '000000' ? model.yymmdd(s.slice(4) + s.slice(2, 4) + s.slice(0, 2)) : '';
  const strip = (s) => s.replace(/^0+/, '');
  const accountText = (s16) => { const p = strip(s16.slice(0, 6)), n = strip(s16.slice(6)); return n || p ? (p ? p + '-' : '') + (n || '0') : ''; };
  // Czech/Slovak account numbers carry a weighted mod-11 checksum in both parts.
  function mod11(d) { const w = [1, 2, 4, 8, 5, 10, 9, 7, 3, 6]; let s = 0; [...d].reverse().forEach((c, i) => { s += +c * w[i]; }); return s % 11 === 0; }
  const accountOk = (s16) => /^\d{16}$/.test(s16) && mod11(s16.slice(0, 6)) && mod11(s16.slice(6));
  // PPF banka writes a minus sign inside the number as well ("00000-15703990" plus the sign field).
  const int = (s, what) => { s = s.replace(/^(0*)-(?=\d)/, '$1'); if (!/^\d+$/.test(s)) throw new Error('GPC: ' + what + ' is not a number: "' + s + '"'); return money.fromCents(s); };
  function parse(text, opt) {
    opt = opt || {}; const list = []; let st = null, e = null, odd = 0;
    text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/).forEach((l, i) => {
      if (!l.trim()) return; const type = l.slice(0, 3);
      if (type === '074') {
        if (l.length < 108) throw new Error('GPC: line ' + (i + 1) + ' (record 074) is too short.');
        st = model.statement(); e = null; list.push(st);
        const raw = l.slice(3, 19); st.account.number = accountText(raw); st.account.rawOk = accountOk(raw);
        st.account.owner = l.slice(19, 39).trim(); st.seq = strip(l.slice(105, 108)) || '0'; st.account.bankCode = opt.bankCode || '';
        const od = ddmmyy(l.slice(39, 45)), cd = ddmmyy(l.slice(108, 114));
        const sg = (c) => c === '-' ? -1n : 1n;
        st.opening = { amount: int(l.slice(45, 59), 'opening balance') * sg(l[59]), date: od, currency: '', intermediate: false };
        st.closing = { amount: int(l.slice(60, 74), 'closing balance') * sg(l[74]), date: cd, currency: '', intermediate: false };
        st.declared = { debit: int(l.slice(75, 89), 'debit total') * sg(l[89]), credit: int(l.slice(90, 104), 'credit total') * sg(l[104]), count: null };
        st.from = od; st.to = cd;
        if (!st.account.rawOk) st.warnings.push('The account number ' + st.account.number + ' fails the Czech/Slovak checksum. Some banks (KB for example) write numbers in their own internal digit order; compare it with your real number.');
      } else if (type === '075') {
        if (!st) throw new Error('GPC: entry before the first statement header (line ' + (i + 1) + ').');
        if (l.length < 97) throw new Error('GPC: line ' + (i + 1) + ' (record 075) is too short.');
        e = model.entry(); const c = l[60], v = int(l.slice(48, 60), 'amount');
        if (!'1245'.includes(c)) throw new Error('GPC: unknown posting code "' + c + '" on line ' + (i + 1) + '.');
        e.amount = (c === '2' || c === '4') ? v : -v; e.reversal = c === '4' || c === '5';
        e.account = accountText(l.slice(19, 35)); e.bankRef = strip(l.slice(35, 48));
        e.vs = strip(l.slice(61, 71)); e.accountBank = l.slice(73, 77); if (e.accountBank === '0000' || !/^\d{4}$/.test(e.accountBank)) e.accountBank = ''; e.ks = strip(l.slice(77, 81)); e.ss = strip(l.slice(81, 91));
        const vd = ddmmyy(l.slice(91, 97)), dd = ddmmyy(l.slice(122, 128)); e.bookDate = dd || vd || st.closing.date; e.valueDate = vd || e.bookDate;
        e.party = l.slice(97, 117).trim(); const cc = l.slice(119, 122); if (codes.CCY[cc]) e.currency = codes.CCY[cc]; else e.rawCcy = cc;
        if (!e.account) { e.text = e.party; e.party = ''; e.accountBank = ''; }
        st.entries.push(e);
      } else if (/^07[6-9]$/.test(type)) { if (e) { const t = l.slice(3).replace(/\s+/g, ' ').trim(); if (type === '076') { /* own reference and date only */ } else e.remittance = (e.remittance + ' ' + t).trim(); } }
      else odd++;
    });
    if (!list.length) throw new Error('No GPC statement (record 074) found in this file.');
    for (const s of list) {
      const c = new Set(s.entries.map(x => x.currency).filter(Boolean));
      const ccy = opt.currency || (c.size === 1 ? [...c][0] : 'CZK'); s.account.currency = ccy; s.opening.currency = s.closing.currency = ccy; s.entries.forEach(x => { x.currency = ccy; });
      if (!opt.currency && !c.size) s.warnings.push('The file does not say which currency it uses; CZK was assumed. Change it in the options if needed.');
      if (odd) s.warnings.push(odd + ' line(s) of an unknown type were ignored.');
      if (s.account.rawOk && /^\d{4}$/.test(s.account.bankCode)) s.account.iban = iban(opt.country || 'CZ', s.account.bankCode, s.account.number);
    }
    return { format: 'GPC', version: '', statements: list };
  }
  function split16(s) { const m = /^(?:(\d{1,6})-)?(\d{1,10})$/.exec(s || ''); return m ? (m[1] || '').padStart(6, '0') + m[2].padStart(10, '0') : null; }
  function iban(country, bank, number) {
    const b = bank + split16(number); let r = 0;
    for (const c of b + [...country].map(x => parseInt(x, 36)).join('') + '00') r = (r * 10 + +c) % 97;
    return country + String(98 - r).padStart(2, '0') + b;
  }
  // -> { number16, bank } of a Czech/Slovak account given as IBAN or domestic number
  function domestic(acc, bank) {
    const i = /^(CZ|SK)\d\d(\d{4})(\d{16})$/.exec((acc || '').replace(/ /g, '')); if (i) return { n: i[3], bank: i[2] };
    const m = /^([\d-]+)(?:\/(\d{4}))?$/.exec(acc || ''); const n = m && split16(m[1]); return n ? { n, bank: m[2] || (/^\d{4}$/.test(bank || '') ? bank : '0000') } : null;
  }
  function write(statements) {
    const out = [], warnings = []; let foreign = 0, longSym = 0;
    const d6 = (d) => d ? d.slice(8, 10) + d.slice(5, 7) + d.slice(2, 4) : '000000';
    const cents = (v, n) => { const a = money.abs(v); if (a % 1000n) throw new Error('GPC cannot hold amounts with more than 2 decimals.'); const s = (a / 1000n).toString().padStart(n, '0'); if (s.length > n) throw new Error('Amount too large for GPC.'); return s; };
    const num = (s, n) => { const d = (s || '').replace(/\D/g, ''); if (d.length > n) { longSym++; return '0'.repeat(n); } return d.padStart(n, '0'); };
    const txt = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n).padEnd(n, ' ');
    for (const st of statements) {
      if (!st.opening || !st.closing) throw new Error('GPC needs an opening and a closing balance, and the source has none.');
      const own = domestic(st.account.iban || st.account.number, st.account.bankCode); if (!own) throw new Error('GPC only works for Czech and Slovak accounts; this account is ' + (st.account.iban || st.account.number || 'unknown') + '.');
      const code = Object.keys(codes.CCY).find(k => codes.CCY[k] === st.account.currency); if (!code) throw new Error('No GPC currency code for ' + st.account.currency + '.');
      const list = st.entries.filter(e => e.status === 'BOOK');
      // Turnovers follow the posting codes: a reversal of a debit (code 4) lowers the debit turnover.
      let md = 0n, dal = 0n; for (const e of list) { const v = e.amount; if (e.reversal ? v > 0n : v < 0n) md -= v; else dal += v; }
      const last = st.closing.date || st.to || (list.length ? list[list.length - 1].bookDate : '');
      out.push('074' + own.n + txt(st.account.owner, 20) + d6(st.opening.date || st.from || last) + cents(st.opening.amount, 14) + (st.opening.amount < 0n ? '-' : '+') + cents(st.closing.amount, 14) + (st.closing.amount < 0n ? '-' : '+') + cents(md, 14) + (md < 0n ? '-' : '0') + cents(dal, 14) + (dal < 0n ? '-' : '0') + num(st.seq.slice(-3), 3) + d6(last) + ' '.repeat(14));
      for (const e of list) {
        const o = domestic(e.account, e.accountBank); if (!o && e.account) foreign++;
        const kind = e.reversal ? (e.amount > 0n ? '4' : '5') : (e.amount < 0n ? '1' : '2');
        out.push('075' + own.n + (o ? o.n : '0'.repeat(16)) + num((e.bankRef || '').replace(/\D/g, '').slice(-13), 13) + cents(e.amount, 12) + kind + num(e.vs, 10) + '00' + (o ? o.bank : '0000') + num(e.ks, 4) + num(e.ss, 10) + d6(e.valueDate || e.bookDate) + txt(e.party || e.text, 20) + '0' + '0' + code + d6(e.bookDate || e.valueDate));
        const t = [!o && e.account, e.remittance || (e.party ? e.text : '')].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        if (t) { out.push('078' + txt(t.slice(0, 35), 35) + txt(t.slice(35, 70), 35)); if (t.length > 70) out.push('079' + txt(t.slice(70, 105), 35) + txt(t.slice(105, 140), 35)); }
      }
    }
    if (foreign) warnings.push(foreign + ' counterparty account(s) are not Czech/Slovak; GPC has no field for them, so they were put into the text record.');
    if (longSym) warnings.push(longSym + ' symbol(s) are too long for GPC and were left out.');
    return { text: out.join('\r\n') + '\r\n', warnings };
  }
  BF.gpc = { parse, write, iban, domestic, accountOk };
})(globalThis.BF = globalThis.BF || {});
