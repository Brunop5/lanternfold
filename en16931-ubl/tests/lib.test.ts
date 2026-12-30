import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, type Invoice, parseInvoice, toUBL, validate, XmlError } from '../src/index.ts';
import { Dec } from '../src/decimal.ts';
import { randomInvoice } from './random.ts';

const party = (name: string, country: string, vatId: string) => ({ name, vatId, endpoint: { scheme: '0088', id: '4012345000009' }, address: { city: 'X', country } });
const base: Invoice = { number: '1', issueDate: '2027-01-31', dueDate: '2027-02-14', buyerReference: 'R', seller: party('A', 'SK', 'SK2120000000'), buyer: party('B', 'SK', 'SK2120000001'), lines: [{ name: 'x', quantity: 1, price: '100', vat: { category: 'S', rate: 23 } }], payment: [{ meansCode: '58', iban: 'SK31' }] };
const errors = (xml: string): string[] => validate(xml).issues.filter(i => i.severity === 'error').map(i => i.rule);

test('decimals are exact', () => {
  const d = (s: string) => Dec.from(s);
  assert.equal(d('0.1').add(d('0.2')).toString(), '0.3');
  assert.equal(d('1.005').round().toString(), '1.01'); assert.equal(d('-1.005').round().toString(), '-1.01'); assert.equal(d('-1.005').roundUp().toString(), '-1'); assert.equal(d('-1.006').roundUp().toString(), '-1.01');
  assert.equal(d('10').div(d('3')).round(4).toString(), '3.3333'); assert.equal(Dec.from(1e-7).toString(), '0.0000001'); assert.equal(Dec.from(1e21).toString(), '1000000000000000000000');
  assert.equal(d('-0.00').toString(2), '0.00');
  for (const bad of ['', '1,5', '1 000', 'abc', '1e3', '.', '--1', 'Infinity']) assert.throws(() => d(bad), TypeError, bad);
  assert.throws(() => Dec.from(NaN)); assert.throws(() => d('1').div(Dec.ZERO));
});
test('amounts and VAT', () => {
  const t = calculate({ ...base, lines: [
    { name: 'a', quantity: 3, price: '33.335', vat: { category: 'S', rate: 23 } },          // 100.005 -> 100.01
    { name: 'b', quantity: 7, price: '10', priceQuantity: 3, vat: { category: 'S', rate: '23.0' } }, // 23.33, same rate written differently
    { name: 'c', quantity: 1, price: '50', vat: { category: 'S', rate: 5 }, allowances: [{ percent: 10, base: 50, reason: 'r' }] },
  ], allowances: [{ amount: '10', reason: 'r', vat: { category: 'S', rate: 23 } }], charges: [{ amount: 4.9, reason: 'r', vat: { category: 'S', rate: 5 } }], prepaid: '20', rounding: '-0.01' });
  assert.deepEqual(t.vatBreakdown, [{ category: 'S', rate: '23', taxable: '113.34', tax: '26.07' }, { category: 'S', rate: '5', taxable: '49.90', tax: '2.50' }]);
  assert.deepEqual(t.totals, { lines: '168.34', allowances: '10.00', charges: '4.90', withoutVat: '163.24', vat: '28.57', withVat: '191.81', prepaid: '20.00', rounding: '-0.01', payable: '171.80' });
});
test('wrong input is refused with the place', () => {
  const line = base.lines[0]!, no = (x: Partial<Invoice>, m: RegExp) => assert.throws(() => toUBL({ ...base, ...x }), m);
  no({ lines: [] }, /at least one line/); no({ lines: [{ ...line, price: '1,50' }] }, /lines\[0\]\.price: "1,50"/); no({ lines: [{ ...line, price: -1 }] }, /negative quantity/); no({ lines: [{ ...line, priceQuantity: 0 }] }, /above 0/);
  no({ lines: [{ ...line, vat: { category: 'S' } }] }, /vat\.rate is missing/); no({ lines: [{ ...line, vat: { category: 'AE', rate: 23 } }] }, /needs the rate 0/); no({ lines: [{ ...line, vat: { category: 'O', rate: 0 } }] }, /no rate/); no({ lines: [{ ...line, vat: { category: 'E' } }] }, /exemptions\.E/);
  no({ lines: [{ ...line, allowances: [{ amount: 1 }] }] }, /reason/); no({ lines: [{ ...line, allowances: [{ amount: '1.005', reason: 'x' }] }] }, /two decimals/); no({ lines: [{ ...line, id: '1' }, { ...line, id: '1' }] }, /used twice/); no({ number: 'a\u0001' }, /Control character/);
});
test('a normal invoice is valid, and special characters survive', () => {
  const inv: Invoice = { ...base, notes: ['<b>&"\' Žltý kôň 漢字 😀 ]]>'] }, xml = toUBL(inv);
  assert.deepEqual(validate(xml), { valid: true, profile: 'peppol', issues: [...validate(xml).issues] }); assert.deepEqual(errors(xml), []);
  assert.equal(parseInvoice(xml).notes![0], inv.notes![0]);
});
test('errors can be read', () => {
  const xml = toUBL(base).replace('>123.00</cbc:TaxInclusiveAmount', '>124.00</cbc:TaxInclusiveAmount'), i = validate(xml).issues.find(x => x.rule === 'BR-CO-15')!;
  assert.equal(i.message, 'Total with VAT (124.00) must be total without VAT plus VAT, 123.00'); assert.equal(i.path, '/Invoice/LegalMonetaryTotal');
  assert.deepEqual(errors(toUBL({ ...base, buyerReference: '' })), ['PEPPOL-EN16931-R003']); assert.deepEqual(errors(toUBL({ ...base, issueDate: '31.1.2027' })).sort(), ['LIB-DATE', 'PEPPOL-EN16931-F001']);
  assert.deepEqual(errors(toUBL({ ...base, seller: { ...base.seller, endpoint: { scheme: '0088', id: '4012345000008' } } })), ['PEPPOL-COMMON-R040']);
});
test('300 random invoices: valid, and reading and writing again changes nothing', () => {
  for (let i = 0; i < 300; i++) { const xml = toUBL(randomInvoice()); assert.deepEqual(errors(xml), []); const read = parseInvoice(xml); assert.equal(toUBL(read), xml); assert.deepEqual(calculate(read).totals, read.totals); }
});
test('hostile and broken XML', () => {
  const root = '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">';
  for (const bad of ['', 'hello', '<a>', '<a></b>', '<a/><b/>', '<a b=1/>', '<a b="1" b="2"/>', '<a>&nope;</a>', '<a>&</a>', '<a>&#0;</a>', '<x:a/>', '<a><!-- -- --></a>', '<a b="<"/>', '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>', '<!DOCTYPE lolz [<!ENTITY l "l">]><a/>', '<a>'.repeat(500), '<a>\u0001</a>']) {
    assert.throws(() => parseInvoice(bad), XmlError, bad.slice(0, 40)); assert.deepEqual(errors(bad), ['LIB-XML']);
  }
  assert.throws(() => parseInvoice(new Uint8Array([0x3c, 0x61, 0x3e, 0xff, 0x3c, 0x2f, 0x61, 0x3e])), /not valid utf-8/); assert.deepEqual(errors('<html/>'), ['LIB-ROOT']); assert.throws(() => parseInvoice('<html/>'), TypeError);
  assert.equal(validate(root + '</Invoice>').valid, false); assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
  assert.equal(parseInvoice(toUBL({ ...base, attachments: [{ id: '__proto__', url: 'x' }] })).attachments![0]!.id, '__proto__'); assert.throws(() => parseInvoice(toUBL(base), { maxLength: 100 }), /too large/);
});
test('other encodings', () => {
  const xml = toUBL({ ...base, notes: ['Müller'] }), latin = Uint8Array.from(xml.replace('UTF-8', 'ISO-8859-1'), c => c.charCodeAt(0)), u16 = new Uint8Array(new Uint16Array([0xfeff, ...Array.from(xml.replace('UTF-8', 'UTF-16'), c => c.charCodeAt(0))]).buffer);
  assert.equal(parseInvoice(latin).notes![0], 'Müller'); assert.equal(parseInvoice(u16).notes![0], 'Müller');
});
test('speed: 2,000 lines', () => { const t = performance.now(); const xml = toUBL({ ...base, lines: Array.from({ length: 2000 }, () => base.lines[0]!) }); assert.equal(validate(xml).valid, true); assert.ok(performance.now() - t < 5000); });
