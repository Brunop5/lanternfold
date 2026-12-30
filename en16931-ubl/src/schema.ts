/** Order and number of the UBL 2.1 elements that EN 16931 uses. '*' may repeat, '!' must be there. */
const PARTY = 'EndpointID PartyIdentification* PartyName* PostalAddress PartyTaxScheme* PartyLegalEntity* Contact';
const DOC = 'ID! IssueDate DocumentTypeCode DocumentDescription* Attachment';
const CATEGORY = 'ID Name Percent TaxExemptionReasonCode TaxExemptionReason* TaxScheme!';
const ADDRESS = 'StreetName AdditionalStreetName CityName PostalZone CountrySubentity AddressLine* Country';
const ACCOUNT = 'ID Name FinancialInstitutionBranch';
const TAIL = 'AccountingSupplierParty! AccountingCustomerParty! PayeeParty TaxRepresentativeParty Delivery* PaymentMeans* PaymentTerms* AllowanceCharge* TaxTotal* LegalMonetaryTotal!';
const LINE = 'InvoicePeriod* OrderLineReference* DocumentReference* AllowanceCharge* Item! Price';
const TABLE: Record<string, string> = {
  Invoice: `CustomizationID ProfileID ID! IssueDate! DueDate InvoiceTypeCode Note* TaxPointDate DocumentCurrencyCode TaxCurrencyCode AccountingCost BuyerReference InvoicePeriod* OrderReference BillingReference* DespatchDocumentReference* ReceiptDocumentReference* OriginatorDocumentReference* ContractDocumentReference* AdditionalDocumentReference* ProjectReference* ${TAIL} InvoiceLine*!`,
  CreditNote: `CustomizationID ProfileID ID! IssueDate! TaxPointDate CreditNoteTypeCode Note* DocumentCurrencyCode TaxCurrencyCode AccountingCost BuyerReference InvoicePeriod* OrderReference BillingReference* DespatchDocumentReference* ReceiptDocumentReference* ContractDocumentReference* AdditionalDocumentReference* OriginatorDocumentReference* ${TAIL} CreditNoteLine*!`,
  InvoiceLine: `ID! Note* InvoicedQuantity LineExtensionAmount! AccountingCost ${LINE}`, CreditNoteLine: `ID! Note* CreditedQuantity LineExtensionAmount AccountingCost ${LINE}`,
  AccountingSupplierParty: 'Party', AccountingCustomerParty: 'Party', Party: PARTY, PayeeParty: PARTY, TaxRepresentativeParty: PARTY, DeliveryParty: PARTY,
  PartyIdentification: 'ID!', PartyName: 'Name!', PostalAddress: ADDRESS, Address: ADDRESS, AddressLine: 'Line!', Country: 'IdentificationCode Name', OriginCountry: 'IdentificationCode Name',
  PartyTaxScheme: 'CompanyID TaxScheme!', TaxScheme: 'ID', PartyLegalEntity: 'RegistrationName CompanyID CompanyLegalForm', Contact: 'Name Telephone ElectronicMail',
  InvoicePeriod: 'StartDate EndDate DescriptionCode*', OrderReference: 'ID! SalesOrderID', BillingReference: 'InvoiceDocumentReference',
  InvoiceDocumentReference: DOC, DespatchDocumentReference: DOC, ReceiptDocumentReference: DOC, OriginatorDocumentReference: DOC, ContractDocumentReference: DOC, AdditionalDocumentReference: DOC, DocumentReference: DOC,
  Attachment: 'EmbeddedDocumentBinaryObject ExternalReference', ExternalReference: 'URI', ProjectReference: 'ID!',
  Delivery: 'ActualDeliveryDate DeliveryLocation DeliveryParty', DeliveryLocation: 'ID Address',
  PaymentMeans: 'PaymentMeansCode! PaymentDueDate PaymentID* CardAccount PayeeFinancialAccount PaymentMandate', CardAccount: 'PrimaryAccountNumberID! NetworkID! HolderName', PayeeFinancialAccount: ACCOUNT, PayerFinancialAccount: ACCOUNT, FinancialInstitutionBranch: 'ID', PaymentMandate: 'ID PayerFinancialAccount', PaymentTerms: 'Note*',
  AllowanceCharge: 'ChargeIndicator! AllowanceChargeReasonCode AllowanceChargeReason* MultiplierFactorNumeric Amount! BaseAmount TaxCategory*', TaxCategory: CATEGORY, ClassifiedTaxCategory: CATEGORY,
  TaxTotal: 'TaxAmount! TaxSubtotal*', TaxSubtotal: 'TaxableAmount TaxAmount! TaxCategory!',
  LegalMonetaryTotal: 'LineExtensionAmount TaxExclusiveAmount TaxInclusiveAmount AllowanceTotalAmount ChargeTotalAmount PrepaidAmount PayableRoundingAmount PayableAmount!',
  OrderLineReference: 'LineID!', Item: 'Description* Name BuyersItemIdentification SellersItemIdentification StandardItemIdentification OriginCountry CommodityClassification* ClassifiedTaxCategory* AdditionalItemProperty*',
  BuyersItemIdentification: 'ID!', SellersItemIdentification: 'ID!', StandardItemIdentification: 'ID!', CommodityClassification: 'ItemClassificationCode', AdditionalItemProperty: 'Name! Value', Price: 'PriceAmount! BaseQuantity AllowanceCharge*',
};
export interface Child { name: string; order: number; many: boolean; required: boolean }
export const SCHEMA: ReadonlyMap<string, ReadonlyMap<string, Child>> = new Map(Object.entries(TABLE).map(([k, v]) => [k, new Map(v.split(' ').map((s, order) => {
  const name = s.replace(/[*!]/g, ''); return [name, { name, order, many: s.includes('*'), required: s.includes('!') }];
}))]));
export const CAC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2', CBC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
