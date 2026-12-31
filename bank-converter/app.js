(function () {
  'use strict';
  const FREE_LIMIT = 50;

  const $ = (id) => document.getElementById(id), { money, model } = BF;
  let files = [], statements = [];
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const show = (v, c) => money.format(v, c).replace(/\B(?=(\d{3})+(?=\.|$))/g, '\u202f') + ' ' + c;

  const FORMATS = [
    { id: 'csv', name: 'CSV', ext: 'csv', text: 'All fields, one line per entry. UTF-8.', opts: [['sep', 'Separator', [[',', 'Comma, 1234.50'], [';', 'Semicolon, 1234,50 (German, Czech, Slovak Excel)']]]], make: (s, o) => ({ data: BF.out.csv(s, { sep: o.sep, decimal: o.sep === ';' ? ',' : '.' }) }) },
    { id: 'xlsx', name: 'Excel (XLSX)', ext: 'xlsx', text: 'Entries as real numbers and dates, plus a sheet with the balance check.', make: (s) => ({ data: BF.out.xlsx(s, s.map(model.check)) }) },
    { id: 'mt940', name: 'MT940', ext: 'sta', pro: true, text: 'With the German field structure (EREF+, SVWZ+, ?20 to ?63) for software that cannot read camt.053.', opts: [['account', 'Own account in field :25:', [['blz', 'Bank code/account (German IBANs)'], ['iban', 'IBAN']]], ['umlauts', 'Umlauts', [['', 'ae, oe, ue (SWIFT rules)'], ['1', 'Keep ä, ö, ü (Windows-1252)']]]], make: (s, o) => { const r = BF.mt940.write(s, { account: o.account, umlauts: !!o.umlauts }); return { data: BF.enc.encode(r.text, 'cp1252').bytes, warnings: r.warnings }; } },
    { id: 'camt', name: 'camt.053', ext: 'xml', pro: true, text: 'ISO 20022 XML.', opts: [['version', 'Version', [['08', 'camt.053.001.08 (current)'], ['02', 'camt.053.001.02 (older software)']]]], make: (s, o) => { const r = BF.camt.write(s, { version: o.version }); return { data: r.text, warnings: r.warnings }; } },
    { id: 'gpc', name: 'ABO/GPC', ext: 'gpc', pro: true, text: 'For Czech and Slovak accounting programs. Only for Czech and Slovak accounts. Windows-1250.', make: (s) => { const r = BF.gpc.write(s); return { data: BF.enc.encode(r.text, 'cp1250').bytes, warnings: r.warnings }; } },
    { id: 'pohoda', name: 'Pohoda XML', ext: 'xml', pro: true, text: 'Import into the Banka agenda of Stormware Pohoda.', opts: [['ico', 'IČO of the accounting unit', null], ['accountIds', 'Bank account abbreviation in Pohoda', null]], make: (s, o) => { const home = s[0].account.currency; const r = BF.out.pohoda(s, { ico: (o.ico || '').trim(), accountIds: (o.accountIds || '').trim(), homeCurrency: home }); return { data: BF.enc.encode(r.text, 'cp1250').bytes, warnings: r.warnings }; } },
    { id: 'qbo', name: 'QuickBooks Online CSV', ext: 'csv', pro: true, text: 'Three columns: Date, Description, Amount.', opts: [['us', 'Date', [['', 'dd/mm/yyyy'], ['1', 'mm/dd/yyyy (US company)']]]], make: (s, o) => ({ data: BF.out.quickbooks(s, { us: !!o.us }) }) }
  ];

  function fail(message) { $('error').textContent = message; $('error').hidden = !message; }
  function readAll() {
    fail(''); $('notes').textContent = '';
    const opt = { encoding: $('encoding').value, currency: $('currency').value, bankCode: $('bankCode').value.trim(), country: $('country').value };
    statements = []; const errors = [];
    for (const f of files) { try { const r = BF.read(f.bytes, opt); r.statements.forEach(s => { s.file = f.name; s.format = r.format + (r.version ? '.001.' + r.version : ''); s.encoding = r.encoding; statements.push(s); }); } catch (e) { errors.push(f.name + ': ' + e.message); } }
    if (errors.length) fail(errors.join('\n'));
    $('result').hidden = !statements.length; if (statements.length) render();
  }
  function render() {
    const box = $('summary'); box.textContent = ''; let allOk = true;
    const TITLE = { ok: 'Balances add up', mismatch: 'Balances do not add up', unchecked: 'Not checked' };
    for (const s of statements) {
      const c = model.check(s), ccy = s.account.currency || ''; if (c.status !== 'ok') allOk = false;
      const card = el('div', 'card ' + c.status), h = el('h3', '', s.account.iban || [s.account.number, s.account.bankCode].filter(Boolean).join('/') || 'Unknown account'); card.append(h);
      card.append(el('span', 'badge', TITLE[c.status]));
      const sum = el('div', 'sum'); const item = (l, v) => { const d = el('div'); d.append(el('span', '', l), document.createTextNode(v)); sum.append(d); };
      item('Format', s.format + ', ' + s.encoding); if (s.account.owner) item('Owner', s.account.owner); if (s.seq) item('Statement', s.seq);
      if (s.from || s.to) item('Period', [s.from, s.to].filter(Boolean).join(' to '));
      if (s.opening) item('Opening balance', show(s.opening.amount, ccy)); item('Money in', show(c.credit, ccy)); item('Money out', show(c.debit, ccy)); if (s.closing) item('Closing balance', show(s.closing.amount, ccy)); item('Entries', String(c.count)); card.append(sum);
      const list = [...c.problems, ...c.notes, ...s.warnings]; if (list.length) { const u = el('ul'); list.forEach(t => u.append(el('li', '', t[0].toUpperCase() + t.slice(1)))); card.append(u); }
      box.append(card);
    }
    $('confirmBox').hidden = allOk; $('confirm').checked = false;
    const entries = statements.flatMap(s => s.entries.filter(e => e.status === 'BOOK').map(e => [s, e])); $('count').textContent = '(' + entries.length + (entries.length > 300 ? ', first 300 shown' : '') + ')';
    const t = $('entries'); t.textContent = ''; const hr = el('tr'); ['Date', 'Amount', 'Counterparty', 'Account', 'Text'].forEach(x => hr.append(el('th', '', x))); t.append(hr);
    for (const [, e] of entries.slice(0, 300)) { const r = el('tr'); r.append(el('td', 'd', e.bookDate || e.valueDate), el('td', 'n' + (e.amount < 0n ? ' neg' : ''), show(e.amount, e.currency)), el('td', '', e.party), el('td', 'a', e.account), el('td', 't', [e.remittance || e.text, e.vs && 'VS ' + e.vs, e.reversal && '(reversal)'].filter(Boolean).join(' '))); t.append(r); }
    buttons();
  }
  function buttons() {
    const box = $('formats'); box.textContent = '';
    for (const f of FORMATS) {
      const c = el('div', 'fmt'); const b = el('b', '', f.name + ' '); if (f.pro) b.append(el('span', 'pro', isPro() ? 'Pro' : 'up to ' + FREE_LIMIT + ' entries')); c.append(b, el('p', '', f.text)); const get = {};
      for (const [k, label, choices] of f.opts || []) { const l = el('label', '', label); let i; if (choices) { i = el('select'); choices.forEach(([v, n]) => { const o = el('option', '', n); o.value = v; i.append(o); }); } else i = el('input'); i.dataset.opt = f.id + '-' + k; l.append(i); c.append(l); get[k] = i; }
      const go = el('button', '', 'Save ' + f.name); go.type = 'button'; go.dataset.save = f.id; go.onclick = () => save(f, Object.fromEntries(Object.entries(get).map(([k, i]) => [k, i.value]))); c.append(go); box.append(c);
    }
  }
  function note(cls, list) { const n = $('notes'); n.textContent = ''; if (!list.length) return; const d = el('div', 'msg ' + cls); list.forEach(t => d.append(el('div', '', t))); n.append(d); }
  function save(f, o) {
    const checks = statements.map(model.check), clean = checks.every(c => c.status === 'ok');
    if (!clean && !$('confirm').checked) { note('bad', ['The balance check did not pass. Tick the box above if you still want this file.']); $('confirm').focus(); return; }
    let list = $('split').checked ? statements.map(model.split) : statements;
    const n = list.reduce((a, s) => a + s.entries.length, 0);
    if (f.pro && !isPro() && n > FREE_LIMIT) { note('', ['This statement has ' + n + ' entries. ' + 'On this page ' + f.name + ' works up to ' + FREE_LIMIT + ' entries. CSV and Excel have no limit.']); return; }
    try {
      const r = f.make(list, o), a = document.createElement('a'), name = (clean ? '' : 'UNCHECKED_') + files[0].name.replace(/\.[^.]*$/, '').replace(/[^\w.\-]+/g, '_') + '.' + f.ext;
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/octet-stream' })); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      note(r.warnings && r.warnings.length ? '' : 'good', ['Saved as ' + name + '.', ...(r.warnings || []), ...new Set($('split').checked ? list.flatMap(s => s.warnings.filter(w => /batch/.test(w))) : [])]);
    } catch (e) { note('bad', [e.message]); }
  }
  async function take(list) {
    let l = [...list]; if (!l.length) return; let msg = '';
    if (l.length > 1 && !isPro()) { msg = 'Only the first of ' + l.length + ' files was opened. This page opens one file at a time.'; l = l.slice(0, 1); }
    files = await Promise.all(l.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))); readAll(); if (msg) note('', [msg]);
  }
  $('file').addEventListener('change', e => { take(e.target.files).then(() => { e.target.value = ''; }); });
  const drop = $('drop');
  for (const t of ['dragover', 'dragenter']) document.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); });
  for (const t of ['dragleave', 'drop']) document.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); });
  document.addEventListener('drop', e => take(e.dataTransfer.files));
  for (const id of ['encoding', 'currency', 'bankCode', 'country']) $(id).addEventListener('change', readAll);
  document.querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', () => { const d = DEMO[b.dataset.demo]; files = [{ name: d.name, bytes: Uint8Array.from(atob(d.base64), c => c.charCodeAt(0)) }]; readAll(); }));
})();
