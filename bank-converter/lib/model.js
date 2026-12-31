// The one statement model every format is read into and written from.
(function (BF) {
  'use strict';
  const M = () => BF.money;
  function statement() { return { id: '', seq: '', page: '', created: '', from: '', to: '', account: { iban: '', number: '', bankCode: '', bic: '', currency: '', owner: '', bankName: '' }, opening: null, closing: null, available: null, declared: null, entries: [], notes: '', warnings: [] }; }
  function entry() { return { amount: 0n, currency: '', bookDate: '', valueDate: '', reversal: false, status: 'BOOK', swift: '', gvc: '', prima: '', textKey: '', btc: null, bankCode: '', bankRef: '', customerRef: '', endToEndId: '', mandateId: '', creditorId: '', party: '', ultimate: '', account: '', accountBank: '', bic: '', remittance: '', structuredRef: '', vs: '', ss: '', ks: '', text: '', original: null, charges: null, returnReason: '', txs: [] }; }

  // Opening balance + booked entries = closing balance?  The one check that catches missing or misread entries.
  function check(st) {
    const ccy = st.account.currency;
    const booked = st.entries.filter(e => e.status === 'BOOK');
    const sum = booked.reduce((a, e) => a + e.amount, 0n);
    const credit = booked.reduce((a, e) => a + (e.amount > 0n ? e.amount : 0n), 0n);
    const debit = sum - credit;
    const r = { sum, credit, debit, count: booked.length, problems: [], notes: [] };
    const other = booked.filter(e => e.currency && ccy && e.currency !== ccy).length;
    if (other) r.problems.push(other + ' entries are in a different currency than the account (' + ccy + ')');
    if (!st.opening || !st.closing) { r.status = 'unchecked'; r.problems.push('the file has no ' + (!st.opening ? 'opening' : 'closing') + ' balance'); return r; }
    if (st.opening.currency !== st.closing.currency) r.problems.push('opening balance is in ' + st.opening.currency + ', closing balance in ' + st.closing.currency);
    r.expected = st.opening.amount + sum; r.difference = st.closing.amount - r.expected;
    if (r.difference !== 0n) r.problems.push('opening balance plus entries is ' + M().format(r.expected, ccy) + ', but the closing balance is ' + M().format(st.closing.amount, ccy) + ' (difference ' + M().format(r.difference, ccy) + ')');
    // Declared totals do not decide the result, but a difference is worth telling.
    if (st.declared) {
      const d = st.declared, abs = M().abs;
      // Two conventions exist: a reversed debit counts as a credit, or it lowers the debits. Accept both.
      const net = booked.reduce((a, e) => { if (e.reversal ? e.amount < 0n : e.amount > 0n) a[0] += e.amount; else a[1] += e.amount; return a; }, [0n, 0n]);
      const same = (x, y) => abs(x) === abs(y);
      if ((d.credit == null || same(d.credit, net[0])) && (d.debit == null || same(d.debit, net[1]))) { /* fine */ } else {
      if (d.credit != null && abs(d.credit) !== credit) r.notes.push('credits add up to ' + M().format(credit, ccy) + ', the file declares ' + M().format(d.credit, ccy));
      if (d.debit != null && abs(d.debit) !== abs(debit)) r.notes.push('debits add up to ' + M().format(abs(debit), ccy) + ', the file declares ' + M().format(abs(d.debit), ccy));
      }
      if (d.count != null && d.count !== booked.length) r.notes.push(booked.length + ' entries found, the file declares ' + d.count);
    }
    r.status = r.problems.length ? 'mismatch' : 'ok';
    return r;
  }

  // Pages of one statement (MT940 :60M:/:62M:, camt StmtPgntn) are joined when the balances connect.
  function joinPages(list) {
    const out = [];
    for (const s of list) {
      const p = out[out.length - 1];
      const same = p && (p.account.iban || p.account.number) === (s.account.iban || s.account.number) && p.seq === s.seq && p.closing && s.opening && p.closing.intermediate && s.opening.intermediate && p.closing.amount === s.opening.amount && p.account.currency === s.account.currency;
      if (same) { p.entries.push(...s.entries); p.closing = s.closing; p.available = s.available || p.available; p.warnings.push(...s.warnings); p.to = s.to || p.to; p.pages = (p.pages || 1) + 1; } else out.push(s);
    }
    return out;
  }

  // Batch bookings: one entry per single transaction, but only when their amounts add up to the booked amount.
  function split(st) {
    const res = { ...st, entries: [], warnings: st.warnings.slice() }; let kept = 0;
    for (const e of st.entries) {
      if (e.txs.length < 2) { res.entries.push(e); continue; }
      const total = e.txs.reduce((a, t) => a + (t.amount == null ? 0n : t.amount), 0n);
      if (e.txs.some(t => t.amount == null) || total !== e.amount) { kept++; res.entries.push(e); continue; }
      for (const t of e.txs) res.entries.push({ ...e, ...t, txs: [] });
    }
    if (kept) res.warnings.push(kept + ' batch booking(s) were kept as one line, because the single amounts are missing or do not add up to the booked amount.');
    return res;
  }

  function symbols(e) {
    const src = [e.endToEndId, e.structuredRef, e.remittance].filter(Boolean);
    for (const s of src) for (const [k, key] of [['VS', 'vs'], ['SS', 'ss'], ['KS', 'ks']]) {
      if (e[key]) continue;
      const m = new RegExp('(?:^|[/ ,;?])' + k + '[:. ]{0,2}(\\d{1,10})(?!\\d)').exec(s);
      if (m) e[key] = m[1].replace(/^0+(?=\d)/, '');
    }
    for (const key of ['vs', 'ss', 'ks']) if (/^0*$/.test(e[key])) e[key] = '';
    return e;
  }
  function ibanOk(s) {
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
    let r = 0; for (const c of s.slice(4) + s.slice(0, 4)) { const v = parseInt(c, 36); r = (v > 9 ? r * 100 + v : r * 10 + v) % 97; }
    return r === 1;
  }
  // 'YYMMDD' with SWIFT's century rule: 80-99 = 19xx, otherwise 20xx. Returns '' for 000000 and impossible dates.
  function yymmdd(s) { const y = +s.slice(0, 2); return iso((y > 79 ? 1900 : 2000) + y, +s.slice(2, 4), +s.slice(4, 6)); }
  function iso(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && d >= 1 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''; }
  BF.model = { statement, entry, check, joinPages, split, symbols, ibanOk, yymmdd, iso };
})(globalThis.BF = globalThis.BF || {});
