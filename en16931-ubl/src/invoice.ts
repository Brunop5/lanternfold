import { Dec, sum } from './decimal.ts';
import { CAC, CBC, SCHEMA } from './schema.ts';
import { type El, escapeXml, kid, kids, parseXml, txt, type XmlLimits } from './xml.ts';

/** Amounts, quantities and rates: strings such as "19.90" are exact; numbers are accepted for convenience. */
export type Num = string | number;
export type VatCategory = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O' | 'L' | 'M' | 'B';
export interface Id { id: string; scheme?: string }
export interface Address { street?: string; street2?: string; line3?: string; city?: string; zip?: string; region?: string; /** ISO 3166, e.g. SK */ country: string }
export interface Party {
  name: string; tradingName?: string;
  /** Electronic address, for Peppol e.g. { scheme: '0245', id: '...' } */ endpoint?: Id;
  ids?: Id[]; /** Registration number */ legalId?: Id; /** VAT number with country code */ vatId?: string; /** Local tax number */ taxId?: string; legalInfo?: string;
  address: Address; contact?: { name?: string; phone?: string; email?: string };
}
export interface Vat { category: VatCategory; /** percent; not for category O */ rate?: Num }
export interface AllowanceCharge { amount?: Num; /** percent of `base`; `amount` is then worked out */ percent?: Num; base?: Num; reason?: string; reasonCode?: string }
export interface DocAllowanceCharge extends AllowanceCharge { vat: Vat }
export interface Period { start?: string; end?: string }
export interface Line {
  /** Default: 1, 2, 3 ... */ id?: string; note?: string; name: string; description?: string;
  quantity: Num; /** UN/ECE code, default C62 (piece) */ unit?: string; /** Net price */ price: Num; /** Price is for this quantity, default 1 */ priceQuantity?: Num;
  /** Price before discount; `price` is what is left */ grossPrice?: Num;
  vat: Vat; allowances?: AllowanceCharge[]; charges?: AllowanceCharge[]; period?: Period; orderLine?: string; accountingCost?: string; /** Invoiced object */ object?: Id;
  sellerItemId?: string; buyerItemId?: string; standardItemId?: Id; classifications?: { code: string; list: string; listVersion?: string }[]; originCountry?: string; attributes?: { name: string; value: string }[];
  /** Set by calculate() and parseInvoice() */ netAmount?: string;
}
export interface Payment { /** UNTDID 4461, e.g. 30 transfer, 58 SEPA transfer, 59 SEPA debit */ meansCode: string; meansText?: string; reference?: string; iban?: string; accountName?: string; bic?: string; mandate?: string; debitedIban?: string; card?: { number: string; network: string; holder?: string } }
export interface Attachment { id: string; description?: string; url?: string; mimeCode?: string; filename?: string; /** Base64 */ content?: string }
export interface VatBreakdown { category: VatCategory; rate?: string; taxable: string; tax: string; reason?: string; reasonCode?: string }
export interface Totals { lines: string; allowances: string; charges: string; withoutVat: string; vat: string; withVat: string; prepaid: string; rounding: string; payable: string }
export interface Invoice {
  kind?: 'invoice' | 'creditNote'; /** Default 380 or 381 */ typeCode?: string; number: string; /** YYYY-MM-DD */ issueDate: string; dueDate?: string; taxPointDate?: string; /** 3, 35 or 432 */ taxPointCode?: string;
  /** Default EUR */ currency?: string; /** VAT total in the currency of the accounts */ taxCurrency?: { currency: string; vatTotal: Num };
  notes?: string[]; buyerReference?: string; accountingCost?: string; orderReference?: string; salesOrderReference?: string; contractReference?: string; projectReference?: string; despatchReference?: string; receiptReference?: string; tenderReference?: string; /** Invoiced object */ object?: Id;
  precedingInvoices?: { number: string; date?: string }[]; attachments?: Attachment[]; period?: Period;
  seller: Party; buyer: Party; payee?: { name: string; id?: Id; legalId?: Id }; taxRepresentative?: { name: string; vatId: string; address: Address };
  delivery?: { date?: string; name?: string; locationId?: Id; address?: Address };
  payment?: Payment[]; paymentTerms?: string; /** SEPA creditor identifier */ creditorId?: string;
  lines: Line[]; allowances?: DocAllowanceCharge[]; charges?: DocAllowanceCharge[]; prepaid?: Num; rounding?: Num;
  /** Reasons for categories without VAT. Defaults exist for AE, K, G and O; E needs one from you. */
  exemptions?: Partial<Record<VatCategory, { reason?: string; reasonCode?: string }>>;
  /** Default: Peppol BIS Billing 3.0 */ customizationId?: string; profileId?: string;
}
export interface CalculatedInvoice extends Invoice { totals: Totals; vatBreakdown: VatBreakdown[] }

export const PEPPOL_CUSTOMIZATION = 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
export const PEPPOL_PROFILE = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';
const DEFAULT_REASON: Partial<Record<VatCategory, { reason: string; reasonCode: string }>> = {
  AE: { reason: 'Reverse charge', reasonCode: 'VATEX-EU-AE' }, K: { reason: 'Intra-community supply', reasonCode: 'VATEX-EU-IC' }, G: { reason: 'Export outside the EU', reasonCode: 'VATEX-EU-G' }, O: { reason: 'Not subject to VAT', reasonCode: 'VATEX-EU-O' },
};
const CENT = new Dec(1n, 2);
const money = (d: Dec): string => d.round(2).toString(2);

/** Works out amounts, VAT breakdown and totals. The input is not changed.
 *  Every line amount is rounded to cents, VAT once for each category and rate, half away from zero. */
export function calculate(input: Invoice): CalculatedInvoice {
  if (!input.lines?.length) throw new TypeError('lines: an invoice needs at least one line');
  const ac = <T extends AllowanceCharge>(a: T, name: string): T & { amount: string } => {
    let amount: Dec;
    if (a.percent !== undefined) {
      if (a.base === undefined) throw new TypeError(`${name}: percent needs base`);
      amount = Dec.from(a.base, name + '.base').mul(Dec.from(a.percent, name + '.percent')).mul(CENT).round();
      if (a.amount !== undefined && !Dec.from(a.amount, name + '.amount').eq(amount)) throw new TypeError(`${name}: amount ${a.amount} does not match ${a.percent} % of ${a.base} = ${money(amount)}`);
    } else {
      if (a.amount === undefined) throw new TypeError(`${name}: amount or percent is missing`);
      amount = cents(a.amount, name + '.amount');
    }
    if (!a.reason && !a.reasonCode) throw new TypeError(`${name}: reason or reasonCode is missing`);
    return { ...a, amount: money(amount) };
  };
  const cents = (x: Num, name: string): Dec => { const d = Dec.from(x, name); if (!d.eq(d.round())) throw new TypeError(`${name}: ${x} has more than two decimals`); return d; };
  const total = (l?: { amount: string }[]): Dec => sum((l ?? []).map(a => Dec.from(a.amount)));
  const groups = new Map<string, { category: VatCategory; rate?: string; base: Dec }>();
  const book = (v: Vat, d: Dec, name: string): void => {
    if (!v?.category) throw new TypeError(`${name}: vat.category is missing`);
    const none = v.category === 'O';
    if (none && v.rate !== undefined) throw new TypeError(`${name}: category O has no rate`);
    if (!none && v.rate === undefined && ['S', 'L', 'M', 'B'].includes(v.category)) throw new TypeError(`${name}: vat.rate is missing`);
    const r = none ? undefined : Dec.from(v.rate ?? 0, name + '.vat.rate').toString(), key = v.category + '|' + (r ?? '');
    if (r !== undefined && r !== '0' && ['Z', 'E', 'AE', 'K', 'G'].includes(v.category)) throw new TypeError(`${name}: category ${v.category} needs the rate 0`);
    const g = groups.get(key) ?? { category: v.category, ...(r === undefined ? {} : { rate: r }), base: Dec.ZERO };
    g.base = g.base.add(d); groups.set(key, g);
  };
  const lines = input.lines.map((l, i) => {
    const n = `lines[${i}]`, price = Dec.from(l.price, n + '.price'), per = Dec.from(l.priceQuantity ?? 1, n + '.priceQuantity');
    if (price.v < 0n) throw new TypeError(`${n}: price must not be negative; use a negative quantity`);
    if (per.v <= 0n) throw new TypeError(`${n}: priceQuantity must be above 0`);
    const allowances = l.allowances?.map((a, k) => ac(a, `${n}.allowances[${k}]`)), charges = l.charges?.map((a, k) => ac(a, `${n}.charges[${k}]`));
    const net = Dec.from(l.quantity, n + '.quantity').mul(price).div(per).round().add(total(charges)).sub(total(allowances));
    book(l.vat, net, n);
    return { ...l, id: l.id ?? String(i + 1), ...(allowances && { allowances }), ...(charges && { charges }), netAmount: money(net) };
  });
  const ids = lines.map(l => l.id), twice = ids.find((x, i) => ids.indexOf(x) !== i); if (twice !== undefined) throw new TypeError(`lines: the id ${twice} is used twice`);
  const allowances = input.allowances?.map((a, k) => ac(a, `allowances[${k}]`)), charges = input.charges?.map((a, k) => ac(a, `charges[${k}]`));
  allowances?.forEach((a, k) => book(a.vat, Dec.from(a.amount).neg(), `allowances[${k}]`)); charges?.forEach((a, k) => book(a.vat, Dec.from(a.amount), `charges[${k}]`));
  const vatBreakdown = [...groups.values()].map(g => {
    const why = ['E', 'AE', 'K', 'G', 'O'].includes(g.category) ? input.exemptions?.[g.category] ?? DEFAULT_REASON[g.category] : undefined;
    if (g.category === 'E' && !why?.reason && !why?.reasonCode) throw new TypeError('exemptions.E: category E (exempt) needs a reason or reasonCode');
    return { category: g.category, ...(g.rate !== undefined && { rate: g.rate }), taxable: money(g.base), tax: money(g.base.mul(Dec.from(g.rate ?? 0)).mul(CENT)), ...why };
  });
  const net = sum(lines.map(l => Dec.from(l.netAmount))), less = total(allowances), more = total(charges), excl = net.sub(less).add(more), vat = sum(vatBreakdown.map(b => Dec.from(b.tax))), incl = excl.add(vat);
  const prepaid = cents(input.prepaid ?? 0, 'prepaid'), rounding = cents(input.rounding ?? 0, 'rounding');
  return { ...input, lines, ...(allowances && { allowances }), ...(charges && { charges }), vatBreakdown,
    totals: { lines: money(net), allowances: money(less), charges: money(more), withoutVat: money(excl), vat: money(vat), withVat: money(incl), prepaid: money(prepaid), rounding: money(rounding), payable: money(incl.sub(prepaid).add(rounding)) } };
}

interface Kids { [name: string]: Node | Node[] | undefined }
interface Leaf { t: string; a?: Record<string, string | undefined> }
type Node = Leaf | Kids;
const isLeaf = (n: Node): n is Leaf => typeof (n as Leaf).t === 'string';
const leaf = (t: string | undefined | null, a?: Record<string, string | undefined>): Leaf | undefined => t === undefined || t === null || t.trim() === '' ? undefined : a ? { t, a } : { t };
const idLeaf = (i: Id | undefined, attr = 'schemeID'): Leaf | undefined => i && leaf(i.id, { [attr]: i.scheme });

function write(name: string, n: Node, pad: string, root = ''): string {
  if (isLeaf(n)) return `${pad}<cbc:${name}${Object.entries(n.a ?? {}).map(([k, v]) => v === undefined ? '' : ` ${k}="${escapeXml(v)}"`).join('')}>${escapeXml(n.t)}</cbc:${name}>\n`;
  const order = SCHEMA.get(name)!, body = Object.entries(n).filter(([, v]) => v !== undefined)
    .map(([k, v]) => { const o = order.get(k); if (!o) throw new Error(`Internal: ${k} in ${name}`); return [o.order, k, Array.isArray(v) ? v : [v]] as [number, string, Node[]]; })
    .sort((a, b) => a[0] - b[0]).map(([, k, v]) => v.map(x => write(k, x, pad + '  ')).join('')).join('');
  if (!body) return '';
  return root ? `<${name}${root}>\n${body}</${name}>\n` : `${pad}<cac:${name}>\n${body}${pad}</cac:${name}>\n`;
}
const VAT = { ID: { t: 'VAT' } };

/** Writes a UBL 2.1 Invoice or CreditNote. Amounts are calculated first. Call validate() on the result before sending. */
export function toUBL(input: Invoice): string {
  const inv = calculate(input), credit = inv.kind === 'creditNote', cur = inv.currency ?? 'EUR';
  const amt = (v: string, c = cur): Leaf => ({ t: v, a: { currencyID: c } }), n = (x: Num): string => Dec.from(x).toString();
  const address = (a: Address | undefined): Kids | undefined => a && { StreetName: leaf(a.street), AdditionalStreetName: leaf(a.street2), CityName: leaf(a.city), PostalZone: leaf(a.zip), CountrySubentity: leaf(a.region), AddressLine: a.line3 ? { Line: leaf(a.line3) } : undefined, Country: { IdentificationCode: leaf(a.country) } };
  const party = (p: Party, sepa?: string): Kids => ({
    EndpointID: idLeaf(p.endpoint), PartyIdentification: [...(p.ids ?? []), ...(sepa ? [{ id: sepa, scheme: 'SEPA' }] : [])].map(i => ({ ID: idLeaf(i) })), PartyName: p.tradingName ? { Name: leaf(p.tradingName) } : undefined, PostalAddress: address(p.address),
    PartyTaxScheme: [...(p.vatId ? [{ CompanyID: leaf(p.vatId), TaxScheme: VAT }] : []), ...(p.taxId ? [{ CompanyID: leaf(p.taxId), TaxScheme: { ID: { t: 'TAX' } } }] : [])],
    PartyLegalEntity: { RegistrationName: leaf(p.name), CompanyID: idLeaf(p.legalId), CompanyLegalForm: leaf(p.legalInfo) }, Contact: p.contact && { Name: leaf(p.contact.name), Telephone: leaf(p.contact.phone), ElectronicMail: leaf(p.contact.email) },
  });
  const category = (v: Vat, more: Kids = {}): Kids => ({ ID: leaf(v.category), Percent: v.category === 'O' ? undefined : leaf(n(v.rate ?? 0)), TaxScheme: VAT, ...more });
  const ac = (a: AllowanceCharge & { vat?: Vat }, charge: boolean): Kids => ({ ChargeIndicator: { t: String(charge) }, AllowanceChargeReasonCode: leaf(a.reasonCode), AllowanceChargeReason: leaf(a.reason), MultiplierFactorNumeric: a.percent !== undefined ? leaf(n(a.percent)) : undefined, Amount: amt(a.amount as string), BaseAmount: a.percent !== undefined ? amt(money(Dec.from(a.base!))) : undefined, TaxCategory: a.vat && category(a.vat) });
  const both = (o: { allowances?: AllowanceCharge[]; charges?: AllowanceCharge[] }): Kids[] => [...(o.allowances ?? []).map(a => ac(a, false)), ...(o.charges ?? []).map(a => ac(a, true))];
  const ref = (s: string | undefined): Kids | undefined => s ? { ID: leaf(s) } : undefined, period = (p: Period | undefined, code?: string): Kids | undefined => p || code ? { StartDate: leaf(p?.start), EndDate: leaf(p?.end), DescriptionCode: leaf(code) } : undefined;
  const type = inv.typeCode ?? (credit ? '381' : '380'), pays = inv.payment ?? [];
  if (credit && inv.dueDate && !pays.length) throw new TypeError('dueDate: a UBL credit note can carry it only together with payment');
  if ((inv.notes?.length ?? 0) > 1 && inv.notes!.some(x => !x.trim())) throw new TypeError('notes: empty note');
  const T = inv.totals, some = (v: string): Leaf | undefined => Dec.from(v).isZero() ? undefined : amt(v);
  const doc: Kids = {
    CustomizationID: leaf(inv.customizationId ?? PEPPOL_CUSTOMIZATION), ProfileID: leaf(inv.profileId ?? PEPPOL_PROFILE), ID: leaf(inv.number), IssueDate: leaf(inv.issueDate), TaxPointDate: leaf(inv.taxPointDate),
    [credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode']: leaf(type), Note: inv.notes?.map(x => leaf(x)!).filter(Boolean), DocumentCurrencyCode: leaf(cur), TaxCurrencyCode: leaf(inv.taxCurrency?.currency), AccountingCost: leaf(inv.accountingCost), BuyerReference: leaf(inv.buyerReference),
    InvoicePeriod: period(inv.period, inv.taxPointCode), OrderReference: inv.orderReference || inv.salesOrderReference ? { ID: leaf(inv.orderReference || 'NA'), SalesOrderID: leaf(inv.salesOrderReference) } : undefined,
    BillingReference: inv.precedingInvoices?.map(p => ({ InvoiceDocumentReference: { ID: leaf(p.number), IssueDate: leaf(p.date) } })), DespatchDocumentReference: ref(inv.despatchReference), ReceiptDocumentReference: ref(inv.receiptReference), OriginatorDocumentReference: ref(inv.tenderReference), ContractDocumentReference: ref(inv.contractReference),
    AdditionalDocumentReference: [...(inv.object ? [{ ID: idLeaf(inv.object), DocumentTypeCode: { t: '130' } }] : []), ...(credit && inv.projectReference ? [{ ID: leaf(inv.projectReference), DocumentTypeCode: { t: '50' } }] : []),
      ...(inv.attachments ?? []).map(a => ({ ID: leaf(a.id), DocumentDescription: leaf(a.description), Attachment: { EmbeddedDocumentBinaryObject: leaf(a.content, { mimeCode: a.mimeCode, filename: a.filename }), ExternalReference: a.url ? { URI: leaf(a.url) } : undefined } }))],
    AccountingSupplierParty: { Party: party(inv.seller, inv.payee ? undefined : inv.creditorId) }, AccountingCustomerParty: { Party: party(inv.buyer) },
    PayeeParty: inv.payee && { PartyIdentification: [...(inv.payee.id ? [{ ID: idLeaf(inv.payee.id) }] : []), ...(inv.creditorId ? [{ ID: { t: inv.creditorId, a: { schemeID: 'SEPA' } } }] : [])], PartyName: { Name: leaf(inv.payee.name) }, PartyLegalEntity: inv.payee.legalId && { CompanyID: idLeaf(inv.payee.legalId) } },
    TaxRepresentativeParty: inv.taxRepresentative && { PartyName: { Name: leaf(inv.taxRepresentative.name) }, PostalAddress: address(inv.taxRepresentative.address), PartyTaxScheme: { CompanyID: leaf(inv.taxRepresentative.vatId), TaxScheme: VAT } },
    Delivery: inv.delivery && { ActualDeliveryDate: leaf(inv.delivery.date), DeliveryLocation: { ID: idLeaf(inv.delivery.locationId), Address: address(inv.delivery.address) }, DeliveryParty: inv.delivery.name ? { PartyName: { Name: leaf(inv.delivery.name) } } : undefined },
    PaymentMeans: pays.map((p, i) => ({ PaymentMeansCode: { t: p.meansCode, a: { name: p.meansText } }, PaymentDueDate: credit && !i ? leaf(inv.dueDate) : undefined, PaymentID: leaf(p.reference), CardAccount: p.card && { PrimaryAccountNumberID: leaf(p.card.number), NetworkID: leaf(p.card.network), HolderName: leaf(p.card.holder) },
      PayeeFinancialAccount: p.iban ? { ID: leaf(p.iban), Name: leaf(p.accountName), FinancialInstitutionBranch: p.bic ? { ID: leaf(p.bic) } : undefined } : undefined, PaymentMandate: p.mandate || p.debitedIban ? { ID: leaf(p.mandate), PayerFinancialAccount: p.debitedIban ? { ID: leaf(p.debitedIban) } : undefined } : undefined })),
    PaymentTerms: inv.paymentTerms ? { Note: leaf(inv.paymentTerms) } : undefined, AllowanceCharge: both(inv),
    TaxTotal: [{ TaxAmount: amt(T.vat), TaxSubtotal: inv.vatBreakdown.map(b => ({ TaxableAmount: amt(b.taxable), TaxAmount: amt(b.tax), TaxCategory: category(b, { TaxExemptionReasonCode: leaf(b.reasonCode), TaxExemptionReason: leaf(b.reason) }) })) }, ...(inv.taxCurrency ? [{ TaxAmount: amt(money(Dec.from(inv.taxCurrency.vatTotal, 'taxCurrency.vatTotal')), inv.taxCurrency.currency) }] : [])],
    LegalMonetaryTotal: { LineExtensionAmount: amt(T.lines), TaxExclusiveAmount: amt(T.withoutVat), TaxInclusiveAmount: amt(T.withVat), AllowanceTotalAmount: inv.allowances?.length ? amt(T.allowances) : undefined, ChargeTotalAmount: inv.charges?.length ? amt(T.charges) : undefined, PrepaidAmount: some(T.prepaid), PayableRoundingAmount: some(T.rounding), PayableAmount: amt(T.payable) },
    [credit ? 'CreditNoteLine' : 'InvoiceLine']: inv.lines.map(l => ({
      ID: leaf(l.id), Note: leaf(l.note), [credit ? 'CreditedQuantity' : 'InvoicedQuantity']: { t: n(l.quantity), a: { unitCode: l.unit ?? 'C62' } }, LineExtensionAmount: amt(l.netAmount!), AccountingCost: leaf(l.accountingCost), InvoicePeriod: period(l.period), OrderLineReference: l.orderLine ? { LineID: leaf(l.orderLine) } : undefined, DocumentReference: l.object ? { ID: idLeaf(l.object), DocumentTypeCode: { t: '130' } } : undefined, AllowanceCharge: both(l),
      Item: { Description: leaf(l.description), Name: leaf(l.name), BuyersItemIdentification: ref(l.buyerItemId), SellersItemIdentification: ref(l.sellerItemId), StandardItemIdentification: l.standardItemId && { ID: idLeaf(l.standardItemId) }, OriginCountry: l.originCountry ? { IdentificationCode: leaf(l.originCountry) } : undefined, CommodityClassification: l.classifications?.map(c => ({ ItemClassificationCode: leaf(c.code, { listID: c.list, listVersionID: c.listVersion }) })), ClassifiedTaxCategory: category(l.vat), AdditionalItemProperty: l.attributes?.map(a => ({ Name: leaf(a.name), Value: leaf(a.value) })) },
      Price: { PriceAmount: amt(n(l.price)), BaseQuantity: l.priceQuantity !== undefined ? { t: n(l.priceQuantity), a: { unitCode: l.unit ?? 'C62' } } : undefined, AllowanceCharge: l.grossPrice !== undefined ? { ChargeIndicator: { t: 'false' }, Amount: amt(Dec.from(l.grossPrice).sub(Dec.from(l.price)).toString()), BaseAmount: amt(n(l.grossPrice)) } : undefined },
    })),
  };
  if (credit) delete doc['ProjectReference']; else { if (inv.dueDate) doc['DueDate'] = leaf(inv.dueDate); if (inv.projectReference) doc['ProjectReference'] = ref(inv.projectReference); }
  const kind = credit ? 'CreditNote' : 'Invoice';
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + write(kind, doc, '', ` xmlns="urn:oasis:names:specification:ubl:schema:xsd:${kind}-2" xmlns:cac="${CAC}" xmlns:cbc="${CBC}"`);
}

/** Removes undefined values and empty lists, so that results are easy to compare and to store as JSON. */
const tidy = <T>(x: T): T => {
  if (Array.isArray(x)) return x.map(tidy) as T;
  if (x && typeof x === 'object') { const o: Record<string, unknown> = {}; for (const [k, v] of Object.entries(x)) { const t = tidy(v); if (t !== undefined && !(Array.isArray(t) && !t.length) && !(t && typeof t === 'object' && !Object.keys(t).length)) o[k] = t; } return o as T; }
  return x;
};

/** Reads a UBL 2.1 invoice or credit note. Amounts are taken as written, not calculated again. Throws XmlError or TypeError if the document cannot be read. */
export function parseInvoice(xml: string | Uint8Array, limits: XmlLimits = {}): CalculatedInvoice {
  const r = parseXml(xml, limits), credit = r.name === 'CreditNote';
  if (!credit && r.name !== 'Invoice') throw new TypeError(`The root element is <${r.name}>, not a UBL Invoice or CreditNote`);
  const raw = (e: El | undefined | null, p: string): string | undefined => { const k = kid(e, p); return k ? k.text.trim() || undefined : undefined; };
  const id = (e: El | undefined, attr = 'schemeID'): Id | undefined => e && e.text.trim() ? { id: txt(e)!, ...(e.attrs[attr] !== undefined && { scheme: e.attrs[attr]! }) } : undefined;
  const num = (e: El | undefined | null, p: string, need = false): string | undefined => { const t = raw(e, p); if (t === undefined) { if (need) throw new TypeError(`${p} is missing`); return undefined; } if (!Dec.parse(t)) throw new TypeError(`${p}: "${t}" is not a number`); return t; };
  const address = (a: El | undefined): Address | undefined => a && { street: raw(a, 'StreetName'), street2: raw(a, 'AdditionalStreetName'), line3: raw(a, 'AddressLine/Line'), city: raw(a, 'CityName'), zip: raw(a, 'PostalZone'), region: raw(a, 'CountrySubentity'), country: raw(a, 'Country/IdentificationCode') ?? '' } as Address;
  const isVat = (s: El): boolean => (txt(s, 'TaxScheme/ID') ?? '').toUpperCase() === 'VAT', taxNo = (p: El | undefined, vat: boolean): string | undefined => raw(kids(p, 'PartyTaxScheme').find(s => isVat(s) === vat), 'CompanyID');
  const party = (p: El | undefined): Party => ({ name: raw(p, 'PartyLegalEntity/RegistrationName') ?? '', tradingName: raw(p, 'PartyName/Name'), endpoint: id(kid(p, 'EndpointID')), ids: kids(p, 'PartyIdentification/ID').filter(i => i.attrs['schemeID'] !== 'SEPA').map(i => id(i)), legalId: id(kid(p, 'PartyLegalEntity/CompanyID')), vatId: taxNo(p, true), taxId: taxNo(p, false), legalInfo: raw(p, 'PartyLegalEntity/CompanyLegalForm'), address: address(kid(p, 'PostalAddress')) ?? { country: '' }, contact: { name: raw(p, 'Contact/Name'), phone: raw(p, 'Contact/Telephone'), email: raw(p, 'Contact/ElectronicMail') } }) as Party;
  const vat = (c: El | undefined): Vat => ({ category: (txt(c, 'ID') ?? '') as VatCategory, rate: num(c, 'Percent') }) as Vat;
  const ac = (e: El, charge: boolean, doc: boolean): DocAllowanceCharge[] => kids(e, 'AllowanceCharge').filter(a => ['true', '1'].includes(txt(a, 'ChargeIndicator') ?? '') === charge).map(a => ({ amount: num(a, 'Amount', true), percent: num(a, 'MultiplierFactorNumeric'), base: num(a, 'BaseAmount'), reason: raw(a, 'AllowanceChargeReason'), reasonCode: raw(a, 'AllowanceChargeReasonCode'), ...(doc && { vat: vat(kid(a, 'TaxCategory')) }) }) as DocAllowanceCharge);
  const period = (e: El | undefined): Period | undefined => e && { start: raw(e, 'StartDate'), end: raw(e, 'EndDate') } as Period;
  const docs = kids(r, 'AdditionalDocumentReference'), code = (d: El): string | undefined => txt(d, 'DocumentTypeCode'), cur = raw(r, 'DocumentCurrencyCode'), taxCur = raw(r, 'TaxCurrencyCode');
  const totals = kids(r, 'TaxTotal'), main = totals.find(t => kid(t, 'TaxSubtotal')) ?? totals.find(t => kid(t, 'TaxAmount')?.attrs['currencyID'] === cur), second = totals.find(t => t !== main && kid(t, 'TaxAmount')?.attrs['currencyID'] === taxCur);
  const T = kid(r, 'LegalMonetaryTotal'), seller = kid(r, 'AccountingSupplierParty/Party'), payee = kid(r, 'PayeeParty'), rep = kid(r, 'TaxRepresentativeParty'), del = kid(r, 'Delivery');
  const breakdown = kids(main, 'TaxSubtotal').map(s => { const c = kid(s, 'TaxCategory'); return { category: txt(c, 'ID') ?? '', rate: num(c, 'Percent'), taxable: num(s, 'TaxableAmount', true), tax: num(s, 'TaxAmount', true), reason: raw(c, 'TaxExemptionReason'), reasonCode: raw(c, 'TaxExemptionReasonCode') }; });
  const at = (n: string): string => num(T, n) ?? '0.00';
  return tidy({
    kind: credit ? 'creditNote' : 'invoice', typeCode: raw(r, 'InvoiceTypeCode') ?? raw(r, 'CreditNoteTypeCode'), number: raw(r, 'ID') ?? '', issueDate: raw(r, 'IssueDate') ?? '', dueDate: raw(r, 'DueDate') ?? raw(r, 'PaymentMeans/PaymentDueDate'), taxPointDate: raw(r, 'TaxPointDate'), taxPointCode: raw(r, 'InvoicePeriod/DescriptionCode'),
    currency: cur, taxCurrency: taxCur && second ? { currency: taxCur, vatTotal: num(second, 'TaxAmount', true)! } : undefined, notes: kids(r, 'Note').map(e => e.text.trim()).filter(Boolean), buyerReference: raw(r, 'BuyerReference'), accountingCost: raw(r, 'AccountingCost'), orderReference: raw(r, 'OrderReference/ID'), salesOrderReference: raw(r, 'OrderReference/SalesOrderID'),
    contractReference: raw(r, 'ContractDocumentReference/ID'), projectReference: raw(r, 'ProjectReference/ID') ?? (credit ? raw(docs.find(d => code(d) === '50'), 'ID') : undefined), despatchReference: raw(r, 'DespatchDocumentReference/ID'), receiptReference: raw(r, 'ReceiptDocumentReference/ID'), tenderReference: raw(r, 'OriginatorDocumentReference/ID'), object: id(kid(docs.find(d => code(d) === '130'), 'ID')),
    precedingInvoices: kids(r, 'BillingReference/InvoiceDocumentReference').map(d => ({ number: raw(d, 'ID') ?? '', date: raw(d, 'IssueDate') })),
    attachments: docs.filter(d => code(d) !== '130' && code(d) !== '50').map(d => { const b = kid(d, 'Attachment/EmbeddedDocumentBinaryObject'); return { id: raw(d, 'ID') ?? '', description: raw(d, 'DocumentDescription'), url: raw(d, 'Attachment/ExternalReference/URI'), mimeCode: b?.attrs['mimeCode'], filename: b?.attrs['filename'], content: b?.text.replace(/\s+/g, '') || undefined }; }),
    period: period(kid(r, 'InvoicePeriod')), seller: party(seller), buyer: party(kid(r, 'AccountingCustomerParty/Party')),
    payee: payee && { name: raw(payee, 'PartyName/Name') ?? '', id: id(kids(payee, 'PartyIdentification/ID').find(i => i.attrs['schemeID'] !== 'SEPA')), legalId: id(kid(payee, 'PartyLegalEntity/CompanyID')) }, creditorId: (() => { const s = [...kids(seller, 'PartyIdentification/ID'), ...kids(payee, 'PartyIdentification/ID')].find(i => i.attrs['schemeID'] === 'SEPA'); return s && txt(s); })(),
    taxRepresentative: rep && { name: raw(rep, 'PartyName/Name') ?? '', vatId: taxNo(rep, true) ?? '', address: address(kid(rep, 'PostalAddress')) ?? { country: '' } }, delivery: del && { date: raw(del, 'ActualDeliveryDate'), name: raw(del, 'DeliveryParty/PartyName/Name'), locationId: id(kid(del, 'DeliveryLocation/ID')), address: address(kid(del, 'DeliveryLocation/Address')) },
    payment: kids(r, 'PaymentMeans').map(p => { const card = kid(p, 'CardAccount'); return { meansCode: txt(p, 'PaymentMeansCode') ?? '', meansText: kid(p, 'PaymentMeansCode')?.attrs['name'], reference: raw(p, 'PaymentID'), iban: raw(p, 'PayeeFinancialAccount/ID'), accountName: raw(p, 'PayeeFinancialAccount/Name'), bic: raw(p, 'PayeeFinancialAccount/FinancialInstitutionBranch/ID'), mandate: raw(p, 'PaymentMandate/ID'), debitedIban: raw(p, 'PaymentMandate/PayerFinancialAccount/ID'), card: card && { number: raw(card, 'PrimaryAccountNumberID') ?? '', network: raw(card, 'NetworkID') ?? '', holder: raw(card, 'HolderName') } }; }),
    paymentTerms: raw(r, 'PaymentTerms/Note'),
    lines: r.children.filter(e => e.name === 'InvoiceLine' || e.name === 'CreditNoteLine').map(l => { const q = kid(l, 'InvoicedQuantity') ?? kid(l, 'CreditedQuantity'), it = kid(l, 'Item'); return {
      id: raw(l, 'ID'), note: raw(l, 'Note'), name: raw(it, 'Name') ?? '', description: raw(it, 'Description'), quantity: num(l, q?.name ?? 'InvoicedQuantity', true)!, unit: q?.attrs['unitCode'], price: num(l, 'Price/PriceAmount', true)!, priceQuantity: num(l, 'Price/BaseQuantity'), grossPrice: num(l, 'Price/AllowanceCharge/BaseAmount'), vat: vat(kid(it, 'ClassifiedTaxCategory')), allowances: ac(l, false, false), charges: ac(l, true, false),
      period: period(kid(l, 'InvoicePeriod')), orderLine: raw(l, 'OrderLineReference/LineID'), accountingCost: raw(l, 'AccountingCost'), object: id(kid(l, 'DocumentReference/ID')), sellerItemId: raw(it, 'SellersItemIdentification/ID'), buyerItemId: raw(it, 'BuyersItemIdentification/ID'), standardItemId: id(kid(it, 'StandardItemIdentification/ID')),
      classifications: kids(it, 'CommodityClassification/ItemClassificationCode').map(c => ({ code: txt(c)!, list: c.attrs['listID'] ?? '', listVersion: c.attrs['listVersionID'] })), originCountry: raw(it, 'OriginCountry/IdentificationCode'), attributes: kids(it, 'AdditionalItemProperty').map(a => ({ name: raw(a, 'Name') ?? '', value: raw(a, 'Value') ?? '' })), netAmount: num(l, 'LineExtensionAmount', true)! }; }),
    allowances: ac(r, false, true), charges: ac(r, true, true), prepaid: num(T, 'PrepaidAmount'), rounding: num(T, 'PayableRoundingAmount'), customizationId: raw(r, 'CustomizationID'), profileId: raw(r, 'ProfileID'),
    exemptions: Object.fromEntries(breakdown.filter(b => b.reason || b.reasonCode).map(b => [b.category, { reason: b.reason, reasonCode: b.reasonCode }])), vatBreakdown: breakdown,
    totals: { lines: at('LineExtensionAmount'), allowances: at('AllowanceTotalAmount'), charges: at('ChargeTotalAmount'), withoutVat: at('TaxExclusiveAmount'), vat: num(main, 'TaxAmount') ?? '0.00', withVat: at('TaxInclusiveAmount'), prepaid: at('PrepaidAmount'), rounding: at('PayableRoundingAmount'), payable: at('PayableAmount') },
  }) as unknown as CalculatedInvoice;
}
