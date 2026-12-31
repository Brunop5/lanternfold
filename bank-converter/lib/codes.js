// German business transaction codes (GVC) <-> ISO bank transaction codes, following
// DFÜ-Abkommen, Anlage 3, Anhang 1 "Mapping GVC auf Bank Transaction Codes", 11/2021 (facts, own table).
(function (BF) {
  'use strict';
  // key: D|C + ISO domain.family.subfamily -> [single booking, collective booking]
  const BTC = {
    'C PMNT.RCDT.ESCT': ['166', '194'], 'D PMNT.ICDT.ESCT': ['177', '191'], 'C PMNT.RRCT.ESCT': ['168', '189'], 'D PMNT.IRCT.ESCT': ['118', '188'],
    'C PMNT.RCDT.SALA': ['153'], 'C PMNT.RRCT.SALA': ['157'], 'C PMNT.RCDT.STDO': ['152'], 'D PMNT.ICDT.STDO': ['117'],
    'D PMNT.ICDT.SDVA': ['087'], 'C PMNT.RCDT.SDVA': ['088'], 'C PMNT.RCDT.FICT': ['058'],
    'D PMNT.RDDT.ESDD': ['105', '195'], 'D PMNT.RDDT.BBDD': ['104', '197'], 'C PMNT.IDDT.ESDD': ['171', '192'], 'C PMNT.IDDT.BBDD': ['174', '196'],
    'D PMNT.IDDT.UPDD': ['109'], 'C PMNT.RDDT.UPDD': ['184'], 'D PMNT.IDDT.RCDD': ['193'],
    'C PMNT.ICDT.RRTN': ['159'], 'D PMNT.RCDT.RRTN': ['159'], 'C PMNT.IRCT.RRTN': ['160'], 'D PMNT.RRCT.RRTN': ['160'],
    'D PMNT.CCRD.POSD': ['106'], 'D PMNT.CCRD.CWDL': ['106'], 'D PMNT.CCRD.SMRT': ['106'], 'D PMNT.CCRD.POSC': ['006'], 'D PMNT.CCRD.OTHR': ['107', '190'], 'C PMNT.CCRD.RIMB': ['182'], 'C PMNT.MCRD.POSP': ['198'], 'D PMNT.MCRD.DAJT': ['199'], 'D PMNT.MCRD.UPCT': ['110'],
    'C PMNT.CNTR.CDPT': ['082'], 'D PMNT.CNTR.CWDL': ['083'], 'C PMNT.MCOP.OTHR': ['079'], 'D PMNT.MDOP.OTHR': ['079'],
    'C PMNT.RCHQ.URCQ': ['170'], 'C PMNT.RCHQ.UPCQ': ['183'], 'D PMNT.ICHQ.CCHQ': ['101', '185'], 'D PMNT.ICHQ.ORCQ': ['102'], 'D PMNT.ICHQ.UPCQ': ['111'],
    'D PMNT.ICDT.XBCT': ['201'], 'C PMNT.RCDT.XBCT': ['202'], 'D PMNT.ICDT.XBSA': ['201'], 'C PMNT.RCDT.XBSA': ['202'], 'D PMNT.RCDT.XRTN': ['201'], 'C PMNT.ICDT.XRTN': ['202'],
    'C PMNT.RCDT.BOOK': ['820'], 'D PMNT.ICDT.BOOK': ['820'],
    'C ACMT.MCOP.CHRG': ['808'], 'D ACMT.MDOP.CHRG': ['808'], 'C PMNT.MCOP.CHRG': ['808'], 'D PMNT.MDOP.CHRG': ['808'], 'D ACMT.MDOP.COMM': ['809'], 'C ACMT.MCOP.COMM': ['809'],
    'C ACMT.MCOP.INTR': ['814'], 'D ACMT.MDOP.INTR': ['814'], 'C ACMT.OPCL.ACCC': ['805'], 'D ACMT.OPCL.ACCC': ['805'], 'C ACMT.MCOP.ADJT': ['836'], 'D ACMT.MDOP.ADJT': ['836'],
    'C LDAS.FTDP.RPMT': ['823'], 'D LDAS.FTDP.DPST': ['823'], 'C CAMT.CAPL.OTHR': ['833'], 'D CAMT.CAPL.OTHR': ['833'],
    'C XTND.NTAV.NTAV': ['835'], 'D XTND.NTAV.NTAV': ['835']
  };
  const REVERSE = {};
  for (const [k, list] of Object.entries(BTC)) list.forEach(g => { const key = k[0] + g; if (!REVERSE[key]) REVERSE[key] = k.slice(2).split('.'); });
  REVERSE.D116 = ['PMNT', 'ICDT', 'ESCT']; REVERSE.C169 = ['PMNT', 'RCDT', 'ESCT']; REVERSE.C206 = ['PMNT', 'RCDT', 'XBCT']; REVERSE.D108 = ['PMNT', 'IDDT', 'UPDD']; REVERSE.C181 = ['PMNT', 'RDDT', 'UPDD'];
  function gvcFor(btc, credit, collective) {
    if (!btc || !btc.domain) return null;
    const r = BTC[(credit ? 'C ' : 'D ') + [btc.domain, btc.family, btc.sub].join('.')];
    return r ? (collective && r[1]) || r[0] : null;
  }
  const btcFor = (gvc, credit) => { const r = REVERSE[(credit ? 'C' : 'D') + gvc]; return r ? { domain: r[0], family: r[1], sub: r[2] } : null; };
  // SWIFT transaction type for field :61: from the ISO code.
  function swiftFor(btc) {
    if (!btc || !btc.domain) return 'MSC';
    if (btc.sub === 'CHRG' || btc.sub === 'COMM') return 'CHG';
    if (btc.sub === 'INTR') return 'INT';
    if (btc.sub === 'STDO') return 'STO';
    if (/^(UPDD|RRTN|XRTN|UPCQ|UPCT|RCDD)$/.test(btc.sub)) return 'RTI';
    if (/^(RDDT|IDDT)$/.test(btc.family)) return 'DDT';
    if (/^(ICDT|RCDT|IRCT|RRCT)$/.test(btc.family)) return 'TRF';
    if (/^(ICHQ|RCHQ)$/.test(btc.family)) return 'CHK';
    return 'MSC';
  }
  // ISO 4217 numeric codes that occur in GPC files (record 075, positions 119-122).
  const CCY = { '203': 'CZK', '978': 'EUR', '840': 'USD', '826': 'GBP', '756': 'CHF', '985': 'PLN', '348': 'HUF', '036': 'AUD', '124': 'CAD', '208': 'DKK', '392': 'JPY', '578': 'NOK', '752': 'SEK', '643': 'RUB', '946': 'RON', '975': 'BGN', '156': 'CNY', '949': 'TRY' };
  BF.codes = { gvcFor, btcFor, swiftFor, CCY };
})(globalThis.BF = globalThis.BF || {});
