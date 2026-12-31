// camt.053 (also .052 and .054) reader for versions 001 to 013, and writer for camt.053.001.02 and .08.
(function (BF) {
  'use strict';
  const { money, model, xml, codes } = BF;
  const amount = (n) => { const v = money.parse(n.text.trim()); return { value: v, currency: n.attrs.Ccy || '' }; };
  const signed = (v, ind) => ind === 'DBIT' ? -v : v;
  const date = (n) => { if (!n) return ''; const t = n.val('Dt') || n.val('DtTm') || (n.children.length ? '' : n.text.trim()); return /^\d{4}-\d\d-\d\d/.test(t) ? t.slice(0, 10) : ''; };
  const agent = (n) => { const f = n && n.get('FinInstnId'); if (!f) return { bic: '', code: '', name: '' }; return { bic: f.val('BICFI') || f.val('BIC'), code: f.val('ClrSysMmbId/MmbId') || f.val('Othr/Id'), name: f.val('Nm') }; };
  function code(n) { // BkTxCd
    const r = {}; if (!n) return r;
    const d = n.get('Domn'); if (d) r.btc = { domain: d.val('Cd'), family: d.val('Fmly/Cd'), sub: d.val('Fmly/SubFmlyCd') };
    const p = n.get('Prtry');
    if (p) {
      const cd = p.val('Cd'), m = /^([NSF])([A-Z0-9]{3})\+(\d{3})(?:\+([^+]*))?(?:\+(\d{3}))?$/.exec(cd); // German banks: NTRF+166+9315+991
      if (m) { r.swift = m[2]; r.gvc = m[3]; const pr = (m[4] || '').split('/'); r.prima = pr[0]; r.textKey = m[5] || pr[1] || ''; }
      r.bankCode = cd;
    }
    return r;
  }
  function details(t, entryAmount, credit, reversal, ownIban) {
    const e = {};
    const refs = t.get('Refs');
    if (refs) {
      const e2e = refs.val('EndToEndId'); e.endToEndId = /^(NOTPROVIDED|NOTAVAILABLE|NONREF)$/i.test(e2e) ? '' : e2e;
      e.mandateId = refs.val('MndtId'); e.bankRef = refs.val('AcctSvcrRef'); e.customerRef = refs.val('PmtInfId') || refs.val('InstrId') || refs.val('ChqNb');
    }
    const rp = t.get('RltdPties'), ra = t.get('RltdAgts');
    // Money in: the other side is the debtor. A reversal keeps the roles of the original payment.
    const other = (credit !== reversal) ? ['Dbtr', 'DbtrAcct', 'DbtrAgt', 'UltmtDbtr'] : ['Cdtr', 'CdtrAcct', 'CdtrAgt', 'UltmtCdtr'];
    if (rp) {
      const side = (names) => {
        const p = rp.get(names[0]), pty = p && (p.get('Pty') || p.get('Agt/FinInstnId') || p), a = rp.get(names[1]), u = rp.get(names[3]);
        const ag = agent(ra && ra.get(names[2]));
        return { party: (pty && pty.val('Nm')) || (a && a.val('Nm')) || '', account: a ? a.val('Id/IBAN') || a.val('Id/Othr/Id') : '', bic: ag.bic, accountBank: ag.code, ultimate: u ? (u.val('Pty/Nm') || u.val('Nm')) : '' };
      };
      let s = side(other);
      if ((!s.party && !s.account) || (ownIban && s.account === ownIban)) {
        const alt = side(other[0] === 'Dbtr' ? ['Cdtr', 'CdtrAcct', 'CdtrAgt', 'UltmtCdtr'] : ['Dbtr', 'DbtrAcct', 'DbtrAgt', 'UltmtDbtr']);
        if ((alt.party || alt.account) && alt.account !== ownIban) s = alt;
      }
      Object.assign(e, s);
      const c = rp.get('Cdtr'), ci = c && (c.get('Pty') || c);
      if (ci) { const o = ci.get('Id/PrvtId/Othr'); if (o && (o.val('SchmeNm/Prtry') === 'SEPA' || /^[A-Z]{2}\d{2}[A-Z0-9]{3}/.test(o.val('Id')))) e.creditorId = o.val('Id'); }
    } else if (ra) { const ag = agent(ra.get(other[2])); e.bic = ag.bic; e.accountBank = ag.code; }
    const r = t.get('RmtInf');
    if (r) {
      e.remittance = r.all('Ustrd').map(u => u.text.trim()).filter(Boolean).join(' ');
      const st = r.all('Strd');
      e.structuredRef = st.map(x => x.get('CdtrRefInf') ? x.get('CdtrRefInf').all('Ref').map(q => q.text.trim()).join(' ') : '').filter(Boolean).join(' ');
      const add = st.flatMap(x => x.all('AddtlRmtInf')).map(q => q.text.trim()).filter(Boolean).join(' ');
      if (add) e.remittance = [e.remittance, add].filter(Boolean).join(' ');
    }
    const rr = t.get('RtrInf'); if (rr) e.returnReason = [rr.val('Rsn/Cd') || rr.val('Rsn/Prtry'), rr.all('AddtlInf').map(x => x.text.trim()).join(' ')].filter(Boolean).join(' ');
    e.text = t.val('AddtlTxInf');
    const c = code(t.get('BkTxCd')); for (const k of Object.keys(c)) if (c[k]) e[k] = c[k];
    const a = t.get('Amt') || t.get('AmtDtls/TxAmt/Amt');
    e.amount = null;
    if (a) { const v = amount(a); if (!v.currency || v.currency === entryAmount.currency) { const ind = t.val('CdtDbtInd'); e.amount = signed(v.value, ind || (credit ? 'CRDT' : 'DBIT')); } }
    const ins = t.get('AmtDtls/InstdAmt/Amt'); if (ins) { const v = amount(ins); if (v.currency !== entryAmount.currency) e.original = v; }
    return e;
  }
  function charges(n) {
    const c = n.get('Chrgs'); if (!c) return null;
    let a = c.get('TtlChrgsAndTaxAmt'); if (a) return amount(a);
    const list = [...c.all('Rcrd').map(r => r.get('Amt')), c.get('Amt')].filter(Boolean).map(amount);
    if (!list.length || list.some(x => x.currency !== list[0].currency)) return null;
    return { value: list.reduce((s, x) => s + x.value, 0n), currency: list[0].currency };
  }
  function parse(text) {
    const { root, ns } = xml.parse(text);
    const doc = root.name === 'Document' ? root : root.find('Document')[0] || root;
    const body = doc.children.find(c => /^BkToCstmr/.test(c.name)) || (/^BkToCstmr/.test(doc.name) ? doc : null);
    if (!body) throw new Error('This XML file is not a camt account statement (found <' + (doc.children[0] ? doc.children[0].name : root.name) + '>).');
    const kind = { BkToCstmrAcctRptV01: 'camt.052', BkToCstmrDbtCdtNtfctnV01: 'camt.054', BkToCstmrStmt: 'camt.053', BkToCstmrAcctRpt: 'camt.052', BkToCstmrDbtCdtNtfctn: 'camt.054', BkToCstmrStmtV01: 'camt.053' }[body.name] || body.name;
    const statements = [];
    for (const s of body.children.filter(c => /^(Stmt|Rpt|Ntfctn)$/.test(c.name))) statements.push(readStatement(s, kind));
    if (!statements.length) throw new Error('The camt file contains no statement.');
    const v = /camt\.05\d\.001\.(\d+)/.exec(ns);
    return { format: kind, version: v ? v[1] : '', statements: model.joinPages(statements) };
  }
  function readStatement(s, kind) {
    const st = model.statement();
    st.id = s.val('Id'); st.seq = s.val('ElctrncSeqNb') || s.val('LglSeqNb'); st.created = s.val('CreDtTm'); st.page = s.val('StmtPgntn/PgNb');
    const a = s.get('Acct');
    if (a) {
      const ag = agent(a.get('Svcr'));
      Object.assign(st.account, { iban: a.val('Id/IBAN'), number: a.val('Id/Othr/Id'), currency: a.val('Ccy'), owner: a.val('Ownr/Nm') || a.val('Ownr/Pty/Nm') || a.val('Nm'), bic: ag.bic, bankCode: ag.code, bankName: ag.name });
      if (!st.account.iban && model.ibanOk(st.account.number)) { st.account.iban = st.account.number; }
    }
    st.from = (s.val('FrToDt/FrDtTm') || s.val('FrToDt/FrDt')).slice(0, 10); st.to = (s.val('FrToDt/ToDtTm') || s.val('FrToDt/ToDt')).slice(0, 10);
    const bal = s.all('Bal').map(b => { const am = amount(b.get('Amt')); return { type: b.val('Tp/CdOrPrtry/Cd') || b.val('Tp/Cd') || b.val('Tp/CdOrPrtry/Prtry'), sub: b.val('Tp/SubTp/Cd'), amount: signed(am.value, b.val('CdtDbtInd')), currency: am.currency, date: date(b.get('Dt')) }; });
    const pick = (...t) => { for (const x of t) { const f = bal.filter(b => b.type === x); if (f.length) return f; } return []; };
    const mid = bal.filter(b => b.type === 'ITBD');
    const mark = (b, inter) => b ? { amount: b.amount, currency: b.currency, date: b.date, intermediate: inter } : null;
    st.opening = mark(pick('OPBD', 'PRCD')[0], false) || (mid.length > 1 || (mid.length && pick('CLBD').length) ? mark(mid[0], true) : null);
    const cl = pick('CLBD'); st.closing = mark(cl[cl.length - 1], false) || (mid.length > 1 || (mid.length && st.opening && !st.opening.intermediate) ? mark(mid[mid.length - 1], true) : null);
    // Some banks flag page balances with sub-type INTM instead of ITBD.
    for (const [k, t] of [['opening', 'OPBD'], ['closing', 'CLBD']]) { const b = bal.find(x => x.type === t && x.sub === 'INTM'); if (b && st[k]) st[k].intermediate = true; }
    const av = pick('CLAV')[0]; st.available = mark(av, false);
    if (!st.account.currency) st.account.currency = (st.opening || st.closing || {}).currency || '';
    const sm = s.get('TxsSummry');
    if (sm) {
      const num = (p) => { const v = sm.val(p); return v ? money.parse(v) : null; }; const c = sm.val('TtlNtries/NbOfNtries');
      st.declared = { credit: num('TtlCdtNtries/Sum'), debit: num('TtlDbtNtries/Sum'), count: c ? +c : null };
    }
    st.notes = s.val('AddtlStmtInf');
    let pending = 0;
    for (const n of s.all('Ntry')) {
      const e = model.entry(), am = amount(n.get('Amt')), ind = n.val('CdtDbtInd');
      if (ind !== 'CRDT' && ind !== 'DBIT') throw new Error('An entry has no credit/debit indicator.');
      const credit = ind === 'CRDT';
      e.amount = signed(am.value, ind); e.currency = am.currency; e.reversal = /^(true|1)$/.test(n.val('RvslInd'));
      e.status = n.val('Sts/Cd') || n.val('Sts') || 'BOOK'; if (e.status !== 'BOOK') pending++;
      e.bookDate = date(n.get('BookgDt')); e.valueDate = date(n.get('ValDt'));
      e.bankRef = n.val('AcctSvcrRef'); e.customerRef = n.val('NtryRef');
      Object.assign(e, code(n.get('BkTxCd'))); e.text = n.val('AddtlNtryInf');
      const oa = n.get('AmtDtls/InstdAmt/Amt'); if (oa) { const v = amount(oa); if (v.currency !== am.currency) e.original = v; }
      e.charges = charges(n);
      const tx = n.all('NtryDtls').flatMap(d => d.all('TxDtls'));
      const all = tx.map(t => details(t, am, credit, e.reversal, st.account.iban));
      if (all.length === 1) {
        const d = all[0];
        for (const k of Object.keys(d)) { if (k === 'amount' || !d[k]) continue; if ((k === 'text' || k === 'bankRef' || k === 'btc' || k === 'swift' || k === 'gvc' || k === 'prima' || k === 'textKey') && e[k]) { if (k === 'text' && !e.text.includes(d.text)) e.text += ' ' + d.text; continue; } e[k] = d[k]; }
        if (tx[0]) e.charges = e.charges || charges(tx[0]);
      } else if (all.length > 1) {
        e.txs = all.map(d => { const o = {}; for (const k of Object.keys(d)) if (d[k] || k === 'amount') o[k] = d[k]; return model.symbols({ vs: '', ss: '', ks: '', endToEndId: '', remittance: '', structuredRef: '', party: '', account: '', bic: '', accountBank: '', mandateId: '', creditorId: '', ...o }); });
      }
      const nb = +n.val('NtryDtls/Btch/NbOfTxs') || 0; e.batchCount = Math.max(nb, all.length);
      model.symbols(e); st.entries.push(e);
    }
    if (pending) st.warnings.push(pending + ' entries are not booked yet (status other than BOOK). They are left out of the balance check and of the exports.');
    if (kind !== 'camt.053') st.warnings.push(kind + ' is a report without final balances, not a statement.');
    return st;
  }

  // ---- writer ----
  const T = (name, v) => v === '' || v == null ? '' : '<' + name + '>' + xml.esc(v) + '</' + name + '>';
  const W = (name, inner) => inner ? '<' + name + '>' + inner + '</' + name + '>' : '';
  const cut = (s, n) => [...String(s || '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');
  const isBic = (b) => /^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(b || '');
  function write(statements, opt) {
    const v8 = opt.version === '08', now = opt.now || new Date().toISOString().slice(0, 19), bic = v8 ? 'BICFI' : 'BIC', warnings = [];
    let out = '<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.' + (v8 ? '08' : '02') + '"><BkToCstmrStmt><GrpHdr><MsgId>' + xml.esc(cut('CONV-' + now.replace(/\D/g, ''), 35)) + '</MsgId><CreDtTm>' + now + '</CreDtTm></GrpHdr>';
    statements.forEach((st, si) => {
      const ccy = st.account.currency;
      if (!/^[A-Z]{3}$/.test(ccy)) throw new Error('The account currency is unknown. Set it in the options.');
      if (!st.opening || !st.closing) throw new Error('A camt.053 statement needs an opening and a closing balance, and the source has none.');
      const amt = (v, c, tag) => '<' + (tag || 'Amt') + ' Ccy="' + (c || ccy) + '">' + money.format(money.abs(v), c || ccy) + '</' + (tag || 'Amt') + '>';
      const ind = (v) => '<CdtDbtInd>' + (v < 0n ? 'DBIT' : 'CRDT') + '</CdtDbtInd>';
      const acct = st.account.iban ? T('IBAN', st.account.iban) : W('Othr', T('Id', cut([st.account.bankCode, st.account.number].filter(Boolean).join('/'), 34) || 'UNKNOWN'));
      const lastDate = st.closing.date || st.to || (st.entries.length ? st.entries[st.entries.length - 1].bookDate : '') || now.slice(0, 10);
      const bal = (type, b) => b ? '<Bal><Tp><CdOrPrtry><Cd>' + type + '</Cd></CdOrPrtry></Tp>' + amt(b.amount, b.currency) + ind(b.amount) + '<Dt><Dt>' + (b.date || lastDate) + '</Dt></Dt></Bal>' : '';
      const fin = (b, code) => W('FinInstnId', (isBic(b) ? T(bic, b) : '') + (!isBic(b) && code ? W('Othr', T('Id', cut(code, 35))) : ''));
      out += '<Stmt>' + T('Id', cut(st.id || (st.account.iban || st.account.number) + '-' + (st.seq || si + 1), 35)) + (/^\d{1,18}$/.test(st.seq) ? T('ElctrncSeqNb', st.seq.replace(/^0+(?=\d)/, '')) : '') + T('CreDtTm', now) + (st.from && st.to ? W('FrToDt', T('FrDtTm', st.from + 'T00:00:00') + T('ToDtTm', st.to + 'T23:59:59')) : '')
        + '<Acct>' + W('Id', acct) + T('Ccy', ccy) + W('Ownr', T('Nm', cut(st.account.owner, 140))) + W('Svcr', fin(st.account.bic, st.account.bankCode)) + '</Acct>' + bal('OPBD', st.opening) + bal('CLBD', st.closing) + bal('CLAV', st.available);
      for (const e of st.entries.filter(x => x.status === 'BOOK')) {
        const credit = e.amount >= 0n, btc = (e.btc && e.btc.domain && e.btc) || codes.btcFor(e.gvc, credit);
        const sub = btc ? W('Domn', T('Cd', btc.domain) + W('Fmly', T('Cd', btc.family) + T('SubFmlyCd', btc.sub))) : '';
        const pr = e.gvc ? 'N' + (e.swift || 'MSC') + '+' + e.gvc + (e.prima ? '+' + e.prima : '') : e.bankCode || (e.swift ? 'N' + e.swift : '');
        const role = (credit !== e.reversal) ? 'Dbtr' : 'Cdtr';
        const nm = T('Nm', cut(e.party, 140)), id = model.ibanOk(e.account) ? T('IBAN', e.account) : e.account ? W('Othr', T('Id', cut([e.accountBank && !e.account.includes('/') ? e.account + '/' + e.accountBank : e.account][0], 34))) : '';
        const ultimate = e.ultimate ? W('Ultmt' + role, v8 ? W('Pty', T('Nm', cut(e.ultimate, 140))) : T('Nm', cut(e.ultimate, 140))) : '';
        const cid = e.creditorId ? W('Id', W('PrvtId', W('Othr', T('Id', cut(e.creditorId, 35)) + W('SchmeNm', T('Prtry', 'SEPA'))))) : '';
        const party = (name, inner) => inner ? W(name, v8 ? W('Pty', inner) : inner) : '';
        // Schema order: debtor, its account, ultimate debtor, creditor, its account, ultimate creditor.
        const parties = role === 'Dbtr' ? party('Dbtr', nm) + W('DbtrAcct', W('Id', id)) + ultimate + party('Cdtr', cid) : party('Cdtr', nm + cid) + W('CdtrAcct', W('Id', id)) + ultimate;
        const rem = []; const chars = [...String(e.remittance || '').trim()]; for (let i = 0; i < chars.length; i += 140) rem.push(chars.slice(i, i + 140).join(''));
        const sym = !e.endToEndId && (e.vs || e.ss || e.ks) ? '/VS' + e.vs + '/SS' + e.ss + '/KS' + e.ks : '';
        const tx = W('Refs', T('EndToEndId', cut(e.endToEndId || sym, 35)) + T('MndtId', cut(e.mandateId, 35))) + W('RltdPties', parties) + W('RltdAgts', W(role + 'Agt', fin(e.bic, model.ibanOk(e.account) ? '' : e.accountBank)))
          + W('RmtInf', rem.map(r => T('Ustrd', r)).join('') + (e.structuredRef ? W('Strd', W('CdtrRefInf', T('Ref', cut(e.structuredRef, 35)))) : ''));
        if (!sub && !pr) warnings.push('no code');
        out += '<Ntry>' + T('NtryRef', cut(e.customerRef, 35)) + amt(e.amount, e.currency) + ind(e.amount) + (e.reversal ? '<RvslInd>true</RvslInd>' : '') + (v8 ? '<Sts><Cd>BOOK</Cd></Sts>' : '<Sts>BOOK</Sts>') + W('BookgDt', T('Dt', e.bookDate || e.valueDate)) + W('ValDt', T('Dt', e.valueDate)) + T('AcctSvcrRef', cut(e.bankRef, 35))
          + W('BkTxCd', sub + W('Prtry', T('Cd', cut(pr || (sub ? '' : 'NMSC'), 35)))) + (tx ? '<NtryDtls><TxDtls>' + tx + '</TxDtls></NtryDtls>' : '') + T('AddtlNtryInf', cut(e.text, 500)) + '</Ntry>';
      }
      out += '</Stmt>';
    });
    out += '</BkToCstmrStmt></Document>\n';
    return { text: out, warnings: warnings.length ? [warnings.length + ' entries have no transaction code in the source; "NMSC" (miscellaneous) was written.'] : [] };
  }
  BF.camt = { parse, write };
})(globalThis.BF = globalThis.BF || {});
