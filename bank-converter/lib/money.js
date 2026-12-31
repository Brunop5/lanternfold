// Exact money arithmetic: every amount is a BigInt in 1/100000 units (ISO 20022 allows 5 decimals).
(function (BF) {
  'use strict';
  const SCALE = 5, UNIT = 100000n;
  // Accepts "1234.5", "1234,50", "1234,", "-12". No thousands separators: file formats never use them.
  function parse(text) {
    const s = String(text).trim();
    const m = /^([+-]?)(\d*)(?:[.,](\d*))?$/.exec(s);
    if (!m || (!m[2] && !m[3])) throw new Error('Not an amount: "' + s.slice(0, 40) + '"');
    const frac = (m[3] || '');
    if (frac.length > SCALE && /[1-9]/.test(frac.slice(SCALE))) throw new Error('More than 5 decimals: "' + s + '"');
    const v = BigInt(m[2] || '0') * UNIT + BigInt((frac + '00000').slice(0, SCALE));
    return m[1] === '-' ? -v : v;
  }
  const fromCents = (digits) => BigInt(digits) * 1000n;
  const NO_DECIMALS = new Set(['JPY', 'KRW', 'CLP', 'VND', 'ISK', 'XAF', 'XOF', 'XPF', 'PYG', 'UGX', 'RWF', 'GNF', 'KMF', 'DJF', 'BIF', 'VUV']);
  const minDecimals = (ccy) => NO_DECIMALS.has(ccy) ? 0 : 2;
  function format(v, ccy, sep) {
    const neg = v < 0n, a = neg ? -v : v;
    let frac = (a % UNIT).toString().padStart(SCALE, '0');
    const min = minDecimals(ccy);
    while (frac.length > min && frac.endsWith('0')) frac = frac.slice(0, -1);
    return (neg ? '-' : '') + (a / UNIT).toString() + (frac ? (sep || '.') + frac : '');
  }
  const abs = (v) => v < 0n ? -v : v;
  BF.money = { parse, format, fromCents, abs, UNIT };
})(globalThis.BF = globalThis.BF || {});
