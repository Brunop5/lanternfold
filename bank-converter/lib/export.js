// CSV, XLSX, QuickBooks Online CSV and Pohoda XML, plus format detection for input files.
(function (BF) {
  'use strict';
  const { money, model, xml, enc } = BF;
  const COLS = [['Booking date', 'bookDate'], ['Value date', 'valueDate'], ['Amount', 'amount'], ['Currency', 'currency'], ['Counterparty', 'party'], ['Counterparty account', 'account'], ['Bank', 'bank'], ['Text', 'remittance'], ['Booking text', 'text'], ['End-to-end ID', 'endToEndId'], ['Structured reference', 'structuredRef'], ['VS', 'vs'], ['SS', 'ss'], ['KS', 'ks'], ['Mandate', 'mandateId'], ['Creditor ID', 'creditorId'], ['Bank reference', 'bankRef'], ['Customer reference', 'customerRef'], ['Code', 'code'], ['Original amount', 'original'], ['Reversal', 'reversal'], ['Own account', 'own'], ['Statement', 'seq']];
  const booked = (st) => st.entries.filter(e => e.status === 'BOOK');
  function value(st, e, k) {
    switch (k) {
      case 'amount': return { n: money.format(e.amount, e.currency) };
      case 'bookDate': case 'valueDate': return e[k] ? { d: e[k] } : '';
      case 'bank': return e.bic || e.accountBank;
      case 'code': return e.btc && e.btc.domain ? [e.btc.domain, e.btc.family, e.btc.sub].join('-') + (e.gvc ? ' / ' + e.gvc : '') : e.gvc || e.bankCode || e.swift;
      case 'original': return e.original ? money.format(e.original.value, e.original.currency) + ' ' + e.original.currency : '';
      case 'reversal': return e.reversal ? 'yes' : '';
      case 'own': return st.account.iban || [st.account.number, st.account.bankCode].filter(Boolean).join('/');
      case 'seq': return st.seq;
      default: return e[k] || '';
    }
  }
  // A text cell that begins like a formula must not run in a spreadsheet program.
  const safe = (t) => /^[=@\t\r]|^[+\-](?![\d\s.,/]*$)/.test(t) ? "'" + t : t;
  function csvCell(v, sep) { const s = String(v).replace(/[\r\n]+/g, ' '); return s.includes(sep) || s.includes('"') || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function csv(statements, opt) {
    const sep = opt.sep || ',', dec = opt.decimal || '.';
    const rows = [COLS.map(c => c[0])];
    for (const st of statements) for (const e of booked(st)) rows.push(COLS.map(c => { const v = value(st, e, c[1]); return v.n !== undefined ? v.n.replace('.', dec) : v.d !== undefined ? v.d : safe(String(v)); }));
    return '\ufeff' + rows.map(r => r.map(v => csvCell(v, sep)).join(sep)).join('\r\n') + '\r\n';
  }
  const STATUS = { ok: 'OK: opening balance + entries = closing balance', mismatch: 'DOES NOT BALANCE', unchecked: 'NOT CHECKED (no balances in the file)' };
  function xlsx(statements, checks) {
    const over = [['Account', 'Owner', 'Statement', 'From', 'To', 'Currency', 'Opening balance', 'Credits', 'Debits', 'Closing balance', 'Entries', 'Check', 'Details'].map(b => ({ b }))];
    statements.forEach((st, i) => { const c = checks[i], a = st.account, m = (v) => v == null ? '' : { n: money.format(v, a.currency) }; over.push([value(st, {}, 'own'), a.owner, st.seq, st.from ? { d: st.from } : '', st.to ? { d: st.to } : '', a.currency, m(st.opening && st.opening.amount), m(c.credit), m(c.debit), m(st.closing && st.closing.amount), { n: String(c.count) }, STATUS[c.status], [...c.problems, ...c.notes, ...st.warnings].join('; ')]); });
    const rows = [COLS.map(c => ({ b: c[0] }))];
    for (const st of statements) for (const e of booked(st)) rows.push(COLS.map(c => value(st, e, c[1])));
    return BF.xlsx([{ name: 'Entries', rows, widths: [12, 12, 13, 9, 28, 28, 14, 50, 26, 22, 20, 12, 12, 8, 16, 20, 20, 18, 20, 16, 9, 28, 10] }, { name: 'Check', rows: over, widths: [30, 26, 10, 12, 12, 9, 16, 14, 14, 16, 9, 46, 60] }]);
  }
  // Intuit help "Format CSV files in Excel to get bank transactions into QuickBooks": Date, Description, Amount; dd/mm/yyyy recommended.
  function quickbooks(statements, opt) {
    const d = (s) => opt.us ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4);
    const rows = [['Date', 'Description', 'Amount']];
    for (const st of statements) for (const e of booked(st)) { if (!e.amount) continue; rows.push([d(e.bookDate || e.valueDate), safe([e.party, e.remittance || e.text].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || e.endToEndId || 'Bank transaction'), money.format(e.amount, e.currency)]); }
    return rows.map(r => r.map(v => csvCell(v, ',')).join(',')).join('\r\n') + '\r\n';
  }
  // Pohoda (Stormware) XML import, agenda Banka; schema version_2/bank.xsd.
  function pohoda(statements, opt) {
    if (!/^\d{8}$/.test(opt.ico || '')) throw new Error('Pohoda needs the 8-digit IČO of the accounting unit.');
    if (!opt.accountIds) throw new Error('Pohoda needs the abbreviation (zkratka) of your bank account as set in Pohoda.');
    const T = (n, v) => v ? '<' + n + '>' + xml.esc(v) + '</' + n + '>' : '', cut = (s, n) => [...String(s || '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');
    let k = 0, body = '', foreign = 0; const warnings = [];
    for (const st of statements) for (const e of booked(st)) {
      if (e.currency !== opt.homeCurrency) { foreign++; continue; }
      k++; let num = '', bank = ''; const dom = BF.gpc.domestic(e.account, e.accountBank);
      if (dom) { num = dom.n.slice(6).replace(/^0+/, ''); const p = dom.n.slice(0, 6).replace(/^0+/, ''); if (p) num = p + '-' + num; bank = dom.bank === '0000' ? '' : dom.bank; }
      const pay = num ? '<bnk:paymentAccount>' + T('typ:accountNo', num) + T('typ:bankCode', bank) + '</bnk:paymentAccount>' : '';
      const stn = cut(st.seq, 10), item = String(k);
      body += '<dat:dataPackItem version="2.0" id="B' + String(k).padStart(5, '0') + '"><bnk:bank version="2.0"><bnk:bankHeader><bnk:bankType>' + (e.amount < 0n ? 'expense' : 'receipt') + '</bnk:bankType><bnk:account>' + T('typ:ids', opt.accountIds) + '</bnk:account><bnk:statementNumber>' + T('bnk:statementNumber', stn) + T('bnk:numberMovement', cut(item, 6)) + '</bnk:statementNumber>'
        + T('bnk:symVar', cut(e.vs, 20)) + T('bnk:dateStatement', st.to || e.bookDate) + T('bnk:datePayment', e.bookDate || e.valueDate) + T('bnk:text', cut([e.party, e.remittance].filter(Boolean).join(' ') || e.text || 'Bankovní pohyb', 96)) + (e.party ? '<bnk:partnerIdentity><typ:address>' + T('typ:company', cut(e.party, 96)) + '</typ:address></bnk:partnerIdentity>' : '') + pay + T('bnk:symConst', cut(e.ks, 4)) + T('bnk:symSpec', cut(e.ss, 16)) + T('bnk:note', [e.remittance, e.account && !num ? e.account : ''].filter(Boolean).join(' '))
        + '</bnk:bankHeader><bnk:bankSummary><bnk:homeCurrency><typ:priceNone>' + money.format(money.abs(e.amount), e.currency) + '</typ:priceNone></bnk:homeCurrency></bnk:bankSummary></bnk:bank></dat:dataPackItem>';
    }
    if (foreign) warnings.push(foreign + ' entries are not in ' + opt.homeCurrency + ' and were left out: Pohoda needs an exchange rate for them.');
    if (!k) throw new Error('No entries in ' + opt.homeCurrency + ' to export.');
    const text = '<?xml version="1.0" encoding="Windows-1250"?>\r\n<dat:dataPack version="2.0" id="bank-import" ico="' + opt.ico + '" application="BankFormatConverter" note="Import banka" xmlns:dat="http://www.stormware.cz/schema/version_2/data.xsd" xmlns:typ="http://www.stormware.cz/schema/version_2/type.xsd" xmlns:bnk="http://www.stormware.cz/schema/version_2/bank.xsd">' + body + '</dat:dataPack>\r\n';
    return { text, warnings };
  }
  function read(bytes, opt) {
    opt = opt || {}; const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0x50 && b[1] === 0x4b) throw new Error('This is a ZIP file. Unpack it first and open the files inside.');
    if (b[0] === 0x25 && b[1] === 0x50) throw new Error('This is a PDF. This tool reads camt.053, MT940 and GPC files, not PDF.');
    const start = String.fromCharCode.apply(null, b.subarray(0, 400)).replace(/[\u0000\ufeff]|ï»¿|ÿþ|þÿ/g, '').trimStart();
    let r, d;
    if (start.startsWith('<')) { d = BF.enc.decodeXml(b); r = BF.camt.parse(d.text); }
    else {
      d = enc.decode(b, opt.encoding);
      if (/^\s*074[\d ]{16}/.test(d.text)) r = BF.gpc.parse(d.text, opt);
      else if (/^:?(\{1:|:20:|:25:)|(^|\n):(20|25|60F|61):/m.test(d.text)) r = BF.mt940.parse(d.text);
      else throw new Error('Unknown format. Supported: camt.053/.052/.054 XML, MT940, and ABO/GPC statements (lines beginning with 074).');
    }
    r.encoding = d.encoding; return r;
  }
  BF.out = { csv, xlsx, quickbooks, pohoda, STATUS, COLS, value }; BF.read = read;
})(globalThis.BF = globalThis.BF || {});
