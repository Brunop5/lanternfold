# en16931-ubl

A TypeScript library without dependencies to **create, read and check** European e-invoices (EN 16931) in the format UBL 2.1, with the rules of Peppol BIS Billing 3.0. 44 KB packed. Runs in Node 20 or newer; it uses no Node functions, so it should run in browsers too (not tried).

```ts
import { toUBL, parseInvoice, validate } from 'en16931-ubl';

const xml = toUBL({
  number: '2027-001', issueDate: '2027-01-31', dueDate: '2027-02-14', buyerReference: 'PO-7',
  seller: { name: 'Seller Ltd', vatId: 'IE1234567T', endpoint: { scheme: '0088', id: '4012345000009' }, address: { city: 'Dublin', country: 'IE' } },
  buyer: { name: 'Buyer GmbH', endpoint: { scheme: '0088', id: '4012345000009' }, address: { city: 'Berlin', country: 'DE' } },
  lines: [{ name: 'Consulting', quantity: '7.5', unit: 'HUR', price: '80', vat: { category: 'S', rate: 23 } }],
  payment: [{ meansCode: '30', iban: 'IE29AIBK93115212345678' }],
});
validate(xml);               // { valid: true, profile: 'peppol', issues: [] }
parseInvoice(xml).totals;    // { withoutVat: '600.00', vat: '138.00', payable: '738.00', ... }
```

A mistake reads like this:

```
{ rule: 'BR-CO-15', severity: 'error', path: '/Invoice/LegalMonetaryTotal',
  message: 'Total with VAT (124.00) must be total without VAT plus VAT, 123.00' }
```

- **Exact amounts:** decimal arithmetic on big integers, no floating point. Lines are rounded to cents, VAT once for each category and rate, half away from zero.
- **Rules:** the EN 16931 rules for UBL (release 1.3.17), the general Peppol rules of November 2026 and the Slovak ones, plus order, number and type of the elements. Rules of our own begin with `LIB-`.
- **Safe reading:** no DOCTYPE, no entities, limits for size and depth.
- Invoices, credit notes, allowances, charges, prepaid amounts, price for a base quantity, reverse charge, EU supply, export, exemption, attachments, second currency for the VAT total.

`toUBL` always calculates again. `parseInvoice` keeps the amounts as written.

## How well does it agree with the official rules?

We ran both on the same files (29 Dec 2026): the official unit tests of CEN and Peppol, 29 official examples, and 1,680 copies of examples damaged at random; 3,213 files in all. The rules left out below are not counted.

| Check | Result |
|---|---|
| Same rule numbers as the official rules | **2,923 of 2,924** documents, with 418 different rules triggered |
| The one difference | BR-IG-04, where the official formula does not remove spaces around a code in one place |
| Documents that make the official tool stop | 289; we report a problem in 287 of them |
| Structure, against the UBL 2.1 schema | 1,709 of 1,709 whole invoices judged alike |
| **1,500 random invoices written by `toUBL`** | **1,500 valid** by schema, EN 16931 and Peppol, without a single warning |
| Reading official examples | 29 of 29; 22 give the same totals when calculated again. In the other 7, quantity x price does not match the line amount; the official rule R120 rejects them too |

Our own tests: `npm test`, 9 of 9.

Left out on purpose: about 700 official hints about elements outside EN 16931 (we give one general warning, `LIB-UNKNOWN`), national rules of NO, DK, IT, SE, GR, IS, NL and DE, and BR-DEC-13 and -15, which can never fail as they are written.

### Repeat the comparison

Folder `rules` with Saxon-HE 12.9, the UBL 2.1 schema and both rule sets. Clone `ConnectingEurope/eInvoicing-EN16931` (tag `validation-1.3.17`) and `OpenPEPPOL/peppol-bis-invoice-3`, then:

```
python3 tests/corpus.py CEN_REPO PEPPOL_REPO xml
java -cp rules/Saxon-HE-12.9.jar:rules/xmlresolver-5.3.3.jar tests/Oracle.java rules xml > oracle.tsv
node tests/compare.ts xml oracle.tsv
node tests/random.ts ./random 1500        # then Oracle.java and compare.ts on ./random
```

The rule files are not included. Code and messages are our own; code lists and rule numbers were taken over as facts.

## Not working or not tested

- **No CII, so no Factur-X, ZUGFeRD or CII XRechnung.** UBL only. German national rules are missing, so do not rely on it for XRechnung.
- Does not send anything through Peppol; that needs an access point.
- Not tried with a real access point, in a browser, in Deno or Bun.
- Checks no VAT numbers online, and does not decide which VAT category is right. This is no tax or legal advice.
- The rules change twice a year (Peppol: May and November); this version has those of November 2026.

Build it with `npx -p typescript tsc -p .`; it is not on npm.

Licence: AGPL-3.0 (`LICENSE`). Made with AI (Claude).
