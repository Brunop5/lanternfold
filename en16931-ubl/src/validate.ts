import { CODES } from './codes.ts';
import { Dec, sum } from './decimal.ts';
import { ONCE } from './once.ts';
import { CAC, CBC, SCHEMA } from './schema.ts';
import { type El, kid, kids, parseXml, pathOf, txt, XmlError, type XmlLimits } from './xml.ts';

export interface Issue {
  /** Rule number such as BR-CO-15, or LIB-... for checks of this library */
  rule: string;
  severity: 'error' | 'warning';
  message: string;
  /** Where in the document, for example /Invoice/InvoiceLine[2]/Price */
  path: string;
}
export interface ValidateOptions extends XmlLimits {
  /** 'auto' (default): Peppol rules are added if the CustomizationID names Peppol BIS Billing 3.0 */
  profile?: 'auto' | 'en16931' | 'peppol';
}
export interface ValidationResult { valid: boolean; profile: 'en16931' | 'peppol'; issues: Issue[] }

const UBL = 'urn:oasis:names:specification:ubl:schema:xsd:';
const ONE = new Dec(1n, 0), SLACK = new Dec(2n, 2);

/** For every VAT category: letters of its rules, name, and what it demands. */
const CATEGORIES: Record<string, { id: string; name: string; kind: 'rate' | 'zero' | 'none'; supplier: 'any' | 'vat' | 'forbidden'; buyer?: 'vat' | 'vatOrLegal'; reason: boolean }> = {
  S: { id: 'S', name: 'Standard rated', kind: 'rate', supplier: 'any', reason: false },
  Z: { id: 'Z', name: 'Zero rated', kind: 'zero', supplier: 'any', reason: false },
  E: { id: 'E', name: 'Exempt from VAT', kind: 'zero', supplier: 'any', reason: true },
  AE: { id: 'AE', name: 'Reverse charge', kind: 'zero', supplier: 'any', buyer: 'vatOrLegal', reason: true },
  K: { id: 'IC', name: 'Intra-community supply', kind: 'zero', supplier: 'vat', buyer: 'vat', reason: true },
  G: { id: 'G', name: 'Export outside the EU', kind: 'zero', supplier: 'vat', reason: true },
  O: { id: 'O', name: 'Not subject to VAT', kind: 'none', supplier: 'forbidden', reason: true },
  L: { id: 'IG', name: 'Canary Islands (IGIC)', kind: 'rate', supplier: 'any', reason: false },
  M: { id: 'IP', name: 'Ceuta and Melilla (IPSI)', kind: 'rate', supplier: 'any', reason: false },
};

const digits = (s: string, n: number): boolean => new RegExp(`^\\d{${n}}$`).test(s);
const gln = (s: string): boolean => digits(s, 13) && (10 - [...s.slice(0, 12)].reduce((a, c, i) => a + +c * (i % 2 ? 3 : 1), 0) % 10) % 10 === +s[12]!;
const mod11 = (s: string): boolean => +s > 0 && (11 - [...s.slice(0, -1)].reverse().reduce((a, c, i) => a + +c * (i % 6 + 2), 0) % 11) % 11 === +s.slice(-1);
const belgian = (s: string): boolean => /^[01]\d{9}$/.test(s) && 97 - +s.slice(0, 8) % 97 === +s.slice(8);
const luhn = (s: string): boolean => [...s].reverse().reduce((a, c, i) => { const d = +c * (i % 2 ? 2 : 1); return a + (d > 9 ? d - 9 : d); }, 0) % 10 === 0;
const abn = (s: string): boolean => [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19].reduce((a, w, i) => a + (+s[i]! - (i ? 0 : 1)) * w, 0) % 89 === 0;
const cf = (s: string): boolean => s.length === 11 ? digits(s, 11) : /^[A-Z]{6}\d\d[A-Z]\d\d.{3}\d[A-Z]$/i.test(s);
const piva = (s: string): boolean => !/^it/i.test(s) || (digits(s.slice(2), 11) && luhn(s.slice(2)));
const luxId = (s: string): boolean => {
  const type = +s.slice(4, 6); if (!digits(s, 11) || type < 20) return false;
  const r = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((a, w, i) => a + w * +s[i]!, 0) % 11;
  return (r ? 11 - r : 0) === +s[10]! || (type === 24 && (r < 2 ? 1 - r : 12 - r) === +s[10]!);
};
/** scheme: [rule, what it is, check, only a warning] */
const ID_CHECKS: Record<string, [string, string, (s: string) => boolean, boolean?]> = {
  '0088': ['R040', 'GLN (13 digits with check digit)', gln], '0192': ['R041', 'Norwegian organisation number (9 digits with check digit)', s => digits(s, 9) && mod11(s)],
  '0184': ['R042', 'Danish CVR number (8 digits, or DK and 8 digits)', s => /^(DK)?\d{8}$/.test(s)], '0208': ['R043', 'Belgian enterprise number (10 digits with check digits)', belgian],
  '0201': ['R044', 'Italian IPA code (6 characters)', s => /^[A-Za-z0-9]{6}$/.test(s), true], '0210': ['R045', 'Italian Codice Fiscale', cf, true], '0211': ['R047', 'Italian Partita IVA', piva, true],
  '0007': ['R049', 'Swedish organisation number (10 digits with check digit)', s => digits(s, 10) && luhn(s)], '0151': ['R050', 'Australian Business Number (11 digits with check digits)', s => digits(s, 11) && abn(s)],
  '0096': ['R052', 'Danish production unit number (10 digits)', s => digits(s, 10)], '0198': ['R053', 'Danish SE number (DK and 8 digits)', s => /^DK\d{8}$/.test(s)], '0106': ['R054', 'Dutch KvK number (8 digits)', s => digits(s, 8)],
  '0190': ['R055', 'Dutch OIN (20 digits)', s => digits(s, 20)], '9944': ['R056-1', 'Dutch VAT number (NL, 9 digits, B, 2 digits)', s => /^NL\d{9}B\d\d$/.test(s)], '0217': ['R057', 'Dutch establishment number (12 digits)', s => digits(s, 12)],
  '0240': ['R059', 'Luxembourg identification number (11 digits with check digit)', luxId, true],
};
const isDate = (s: string): boolean => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s); if (!m) return false; const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)); return +m[1]! > 0 && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!; };
/** xs:date also allows a time zone */
const xsDate = (s: string): boolean => isDate(s.replace(/(Z|[+-]\d\d:\d\d)$/, ''));

/** Checks one UBL 2.1 invoice or credit note. Never throws for bad documents: malformed XML is an issue as well. */
export function validate(xml: string | Uint8Array, options: ValidateOptions = {}): ValidationResult {
  const issues: Issue[] = [];
  let root: El;
  try { root = parseXml(xml, options); } catch (e) {
    if (!(e instanceof XmlError)) throw e;
    return { valid: false, profile: 'en16931', issues: [{ rule: 'LIB-XML', severity: 'error', message: `This is not well-formed XML: ${e.message}`, path: '/' }] };
  }
  const peppol = options.profile === 'peppol' || (options.profile !== 'en16931' && (txt(root, 'CustomizationID') ?? '').includes('urn:fdc:peppol.eu:2017:poacc:billing:3.0'));
  if (!((root.name === 'Invoice' || root.name === 'CreditNote') && root.ns === `${UBL}${root.name}-2`)) {
    return { valid: false, profile: peppol ? 'peppol' : 'en16931', issues: [{ rule: 'LIB-ROOT', severity: 'error', message: `The root element is <${root.name}>, not a UBL 2.1 Invoice or CreditNote`, path: '/' + root.name }] };
  }
  const c = new Checker(root, issues);
  c.structure(); c.basics(); c.en16931(); if (peppol) c.peppol();
  const rank = (i: Issue): number => i.severity === 'error' ? 0 : 1;
  issues.sort((a, b) => rank(a) - rank(b));
  return { valid: !issues.some(i => i.severity === 'error'), profile: peppol ? 'peppol' : 'en16931', issues };
}

class Checker {
  readonly root: El; readonly out: Issue[]; readonly all: El[] = [];
  readonly credit: boolean; readonly lines: El[]; readonly docAC: El[];
  constructor(root: El, out: Issue[]) {
    this.root = root; this.out = out;
    const walk = (e: El): void => { this.all.push(e); e.children.forEach(walk); }; walk(root);
    this.credit = root.name === 'CreditNote';
    this.lines = root.children.filter(e => e.name === 'InvoiceLine' || e.name === 'CreditNoteLine');
    this.docAC = kids(root, 'AllowanceCharge');
  }
  fail(rule: string, at: El, message: string, severity: Issue['severity'] = 'error'): void { this.out.push({ rule, severity, message, path: pathOf(at) }); }
  must(ok: unknown, rule: string, at: El, message: string): void { if (!ok) this.fail(rule, at, message); }
  /** null: element missing or not a number (then LIB-NUMBER is reported) */
  num(el: El | null | undefined, path?: string): Dec | null { const t = path ? kid(el, path) : el; return t ? Dec.parse(t.text) : null; }
  named(...names: string[]): El[] { return this.all.filter(e => names.includes(e.name)); }
  isVat(category: El): boolean { return kids(category, 'TaxScheme').some(s => (txt(s, 'ID') ?? '').toUpperCase() === 'VAT'); }
  charge(ac: El): boolean | null { const t = txt(ac, 'ChargeIndicator'); return t === 'true' || t === '1' ? true : t === 'false' || t === '0' ? false : null; }
  vatCategories(parent: El): El[] { return kids(parent, 'TaxCategory').filter(x => this.isVat(x)); }

  /** Names, order and number of elements, as in the UBL 2.1 schema. Elements that EN 16931 does not use get a warning. */
  structure(): void {
    const hidden = new Set<El>();
    for (const e of this.all) {
      if (e.parent && hidden.has(e.parent)) { hidden.add(e); continue; }
      const rule = SCHEMA.get(e.name); if (!rule) continue;
      if (e.text.trim()) this.fail('LIB-TEXT', e, `${e.name} cannot hold text of its own`);
      let top = -1; const seen = new Set<string>();
      for (const c of e.children) {
        const r = rule.get(c.name);
        if (!r) { hidden.add(c); this.fail('LIB-UNKNOWN', c, `${c.name} is not used by EN 16931 here. Receivers may ignore or refuse it`, 'warning'); continue; }
        if (c.ns !== (SCHEMA.has(c.name) ? CAC : CBC)) this.fail('LIB-NAMESPACE', c, `${c.name} is in the wrong XML namespace`);
        if (r.order < top) this.fail('LIB-ORDER', c, `${c.name} is in the wrong place; UBL prescribes the order of elements`); else top = r.order;
        if (seen.has(c.name) && !r.many) this.fail('LIB-DUPLICATE', c, `${c.name} may occur only once here`);
        seen.add(c.name);
      }
      for (const r of rule.values()) if (r.required && !seen.has(r.name)) this.fail('LIB-MISSING', e, `${r.name} is missing`);
    }
  }

  /** Values that cannot be read at all. The official tools find these with the UBL schema. */
  basics(): void {
    for (const e of this.all) {
      if (e.children.length) continue;
      if (/(Amount|Quantity|Percent|Numeric)$/.test(e.name) && !Dec.parse(e.text)) this.fail('LIB-NUMBER', e, `"${e.text.trim().slice(0, 40)}" is not a number. Write 1234.50, without spaces or commas`);
      if (/Date$/.test(e.name) && !xsDate(e.text.trim())) this.fail('LIB-DATE', e, `"${e.text.trim().slice(0, 40)}" is not a date. Write YYYY-MM-DD`);
      if (e.name === 'ChargeIndicator' && this.charge(e.parent!) === null) this.fail('LIB-BOOLEAN', e, 'Must be true (charge) or false (allowance)');
    }
  }

  en16931(): void {
    const { root: r } = this;
    const has = (path: string, at = r): boolean => !!txt(at, path);
    const count = (path: string, at = r): number => kids(at, path).length;
    const seller = kid(r, 'AccountingSupplierParty/Party'), buyer = kid(r, 'AccountingCustomerParty/Party');
    // ---- the document ----
    this.must(has('CustomizationID'), 'BR-01', r, 'The specification identifier (CustomizationID, BT-24) is missing');
    this.must(has('ID'), 'BR-02', r, 'The invoice number (BT-1) is missing');
    this.must(has('IssueDate'), 'BR-03', r, 'The issue date (BT-2) is missing');
    this.must(has('InvoiceTypeCode') || has('CreditNoteTypeCode'), 'BR-04', r, 'The type code (BT-3) is missing, for example 380 for an invoice or 381 for a credit note');
    this.must(has('DocumentCurrencyCode'), 'BR-05', r, 'The currency (BT-5) is missing');
    this.must(has('AccountingSupplierParty/Party/PartyLegalEntity/RegistrationName'), 'BR-06', r, "The seller's name (BT-27) is missing");
    this.must(has('AccountingCustomerParty/Party/PartyLegalEntity/RegistrationName'), 'BR-07', r, "The buyer's name (BT-44) is missing");
    this.must(kid(seller, 'PostalAddress'), 'BR-08', r, "The seller's address (BG-5) is missing");
    this.must(kid(buyer, 'PostalAddress'), 'BR-10', r, "The buyer's address (BG-8) is missing");
    this.must(this.lines.length, 'BR-16', r, 'The invoice has no line');
    const cur = kid(r, 'DocumentCurrencyCode')?.text, taxCur = kid(r, 'TaxCurrencyCode');
    if (taxCur) this.must(this.all.some(e => e.name === 'TaxAmount' && e.parent?.name === 'TaxTotal' && e.attrs['currencyID'] === taxCur.text), 'BR-53', r, `The total VAT in the accounting currency ${taxCur.text} (BT-111) is missing`);
    this.must(!(kid(r, 'TaxPointDate') && kid(r, 'InvoicePeriod/DescriptionCode')), 'BR-CO-03', r, 'Give either the VAT date (BT-7) or its code (BT-8), not both');
    const total = kid(r, 'LegalMonetaryTotal');
    if (cur !== undefined) {
      const taxes = kids(r, 'TaxTotal/TaxAmount').filter(e => e.attrs['currencyID'] === cur), incl = this.num(total, 'TaxInclusiveAmount'), excl = this.num(total, 'TaxExclusiveAmount');
      const tax = this.num(taxes[0]), want = excl && tax ? excl.add(tax).roundUp() : null;
      this.must(taxes.length === 1 && incl && want?.eq(incl), 'BR-CO-15', total ?? r, taxes.length !== 1 ? `There must be exactly one total VAT amount in the invoice currency ${cur}, found ${taxes.length}` : `Total with VAT (${incl?.toString(2) ?? 'missing'}) must be total without VAT plus VAT${want ? `, ${want.toString(2)}` : ''}`);
    }
    this.must(count('TaxTotal/TaxSubtotal'), 'BR-CO-18', r, 'The VAT breakdown (BG-23) is missing');
    // ---- parties ----
    for (const e of kids(r, 'AccountingSupplierParty')) {
      this.must(kids(e, 'Party/PartyTaxScheme').some(s => this.isVat(s) && kid(s, 'CompanyID')) || kids(e, 'Party/PartyIdentification/ID').some(i => i.attrs['schemeID'] !== 'SEPA') || kid(e, 'Party/PartyLegalEntity/CompanyID'),
        'BR-CO-26', e, "The seller needs an identifier (BT-29), a registration number (BT-30) or a VAT number (BT-31)");
    }
    const address = (p: El | undefined, rule: string, who: string): void => { for (const a of kids(p, 'PostalAddress')) this.must(has('Country/IdentificationCode', a), rule, a, `The country of the ${who} is missing`); };
    for (const p of kids(r, 'AccountingSupplierParty/Party')) this.must(kids(p, 'PartyTaxScheme').length <= 2, 'UBL-SR-42', p, 'At most two tax registrations of the seller are allowed (VAT number and local tax number)');
    address(seller, 'BR-09', 'seller (BT-40)'); address(buyer, 'BR-11', 'buyer (BT-55)');
    for (const e of kids(seller, 'EndpointID')) this.must('schemeID' in e.attrs, 'BR-62', e, "The seller's electronic address needs a schemeID");
    for (const e of kids(buyer, 'EndpointID')) this.must('schemeID' in e.attrs, 'BR-63', e, "The buyer's electronic address needs a schemeID");
    for (const p of kids(r, 'TaxRepresentativeParty')) {
      this.must(has('PartyName/Name', p), 'BR-18', p, "The tax representative's name (BT-62) is missing");
      this.must(kid(p, 'PostalAddress'), 'BR-19', p, "The tax representative's address (BG-12) is missing");
      this.must(kids(p, 'PartyTaxScheme').some(s => this.isVat(s) && kid(s, 'CompanyID')), 'BR-56', p, "The tax representative's VAT number (BT-63) is missing");
      address(p, 'BR-20', 'tax representative (BT-69)');
      this.must(count('PartyName/Name', p) <= 1, 'UBL-SR-22', p, 'Only one name is allowed'); this.must(count('PartyTaxScheme/CompanyID', p) <= 1, 'UBL-SR-23', p, 'Only one VAT number is allowed');
    }
    for (const p of kids(r, 'PayeeParty')) {
      const n = kids(p, 'PartyName/Name').map(e => e.text), sn = kids(seller, 'PartyName/Name').map(e => e.text), ids = kids(p, 'PartyIdentification/ID'), sid = kids(seller, 'PartyIdentification/ID').map(e => e.text);
      this.must(n.length && !n.some(x => sn.includes(x)) && !ids.some(x => sid.includes(x.text)), 'BR-17', p, 'The payee needs a name (BT-59) and must differ from the seller; leave the payee out if both are the same');
      const legal = kids(seller, 'PartyLegalEntity/RegistrationName').map(e => e.text), other = n.some(x => legal.some(y => x !== y));
      this.must(n.length <= 1 && other, 'UBL-SR-19', p, "The payee must have one name that differs from the seller's name");
      this.must(ids.filter(x => 'schemeID' in x.attrs && x.attrs['schemeID']!.toUpperCase() !== 'SEPA').length <= 1 && other, 'UBL-SR-20', p, 'The payee may have one identifier and must differ from the seller');
      this.must(count('PartyLegalEntity/CompanyID', p) <= 1 && other, 'UBL-SR-21', p, 'The payee may have one registration number and must differ from the seller');
    }
    for (const s of this.named('PartyTaxScheme')) {
      this.must(kid(s, 'TaxScheme/ID') && kid(s, 'CompanyID'), 'UBL-SR-53', s, 'A tax registration needs both the number (CompanyID) and TaxScheme/ID');
      if (this.isVat(s)) { const v = kid(s, 'CompanyID')?.text ?? ''; this.must(CODES.vatCountryPrefixes.has(v.slice(0, 2)), 'BR-CO-09', s, `The VAT number "${v}" must begin with a country code such as DE or SK (EL for Greece)`); }
    }
    for (const a of this.named('PostalAddress', 'Address')) this.must(count('AddressLine', a) <= 1, 'UBL-SR-51', a, 'Only one additional address line is allowed');
    // ---- periods ----
    for (const p of this.named('InvoicePeriod')) {
      const line = p.parent?.name.endsWith('Line'), a = kid(p, 'StartDate'), b = kid(p, 'EndDate');
      if (a && b && xsDate(a.text.trim()) && xsDate(b.text.trim())) this.must(b.text.trim() >= a.text.trim(), line ? 'BR-30' : 'BR-29', p, 'The period ends before it starts');
      this.must(a || b || (!line && kid(p, 'DescriptionCode')), line ? 'BR-CO-20' : 'BR-CO-19', p, 'The period needs a start date or an end date');
    }
    // ---- references ----
    for (const d of kids(r, 'AdditionalDocumentReference')) {
      this.must(has('ID', d), 'BR-52', d, 'The supporting document needs a reference (BT-122)');
      const code = kid(d, 'DocumentTypeCode')?.text;
      this.must(count('DocumentDescription', d) <= 1, 'UBL-SR-33', d, 'Only one description is allowed');
      this.must(code === '130' || (this.credit && code === '50') || (kid(d, 'ID')?.attrs['schemeID'] === undefined && code === undefined), 'UBL-SR-43', d, `A DocumentTypeCode or a schemeID is only allowed for type 130 (invoiced object)${this.credit ? ' and 50 (project)' : ''}`);
      if (code === '130') { this.must(!kid(d, 'Attachment'), 'UBL-CR-666', d, 'An invoiced object (type 130) cannot have an attachment'); this.must(!kid(d, 'DocumentDescription'), 'UBL-CR-673', d, 'An invoiced object (type 130) cannot have a description'); }
    }
    for (const b of kids(r, 'BillingReference')) {
      this.must(kid(b, 'InvoiceDocumentReference/ID'), 'BR-55', b, 'The reference to a preceding invoice needs its number (BT-25)');
      this.must(count('InvoiceDocumentReference', b) <= 1, 'UBL-SR-06', b, 'Use one BillingReference for each preceding invoice'); this.must(kid(b, 'InvoiceDocumentReference/ID'), 'UBL-SR-07', b, 'The number of the preceding invoice is missing');
    }
    for (const e of this.all) if (e.name.endsWith('BinaryObject')) { this.must(e.attrs['mimeCode'], 'UBL-DT-06', e, 'The attachment needs a mimeCode'); this.must(e.attrs['filename'], 'UBL-DT-07', e, 'The attachment needs a filename'); }
    // ---- payment ----
    for (const p of this.named('PaymentMeans')) {
      const code = txt(p, 'PaymentMeansCode'), accounts = kids(p, 'PayeeFinancialAccount');
      this.must(code !== undefined, 'BR-49', p, 'The payment means code (BT-81) is missing');
      this.must(((code !== '30' && code !== '58') || kid(p, 'PayeeFinancialAccount/ID')), 'BR-61', p, 'A credit transfer needs the account number (BT-84)');
      if (code === '30' || code === '58') for (const a of accounts) this.must(has('ID', a), 'BR-50', a, 'The account number (BT-84) is missing');
      for (const n of kids(p, 'CardAccount/PrimaryAccountNumberID')) if ((txt(n) ?? '').length > 10) this.fail('BR-51', n, 'Only the last 4 to 6 digits of a card number should be shown', 'warning');
      this.must(count('PaymentID', p) <= 1, 'UBL-SR-26', p, 'Only one payment reference is allowed'); this.must(count('PaymentMeansCode', p) <= 1, 'UBL-SR-27', p, 'Only one code is allowed'); this.must(count('PaymentMandate/ID', p) <= 1, 'UBL-SR-28', p, 'Only one mandate reference is allowed');
      const branches = kids(p, 'PayeeFinancialAccount/FinancialInstitutionBranch');
      this.must(!branches.length || kids(p, 'PayeeFinancialAccount/FinancialInstitutionBranch/ID').length === 1, 'UBL-SR-58', p, 'The bank needs exactly one identifier (BIC)');
      this.must(!accounts.length || kids(p, 'PayeeFinancialAccount/ID').length === 1, 'UBL-SR-59', p, 'Exactly one account number is allowed in each PaymentMeans');
    }
    // ---- how often things may occur ----
    const most1: [string, number, string][] = [
      ['UBL-SR-01', count('ContractDocumentReference/ID'), 'contract reference'], ['UBL-SR-02', count('ReceiptDocumentReference/ID'), 'receiving advice'], ['UBL-SR-03', count('DespatchDocumentReference/ID'), 'despatch advice'],
      ['UBL-SR-04', kids(r, 'AdditionalDocumentReference').filter(d => kid(d, 'DocumentTypeCode')?.text === '130').flatMap(d => kids(d, 'ID')).length, 'invoiced object (type 130)'],
      ['UBL-SR-05', count('PaymentTerms/Note'), 'note with payment terms'], ['UBL-SR-08', count('InvoicePeriod'), 'invoice period'],
      ['UBL-SR-09', count('AccountingSupplierParty/Party/PartyLegalEntity/RegistrationName'), 'seller name'], ['UBL-SR-10', count('AccountingSupplierParty/Party/PartyName/Name'), 'seller trading name'], ['UBL-SR-11', count('AccountingSupplierParty/Party/PartyLegalEntity/CompanyID'), 'seller registration number'],
      ['UBL-SR-12', this.schemes('AccountingSupplierParty', true), 'seller VAT number'], ['UBL-SR-13', this.schemes('AccountingSupplierParty', false), 'seller tax registration'], ['UBL-SR-14', count('AccountingSupplierParty/Party/PartyLegalEntity/CompanyLegalForm'), 'seller legal information'],
      ['UBL-SR-15', count('AccountingCustomerParty/Party/PartyLegalEntity/RegistrationName'), 'buyer name'], ['UBL-SR-16', count('AccountingCustomerParty/Party/PartyIdentification/ID'), 'buyer identifier'], ['UBL-SR-17', count('AccountingCustomerParty/Party/PartyLegalEntity/CompanyID'), 'buyer registration number'],
      ['UBL-SR-18', this.schemes('AccountingCustomerParty', true), 'buyer VAT number'], ['UBL-SR-24', count('Delivery'), 'delivery'], ['UBL-SR-29', this.named('PartyIdentification').flatMap(p => kids(p, 'ID')).filter(i => (i.attrs['schemeID'] ?? '').toUpperCase() === 'SEPA').length, 'SEPA creditor identifier'],
      ['UBL-SR-39', count('ProjectReference/ID'), 'project reference'], ['UBL-SR-40', count('AccountingCustomerParty/Party/PartyName/Name'), 'buyer trading name'], ['UBL-SR-44', new Set(this.named('PaymentID').map(e => e.text)).size, 'different payment reference'],
      ['UBL-SR-45', count('PaymentMeans/PaymentDueDate'), 'payment due date'], ['UBL-SR-46', kids(r, 'PaymentMeans/PaymentMeansCode').filter(e => 'name' in e.attrs).length, 'payment means text'], ['UBL-SR-47', new Set(this.named('PaymentMeansCode').map(e => e.text)).size, 'different payment means code'],
      ['UBL-SR-49', count('InvoicePeriod/DescriptionCode'), 'VAT date code'], ['UBL-SR-54', count('PaymentMeans/CardAccount'), 'card'], ['UBL-SR-55', count('PaymentMeans/PaymentMandate'), 'direct debit mandate'], ['UBL-SR-56', count('OriginatorDocumentReference/ID'), 'tender or lot reference'],
      ['UBL-SR-57', Math.max(...['AccountingSupplierParty/Party', 'AccountingCustomerParty/Party', 'PayeeParty', 'TaxRepresentativeParty'].map(p => count(p + '/PartyLegalEntity'))), 'legal entity for each party'],
    ];
    for (const [rule, n, what] of most1) this.must(n <= 1, rule, r, `Only one ${what} is allowed, found ${n}`);
    for (const d of this.named('Delivery')) this.must(!kid(d, 'DeliveryParty') || count('DeliveryParty/PartyName/Name', d) === 1, 'UBL-SR-25', d, 'The party that receives the goods needs one name');
    for (const a of kids(r, 'Delivery/DeliveryLocation/Address')) this.must(kid(a, 'Country/IdentificationCode'), 'BR-57', a, 'The country of the delivery address (BT-80) is missing');
    this.allowances(); this.invoiceLines(); if (total) this.totals(total); this.breakdown(); this.vat(seller, buyer); this.codes();
    for (const e of this.all) if (e.name.endsWith('Amount') && !e.name.endsWith('PriceAmount') && !(e.parent?.name === 'AllowanceCharge' && e.parent.parent?.name === 'Price')) this.decimals('UBL-DT-01', e);
  }
  private schemes(party: string, vat: boolean): number { return kids(this.root, party + '/Party/PartyTaxScheme').filter(s => kids(s, 'TaxScheme/ID').some(i => (i.text.toUpperCase() === 'VAT') === vat)).flatMap(s => kids(s, 'CompanyID')).length; }
  private decimals(rule: string, e: El | undefined): void { if (e && (e.text.split('.')[1] ?? '').length > 2) this.fail(rule, e, `${e.name} may have two decimals at most, found "${e.text.trim()}"`); }

  private allowances(): void {
    const rules = (list: El[], a: [string, string, string, string?, string?, string?], c: [string, string, string, string?, string?, string?]): void => {
      for (const e of list) {
        const ch = this.charge(e); if (ch === null) continue;
        const [amount, reason, reason2, category, d1, d2] = ch ? c : a, what = ch ? 'charge' : 'allowance';
        this.must(kid(e, 'Amount'), amount, e, `The ${what} has no amount`);
        if (category) this.must(this.vatCategories(e).some(x => kid(x, 'ID')), category, e, `The ${what} needs a VAT category`);
        const why = kid(e, 'AllowanceChargeReason') || kid(e, 'AllowanceChargeReasonCode');
        this.must(why, reason, e, `The ${what} needs a reason or a reason code`); this.must(why, reason2, e, `The ${what} needs a reason or a reason code`);
        this.decimals(d1!, kid(e, 'Amount')); this.decimals(d2!, kid(e, 'BaseAmount'));
      }
    };
    rules(this.docAC, ['BR-31', 'BR-33', 'BR-CO-21', 'BR-32', 'BR-DEC-01', 'BR-DEC-02'], ['BR-36', 'BR-38', 'BR-CO-22', 'BR-37', 'BR-DEC-05', 'BR-DEC-06']);
    rules(this.named('InvoiceLine', 'CreditNoteLine').flatMap(l => kids(l, 'AllowanceCharge')), ['BR-41', 'BR-42', 'BR-CO-23', undefined, 'BR-DEC-24', 'BR-DEC-25'], ['BR-43', 'BR-44', 'BR-CO-24', undefined, 'BR-DEC-27', 'BR-DEC-28']);
    for (const e of this.named('AllowanceCharge')) { const ch = this.charge(e); if (ch !== null) this.must(kids(e, 'AllowanceChargeReason').length <= 1, ch ? 'UBL-SR-31' : 'UBL-SR-30', e, 'Only one reason is allowed'); }
  }

  private invoiceLines(): void {
    for (const l of this.lines) {
      const at = `Line ${txt(l, 'ID') || this.lines.indexOf(l) + 1}: `, q = kid(l, 'InvoicedQuantity') ?? kid(l, 'CreditedQuantity'), n = (p: string): number => kids(l, p).length;
      this.must(txt(l, 'ID'), 'BR-21', l, at + 'the line number (BT-126) is missing');
      this.must(q, 'BR-22', l, at + 'the quantity (BT-129) is missing');
      this.must(q && 'unitCode' in q.attrs, 'BR-23', l, at + 'the unit code of the quantity (BT-130) is missing, for example C62 for pieces');
      this.must(kid(l, 'LineExtensionAmount'), 'BR-24', l, at + 'the net amount (BT-131) is missing');
      this.must(txt(l, 'Item/Name'), 'BR-25', l, at + 'the item name (BT-153) is missing');
      this.must(n('Price/PriceAmount'), 'BR-26', l, at + 'the price (BT-146) is missing');
      const price = this.num(l, 'Price/PriceAmount'), gross = this.num(l, 'Price/AllowanceCharge/BaseAmount');
      this.must(price && price.v >= 0n, 'BR-27', l, at + (price ? 'the price must not be negative; use a negative quantity instead' : 'the price (BT-146) is missing'));
      this.must(!kid(l, 'Price/AllowanceCharge/BaseAmount') || (gross && gross.v >= 0n), 'BR-28', l, at + 'the gross price must not be negative');
      this.must(kids(l, 'Item/ClassifiedTaxCategory').some(c => this.isVat(c) && kid(c, 'ID')), 'BR-CO-04', l, at + 'the VAT category (BT-151) is missing');
      this.decimals('BR-DEC-23', kid(l, 'LineExtensionAmount'));
      for (const [rule, k, what] of [['UBL-SR-34', n('Note'), 'note'], ['UBL-SR-35', n('OrderLineReference/LineID'), 'order line reference'], ['UBL-SR-36', n('InvoicePeriod'), 'period'], ['UBL-SR-37', n('Price/AllowanceCharge/Amount'), 'price discount'], ['UBL-SR-50', n('Item/Description'), 'item description'], ['UBL-SR-52', n('DocumentReference'), 'document reference']] as const) this.must(k <= 1, rule, l, `${at}only one ${what} is allowed`);
      this.must(n('Item/ClassifiedTaxCategory') === 1, 'UBL-SR-48', l, at + 'exactly one VAT category is needed');
      for (const e of kids(l, 'Item/CommodityClassification/ItemClassificationCode')) this.must('listID' in e.attrs, 'BR-65', e, at + 'the classification code needs a listID');
      for (const e of kids(l, 'Item/StandardItemIdentification/ID')) this.must('schemeID' in e.attrs, 'BR-64', e, at + 'the standard item number needs a schemeID, for example 0160 for GTIN');
    }
    for (const e of this.named('AdditionalItemProperty')) this.must(kid(e, 'Name') && kid(e, 'Value'), 'BR-54', e, 'An item attribute needs a name and a value');
  }

  private totals(t: El): void {
    const v = (n: string): Dec | null => this.num(t, n), say = (x: Dec | null): string => x ? x.toString(2) : 'missing';
    for (const [rule, n, what] of [['BR-12', 'LineExtensionAmount', 'sum of the line amounts (BT-106)'], ['BR-13', 'TaxExclusiveAmount', 'total without VAT (BT-109)'], ['BR-14', 'TaxInclusiveAmount', 'total with VAT (BT-112)'], ['BR-15', 'PayableAmount', 'amount due (BT-115)']] as const) this.must(kid(t, n), rule, t, `The ${what} is missing`);
    const amounts = (els: El[], n: string): Dec => sum(els.map(e => this.num(e, n)).filter(x => x !== null));
    const net = v('LineExtensionAmount'), lineSum = amounts(this.named('InvoiceLine', 'CreditNoteLine'), 'LineExtensionAmount').roundUp();
    this.must(net?.eq(lineSum), 'BR-CO-10', t, `The sum of the line amounts is ${say(net)}, but the lines add up to ${lineSum.toString(2)}`);
    for (const [rule, n, ch, what] of [['BR-CO-11', 'AllowanceTotalAmount', false, 'allowances'], ['BR-CO-12', 'ChargeTotalAmount', true, 'charges']] as const) {
      const list = this.docAC.filter(a => this.charge(a) === ch), s = amounts(list, 'Amount').roundUp();
      this.must(v(n)?.eq(s) || (!kid(t, n) && !list.length), rule, t, `The sum of the ${what} is ${say(v(n))}, but they add up to ${s.toString(2)}`);
    }
    const zero = Dec.ZERO, excl = v('TaxExclusiveAmount'), wantExcl = net?.add(v('ChargeTotalAmount') ?? zero).sub(v('AllowanceTotalAmount') ?? zero).roundUp();
    this.must(excl && wantExcl?.eq(excl), 'BR-CO-13', t, `The total without VAT is ${say(excl)}, but lines plus charges minus allowances is ${say(wantExcl ?? null)}`);
    const pay = v('PayableAmount'), incl = v('TaxInclusiveAmount'), prepaid = v('PrepaidAmount'), rounding = v('PayableRoundingAmount');
    const want = incl?.sub(prepaid ?? zero).add(rounding ?? zero).roundUp();
    this.must(pay && want && (prepaid || rounding ? pay.roundUp() : pay).eq(want), 'BR-CO-16', t, `The amount due is ${say(pay)}, but total with VAT minus prepaid plus rounding is ${say(want ?? null)}`);
    for (const [rule, n] of [['BR-DEC-09', 'LineExtensionAmount'], ['BR-DEC-10', 'AllowanceTotalAmount'], ['BR-DEC-11', 'ChargeTotalAmount'], ['BR-DEC-12', 'TaxExclusiveAmount'], ['BR-DEC-14', 'TaxInclusiveAmount'], ['BR-DEC-16', 'PrepaidAmount'], ['BR-DEC-17', 'PayableRoundingAmount'], ['BR-DEC-18', 'PayableAmount']] as const) this.decimals(rule, kid(t, n));
  }

  /** VAT amount = base x rate, with the tolerance of less than 1 that the official rules give. */
  private near(tax: Dec, base: Dec, rate: Dec): boolean { const w = base.abs().mul(rate).mul(new Dec(1n, 2)).roundUp(), a = tax.abs(); return a.sub(ONE).cmp(w) < 0 && a.add(ONE).cmp(w) > 0; }

  private breakdown(): void {
    for (const t of kids(this.root, 'TaxTotal')) {
      const subs = kids(t, 'TaxSubtotal'); if (!subs.length) continue;
      const s = sum(subs.map(x => this.num(x, 'TaxAmount')).filter(x => x !== null)).roundUp(), a = this.num(t, 'TaxAmount');
      this.must(a?.eq(s), 'BR-CO-14', t, `The total VAT is ${a?.toString(2) ?? 'missing'}, but the breakdown adds up to ${s.toString(2)}`);
    }
    for (const s of this.named('TaxSubtotal')) {
      const cats = this.vatCategories(s), base = this.num(s, 'TaxableAmount'), tax = this.num(s, 'TaxAmount'), rateEl = cats.map(c => kid(c, 'Percent')).find(Boolean), rate = this.num(rateEl);
      this.must(kid(s, 'TaxableAmount'), 'BR-45', s, 'The taxable amount (BT-116) is missing'); this.must(kid(s, 'TaxAmount'), 'BR-46', s, 'The VAT amount (BT-117) is missing');
      this.must(cats.some(c => kid(c, 'ID')), 'BR-47', s, 'The VAT category (BT-118) is missing'); this.must(rateEl || cats.some(c => txt(c, 'ID') === 'O'), 'BR-48', s, 'The VAT rate (BT-119) is missing');
      const zeroTax = !!tax && tax.roundUp(0).isZero();
      const ok = !rateEl ? zeroTax : !rate ? false : rate.roundUp(0).isZero() ? zeroTax : !!tax && !!base && this.near(tax, base, rate);
      this.must(ok, 'BR-CO-17', s, rate && base ? `The VAT amount is ${tax?.toString(2) ?? 'missing'}, but ${base.toString(2)} x ${rate} % is ${base.mul(rate).mul(new Dec(1n, 2)).round().toString(2)}` : 'The VAT amount does not follow from taxable amount and rate');
      this.decimals('BR-DEC-19', kid(s, 'TaxableAmount')); this.decimals('BR-DEC-20', kid(s, 'TaxAmount'));
      this.must(kids(s, 'TaxCategory/TaxExemptionReason').length <= 1, 'UBL-SR-32', s, 'Only one exemption reason is allowed');
    }
  }

  private vat(seller: El | undefined, buyer: El | undefined): void {
    const r = this.root, id = (c: El): string => txt(c, 'ID') ?? '';
    const subCats = kids(r, 'TaxTotal/TaxSubtotal/TaxCategory'), breakdown = subCats.filter(c => this.isVat(c));
    const lineCats = this.named('ClassifiedTaxCategory'), acCats = this.named('AllowanceCharge').flatMap(a => kids(a, 'TaxCategory').map(c => ({ c, charge: this.charge(a) })));
    const rep = kids(r, 'TaxRepresentativeParty/PartyTaxScheme').some(s => this.isVat(s) && kid(s, 'CompanyID'));
    const vatOf = (p: El | undefined): boolean => kids(p, 'PartyTaxScheme').some(s => this.isVat(s) && kid(s, 'CompanyID'));
    const sellerAny = kids(seller, 'PartyTaxScheme/CompanyID').length > 0, sellerVat = vatOf(seller), buyerVat = vatOf(buyer), buyerLegal = kids(buyer, 'PartyLegalEntity/CompanyID').length > 0;
    for (const [code, k] of Object.entries(CATEGORIES)) {
      const R = `BR-${k.id}-`, name = `"${k.name}" (${code})`;
      const lines = lineCats.filter(c => id(c) === code && this.isVat(c)), sub = breakdown.filter(c => id(c) === code), acs = acCats.filter(a => id(a.c) === code && this.isVat(a.c));
      // -01: the category must appear in the breakdown
      if (k.kind === 'rate') {
        const strict = code !== 'S', used = strict ? lines.length + acs.length : lineCats.filter(c => id(c) === code).length + acCats.filter(a => id(a.c) === code).length, listed = strict ? sub.length : subCats.filter(c => id(c) === code).length;
        this.must((used > 0) === (listed > 0), R + '01', r, used ? `${name} is used, but missing in the VAT breakdown` : `${name} is in the VAT breakdown, but no line, allowance or charge uses it`);
      } else if (lines.length || this.named('TaxCategory').some(c => id(c) === code && this.isVat(c))) this.must(sub.length === 1, R + '01', r, `${name} must appear exactly once in the VAT breakdown, found ${sub.length}`);
      // -02 to -04: who must have which number
      const supplier = k.supplier === 'forbidden' ? !sellerVat && !rep && !buyerVat : (k.supplier === 'vat' ? sellerVat : sellerAny) || rep;
      const customer = !k.buyer || buyerVat || (k.buyer === 'vatOrLegal' && buyerLegal);
      const need = k.supplier === 'forbidden' ? `With ${name}, no VAT number of seller, buyer or tax representative is allowed` : `With ${name}, ${!supplier ? 'the seller (or its tax representative) needs a VAT or tax number' : `the buyer needs a VAT number${k.buyer === 'vatOrLegal' ? ' or registration number' : ''}`}`;
      const docOnly = code === 'O' ? kids(r, 'AllowanceCharge').flatMap(a => kids(a, 'TaxCategory').map(c => ({ c, charge: this.charge(a) }))).filter(a => id(a.c) === code && this.isVat(a.c)) : acs;
      if (lines.length) this.must(supplier && customer, R + '02', r, need);
      else if (code === 'S' && lineCats.some(c => id(c) === 'S')) this.fail(R + '02', r, 'The VAT category S needs the tax scheme VAT');
      if (docOnly.some(a => a.charge === false)) this.must(supplier && customer, R + '03', r, need);
      if (docOnly.some(a => a.charge === true)) this.must(supplier && customer, R + '04', r, need);
      // -05 to -07: the rate
      const rate = (c: El, rule: string): void => {
        const p = this.num(c, 'Percent');
        if (k.kind === 'none') this.must(!kid(c, 'Percent'), rule, c, `${name} must not have a VAT rate`);
        else if (k.kind === 'zero') this.must(p?.isZero(), rule, c, `${name} needs the VAT rate 0`);
        else this.must(p && (code === 'S' ? p.v > 0n : p.v >= 0n), rule, c, `${name} needs a VAT rate ${code === 'S' ? 'above 0' : 'of 0 or more'}`);
      };
      for (const c of lines) rate(c, R + '05');
      for (const a of acs) if (a.charge !== null) rate(a.c, R + (a.charge ? '07' : '06'));
      // -08 to -10: the breakdown
      for (const c of sub) {
        const s = c.parent!, base = this.num(s, 'TaxableAmount'), tax = this.num(s, 'TaxAmount'), pct = this.num(c, 'Percent');
        const same = (x: El): boolean => id(x) === code && (k.kind !== 'rate' || (!!pct && !!this.num(x, 'Percent')?.eq(pct)));
        const parts = [...this.lines.filter(l => kids(l, 'Item/ClassifiedTaxCategory').some(same)).map(l => this.num(l, 'LineExtensionAmount')), ...this.docAC.filter(a => kids(a, 'TaxCategory').some(same)).map(a => { const v = this.num(a, 'Amount'), ch = this.charge(a); return ch === null ? null : ch ? v : v?.neg() ?? null; })];
        const want = sum(parts.filter(x => x !== null)), label = k.kind === 'rate' ? `${name} at ${pct ?? '?'} %` : name;
        if (k.kind !== 'rate') this.must(this.lines.length && base?.eq(want), R + '08', s, `The taxable amount for ${label} is ${base?.toString(2) ?? 'missing'}, but lines, charges and allowances give ${want.toString(2)}`);
        else if (pct) this.must(this.lines.length && (code !== 'S' || parts.length) && base && base.sub(ONE).cmp(want) < 0 && base.add(ONE).cmp(want) > 0, R + '08', s, `The taxable amount for ${label} is ${base?.toString(2) ?? 'missing'}, but lines, charges and allowances give ${want.toString(2)}`);
        if (k.kind === 'rate') this.must(tax && base && pct && this.near(tax, base, pct), R + '09', s, `The VAT amount for ${label} must be taxable amount x rate`);
        else this.must(tax?.isZero(), R + '09', s, `The VAT amount for ${name} must be 0`);
        const reason = !!(kid(c, 'TaxExemptionReason') || kid(c, 'TaxExemptionReasonCode'));
        this.must(reason === k.reason, R + '10', c, k.reason ? `${name} needs an exemption reason or its code` : `${name} must not have an exemption reason`);
      }
      if (code === 'K' && sub.length) {
        const d = kid(r, 'Delivery'), country = kid(d, 'DeliveryLocation/Address/Country/IdentificationCode')?.text ?? '';
        this.must((kid(d, 'ActualDeliveryDate')?.text ?? '').length > 1 || kids(r, 'InvoicePeriod').some(p => p.children.length), 'BR-IC-11', r, `${name} needs the delivery date or the invoice period`);
        this.must(country.length > 1, 'BR-IC-12', r, `${name} needs the country of delivery (BT-80)`);
      }
      if (code === 'O' && sub.length) {
        const not = (list: El[]): boolean => !list.some(c => this.isVat(c) && kid(c, 'ID') && id(c) !== 'O');
        this.must(not(subCats), 'BR-O-11', r, `${name} cannot be mixed with other VAT categories in the breakdown`); this.must(not(lineCats), 'BR-O-12', r, `${name} cannot be mixed with lines of other VAT categories`);
        this.must(not(acCats.filter(a => a.charge === false).map(a => a.c)), 'BR-O-13', r, `${name} cannot be mixed with allowances of other VAT categories`); this.must(not(acCats.filter(a => a.charge === true).map(a => a.c)), 'BR-O-14', r, `${name} cannot be mixed with charges of other VAT categories`);
      }
    }
    // Italian split payment
    const cats = [...this.named('TaxCategory'), ...lineCats], raw = (list: El[], c: string): boolean => list.some(x => kids(x, 'ID').some(i => i.text === c));
    if (raw(cats, 'B')) this.must(!this.named('IdentificationCode').some(e => e.text !== 'IT'), 'BR-B-01', r, 'Split payment (B) is only for invoices within Italy');
    const top = [...subCats, ...this.docAC.flatMap(a => kids(a, 'TaxCategory')), ...lineCats];
    if (raw(top, 'B')) this.must(!raw(top, 'S'), 'BR-B-02', r, 'Split payment (B) cannot be mixed with standard rated (S)');
  }

  private codes(): void {
    const list = (rule: string, els: El[], set: ReadonlySet<string>, what: string, attr?: string, change = (s: string): string => s): void => {
      for (const e of els) { if (attr && !(attr in e.attrs)) continue; const v = (attr ? e.attrs[attr]! : e.text).trim().replace(/\s+/g, ' '); if ((v || attr) && !set.has(change(v))) this.fail(rule, e, `"${v.slice(0, 40)}" is not a valid ${what}`); else if (!v) this.fail(rule, e, `The ${what} is empty`); }
    };
    const at = (parent: string, name: string): El[] => this.named(name).filter(e => e.parent?.name === parent);
    list('BR-CL-01', this.named('InvoiceTypeCode'), CODES.invoiceTypes, 'type code for an invoice'); list('BR-CL-01', this.named('CreditNoteTypeCode'), CODES.creditNoteTypes, 'type code for a credit note');
    const amounts = this.named('Amount', 'BaseAmount', 'PriceAmount', 'TaxAmount', 'TaxableAmount', 'LineExtensionAmount', 'TaxExclusiveAmount', 'TaxInclusiveAmount', 'AllowanceTotalAmount', 'ChargeTotalAmount', 'PrepaidAmount', 'PayableRoundingAmount', 'PayableAmount');
    for (const e of amounts) if (!CODES.currencies.has((e.attrs['currencyID'] ?? '').trim())) this.fail('BR-CL-03', e, e.attrs['currencyID'] === undefined ? 'The attribute currencyID is missing' : `"${e.attrs['currencyID']}" is not a currency code`);
    list('BR-CL-04', this.named('DocumentCurrencyCode'), CODES.currencies, 'currency code'); list('BR-CL-05', this.named('TaxCurrencyCode'), CODES.currencies, 'currency code');
    list('BR-CL-06', at('InvoicePeriod', 'DescriptionCode'), new Set(['3', '35', '432']), 'code for the VAT date (3, 35 or 432)');
    list('BR-CL-07', this.named('AdditionalDocumentReference', 'DocumentReference').filter(d => kid(d, 'DocumentTypeCode')?.text === '130').flatMap(d => kids(d, 'ID')), CODES.referenceSchemes, 'scheme for the invoiced object', 'schemeID');
    for (const e of kids(this.root, 'Note')) { const m = /#([^#]*)#/.exec(e.text); if (m && m[1]!.length === 3 && !CODES.noteSubjects.has(m[1]!)) this.fail('BR-CL-08', e, `"${m[1]}" is not a subject code for a note`); }
    list('BR-CL-10', at('PartyIdentification', 'ID').filter(e => !(e.attrs['schemeID'] === 'SEPA' && ['AccountingSupplierParty', 'PayeeParty'].some(n => e.parent?.parent?.name === n || e.parent?.parent?.parent?.name === n))), CODES.identifierSchemes, 'identifier scheme (ISO 6523)', 'schemeID');
    list('BR-CL-11', at('PartyLegalEntity', 'CompanyID'), CODES.identifierSchemes, 'identifier scheme (ISO 6523)', 'schemeID');
    list('BR-CL-13', at('CommodityClassification', 'ItemClassificationCode'), CODES.classificationLists, 'list of item classifications', 'listID');
    list('BR-CL-14', at('Country', 'IdentificationCode'), CODES.countries, 'country code'); list('BR-CL-15', at('OriginCountry', 'IdentificationCode'), CODES.countries, 'country code');
    list('BR-CL-16', at('PaymentMeans', 'PaymentMeansCode'), CODES.paymentMeans, 'payment means code');
    const vat = new Set(['AE', 'L', 'M', 'E', 'S', 'Z', 'G', 'O', 'K', 'B']); list('BR-CL-17', at('TaxCategory', 'ID'), vat, 'VAT category'); list('BR-CL-18', at('ClassifiedTaxCategory', 'ID'), vat, 'VAT category');
    list('BR-CL-19', at('AllowanceCharge', 'AllowanceChargeReasonCode').filter(e => this.charge(e.parent!) === false), CODES.allowanceReasons, 'reason code for an allowance'); list('BR-CL-20', at('AllowanceCharge', 'AllowanceChargeReasonCode').filter(e => this.charge(e.parent!) === true), CODES.chargeReasons, 'reason code for a charge');
    list('BR-CL-21', at('StandardItemIdentification', 'ID'), CODES.identifierSchemes, 'identifier scheme (ISO 6523)', 'schemeID'); list('BR-CL-22', this.named('TaxExemptionReasonCode'), CODES.exemptionReasons, 'exemption reason code (VATEX)', undefined, s => s.toUpperCase());
    list('BR-CL-23', this.named('InvoicedQuantity', 'BaseQuantity', 'CreditedQuantity'), CODES.units, 'unit code', 'unitCode');
    list('BR-CL-24', this.named('EmbeddedDocumentBinaryObject'), MIME, 'file type for an attachment (PDF, PNG, JPEG, CSV, XLSX or ODS)', 'mimeCode');
    list('BR-CL-25', this.named('EndpointID'), CODES.endpointSchemes, 'scheme for an electronic address', 'schemeID'); list('BR-CL-26', at('DeliveryLocation', 'ID'), CODES.identifierSchemes, 'identifier scheme (ISO 6523)', 'schemeID');
  }

  peppol(): void {
    const { root: r } = this, X = 'PEPPOL-EN16931-', at = (parent: string, name: string): El[] => this.named(name).filter(e => e.parent?.name === parent);
    const seller = kid(r, 'AccountingSupplierParty/Party'), buyer = kid(r, 'AccountingCustomerParty/Party');
    for (const e of this.all) if (!e.children.length && !e.text.trim()) this.fail(X + 'R008', e, 'Empty elements are not allowed; leave the element out');
    const profile = txt(r, 'ProfileID') ?? '', known = ['urn:fdc:peppol.eu:2017:poacc:billing:01:1.0', 'urn:peppol:france:billing:regulated', 'urn:peppol:france:billing:non-regulated', 'urn:peppol:bis:billing_with_response'].includes(profile);
    this.must(kid(r, 'ProfileID'), X + 'R001', r, 'The business process (ProfileID, BT-23) is missing');
    this.must(known, X + 'R007', r, 'The business process (ProfileID) must be urn:fdc:peppol.eu:2017:poacc:billing:01:1.0');
    const postal = (p: El | undefined): string => (txt(p, 'PostalAddress/Country/IdentificationCode') ?? '').toUpperCase();
    const vatNo = (p: El | undefined): string => (kids(p, 'PartyTaxScheme').filter(s => kids(s, 'TaxScheme/ID').some(i => i.text === 'VAT')).map(s => kid(s, 'CompanyID')?.text.slice(0, 2).trim().toUpperCase()).find(x => x !== undefined)) ?? '';
    const sc = vatNo(seller) || vatNo(kid(r, 'TaxRepresentativeParty')) || postal(seller), bc = vatNo(buyer) || postal(buyer), german = postal(seller) === 'DE' && postal(buyer) === 'DE';
    this.must(kids(r, 'Note').length <= 1 || german, X + 'R002', r, 'Only one note is allowed, except between German parties');
    this.must(kid(r, 'BuyerReference') || kid(r, 'OrderReference/ID'), X + 'R003', r, 'A buyer reference (BT-10) or an order number (BT-13) is needed');
    const custom = txt(r, 'CustomizationID') ?? '';
    this.must(custom.startsWith('urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0') && !custom.includes('::'), X + 'R004', r, 'CustomizationID must be urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0');
    const cur = txt(r, 'DocumentCurrencyCode'), taxCur = txt(r, 'TaxCurrencyCode'), totals = kids(r, 'TaxTotal');
    this.must(totals.filter(t => kid(t, 'TaxSubtotal')).length === 1, X + 'R053', r, 'Exactly one TaxTotal with a breakdown is needed');
    this.must(totals.filter(t => !kid(t, 'TaxSubtotal')).length === (taxCur !== undefined ? 1 : 0), X + 'R054', r, taxCur !== undefined ? 'One TaxTotal without a breakdown is needed for the accounting currency' : 'A TaxTotal without a breakdown is only allowed together with TaxCurrencyCode');
    if (taxCur !== undefined) {
      const sign = (c: string | undefined, f: (v: bigint) => boolean): boolean => kids(r, 'TaxTotal/TaxAmount').some(e => e.attrs['currencyID'] === c && f(this.num(e)?.v ?? 0n));
      this.must((sign(taxCur, v => v <= 0n) && sign(cur, v => v <= 0n)) || (sign(taxCur, v => v >= 0n) && sign(cur, v => v >= 0n)), X + 'R055', r, 'The VAT totals in both currencies must have the same sign');
      this.must(taxCur !== (cur ?? ''), X + 'R005', kid(r, 'TaxCurrencyCode')!, 'The accounting currency must differ from the invoice currency; leave it out if both are the same');
    }
    for (const p of kids(r, 'AccountingCustomerParty/Party')) this.must(kid(p, 'EndpointID'), X + 'R010', p, "The buyer's electronic address (EndpointID, BT-49) is missing");
    for (const p of kids(r, 'AccountingSupplierParty/Party')) this.must(kid(p, 'EndpointID'), X + 'R020', p, "The seller's electronic address (EndpointID, BT-34) is missing");
    if (this.credit) this.must(kids(r, 'AdditionalDocumentReference').filter(d => kid(d, 'DocumentTypeCode')?.text === '50').length <= 1, X + 'R080', r, 'Only one project reference (type 50) is allowed');
    for (const a of [...this.docAC, ...this.lines.flatMap(l => kids(l, 'AllowanceCharge'))]) {
      const pct = kid(a, 'MultiplierFactorNumeric'), base = kid(a, 'BaseAmount');
      if (pct && !base) this.fail(X + 'R041', a, 'A percentage needs its base amount'); else if (!pct && base) this.fail(X + 'R042', a, 'A base amount needs its percentage');
      else {
        const p = this.num(pct), b = this.num(base), v = kid(a, 'Amount') ? this.num(a, 'Amount') : Dec.ZERO;
        if (p && b && v) { const w = b.mul(p).mul(new Dec(1n, 2)); this.must(v.sub(w).abs().cmp(SLACK) <= 0, X + 'R040', a, `The amount is ${v.toString(2)}, but ${b.toString(2)} x ${p} % is ${w.round().toString(2)}`); }
        this.must(['true', 'false'].includes(txt(a, 'ChargeIndicator') ?? ''), X + 'R043', a, 'ChargeIndicator must be true or false');
      }
    }
    for (const p of this.named('PaymentMeans')) if (['49', '59'].includes(txt(p, 'PaymentMeansCode') ?? '')) this.must(kid(p, 'PaymentMandate/ID'), X + 'R061', p, 'A direct debit needs the mandate reference (BT-89)');
    for (const e of this.named('Amount', 'BaseAmount', 'PriceAmount', 'TaxAmount', 'TaxableAmount', 'LineExtensionAmount', 'TaxExclusiveAmount', 'TaxInclusiveAmount', 'AllowanceTotalAmount', 'ChargeTotalAmount', 'PrepaidAmount', 'PayableRoundingAmount', 'PayableAmount')) {
      if (!CODES.peppolCurrencies.has(e.attrs['currencyID'] ?? '')) this.fail(X + 'CL007', e, `"${e.attrs['currencyID'] ?? ''}" is not a currency code`);
      if (e.name === 'TaxAmount' && e.parent?.name === 'TaxTotal' && !kid(e.parent, 'TaxSubtotal')) continue;
      if (e.name === 'TaxAmount' && !['TaxTotal', 'TaxSubtotal'].includes(e.parent?.name ?? '')) continue;
      this.must(e.attrs['currencyID'] !== undefined && e.attrs['currencyID'] === kid(r, 'DocumentCurrencyCode')?.text, X + 'R051', e, `All amounts must be in the invoice currency ${cur ?? ''}`);
    }
    const inside = (kind: 'StartDate' | 'EndDate', rule: string): void => {
      const d = txt(r, 'InvoicePeriod/' + kind); if (!d || !xsDate(d)) return;
      for (const e of this.lines.flatMap(l => kids(l, 'InvoicePeriod/' + kind))) { const x = e.text.trim(); if (xsDate(x)) this.must(kind === 'StartDate' ? x >= d : x <= d, X + rule, e, `The period of the line must lie within the invoice period (${kind === 'StartDate' ? 'from' : 'to'} ${d})`); }
    };
    inside('StartDate', 'R110'); inside('EndDate', 'R111');
    for (const l of this.lines) {
      const name = `Line ${txt(l, 'ID') ?? '?'}: `, one = ONE, get = (p: string, d: Dec): Dec | null => kid(l, p) ? this.num(l, p) : d;
      const amount = get('LineExtensionAmount', Dec.ZERO), q = get(this.credit ? 'CreditedQuantity' : 'InvoicedQuantity', one), price = get('Price/PriceAmount', Dec.ZERO); let per = get('Price/BaseQuantity', one); if (per?.isZero()) per = one;
      const part = (ch: boolean): Dec => sum(kids(l, 'AllowanceCharge').filter(a => txt(a, 'ChargeIndicator') === String(ch)).map(a => this.num(a, 'Amount')).filter(x => x !== null)).roundUp();
      if (amount && q && price && per) { const w = q.mul(price.div(per)).add(part(true)).sub(part(false)); this.must(amount.sub(w).abs().cmp(SLACK) <= 0, X + 'R120', l, `${name}the net amount is ${amount.toString(2)}, but quantity x price plus charges minus allowances is ${w.round().toString(2)}`); }
      const bq = kid(l, 'Price/BaseQuantity'), bv = this.num(bq); if (bq) this.must(bv && bv.v > 0n, X + 'R121', l, name + 'the price base quantity must be above 0');
      this.must(kids(l, 'DocumentReference').length <= 1, X + 'R100', l, name + 'only one invoiced object is allowed');
      this.must(!kid(l, 'DocumentReference') || kids(l, 'DocumentReference/DocumentTypeCode').some(e => e.text === '130'), X + 'R101', l, name + 'a document reference must have the type 130');
    }
    for (const a of this.named('Price').flatMap(p => kids(p, 'AllowanceCharge'))) {
      this.must(txt(a, 'ChargeIndicator') === 'false', X + 'R044', a, 'A price can only have a discount, not a charge');
      const b = kid(a, 'BaseAmount'), g = this.num(b), d = this.num(a, 'Amount'), p = this.num(a.parent, 'PriceAmount'); if (b) this.must(g && d && p?.eq(g.sub(d)), X + 'R046', a, 'The net price must be the gross price minus the discount');
    }
    for (const b of at('Price', 'BaseQuantity')) if ('unitCode' in b.attrs) { const l = b.parent!.parent, any = kid(l, 'InvoicedQuantity') ?? kid(l, 'CreditedQuantity'), q = kid(l, this.credit ? 'CreditedQuantity' : 'InvoicedQuantity'); if (any) this.must(b.attrs['unitCode'] === q?.attrs['unitCode'], X + 'R130', b, 'The price must use the same unit as the quantity'); }
    // identifiers with check digits
    const C = 'PEPPOL-COMMON-';
    for (const e of [...this.named('EndpointID', 'CompanyID'), ...at('PartyIdentification', 'ID')]) {
      const s = ID_CHECKS[e.attrs['schemeID'] ?? '']; if (s && !s[2](/^(R042|R052|R053)$/.test(s[0]) ? e.text : txt(e)!)) this.fail(C + s[0], e, `"${txt(e)}" is not a valid ${s[1]}`, s[3] ? 'warning' : 'error');
      if (e.name === 'EndpointID' && e.attrs['schemeID'] === '9907' && !cf(txt(e)!)) this.fail(C + 'R046', e, 'This is not a valid Italian Codice Fiscale', 'warning');
      if (e.name === 'CompanyID' && e.parent?.name === 'PartyTaxScheme' && txt(e.parent, 'TaxScheme/ID') === 'VAT' && !s) {
        const v = txt(e)!, V = v.toUpperCase();
        if (V.startsWith('BE') && !belgian(V.slice(2))) this.fail(C + 'R062', e, `"${v}" is not a valid Belgian VAT number`, 'warning');
        if (V.startsWith('LU') && !(/^LU\d{8}$/.test(V) && +V.slice(2, 8) % 89 === +V.slice(8))) this.fail(C + 'R058', e, `"${v}" is not a valid Luxembourg VAT number`, 'warning');
        if (v.startsWith('NL') && !/^NL\d{9}B\d\d$/.test(v)) this.fail(C + 'R056-2', e, `"${v}" is not a valid Dutch VAT number (NL, 9 digits, B, 2 digits)`);
      }
    }
    // code lists and dates
    const code = (rule: string, els: El[], ok: (v: string, e: El) => boolean, what: string): void => { for (const e of els) if (!ok(txt(e) ?? '', e)) this.fail(X + rule, e, `"${txt(e)}" is not allowed: ${what}`); };
    for (const e of this.named('EmbeddedDocumentBinaryObject')) if ('mimeCode' in e.attrs && !MIME.has(e.attrs['mimeCode']!)) this.fail(X + 'CL001', e, `File type "${e.attrs['mimeCode']}" is not allowed; use PDF, PNG, JPEG, CSV, XLSX or ODS`);
    const reasons = at('AllowanceCharge', 'AllowanceChargeReasonCode'), ind = (e: El): string => kid(e.parent!, 'ChargeIndicator')?.text ?? '';
    code('CL002', reasons.filter(e => ind(e) === 'false'), v => CODES.allowanceReasons.has(v), 'not a reason code for an allowance'); code('CL003', reasons.filter(e => ind(e) === 'true'), v => CODES.chargeReasons.has(v), 'not a reason code for a charge');
    code('CL006', at('InvoicePeriod', 'DescriptionCode'), v => ['3', '35', '432'].includes(v), 'use 3, 35 or 432');
    for (const e of this.named('EndpointID')) if ('schemeID' in e.attrs && !CODES.peppolEndpointSchemes.has(e.attrs['schemeID']!)) this.fail(X + 'CL008', e, `"${e.attrs['schemeID']}" is not a scheme for electronic addresses in Peppol`);
    if (known) {
      code('P0100', this.named('InvoiceTypeCode'), v => INVOICE_TYPES.has(v), 'not a type code for invoices in Peppol'); code('P0101', this.named('CreditNoteTypeCode'), v => ['381', '396', '81', '83', '532'].includes(v), 'not a type code for credit notes in Peppol');
    }
    code('P0112', this.named('InvoiceTypeCode'), v => !['326', '384', '389'].includes(v) || german || (v === '384' && sc === 'SK' && bc === 'SK'), '326, 384 and 389 are only for invoices between German parties (384 also between Slovak ones)');
    for (const e of this.named('IssueDate', 'DueDate', 'TaxPointDate', 'StartDate', 'EndDate', 'ActualDeliveryDate')) this.must(isDate(e.text), X + 'F001', e, 'A date must have the form YYYY-MM-DD, without time zone or spaces');
    const VATEX: Record<string, [string, string]> = { G: ['P0104', 'G'], O: ['P0105', 'O'], IC: ['P0106', 'K'], AE: ['P0107', 'AE'], D: ['P0108', 'E'], F: ['P0109', 'E'], I: ['P0110', 'E'], J: ['P0111', 'E'] };
    for (const c of this.named('TaxCategory')) { const k = /^VATEX-EU-([A-Z]+)$/.exec((kid(c, 'TaxExemptionReasonCode')?.text ?? '').toUpperCase()), v = k && VATEX[k[1]!]; if (v) this.must(txt(c, 'ID') === v[1], X + v[0], c, `The exemption code ${k[0]} belongs to the VAT category ${v[1]}`); }
    for (const [parent, name, inv, cn] of ONCE) {
      const rule = this.credit ? cn : inv; if (!rule) continue;
      const kind = this.credit ? 'CreditNote' : 'Invoice', real = name === '*TypeCode' ? kind + 'TypeCode' : name === '*Quantity' ? (this.credit ? 'CreditedQuantity' : 'InvoicedQuantity') : name;
      for (const p of parent ? kids(r, parent.replace('*Line', kind + 'Line')) : [r]) { const n = kids(p, real).length; if (n !== 1) this.fail(X + 'R' + rule, p, `${real} must occur exactly once here, found ${n}`); }
    }
    // Slovak rules (all are warnings)
    if (postal(seller) === 'SK' && postal(buyer) === 'SK') for (const [p, base, who] of [[seller, 2, 'seller'], [buyer, 5, 'buyer']] as const) for (const a of kids(p, 'PostalAddress')) ['StreetName', 'CityName', 'PostalZone'].forEach((n, i) => { if (!kid(a, n)) this.fail(`SK-R-00${base + i}`, a, `Slovak invoices should give the ${['street', 'city', 'postal code'][i]} of the ${who}`, 'warning'); });
    if (!this.credit && sc === 'SK' && bc === 'SK' && txt(r, 'InvoiceTypeCode') === '384' && !kid(r, 'BillingReference')) this.fail('SK-R-001', r, 'A Slovak corrective invoice (384) should name the preceding invoice', 'warning');
  }
}
const MIME = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.oasis.opendocument.spreadsheet']);
const INVOICE_TYPES = new Set('71 80 82 84 102 218 219 326 331 380 382 383 384 386 388 389 393 395 553 575 623 780 817 870 875 876 877'.split(' '));
